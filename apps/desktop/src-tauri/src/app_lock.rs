//! App lock: a PIN (and Touch ID on macOS) that guards the desktop session.
//!
//! The lock state lives in `{appDataDir}/app_lock.json` (0600, written
//! atomically). Only the Argon2id hash of the PIN is stored, with a random
//! salt per write; the plain PIN is never persisted or logged. The runtime
//! state tracks whether the app is locked right now (a restart with the lock
//! enabled starts locked) and the in-memory PIN failure cooldown.
//!
//! While locked, the webview can only see the lock screen: `get_settings`
//! withholds the JWT and the session/settings writers refuse to run (see
//! `commands.rs`). `reset_app_lock` is the "forgot PIN" escape hatch from the
//! lock screen; in remote mode it also clears the native session so the next
//! sign-in needs credentials again.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use argon2::password_hash::rand_core::OsRng;
use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::biometric::{self, BiometricError};
use crate::state::AppState;

/// File holding the persisted app lock configuration.
pub const CONFIG_FILE: &str = "app_lock.json";
/// Idle timeout stored on first enable, in minutes.
pub const DEFAULT_IDLE_MINUTES: u32 = 15;
/// Upper bound of the idle timeout (24 h); 0 disables the automatic lock.
pub const MAX_IDLE_MINUTES: u32 = 1440;
/// Wrong PINs tolerated before a cooldown starts.
pub const MAX_FAILED_ATTEMPTS: u32 = 5;
/// How long PIN entry is refused after [`MAX_FAILED_ATTEMPTS`] failures.
pub const COOLDOWN: Duration = Duration::from_secs(30);
/// Minimum PIN length.
const MIN_PIN_LEN: usize = 4;
/// Maximum PIN length.
const MAX_PIN_LEN: usize = 8;

/// Error returned by the session/settings commands while the app is locked.
pub const LOCKED_MESSAGE: &str = "The app is locked. Unlock it first.";
/// Error returned by configuration commands when the lock is off.
const NOT_ENABLED_MESSAGE: &str = "The app lock is not enabled.";
/// Error returned when the supplied current PIN does not match.
const WRONG_CURRENT_PIN: &str = "The current PIN is incorrect.";

/// App lock state exposed to the webview (camelCase on the wire).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppLockStatus {
    /// Whether the lock is configured.
    pub enabled: bool,
    /// Whether the session is locked right now.
    pub locked: bool,
    /// Whether native biometric unlock can be offered.
    pub biometric_available: bool,
    /// `"touchId"` (or `"faceId"`), `None` when no biometric is available.
    pub biometric_kind: Option<String>,
    /// Automatic lock delay in minutes; 0 = never.
    pub idle_minutes: u32,
}

/// Persisted configuration (`{appDataDir}/app_lock.json`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AppLockConfig {
    enabled: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pin_hash: Option<String>,
    #[serde(default = "default_idle_minutes")]
    idle_minutes: u32,
}

fn default_idle_minutes() -> u32 {
    DEFAULT_IDLE_MINUTES
}

impl Default for AppLockConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            pin_hash: None,
            idle_minutes: DEFAULT_IDLE_MINUTES,
        }
    }
}

/// Runtime state of the lock.
struct Inner {
    enabled: bool,
    locked: bool,
    pin_hash: Option<String>,
    idle_minutes: u32,
    failed_attempts: u32,
    /// When the current PIN cooldown ends, if one is active.
    cooldown_until: Option<Instant>,
}

/// The app lock, owned by [`AppState`].
pub struct AppLock {
    path: PathBuf,
    inner: Mutex<Inner>,
}

