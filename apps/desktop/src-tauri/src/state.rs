//! Application state managed by Tauri.

use rusqlite::Connection;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager};
use tokio::sync::Mutex as AsyncMutex;
use tokio_util::sync::CancellationToken;

use crate::db;
use crate::game_executables::ExecutableCache;
use crate::install::{InstallJob, InstallParams};
use crate::profiles;
use crate::secrets::SecretStore;
use crate::settings::{self, LocalSettings};

/// Download slots: one archive at a time by default, two when the expert
/// `downloadConcurrency` setting allows it (#221). The slot is released as soon
/// as the transfer ends, so the next queued game downloads while this one
/// extracts.
pub const MAX_CONCURRENT_DOWNLOADS: usize = 2;

/// Extraction/commit slots: one unpacker and one final `rename`/manifest pass at
/// a time (#202/#221). Never raised by settings: two unpackers on the same disk
/// only thrash.
pub const MAX_CONCURRENT_EXTRACTS: usize = 1;

/// Counting semaphore whose limit can change at runtime (#221).
///
/// The download concurrency is a setting, so the pool size changes while jobs
/// run. `tokio::sync::Semaphore` cannot shrink, hence this small counter: `used`
/// is bumped with a CAS, `limit` is read on every attempt, and dropping the
/// returned [`SlotGuard`] frees one slot and wakes the waiters.
#[derive(Debug)]
pub struct SlotLimiter {
    limit: AtomicUsize,
    used: AtomicUsize,
    changed: tokio::sync::Notify,
}

impl SlotLimiter {
    pub fn new(limit: usize) -> Arc<Self> {
        Arc::new(Self {
            limit: AtomicUsize::new(limit.max(1)),
            used: AtomicUsize::new(0),
            changed: tokio::sync::Notify::new(),
        })
    }

    pub fn limit(&self) -> usize {
        self.limit.load(Ordering::SeqCst)
    }

    /// Change the limit (clamped to at least one) and wake the waiters, so
    /// raising it starts a waiting download immediately.
    pub fn set_limit(&self, limit: usize) {
        self.limit.store(limit.max(1), Ordering::SeqCst);
        self.changed.notify_waiters();
    }

    pub fn in_use(&self) -> usize {
        self.used.load(Ordering::SeqCst)
    }

    fn take(&self) -> bool {
        let mut used = self.used.load(Ordering::SeqCst);
        loop {
            if used >= self.limit() {
                return false;
            }
            match self.used.compare_exchange_weak(
                used,
                used + 1,
                Ordering::SeqCst,
                Ordering::SeqCst,
            ) {
                Ok(_) => return true,
                Err(current) => used = current,
            }
        }
    }

    /// Never waits: `None` when every slot is taken.
    pub fn try_acquire(self: &Arc<Self>) -> Option<SlotGuard> {
        self.take().then(|| SlotGuard {
            slots: Arc::clone(self),
        })
    }

    /// Waits for a free slot, honouring nothing but drop-safety: the caller
    /// wraps it in `tokio::select!` when it also listens to cancel/pause.
    pub async fn acquire(self: &Arc<Self>) -> SlotGuard {
        loop {
            // Register before the check so a release cannot be missed.
            let notified = self.changed.notified();
            if self.take() {
                return SlotGuard {
                    slots: Arc::clone(self),
                };
            }
            notified.await;
        }
    }
}

/// One held slot; dropping it frees the slot for the next waiter.
#[derive(Debug)]
pub struct SlotGuard {
    slots: Arc<SlotLimiter>,
}

impl Drop for SlotGuard {
    fn drop(&mut self) {
        self.slots.used.fetch_sub(1, Ordering::SeqCst);
        self.slots.changed.notify_waiters();
    }
}

