//! Server configuration, loaded from the environment or built for the desktop
//! app's embedded local mode.

use std::env;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::time::Duration;

use anyhow::{Context, Result};
use ludex_core::models::Role;

/// Default bind address when `LUDEX_BIND` is unset.
pub const DEFAULT_BIND: &str = "0.0.0.0:8080";
/// Default scan interval, in seconds.
pub const DEFAULT_SCAN_INTERVAL_SECONDS: u64 = 300;
/// Default idle window before the folder watcher triggers a scan.
pub const DEFAULT_WATCHER_DEBOUNCE_MS: u64 = 5_000;
/// Default interval between scheduled integrity checks (one week).
pub const DEFAULT_INTEGRITY_INTERVAL_HOURS: u64 = 168;
/// Default interval between scheduled Library Health Center reports (daily).
pub const DEFAULT_LIBRARY_HEALTH_INTERVAL_HOURS: u64 = 24;
/// Default grace period before an unreferenced media file is deleted.
pub const DEFAULT_MEDIA_GC_GRACE_HOURS: u64 = 24;
/// Default budget of the server-side extracted cache (#231): 200 GiB.
pub const DEFAULT_EXTRACTED_CACHE_BUDGET_BYTES: u64 = 200 * 1024 * 1024 * 1024;
/// Default budget of the embedded local cache (#241): 50 GiB.
///
/// The desktop app's in-process server is on the same machine as the client,
/// so the file transport is worth serving by default — but never unbounded.
/// The desktop setting `serverFileCacheBudgetGb` overrides it.
pub const DEFAULT_LOCAL_EXTRACTED_CACHE_BUDGET_BYTES: u64 = 50 * 1024 * 1024 * 1024;
/// Default TTL of an extracted-cache entry unused for that long (#231): 14 days.
pub const DEFAULT_EXTRACTED_CACHE_TTL_HOURS: u64 = 24 * 14;
/// Maximum JSON request body accepted by the API (10 MiB).
pub const MAX_JSON_BYTES: usize = 10 * 1024 * 1024;
/// Default maximum size of a single cloud save upload (2 GiB).
pub const DEFAULT_SAVES_MAX_BYTES: u64 = 2 * 1024 * 1024 * 1024;
/// Default S3 region when `LUDEX_S3_REGION` is unset.
pub const DEFAULT_S3_REGION: &str = "us-east-1";
/// Providers enabled when `LUDEX_ACHIEVEMENT_PROVIDERS` is unset.
pub const DEFAULT_ACHIEVEMENT_PROVIDERS: &[&str] =
    &["game_files", "gog_galaxy_api", "gog_galaxy_sqlite"];
/// Loopback JSON patterns tried by the `gog_galaxy_api` provider.
pub const DEFAULT_ACHIEVEMENT_API_URLS: &[&str] =
    &["http://localhost:29662/api/achievements?appId={appId}"];

/// Where game archives are stored.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum StorageBackend {
    /// Archives are read from the library roots on local disk (default).
    #[default]
    Local,
    /// Archives are uploaded to an S3-compatible bucket and proxied on read.
    S3,
}

impl StorageBackend {
    /// Stable identifier used in the database and the API.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Local => "local",
            Self::S3 => "s3",
        }
    }
}

impl FromStr for StorageBackend {
    type Err = anyhow::Error;

    fn from_str(value: &str) -> Result<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "" | "local" | "filesystem" | "disk" => Ok(Self::Local),
            "s3" | "minio" | "garage" | "r2" | "b2" => Ok(Self::S3),
            other => anyhow::bail!("unknown storage backend `{other}`; expected `local` or `s3`"),
        }
    }
}

impl std::fmt::Display for StorageBackend {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(self.as_str())
    }
}

/// S3-compatible object store credentials and addressing.
#[derive(Clone)]
pub struct S3Config {
    /// Custom endpoint (`https://minio.lan:9000`). `None` uses AWS S3.
    pub endpoint: Option<String>,
    /// Signing region. Any value works for most S3-compatible servers.
    pub region: String,
    /// Bucket holding the game archives.
    pub bucket: String,
    /// Access key id.
    pub access_key: String,
    /// Secret access key.
    pub secret_key: String,
    /// Path-style addressing (`endpoint/bucket/key`). Required by MinIO and
    /// most self-hosted gateways.
    pub path_style: bool,
    /// Optional key prefix, without leading or trailing slashes.
    pub prefix: Option<String>,
}

impl std::fmt::Debug for S3Config {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("S3Config")
            .field("endpoint", &self.endpoint)
            .field("region", &self.region)
            .field("bucket", &self.bucket)
            .field("access_key", &"<redacted>")
            .field("secret_key", &"<redacted>")
            .field("path_style", &self.path_style)
            .field("prefix", &self.prefix)
            .finish()
    }
}

impl S3Config {
    /// Prefixes an object key, without a leading slash.
    #[must_use]
    pub fn key(&self, relative: &str) -> String {
        let relative = relative.trim_start_matches('/');
        match self.prefix.as_deref().filter(|prefix| !prefix.is_empty()) {
            Some(prefix) => format!("{prefix}/{relative}"),
            None => relative.to_string(),
        }
    }
}
/// Default JWT access-token lifetime (7 days, the historical value).
pub const DEFAULT_JWT_TTL_MINUTES: u64 = 7 * 24 * 60;
/// Default global API request rate, per client IP. Zero disables limiting.
pub const DEFAULT_RATE_LIMIT_RPS: u32 = 100;
/// Default global API burst, per client IP.
pub const DEFAULT_RATE_LIMIT_BURST: u32 = 300;
/// Default number of diagnostics reports one address may submit per hour
/// (#171). Zero disables the extra throttle.
pub const DEFAULT_DIAGNOSTICS_RATE_LIMIT: u32 = 10;
/// Maximum size of a diagnostics report body, in bytes (#171).
pub const MAX_DIAGNOSTICS_BYTES: usize = 24 * 1024;
/// Number of days diagnostics reports are kept before the retention sweep
/// deletes them (#171).
pub const DIAGNOSTICS_RETENTION_DAYS: i64 = 90;
/// Default failed logins before a lockout.
pub const DEFAULT_LOGIN_MAX_ATTEMPTS: u32 = 5;
/// Default lockout duration after too many failed logins.
pub const DEFAULT_LOGIN_LOCKOUT_SECONDS: u64 = 900;
/// Default lifetime of a pending desktop SSO handoff, in seconds (#157).
pub const DEFAULT_DESKTOP_HANDOFF_TTL_SECONDS: u64 = 120;
/// Default number of desktop handoffs one account may create per minute.
pub const DEFAULT_HANDOFF_CREATE_LIMIT: u32 = 12;
/// Default number of desktop handoff claims one address may make per minute.
pub const DEFAULT_HANDOFF_CLAIM_LIMIT: u32 = 120;
/// Default number of device pairing codes one address may create per minute
/// (M6-B).
pub const DEFAULT_DEVICE_CREATE_LIMIT: u32 = 10;
/// Default number of device pairing approvals one account may submit per minute
/// (M6-B).
pub const DEFAULT_DEVICE_APPROVE_LIMIT: u32 = 12;
/// Default number of invitation redemptions one address may attempt per
/// ten-minute window (#166).
pub const DEFAULT_INVITATION_ATTEMPT_LIMIT: u32 = 30;
/// Default number of second-factor attempts one address + account may make per
/// five-minute window (#166).
pub const DEFAULT_MFA_ATTEMPT_LIMIT: u32 = 20;
/// Default chunk size accepted by resumable archive uploads (16 MiB).
pub const DEFAULT_UPLOAD_CHUNK_BYTES: u64 = 16 * 1024 * 1024;
/// Default maximum size of a resumable archive upload (100 GiB).
pub const DEFAULT_UPLOAD_MAX_BYTES: u64 = 100 * 1024 * 1024 * 1024;
/// Default lifetime of an unfinished resumable upload (24 h).
pub const DEFAULT_UPLOAD_TTL_HOURS: u64 = 24;
/// Stable GitHub release polled by the public download page (#164). Any
/// GitHub-compatible endpoint (Forgejo, Gitea) works.
pub const DEFAULT_DESKTOP_RELEASES_API: &str =
    "https://api.github.com/repos/cleeryy/ludex/releases/latest";
