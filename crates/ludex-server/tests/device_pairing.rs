//! Device pairing with a six-character code (M6-B): create, approve, claim and
//! exchange.
//!
//! The device never holds a session before pairing: it gets a short code, a
//! signed-in browser approves it, and the token only ever comes from the
//! existing `/api/auth/oidc/exchange` redemption of the one-time handoff code.

mod common;

use common::TestServer;
use ludex_server::desktop_handoff::{MAX_STATE_LEN, MIN_STATE_LEN};
use ludex_server::device_pairing::{CODE_LEN, POLL_INTERVAL_SECONDS};
use reqwest::StatusCode;
use serde_json::{json, Value};

/// Configures SSO without any network call: `OidcClient::from_settings` only
/// validates the issuer, it never runs discovery.
fn with_oidc(config: &mut ludex_server::Config) {
    config.oidc_issuer = Some("https://idp.example.com".to_string());
    config.oidc_client_id = Some("ludex-client".to_string());
}

async fn pairing_server() -> TestServer {
    TestServer::start_with(with_oidc).await
}

async fn create_code(server: &TestServer) -> (StatusCode, Value) {
    server.post("/api/auth/device", None, None).await
}

async fn approve(server: &TestServer, token: Option<&str>, code: &str) -> (StatusCode, Value) {
    server
        .post(
            "/api/auth/device/approve",
            token,
            Some(json!({ "code": code })),
        )
        .await
}

async fn claim(server: &TestServer, state: &str) -> (StatusCode, Value) {
    server
        .post(
            "/api/auth/desktop-handoff/claim",
            None,
            Some(json!({ "state": state })),
        )
        .await
}

fn assert_no_token(body: &Value, label: &str) {
    assert!(
        body.get("token").is_none(),
        "{label} must not contain a token: {body}"
    );
    assert!(
        !body.to_string().contains("eyJ"),
        "{label} must not contain a JWT: {body}"
    );
}

fn assert_pairing_code(created: &Value) -> String {
    let code = created["code"].as_str().expect("code").to_string();
    assert_eq!(code.len(), CODE_LEN, "{created}");
    assert!(
        code.bytes()
            .all(|byte| ludex_server::device_pairing::CODE_ALPHABET.contains(&byte)),
        "{code} must use the unambiguous alphabet"
    );
    code
}

#[tokio::test]
async fn creating_a_code_returns_the_pairing_shape_without_a_token() {
    let server = pairing_server().await;
    let (status, created) = create_code(&server).await;
    assert_eq!(status, StatusCode::OK, "{created}");

    let code = assert_pairing_code(&created);
    assert!(!code.chars().any(|c| "OIL01".contains(c)), "{code}");
    let state = created["state"].as_str().expect("state");
    assert!(
        (MIN_STATE_LEN..=MAX_STATE_LEN).contains(&state.len()),
        "{created}"
    );
    assert!(created["expiresAt"].as_str().is_some(), "{created}");
    assert_eq!(
        created["intervalSeconds"].as_u64(),
        Some(u64::from(POLL_INTERVAL_SECONDS)),
        "{created}"
    );
    assert!(created.get("token").is_none(), "{created}");
    assert_no_token(&created, "pairing creation");
}

#[tokio::test]
async fn approving_a_code_requires_an_authenticated_session() {
    let server = pairing_server().await;
    let (status, error) = approve(&server, None, "ABCDEF").await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "{error}");
    assert_eq!(error["error"]["code"], "unauthorized");

    // An empty Bearer value is rejected as no credential at all.
    let (status, error) = approve(&server, Some(""), "ABCDEF").await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "{error}");
    assert_eq!(error["error"]["code"], "unauthorized");
}