/// A launched game process, watched until its whole process tree exits.
pub struct ProcessEntry {
    pub child: Mutex<std::process::Child>,
    /// Root PID of the launched game (the direct child of Ludex).
    pub pid: u32,
    pub game_id: i64,
    pub started_at: chrono::DateTime<chrono::Utc>,
    pub started: std::time::Instant,
    /// `<appDataDir>/logs/launch-*.log` capturing the wrapper's output (#280).
    /// `None` for native launchers and URI launches.
    pub launch_log: Option<PathBuf>,
    /// Profile this session launched (#298); `None` for emulated ROMs, which
    /// have no compatibility plan to revert.
    pub plan: Option<crate::launch_recovery::PlanSnapshot>,
    /// Set by `stop_game` and force close: an intentional stop is never a
    /// failed launch (#298).
    pub stopped: std::sync::atomic::AtomicBool,
    /// The auto-configuration plan this session applied (#297). Separate from
    /// [`Self::plan`], which is the recovery snapshot: the plan explains the
    /// decision, the snapshot is what a revert restores.
    pub auto_plan: Option<Box<crate::launch_plan::LaunchPlan>>,
    /// Virtual gamepad created for this session (#315). `Some` only when the
    /// game opted in, `/dev/uinput` was usable and a physical pad could be
    /// read; dropping the entry (or calling `stop`) destroys the device.
    pub virtual_pad: Option<crate::virtual_pad::VirtualPadBridge>,
}

/// OS network reachability reported by the web shell (#212).
///
/// The desktop owns the retry sleeps, so it needs to know when the machine is
/// offline: a retry timer must not burn attempts (or spin) while there is no
/// route. The flag is toggled from `navigator.onLine` events and read by the
/// download loops; the initial value is "online" so a browser that never sends
/// the event does not block downloads.
#[derive(Debug)]
pub struct NetworkGate {
    online: AtomicBool,
    changed: tokio::sync::Notify,
}

impl Default for NetworkGate {
    fn default() -> Self {
        Self::new()
    }
}

impl NetworkGate {
    pub fn new() -> Self {
        Self {
            online: AtomicBool::new(true),
            changed: tokio::sync::Notify::new(),
        }
    }

    pub fn set_online(&self, online: bool) {
        self.online.store(online, Ordering::SeqCst);
        // Wake every waiter on both transitions: a waiter only acts on the
        // state it observes, so notifying on "offline" is harmless and keeps a
        // wait that started online from sleeping through the change.
        self.changed.notify_waiters();
    }

    pub fn is_online(&self) -> bool {
        self.online.load(Ordering::SeqCst)
    }

    /// Wait for `online = true`; returns immediately when already online.
    pub async fn wait_online(&self) {
        loop {
            // Register before reading the flag: `notify_waiters` does not
            // buffer, so this ordering cannot lose a transition.
            let notified = self.changed.notified();
            if self.is_online() {
                return;
            }
            notified.await;
        }
    }
}

/// An install job: immutable request parameters, cancellation, live status and
/// the paths needed to persist/resume it.
pub struct JobEntry {
    pub params: InstallParams,
    pub cancel: CancellationToken,
    /// Fires when the user asks a job waiting in a retry backoff to try right
    /// now (#212). Replaced on resume so a stale notification cannot skip a
    /// later wait.
    pub retry_now: tokio::sync::Notify,
    /// Cancelled by `pause_install`, replaced by `resume_install`. A paused job
    /// keeps its `.part` file and its place in the queue.
    pub pause: Mutex<CancellationToken>,
    /// True while a worker is running for this entry, so resuming twice cannot
    /// start two downloads for the same job.
    pub running: AtomicBool,
    pub job: Mutex<InstallJob>,
    pub created_at: String,
    pub part_path: Mutex<Option<String>>,
    pub install_path: Mutex<Option<String>>,
    /// Staging folder of the current attempt. A resumable stream install may
    /// adopt the folder of a previous attempt, so cancel/pause must use the
    /// path the worker actually wrote to (#115).
    pub staging_path: Mutex<Option<String>>,
    /// Hex bitset of completed stream-install entries (#115). Kept in the job
    /// entry so the regular job persistence writes it with the rest of the row.
    pub stream_completed: Mutex<Option<String>>,
}

impl JobEntry {
    pub fn snapshot(&self) -> InstallJob {
        match self.job.lock() {
            Ok(job) => job.clone(),
            Err(poisoned) => poisoned.into_inner().clone(),
        }
    }