/// Human release page used for the download page fallback links (#164).
pub const DEFAULT_DESKTOP_RELEASES_PAGE: &str = "https://github.com/cleeryy/ludex/releases";
/// Default cache lifetime for desktop release metadata (#164).
pub const DEFAULT_DESKTOP_DOWNLOAD_TTL_SECONDS: u64 = 600;
/// Default upstream timeout for desktop release metadata (#164).
pub const DEFAULT_DESKTOP_DOWNLOAD_TIMEOUT_SECONDS: u64 = 5;

/// Which OIDC fields are pinned by `LUDEX_OIDC_*` environment variables.
///
/// A pinned field always wins over the value saved from the admin UI, so
/// config-as-code deployments keep working exactly as before. The desktop
/// app's [`Config::for_local`] pins nothing.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct OidcEnvLocked {
    /// `LUDEX_OIDC_ISSUER` is set (also implies `enabled = true`).
    pub issuer: bool,
    /// `LUDEX_OIDC_CLIENT_ID` is set.
    pub client_id: bool,
    /// `LUDEX_OIDC_CLIENT_SECRET` is set.
    pub client_secret: bool,
    /// `LUDEX_OIDC_REDIRECT_URL` is set.
    pub redirect_url: bool,
    /// `LUDEX_OIDC_PUBLIC_BASE_URL` is set.
    pub public_base_url: bool,
    /// `LUDEX_OIDC_SCOPES` is set.
    pub scopes: bool,
    /// `LUDEX_OIDC_DISPLAY_NAME` is set.
    pub display_name: bool,
    /// `LUDEX_OIDC_AUTO_CREATE` is set.
    pub auto_create: bool,
    /// `LUDEX_OIDC_DEFAULT_ROLE` is set.
    pub default_role: bool,
    /// `LUDEX_OIDC_GROUPS_CLAIM` is set.
    pub groups_claim: bool,
    /// `LUDEX_OIDC_ADMIN_GROUPS` is set.
    pub admin_groups: bool,
}

impl OidcEnvLocked {
    /// Whether at least one field is pinned by the environment.
    #[must_use]
    pub fn any(&self) -> bool {
        *self != Self::default()
    }
}

/// Runtime configuration for the Ludex server.
///
/// Every field can be set through `LUDEX_*` environment variables with
/// [`Config::from_env`]. The desktop app uses [`Config::for_local`] instead and
/// lets the server pick a random loopback port.
#[derive(Debug, Clone)]
pub struct Config {
    /// TCP address to listen on. Port 0 asks the OS for a free port.
    pub bind: SocketAddr,
    /// Advertised base URL behind a proxy (`LUDEX_PUBLIC_URL`), e.g.
    /// `https://ludex.example.com`. Used for the startup URL and as the OIDC
    /// public base URL when `LUDEX_OIDC_PUBLIC_BASE_URL` is unset.
    pub public_url: Option<String>,
    /// Directory holding `ludex.db` and the generated JWT secret.
    pub data_dir: PathBuf,
    /// Library volume: archives and portable executables.
    pub games_dir: PathBuf,
    /// Cache for covers, backgrounds and screenshots.
    pub media_dir: PathBuf,
    /// Directory holding backup archives (#169). Defaults to
    /// `{data_dir}/backups`; `LUDEX_BACKUP_DIR` overrides it.
    pub backup_dir: PathBuf,
    /// Serve the server-side extracted cache and file manifest (#231).
    pub extracted_cache_enabled: bool,
    /// Root of the extracted cache. Defaults to `{data_dir}/extracted`.
    pub extracted_cache_dir: PathBuf,
    /// Byte budget of the extracted cache (`LUDEX_EXTRACTED_CACHE_BUDGET_BYTES`).
    pub extracted_cache_budget_bytes: u64,
    /// Age after which an unused cache entry is evicted
    /// (`LUDEX_EXTRACTED_CACHE_TTL_HOURS`, default 14 days). Zero disables the
    /// TTL; the byte budget still applies.
    pub extracted_cache_ttl: Duration,
    /// Connection string: `sqlite://…` (default) or `postgres://…`.
    pub database_url: String,
    /// Maximum pooled connections (`LUDEX_DATABASE_MAX_CONNECTIONS`).
    pub database_max_connections: u32,
    /// Explicit JWT secret. When `None`, a 32-byte secret is generated on
    /// first run and persisted as `{data_dir}/jwt.secret` (mode 0600).
    pub jwt_secret: Option<String>,
    /// Display name shown by the web UI.
    pub server_name: String,
    /// Optional first-run administrator, only used while there are zero users.
    pub admin_username: Option<String>,
    /// Password for [`Config::admin_username`].
    pub admin_password: Option<String>,
    /// IGDB / Twitch application client id.
    pub igdb_client_id: Option<String>,
    /// IGDB / Twitch application client secret.
    pub igdb_client_secret: Option<String>,
    /// Optional compiled web UI on disk. Takes precedence over `embed-web`.
    pub web_dir: Option<PathBuf>,
    /// Embedded mode used by the desktop app.
    pub local_mode: bool,
    /// Allow ingest downloads from private/loopback addresses.
    pub ingest_allow_private: bool,
    /// Allow webhook targets on private/loopback addresses (tests only).
    pub webhooks_allow_private: bool,
    /// Allow metadata provider targets on private/loopback addresses (tests
    /// only; `LUDEX_PROVIDER_ALLOW_PRIVATE=true`).
    pub providers_allow_private: bool,
    /// Base delay for webhook retry backoff, in milliseconds.
    pub webhooks_backoff_ms: u64,
    /// Interval between automatic library scans. Zero disables periodic scans.
    pub scan_interval: Duration,
    /// Global override of the per-library free-space floor (#290), in bytes
    /// (`LUDEX_MIN_FREE_BYTES`). `None` keeps each root's own
    /// `min_free_bytes`; `Some(0)` disables the server-side floor. The
    /// embedded local server defaults to `Some(0)`: the desktop already
    /// enforces the operator's per-location floor before uploading.
    pub disk_floor_bytes: Option<u64>,
    /// Ordered library roots. The first entry is the ingest target
    /// (`LUDEX_GAMES_DIR`); the rest come from `LUDEX_LIBRARY_ROOTS`.
    pub library_roots: Vec<PathBuf>,
    /// Watch enabled library roots for new files (`LUDEX_WATCHER_ENABLED`).
    pub watcher_enabled: bool,
    /// Idle window used to coalesce filesystem events before a scan.
    pub watcher_debounce: Duration,
    /// Interval between scheduled integrity checks. Zero disables them.
    pub integrity_interval: Duration,
    /// Minimum age of an unreferenced media file before garbage collection.
    pub media_gc_grace: Duration,
    /// Interval between scheduled media garbage collections. Zero disables them.
    pub media_gc_interval: Duration,
    /// Interval between scheduled Library Health Center reports. Zero disables
    /// them (`LUDEX_HEALTH_INTERVAL_HOURS`, default 24 h).
    pub library_health_interval: Duration,
    /// Maximum size of a single cloud save upload, in bytes.
    pub saves_max_bytes: u64,
    /// JWT access-token lifetime, in minutes.
    pub jwt_ttl_minutes: u64,
    /// Global API request rate per client IP. Zero disables limiting.
    pub rate_limit_rps: u32,
    /// Global API burst per client IP.
    pub rate_limit_burst: u32,
    /// Diagnostics reports accepted per client IP per hour (#171). Zero
    /// disables the extra throttle; the global limiter still applies.
    pub diagnostics_rate_limit: u32,
    /// Failed logins allowed before a lockout. Zero disables lockout.
    pub login_max_attempts: u32,
    /// Lockout duration after too many failed logins.
    pub login_lockout: Duration,
    /// Base delay of the exponential login backoff.
    pub login_backoff: Duration,
    /// Lifetime of a pending desktop SSO handoff (#157).
    pub desktop_handoff_ttl: Duration,
    /// GitHub-compatible releases API polled by `GET /api/desktop/download`
    /// (#164). The endpoint is public and cached; it never carries a token.
    pub desktop_releases_api: String,
    /// Human release page used for fallback links (#164).
    pub desktop_releases_page: String,
    /// Optional flat mirror replacing the GitHub asset URLs (#164).
    pub desktop_download_base_url: Option<String>,
    /// Cache lifetime for the parsed release document (#164).
    pub desktop_download_ttl: Duration,
    /// Upstream timeout for the release document and checksum file (#164).
    pub desktop_download_timeout: Duration,
    /// Handoffs one account may create per minute (#157).
    pub handoff_create_limit: u32,
    /// Handoff claims one address may make per minute (#157).
    pub handoff_claim_limit: u32,
    /// Pairing codes one address may create per minute (M6-B).
    pub device_create_limit: u32,
    /// Pairing approvals one account may submit per minute (M6-B).
    pub device_approve_limit: u32,
    /// Invitation redemptions one address may attempt per ten minutes (#166).
    pub invitation_attempt_limit: u32,
    /// Second-factor attempts one address + account may make per five minutes
    /// (#166).
    pub mfa_attempt_limit: u32,
    /// Chunk size accepted by `PUT /api/uploads/{id}/parts/{n}`.
    pub upload_chunk_bytes: u64,
    /// Maximum accepted archive upload size.
    pub upload_max_bytes: u64,
    /// Lifetime of an unfinished resumable upload.
    pub upload_ttl: Duration,
    /// Serve the human-readable OpenAPI explorer at `/api/docs`.
    pub openapi_docs: bool,
    /// OIDC issuer URL. `None` disables SSO.
    pub oidc_issuer: Option<String>,
    /// OIDC client id.
    pub oidc_client_id: Option<String>,
    /// OIDC client secret (optional for public PKCE clients).
    pub oidc_client_secret: Option<String>,
    /// Redirect URI registered with the provider. Relative paths are resolved
    /// against `oidc_public_base_url` or the incoming request host.
    pub oidc_redirect_url: Option<String>,
    /// Space-separated scopes requested at the provider.
    pub oidc_scopes: String,
    /// Display name used by the web UI's SSO button.
    pub oidc_display_name: String,
    /// Create local accounts for unknown OIDC identities.
    pub oidc_auto_create: bool,
    /// Role assigned to newly provisioned OIDC users without admin groups.
    pub oidc_default_role: Role,
    /// Group/role claim values that grant the admin role.
    pub oidc_admin_groups: Vec<String>,
    /// Claim (dot-separated path) holding group/role values.
    pub oidc_groups_claim: String,
    /// Public origin used to build the OIDC redirect URI and the SPA callback
    /// URL. Must be an absolute http(s) origin/path without query or fragment.
    pub oidc_public_base_url: Option<String>,
    /// Fields pinned by `LUDEX_OIDC_*`; they win over the admin UI settings.
    pub oidc_env_locked: OidcEnvLocked,
    /// Game archive storage backend.
    pub storage_backend: StorageBackend,
    /// S3 configuration, present when `storage_backend` is [`StorageBackend::S3`].
    pub s3: Option<S3Config>,
    /// Bearer token required by `GET /metrics`. `None` keeps it public but
    /// rate-limited.
    pub metrics_token: Option<String>,
    /// Interval between automatic achievement rescans. Zero disables the job.
    pub achievement_scan_interval: Duration,
    /// Directories a scan may read (`LUDEX_ACHIEVEMENT_SCAN_ROOTS`).
    pub achievement_scan_roots: Vec<PathBuf>,
    /// Enabled local achievement providers.
    pub achievement_providers: Vec<String>,
    /// Loopback URL patterns used by the JSON provider.
    pub achievement_local_api_urls: Vec<String>,
    /// Explicit GOG Galaxy database path.
    pub achievement_galaxy_db: Option<PathBuf>,
    /// Allow non-loopback targets for the JSON provider (tests only).
    pub achievement_allow_remote_apis: bool,
    /// VirusTotal API key pinned by `LUDEX_VIRUSTOTAL_API_KEY` (#224). When
    /// set it wins over the encrypted database key, and the admin API refuses
    /// to overwrite or delete it.
    pub virustotal_api_key: Option<String>,
    /// Base URL of the VirusTotal API. `LUDEX_VIRUSTOTAL_API_BASE` overrides
    /// it (tests point it at a local mock).
    pub virustotal_api_base: String,
    /// Accepted VirusTotal requests per minute (`LUDEX_VIRUSTOTAL_PER_MINUTE`,
    /// default 4 matching the public API).
    pub virustotal_per_minute: u32,
    /// Accepted VirusTotal requests per UTC day
    /// (`LUDEX_VIRUSTOTAL_DAILY_LIMIT`, default 500).
    pub virustotal_daily_limit: i64,
    /// Timeout for one VirusTotal request (`LUDEX_VIRUSTOTAL_TIMEOUT_MS`).
    pub virustotal_request_timeout: Duration,
    /// How often the periodic VirusTotal re-check worker checks its schedule
    /// (`LUDEX_VIRUSTOTAL_RESCAN_TICK_MS`, default 30 s, #239).
    pub virustotal_rescan_tick: Duration,
}