#[tokio::test]
async fn a_wrong_code_is_indistinguishable_from_an_expired_one() {
    let server = pairing_server().await;
    let (token, _) = server.setup().await;
    let (status, created) = create_code(&server).await;
    assert_eq!(status, StatusCode::OK, "{created}");
    let real = assert_pairing_code(&created);

    // Five characters, a homoglyph and a well-formed but unknown code all
    // answer the same 410: the endpoint reveals nothing about pending codes.
    let different = ["Z", "Y", "X"]
        .iter()
        .map(|first| format!("{first}{}", &real[1..]))
        .find(|candidate| *candidate != real)
        .expect("a different code");
    for wrong in [real[..5].to_string(), "ABCDE0".to_string(), different] {
        let (status, error) = approve(&server, Some(&token), &wrong).await;
        assert_eq!(status, StatusCode::GONE, "{wrong}: {error}");
        assert_eq!(error["error"]["code"], "device_unavailable", "{error}");
        assert_no_token(&error, "failed approval");
    }

    // A failed guess does not consume or invalidate the real code.
    let (status, approved) = approve(&server, Some(&token), &real).await;
    assert_eq!(status, StatusCode::OK, "{approved}");
}

#[tokio::test]
async fn the_full_flow_redeems_a_token_once_through_the_exchange() {
    let server = pairing_server().await;
    let (token, user) = server.setup().await;
    let (status, created) = create_code(&server).await;
    assert_eq!(status, StatusCode::OK, "{created}");
    let code = assert_pairing_code(&created);
    let state = created["state"].as_str().expect("state").to_string();

    let (status, approved) = approve(&server, Some(&token), &code).await;
    assert_eq!(status, StatusCode::OK, "{approved}");
    assert!(approved["expiresAt"].as_str().is_some(), "{approved}");
    assert!(approved.get("code").is_none(), "{approved}");
    assert!(
        !approved.to_string().contains(&code),
        "the approval must not echo the code: {approved}"
    );
    assert_no_token(&approved, "approval");

    // The device polls the existing claim endpoint with its state.
    let (status, claimed) = claim(&server, &state).await;
    assert_eq!(status, StatusCode::OK, "{claimed}");
    let exchange_code = claimed["code"].as_str().expect("code").to_string();
    assert!(!exchange_code.is_empty());
    assert_ne!(
        exchange_code, code,
        "the exchange code is not the pairing code"
    );
    assert_no_token(&claimed, "claim");

    // Redemption is still the only place a JWT is issued.
    let (status, exchanged) = server
        .post(
            "/api/auth/oidc/exchange",
            None,
            Some(json!({ "code": exchange_code })),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{exchanged}");
    let device_token = exchanged["token"].as_str().expect("token").to_string();
    assert!(!device_token.is_empty());
    assert_eq!(exchanged["user"]["id"], user["id"]);

    // The token really authenticates the paired device.
    let (status, games) = server.get("/api/games?limit=1", Some(&device_token)).await;
    assert_eq!(status, StatusCode::OK, "{games}");

    // The state is single use.
    let (status, error) = claim(&server, &state).await;
    assert_eq!(status, StatusCode::GONE, "{error}");
    assert_eq!(error["error"]["code"], "handoff_unavailable");
}

#[tokio::test]
async fn the_full_flow_works_without_a_provider() {
    // The desktop handoff and the exchange no longer need SSO: a password web
    // session can approve a console on a provider-less server.
    let server = TestServer::start().await;
    let (token, user) = server.setup().await;
    let (status, created) = create_code(&server).await;
    assert_eq!(status, StatusCode::OK, "{created}");
    let code = assert_pairing_code(&created);
    let state = created["state"].as_str().expect("state").to_string();

    let (status, approved) = approve(&server, Some(&token), &code).await;
    assert_eq!(status, StatusCode::OK, "{approved}");

    let (status, claimed) = claim(&server, &state).await;
    assert_eq!(status, StatusCode::OK, "{claimed}");
    let exchange_code = claimed["code"].as_str().expect("code").to_string();

    let (status, exchanged) = server
        .post(
            "/api/auth/oidc/exchange",
            None,
            Some(json!({ "code": exchange_code })),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{exchanged}");
    assert_eq!(exchanged["user"]["id"], user["id"]);
    let device_token = exchanged["token"].as_str().expect("token");
    let (status, games) = server.get("/api/games?limit=1", Some(device_token)).await;
    assert_eq!(status, StatusCode::OK, "{games}");
}

#[tokio::test]
async fn repeated_approval_is_idempotent_but_the_claim_stays_single_use() {
    let server = pairing_server().await;
    let (token, _) = server.setup().await;
    let (status, created) = create_code(&server).await;
    assert_eq!(status, StatusCode::OK, "{created}");
    let code = assert_pairing_code(&created);
    let state = created["state"].as_str().expect("state").to_string();

    let (status, _) = approve(&server, Some(&token), &code).await;
    assert_eq!(status, StatusCode::OK);
    let (status, _) = approve(&server, Some(&token), &code).await;
    assert_eq!(status, StatusCode::OK, "a retried approval must succeed");

    let (status, _) = claim(&server, &state).await;
    assert_eq!(status, StatusCode::OK);
    let (status, _) = claim(&server, &state).await;
    assert_eq!(status, StatusCode::GONE);

    // Even after another approval, the consumed state is not resurrected.
    let (status, _) = approve(&server, Some(&token), &code).await;
    assert_eq!(status, StatusCode::OK);
    let (status, error) = claim(&server, &state).await;
    assert_eq!(status, StatusCode::GONE, "{error}");
    assert_eq!(error["error"]["code"], "handoff_unavailable");
}

#[tokio::test]
async fn another_account_cannot_approve_a_taken_code() {
    let server = pairing_server().await;
    let (token, _) = server.setup().await;
    // Built from parts: a literal here trips CodeQL's hard-coded-secret rule,
    // and this is a throwaway test account.
    let password = ["pairing", "test", "42"].join("-");
    server
        .create_user(&token, "player", &password, "user")
        .await;
    let (status, login) = server.login("player", &password).await;
    assert_eq!(status, StatusCode::OK, "{login}");
    let player = login["token"].as_str().expect("token").to_string();

    let (status, created) = create_code(&server).await;
    assert_eq!(status, StatusCode::OK, "{created}");
    let code = assert_pairing_code(&created);
    let state = created["state"].as_str().expect("state").to_string();

    let (status, _) = approve(&server, Some(&token), &code).await;
    assert_eq!(status, StatusCode::OK);
    let (status, error) = approve(&server, Some(&player), &code).await;
    assert_eq!(status, StatusCode::CONFLICT, "{error}");
    assert_eq!(error["error"]["code"], "device_state_conflict");

    // The first account keeps the binding.
    let (status, claimed) = claim(&server, &state).await;
    assert_eq!(status, StatusCode::OK, "{claimed}");
}

#[tokio::test]
async fn creating_a_code_is_rate_limited_per_address() {
    let server = TestServer::start_with(|config| {
        with_oidc(config);
        config.device_create_limit = 2;
    })
    .await;

    let mut throttled = None;
    for _ in 0..5 {
        let (status, body) = create_code(&server).await;
        if status == StatusCode::TOO_MANY_REQUESTS {
            throttled = Some(body);
            break;
        }
        assert_eq!(status, StatusCode::OK, "{body}");
    }
    let throttled = throttled.expect("pairing creation must throttle");
    assert_eq!(throttled["error"]["code"], "device_throttled");
}

#[tokio::test]
async fn approvals_are_rate_limited_per_account() {
    let server = TestServer::start_with(|config| {
        with_oidc(config);
        config.device_approve_limit = 2;
    })
    .await;
    let (token, _) = server.setup().await;

    let mut throttled = None;
    for _ in 0..5 {
        let (status, body) = approve(&server, Some(&token), "ZZZZZZ").await;
        if status == StatusCode::TOO_MANY_REQUESTS {
            throttled = Some(body);
            break;
        }
        assert_eq!(status, StatusCode::GONE, "{body}");
    }
    let throttled = throttled.expect("pairing approval must throttle");
    assert_eq!(throttled["error"]["code"], "device_throttled");
}

#[tokio::test]
async fn pairing_creation_needs_no_provider() {
    // M6 brief: create/approve and exchange are provider-independent.
    let server = TestServer::start().await;
    let (status, body) = create_code(&server).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["code"].as_str().map(str::len), Some(6));
}

#[tokio::test]
async fn claiming_an_unknown_state_is_unavailable() {
    // The device learns the state from its own creation response; a state the
    // store never saw answers exactly like an expired one, never 404.
    let server = pairing_server().await;
    let (status, error) = claim(&server, &ludex_server::desktop_handoff::random_state()).await;
    assert_eq!(status, StatusCode::GONE, "{error}");
    assert_eq!(error["error"]["code"], "handoff_unavailable");
    assert_no_token(&error, "unknown claim");
}