    pub fn update(&self, change: impl FnOnce(&mut InstallJob)) {
        match self.job.lock() {
            Ok(mut job) => change(&mut job),
            Err(poisoned) => change(&mut poisoned.into_inner()),
        }
    }

    pub fn set_part_path(&self, path: Option<String>) {
        match self.part_path.lock() {
            Ok(mut slot) => *slot = path,
            Err(poisoned) => *poisoned.into_inner() = path,
        }
    }

    pub fn set_install_path(&self, path: Option<String>) {
        match self.install_path.lock() {
            Ok(mut slot) => *slot = path,
            Err(poisoned) => *poisoned.into_inner() = path,
        }
    }

    pub fn set_staging_path(&self, path: Option<String>) {
        match self.staging_path.lock() {
            Ok(mut slot) => *slot = path,
            Err(poisoned) => *poisoned.into_inner() = path,
        }
    }

    pub fn staging_path(&self) -> Option<String> {
        self.staging_path.lock().ok().and_then(|slot| slot.clone())
    }

    pub fn set_stream_completed(&self, value: Option<String>) {
        match self.stream_completed.lock() {
            Ok(mut slot) => *slot = value,
            Err(poisoned) => *poisoned.into_inner() = value,
        }
    }

    pub fn stream_completed(&self) -> Option<String> {
        self.stream_completed
            .lock()
            .map(|slot| slot.clone())
            .unwrap_or_default()
    }

    /// The pause token captured by the current worker.
    pub fn pause_token(&self) -> CancellationToken {
        match self.pause.lock() {
            Ok(token) => token.clone(),
            Err(poisoned) => poisoned.into_inner().clone(),
        }
    }

    pub fn request_pause(&self) {
        self.pause_token().cancel();
    }

    /// Skip the current retry backoff without touching the connection (#212).
    pub fn request_retry_now(&self) {
        // `notify_one` keeps a permit, so a click that lands just before the
        // worker starts its sleep is not lost.
        self.retry_now.notify_one();
    }

    pub fn retry_signal(&self) -> &tokio::sync::Notify {
        &self.retry_now
    }

    /// Give the job a fresh pause token when it resumes.
    pub fn clear_pause(&self) {
        match self.pause.lock() {
            Ok(mut token) => *token = CancellationToken::new(),
            Err(poisoned) => *poisoned.into_inner() = CancellationToken::new(),
        }
    }

    pub fn stored_paths(&self) -> (Option<String>, Option<String>) {
        let part = self
            .part_path
            .lock()
            .map(|slot| slot.clone())
            .unwrap_or_default();
        let install = self
            .install_path
            .lock()
            .map(|slot| slot.clone())
            .unwrap_or_default();
        (part, install)
    }
}

pub struct AppState {
    pub app_data: PathBuf,
    pub settings_path: PathBuf,
    pub settings: Mutex<LocalSettings>,
    pub db: Mutex<Connection>,
    pub server: AsyncMutex<Option<ludex_server::ServerHandle>>,
    pub jobs: Mutex<HashMap<String, Arc<JobEntry>>>,
    pub processes: Mutex<HashMap<String, Arc<ProcessEntry>>>,
    /// Cancellation flags for `run_installer` runs, per game (#7).
    pub installers: Mutex<HashMap<i64, Arc<AtomicBool>>>,
    /// Short-lived executable listings for the Launch options picker (#143).
    pub executables: Mutex<ExecutableCache>,
    pub http: reqwest::Client,
    /// OS reachability reported by the web shell (#212); retry waits pause
    /// while it is false without consuming an attempt.
    pub network: NetworkGate,
    /// Network slots (#221): 1 by default, 2 with `downloadConcurrency`.
    pub download_slots: Arc<SlotLimiter>,
    /// Extraction/commit slots (#221): always one.
    pub extract_slots: Arc<SlotLimiter>,
    /// Per-volume disk-space reservations (#222). Rebuilt from the active jobs
    /// at startup, so a restart never double-counts.
    pub space: crate::space::SpaceLedger,
    /// Per-profile tokens (#24): OS keychain, or a local SQLite fallback.
    pub secrets: SecretStore,
    /// Pending desktop web sign-in attempts (#157), keyed by the generated
    /// state.
    pub oidc_logins: Arc<crate::oidc_login::LoginSessions>,
    /// App lock (PIN + Touch ID): persisted config and runtime lock state.
    pub app_lock: crate::app_lock::AppLock,
    /// In-game overlay runtime (#144): open state and native listener status.
    pub overlay: crate::overlay::OverlayRuntime,
    /// Local crash reports and opt-in diagnostics (#171).
    pub diagnostics: crate::diagnostics::DiagnosticsStore,
    /// In-flight "Make it run" tasks, keyed by game id (#178).
    pub runtimes: Mutex<HashMap<i64, Arc<crate::runtime::RuntimeRun>>>,
    /// Shader warm-start queue (#293): one preparation at a time, in memory.
    pub shader_prep: Arc<crate::shader_prep::ShaderPrepQueue>,
}

