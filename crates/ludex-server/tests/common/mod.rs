//! Shared harness for the HTTP integration tests.
#![allow(dead_code)]

use std::path::PathBuf;
use std::time::Duration;

use ludex_server::{start, Config, ServerHandle};
use reqwest::{Client, Method, StatusCode};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tempfile::TempDir;

pub const ADMIN_PASSWORD: &str = "password123";

pub struct TestServer {
    pub url: String,
    pub data_dir: PathBuf,
    pub games_dir: PathBuf,
    pub client: Client,
    handle: Option<ServerHandle>,
    #[allow(dead_code)]
    temp: TempDir,
}

impl TestServer {
    pub async fn start() -> Self {
        Self::start_with(|_| {}).await
    }

    pub async fn start_with(configure: impl FnOnce(&mut Config)) -> Self {
        let temp = tempfile::tempdir().expect("tempdir");
        let games_dir = temp.path().join("games");
        let data_dir = temp.path().join("data");
        let media_dir = temp.path().join("media");
        let mut config = Config::for_local(games_dir.clone(), data_dir.clone(), media_dir);
        config.local_mode = false;
        config.bind = "127.0.0.1:0".parse().expect("bind");
        configure(&mut config);
        let handle = start(config).await.expect("server starts");
        Self {
            url: handle.url.clone(),
            data_dir,
            games_dir,
            client: Client::builder()
                .timeout(Duration::from_secs(30))
                .build()
                .expect("client"),
            handle: Some(handle),
            temp,
        }
    }