impl Config {
    /// Reads configuration from `LUDEX_*` environment variables.
    pub fn from_env() -> Result<Self> {
        let data_dir = env_path("LUDEX_DATA_DIR", "./data");
        let games_dir = env_path("LUDEX_GAMES_DIR", "./games");
        let media_dir = env_path("LUDEX_MEDIA_DIR", "./media");
        let backup_dir = env_opt("LUDEX_BACKUP_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| data_dir.join("backups"));
        let extracted_cache_enabled = bool_env("LUDEX_EXTRACTED_CACHE");
        let extracted_cache_dir = env_path(
            "LUDEX_EXTRACTED_CACHE_DIR",
            &data_dir.join("extracted").to_string_lossy(),
        );
        let extracted_cache_budget_bytes = match env_opt("LUDEX_EXTRACTED_CACHE_BUDGET_BYTES") {
            Some(value) => value
                .trim()
                .parse::<u64>()
                .context("LUDEX_EXTRACTED_CACHE_BUDGET_BYTES must be a non-negative integer")?,
            None => DEFAULT_EXTRACTED_CACHE_BUDGET_BYTES,
        };
        let extracted_cache_ttl_hours = env_opt("LUDEX_EXTRACTED_CACHE_TTL_HOURS")
            .map(|value| {
                value
                    .trim()
                    .parse::<u64>()
                    .context("LUDEX_EXTRACTED_CACHE_TTL_HOURS must be a non-negative integer")
            })
            .transpose()?
            .unwrap_or(DEFAULT_EXTRACTED_CACHE_TTL_HOURS);
        let bind = env::var("LUDEX_BIND")
            .ok()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| DEFAULT_BIND.to_string())
            .parse()
            .context("LUDEX_BIND must be a socket address such as 0.0.0.0:8080")?;
        let public_url = env_opt("LUDEX_PUBLIC_URL")
            .map(|value| normalize_public_url(&value))
            .transpose()?;
        let database_url = env::var("LUDEX_DATABASE_URL")
            .ok()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| default_database_url(&data_dir));
        let database_backend = env_opt("LUDEX_DATABASE_BACKEND");
        let backend = crate::db::resolve_backend(&database_url, database_backend.as_deref())
            .context("resolve the database backend")?;
        let database_url = crate::db::complete_database_url(&database_url, backend);
        let database_max_connections = env_opt("LUDEX_DATABASE_MAX_CONNECTIONS")
            .map(|value| {
                value
                    .trim()
                    .parse::<u32>()
                    .context("LUDEX_DATABASE_MAX_CONNECTIONS must be a positive integer")
            })
            .transpose()?
            .unwrap_or(crate::db::DEFAULT_MAX_CONNECTIONS)
            .max(1);
        let oidc_public_base_url = env_opt("LUDEX_OIDC_PUBLIC_BASE_URL")
            .or_else(|| public_url.clone())
            .map(|value| value.trim_end_matches('/').to_string());
        let oidc_redirect_url = env_opt("LUDEX_OIDC_REDIRECT_URL").or_else(|| {
            oidc_public_base_url
                .as_ref()
                .map(|base| format!("{base}/api/auth/oidc/callback"))
        });
        let oidc_default_role = env_opt("LUDEX_OIDC_DEFAULT_ROLE")
            .unwrap_or_else(|| "user".to_string())
            .parse::<Role>()
            .context("LUDEX_OIDC_DEFAULT_ROLE must be admin, editor or user")?;
        let oidc_admin_groups = env_opt("LUDEX_OIDC_ADMIN_GROUPS")
            .map(|value| {
                value
                    .split(',')
                    .map(str::trim)
                    .filter(|group| !group.is_empty())
                    .map(str::to_string)
                    .collect()
            })
            .unwrap_or_default();