/// Why the application state could not be built at startup (#394).
///
/// The database variant keeps [`db::DbOpenError`] intact so `lib.rs` can tell
/// a file written by a newer build (which must show a dialog and exit
/// non-zero) apart from settings or folder failures (which keep failing the
/// setup hook).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StartupError {
    /// The local index could not be opened.
    Database(db::DbOpenError),
    /// Settings, folders, the HTTP client or another non-database failure.
    Other(String),
}

impl std::fmt::Display for StartupError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Database(error) => error.fmt(f),
            Self::Other(message) => f.write_str(message),
        }
    }
}

impl std::error::Error for StartupError {}

impl From<db::DbOpenError> for StartupError {
    fn from(error: db::DbOpenError) -> Self {
        Self::Database(error)
    }
}

impl From<String> for StartupError {
    fn from(message: String) -> Self {
        Self::Other(message)
    }
}

impl AppState {
    pub fn new(app: &AppHandle) -> Result<Self, StartupError> {
        let app_data = app
            .path()
            .app_data_dir()
            .map_err(|e| format!("Could not resolve the application data folder: {e}"))?;
        std::fs::create_dir_all(&app_data).map_err(|e| {
            format!(
                "Could not create the application data folder {}: {e}",
                app_data.display()
            )
        })?;

        let settings_path = app_data.join("settings.json");
        let mut loaded = settings::load(&settings_path, &app_data);
        loaded.normalize(&app_data);
        // #24: the existing single-server configuration becomes the first
        // saved profile, with a stable id.
        profiles::sync_profiles(&mut loaded, &crate::util::now_rfc3339());
        settings::ensure_dirs(&loaded)?;
        settings::save(&settings_path, &loaded)?;

        let secrets = SecretStore::new(&app_data);
        if let Some(token) = crate::util::non_empty(loaded.token.as_deref()) {
            if !loaded.active_server_id.is_empty() {
                if let Err(error) =
                    secrets.set(&profiles::secret_key(&loaded.active_server_id), token)
                {
                    tracing::warn!(error = %error, "could not copy the current token into the secret store");
                }
            }
        }

        // Each server profile has its own index; the first profile adopts the
        // legacy database so nothing is lost on upgrade.
        let database_path = profiles::adopt_legacy_database(&app_data, &loaded.active_server_id)?;
        let database = db::open(&database_path)?;

        let interrupted_message = if loaded.auto_resume_downloads {
            crate::install::INTERRUPTED_MESSAGE
        } else {
            "Ludex closed before this install finished. Resume to continue."
        };
        match db::mark_interrupted_jobs(&database, interrupted_message, &crate::util::now_rfc3339())
        {
            Ok(0) => {}
            Ok(count) => tracing::warn!(count, "marked interrupted install jobs"),
            Err(error) => tracing::warn!(error = %error, "could not mark interrupted install jobs"),
        }

        let http = reqwest::Client::builder()
            .user_agent(format!("ludex-desktop/{}", env!("CARGO_PKG_VERSION")))
            .redirect(reqwest::redirect::Policy::limited(10))
            .connect_timeout(std::time::Duration::from_secs(20))
            // Large transfers sit idle behind Caddy between chunks; TCP
            // keepalive keeps the socket alive without masking a real stall,
            // which is detected per-read in `install::download_into` (#195).
            .tcp_keepalive(std::time::Duration::from_secs(30))
            .tcp_nodelay(true)
            .build()
            .map_err(|e| format!("Could not create the HTTP client: {e}"))?;

        let mut server_urls: Vec<String> = loaded
            .servers
            .iter()
            .map(|profile| profile.url.clone())
            .collect();
        if !loaded.server_url.trim().is_empty() {
            server_urls.push(loaded.server_url.clone());
        }
        let download_limit = usize::try_from(
            loaded
                .download_concurrency
                .clamp(1, MAX_CONCURRENT_DOWNLOADS as u64),
        )
        .unwrap_or(1);
        let diagnostics = crate::diagnostics::DiagnosticsStore::new(
            Some(crate::diagnostics::store_path(&app_data)),
            crate::diagnostics::local_redaction_context(server_urls),
        );
        // Loaded before the state is built so a restart with the lock enabled
        // starts locked. A broken file disables the lock instead of failing
        // startup.
        let app_lock = crate::app_lock::AppLock::load(&app_data);

        Ok(Self {
            app_data,
            settings_path,
            settings: Mutex::new(loaded),
            db: Mutex::new(database),
            server: AsyncMutex::new(None),
            jobs: Mutex::new(HashMap::new()),
            processes: Mutex::new(HashMap::new()),
            installers: Mutex::new(HashMap::new()),
            executables: Mutex::new(ExecutableCache::default()),
            http,
            network: NetworkGate::new(),
            download_slots: SlotLimiter::new(download_limit),
            extract_slots: SlotLimiter::new(MAX_CONCURRENT_EXTRACTS),
            space: crate::space::SpaceLedger::new(),
            secrets,
            oidc_logins: Arc::new(crate::oidc_login::LoginSessions::new()),
            app_lock,
            overlay: crate::overlay::OverlayRuntime::default(),
            diagnostics,
            runtimes: Mutex::new(HashMap::new()),
            shader_prep: Arc::new(crate::shader_prep::ShaderPrepQueue::new()),
        })
    }