impl AppLock {
    /// Loads the persisted configuration from `{app_data}/app_lock.json`.
    ///
    /// A missing file means "disabled". A corrupted or inconsistent file is
    /// reported and treated as disabled rather than bricking the app.
    #[must_use]
    pub fn load(app_data: &Path) -> Self {
        let path = app_data.join(CONFIG_FILE);
        let config = load_config(&path);
        let idle_minutes = config.idle_minutes.min(MAX_IDLE_MINUTES);
        if idle_minutes != config.idle_minutes {
            tracing::warn!(
                requested = config.idle_minutes,
                clamped = idle_minutes,
                "app lock idle timeout out of range; clamped"
            );
        }
        let mut enabled = config.enabled;
        let pin_hash = config.pin_hash;
        if enabled && pin_hash.is_none() {
            tracing::warn!("app lock is enabled without a PIN hash; disabling it");
            enabled = false;
        }
        Self {
            path,
            inner: Mutex::new(Inner {
                enabled,
                // A restart with the lock on starts locked.
                locked: enabled,
                pin_hash,
                idle_minutes,
                failed_attempts: 0,
                cooldown_until: None,
            }),
        }
    }

    fn lock_inner(&self) -> MutexGuard<'_, Inner> {
        self.inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Current status for the webview.
    #[must_use]
    pub fn status(&self) -> AppLockStatus {
        status_of(&self.lock_inner())
    }

    /// Whether the app is locked right now.
    #[must_use]
    pub fn is_locked(&self) -> bool {
        self.lock_inner().locked
    }

    /// Fails with [`LOCKED_MESSAGE`] while the app is locked.
    pub fn ensure_unlocked(&self) -> Result<(), String> {
        if self.is_locked() {
            Err(LOCKED_MESSAGE.to_string())
        } else {
            Ok(())
        }
    }

    /// Turns the lock on and stores the PIN hash.
    ///
    /// Refused while locked or already enabled (use [`Self::change_pin`]).
    pub fn enable(&self, pin: &str, idle_minutes: u32) -> Result<AppLockStatus, String> {
        let mut inner = self.lock_inner();
        if inner.locked {
            return Err(LOCKED_MESSAGE.to_string());
        }
        if inner.enabled {
            return Err(
                "The app lock is already enabled. Use change_app_lock_pin to update the PIN."
                    .to_string(),
            );
        }
        validate_pin(pin)?;
        validate_idle_minutes(idle_minutes)?;
        let pin_hash = hash_pin(pin)?;
        let config = AppLockConfig {
            enabled: true,
            pin_hash: Some(pin_hash.clone()),
            idle_minutes,
        };
        save_config(&self.path, &config)?;
        inner.enabled = true;
        inner.locked = false;
        inner.pin_hash = Some(pin_hash);
        inner.idle_minutes = idle_minutes;
        inner.failed_attempts = 0;
        inner.cooldown_until = None;
        Ok(status_of(&inner))
    }

    /// Replaces the PIN; requires the app to be unlocked and the lock enabled.
    pub fn change_pin(&self, current_pin: &str, new_pin: &str) -> Result<AppLockStatus, String> {
        let mut inner = self.lock_inner();
        require_configurable(&inner)?;
        verify_current_pin(&inner, current_pin)?;
        validate_pin(new_pin)?;
        let pin_hash = hash_pin(new_pin)?;
        let config = AppLockConfig {
            enabled: true,
            pin_hash: Some(pin_hash.clone()),
            idle_minutes: inner.idle_minutes,
        };
        save_config(&self.path, &config)?;
        inner.pin_hash = Some(pin_hash);
        Ok(status_of(&inner))
    }

    /// Turns the lock off and drops the PIN hash; requires the current PIN.
    pub fn disable(&self, current_pin: &str) -> Result<AppLockStatus, String> {
        let mut inner = self.lock_inner();
        require_configurable(&inner)?;
        verify_current_pin(&inner, current_pin)?;
        let config = AppLockConfig {
            enabled: false,
            pin_hash: None,
            idle_minutes: inner.idle_minutes,
        };
        save_config(&self.path, &config)?;
        inner.enabled = false;
        inner.locked = false;
        inner.pin_hash = None;
        inner.failed_attempts = 0;
        inner.cooldown_until = None;
        Ok(status_of(&inner))
    }

    /// Changes the automatic lock delay (0..=1440 minutes, 0 = never).
    pub fn set_idle_minutes(&self, idle_minutes: u32) -> Result<AppLockStatus, String> {
        let mut inner = self.lock_inner();
        require_configurable(&inner)?;
        validate_idle_minutes(idle_minutes)?;
        let config = AppLockConfig {
            enabled: true,
            pin_hash: inner.pin_hash.clone(),
            idle_minutes,
        };
        save_config(&self.path, &config)?;
        inner.idle_minutes = idle_minutes;
        Ok(status_of(&inner))
    }