        let storage_backend = env_opt("LUDEX_STORAGE_BACKEND")
            .map(|value| value.parse::<StorageBackend>())
            .transpose()
            .context("LUDEX_STORAGE_BACKEND must be local or s3")?
            .unwrap_or_default();
        let s3 = match storage_backend {
            StorageBackend::Local => None,
            StorageBackend::S3 => Some(parse_s3_config()?),
        };

        let scan_interval_seconds = env::var("LUDEX_SCAN_INTERVAL_SECONDS")
            .ok()
            .filter(|value| !value.trim().is_empty())
            .map(|value| value.parse::<u64>())
            .transpose()
            .context("LUDEX_SCAN_INTERVAL_SECONDS must be an integer")?
            .unwrap_or(DEFAULT_SCAN_INTERVAL_SECONDS);

        let library_roots =
            parse_library_roots(env_opt("LUDEX_LIBRARY_ROOTS").as_deref(), &games_dir);
        let watcher_debounce_ms = env_opt("LUDEX_WATCHER_DEBOUNCE_MS")
            .map(|value| value.parse::<u64>())
            .transpose()
            .context("LUDEX_WATCHER_DEBOUNCE_MS must be an integer")?
            .unwrap_or(DEFAULT_WATCHER_DEBOUNCE_MS);
        let integrity_interval_hours = env_opt("LUDEX_INTEGRITY_INTERVAL_HOURS")
            .map(|value| value.parse::<u64>())
            .transpose()
            .context("LUDEX_INTEGRITY_INTERVAL_HOURS must be an integer")?
            .unwrap_or(DEFAULT_INTEGRITY_INTERVAL_HOURS);
        let media_gc_grace_hours = env_opt("LUDEX_MEDIA_GC_GRACE_HOURS")
            .map(|value| value.parse::<u64>())
            .transpose()
            .context("LUDEX_MEDIA_GC_GRACE_HOURS must be an integer")?
            .unwrap_or(DEFAULT_MEDIA_GC_GRACE_HOURS);
        let media_gc_interval_hours = env_opt("LUDEX_MEDIA_GC_INTERVAL_HOURS")
            .map(|value| value.parse::<u64>())
            .transpose()
            .context("LUDEX_MEDIA_GC_INTERVAL_HOURS must be an integer")?
            .unwrap_or(0);
        let library_health_interval_hours = env_opt("LUDEX_HEALTH_INTERVAL_HOURS")
            .map(|value| value.parse::<u64>())
            .transpose()
            .context("LUDEX_HEALTH_INTERVAL_HOURS must be an integer")?
            .unwrap_or(DEFAULT_LIBRARY_HEALTH_INTERVAL_HOURS);

        let saves_max_bytes = match env_opt("LUDEX_SAVES_MAX_BYTES") {
            Some(value) => {
                let parsed = value
                    .parse::<u64>()
                    .context("LUDEX_SAVES_MAX_BYTES must be an integer")?;
                anyhow::ensure!(
                    parsed > 0,
                    "LUDEX_SAVES_MAX_BYTES must be greater than zero"
                );
                parsed
            }
            None => DEFAULT_SAVES_MAX_BYTES,
        };

        let jwt_ttl_minutes = match env_opt("LUDEX_JWT_TTL_MINUTES") {
            Some(value) => value
                .parse::<u64>()
                .context("LUDEX_JWT_TTL_MINUTES must be an integer")?
                .max(1),
            None => DEFAULT_JWT_TTL_MINUTES,
        };
        let rate_limit_rps = match env_opt("LUDEX_RATE_LIMIT_RPS") {
            Some(value) => value
                .parse::<u32>()
                .context("LUDEX_RATE_LIMIT_RPS must be an integer")?,
            None => DEFAULT_RATE_LIMIT_RPS,
        };
        let rate_limit_burst = match env_opt("LUDEX_RATE_LIMIT_BURST") {
            Some(value) => value
                .parse::<u32>()
                .context("LUDEX_RATE_LIMIT_BURST must be an integer")?,
            None => DEFAULT_RATE_LIMIT_BURST,
        };
        let diagnostics_rate_limit = match env_opt("LUDEX_DIAGNOSTICS_RATE_LIMIT") {
            Some(value) => value
                .parse::<u32>()
                .context("LUDEX_DIAGNOSTICS_RATE_LIMIT must be an integer")?,
            None => DEFAULT_DIAGNOSTICS_RATE_LIMIT,
        };
        let login_max_attempts = match env_opt("LUDEX_LOGIN_MAX_ATTEMPTS") {
            Some(value) => value
                .parse::<u32>()
                .context("LUDEX_LOGIN_MAX_ATTEMPTS must be an integer")?,
            None => DEFAULT_LOGIN_MAX_ATTEMPTS,
        };
        let login_lockout_seconds = match env_opt("LUDEX_LOGIN_LOCKOUT_SECONDS") {
            Some(value) => value
                .parse::<u64>()
                .context("LUDEX_LOGIN_LOCKOUT_SECONDS must be an integer")?,
            None => DEFAULT_LOGIN_LOCKOUT_SECONDS,
        };
        let login_backoff_ms = match env_opt("LUDEX_LOGIN_BACKOFF_MS") {
            Some(value) => value
                .parse::<u64>()
                .context("LUDEX_LOGIN_BACKOFF_MS must be an integer")?,
            None => 500,
        };
        let invitation_attempt_limit = match env_opt("LUDEX_INVITATION_ATTEMPT_LIMIT") {
            Some(value) => value
                .parse::<u32>()
                .context("LUDEX_INVITATION_ATTEMPT_LIMIT must be an integer")?,
            None => DEFAULT_INVITATION_ATTEMPT_LIMIT,
        };
        let mfa_attempt_limit = match env_opt("LUDEX_MFA_ATTEMPT_LIMIT") {
            Some(value) => value
                .parse::<u32>()
                .context("LUDEX_MFA_ATTEMPT_LIMIT must be an integer")?,
            None => DEFAULT_MFA_ATTEMPT_LIMIT,
        };
        let desktop_handoff_ttl_seconds = match env_opt("LUDEX_DESKTOP_HANDOFF_TTL_SECONDS") {
            Some(value) => value
                .parse::<u64>()
                .context("LUDEX_DESKTOP_HANDOFF_TTL_SECONDS must be an integer")?
                .clamp(30, 600),
            None => DEFAULT_DESKTOP_HANDOFF_TTL_SECONDS,
        };
        let desktop_download_ttl_seconds = match env_opt("LUDEX_DESKTOP_DOWNLOAD_TTL_SECONDS") {
            Some(value) => value
                .parse::<u64>()
                .context("LUDEX_DESKTOP_DOWNLOAD_TTL_SECONDS must be an integer")?
                .clamp(10, 86_400),
            None => DEFAULT_DESKTOP_DOWNLOAD_TTL_SECONDS,
        };
        let desktop_download_timeout_seconds =
            match env_opt("LUDEX_DESKTOP_DOWNLOAD_TIMEOUT_SECONDS") {
                Some(value) => value
                    .parse::<u64>()
                    .context("LUDEX_DESKTOP_DOWNLOAD_TIMEOUT_SECONDS must be an integer")?
                    .clamp(1, 30),
                None => DEFAULT_DESKTOP_DOWNLOAD_TIMEOUT_SECONDS,
            };
        let desktop_download_base_url = env_opt("LUDEX_DESKTOP_DOWNLOAD_BASE_URL")
            .map(|value| value.trim_end_matches('/').to_string());
        let upload_chunk_bytes = match env_opt("LUDEX_UPLOAD_CHUNK_BYTES") {
            Some(value) => {
                let parsed = value
                    .parse::<u64>()
                    .context("LUDEX_UPLOAD_CHUNK_BYTES must be an integer")?;
                anyhow::ensure!(
                    parsed > 0,
                    "LUDEX_UPLOAD_CHUNK_BYTES must be greater than zero"
                );
                parsed.min(64 * 1024 * 1024)
            }
            None => DEFAULT_UPLOAD_CHUNK_BYTES,
        };
        let upload_max_bytes = match env_opt("LUDEX_UPLOAD_MAX_BYTES") {
            Some(value) => {
                let parsed = value
                    .parse::<u64>()
                    .context("LUDEX_UPLOAD_MAX_BYTES must be an integer")?;
                anyhow::ensure!(
                    parsed > 0,
                    "LUDEX_UPLOAD_MAX_BYTES must be greater than zero"
                );
                parsed
            }
            None => DEFAULT_UPLOAD_MAX_BYTES,
        };
        let disk_floor_bytes = match env_opt("LUDEX_MIN_FREE_BYTES") {
            Some(value) => Some(
                value
                    .parse::<u64>()
                    .context("LUDEX_MIN_FREE_BYTES must be an integer")?,
            ),
            None => None,
        };
        let upload_ttl_hours = match env_opt("LUDEX_UPLOAD_TTL_HOURS") {
            Some(value) => value
                .parse::<u64>()
                .context("LUDEX_UPLOAD_TTL_HOURS must be an integer")?,
            None => DEFAULT_UPLOAD_TTL_HOURS,
        };

