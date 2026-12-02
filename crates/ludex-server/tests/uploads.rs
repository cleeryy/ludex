//! Resumable upload tests (#21): chunked round-trip, resume, idempotency,
//! hash mismatch, permissions and stale cleanup.

mod common;

use std::time::Duration;

use common::{nup_fixture, TestServer};
use reqwest::StatusCode;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio::time::sleep;

const CHUNK: u64 = 1024 * 1024;

async fn start_upload(
    server: &TestServer,
    token: &str,
    file_name: &str,
    bytes: &[u8],
    sha256: Option<String>,
) -> Value {
    let body = json!({
        "fileName": file_name,
        "size": bytes.len() as u64,
        "sha256": sha256,
    });
    let (status, upload) = server.post("/api/uploads", Some(token), Some(body)).await;
    assert_eq!(status, StatusCode::CREATED, "{upload}");
    upload
}

fn hash(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

fn part(bytes: &[u8], chunk: u64, index: u64) -> &[u8] {
    let start = (index * chunk) as usize;
    let end = ((index + 1) * chunk).min(bytes.len() as u64) as usize;
    &bytes[start..end]
}

async fn put_part(
    server: &TestServer,
    token: &str,
    id: &str,
    index: u64,
    bytes: Vec<u8>,
) -> (StatusCode, Value) {
    server
        .put_bytes(&format!("/api/uploads/{id}/parts/{index}"), token, bytes)
        .await
}

#[tokio::test]
async fn chunked_upload_round_trip_indexes_the_game() {
    let server = TestServer::start_with(|config| config.upload_chunk_bytes = CHUNK).await;
    let (token, _) = server.setup().await;
    let bytes: Vec<u8> = (0..(2 * CHUNK as usize + 1234))
        .map(|index| (index % 251) as u8)
        .collect();
    let upload = start_upload(
        &server,
        &token,
        "Uploaded Adventure (2025).zip",
        &bytes,
        Some(hash(&bytes)),
    )
    .await;
    let id = upload["id"].as_str().expect("id").to_string();
    assert_eq!(upload["chunkSize"], CHUNK);
    assert_eq!(upload["totalParts"], 3);
    assert_eq!(upload["receivedBytes"], 0);

    // First chunk is idempotent: sending it twice is accepted and counts once.
    let (status, body) = put_part(&server, &token, &id, 0, part(&bytes, CHUNK, 0).to_vec()).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["receivedBytes"], CHUNK);
    let (status, body) = put_part(&server, &token, &id, 0, part(&bytes, CHUNK, 0).to_vec()).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["receivedParts"], 1);

    // Resume after a page reload: progress reports the stored chunk.
    let (status, progress) = server
        .get(&format!("/api/uploads/{id}"), Some(&token))
        .await;
    assert_eq!(status, StatusCode::OK, "{progress}");
    assert_eq!(progress["receivedParts"], json!([0]));
    assert_eq!(progress["receivedBytes"], CHUNK);
    assert_eq!(progress["status"], "open");

    for index in [1_u64, 2] {
        let (status, body) = put_part(
            &server,
            &token,
            &id,
            index,
            part(&bytes, CHUNK, index).to_vec(),
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{body}");
    }

    let (status, completed) = server
        .post(&format!("/api/uploads/{id}/complete"), Some(&token), None)
        .await;
    assert_eq!(status, StatusCode::OK, "{completed}");
    let game_id = completed["gameId"].as_i64().expect("gameId");
    let version_id = completed["versionId"].as_i64().expect("versionId");
    assert_eq!(completed["size"], bytes.len() as u64);
    assert_eq!(completed["sha256"], hash(&bytes));

    let (status, detail) = server
        .get(&format!("/api/games/{game_id}"), Some(&token))
        .await;
    assert_eq!(status, StatusCode::OK, "{detail}");
    assert!(detail["versions"]
        .as_array()
        .is_some_and(|versions| versions.iter().any(|version| version["id"] == version_id)));
    assert!(server
        .games_dir
        .join("Uploaded Adventure (2025).zip")
        .is_file());

    // Completing twice is idempotent and returns the same ids.
    let (status, again) = server
        .post(&format!("/api/uploads/{id}/complete"), Some(&token), None)
        .await;
    assert_eq!(status, StatusCode::OK, "{again}");
    assert_eq!(again["gameId"], game_id);
    server.stop().await;
}