    /// Locks the app when the lock is enabled; a no-op otherwise.
    pub fn lock(&self) -> AppLockStatus {
        let mut inner = self.lock_inner();
        if inner.enabled {
            inner.locked = true;
            inner.failed_attempts = 0;
            inner.cooldown_until = None;
        }
        status_of(&inner)
    }

    /// Unlocks with the PIN, honouring the failure cooldown.
    pub fn unlock_with_pin(&self, pin: &str) -> Result<AppLockStatus, String> {
        self.unlock_with_pin_at(pin, Instant::now())
    }

    fn unlock_with_pin_at(&self, pin: &str, now: Instant) -> Result<AppLockStatus, String> {
        let mut inner = self.lock_inner();
        if !inner.locked {
            return Ok(status_of(&inner));
        }
        if let Some(until) = inner.cooldown_until {
            if now < until {
                let remaining = until.saturating_duration_since(now);
                let seconds = remaining.as_secs() + u64::from(remaining.subsec_nanos() > 0);
                return Err(format!(
                    "Too many failed attempts. Try again in {seconds} seconds."
                ));
            }
            inner.cooldown_until = None;
            inner.failed_attempts = 0;
        }
        let matches = inner
            .pin_hash
            .as_deref()
            .is_some_and(|hash| verify_pin(pin, hash));
        if matches {
            inner.locked = false;
            inner.failed_attempts = 0;
            inner.cooldown_until = None;
            return Ok(status_of(&inner));
        }
        inner.failed_attempts += 1;
        if inner.failed_attempts >= MAX_FAILED_ATTEMPTS {
            inner.failed_attempts = 0;
            inner.cooldown_until = Some(now + COOLDOWN);
            return Err(format!(
                "Too many failed attempts. Try again in {} seconds.",
                COOLDOWN.as_secs()
            ));
        }
        let remaining = MAX_FAILED_ATTEMPTS - inner.failed_attempts;
        Err(format!(
            "Incorrect PIN. {remaining} {} left before a {}-second cooldown.",
            if remaining == 1 {
                "attempt"
            } else {
                "attempts"
            },
            COOLDOWN.as_secs()
        ))
    }

    /// Applies the outcome of a biometric check (Touch ID runs on a blocking
    /// worker, see the `unlock_app_biometric` command).
    ///
    /// A failure or cancellation keeps the app locked; when already unlocked
    /// it is a no-op.
    pub fn complete_biometric_unlock(
        &self,
        outcome: Result<(), BiometricError>,
    ) -> Result<AppLockStatus, String> {
        let mut inner = self.lock_inner();
        if !inner.locked {
            return Ok(status_of(&inner));
        }
        match outcome {
            Ok(()) => {
                inner.locked = false;
                inner.failed_attempts = 0;
                inner.cooldown_until = None;
                Ok(status_of(&inner))
            }
            Err(error) => Err(error.message().to_string()),
        }
    }

    /// "Forgot PIN" recovery: disables the lock and removes the PIN hash.
    pub fn reset(&self) -> Result<AppLockStatus, String> {
        let mut inner = self.lock_inner();
        let config = AppLockConfig {
            enabled: false,
            pin_hash: None,
            idle_minutes: inner.idle_minutes,
        };
        save_config(&self.path, &config)?;
        inner.enabled = false;
        inner.locked = false;
        inner.pin_hash = None;
        inner.failed_attempts = 0;
        inner.cooldown_until = None;
        Ok(status_of(&inner))
    }
}

fn status_of(inner: &Inner) -> AppLockStatus {
    let (biometric_available, kind) = biometric::available();
    AppLockStatus {
        enabled: inner.enabled,
        locked: inner.locked,
        biometric_available,
        biometric_kind: kind.map(str::to_string),
        idle_minutes: inner.idle_minutes,
    }
}

fn require_configurable(inner: &Inner) -> Result<(), String> {
    if inner.locked {
        return Err(LOCKED_MESSAGE.to_string());
    }
    if !inner.enabled {
        return Err(NOT_ENABLED_MESSAGE.to_string());
    }
    Ok(())
}