        let achievement_scan_interval_hours = env_opt("LUDEX_ACHIEVEMENT_SCAN_INTERVAL_HOURS")
            .map(|value| value.parse::<u64>())
            .transpose()
            .context("LUDEX_ACHIEVEMENT_SCAN_INTERVAL_HOURS must be an integer")?
            .unwrap_or(0);
        let achievement_scan_roots =
            parse_path_list(env_opt("LUDEX_ACHIEVEMENT_SCAN_ROOTS").as_deref())
                .unwrap_or_else(|| library_roots.clone());
        let achievement_providers = match env_opt("LUDEX_ACHIEVEMENT_PROVIDERS") {
            Some(value) => {
                let providers = split_list(&value);
                if providers
                    .iter()
                    .any(|provider| provider.eq_ignore_ascii_case("none"))
                {
                    Vec::new()
                } else {
                    providers
                }
            }
            None => DEFAULT_ACHIEVEMENT_PROVIDERS
                .iter()
                .map(|provider| (*provider).to_string())
                .collect(),
        };
        let achievement_local_api_urls = env_opt("LUDEX_ACHIEVEMENT_LOCAL_API_URLS")
            .map(|value| split_list(&value))
            .filter(|urls| !urls.is_empty())
            .unwrap_or_else(|| {
                DEFAULT_ACHIEVEMENT_API_URLS
                    .iter()
                    .map(|url| (*url).to_string())
                    .collect()
            });
        let achievement_galaxy_db = env_opt("LUDEX_ACHIEVEMENT_GALAXY_DB").map(PathBuf::from);
        let virustotal_per_minute = env_opt("LUDEX_VIRUSTOTAL_PER_MINUTE")
            .map(|value| {
                value
                    .trim()
                    .parse::<u32>()
                    .context("LUDEX_VIRUSTOTAL_PER_MINUTE must be a non-negative integer")
            })
            .transpose()?
            .unwrap_or(crate::virustotal::PER_MINUTE_LIMIT);
        let virustotal_daily_limit = env_opt("LUDEX_VIRUSTOTAL_DAILY_LIMIT")
            .map(|value| {
                value
                    .trim()
                    .parse::<i64>()
                    .context("LUDEX_VIRUSTOTAL_DAILY_LIMIT must be a non-negative integer")
            })
            .transpose()?
            .unwrap_or(crate::virustotal::DAILY_LIMIT)
            .max(0);
        let virustotal_request_timeout = env_opt("LUDEX_VIRUSTOTAL_TIMEOUT_MS")
            .map(|value| {
                value
                    .trim()
                    .parse::<u64>()
                    .context("LUDEX_VIRUSTOTAL_TIMEOUT_MS must be a positive integer")
            })
            .transpose()?
            .map(Duration::from_millis)
            .unwrap_or(Duration::from_secs(20));
        let virustotal_rescan_tick = env_opt("LUDEX_VIRUSTOTAL_RESCAN_TICK_MS")
            .map(|value| {
                value
                    .trim()
                    .parse::<u64>()
                    .context("LUDEX_VIRUSTOTAL_RESCAN_TICK_MS must be a positive integer")
            })
            .transpose()?
            .map(Duration::from_millis)
            .unwrap_or(Duration::from_secs(30));