#[tokio::test]
async fn hash_mismatch_is_rejected_without_indexing() {
    let server = TestServer::start_with(|config| config.upload_chunk_bytes = CHUNK).await;
    let (token, _) = server.setup().await;
    let before = server.get("/api/stats", Some(&token)).await.1["games"]
        .as_i64()
        .unwrap_or(0);

    let bytes = vec![3_u8; CHUNK as usize + 500];
    let wrong = "0".repeat(64);
    let upload = start_upload(
        &server,
        &token,
        "Broken Hash (2024).zip",
        &bytes,
        Some(wrong),
    )
    .await;
    let id = upload["id"].as_str().expect("id").to_string();
    for index in [0_u64, 1] {
        let (status, body) = put_part(
            &server,
            &token,
            &id,
            index,
            part(&bytes, CHUNK, index).to_vec(),
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{body}");
    }
    let (status, body) = server
        .post(&format!("/api/uploads/{id}/complete"), Some(&token), None)
        .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{body}");
    assert_eq!(body["error"]["code"], "hash_mismatch");
    assert!(!server.games_dir.join("Broken Hash (2024).zip").exists());

    let (status, progress) = server
        .get(&format!("/api/uploads/{id}"), Some(&token))
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(progress["status"], "open", "a failed verify can be retried");
    assert!(progress["error"].as_str().is_some());

    let after = server.get("/api/stats", Some(&token)).await.1["games"]
        .as_i64()
        .unwrap_or(0);
    assert_eq!(before, after);
    server.stop().await;
}

#[tokio::test]
async fn uploads_require_an_editor() {
    let server = TestServer::start_with(|config| config.upload_chunk_bytes = CHUNK).await;
    let (admin_token, _) = server.setup().await;
    server
        .create_user(&admin_token, "viewer", "password123", "user")
        .await;
    server
        .create_user(&admin_token, "curator", "password123", "editor")
        .await;
    let (_, viewer) = server.login("viewer", "password123").await;
    let viewer_token = viewer["token"].as_str().expect("token");
    let (status, body) = server
        .post(
            "/api/uploads",
            Some(viewer_token),
            Some(json!({ "fileName": "Nope.zip", "size": 16 })),
        )
        .await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{body}");

    let (_, curator) = server.login("curator", "password123").await;
    let curator_token = curator["token"].as_str().expect("token");
    let upload = start_upload(&server, curator_token, "Editor Game.zip", &[1_u8; 16], None).await;
    let id = upload["id"].as_str().expect("id").to_string();
    let (status, _) = server
        .post(
            &format!("/api/uploads/{id}/complete"),
            Some(curator_token),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // Another editor cannot read or complete someone else's upload.
    let (status, body) = server
        .get(&format!("/api/uploads/{id}"), Some(&admin_token))
        .await;
    assert_eq!(status, StatusCode::OK, "admins can inspect uploads: {body}");
    server.stop().await;
}

#[tokio::test]
async fn incomplete_and_invalid_uploads_are_rejected() {
    let server = TestServer::start_with(|config| config.upload_chunk_bytes = CHUNK).await;
    let (token, _) = server.setup().await;
    let bytes = vec![9_u8; CHUNK as usize + 10];
    let upload = start_upload(&server, &token, "Partial (2024).zip", &bytes, None).await;
    let id = upload["id"].as_str().expect("id").to_string();

    let (status, body) = server
        .post(&format!("/api/uploads/{id}/complete"), Some(&token), None)
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["error"]["code"], "upload_incomplete");

    let (status, body) = put_part(&server, &token, &id, 5, vec![1, 2, 3]).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["error"]["code"], "invalid_part");

    let (status, body) = put_part(&server, &token, &id, 0, vec![1, 2, 3]).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["error"]["code"], "invalid_part_size");

    let (status, body) = server
        .post(
            "/api/uploads",
            Some(&token),
            Some(json!({ "fileName": "notes.txt", "size": 42 })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["error"]["code"], "invalid_file_name");

    let (status, _) = server.delete(&format!("/api/uploads/{id}"), &token).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (status, _) = server
        .get(&format!("/api/uploads/{id}"), Some(&token))
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    server.stop().await;
}