fn verify_current_pin(inner: &Inner, pin: &str) -> Result<(), String> {
    let matches = inner
        .pin_hash
        .as_deref()
        .is_some_and(|hash| verify_pin(pin, hash));
    if matches {
        Ok(())
    } else {
        Err(WRONG_CURRENT_PIN.to_string())
    }
}

/// A PIN is 4 to 8 ASCII digits, nothing else.
fn validate_pin(pin: &str) -> Result<(), String> {
    if (MIN_PIN_LEN..=MAX_PIN_LEN).contains(&pin.len())
        && pin.bytes().all(|byte| byte.is_ascii_digit())
    {
        Ok(())
    } else {
        Err("The PIN must be 4 to 8 digits.".to_string())
    }
}

fn validate_idle_minutes(idle_minutes: u32) -> Result<(), String> {
    if idle_minutes <= MAX_IDLE_MINUTES {
        Ok(())
    } else {
        Err(format!(
            "The idle timeout must be between 0 and {MAX_IDLE_MINUTES} minutes."
        ))
    }
}

/// Hashes a PIN with Argon2id (random salt, PHC string), like the server's
/// password hashing. The PIN is validated first.
fn hash_pin(pin: &str) -> Result<String, String> {
    validate_pin(pin)?;
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(pin.as_bytes(), &salt)
        .map(|hash| hash.to_string())
        .map_err(|error| format!("Could not protect the PIN: {error}"))
}

fn verify_pin(pin: &str, hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(pin.as_bytes(), &parsed)
        .is_ok()
}

fn load_config(path: &Path) -> AppLockConfig {
    if !path.is_file() {
        return AppLockConfig::default();
    }
    match fs::read_to_string(path) {
        Ok(raw) => match serde_json::from_str::<AppLockConfig>(&raw) {
            Ok(config) => config,
            Err(error) => {
                tracing::warn!(error = %error, path = %path.display(), "app lock config is unreadable; starting disabled");
                AppLockConfig::default()
            }
        },
        Err(error) => {
            tracing::warn!(error = %error, path = %path.display(), "app lock config could not be read; starting disabled");
            AppLockConfig::default()
        }
    }
}

/// Writes the config atomically (temp file in the same folder, 0600 on Unix,
/// fsync, rename), so a crash never leaves a half-written lock file.
fn save_config(path: &Path, config: &AppLockConfig) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| format!("Invalid app lock path: {}", path.display()))?;
    fs::create_dir_all(parent).map_err(|error| {
        format!(
            "Could not create the app lock folder {}: {error}",
            parent.display()
        )
    })?;
    let tmp = path.with_extension("json.tmp");
    let payload = serde_json::to_vec_pretty(config)
        .map_err(|error| format!("Could not serialize the app lock: {error}"))?;
    {
        #[cfg(unix)]
        let mut file = {
            use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
            let file = fs::OpenOptions::new()
                .write(true)
                .create(true)
                .truncate(true)
                .mode(0o600)
                .open(&tmp)
                .map_err(|error| {
                    format!("Could not write the app lock to {}: {error}", tmp.display())
                })?;
            // The mode is subject to the umask; force it.
            let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600));
            file
        };
        #[cfg(not(unix))]
        let mut file = fs::File::create(&tmp).map_err(|error| {
            format!("Could not write the app lock to {}: {error}", tmp.display())
        })?;
        file.write_all(&payload).map_err(|error| {
            format!("Could not write the app lock to {}: {error}", tmp.display())
        })?;
        file.sync_all()
            .map_err(|error| format!("Could not flush the app lock to disk: {error}"))?;
    }
    let mut last_error = None;
    for attempt in 0..3 {
        match fs::rename(&tmp, path) {
            Ok(()) => {
                sync_parent_dir(parent);
                return Ok(());
            }
            Err(error) => {
                last_error = Some(error);
                if attempt < 2 {
                    std::thread::sleep(Duration::from_millis(15));
                }
            }
        }
    }
    if path.is_file() {
        // Windows refuses to rename over an existing file: copy over it
        // instead of removing it first (a crash between the two would leave
        // no lock file at all).
        fs::copy(&tmp, path).map_err(|error| {
            format!("Could not save the app lock to {}: {error}", path.display())
        })?;
        let _ = fs::remove_file(&tmp);
        sync_parent_dir(parent);
        return Ok(());
    }
    let last_error = last_error
        .map(|error| error.to_string())
        .unwrap_or_else(|| "unknown error".to_string());
    Err(format!(
        "Could not save the app lock to {}: {last_error}",
        path.display()
    ))
}