        Ok(Self {
            bind,
            public_url,
            data_dir,
            games_dir,
            media_dir,
            backup_dir,
            extracted_cache_enabled,
            extracted_cache_dir,
            extracted_cache_budget_bytes,
            extracted_cache_ttl: Duration::from_secs(extracted_cache_ttl_hours * 3_600),
            database_url,
            database_max_connections,
            jwt_secret: env_opt("LUDEX_JWT_SECRET"),
            server_name: env_opt("LUDEX_SERVER_NAME").unwrap_or_else(|| "Ludex".to_string()),
            admin_username: env_opt("LUDEX_ADMIN_USERNAME"),
            admin_password: env_opt("LUDEX_ADMIN_PASSWORD"),
            igdb_client_id: env_opt("LUDEX_IGDB_CLIENT_ID"),
            igdb_client_secret: env_opt("LUDEX_IGDB_CLIENT_SECRET"),
            web_dir: env_opt("LUDEX_WEB_DIR").map(PathBuf::from),
            local_mode: bool_env("LUDEX_LOCAL_MODE"),
            ingest_allow_private: bool_env("LUDEX_INGEST_ALLOW_PRIVATE"),
            webhooks_allow_private: bool_env("LUDEX_WEBHOOKS_ALLOW_PRIVATE"),
            providers_allow_private: bool_env("LUDEX_PROVIDER_ALLOW_PRIVATE"),
            webhooks_backoff_ms: env_opt("LUDEX_WEBHOOKS_BACKOFF_MS")
                .map(|value| value.parse::<u64>())
                .transpose()
                .context("LUDEX_WEBHOOKS_BACKOFF_MS must be an integer")?
                .unwrap_or(1_000),
            scan_interval: Duration::from_secs(scan_interval_seconds),
            library_roots,
            watcher_enabled: bool_env("LUDEX_WATCHER_ENABLED"),
            watcher_debounce: Duration::from_millis(watcher_debounce_ms),
            integrity_interval: Duration::from_secs(integrity_interval_hours * 3_600),
            media_gc_grace: Duration::from_secs(media_gc_grace_hours * 3_600),
            media_gc_interval: Duration::from_secs(media_gc_interval_hours * 3_600),
            library_health_interval: Duration::from_secs(library_health_interval_hours * 3_600),
            saves_max_bytes,
            jwt_ttl_minutes,
            rate_limit_rps,
            rate_limit_burst,
            diagnostics_rate_limit,
            login_max_attempts,
            login_lockout: Duration::from_secs(login_lockout_seconds),
            login_backoff: Duration::from_millis(login_backoff_ms),
            desktop_handoff_ttl: Duration::from_secs(desktop_handoff_ttl_seconds.max(1)),
            desktop_releases_api: env_opt("LUDEX_DESKTOP_RELEASES_API")
                .unwrap_or_else(|| DEFAULT_DESKTOP_RELEASES_API.to_string()),
            desktop_releases_page: env_opt("LUDEX_DESKTOP_RELEASES_PAGE")
                .unwrap_or_else(|| DEFAULT_DESKTOP_RELEASES_PAGE.to_string()),
            desktop_download_base_url,
            desktop_download_ttl: Duration::from_secs(desktop_download_ttl_seconds),
            desktop_download_timeout: Duration::from_secs(desktop_download_timeout_seconds),
            handoff_create_limit: DEFAULT_HANDOFF_CREATE_LIMIT,
            handoff_claim_limit: DEFAULT_HANDOFF_CLAIM_LIMIT,
            device_create_limit: DEFAULT_DEVICE_CREATE_LIMIT,
            device_approve_limit: DEFAULT_DEVICE_APPROVE_LIMIT,
            invitation_attempt_limit,
            mfa_attempt_limit,
            upload_chunk_bytes,
            upload_max_bytes,
            disk_floor_bytes,
            upload_ttl: Duration::from_secs(upload_ttl_hours * 3_600),
            openapi_docs: bool_env("LUDEX_OPENAPI_DOCS"),
            oidc_issuer: env_opt("LUDEX_OIDC_ISSUER"),
            oidc_client_id: env_opt("LUDEX_OIDC_CLIENT_ID"),
            oidc_client_secret: env_opt("LUDEX_OIDC_CLIENT_SECRET"),
            oidc_redirect_url,
            oidc_scopes: env_opt("LUDEX_OIDC_SCOPES")
                .unwrap_or_else(|| "openid profile email".to_string()),
            oidc_display_name: env_opt("LUDEX_OIDC_DISPLAY_NAME")
                .unwrap_or_else(|| "SSO".to_string()),
            oidc_auto_create: bool_env_default("LUDEX_OIDC_AUTO_CREATE", true),
            oidc_default_role,
            oidc_admin_groups,
            oidc_groups_claim: env_opt("LUDEX_OIDC_GROUPS_CLAIM")
                .unwrap_or_else(|| "groups".to_string()),
            oidc_public_base_url,
            oidc_env_locked: OidcEnvLocked {
                issuer: env_opt("LUDEX_OIDC_ISSUER").is_some(),
                client_id: env_opt("LUDEX_OIDC_CLIENT_ID").is_some(),
                client_secret: env_opt("LUDEX_OIDC_CLIENT_SECRET").is_some(),
                redirect_url: env_opt("LUDEX_OIDC_REDIRECT_URL").is_some(),
                public_base_url: env_opt("LUDEX_OIDC_PUBLIC_BASE_URL").is_some(),
                scopes: env_opt("LUDEX_OIDC_SCOPES").is_some(),
                display_name: env_opt("LUDEX_OIDC_DISPLAY_NAME").is_some(),
                auto_create: env_opt("LUDEX_OIDC_AUTO_CREATE").is_some(),
                default_role: env_opt("LUDEX_OIDC_DEFAULT_ROLE").is_some(),
                groups_claim: env_opt("LUDEX_OIDC_GROUPS_CLAIM").is_some(),
                admin_groups: env_opt("LUDEX_OIDC_ADMIN_GROUPS").is_some(),
            },
            storage_backend,
            s3,
            metrics_token: env_opt("LUDEX_METRICS_TOKEN"),
            achievement_scan_interval: Duration::from_secs(achievement_scan_interval_hours * 3_600),
            achievement_scan_roots,
            achievement_providers,
            achievement_local_api_urls,
            achievement_galaxy_db,
            achievement_allow_remote_apis: bool_env("LUDEX_ACHIEVEMENT_ALLOW_REMOTE_APIS"),
            virustotal_api_key: env_opt("LUDEX_VIRUSTOTAL_API_KEY")
                .filter(|value| !value.trim().is_empty()),
            virustotal_api_base: env_opt("LUDEX_VIRUSTOTAL_API_BASE")
                .map(|value| value.trim_end_matches('/').to_string())
                .filter(|value| !value.is_empty())
                .unwrap_or_else(|| crate::virustotal::API_BASE.to_string()),
            virustotal_per_minute,
            virustotal_daily_limit,
            virustotal_request_timeout,
            virustotal_rescan_tick,
        })
    }

    /// Configuration for the desktop app's in-process server.
    ///
    /// Binds an ephemeral loopback port, enables local mode (which
    /// auto-provisions an administrator and returns its token from
    /// [`crate::start`]) and does not read any bootstrap credentials.
    ///
    /// The extracted cache is **on** here (#241): the server runs on the same
    /// machine as the client, so the file transport is free of network cost,
    /// and the budget below bounds it. [`Config::with_extracted_cache`] applies
    /// the desktop setting; a self-hosted server still opts in through
    /// `LUDEX_EXTRACTED_CACHE` in [`Config::from_env`].
    pub fn for_local(games_dir: PathBuf, data_dir: PathBuf, media_dir: PathBuf) -> Self {
        let database_url = default_database_url(&data_dir);
        let library_roots = vec![games_dir.clone()];
        let backup_dir = data_dir.join("backups");
        let extracted_cache_dir = data_dir.join("extracted");
        Self {
            bind: SocketAddr::from(([127, 0, 0, 1], 0)),
            public_url: None,
            data_dir,
            games_dir: games_dir.clone(),
            media_dir,
            backup_dir,
            extracted_cache_enabled: true,
            extracted_cache_dir,
            extracted_cache_budget_bytes: DEFAULT_LOCAL_EXTRACTED_CACHE_BUDGET_BYTES,
            extracted_cache_ttl: Duration::from_secs(DEFAULT_EXTRACTED_CACHE_TTL_HOURS * 3_600),
            database_url,
            database_max_connections: crate::db::DEFAULT_MAX_CONNECTIONS,
            jwt_secret: None,
            server_name: "Ludex".to_string(),
            admin_username: None,
            admin_password: None,
            igdb_client_id: None,
            igdb_client_secret: None,
            web_dir: None,
            local_mode: true,
            ingest_allow_private: false,
            webhooks_allow_private: false,
            providers_allow_private: false,
            webhooks_backoff_ms: 1_000,
            scan_interval: Duration::from_secs(DEFAULT_SCAN_INTERVAL_SECONDS),
            library_roots,
            watcher_enabled: false,
            watcher_debounce: Duration::from_millis(DEFAULT_WATCHER_DEBOUNCE_MS),
            integrity_interval: Duration::from_secs(DEFAULT_INTEGRITY_INTERVAL_HOURS * 3_600),
            media_gc_grace: Duration::from_secs(DEFAULT_MEDIA_GC_GRACE_HOURS * 3_600),
            media_gc_interval: Duration::ZERO,
            library_health_interval: Duration::ZERO,
            saves_max_bytes: DEFAULT_SAVES_MAX_BYTES,
            jwt_ttl_minutes: DEFAULT_JWT_TTL_MINUTES,
            rate_limit_rps: 0,
            rate_limit_burst: DEFAULT_RATE_LIMIT_BURST,
            diagnostics_rate_limit: DEFAULT_DIAGNOSTICS_RATE_LIMIT,
            login_max_attempts: DEFAULT_LOGIN_MAX_ATTEMPTS,
            login_lockout: Duration::from_secs(DEFAULT_LOGIN_LOCKOUT_SECONDS),
            login_backoff: Duration::from_millis(500),
            desktop_handoff_ttl: Duration::from_secs(DEFAULT_DESKTOP_HANDOFF_TTL_SECONDS),
            desktop_releases_api: DEFAULT_DESKTOP_RELEASES_API.to_string(),
            desktop_releases_page: DEFAULT_DESKTOP_RELEASES_PAGE.to_string(),
            desktop_download_base_url: None,
            desktop_download_ttl: Duration::from_secs(DEFAULT_DESKTOP_DOWNLOAD_TTL_SECONDS),
            desktop_download_timeout: Duration::from_secs(DEFAULT_DESKTOP_DOWNLOAD_TIMEOUT_SECONDS),
            handoff_create_limit: DEFAULT_HANDOFF_CREATE_LIMIT,
            handoff_claim_limit: DEFAULT_HANDOFF_CLAIM_LIMIT,
            device_create_limit: DEFAULT_DEVICE_CREATE_LIMIT,
            device_approve_limit: DEFAULT_DEVICE_APPROVE_LIMIT,
            invitation_attempt_limit: DEFAULT_INVITATION_ATTEMPT_LIMIT,
            mfa_attempt_limit: DEFAULT_MFA_ATTEMPT_LIMIT,
            upload_chunk_bytes: DEFAULT_UPLOAD_CHUNK_BYTES,
            upload_max_bytes: DEFAULT_UPLOAD_MAX_BYTES,
            // The desktop enforces its own per-location floor before asking
            // the embedded server to accept an upload (#290).
            disk_floor_bytes: Some(0),
            upload_ttl: Duration::from_secs(DEFAULT_UPLOAD_TTL_HOURS * 3_600),
            openapi_docs: false,
            oidc_issuer: None,
            oidc_client_id: None,
            oidc_client_secret: None,
            oidc_redirect_url: None,
            oidc_scopes: "openid profile email".to_string(),
            oidc_display_name: "SSO".to_string(),
            oidc_auto_create: true,
            oidc_default_role: Role::User,
            oidc_admin_groups: Vec::new(),
            oidc_groups_claim: "groups".to_string(),
            oidc_public_base_url: None,
            oidc_env_locked: OidcEnvLocked::default(),
            storage_backend: StorageBackend::Local,
            s3: None,
            metrics_token: None,
            achievement_scan_interval: Duration::ZERO,
            achievement_scan_roots: vec![games_dir],
            achievement_providers: DEFAULT_ACHIEVEMENT_PROVIDERS
                .iter()
                .map(|provider| (*provider).to_string())
                .collect(),
            achievement_local_api_urls: DEFAULT_ACHIEVEMENT_API_URLS
                .iter()
                .map(|url| (*url).to_string())
                .collect(),
            achievement_galaxy_db: None,
            achievement_allow_remote_apis: false,
            virustotal_api_key: None,
            virustotal_api_base: crate::virustotal::API_BASE.to_string(),
            virustotal_per_minute: crate::virustotal::PER_MINUTE_LIMIT,
            virustotal_daily_limit: crate::virustotal::DAILY_LIMIT,
            virustotal_request_timeout: Duration::from_secs(20),
            virustotal_rescan_tick: Duration::from_secs(30),
        }
    }

    /// Overrides the bind address.
    #[must_use]
    pub fn with_bind(mut self, bind: SocketAddr) -> Self {
        self.bind = bind;
        self
    }

    /// Overrides the display name.
    #[must_use]
    pub fn with_server_name(mut self, name: impl Into<String>) -> Self {
        self.server_name = name.into();
        self
    }

    /// Overrides the automatic scan interval.
    #[must_use]
    pub fn with_scan_interval(mut self, interval: Duration) -> Self {
        self.scan_interval = interval;
        self
    }

    /// Applies the desktop's "Server file cache" setting (#241).
    ///
    /// `budget_bytes` bounds the extracted cache (`0` falls back to
    /// [`DEFAULT_LOCAL_EXTRACTED_CACHE_BUDGET_BYTES]`), so a stale or hand-edited
    /// setting can never turn the cache unbounded. The embedded server passes
    /// this; [`Config::from_env`] keeps `LUDEX_EXTRACTED_CACHE` as the opt-in
    /// for self-hosted deployments.
    #[must_use]
    pub fn with_extracted_cache(mut self, enabled: bool, budget_bytes: u64) -> Self {
        self.extracted_cache_enabled = enabled;
        self.extracted_cache_budget_bytes = if budget_bytes == 0 {
            DEFAULT_LOCAL_EXTRACTED_CACHE_BUDGET_BYTES
        } else {
            budget_bytes
        };
        self
    }

    /// Whether IGDB credentials are configured.
    #[must_use]
    pub fn igdb_enabled(&self) -> bool {
        self.igdb_client_id.is_some() && self.igdb_client_secret.is_some()
    }

    /// Whether OIDC SSO is configured.
    #[must_use]
    pub fn oidc_enabled(&self) -> bool {
        self.oidc_issuer.is_some()
    }

    /// Whether game archives are uploaded to and served from S3.
    #[must_use]
    pub fn s3_enabled(&self) -> bool {
        self.storage_backend == StorageBackend::S3 && self.s3.is_some()
    }
}