    pub async fn stop(mut self) {
        if let Some(handle) = self.handle.take() {
            let _ = handle.shutdown.send(());
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    pub async fn request(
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

    pub async fn get(&self, path: &str, token: Option<&str>) -> (StatusCode, Value) {
        self.request(Method::GET, path, token, None).await
    }

    pub async fn post(
        &self,
        path: &str,
        token: Option<&str>,
        body: Option<Value>,
    ) -> (StatusCode, Value) {
        self.request(Method::POST, path, token, body).await
    }

    pub async fn put(&self, path: &str, token: &str, body: Value) -> (StatusCode, Value) {
        self.request(Method::PUT, path, Some(token), Some(body))
            .await
    }

    pub async fn patch(&self, path: &str, token: &str, body: Value) -> (StatusCode, Value) {
        self.request(Method::PATCH, path, Some(token), Some(body))
            .await
    }

    pub async fn delete(&self, path: &str, token: &str) -> (StatusCode, Value) {
        self.request(Method::DELETE, path, Some(token), None).await
    }

    pub async fn put_bytes(&self, path: &str, token: &str, body: Vec<u8>) -> (StatusCode, Value) {
        let response = self
            .client
            .put(format!("{}{}", self.url, path))
            .bearer_auth(token)
            .body(body)
            .send()
            .await
            .expect("request");
        let status = response.status();
        let text = response.text().await.expect("body");
        let value = if text.trim().is_empty() {
            Value::Null
        } else {
            serde_json::from_str(&text).unwrap_or(Value::String(text))
        };
        (status, value)
    }

    pub async fn setup(&self) -> (String, Value) {
        let (status, body) = self
            .post(
                "/api/setup",
                None,
                Some(json!({
                    "username": "admin",
                    "password": ADMIN_PASSWORD,
                    "serverName": "Test Arcade"
                })),
            )
            .await;
        assert_eq!(status, StatusCode::OK, "{body}");
        let token = body["token"].as_str().expect("token").to_string();
        wait_for_scan(self, &token).await;
        (token, body["user"].clone())
    }

    pub async fn login(&self, username: &str, password: &str) -> (StatusCode, Value) {
        self.post(
            "/api/auth/login",
            None,
            Some(json!({ "username": username, "password": password })),
        )
        .await
    }

    pub async fn create_user(
        &self,
        admin_token: &str,
        username: &str,
        password: &str,
        role: &str,
    ) -> Value {
        let (status, body) = self
            .post(
                "/api/users",
                Some(admin_token),
                Some(json!({ "username": username, "password": password, "role": role })),
            )
            .await;
        assert_eq!(status, StatusCode::CREATED, "{body}");
        body
    }

    /// Writes a fake archive into the library root and scans it.
    pub async fn add_game(&self, token: &str, name: &str, size: usize) -> i64 {
        let path = self.games_dir.join(name);
        std::fs::write(&path, vec![7_u8; size]).expect("write game");
        run_scan(self, token).await;
        let (status, games) = self.get("/api/games?limit=100", Some(token)).await;
        assert_eq!(status, StatusCode::OK, "{games}");
        let id = games["items"]
            .as_array()
            .expect("items")
            .iter()
            .find(|game| {
                game["title"]
                    .as_str()
                    .is_some_and(|title| name.starts_with(title))
            })
            .map(|game| game["id"].as_i64().expect("id"))
            .unwrap_or_else(|| {
                // Fall back to the newest game when the parsed title differs.
                games["items"]
                    .as_array()
                    .and_then(|items| items.first())
                    .and_then(|game| game["id"].as_i64())
                    .expect("game id")
            });
        id
    }
}

impl Drop for TestServer {
    fn drop(&mut self) {
        if let Some(handle) = self.handle.take() {
            let _ = handle.shutdown.send(());
        }
    }
}

pub async fn scan_status(server: &TestServer, token: &str) -> Value {
    let (status, body) = server.get("/api/library/scan", Some(token)).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    body
}

pub async fn wait_for_scan(server: &TestServer, token: &str) {
    for _ in 0..600 {
        let status = scan_status(server, token).await;
        if !status["running"].as_bool().unwrap_or(true) && status["finishedAt"].as_str().is_some() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    panic!("scan did not finish");
}

pub async fn run_scan(server: &TestServer, token: &str) {
    wait_for_scan(server, token).await;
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
    for _ in 0..600 {
        let status = scan_status(server, token).await;
        if !status["running"].as_bool().unwrap_or(true)
            && status["finishedAt"].as_str() != Some(before.as_str())
        {
            return;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    panic!("manual scan did not finish");
}

/// Builds a format 1 `.nup` container holding one base package whose
/// `exefs/main` NSO carries `build_id`.
///
/// Mirrors the writer helper in `ludex_core::nup` tests, trimmed to the one
/// package the server needs: superblock, TOC (`root/exefs/main`), one raw NSO
/// extent.
pub fn nup_fixture(build_id: [u8; 32]) -> Vec<u8> {
    nup_fixture_with_title(build_id, 0x0100_0000_0000_0000)
}

/// A `.nup` fixture carrying `build_id` and one base package named `title_id`.
pub fn nup_fixture_with_title(build_id: [u8; 32], title_id: u64) -> Vec<u8> {
    const SUPERBLOCK: usize = 0x80;
    const TOC_HEADER: u64 = 0x30;
    const PACKAGE_RECORD: u64 = 0x40;
    const DIR_RECORD: u64 = 0x18;
    const FILE_RECORD: u64 = 0x50;

    fn put_u16(bytes: &mut [u8], at: usize, value: u16) {
        bytes[at..at + 2].copy_from_slice(&value.to_le_bytes());
    }
    fn put_u32(bytes: &mut [u8], at: usize, value: u32) {
        bytes[at..at + 4].copy_from_slice(&value.to_le_bytes());
    }
    fn put_u64(bytes: &mut [u8], at: usize, value: u64) {
        bytes[at..at + 8].copy_from_slice(&value.to_le_bytes());
    }
    fn align16(value: u64) -> u64 {
        (value + 15) & !15
    }
    fn push_name(pool: &mut Vec<u8>, name: &str) -> (u32, u32) {
        let offset = pool.len() as u32;
        pool.extend_from_slice(name.as_bytes());
        (offset, name.len() as u32)
    }

    let mut nso = vec![0_u8; 0x100];
    nso[..4].copy_from_slice(b"NSO0");
    nso[0x40..0x60].copy_from_slice(&build_id);

    let mut pool = Vec::new();
    let root = push_name(&mut pool, "root");
    let exefs = push_name(&mut pool, "exefs");
    let main = push_name(&mut pool, "main");

    let dir_count = 2_u64;
    let file_count = 1_u64;
    let packages_at = TOC_HEADER;
    let dirs_at = packages_at + PACKAGE_RECORD;
    let files_at = dirs_at + dir_count * DIR_RECORD;
    let children_at = files_at + file_count * FILE_RECORD;
    let pool_at = children_at + dir_count * 4;
    let toc_size = pool_at + pool.len() as u64;

    let blob_at = align16(SUPERBLOCK as u64 + toc_size);
    let file_size = blob_at + nso.len() as u64;

    let mut toc = vec![0_u8; toc_size as usize];
    toc[..4].copy_from_slice(b"TOC\x01");
    put_u32(&mut toc, 0x04, 1);
    put_u64(&mut toc, 0x08, dir_count);
    put_u64(&mut toc, 0x10, file_count);
    put_u64(&mut toc, 0x18, pool_at);
    put_u64(&mut toc, 0x20, pool.len() as u64);

    // Package 0: base title, exefs = directory 1, no RomFS.
    let package_at = packages_at as usize;
    put_u64(&mut toc, package_at, title_id);
    put_u32(&mut toc, package_at + 0x08, 0);
    put_u32(&mut toc, package_at + 0x0C, 1);
    put_u32(&mut toc, package_at + 0x10, u32::MAX);
    put_u32(&mut toc, package_at + 0x14, 655_360);
    toc[package_at + 0x18] = 0;

    // root -> exefs directory.
    let root_at = dirs_at as usize;
    put_u32(&mut toc, root_at, root.0);
    put_u32(&mut toc, root_at + 0x04, root.1);
    put_u32(&mut toc, root_at + 0x08, 0);
    put_u32(&mut toc, root_at + 0x0C, 1);
    put_u32(&mut toc, children_at as usize, 1);

    // exefs -> file 0.
    let exefs_at = (dirs_at + DIR_RECORD) as usize;
    put_u32(&mut toc, exefs_at, exefs.0);
    put_u32(&mut toc, exefs_at + 0x04, exefs.1);
    put_u32(&mut toc, exefs_at + 0x08, 1);
    put_u32(&mut toc, exefs_at + 0x0C, 1);
    put_u32(&mut toc, children_at as usize + 4, dir_count as u32);

    // main file record: raw (codec 0) NSO extent at blob_at.
    let main_at = files_at as usize;
    put_u32(&mut toc, main_at, main.0);
    put_u32(&mut toc, main_at + 0x04, main.1);
    put_u64(&mut toc, main_at + 0x08, nso.len() as u64);
    put_u64(&mut toc, main_at + 0x10, blob_at);
    put_u64(&mut toc, main_at + 0x18, nso.len() as u64);
    toc[main_at + 0x20..main_at + 0x40].copy_from_slice(&Sha256::digest(&nso));
    toc[main_at + 0x40] = 0;
    toc[pool_at as usize..].copy_from_slice(&pool);

    let mut out = vec![0_u8; blob_at as usize];
    out[SUPERBLOCK..SUPERBLOCK + toc.len()].copy_from_slice(&toc);
    out.extend_from_slice(&nso);

    out[..4].copy_from_slice(b"NUP\x01");
    put_u16(&mut out, 0x04, 0x80);
    put_u16(&mut out, 0x06, 1);
    put_u64(&mut out, 0x08, 0x80);
    put_u64(&mut out, 0x10, toc_size);
    out[0x18..0x38].copy_from_slice(&Sha256::digest(&toc));
    put_u64(&mut out, 0x38, blob_at);
    put_u64(&mut out, 0x40, file_size);
    put_u32(&mut out, 0x48, 1);
    out
}