    pub fn settings_snapshot(&self) -> LocalSettings {
        match self.settings.lock() {
            Ok(settings) => settings.clone(),
            Err(poisoned) => poisoned.into_inner().clone(),
        }
    }

    /// Persist and apply a change to settings. The in-memory value is only
    /// updated once the file write succeeded.
    pub fn update_settings(
        &self,
        change: impl FnOnce(&mut LocalSettings),
    ) -> Result<LocalSettings, String> {
        let mut next = self.settings_snapshot();
        change(&mut next);
        self.persist_settings(next)
    }

    /// Validate, save and install a complete settings value.
    ///
    /// Profile metadata is synchronised first (#24), and the active token is
    /// copied to the secret store; a secret store failure never blocks a
    /// settings save (the token stays in `settings.json` as before).
    pub fn persist_settings(&self, mut next: LocalSettings) -> Result<LocalSettings, String> {
        let mut guard = self
            .settings
            .lock()
            .map_err(|_| "The settings lock is poisoned; restart Ludex.".to_string())?;
        let previous_active = guard.active_server_id.clone();
        next.normalize(&self.app_data);
        profiles::sync_profiles(&mut next, &crate::util::now_rfc3339());
        settings::validate(&next)?;
        settings::ensure_dirs(&next)?;
        settings::save(&self.settings_path, &next)?;
        if let Some(token) = crate::util::non_empty(next.token.as_deref()) {
            if !next.active_server_id.is_empty() {
                if let Err(error) = self
                    .secrets
                    .set(&profiles::secret_key(&next.active_server_id), token)
                {
                    tracing::warn!(error = %error, "the token was saved in settings.json but not in the secret store");
                }
            }
        }
        *guard = next.clone();
        drop(guard);

        // #221: the download concurrency is a setting; applying it here means a
        // raised limit admits a waiting download without a restart.
        self.download_slots.set_limit(
            usize::try_from(
                next.download_concurrency
                    .clamp(1, MAX_CONCURRENT_DOWNLOADS as u64),
            )
            .unwrap_or(1),
        );

        // #288: the "stay awake after the last job" window is live; a saved
        // change applies to the running inhibitor without a restart.
        crate::inhibit::set_grace_minutes(next.keep_awake_after_minutes);

        // A different server means a different index: adopt or open it now so
        // installs made right after the switch are written to the right place.
        // Done after releasing the settings lock to keep the lock order simple.
        if next.active_server_id != previous_active {
            if let Err(error) = self.open_server_database(&next.active_server_id) {
                tracing::warn!(error = %error, "the desktop index was not switched");
            }
        }
        Ok(next)
    }