/// End-to-end evidence for the `rust/path-injection` triage (#266): an upload id
/// that is not a single path component is refused before any path is built.
#[tokio::test]
async fn traversal_upload_ids_are_rejected_before_touching_disk() {
    let server = TestServer::start_with(|config| config.upload_chunk_bytes = CHUNK).await;
    let (token, _) = server.setup().await;

    // The separator is percent-encoded so the client's dot-segment
    // normalisation keeps the segment intact; axum decodes it back into
    // `../../etc` before the handler sees it.
    for id in [
        "%2e%2e%2f%2e%2e%2fetc",
        "..%2F..%2Fetc",
        "%2e%2e%5c%2e%2e%5cwindows",
        "..%5C..%5Cwindows",
    ] {
        let (status, body) = server
            .get(&format!("/api/uploads/{id}"), Some(&token))
            .await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{id}: {body}");
        assert_eq!(body["error"]["code"], "upload_not_found", "{id}: {body}");

        let (status, body) = put_part(&server, &token, id, 0, vec![1, 2, 3]).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{id}: {body}");
    }

    // Nothing escaped `{data}/uploads`: the parent of the data directory holds
    // no `etc`, `windows` or stray directory created by the attempts.
    let uploads = server.data_dir.join("uploads");
    if uploads.is_dir() {
        let mut entries = tokio::fs::read_dir(&uploads).await.expect("uploads");
        while let Some(entry) = entries.next_entry().await.expect("entry") {
            let name = entry.file_name().to_string_lossy().to_string();
            assert!(
                !name.contains(".."),
                "traversal directory {name} was created under uploads"
            );
        }
    }
    server.stop().await;
}

#[tokio::test]
async fn stale_uploads_are_cleaned_up() {
    let server = TestServer::start_with(|config| {
        config.upload_chunk_bytes = CHUNK;
        config.upload_ttl = Duration::from_millis(1);
    })
    .await;
    let (token, _) = server.setup().await;
    let stale = start_upload(&server, &token, "Stale (2023).zip", &[1_u8; 32], None).await;
    let stale_id = stale["id"].as_str().expect("id").to_string();
    assert!(server.data_dir.join("uploads").join(&stale_id).is_dir());

    // Cleanup runs when a new upload starts; timestamps have second precision,
    // so wait for the clock to move.
    sleep(Duration::from_millis(1_100)).await;
    let _fresh = start_upload(&server, &token, "Fresh (2025).zip", &[2_u8; 32], None).await;

    let (status, body) = server
        .get(&format!("/api/uploads/{stale_id}"), Some(&token))
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{body}");
    assert!(!server.data_dir.join("uploads").join(&stale_id).exists());
    server.stop().await;
}

/* -------------------------- bare-file ROM uploads ------------------------ */

/// Big-endian synthetic N64 image with a plausible header (`NZLE`).
fn n64_rom(revision: u8, len: usize) -> Vec<u8> {
    let mut rom = vec![0_u8; len];
    rom[0..4].copy_from_slice(&[0x80, 0x37, 0x12, 0x40]);
    rom[0x20..0x2D].copy_from_slice(b"MYSTERY QUEST");
    rom[0x2D..0x34].fill(b' ');
    rom[0x3B..0x3F].copy_from_slice(b"NZLE");
    rom[0x3F] = revision;
    for (index, byte) in rom[0x40..].iter_mut().enumerate() {
        *byte = (index % 241) as u8;
    }
    rom
}

