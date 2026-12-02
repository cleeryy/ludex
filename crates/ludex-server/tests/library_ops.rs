//! HTTP tests for multiple library roots (#45), the folder watcher status
//! (#44), integrity checks (#43) and media cache garbage collection (#18).

mod common;

use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use common::{nup_fixture, nup_fixture_with_title};
use ludex_server::{start, Config, ServerHandle};
use reqwest::{Client, Method, StatusCode};
use serde_json::{json, Value};
use tempfile::TempDir;

const ADMIN_PASSWORD: &str = "password123";
const MIB: usize = 1024 * 1024;

struct TestServer {
    url: String,
    client: Client,
    handle: Option<ServerHandle>,
    temp: TempDir,
    games_dir: PathBuf,
    media_dir: PathBuf,
    data_dir: PathBuf,
}

impl TestServer {
    async fn start() -> Self {
        let temp = tempfile::tempdir().expect("tempdir");
        let games_dir = temp.path().join("games");
        let data_dir = temp.path().join("data");
        let media_dir = temp.path().join("media");
        let mut config = Config::for_local(games_dir.clone(), data_dir.clone(), media_dir.clone());
        config.local_mode = false;
        config.bind = "127.0.0.1:0".parse().expect("bind");
        let handle = start(config).await.expect("server starts");
        Self {
            url: handle.url.clone(),
            client: Client::builder().build().expect("client"),
            handle: Some(handle),
            temp,
            games_dir,
            media_dir,
            data_dir,
        }
    }

    async fn setup(&self) -> String {
        let (status, body) = self
            .post(
                "/api/setup",
                None,
                Some(json!({
                    "username": "admin",
                    "password": ADMIN_PASSWORD,
                    "serverName": "Home Arcade"
                })),
            )
            .await;
        assert_eq!(status, StatusCode::OK, "{body}");
        body["token"].as_str().expect("token").to_string()
    }

    async fn request(
        &self,
        method: Method,
        path: &str,
        token: Option<&str>,
        body: Option<Value>,
    ) -> (StatusCode, Value) {
        let mut request = self.client.request(method, format!("{}{}", self.url, path));
        if let Some(token) = token {
            request = request.bearer_auth(token);
        }
        if let Some(body) = body {
            request = request.json(&body);
        }
        let response = request.send().await.expect("request");
        let status = response.status();
        let text = response.text().await.expect("body");
        let value = if text.trim().is_empty() {
            Value::Null
        } else {
            serde_json::from_str(&text).unwrap_or(Value::String(text))
        };
        (status, value)
    }

    async fn get(&self, path: &str, token: Option<&str>) -> (StatusCode, Value) {
        self.request(Method::GET, path, token, None).await
    }

    async fn post(
        &self,
        path: &str,
        token: Option<&str>,
        body: Option<Value>,
    ) -> (StatusCode, Value) {
        self.request(Method::POST, path, token, body).await
    }

    async fn patch(&self, path: &str, token: &str, body: Value) -> (StatusCode, Value) {
        self.request(Method::PATCH, path, Some(token), Some(body))
            .await
    }

    async fn delete(&self, path: &str, token: &str) -> (StatusCode, Value) {
        self.request(Method::DELETE, path, Some(token), None).await
    }

    fn write_archive(&self, dir: &Path, name: &str, fill: u8) -> PathBuf {
        std::fs::create_dir_all(dir).expect("mkdir");
        let path = dir.join(name);
        std::fs::write(&path, vec![fill; MIB + 64]).expect("write archive");
        path
    }
}

impl Drop for TestServer {
    fn drop(&mut self) {
        if let Some(handle) = self.handle.take() {
            let _ = handle.shutdown.send(());
        }
    }
}

async fn scan_status(server: &TestServer, token: &str) -> Value {
    let (status, body) = server.get("/api/library/scan", Some(token)).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    body
}

