//! Re-run metadata enrichment for every game in the library.
//!
//! This is a maintenance tool: it is useful after changing image sizes or
//! provider fields, when the normal scanner only enriches new games. It uses
//! the same configuration as the server (`LUDEX_*`), opens the existing
//! database/media directory and does not start an HTTP listener.
//!
//! ```bash
//! cargo run -p ludex-server --example refresh_metadata
//! ```
//!
//! Run it while the server is stopped (or accept SQLite WAL concurrency); it
//! writes the same `games` rows and media files as the background enricher.

use std::sync::Arc;
use std::time::Instant;

use anyhow::{Context, Result};
use ludex_server::config::Config;
use ludex_server::metadata::IgdbClient;
use ludex_server::models::ScanStatus;
use ludex_server::state::AppState;
use ludex_server::{db, metadata};
use tokio::sync::{mpsc, RwLock};

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "refresh_metadata=info,ludex_server=info".into()),
        )
        .init();

    let config = Config::from_env().context("read LUDEX_* configuration")?;
    let pool = db::connect(&config.database_url).await?;
    let http = reqwest::Client::builder()
        .user_agent(concat!("Ludex/", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(30))
        .connect_timeout(std::time::Duration::from_secs(10))
        .build()
        .context("build HTTP client")?;
    let igdb = match (
        config.igdb_client_id.as_deref(),
        config.igdb_client_secret.as_deref(),
    ) {
        (Some(client_id), Some(client_secret))
            if !client_id.trim().is_empty() && !client_secret.trim().is_empty() =>
        {
            Some(IgdbClient::new(
                http.clone(),
                client_id.to_string(),
                client_secret.to_string(),
            ))
        }
        _ => None,
    };
    ludex_server::roots::bootstrap(&pool, &config)
        .await
        .context("bootstrap library roots")?;
    let (scan_tx, _scan_rx) = mpsc::channel(1);
    let storage = ludex_server::storage::ArchiveStorage::from_config(&config);
    let virustotal = Arc::new(ludex_server::virustotal::Scanner::new(
        &config,
        http.clone(),
    ));
    let extracted = Arc::new(ludex_server::extracted_cache::ExtractedCache::new(&config));
    let state = AppState {
        core: Arc::new(ludex_server::state::Core {
            config: Arc::new(config),
            pool,
            started_at: Instant::now(),
            http: http.clone(),
            events: ludex_server::events::channel().0,
        }),
        auth: Arc::new(ludex_server::state::Auth {
            jwt_secret: Arc::new(vec![0_u8; 32]),
            rate_limiter: Arc::new(ludex_server::security::RateLimiter::disabled()),
            login_guard: Arc::new(ludex_server::security::LoginGuard::disabled()),
            session_touch: Arc::new(std::sync::Mutex::new(std::collections::HashMap::new())),
            desktop_handoffs: Arc::new(ludex_server::desktop_handoff::DesktopHandoffs::new(
                std::time::Duration::from_secs(120),
            )),
            device_codes: Arc::new(ludex_server::device_pairing::DeviceCodes::new(
                ludex_server::device_pairing::DEVICE_TTL,
            )),
            exchange_codes: Arc::new(ludex_server::desktop_handoff::ExchangeCodes::new()),
            diagnostics_limits: Arc::new(ludex_server::security::AttemptCounter::disabled()),
            invitation_limits: Arc::new(ludex_server::security::AttemptCounter::disabled()),
            mfa_attempt_limits: Arc::new(ludex_server::security::AttemptCounter::disabled()),
            handoff_create_limits: Arc::new(ludex_server::security::AttemptCounter::disabled()),
            handoff_claim_limits: Arc::new(ludex_server::security::AttemptCounter::disabled()),
            device_create_limits: Arc::new(ludex_server::security::AttemptCounter::disabled()),
            device_approve_limits: Arc::new(ludex_server::security::AttemptCounter::disabled()),
            friend_request_limits: Arc::new(ludex_server::security::AttemptCounter::disabled()),
            device_heartbeat_limits: Arc::new(ludex_server::security::AttemptCounter::disabled()),
        }),
        catalog: Arc::new(ludex_server::state::Catalog {
            scan: Arc::new(RwLock::new(ScanStatus::default())),
            scan_tx,
            igdb,
            providers: Arc::new(RwLock::new(Vec::new())),
            content_hashes: Arc::new(ludex_server::content_hash::ContentHasher::default()),
        }),
        transfer: Arc::new(ludex_server::state::Transfer {
            storage,
            transfers: Arc::new(ludex_server::state::ActiveTransfers::default()),
            download_limits: Arc::new(ludex_server::download_limits::DownloadLimiter::disabled()),
            extracted,
        }),
        integrations: Arc::new(ludex_server::state::Integrations {
            oidc: Arc::new(RwLock::new(None)),
            oidc_status: Arc::new(RwLock::new(ludex_server::oidc::OidcStatus::default())),
            virustotal,
            webhooks_notify: Arc::new(tokio::sync::Notify::new()),
        }),
        ops: Arc::new(ludex_server::state::Ops {
            metrics: Arc::new(ludex_server::metrics::Metrics::default()),
            ingest: None,
            watcher: Arc::new(RwLock::new(ludex_server::watcher::WatcherStatus::default())),
            watcher_handle: Arc::new(RwLock::new(None)),
            integrity_busy: Arc::new(std::sync::atomic::AtomicBool::new(false)),
            media_gc_busy: Arc::new(std::sync::atomic::AtomicBool::new(false)),
            library_health_busy: Arc::new(std::sync::atomic::AtomicBool::new(false)),
            achievement_busy: Arc::new(std::sync::atomic::AtomicBool::new(false)),
            backup_busy: Arc::new(std::sync::atomic::AtomicBool::new(false)),
        }),
    };

    let ids = ludex_server::db::query_scalar::<i64>("SELECT id FROM games ORDER BY id")
        .fetch_all(&state.core.pool)
        .await
        .context("list games")?;
    tracing::info!(count = ids.len(), "refreshing metadata");

    for id in ids {
        metadata::enrich_game(&state, id).await;
        tracing::info!(game_id = id, "refresh attempted");
    }
    tracing::info!("metadata refresh complete");
    Ok(())
}