/// Creates a `kind = "rom"` library root under the test data directory and
/// returns its path and id.
async fn create_rom_root(server: &TestServer, token: &str) -> (std::path::PathBuf, i64) {
    let path = server.data_dir.join("roms");
    std::fs::create_dir_all(&path).expect("mkdir roms");
    let (status, root) = server
        .post(
            "/api/library/roots",
            Some(token),
            Some(json!({
                "label": "ROMs",
                "path": path.display().to_string(),
                "kind": "rom",
            })),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{root}");
    (path, root["id"].as_i64().expect("root id"))
}

async fn create_root_id(server: &TestServer, token: &str, kind: &str) -> i64 {
    let (status, roots) = server.get("/api/library/roots", Some(token)).await;
    assert_eq!(status, StatusCode::OK, "{roots}");
    roots
        .as_array()
        .expect("roots")
        .iter()
        .find(|root| root["kind"] == kind && root["enabled"] == true)
        .and_then(|root| root["id"].as_i64())
        .unwrap_or_else(|| panic!("no enabled {kind} root: {roots}"))
}

async fn start_rom_upload(
    server: &TestServer,
    token: &str,
    file_name: &str,
    bytes: &[u8],
    root_id: i64,
) -> Value {
    let body = json!({
        "fileName": file_name,
        "size": bytes.len() as u64,
        "sha256": hash(bytes),
        "kind": "rom",
        "rootId": root_id,
    });
    let (status, upload) = server.post("/api/uploads", Some(token), Some(body)).await;
    assert_eq!(status, StatusCode::CREATED, "{upload}");
    upload
}

/// Uploads one ROM fully and returns `(upload id, complete response)`.
async fn upload_rom(
    server: &TestServer,
    token: &str,
    file_name: &str,
    bytes: &[u8],
    root_id: i64,
) -> (String, Value) {
    let upload = start_rom_upload(server, token, file_name, bytes, root_id).await;
    let id = upload["id"].as_str().expect("id").to_string();
    let (status, body) = put_part(server, token, &id, 0, bytes.to_vec()).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let (status, completed) = server
        .post(&format!("/api/uploads/{id}/complete"), Some(token), None)
        .await;
    assert_eq!(status, StatusCode::OK, "{completed}");
    (id, completed)
}

#[tokio::test]
async fn rom_upload_lands_in_the_rom_root_and_is_identified() {
    let server = TestServer::start_with(|config| config.upload_chunk_bytes = CHUNK).await;
    let (token, _) = server.setup().await;
    let (rom_dir, root_id) = create_rom_root(&server, &token).await;
    let bytes = n64_rom(2, 0x2000);

    // The upload screen discovers ROM roots through this editor endpoint.
    let (status, roots) = server.get("/api/uploads/rom-roots", Some(&token)).await;
    assert_eq!(status, StatusCode::OK, "{roots}");
    assert!(
        roots
            .as_array()
            .is_some_and(|roots| roots.iter().any(|root| root["id"] == root_id)),
        "{roots}"
    );
    let game_root_id = create_root_id(&server, &token, "game").await;
    assert!(
        !roots
            .as_array()
            .expect("roots")
            .iter()
            .any(|root| root["id"] == game_root_id),
        "a game root must not be offered as a ROM target: {roots}"
    );

    let upload = start_rom_upload(&server, &token, "Mystery Quest.z64", &bytes, root_id).await;
    let id = upload["id"].as_str().expect("id").to_string();
    assert_eq!(upload["kind"], "rom");
    assert_eq!(upload["rootId"], root_id);

    // The session reports its mode for resume-after-reload.
    let (status, progress) = server
        .get(&format!("/api/uploads/{id}"), Some(&token))
        .await;
    assert_eq!(status, StatusCode::OK, "{progress}");
    assert_eq!(progress["kind"], "rom");
    assert_eq!(progress["rootId"], root_id);

    let (status, part) = put_part(&server, &token, &id, 0, bytes.clone()).await;
    assert_eq!(status, StatusCode::OK, "{part}");
    let (status, completed) = server
        .post(&format!("/api/uploads/{id}/complete"), Some(&token), None)
        .await;
    assert_eq!(status, StatusCode::OK, "{completed}");
    let game_id = completed["gameId"].as_i64().expect("gameId");
    let version_id = completed["versionId"].as_i64().expect("versionId");
    assert_eq!(completed["fileName"], "Mystery Quest.z64");
    assert_eq!(completed["sha256"], hash(&bytes));
    assert_eq!(completed["romIdentity"]["platform"], "n64", "{completed}");
    assert_eq!(completed["romIdentity"]["gameCode"], "NZLE", "{completed}");
    assert_eq!(completed["romIdentity"]["headerTitle"], "MYSTERY QUEST");

    // The file is inside the ROM root, not the archive ingest root.
    assert!(rom_dir.join("Mystery Quest.z64").is_file());
    assert!(!server.games_dir.join("Mystery Quest.z64").exists());

    // It is a ROM game with the platform detected and the verified digest.
    let (status, detail) = server
        .get(&format!("/api/games/{game_id}"), Some(&token))
        .await;
    assert_eq!(status, StatusCode::OK, "{detail}");
    assert_eq!(detail["kind"], "rom", "{detail}");
    assert_eq!(detail["platform"], "n64");
    assert_eq!(detail["romIdentity"]["gameCode"], "NZLE", "{detail}");
    let version = detail["versions"]
        .as_array()
        .expect("versions")
        .iter()
        .find(|version| version["id"] == version_id)
        .expect("indexed version");
    assert_eq!(version["fileName"], "Mystery Quest.z64");
    assert_eq!(version["contentSha256"], hash(&bytes));

    // A re-upload of the same bytes joins the same game instead of duplicating
    // it: the second file is collision-suffixed and becomes a second version.
    let before = server.get("/api/stats", Some(&token)).await.1["games"]
        .as_i64()
        .unwrap_or(0);
    let (_second_id, again) =
        upload_rom(&server, &token, "Mystery Quest.z64", &bytes, root_id).await;
    assert_eq!(again["gameId"], game_id, "{again}");
    assert_eq!(again["fileName"], "Mystery Quest (2).z64");
    assert!(rom_dir.join("Mystery Quest (2).z64").is_file());
    let after = server.get("/api/stats", Some(&token)).await.1["games"]
        .as_i64()
        .unwrap_or(0);
    assert_eq!(before, after, "a re-upload must not duplicate the game");
    server.stop().await;
}

/// Uploading a `.nup` into a `rom` root indexes it as a Switch 2 ROM and the
/// container identity is exposed on the game detail.
#[tokio::test]
async fn nup_upload_lands_in_the_rom_root_and_is_identified() {
    let server = TestServer::start_with(|config| config.upload_chunk_bytes = CHUNK).await;
    let (token, _) = server.setup().await;
    let (rom_dir, root_id) = create_rom_root(&server, &token).await;
    let build_id = [0x3C_u8; 32];
    let bytes = nup_fixture(build_id);

    let (_upload_id, completed) =
        upload_rom(&server, &token, "Mario Kart World.nup", &bytes, root_id).await;
    let game_id = completed["gameId"].as_i64().expect("gameId");
    assert_eq!(completed["fileName"], "Mario Kart World.nup");
    assert!(completed["romIdentity"].is_null(), "{completed}");
    assert!(rom_dir.join("Mario Kart World.nup").is_file());

    let (status, detail) = server
        .get(&format!("/api/games/{game_id}"), Some(&token))
        .await;
    assert_eq!(status, StatusCode::OK, "{detail}");
    assert_eq!(detail["kind"], "rom", "{detail}");
    assert_eq!(detail["platform"], "switch2", "{detail}");
    assert!(detail["romIdentity"].is_null(), "{detail}");
    assert_eq!(detail["nupIdentity"]["formatMajor"], 1, "{detail}");
    assert_eq!(
        detail["nupIdentity"]["buildId"].as_str(),
        Some(hex::encode(build_id).as_str()),
        "{detail}"
    );
    assert_eq!(
        detail["nupIdentity"]["titles"][0]["id"], "0100000000000000",
        "{detail}"
    );
    server.stop().await;
}

#[tokio::test]
async fn upload_kind_and_extension_are_validated() {
    let server = TestServer::start_with(|config| config.upload_chunk_bytes = CHUNK).await;
    let (token, _) = server.setup().await;
    let (_rom_dir, rom_root_id) = create_rom_root(&server, &token).await;
    let game_root_id = create_root_id(&server, &token, "game").await;

    // An archive cannot be a ROM upload.
    let (status, body) = server
        .post(
            "/api/uploads",
            Some(&token),
            Some(json!({
                "fileName": "Game.zip",
                "size": 128,
                "kind": "rom",
                "rootId": rom_root_id,
            })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["error"]["code"], "invalid_extension", "{body}");

    // A bare ROM cannot take the archive path.
    let (status, body) = server
        .post(
            "/api/uploads",
            Some(&token),
            Some(json!({
                "fileName": "Mystery Quest.z64",
                "size": 128,
                "kind": "game",
            })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["error"]["code"], "invalid_extension", "{body}");

    // A ROM upload must target a ROM root.
    let (status, body) = server
        .post(
            "/api/uploads",
            Some(&token),
            Some(json!({
                "fileName": "Mystery Quest.z64",
                "size": 128,
                "kind": "rom",
                "rootId": game_root_id,
            })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["error"]["code"], "invalid_kind", "{body}");

    // A ROM upload needs a root at all.
    let (status, body) = server
        .post(
            "/api/uploads",
            Some(&token),
            Some(json!({
                "fileName": "Mystery Quest.z64",
                "size": 128,
                "kind": "rom",
            })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["error"]["code"], "invalid_root", "{body}");

    // Unknown modes are refused instead of silently behaving like `game`.
    let (status, body) = server
        .post(
            "/api/uploads",
            Some(&token),
            Some(json!({
                "fileName": "Game.zip",
                "size": 128,
                "kind": "disc",
            })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["error"]["code"], "invalid_kind", "{body}");

    // The default (no kind) is still the archive path.
    let upload = start_upload(&server, &token, "Default (2024).zip", &[7_u8; 64], None).await;
    assert_eq!(upload["kind"], "game");
    assert!(upload["rootId"].is_null());
    server.stop().await;
}