#[cfg(unix)]
fn sync_parent_dir(dir: &Path) {
    if let Ok(handle) = fs::File::open(dir) {
        let _ = handle.sync_all();
    }
}

#[cfg(not(unix))]
fn sync_parent_dir(_dir: &Path) {}

/* ----------------------------- Tauri commands --------------------------- */

/// Current app lock state.
#[tauri::command]
pub fn app_lock_status(state: State<'_, AppState>) -> AppLockStatus {
    state.app_lock.status()
}

/// Enable the app lock with a 4-8 digit PIN and an idle timeout (0..=1440
/// minutes, 0 = never). Refused while locked or already enabled.
#[tauri::command]
pub fn enable_app_lock(
    state: State<'_, AppState>,
    pin: String,
    idle_minutes: u32,
) -> Result<AppLockStatus, String> {
    state.app_lock.enable(&pin, idle_minutes)
}

/// Replace the PIN; requires the app to be unlocked and the current PIN.
#[tauri::command]
pub fn change_app_lock_pin(
    state: State<'_, AppState>,
    current_pin: String,
    new_pin: String,
) -> Result<AppLockStatus, String> {
    state.app_lock.change_pin(&current_pin, &new_pin)
}

/// Turn the lock off and forget the PIN; requires the current PIN.
#[tauri::command]
pub fn disable_app_lock(
    state: State<'_, AppState>,
    current_pin: String,
) -> Result<AppLockStatus, String> {
    state.app_lock.disable(&current_pin)
}

/// Change the automatic lock delay (0 = never).
#[tauri::command]
pub fn set_app_lock_idle_minutes(
    state: State<'_, AppState>,
    idle_minutes: u32,
) -> Result<AppLockStatus, String> {
    state.app_lock.set_idle_minutes(idle_minutes)
}

/// Lock the app now; a no-op when the lock is disabled.
#[tauri::command]
pub fn lock_app(state: State<'_, AppState>) -> Result<AppLockStatus, String> {
    Ok(state.app_lock.lock())
}

/// Unlock with the PIN; a no-op when already unlocked.
#[tauri::command]
pub fn unlock_app_pin(state: State<'_, AppState>, pin: String) -> Result<AppLockStatus, String> {
    state.app_lock.unlock_with_pin(&pin)
}

/// Unlock with Touch ID (macOS); a no-op when already unlocked.
#[tauri::command]
pub async fn unlock_app_biometric(state: State<'_, AppState>) -> Result<AppLockStatus, String> {
    if !state.app_lock.is_locked() {
        return Ok(state.app_lock.status());
    }
    let outcome = tauri::async_runtime::spawn_blocking(|| biometric::authenticate("unlock Ludex"))
        .await
        .map_err(|error| format!("Touch ID authentication failed: {error}"))?;
    state.app_lock.complete_biometric_unlock(outcome)
}