async fn wait_for_scan(server: &TestServer, token: &str) -> Value {
    for _ in 0..400 {
        let status = scan_status(server, token).await;
        if !status["running"].as_bool().unwrap_or(true) && status["finishedAt"].as_str().is_some() {
            return status;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    panic!("initial scan did not finish");
}

async fn wait_for_scan_after(server: &TestServer, token: &str, before: &str) -> Value {
    for _ in 0..400 {
        let status = scan_status(server, token).await;
        if !status["running"].as_bool().unwrap_or(true)
            && status["finishedAt"]
                .as_str()
                .is_some_and(|finished| finished != before)
        {
            return status;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    panic!("scan did not finish");
}

async fn trigger_full_scan(server: &TestServer, token: &str) -> Value {
    let before = scan_status(server, token).await["finishedAt"]
        .as_str()
        .unwrap_or_default()
        .to_string();
    for _ in 0..100 {
        let (status, body) = server.post("/api/library/scan", Some(token), None).await;
        assert_eq!(status, StatusCode::ACCEPTED, "{body}");
        if body["started"].as_bool().unwrap_or(false) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    wait_for_scan_after(server, token, &before).await
}

async fn trigger_root_scan(server: &TestServer, token: &str, root_id: i64) -> Value {
    let before = scan_status(server, token).await["finishedAt"]
        .as_str()
        .unwrap_or_default()
        .to_string();
    for _ in 0..100 {
        let (status, body) = server
            .post(
                &format!("/api/library/roots/{root_id}/scan"),
                Some(token),
                None,
            )
            .await;
        assert_eq!(status, StatusCode::ACCEPTED, "{body}");
        assert_eq!(body["rootId"], root_id);
        if body["started"].as_bool().unwrap_or(false) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    wait_for_scan_after(server, token, &before).await
}

async fn roots(server: &TestServer, token: &str) -> Vec<Value> {
    let (status, body) = server.get("/api/library/roots", Some(token)).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    body.as_array().cloned().unwrap_or_default()
}

#[tokio::test]
async fn roots_are_admin_only_and_root_one_is_backfilled() {
    let server = TestServer::start().await;
    let token = server.setup().await;
    wait_for_scan(&server, &token).await;

    let (status, body) = server.get("/api/library/roots", None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "{body}");

    let roots = roots(&server, &token).await;
    assert_eq!(roots.len(), 1, "{roots:?}");
    assert_eq!(
        roots[0]["path"].as_str(),
        Some(server.games_dir.display().to_string().as_str())
    );
    assert_eq!(roots[0]["enabled"], true);
    assert_eq!(roots[0]["available"], true);
    assert_eq!(roots[0]["versionCount"], 0);
}

#[tokio::test]
async fn roots_can_be_added_scanned_updated_and_removed() {
    let server = TestServer::start().await;
    let token = server.setup().await;
    wait_for_scan(&server, &token).await;

    let extra = server.temp.path().join("retro");
    std::fs::create_dir_all(&extra).expect("mkdir");
    let (status, created) = server
        .post(
            "/api/library/roots",
            Some(&token),
            Some(json!({ "path": extra.display().to_string(), "label": "Retro" })),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{created}");
    let root_id = created["id"].as_i64().expect("id");
    assert_eq!(created["label"], "Retro");
    assert_eq!(created["enabled"], true);
    assert_eq!(created["versionCount"], 0);
    // #290: the default free-space floor is 5 GiB, the root is online.
    assert_eq!(created["minFreeBytes"], 5_u64 * 1024 * 1024 * 1024);
    assert_eq!(created["offline"], false);

    // Duplicate path and relative paths are rejected.
    let (status, body) = server
        .post(
            "/api/library/roots",
            Some(&token),
            Some(json!({ "path": extra.display().to_string() })),
        )
        .await;
    assert_eq!(status, StatusCode::CONFLICT, "{body}");
    assert_eq!(body["error"]["code"], "root_exists");
    let (status, body) = server
        .post(
            "/api/library/roots",
            Some(&token),
            Some(json!({ "path": "relative/games" })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["error"]["code"], "invalid_root_path");

    server.write_archive(&extra, "Celeste (2018).zip", 3);
    trigger_root_scan(&server, &token, root_id).await;

    let after = roots(&server, &token).await;
    let root = after
        .iter()
        .find(|root| root["id"].as_i64() == Some(root_id))
        .expect("root");
    assert_eq!(root["versionCount"], 1, "{root}");
    assert!(root["lastScanAt"].as_str().is_some(), "{root}");

    let (_, games) = server.get("/api/games", Some(&token)).await;
    let titles: Vec<&str> = games["items"]
        .as_array()
        .expect("items")
        .iter()
        .filter_map(|game| game["title"].as_str())
        .collect();
    assert!(
        titles.iter().any(|title| title.contains("Celeste")),
        "{titles:?}"
    );

    let (status, updated) = server
        .patch(
            &format!("/api/library/roots/{root_id}"),
            &token,
            json!({ "label": "Retro archive", "enabled": false }),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{updated}");
    assert_eq!(updated["label"], "Retro archive");
    assert_eq!(updated["enabled"], false);

    // #290: the floor is configurable per root and a mount re-check answers
    // with the refreshed view without rescanning.
    let (status, floored) = server
        .patch(
            &format!("/api/library/roots/{root_id}"),
            &token,
            json!({ "minFreeBytes": 1024_u64 * 1024 * 1024 }),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{floored}");
    assert_eq!(floored["minFreeBytes"], 1024_u64 * 1024 * 1024);
    // A floor edit must not flip an offline root back online by itself; this
    // root lives on the test's root filesystem, so it stays online.
    assert_eq!(floored["enabled"], false);
    let (status, remounted) = server
        .post(
            &format!("/api/library/roots/{root_id}/mount"),
            Some(&token),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{remounted}");
    assert_eq!(remounted["minFreeBytes"], 1024_u64 * 1024 * 1024);
    assert_eq!(remounted["offline"], false);
    let (status, body) = server
        .patch(
            &format!("/api/library/roots/{root_id}"),
            &token,
            json!({ "minFreeBytes": 2_000_000_000_000_u64 }),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["error"]["code"], "invalid_min_free_bytes");

    // A non-empty root requires an explicit force.
    let (status, body) = server
        .delete(&format!("/api/library/roots/{root_id}"), &token)
        .await;
    assert_eq!(status, StatusCode::CONFLICT, "{body}");
    assert_eq!(body["error"]["code"], "root_not_empty");

    let (status, body) = server
        .delete(&format!("/api/library/roots/{root_id}?force=true"), &token)
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    let after = roots(&server, &token).await;
    assert!(after
        .iter()
        .all(|root| root["id"].as_i64() != Some(root_id)));

    // Removing a root marks its versions missing and keeps the game rows
    // (#210): the default library hides titles with no available archive, the
    // `status=all` view still lists them for an administrator to repair.
    let (_, hidden) = server.get("/api/games", Some(&token)).await;
    assert_eq!(hidden["total"], 0, "{hidden}");
    let (_, games) = server.get("/api/games?status=all", Some(&token)).await;
    assert_eq!(games["total"], 1, "{games}");
    assert_eq!(games["items"][0]["status"], "missing", "{games}");
}

#[tokio::test]
async fn mirrored_archives_are_indexed_once() {
    let server = TestServer::start().await;
    let token = server.setup().await;
    wait_for_scan(&server, &token).await;

    let mirror = server.temp.path().join("mirror");
    std::fs::create_dir_all(&mirror).expect("mkdir");
    let (status, created) = server
        .post(
            "/api/library/roots",
            Some(&token),
            Some(json!({ "path": mirror.display().to_string(), "label": "Mirror" })),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{created}");

    // Same name, same bytes: the second copy is a mirror and must not create a
    // second version.
    server.write_archive(&server.games_dir, "Halo (2001).zip", 9);
    server.write_archive(&mirror, "Halo (2001).zip", 9);
    trigger_full_scan(&server, &token).await;

    let (_, games) = server.get("/api/games", Some(&token)).await;
    assert_eq!(games["total"], 1, "{games}");
    let game_id = games["items"][0]["id"].as_i64().expect("id");
    let (status, detail) = server
        .get(&format!("/api/games/{game_id}"), Some(&token))
        .await;
    assert_eq!(status, StatusCode::OK, "{detail}");
    assert_eq!(
        detail["versions"].as_array().map(Vec::len),
        Some(1),
        "{detail}"
    );
}

#[tokio::test]
async fn missing_root_keeps_games_and_reports_the_root_unavailable() {
    let server = TestServer::start().await;
    let token = server.setup().await;
    wait_for_scan(&server, &token).await;

    let external = server.temp.path().join("usb-disk");
    std::fs::create_dir_all(&external).expect("mkdir");
    let (status, created) = server
        .post(
            "/api/library/roots",
            Some(&token),
            Some(json!({ "path": external.display().to_string(), "label": "USB" })),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{created}");
    let root_id = created["id"].as_i64().expect("id");
    server.write_archive(&external, "Chrono Trigger (1995).zip", 5);
    trigger_root_scan(&server, &token, root_id).await;

    // Simulate an unplugged disk.
    std::fs::rename(&external, server.temp.path().join("usb-disk-unmounted")).expect("rename");
    trigger_full_scan(&server, &token).await;

    let after = roots(&server, &token).await;
    let root = after
        .iter()
        .find(|root| root["id"].as_i64() == Some(root_id))
        .expect("root");
    assert_eq!(root["available"], false, "{root}");
    assert!(root["lastError"].as_str().is_some(), "{root}");

    // The game and its version are preserved: the disk is gone, not the game.
    // The default list hides it; the detail still names the unavailable file.
    let (_, hidden) = server.get("/api/games", Some(&token)).await;
    assert_eq!(hidden["total"], 0, "{hidden}");
    let (_, games) = server.get("/api/games?status=missing", Some(&token)).await;
    assert_eq!(games["total"], 1, "{games}");
    assert_eq!(games["items"][0]["status"], "missing", "{games}");
    let game_id = games["items"][0]["id"].as_i64().expect("id");
    let (_, detail) = server
        .get(&format!("/api/games/{game_id}"), Some(&token))
        .await;
    assert_eq!(
        detail["versions"].as_array().map(Vec::len),
        Some(0),
        "{detail}"
    );
    let missing = detail["missingVersions"].as_array().expect("missing");
    assert_eq!(missing.len(), 1, "{detail}");
    assert_eq!(missing[0]["rootUnavailable"], true, "{detail}");

    // Downloads surface a dedicated error instead of "file not found".
    let version_id = missing[0]["id"].as_i64().expect("version");
    let (status, body) = server
        .get(
            &format!("/api/games/{game_id}/download?versionId={version_id}"),
            Some(&token),
        )
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{body}");
    assert_eq!(body["error"]["code"], "root_unavailable");
}

#[tokio::test]
async fn watcher_status_is_reported_when_disabled() {
    let server = TestServer::start().await;
    let token = server.setup().await;
    wait_for_scan(&server, &token).await;

    let (status, body) = server.get("/api/library/watcher", Some(&token)).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["enabled"], false);
    assert!(body["roots"].as_array().expect("roots").is_empty());
    assert_eq!(body["pending"], false);

    let (status, _) = server.get("/api/library/watcher", None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn integrity_check_runs_and_reports_findings() {
    let server = TestServer::start().await;
    let token = server.setup().await;
    wait_for_scan(&server, &token).await;

    let archive = server.write_archive(&server.games_dir, "Celeste (2018).zip", 1);
    trigger_full_scan(&server, &token).await;

    let (status, created) = server
        .post(
            "/api/integrity/check",
            Some(&token),
            Some(json!({ "scope": "archives" })),
        )
        .await;
    assert_eq!(status, StatusCode::ACCEPTED, "{created}");
    let report_id = created["reportId"].as_i64().expect("reportId");
    assert_eq!(created["status"], "running");

    let report = wait_for_report(&server, &token, report_id).await;
    assert_eq!(report["report"]["status"], "completed", "{report}");
    assert!(report["report"]["checked"].as_i64().unwrap_or(0) >= 1);
    assert_eq!(report["report"]["findingsCount"], 0, "{report}");
    assert!(report["findings"].as_array().expect("findings").is_empty());

    // Truncating the archive keeps its indexed size: the next run reports it.
    std::fs::write(&archive, vec![1_u8; 100]).expect("truncate");
    let (status, created) = server
        .post("/api/integrity/check", Some(&token), Some(json!({})))
        .await;
    assert_eq!(status, StatusCode::ACCEPTED, "{created}");
    let report_id = created["reportId"].as_i64().expect("reportId");
    let report = wait_for_report(&server, &token, report_id).await;
    assert_eq!(report["report"]["findingsCount"], 1, "{report}");
    assert_eq!(report["findings"][0]["kind"], "size_mismatch", "{report}");
    assert_eq!(report["findings"][0]["targetType"], "archive");

    let (status, list) = server
        .get("/api/integrity/reports?limit=5", Some(&token))
        .await;
    assert_eq!(status, StatusCode::OK, "{list}");
    assert!(!list.as_array().expect("reports").is_empty());
    let (status, _) = server
        .get("/api/integrity/reports/999999", Some(&token))
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

async fn wait_for_report(server: &TestServer, token: &str, report_id: i64) -> Value {
    for _ in 0..400 {
        let (status, body) = server
            .get(&format!("/api/integrity/reports/{report_id}"), Some(token))
            .await;
        assert_eq!(status, StatusCode::OK, "{body}");
        if body["report"]["status"].as_str() != Some("running") {
            return body;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    panic!("integrity report did not finish");
}

#[tokio::test]
async fn media_gc_dry_run_then_deletes_orphans() {
    let server = TestServer::start().await;
    let token = server.setup().await;
    wait_for_scan(&server, &token).await;

    let orphan = server.media_dir.join("orphan.jpg");
    std::fs::write(&orphan, vec![0_u8; 256]).expect("write orphan");
    age_file(&orphan, Duration::from_secs(48 * 3_600));

    let (status, dry) = server.post("/api/media/gc", Some(&token), None).await;
    assert_eq!(status, StatusCode::OK, "{dry}");
    assert_eq!(dry["dryRun"], true);
    assert_eq!(dry["orphanFiles"], 1, "{dry}");
    assert_eq!(dry["deletedFiles"], 0, "{dry}");
    assert!(orphan.exists(), "dry run must not delete");

    let (status, real) = server
        .post("/api/media/gc?dryRun=false", Some(&token), None)
        .await;
    assert_eq!(status, StatusCode::OK, "{real}");
    assert_eq!(real["deletedFiles"], 1, "{real}");
    assert_eq!(real["deletedBytes"], 256, "{real}");
    assert!(!orphan.exists(), "orphan should be deleted");

    let (status, _) = server.post("/api/media/gc", None, None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

fn age_file(path: &Path, age: Duration) {
    let file = std::fs::OpenOptions::new()
        .write(true)
        .open(path)
        .expect("open");
    file.set_modified(SystemTime::now() - age)
        .expect("set modification time");
}

/// #290: a root that was offline and reconnects with the same mount identity
/// reuses its index. The missing sweep must not touch its versions: it did not
/// walk them, so they are not gone.
#[tokio::test]
async fn a_reconnected_root_reuses_its_index_without_marking_versions_missing() {
    let server = TestServer::start().await;
    let token = server.setup().await;
    wait_for_scan(&server, &token).await;

    let nas = server.temp.path().join("nas-games");
    std::fs::create_dir_all(&nas).expect("mkdir");
    server.write_archive(&nas, "Celeste (2018).zip", 4);
    let (status, created) = server
        .post(
            "/api/library/roots",
            Some(&token),
            Some(json!({ "path": nas.display().to_string(), "label": "NAS" })),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{created}");
    let root_id = created["id"].as_i64().expect("id");
    trigger_root_scan(&server, &token, root_id).await;
    let after = roots(&server, &token).await;
    let root = after
        .iter()
        .find(|root| root["id"].as_i64() == Some(root_id))
        .expect("root");
    assert_eq!(root["versionCount"], 1, "{root}");
    let last_scan = root["lastScanAt"].as_str().expect("lastScanAt").to_string();

    // Simulate the drive being unplugged: the app marked the root offline and
    // its versions root_unavailable. The mount identity is unchanged.
    let ensured = ludex_server::mounts::ensure(&ludex_server::mounts::HostProbe, &nas);
    let identity = match ensured.status {
        ludex_server::mounts::MountStatus::Online { identity, .. } => identity,
        other => panic!("expected an online root, got {other:?}"),
    };
    let pool = ludex_server::db::connect_with(
        &ludex_server::config::default_database_url(&server.data_dir),
        1,
    )
    .await
    .expect("database");
    ludex_server::db::query(
        "UPDATE library_roots SET offline = 1, available = 0,
            last_error = 'The library at /nas-games is offline', mount_device_id = ?,
            mount_marker = ?, last_scan_at = ? WHERE id = ?",
    )
    .bind(identity.device_id.to_string())
    .bind(identity.marker.map(|value| value.to_string()))
    .bind(&last_scan)
    .bind(root_id)
    .execute(&pool)
    .await
    .expect("mark offline");
    ludex_server::db::query(
        "UPDATE game_versions SET root_unavailable = 1, missing = 0 WHERE root_id = ?",
    )
    .bind(root_id)
    .execute(&pool)
    .await
    .expect("flag versions");

    // A scheduled full scan sees the root back, with the same identity.
    trigger_full_scan(&server, &token).await;

    let roots_after = roots(&server, &token).await;
    let root_after = roots_after
        .iter()
        .find(|root| root["id"].as_i64() == Some(root_id))
        .expect("root");
    assert_eq!(root_after["offline"], false, "{root_after}");
    assert_eq!(
        root_after["lastScanAt"].as_str(),
        Some(last_scan.as_str()),
        "a resumed root must not be recorded as rescanned: {root_after}"
    );

    let (missing, unavailable) = ludex_server::db::query_as::<(i64, i64)>(
        "SELECT missing, root_unavailable FROM game_versions WHERE root_id = ?",
    )
    .bind(root_id)
    .fetch_one(&pool)
    .await
    .expect("version state");
    assert_eq!(
        (missing, unavailable),
        (0, 0),
        "the reconnected index kept its versions"
    );
    pool.close().await;
}

/// Big-endian synthetic N64 image: magic at 0, internal title at 0x20, game
/// code at 0x3B and the revision byte at 0x3F, where a real cartridge keeps
/// them.
fn n64_fixture(revision: u8) -> Vec<u8> {
    n64_fixture_with_code(b"NZLE", revision)
}

fn n64_fixture_with_code(code: &[u8; 4], revision: u8) -> Vec<u8> {
    let mut rom = vec![0_u8; 0x2000];
    rom[0..4].copy_from_slice(&[0x80, 0x37, 0x12, 0x40]);
    rom[0x20..0x2D].copy_from_slice(b"MYSTERY QUEST");
    rom[0x2D..0x34].fill(b' ');
    rom[0x3B..0x3F].copy_from_slice(code);
    rom[0x3F] = revision;
    for (index, byte) in rom[0x40..].iter_mut().enumerate() {
        *byte = (index % 241) as u8;
    }
    rom
}

/// A ROM dropped into a `rom` root is identified from its header (not its file
/// name) and the identity is exposed on `GameDetail`; a file whose header cannot
/// be read stays indexed with `romIdentity: null`.
#[tokio::test]
async fn rom_root_headers_are_identified_and_exposed_on_the_game_detail() {
    let server = TestServer::start().await;
    let token = server.setup().await;
    wait_for_scan(&server, &token).await;

    let roms = server.temp.path().join("roms");
    std::fs::create_dir_all(&roms).expect("mkdir");
    std::fs::write(roms.join("Mystery Quest.z64"), n64_fixture(2)).expect("n64");
    // Supported extension, no plausible header: indexed, never identified.
    std::fs::write(roms.join("Broken.gba"), vec![0_u8; 0x200]).expect("broken");

    let (status, created) = server
        .post(
            "/api/library/roots",
            Some(&token),
            Some(json!({
                "path": roms.display().to_string(),
                "label": "Retro",
                "kind": "rom"
            })),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{created}");
    let root_id = created["id"].as_i64().expect("root id");
    trigger_root_scan(&server, &token, root_id).await;

    let (status, games) = server
        .get("/api/games?kind=rom&limit=50", Some(&token))
        .await;
    assert_eq!(status, StatusCode::OK, "{games}");
    let games = games["items"].as_array().expect("items");
    assert_eq!(games.len(), 2, "{games:?}");

    let identified = games
        .iter()
        .find(|game| game["title"] == "Mystery Quest")
        .expect("identified rom");
    let (status, detail) = server
        .get(
            &format!("/api/games/{}", identified["id"].as_i64().expect("id")),
            Some(&token),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{detail}");
    let identity = &detail["romIdentity"];
    assert_eq!(identity["platform"], "n64", "{detail}");
    assert_eq!(identity["gameCode"], "NZLE", "{detail}");
    assert_eq!(identity["headerTitle"], "MYSTERY QUEST", "{detail}");
    assert_eq!(identity["region"], "USA", "{detail}");
    assert_eq!(identity["revision"], 2, "{detail}");
    assert_eq!(identity["byteOrder"], "bigEndian", "{detail}");
    assert_eq!(identity["confidence"], "certain", "{detail}");
    assert_eq!(
        identity["canonicalSha256"].as_str().map(str::len),
        Some(64),
        "{detail}"
    );

    let broken = games
        .iter()
        .find(|game| game["title"] == "Broken")
        .expect("broken rom indexed");
    let (status, detail) = server
        .get(
            &format!("/api/games/{}", broken["id"].as_i64().expect("id")),
            Some(&token),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{detail}");
    assert!(detail["romIdentity"].is_null(), "{detail}");
    assert_eq!(detail["kind"], "rom", "{detail}");

    // A rescan updates in place: two games and their two identities survive.
    trigger_root_scan(&server, &token, root_id).await;
    let pool = ludex_server::db::connect(&ludex_server::config::default_database_url(
        &server.data_dir,
    ))
    .await
    .expect("test database");
    let identities: i64 = ludex_server::db::query_scalar("SELECT COUNT(*) FROM rom_identities")
        .fetch_one(&pool)
        .await
        .expect("identity count");
    assert_eq!(identities, 1, "a rescan must update, not duplicate");
    pool.close().await;
}

/// A `.nup` dropped into a `rom` root is identified as a Switch 2 container:
/// `nupIdentity` carries the build id and packages while `romIdentity` stays
/// null, cartridges keep `romIdentity` with `nupIdentity: null`, and a rescan
/// never duplicates a row.
#[tokio::test]
async fn nup_container_is_identified_and_exposed_alongside_cartridge_headers() {
    let server = TestServer::start().await;
    let token = server.setup().await;
    wait_for_scan(&server, &token).await;

    let roms = server.temp.path().join("roms");
    std::fs::create_dir_all(&roms).expect("mkdir");
    let build_id = [0x5A_u8; 32];
    std::fs::write(roms.join("Mario Kart World.nup"), nup_fixture(build_id)).expect("nup");
    std::fs::write(roms.join("Mystery Quest.z64"), n64_fixture(2)).expect("n64");

    let (status, created) = server
        .post(
            "/api/library/roots",
            Some(&token),
            Some(json!({
                "path": roms.display().to_string(),
                "label": "Switch 2",
                "kind": "rom"
            })),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{created}");
    let root_id = created["id"].as_i64().expect("root id");
    trigger_root_scan(&server, &token, root_id).await;

    let (status, games) = server
        .get("/api/games?kind=rom&limit=50", Some(&token))
        .await;
    assert_eq!(status, StatusCode::OK, "{games}");
    let games = games["items"].as_array().expect("items");
    assert_eq!(games.len(), 2, "{games:?}");

    let container = games
        .iter()
        .find(|game| game["title"] == "Mario Kart World")
        .expect("switch 2 container");
    let (status, detail) = server
        .get(
            &format!("/api/games/{}", container["id"].as_i64().expect("id")),
            Some(&token),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{detail}");
    assert_eq!(detail["platform"], "switch2", "{detail}");
    assert!(detail["romIdentity"].is_null(), "{detail}");
    let identity = &detail["nupIdentity"];
    assert_eq!(identity["formatMajor"], 1, "{detail}");
    assert_eq!(
        identity["buildId"].as_str(),
        Some(hex::encode(build_id).as_str()),
        "{detail}"
    );
    let titles = identity["titles"].as_array().expect("titles");
    assert_eq!(titles.len(), 1, "{detail}");
    assert_eq!(titles[0]["kind"], 0, "{detail}");
    assert_eq!(titles[0]["id"], "0100000000000000", "{detail}");
    assert_eq!(titles[0]["version"], 655_360, "{detail}");

    // Cartridges are untouched by the NUP path: header identity only.
    let cartridge = games
        .iter()
        .find(|game| game["title"] == "Mystery Quest")
        .expect("n64 cartridge");
    let (status, detail) = server
        .get(
            &format!("/api/games/{}", cartridge["id"].as_i64().expect("id")),
            Some(&token),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{detail}");
    assert_eq!(detail["romIdentity"]["gameCode"], "NZLE", "{detail}");
    assert!(detail["nupIdentity"].is_null(), "{detail}");

    // A rescan updates in place: one NUP identity, one ROM identity.
    trigger_root_scan(&server, &token, root_id).await;
    let pool = ludex_server::db::connect(&ludex_server::config::default_database_url(
        &server.data_dir,
    ))
    .await
    .expect("test database");
    let nup_identities: i64 = ludex_server::db::query_scalar("SELECT COUNT(*) FROM nup_identities")
        .fetch_one(&pool)
        .await
        .expect("nup identity count");
    assert_eq!(nup_identities, 1, "a rescan must update, not duplicate");
    let rom_identities: i64 = ludex_server::db::query_scalar("SELECT COUNT(*) FROM rom_identities")
        .fetch_one(&pool)
        .await
        .expect("rom identity count");
    assert_eq!(rom_identities, 1, "a cartridge must stay in rom_identities");
    pool.close().await;
}

/// `GET /api/games/{id}/recomp` reads the stored identity, never the client:
/// a supported `.nup` build, the same program with another build, a published
/// Pokopia build, an N64 cartridge matched by game code, and unknown dumps.
#[tokio::test]
async fn recomp_candidates_are_matched_from_the_stored_identity() {
    let server = TestServer::start().await;
    let token = server.setup().await;
    wait_for_scan(&server, &token).await;

    let roms = server.temp.path().join("recomp-roms");
    std::fs::create_dir_all(&roms).expect("mkdir");
    // Longshot accepts build prefix e0f3ccfa for the OoT Switch 2 program.
    let mut longshot_build = [0_u8; 32];
    longshot_build[..4].copy_from_slice(&[0xE0, 0xF3, 0xCC, 0xFA]);
    std::fs::write(
        roms.join("Ocarina of Time.nup"),
        nup_fixture_with_title(longshot_build, 0x0400_4860_24DE_C000),
    )
    .expect("nup");
    // Same program, another build: the title must not be grouped with the
    // supported dump, so it gets its own file name.
    std::fs::write(
        roms.join("Old Ocarina Dump.nup"),
        nup_fixture_with_title([0xAB; 32], 0x0400_4860_24DE_C000),
    )
    .expect("nup");
    let pokopia_build = hex::decode("76a489f3bd3642fa5e18bd83d32c98bacc5f7d0e").expect("hex");
    let mut pokopia = [0_u8; 32];
    // The project publishes the first 20 bytes; the module id is 32 bytes.
    pokopia[..pokopia_build.len()].copy_from_slice(&pokopia_build);
    std::fs::write(
        roms.join("Pokopia.nup"),
        nup_fixture_with_title(pokopia, 0x0400_A3A0_1EE4_C000),
    )
    .expect("nup");
    // N64 US Banjo-Kazooie: matched by game code only.
    std::fs::write(
        roms.join("Banjo-Kazooie.z64"),
        n64_fixture_with_code(b"NBKE", 0),
    )
    .expect("n64");
    // A cartridge no catalog entry knows.
    std::fs::write(roms.join("Mystery Quest.z64"), n64_fixture(2)).expect("n64");

    let (status, created) = server
        .post(
            "/api/library/roots",
            Some(&token),
            Some(json!({
                "path": roms.display().to_string(),
                "label": "Recomp",
                "kind": "rom"
            })),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{created}");
    trigger_root_scan(&server, &token, created["id"].as_i64().expect("root id")).await;

    let (status, games) = server
        .get("/api/games?kind=rom&limit=50", Some(&token))
        .await;
    assert_eq!(status, StatusCode::OK, "{games}");
    let games = games["items"].as_array().expect("items");
    let game_id = |title: &str| {
        games
            .iter()
            .find(|game| game["title"] == title)
            .unwrap_or_else(|| panic!("missing {title}: {games:?}"))["id"]
            .as_i64()
            .expect("id")
    };

    let supported = recomp_candidates(&server, &token, game_id("Ocarina of Time")).await;
    let candidates = supported["candidates"].as_array().expect("candidates");
    assert_eq!(candidates.len(), 1, "{supported}");
    assert_eq!(
        candidates[0]["entry"]["id"], "longshot-oot-switch2",
        "{supported}"
    );
    assert_eq!(
        candidates[0]["entry"]["project"]["license"], "GPL-3.0-or-later",
        "{supported}"
    );
    assert_eq!(candidates[0]["verdict"], "supported", "{supported}");
    assert!(
        candidates[0]["reason"]
            .as_str()
            .is_some_and(|reason| reason.contains("e0f3ccfa")),
        "{supported}"
    );

    let older = recomp_candidates(&server, &token, game_id("Old Ocarina Dump")).await;
    let candidates = older["candidates"].as_array().expect("candidates");
    assert_eq!(candidates.len(), 1, "{older}");
    assert_eq!(
        candidates[0]["entry"]["id"], "longshot-oot-switch2",
        "{older}"
    );
    assert_eq!(candidates[0]["verdict"], "differentBuild", "{older}");

    let pokopia = recomp_candidates(&server, &token, game_id("Pokopia")).await;
    let candidates = pokopia["candidates"].as_array().expect("candidates");
    assert_eq!(candidates.len(), 1, "{pokopia}");
    assert_eq!(
        candidates[0]["entry"]["id"], "recompia-pokopia-switch2",
        "{pokopia}"
    );
    assert_eq!(candidates[0]["verdict"], "supported", "{pokopia}");

    let banjo = recomp_candidates(&server, &token, game_id("Banjo-Kazooie")).await;
    let candidates = banjo["candidates"].as_array().expect("candidates");
    assert_eq!(candidates.len(), 1, "{banjo}");
    assert_eq!(
        candidates[0]["entry"]["id"], "lighthouse-banjo-kazooie",
        "{banjo}"
    );
    assert_eq!(candidates[0]["verdict"], "supported", "{banjo}");

    let unknown = recomp_candidates(&server, &token, game_id("Mystery Quest")).await;
    assert_eq!(
        unknown["candidates"].as_array().map(Vec::len),
        Some(0),
        "{unknown}"
    );

    // Non-ROM games answer with an empty list instead of a 404.
    let now = "2026-12-02T00:00:00Z";
    let pool = ludex_server::db::connect(&ludex_server::config::default_database_url(
        &server.data_dir,
    ))
    .await
    .expect("test database");
    let archive_game: i64 = ludex_server::db::query(
        "INSERT INTO games (title, sort_title, kind, created_at, updated_at)
         VALUES (?, ?, 'game', ?, ?)",
    )
    .bind("Archive Game")
    .bind("archive game")
    .bind(now)
    .bind(now)
    .returning_id(&pool)
    .await
    .expect("archive game");
    pool.close().await;
    let archive = recomp_candidates(&server, &token, archive_game).await;
    assert_eq!(
        archive["candidates"].as_array().map(Vec::len),
        Some(0),
        "{archive}"
    );

    // Unknown game: the usual 404; no token: 401.
    let (status, body) = server.get("/api/games/999999/recomp", Some(&token)).await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{body}");
    assert_eq!(body["error"]["code"], "game_not_found", "{body}");
    let (status, body) = server.get("/api/games/999999/recomp", None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "{body}");
}

async fn recomp_candidates(server: &TestServer, token: &str, game_id: i64) -> Value {
    let (status, body) = server
        .get(&format!("/api/games/{game_id}/recomp"), Some(token))
        .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    body
}