/// Builds the default SQLite URL for a data directory.
#[must_use]
pub fn default_database_url(data_dir: &Path) -> String {
    let path = data_dir.join("ludex.db");
    format!("sqlite://{}?mode=rwc", path.display())
}

/// Parses `LUDEX_LIBRARY_ROOTS` into an ordered, de-duplicated list.
///
/// The ingest target (`games_dir`) is always present and always first so new
/// downloads land in a known root. Empty entries are ignored.
#[must_use]
pub fn parse_library_roots(value: Option<&str>, games_dir: &Path) -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = Vec::new();
    for part in value.unwrap_or_default().split(',') {
        let trimmed = part.trim();
        if trimmed.is_empty() {
            continue;
        }
        let path = PathBuf::from(trimmed);
        if !roots.contains(&path) {
            roots.push(path);
        }
    }
    if roots.is_empty() {
        roots.push(games_dir.to_path_buf());
    } else if !roots.iter().any(|root| root == games_dir) {
        roots.insert(0, games_dir.to_path_buf());
    }
    roots
}

/// Splits a comma-separated environment value into trimmed, non-empty entries.
#[must_use]
pub fn split_list(value: &str) -> Vec<String> {
    value
        .split(',')
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .map(str::to_string)
        .collect()
}

/// Parses a comma-separated list of paths, de-duplicated and in order.
#[must_use]
pub fn parse_path_list(value: Option<&str>) -> Option<Vec<PathBuf>> {
    let paths = split_list(value?)
        .into_iter()
        .map(PathBuf::from)
        .collect::<Vec<_>>();
    (!paths.is_empty()).then_some(paths)
}

fn env_opt(name: &str) -> Option<String> {
    env::var(name)
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

/// Validates and normalizes `LUDEX_PUBLIC_URL`: http(s), no trailing slash.
fn normalize_public_url(value: &str) -> Result<String> {
    let trimmed = value.trim().trim_end_matches('/');
    if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
        anyhow::bail!("LUDEX_PUBLIC_URL must start with http:// or https://");
    }
    if trimmed.len() <= "https://".len() || trimmed.contains(char::is_whitespace) {
        anyhow::bail!("LUDEX_PUBLIC_URL is not a valid URL");
    }
    Ok(trimmed.to_string())
}

/// Reads the S3 settings. Every required value is validated before the server
/// binds, so a typo fails loudly instead of silently falling back to local
/// storage. No network call is made here.
fn parse_s3_config() -> Result<S3Config> {
    let bucket =
        env_opt("LUDEX_S3_BUCKET").context("LUDEX_S3_BUCKET is required for s3 storage")?;
    let access_key =
        env_opt("LUDEX_S3_ACCESS_KEY").context("LUDEX_S3_ACCESS_KEY is required for s3 storage")?;
    let secret_key =
        env_opt("LUDEX_S3_SECRET_KEY").context("LUDEX_S3_SECRET_KEY is required for s3 storage")?;
    let endpoint =
        env_opt("LUDEX_S3_ENDPOINT").map(|value| value.trim_end_matches('/').to_string());
    let prefix = env_opt("LUDEX_S3_PREFIX").map(|value| {
        value
            .trim()
            .trim_matches('/')
            .trim_start_matches('/')
            .to_string()
    });
    Ok(S3Config {
        endpoint,
        region: env_opt("LUDEX_S3_REGION").unwrap_or_else(|| DEFAULT_S3_REGION.to_string()),
        bucket,
        access_key,
        secret_key,
        path_style: bool_env("LUDEX_S3_PATH_STYLE"),
        prefix: prefix.filter(|value| !value.is_empty()),
    })
}