/// "Forgot PIN" recovery from the lock screen: disables the lock and removes
/// the PIN hash. In remote mode the native session is cleared as well
/// (session token, active profile secret, queued cloud uploads) so the next
/// sign-in needs credentials again; in local mode the session is untouched.
#[tauri::command]
pub fn reset_app_lock(state: State<'_, AppState>) -> Result<AppLockStatus, String> {
    let status = state.app_lock.reset()?;
    if state.settings_snapshot().mode == crate::settings::Mode::Remote {
        crate::commands::clear_session_now(&state)?;
    }
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(label: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("ludex-app-lock-{label}-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    fn enabled_lock(label: &str) -> (PathBuf, AppLock) {
        let dir = temp_dir(label);
        let lock = AppLock::load(&dir);
        lock.enable("1234", 15).expect("enable");
        (dir, lock)
    }

    #[test]
    fn pin_validation_accepts_only_4_to_8_ascii_digits() {
        assert!(validate_pin("1234").is_ok());
        assert!(validate_pin("00000000").is_ok());
        assert!(validate_pin("987654").is_ok());
        for invalid in [
            "",
            "123",
            "123456789",
            "12a4",
            " 1234",
            "1234 ",
            "١٢٣٤",
            "+1234",
        ] {
            let error = validate_pin(invalid).expect_err(invalid);
            assert!(error.contains("4 to 8 digits"), "{invalid}: {error}");
        }
    }

    #[test]
    fn pin_hash_is_argon2id_with_a_random_salt_and_verifies() {
        let first = hash_pin("1234").expect("hash");
        let second = hash_pin("1234").expect("hash");
        assert!(first.starts_with("$argon2id$"), "{first}");
        assert_ne!(first, second, "each hash gets its own salt");
        assert!(!first.contains("1234"), "the PIN is not stored in clear");
        assert!(verify_pin("1234", &first));
        assert!(verify_pin("1234", &second));
        assert!(!verify_pin("4321", &first));
        assert!(!verify_pin("1234", "not-a-phc-string"));
    }

    #[test]
    fn defaults_are_disabled_unlocked_and_fifteen_minutes() {
        let dir = temp_dir("defaults");
        let lock = AppLock::load(&dir);
        let status = lock.status();
        assert!(!status.enabled);
        assert!(!status.locked);
        assert_eq!(status.idle_minutes, 15);
        assert!(!status.biometric_available || status.biometric_kind.is_some());
        assert!(!dir.join(CONFIG_FILE).exists());
    }

    #[test]
    fn enable_persists_a_private_file_and_a_restart_starts_locked() {
        let dir = temp_dir("persist");
        let lock = AppLock::load(&dir);
        let status = lock.enable("1234", 30).expect("enable");
        assert!(status.enabled);
        assert!(!status.locked);
        assert_eq!(status.idle_minutes, 30);

        let path = dir.join(CONFIG_FILE);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(&path)
                .expect("config file")
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o600, "the lock file must be private");
        }
        let raw = fs::read_to_string(&path).expect("config content");
        assert!(!raw.contains("1234"), "no plain PIN in the file");
        assert!(raw.contains("\"enabled\": true"), "{raw}");
        assert!(raw.contains("\"idleMinutes\": 30"), "{raw}");
        assert!(raw.contains("\"pinHash\": \"$argon2id$"), "{raw}");
        assert!(!path.with_extension("json.tmp").exists());

        let reloaded = AppLock::load(&dir);
        let status = reloaded.status();
        assert!(status.enabled);
        assert!(status.locked, "a restart with the lock on starts locked");
        assert_eq!(status.idle_minutes, 30);
        assert!(reloaded.unlock_with_pin("1234").is_ok());
        assert!(!reloaded.status().locked);
    }

    #[test]
    fn enable_is_refused_when_already_enabled_or_pin_is_invalid() {
        let (_dir, lock) = enabled_lock("enable-errors");
        let error = lock.enable("5678", 15).expect_err("already enabled");
        assert!(error.contains("change_app_lock_pin"), "{error}");

        let dir = temp_dir("enable-invalid");
        let fresh = AppLock::load(&dir);
        let error = fresh.enable("12", 15).expect_err("short PIN");
        assert!(error.contains("4 to 8 digits"), "{error}");
        let error = fresh.enable("1234", 1441).expect_err("idle too large");
        assert!(error.contains("1440"), "{error}");
        assert!(!fresh.status().enabled);
    }

    #[test]
    fn lock_and_unlock_round_trip() {
        let (_dir, lock) = enabled_lock("lock-unlock");
        let status = lock.lock();
        assert!(status.locked);
        assert_eq!(
            lock.unlock_with_pin("0000"),
            Err("Incorrect PIN. 4 attempts left before a 30-second cooldown.".to_string())
        );
        assert!(lock.is_locked());
        let status = lock.unlock_with_pin("1234").expect("unlock");
        assert!(!status.locked);
        // Unlocking while already unlocked is a no-op.
        let status = lock.unlock_with_pin("9999").expect("no-op");
        assert!(!status.locked);
    }

    #[test]
    fn lock_is_a_noop_when_disabled() {
        let dir = temp_dir("lock-disabled");
        let lock = AppLock::load(&dir);
        let status = lock.lock();
        assert!(!status.enabled);
        assert!(!status.locked);
        assert!(!dir.join(CONFIG_FILE).exists());
    }

    #[test]
    fn configuration_commands_require_unlocked_and_enabled() {
        let (_dir, lock) = enabled_lock("config-guards");
        lock.lock();
        for result in [
            lock.change_pin("1234", "5678"),
            lock.disable("1234"),
            lock.set_idle_minutes(0),
        ] {
            assert_eq!(result, Err(LOCKED_MESSAGE.to_string()));
        }
        lock.unlock_with_pin("1234").expect("unlock");

        assert_eq!(
            lock.change_pin("0000", "5678"),
            Err(WRONG_CURRENT_PIN.to_string())
        );
        assert_eq!(lock.disable("0000"), Err(WRONG_CURRENT_PIN.to_string()));

        let dir = temp_dir("config-disabled");
        let disabled = AppLock::load(&dir);
        assert_eq!(
            disabled.change_pin("1234", "5678"),
            Err(NOT_ENABLED_MESSAGE.to_string())
        );
        assert_eq!(
            disabled.disable("1234"),
            Err(NOT_ENABLED_MESSAGE.to_string())
        );
        assert_eq!(
            disabled.set_idle_minutes(5),
            Err(NOT_ENABLED_MESSAGE.to_string())
        );
    }

    #[test]
    fn changing_the_pin_replaces_the_hash_and_persists() {
        let (dir, lock) = enabled_lock("change-pin");
        let error = lock.change_pin("1234", "12").expect_err("invalid new PIN");
        assert!(error.contains("4 to 8 digits"), "{error}");
        let status = lock.change_pin("1234", "5678").expect("change");
        assert!(status.enabled);
        assert!(!status.locked);
        lock.lock();
        assert!(lock.unlock_with_pin("1234").is_err(), "old PIN is gone");
        assert!(lock.unlock_with_pin("5678").is_ok(), "new PIN works");

        let reloaded = AppLock::load(&dir);
        assert!(reloaded.status().locked);
        assert!(reloaded.unlock_with_pin("5678").is_ok());
    }

    #[test]
    fn disabling_drops_the_hash_and_unlocks() {
        let (dir, lock) = enabled_lock("disable");
        let status = lock.disable("1234").expect("disable");
        assert!(!status.enabled);
        assert!(!status.locked);
        let raw = fs::read_to_string(dir.join(CONFIG_FILE)).expect("config");
        assert!(raw.contains("\"enabled\": false"), "{raw}");
        assert!(!raw.contains("pinHash"), "{raw}");
        assert!(!AppLock::load(&dir).status().enabled);
        // A fresh enable starts over with a new PIN.
        lock.enable("9876", 10).expect("re-enable");
        lock.lock();
        assert!(lock.unlock_with_pin("9876").is_ok());
    }

    #[test]
    fn idle_minutes_are_bounded_to_0_through_1440() {
        let (_dir, lock) = enabled_lock("idle");
        assert_eq!(lock.set_idle_minutes(0).expect("never").idle_minutes, 0);
        assert_eq!(lock.set_idle_minutes(1440).expect("max").idle_minutes, 1440);
        let error = lock.set_idle_minutes(1441).expect_err("too large");
        assert!(error.contains("1440"), "{error}");
        assert_eq!(lock.status().idle_minutes, 1440);
    }

    #[test]
    fn failed_pin_attempts_trigger_a_cooldown_and_success_resets_them() {
        let (_dir, lock) = enabled_lock("cooldown");
        lock.lock();
        let start = Instant::now();
        for attempt in 1..=4u32 {
            let error = lock
                .unlock_with_pin_at("0000", start)
                .expect_err("wrong PIN");
            let left = MAX_FAILED_ATTEMPTS - attempt;
            assert!(
                error.contains(&format!("{left} attempt")),
                "attempt {attempt}: {error}"
            );
            assert!(lock.is_locked());
        }
        let error = lock
            .unlock_with_pin_at("0000", start)
            .expect_err("fifth wrong PIN");
        assert!(error.contains("Too many failed attempts"), "{error}");
        assert!(error.contains("30 seconds"), "{error}");

        // Even the right PIN is refused while the cooldown runs.
        let error = lock
            .unlock_with_pin_at("1234", start + Duration::from_secs(10))
            .expect_err("cooldown");
        assert!(error.contains("Try again in 20 seconds"), "{error}");
        assert!(lock.is_locked());

        // After the cooldown the right PIN unlocks.
        let status = lock
            .unlock_with_pin_at("1234", start + Duration::from_secs(31))
            .expect("unlock after cooldown");
        assert!(!status.locked);

        // A success clears the counter: two failures are not a cooldown.
        lock.lock();
        for _ in 0..2 {
            let _ = lock.unlock_with_pin_at("0000", start);
        }
        let error = lock
            .unlock_with_pin_at("0000", start)
            .expect_err("third wrong");
        assert!(error.contains("2 attempts left"), "{error}");
        assert!(lock.unlock_with_pin_at("1234", start).is_ok());
    }

    #[test]
    fn biometric_failure_keeps_the_app_locked_and_success_unlocks() {
        let (_dir, lock) = enabled_lock("biometric");
        lock.lock();
        let error = lock
            .complete_biometric_unlock(Err(BiometricError::Cancelled))
            .expect_err("cancelled");
        assert!(error.contains("cancelled"), "{error}");
        assert!(lock.is_locked(), "a cancelled prompt stays locked");

        let error = lock
            .complete_biometric_unlock(Err(BiometricError::from_code(-8)))
            .expect_err("lockout");
        assert!(error.contains("locked"), "{error}");
        assert!(lock.is_locked());

        let status = lock.complete_biometric_unlock(Ok(())).expect("unlock");
        assert!(!status.locked);
        // Already unlocked: an error is ignored and the status stays unlocked.
        let status = lock
            .complete_biometric_unlock(Err(BiometricError::Failed))
            .expect("no-op when unlocked");
        assert!(!status.locked);
    }

    #[test]
    fn reset_disables_the_lock_and_forgets_the_pin() {
        let (dir, lock) = enabled_lock("reset");
        lock.lock();
        let status = lock.reset().expect("reset");
        assert!(!status.enabled);
        assert!(!status.locked);
        let raw = fs::read_to_string(dir.join(CONFIG_FILE)).expect("config");
        assert!(!raw.contains("pinHash"), "{raw}");
        let reloaded = AppLock::load(&dir);
        assert!(!reloaded.status().enabled);
        assert!(!reloaded.status().locked);
        // The lock can be set up again with a fresh PIN.
        reloaded.enable("2468", 15).expect("re-enable");
    }

    #[test]
    fn a_corrupt_or_incomplete_file_starts_disabled() {
        let dir = temp_dir("corrupt");
        fs::write(dir.join(CONFIG_FILE), b"{not json").expect("write");
        let lock = AppLock::load(&dir);
        assert!(!lock.status().enabled);
        assert!(!lock.status().locked);

        let dir = temp_dir("no-hash");
        fs::write(
            dir.join(CONFIG_FILE),
            br#"{"enabled": true, "idleMinutes": 99999}"#,
        )
        .expect("write");
        let lock = AppLock::load(&dir);
        let status = lock.status();
        assert!(!status.enabled, "enabled without a hash is ignored");
        assert!(!status.locked);
        assert_eq!(status.idle_minutes, MAX_IDLE_MINUTES, "idle is clamped");
    }

    #[test]
    fn status_serializes_with_the_contract_field_names() {
        let dir = temp_dir("serialize");
        let lock = AppLock::load(&dir);
        lock.enable("1234", 20).expect("enable");
        lock.lock();
        let value = serde_json::to_value(lock.status()).expect("json");
        assert_eq!(value["enabled"], true);
        assert_eq!(value["locked"], true);
        assert_eq!(value["idleMinutes"], 20);
        assert!(value["biometricAvailable"].is_boolean());
        assert!(value.get("biometricKind").is_some());
        assert_eq!(
            value.as_object().expect("object").len(),
            5,
            "exactly the contract fields: {value}"
        );
    }
}