    /// Swap the desktop index when the active server changes (#24). Refused
    /// while a job or a game is running by the command layer.
    pub fn open_server_database(&self, active_id: &str) -> Result<(), String> {
        let path = profiles::adopt_legacy_database(&self.app_data, active_id)?;
        let connection = db::open(&path).map_err(|error| error.to_string())?;
        let mut guard = self
            .db
            .lock()
            .map_err(|_| "The local database is unavailable; restart Ludex.".to_string())?;
        *guard = connection;
        tracing::info!(server = active_id, path = %path.display(), "desktop index switched");
        Ok(())
    }

    pub fn prune_finished_jobs(&self) {
        let Ok(mut jobs) = self.jobs.lock() else {
            return;
        };
        if jobs.len() <= 64 {
            return;
        }
        let finished: Vec<String> = jobs
            .iter()
            .filter(|(_, entry)| {
                matches!(
                    entry.snapshot().phase,
                    crate::install::InstallPhase::Done
                        | crate::install::InstallPhase::Cancelled
                        | crate::install::InstallPhase::Error
                )
            })
            .map(|(id, _)| id.clone())
            .collect();
        for id in finished.into_iter().take(jobs.len().saturating_sub(32)) {
            jobs.remove(&id);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_slot_limiter_caps_the_concurrency() {
        let slots = SlotLimiter::new(1);
        let first = slots.try_acquire().expect("the first slot");
        assert!(slots.try_acquire().is_none(), "no second slot at limit 1");
        assert_eq!(slots.in_use(), 1);
        drop(first);
        assert_eq!(slots.in_use(), 0);
        assert!(slots.try_acquire().is_some());
    }

    #[tokio::test]
    async fn a_waiting_acquire_is_woken_by_a_release() {
        let slots = SlotLimiter::new(1);
        let held = slots.try_acquire().expect("the first slot");
        let waiter = {
            let slots = Arc::clone(&slots);
            tokio::spawn(async move { slots.acquire().await })
        };
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        assert!(!waiter.is_finished(), "the second acquire must wait");
        drop(held);
        let guard = tokio::time::timeout(std::time::Duration::from_secs(2), waiter)
            .await
            .expect("the release wakes the waiter")
            .expect("the task joins");
        drop(guard);
        assert_eq!(slots.in_use(), 0);
    }

    #[tokio::test]
    async fn raising_the_limit_admits_a_second_download() {
        let slots = SlotLimiter::new(1);
        let _first = slots.try_acquire().expect("the first slot");
        assert!(slots.try_acquire().is_none());
        // `downloadConcurrency = 2` (#221): the same run admits a second one.
        slots.set_limit(2);
        assert_eq!(slots.limit(), 2);
        assert!(slots.try_acquire().is_some());
        // Lowering it back never cancels a running transfer, it only stops new
        // acquisitions until enough slots are free again.
        slots.set_limit(1);
        assert_eq!(slots.limit(), 1);
        assert!(slots.try_acquire().is_none());
    }

    #[test]
    fn the_limit_never_drops_to_zero() {
        let slots = SlotLimiter::new(0);
        assert_eq!(slots.limit(), 1);
        slots.set_limit(0);
        assert_eq!(slots.limit(), 1);
    }
}