fn env_path(name: &str, default: &str) -> PathBuf {
    PathBuf::from(env_opt(name).unwrap_or_else(|| default.to_string()))
}

fn bool_env(name: &str) -> bool {
    bool_env_default(name, false)
}

fn bool_env_default(name: &str, default: bool) -> bool {
    env_opt(name).map_or(default, |value| {
        matches!(
            value.to_ascii_lowercase().as_str(),
            "1" | "true" | "yes" | "on"
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn public_url_is_validated_and_normalized() {
        assert_eq!(
            normalize_public_url(" https://ludex.example.com/ ").expect("valid"),
            "https://ludex.example.com"
        );
        assert_eq!(
            normalize_public_url("http://10.1.20.50:8080").expect("valid"),
            "http://10.1.20.50:8080"
        );
        assert!(normalize_public_url("ludex.example.com").is_err());
        assert!(normalize_public_url("https://").is_err());
        assert!(normalize_public_url("https://ludex.example.com/a b").is_err());
    }

    #[test]
    fn local_config_is_loopback_and_local() {
        let config = Config::for_local(
            PathBuf::from("/tmp/games"),
            PathBuf::from("/tmp/data"),
            PathBuf::from("/tmp/media"),
        );
        assert!(config.local_mode);
        assert!(config.bind.ip().is_loopback());
        assert_eq!(config.bind.port(), 0);
        assert!(config.database_url.contains("/tmp/data/ludex.db"));
        assert!(!config.igdb_enabled());
        assert_eq!(config.saves_max_bytes, DEFAULT_SAVES_MAX_BYTES);
        assert_eq!(
            config.database_max_connections,
            crate::db::DEFAULT_MAX_CONNECTIONS
        );
    }

    #[test]
    fn local_config_serves_the_extracted_cache_by_default() {
        // #241: the embedded server runs on the client's machine, so the file
        // transport is usable without an environment opt-in — and bounded.
        let config = Config::for_local(
            PathBuf::from("/tmp/games"),
            PathBuf::from("/tmp/data"),
            PathBuf::from("/tmp/media"),
        );
        assert!(config.extracted_cache_enabled);
        assert_eq!(
            config.extracted_cache_budget_bytes,
            DEFAULT_LOCAL_EXTRACTED_CACHE_BUDGET_BYTES
        );
        assert_eq!(
            config.extracted_cache_dir,
            PathBuf::from("/tmp/data/extracted")
        );
        assert_eq!(
            config.extracted_cache_ttl,
            Duration::from_secs(DEFAULT_EXTRACTED_CACHE_TTL_HOURS * 3_600)
        );
    }

    #[test]
    fn the_desktop_cache_setting_overrides_the_local_default() {
        let local = || {
            Config::for_local(
                PathBuf::from("/tmp/games"),
                PathBuf::from("/tmp/data"),
                PathBuf::from("/tmp/media"),
            )
        };
        let disabled = local().with_extracted_cache(false, 8 * 1024 * 1024 * 1024);
        assert!(!disabled.extracted_cache_enabled);
        assert_eq!(
            disabled.extracted_cache_budget_bytes,
            8 * 1024 * 1024 * 1024
        );

        let enabled = local().with_extracted_cache(true, 8 * 1024 * 1024 * 1024);
        assert!(enabled.extracted_cache_enabled);

        // A zero budget is never "unlimited": it falls back to the bounded
        // local default.
        let zero = local().with_extracted_cache(true, 0);
        assert_eq!(
            zero.extracted_cache_budget_bytes,
            DEFAULT_LOCAL_EXTRACTED_CACHE_BUDGET_BYTES
        );
    }

    #[test]
    fn the_server_environment_keeps_the_cache_opt_in() {
        // A self-hosted deployment stays off until `LUDEX_EXTRACTED_CACHE=1`
        // (#231/#241); only the embedded local server defaults to on.
        if env_opt("LUDEX_EXTRACTED_CACHE").is_some() {
            return;
        }
        let config = Config::from_env().expect("configuration from the environment");
        assert!(!config.extracted_cache_enabled);
        assert_eq!(
            config.extracted_cache_budget_bytes,
            DEFAULT_EXTRACTED_CACHE_BUDGET_BYTES
        );
    }

    #[test]
    fn storage_backend_parses_aliases() {
        assert_eq!(
            "local".parse::<StorageBackend>().expect("local"),
            StorageBackend::Local
        );
        assert_eq!(
            " disk ".parse::<StorageBackend>().expect("disk"),
            StorageBackend::Local
        );
        assert_eq!(
            "minio".parse::<StorageBackend>().expect("minio"),
            StorageBackend::S3
        );
        assert!("nfs".parse::<StorageBackend>().is_err());
    }

    #[test]
    fn s3_prefix_joins_without_duplicate_slashes() {
        let config = S3Config {
            endpoint: None,
            region: "us-east-1".to_string(),
            bucket: "ludex".to_string(),
            access_key: "AKIAEXAMPLE".to_string(),
            secret_key: "super-secret-value".to_string(),
            path_style: true,
            prefix: Some("prod".to_string()),
        };
        assert_eq!(config.key("/archives/a.zip"), "prod/archives/a.zip");
        let debug = format!("{config:?}");
        assert!(!debug.contains("super-secret-value"));
        assert!(!debug.contains("AKIAEXAMPLE"));
    }

    #[test]
    fn default_database_url_uses_rwc_mode() {
        let url = default_database_url(Path::new("/srv/ludex"));
        assert_eq!(url, "sqlite:///srv/ludex/ludex.db?mode=rwc");
    }

    #[test]
    fn library_roots_keep_games_dir_first_and_drop_duplicates() {
        let games = Path::new("/games");
        assert_eq!(parse_library_roots(None, games), vec![games.to_path_buf()]);
        assert_eq!(
            parse_library_roots(Some("  , /mnt/one , /mnt/one,/mnt/two "), games),
            vec![
                games.to_path_buf(),
                PathBuf::from("/mnt/one"),
                PathBuf::from("/mnt/two"),
            ]
        );
        assert_eq!(
            parse_library_roots(Some("/mnt/one,/games,/mnt/two"), games),
            vec![
                PathBuf::from("/mnt/one"),
                games.to_path_buf(),
                PathBuf::from("/mnt/two"),
            ]
        );
    }

    #[test]
    fn local_config_disables_watcher_and_scheduled_gc() {
        let config = Config::for_local(
            PathBuf::from("/tmp/games"),
            PathBuf::from("/tmp/data"),
            PathBuf::from("/tmp/media"),
        );
        assert!(!config.watcher_enabled);
        assert_eq!(config.library_roots, vec![PathBuf::from("/tmp/games")]);
        assert_eq!(config.media_gc_interval, Duration::ZERO);
        assert_eq!(config.media_gc_grace, Duration::from_secs(24 * 3_600));
        assert_eq!(config.achievement_scan_interval, Duration::ZERO);
        assert_eq!(config.achievement_providers.len(), 3);
        assert_eq!(
            config.achievement_scan_roots,
            vec![PathBuf::from("/tmp/games")]
        );
        assert!(!config.achievement_allow_remote_apis);
    }

    #[test]
    fn achievement_path_lists_are_trimmed_and_empty_is_none() {
        assert_eq!(
            parse_path_list(Some(" /mnt/games , , /mnt/extra ")),
            Some(vec![
                PathBuf::from("/mnt/games"),
                PathBuf::from("/mnt/extra")
            ])
        );
        assert_eq!(parse_path_list(Some("  , ")), None);
        assert_eq!(parse_path_list(None), None);
        assert_eq!(
            split_list(" game_files , gog_galaxy_api "),
            vec!["game_files".to_string(), "gog_galaxy_api".to_string()]
        );
    }
}
