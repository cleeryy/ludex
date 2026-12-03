//! Application self-update (#16) and the update center (#163).
//!
//! Two channels are supported:
//!
//! - `stable`: the latest GitHub release (`/releases/latest/download/latest.json`),
//!   which GitHub only serves for non-prerelease tags.
//! - `early`: the newest per-build `-edge.N` prerelease, resolved from the
//!   release list (`/releases?per_page=30`) and then read from that release's
//!   `latest.json`; one release per green `main` build.
//!
//! Releases are signed with a minisign key (`TAURI_SIGNING_PRIVATE_KEY` in CI).
//! The public key lives in `tauri.conf.json` under `plugins.updater.pubkey`.
//! When it is empty — a source build without release keys — the updater is
//! reported as *not configured* and installing is refused with an explicit
//! message instead of failing silently at download time.
//!
//! Checks run at most once per 24 h at startup and on demand from the update
//! center, Settings or the tray menu. The status exposes the channel, the
//! endpoint that was queried, the release notes and date, and whether the user
//! skipped this version. Skipping only silences the startup prompt and the
//! badge: the update stays installable from the update center.
//!
//! Nothing here logs a token, a signing key or a password. The only values in
//! the logs are the channel, the version and the endpoint host.
//!
//! Installing is not the end of the story (#186): the Windows plugin exits the
//! process while NSIS replaces the executable, so `install` records the target
//! version first and [`crate::install_health`] verifies on the next start that
//! the running binary really is that version.

use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::UpdaterExt;

use super::install_kind::{self, InstallKind};
use super::{scrub_text, UpdateProgress};
use crate::install_health;
use crate::settings::UpdateChannel;
use crate::state::AppState;
use crate::util::now_rfc3339;

/// Stable channel endpoint (latest non-prerelease release).
pub const STABLE_ENDPOINT: &str =
    "https://github.com/cleeryy/ludex/releases/latest/download/latest.json";
/// Release list the early-access channel resolves its per-build tag from.
pub const RELEASES_API: &str = "https://api.github.com/repos/cleeryy/ludex/releases?per_page=30";
/// Human-facing release list, used by the update center and the web build.
pub const RELEASES_URL: &str = "https://github.com/cleeryy/ludex/releases";

/// Minimum delay between two automatic checks.
const AUTO_CHECK_INTERVAL_HOURS: i64 = 24;

/// Result of one update check, returned to the UI.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    /// False when the build has no signing key configured.
    pub configured: bool,
    pub channel: UpdateChannel,
    pub current_version: String,
    pub last_checked_at: Option<String>,
    /// Endpoint the check queried (or would query), shown verbatim in the UI.
    pub endpoint: String,
    /// Version the user asked not to be prompted about, if any.
    pub skipped_version: Option<String>,
    /// True when an update is available and should raise a prompt/badge. It is
    /// false for a skipped version, while `available` stays populated so the
    /// update center can still offer the install.
    pub notify: bool,
    pub available: Option<UpdateInfo>,
    /// How this copy is installed, so the update center offers an update it
    /// can actually perform (#312).
    pub install: InstallInfo,
    /// Human-readable reason when the check could not run.
    pub message: Option<String>,
}

/// How this copy of Ludex is installed (#312).
///
/// A package-managed install carries the exact package-manager command; a
/// system-owned one carries the target so the update center can show the
/// `sudo install` command. In both cases Ludex refuses to replace the file and
/// the web update center hides the one-click button.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallInfo {
    /// `appimage`, `dpkg`, `rpm`, `pacman`, `system`, `portable` or `bundled`.
    pub kind: String,
    /// Package that owns the executable, for a package-managed install.
    pub package: Option<String>,
    /// File an update has to replace.
    pub target: Option<String>,
    /// `user:group (mode)` of the target, when it can be read.
    pub owner: Option<String>,
    /// Exact package-manager command (dpkg/rpm/pacman). The update center
    /// builds the `sudo install` command of a system install from `target`.
    pub command: Option<String>,
    /// Other commands that update it (the AUR helper form of a pacman package).
    pub alternate_commands: Vec<String>,
}

impl InstallInfo {
    /// Describe an install kind as the update center sees it.
    #[must_use]
    pub fn from_kind(kind: &InstallKind) -> Self {
        let mut info = Self {
            kind: kind.as_str().to_string(),
            package: None,
            target: None,
            owner: None,
            command: None,
            alternate_commands: Vec::new(),
        };
        match kind {
            InstallKind::AppImage { image } => {
                info.target = Some(image.display().to_string());
            }
            InstallKind::PackageManaged { owner, exe } => {
                info.package = Some(owner.package.clone());
                info.target = Some(exe.display().to_string());
                info.command = Some(owner.manager.upgrade_command(&owner.package));
                info.alternate_commands = owner.manager.alternate_commands(&owner.package);
            }
            InstallKind::System { target } => {
                info.target = Some(target.display().to_string());
                info.owner = install_kind::metadata_label(target)
                    .map(|(owner, mode)| format!("{owner} (mode {mode})"));
            }
            InstallKind::Portable { target } => {
                info.target = Some(target.display().to_string());
            }
            InstallKind::Bundled => {}
        }
        info
    }
}

/// An available application update.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub current_version: String,
    pub notes: Option<String>,
    pub published_at: Option<String>,
    /// Release page for this build. `stable` links to the version tag, `early`
    /// to the rolling `edge` release.
    pub release_url: String,
    /// True for `edge` builds (`0.3.2-edge.179`).
    pub is_prerelease: bool,
    /// CI run number of an `edge` build, parsed from the version.
    pub build: Option<u64>,
    /// Size of the release artifact in bytes, when the download could be
    /// probed (#213). The update center and the notice show it; an unavailable
    /// value is `null`, never `0`.
    pub size_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateInstalled {
    version: String,
    /// True on platforms where the installer restarts Ludex by itself
    /// (Windows); the UI then only shows "restarting".
    restarted: bool,
}

/// Endpoint that discovers a channel's release, shown in the update center
/// before a check runs. `early` lists the releases; the check then swaps in
/// the newest per-build release's `latest.json` (see [`resolve_endpoint`]).
#[must_use]
pub fn endpoint_for(channel: UpdateChannel) -> &'static str {
    match channel {
        UpdateChannel::Stable => STABLE_ENDPOINT,
        UpdateChannel::Early => RELEASES_API,
    }
}

/// Updater manifest of one exact release.
#[must_use]
pub fn manifest_endpoint(tag: &str) -> String {
    format!("{RELEASES_URL}/download/{tag}/latest.json")
}

/// True for a per-build edge tag (`v0.5.4-edge.42`).
#[must_use]
pub fn is_edge_tag(tag: &str) -> bool {
    let Some((_, build)) = tag.rsplit_once("-edge.") else {
        return false;
    };
    !build.is_empty() && build.bytes().all(|byte| byte.is_ascii_digit())
}

/// Newest release tag for a channel from a GitHub `/releases` array.
///
/// `stable` picks the newest non-prerelease release, `early` the newest
/// `-edge.N` prerelease. Drafts and unrelated prereleases (`-beta.N`, `-rc.N`)
/// never match. `created_at` is ISO-8601 UTC, so comparing the strings orders
/// the releases correctly.
#[must_use]
pub fn select_release_tag(channel: UpdateChannel, releases: &serde_json::Value) -> Option<String> {
    let mut newest: Option<(&str, &str)> = None;
    for release in releases.as_array()? {
        let tag = release
            .get("tag_name")
            .and_then(|value| value.as_str())
            .unwrap_or_default();
        if tag.is_empty() || release.get("draft").and_then(|value| value.as_bool()) == Some(true) {
            continue;
        }
        let prerelease = release
            .get("prerelease")
            .and_then(|value| value.as_bool())
            .unwrap_or(false);
        let matches = match channel {
            UpdateChannel::Stable => !prerelease,
            UpdateChannel::Early => prerelease && is_edge_tag(tag),
        };
        if !matches {
            continue;
        }
        let created = release
            .get("created_at")
            .and_then(|value| value.as_str())
            .unwrap_or_default();
        if newest.is_none_or(|(best, _)| created > best) {
            newest = Some((created, tag));
        }
    }
    newest.map(|(_, tag)| tag.to_string())
}

/// Endpoint the updater queries for a channel.
///
/// Stable is a static redirect GitHub only serves for non-prerelease releases.
/// Early access has one release per build, so the newest `-edge.N` tag is
/// resolved from the release list first; a failure is reported instead of
/// silently checking a stale tag.
pub async fn resolve_endpoint(
    http: &reqwest::Client,
    channel: UpdateChannel,
) -> Result<String, String> {
    if channel == UpdateChannel::Stable {
        return Ok(STABLE_ENDPOINT.to_string());
    }

    let response = http
        .get(RELEASES_API)
        .header("Accept", "application/vnd.github+json")
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .map_err(|error| format!("Could not list the edge builds: {error}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "Could not list the edge builds: GitHub answered {}",
            response.status()
        ));
    }
    let payload: serde_json::Value = response
        .json()
        .await
        .map_err(|error| format!("Could not read the edge release list: {error}"))?;
    let tag = select_release_tag(channel, &payload)
        .ok_or_else(|| "No edge build has been published yet.".to_string())?;
    Ok(manifest_endpoint(&tag))
}

/// Parse a channel coming from the UI. Unknown values are rejected loudly
/// instead of silently falling back to stable.
#[must_use]
pub fn parse_channel(raw: &str) -> Option<UpdateChannel> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "stable" => Some(UpdateChannel::Stable),
        "early" => Some(UpdateChannel::Early),
        _ => None,
    }
}

/// True for prerelease versions such as `0.3.2-edge.179`.
#[must_use]
pub fn is_prerelease_version(version: &str) -> bool {
    version.contains('-')
}

/// CI run number of an `edge` build, when the version carries one.
#[must_use]
pub fn edge_build_number(version: &str) -> Option<u64> {
    let (_, rest) = version.split_once("-edge.")?;
    rest.trim().parse::<u64>().ok().filter(|build| *build > 0)
}

/// True when `available` is exactly the version the user skipped.
///
/// An empty or absent value never skips anything: a skipped version stops
/// prompting until the next one, so the comparison is exact.
#[must_use]
pub fn version_is_skipped(available: Option<&str>, skipped: Option<&str>) -> bool {
    let Some(available) = available.map(str::trim).filter(|value| !value.is_empty()) else {
        return false;
    };
    skipped
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .is_some_and(|skipped| skipped == available)
}

/// Decide whether an available update should raise a prompt or a badge.
#[must_use]
pub fn should_notify(available: Option<&str>, skipped: Option<&str>) -> bool {
    available
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .is_some()
        && !version_is_skipped(available, skipped)
}

/// Release page for a channel and version.
///
/// Every build has its own tag now, so both channels link to the exact
/// release. An unknown version falls back to the channel's landing page.
#[must_use]
pub fn release_url_for(channel: UpdateChannel, version: &str) -> String {
    let version = version.trim().trim_start_matches('v');
    match channel {
        UpdateChannel::Stable => {
            if version.is_empty() {
                format!("{RELEASES_URL}/latest")
            } else {
                format!("{RELEASES_URL}/tag/v{version}")
            }
        }
        UpdateChannel::Early => {
            if version.is_empty() {
                RELEASES_URL.to_string()
            } else {
                format!("{RELEASES_URL}/tag/v{version}")
            }
        }
    }
}

/// Turn an updater error into something a player can act on.
///
/// The plugin reports signature problems, disk exhaustion and network failures
/// with very different wording across platforms; the UI needs one short,
/// specific sentence per case, with a retry path.
#[must_use]
pub fn install_error_message(raw: &str) -> String {
    let raw = raw.trim();
    let lower = raw.to_ascii_lowercase();
    let base = "Could not install the update.";
    if lower.contains("signature")
        || lower.contains("minisign")
        || lower.contains("verif")
        || lower.contains("untrusted")
    {
        format!(
            "{base} The download did not match the release signature, so Ludex refused to install it. Try again, then use the release page if it keeps failing."
        )
    } else if lower.contains("no space")
        || lower.contains("disk full")
        || lower.contains("insufficient")
        || lower.contains("not enough space")
    {
        format!("{base} The disk is full. Free some space and try again.")
    } else if lower.contains("timed out")
        || lower.contains("timeout")
        || lower.contains("connection")
        || lower.contains("network")
        || lower.contains("dns")
        || lower.contains("unreachable")
        || lower.contains("offline")
        || lower.contains("request failed")
    {
        format!("{base} The download could not reach GitHub. Check your connection and try again.")
    } else if lower.contains("permission")
        || lower.contains("denied")
        || lower.contains("read-only")
    {
        format!(
            "{base} Ludex is not allowed to write the update. Check the install folder permissions, or reinstall from the release page."
        )
    } else if lower.contains("failed to install package") {
        // The plugin's generic string (#312). The install kind and, for a
        // package-managed install, the package itself are appended by the
        // caller, so the sentence never stands alone.
        format!(
            "{base} The updater handed the package to the system installer, which refused it or is not installed on this machine."
        )
    } else if lower.contains("invalid updater binary format") {
        format!(
            "{base} The release artifact is not a format this build can install (for example a compressed AppImage). Use the release page."
        )
    } else if raw.is_empty() {
        base.to_string()
    } else {
        let detail: String = raw.chars().take(240).collect();
        format!("{base} {detail}")
    }
}

/// Public signing key from `tauri.conf.json`, empty when unconfigured.
pub(super) fn configured_pubkey(app: &AppHandle) -> String {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|config| config.get("pubkey"))
        .and_then(|value| value.as_str())
        .unwrap_or_default()
        .trim()
        .to_string()
}

/// Size of the release artifact, best effort.
///
/// GitHub serves the asset behind a redirect; `HEAD` follows it and answers
/// with `Content-Length`. A timeout, a missing header or a non-success answer
/// is "unknown", never an error for the check itself.
async fn probe_size(http: &reqwest::Client, url: &str) -> Option<u64> {
    let response = http
        .head(url)
        .timeout(Duration::from_secs(8))
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    response.content_length().filter(|length| *length > 0)
}

fn build_updater(app: &AppHandle, endpoint: &str) -> Result<tauri_plugin_updater::Updater, String> {
    let url = tauri::Url::parse(endpoint).map_err(|e| format!("Invalid update endpoint: {e}"))?;
    app.updater_builder()
        .endpoints(vec![url])
        .map_err(|e| format!("Could not configure the update endpoint: {e}"))?
        .build()
        .map_err(|e| format!("Could not start the updater: {e}"))
}

fn base_status(app: &AppHandle) -> UpdateStatus {
    let state = app.try_state::<AppState>();
    let settings = state.as_ref().map(|state| state.settings_snapshot());
    let channel = settings
        .as_ref()
        .map(|settings| settings.update_channel)
        .unwrap_or_default();
    // #312: the bundle type compiled into this binary is not the install kind.
    let install = install_kind::detect();
    UpdateStatus {
        configured: !configured_pubkey(app).is_empty(),
        channel,
        current_version: app.package_info().version.to_string(),
        last_checked_at: settings
            .as_ref()
            .and_then(|settings| settings.last_update_check_at.clone()),
        endpoint: endpoint_for(channel).to_string(),
        skipped_version: settings
            .as_ref()
            .and_then(|settings| settings.skipped_update_version.clone()),
        notify: false,
        available: None,
        install: InstallInfo::from_kind(&install),
        message: None,
    }
}

/// Check for an application update.
///
/// `manual` checks ignore the 24 h throttle and always refresh the timestamp;
/// automatic checks respect the throttle (see [`check_on_startup`]).
pub async fn check_now(app: AppHandle, manual: bool) -> Result<UpdateStatus, String> {
    let mut status = base_status(&app);
    if !status.configured {
        status.message = Some(
            "App updates are disabled: this build has no release signing key. \
             See docs/RELEASING.md to configure updater keys."
                .to_string(),
        );
        return Ok(status);
    }

    let updater = {
        // Early access resolves the newest per-build release first; stable is
        // the static /releases/latest redirect.
        let state = app
            .try_state::<AppState>()
            .ok_or_else(|| "Could not read the application state.".to_string())?;
        let endpoint = resolve_endpoint(&state.http, status.channel).await?;
        status.endpoint = endpoint.clone();
        build_updater(&app, &endpoint)?
    };
    let found = updater
        .check()
        .await
        .map_err(|e| format!("Could not check for updates: {e}"))?;

    let size_bytes = match (found.as_ref(), app.try_state::<AppState>()) {
        // A HEAD request is cheap next to the download and only runs when an
        // update actually exists; a server that omits Content-Length, or a
        // network hiccup, simply leaves the size out.
        (Some(update), Some(state)) => probe_size(&state.http, update.download_url.as_str()).await,
        _ => None,
    };
    status.available = found.as_ref().map(|update| UpdateInfo {
        version: update.version.clone(),
        current_version: update.current_version.clone(),
        notes: update.body.clone().filter(|notes| !notes.trim().is_empty()),
        published_at: update.date.map(|date| date.to_string()),
        release_url: release_url_for(status.channel, &update.version),
        is_prerelease: is_prerelease_version(&update.version),
        build: edge_build_number(&update.version),
        size_bytes,
    });
    status.notify = should_notify(
        status
            .available
            .as_ref()
            .map(|update| update.version.as_str()),
        status.skipped_version.as_deref(),
    );
    if status.available.is_none() {
        status.message = Some("You are running the newest version.".to_string());
    }

    let checked_at = now_rfc3339();
    status.last_checked_at = Some(checked_at.clone());
    if let Some(state) = app.try_state::<AppState>() {
        let _ = state.update_settings(|settings| {
            settings.last_update_check_at = Some(checked_at.clone());
        });
    }

    tracing::info!(
        channel = status.channel.as_str(),
        available = status
            .available
            .as_ref()
            .map(|update| update.version.as_str()),
        notify = status.notify,
        manual,
        "update check finished"
    );
    Ok(status)
}

/// Startup check, throttled to once per 24 h.
///
/// `update://available` is emitted whenever a version is available, including a
/// skipped one, so Settings and the update center stay accurate. The payload's
/// `notify` flag is false for a skipped version: the UI must gate the launch
/// prompt, badge and toast on it (the update stays installable).
pub async fn check_on_startup(app: AppHandle) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let settings = state.settings_snapshot();
    if !settings.check_updates_on_startup {
        return;
    }
    if configured_pubkey(&app).is_empty() {
        tracing::debug!("updater is not configured (no signing key); skipping the startup check");
        return;
    }
    if let Some(last) = settings.last_update_check_at.as_deref() {
        if let Ok(parsed) = chrono::DateTime::parse_from_rfc3339(last) {
            let elapsed =
                chrono::Utc::now().signed_duration_since(parsed.with_timezone(&chrono::Utc));
            if elapsed < chrono::Duration::hours(AUTO_CHECK_INTERVAL_HOURS) {
                tracing::debug!("update check is throttled for 24 h");
                return;
            }
        }
    }

    match check_now(app.clone(), false).await {
        Ok(status) if status.available.is_some() => {
            let _ = app.emit("update://available", &status);
        }
        Ok(_) => {}
        Err(error) => tracing::debug!(error = %error, "startup update check failed"),
    }
}

/// Keep checking while the window stays open (#213).
///
/// The startup check only runs once per launch; a Ludex left open for days
/// would never learn about a new build. The loop wakes every six hours and
/// reuses [`check_on_startup`], so the 24 h throttle, the "check at startup"
/// preference and the `update://available` event stay the single path. No
/// network call happens while the throttle is active.
pub fn spawn_periodic_check(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_secs(6 * 60 * 60));
        // The first tick is immediate; the startup check already covered it.
        ticker.tick().await;
        loop {
            ticker.tick().await;
            check_on_startup(app.clone()).await;
        }
    });
}

/// Download and install the available update. Progress is emitted as
/// `update://progress`; on Linux the app must be restarted afterwards, on
/// Windows the installer handles it.
///
/// The install kind is decided at update time (#312): an AppImage or a
/// dpkg/rpm-owned binary keeps the plugin's install flow, everything else is a
/// portable ELF that [`super::portable`] replaces atomically.
pub async fn install(app: AppHandle) -> Result<UpdateStatus, String> {
    let status = base_status(&app);
    if !status.configured {
        return Err(
            "App updates are disabled: this build has no release signing key. \
             See docs/RELEASING.md to configure updater keys."
                .to_string(),
        );
    }

    let updater = {
        let state = app
            .try_state::<AppState>()
            .ok_or_else(|| "Could not read the application state.".to_string())?;
        let endpoint = resolve_endpoint(&state.http, status.channel).await?;
        build_updater(&app, &endpoint)?
    };
    let Some(update) = updater
        .check()
        .await
        .map_err(|e| format!("Could not check for updates: {e}"))?
    else {
        return Err("You are running the newest version.".to_string());
    };

    let version = update.version.clone();
    let exe = std::env::current_exe().ok();
    // #312: the bundle type baked into this binary is not the install kind.
    let kind = install_kind::detect();
    let kind_label = kind.as_str();
    tracing::info!(
        version = %version,
        exe = exe
            .as_deref()
            .map(|path| path.display().to_string())
            .unwrap_or_default(),
        current_version = %status.current_version,
        commit = install_health::BUILD_COMMIT,
        install_kind = kind_label,
        "downloading the application update"
    );

    #[cfg(target_os = "linux")]
    match &kind {
        InstallKind::Portable { target } => {
            return install_portable(&app, &status, &version, target).await;
        }
        InstallKind::System { target } => {
            return install_system(&app, &status, &version, target).await;
        }
        // `pacman` has no plugin install path: the updater compiled into this
        // binary only ever runs dpkg or rpm. Refuse before a 37 MB download and
        // name the command the package manager needs (#312).
        InstallKind::PackageManaged { owner, .. }
            if owner.manager == install_kind::PackageManager::Pacman =>
        {
            return Err(format!("Could not install the update. {}", owner.hint()));
        }
        _ => {}
    }

    // #186: persist the version before the installer runs. On Windows the
    // plugin exits the process as soon as NSIS is launched, so the next start
    // is the only place where the result can be checked.
    install_health::record_pending_update(&app, &version);

    let progress_app = app.clone();
    let mut last_emit = Instant::now() - Duration::from_secs(1);
    let mut last_time = Instant::now();
    let mut last_bytes = 0u64;
    let installed = update
        .download_and_install(
            move |chunk, total| {
                if last_emit.elapsed() < Duration::from_millis(250) {
                    return;
                }
                let now = Instant::now();
                let elapsed = now.duration_since(last_time).as_secs_f64();
                let downloaded = chunk as u64;
                let speed_bps = if elapsed > 0.0 && downloaded >= last_bytes {
                    ((downloaded - last_bytes) as f64 / elapsed).round() as u64
                } else {
                    0
                };
                last_emit = now;
                last_time = now;
                last_bytes = downloaded;
                let percent = total
                    .filter(|total| *total > 0)
                    .map(|total| (downloaded as f64 / total as f64 * 100.0).clamp(0.0, 100.0));
                let _ = progress_app.emit(
                    "update://progress",
                    UpdateProgress {
                        downloaded,
                        total,
                        percent,
                        speed_bps,
                    },
                );
            },
            || {},
        )
        .await;
    if let Err(error) = installed {
        // Nothing replaced the binary: drop the expectation so the next start
        // does not report a mismatch that never happened (#186).
        install_health::clear_pending_update(&app);
        // #312: log the raw reason before mapping it. Without this line the
        // log stops at "downloading" and no one can tell an unsupported
        // install from a signature or disk failure.
        let raw = error.to_string();
        tracing::warn!(
            error = %scrub_text(&raw),
            exe = exe
                .as_deref()
                .map(|path| path.display().to_string())
                .unwrap_or_default(),
            install_kind = kind_label,
            "update install failed"
        );
        let mapped = install_error_message(&raw);
        return Err(match &kind {
            InstallKind::PackageManaged { owner, .. } => format!("{mapped} {}", owner.hint()),
            _ => mapped,
        });
    }

    let restarted = cfg!(windows);
    let _ = app.emit(
        "update://installed",
        UpdateInstalled {
            version: version.clone(),
            restarted,
        },
    );

    Ok(UpdateStatus {
        available: Some(UpdateInfo {
            release_url: release_url_for(status.channel, &version),
            is_prerelease: is_prerelease_version(&version),
            build: edge_build_number(&version),
            version,
            current_version: status.current_version.clone(),
            notes: None,
            published_at: None,
            size_bytes: None,
        }),
        notify: false,
        message: Some(if restarted {
            "The update was installed. Ludex restarts automatically.".to_string()
        } else {
            "The update was installed. Restart Ludex to use it.".to_string()
        }),
        ..status
    })
}

/// Portable Linux install (#312): replace the executable in place.
///
/// The plugin cannot do this: its install path is fixed at bundle time, so a
/// bare ELF ends in `dpkg`/`rpm` (missing) or in the AppImage rewrite. The
/// returned status is the same shape as the plugin path, so the update center
/// and the notifier stay unchanged.
#[cfg(target_os = "linux")]
async fn install_portable(
    app: &AppHandle,
    status: &UpdateStatus,
    version: &str,
    target: &std::path::Path,
) -> Result<UpdateStatus, String> {
    let installed = super::portable::run(
        app,
        status,
        version,
        target,
        super::portable::TargetPolicy::Replace,
    )
    .await?;
    let _ = app.emit(
        "update://installed",
        UpdateInstalled {
            version: installed.version.clone(),
            restarted: false,
        },
    );
    Ok(UpdateStatus {
        available: Some(UpdateInfo {
            release_url: release_url_for(status.channel, &installed.version),
            is_prerelease: is_prerelease_version(&installed.version),
            build: edge_build_number(&installed.version),
            version: installed.version.clone(),
            current_version: status.current_version.clone(),
            notes: None,
            published_at: None,
            size_bytes: None,
        }),
        notify: false,
        message: Some(format!(
            "The update was installed at {}. Restart Ludex to use it.",
            installed.target.display()
        )),
        ..status.clone()
    })
}

/// System-owned Linux install (#312): download, verify and keep the update,
/// then refuse to replace the file.
///
/// Nothing is renamed; the verified download stays on disk and the returned
/// error carries the exact `sudo install -m755` command (see
/// [`super::portable::TargetPermission`]).
#[cfg(target_os = "linux")]
async fn install_system(
    app: &AppHandle,
    status: &UpdateStatus,
    version: &str,
    target: &std::path::Path,
) -> Result<UpdateStatus, String> {
    match super::portable::run(
        app,
        status,
        version,
        target,
        super::portable::TargetPolicy::Manual,
    )
    .await
    {
        Err(message) => Err(message),
        // `Manual` never replaces, so this is unreachable: refuse rather than
        // claim an install that did not happen.
        Ok(_) => Err(format!(
            "Could not install the update. {} is system-owned; download the release and install it with `sudo install -m755`.",
            target.display()
        )),
    }
}

/// Restart Ludex after an update (Linux/macOS).
pub fn restart(app: &AppHandle) -> ! {
    tracing::info!("restarting after an update");
    app.restart()
}

/* ------------------------------ commands -------------------------------- */

/// Current update status without touching the network (#163).
///
/// The update center and the Settings status line render this immediately,
/// then run a manual check on request. It also tells them whether the current
/// version was skipped.
#[tauri::command]
pub fn update_status(app: AppHandle) -> UpdateStatus {
    base_status(&app)
}

/// Persist the update channel and immediately re-check on the new channel
/// (#163). An invalid value is rejected; the stored channel is unchanged.
#[tauri::command]
pub async fn set_update_channel(app: AppHandle, channel: String) -> Result<UpdateStatus, String> {
    let parsed =
        parse_channel(&channel).ok_or_else(|| format!("Unknown update channel: {channel}"))?;
    let state = app.state::<AppState>();
    state.update_settings(|settings| settings.update_channel = parsed)?;
    tracing::info!(channel = parsed.as_str(), "update channel switched");
    check_now(app, true).await
}

/// Persist (or clear) the skipped version (#163).
///
/// `None` or a blank string clears the skip. The update stays available; only
/// the prompt, the badge and the toast are silenced.
#[tauri::command]
pub fn set_update_skip(app: AppHandle, version: Option<String>) -> Result<UpdateStatus, String> {
    let skipped = version
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| value.chars().take(64).collect::<String>());
    let state = app.state::<AppState>();
    state.update_settings(|settings| settings.skipped_update_version = skipped.clone())?;
    if skipped.is_none() {
        // "Prompts are back on": let the next check raise an OS banner for the
        // version the user had silenced (#213).
        crate::update::notify::clear_notified_version(&app);
    }
    tracing::info!(
        skipped = skipped.as_deref().unwrap_or("none"),
        "update skip preference saved"
    );
    Ok(base_status(&app))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn channels_point_at_distinct_github_endpoints() {
        assert!(STABLE_ENDPOINT.contains("/releases/latest/download/"));
        assert!(RELEASES_API.starts_with("https://api.github.com/repos/cleeryy/ludex/releases"));
        assert_ne!(
            endpoint_for(UpdateChannel::Stable),
            endpoint_for(UpdateChannel::Early)
        );
        assert_eq!(endpoint_for(UpdateChannel::Stable), STABLE_ENDPOINT);
        assert_eq!(endpoint_for(UpdateChannel::Early), RELEASES_API);
    }

    #[test]
    fn endpoints_are_valid_urls() {
        for channel in [UpdateChannel::Stable, UpdateChannel::Early] {
            let url = tauri::Url::parse(endpoint_for(channel)).unwrap();
            assert_eq!(url.scheme(), "https");
            let expected = match channel {
                UpdateChannel::Stable => "github.com",
                UpdateChannel::Early => "api.github.com",
            };
            assert_eq!(url.host_str(), Some(expected));
        }
        let manifest = tauri::Url::parse(&manifest_endpoint("v0.5.4-edge.42")).unwrap();
        assert_eq!(
            manifest.as_str(),
            "https://github.com/cleeryy/ludex/releases/download/v0.5.4-edge.42/latest.json"
        );
    }

    #[test]
    fn edge_tags_are_per_build() {
        assert!(is_edge_tag("v0.5.4-edge.42"));
        assert!(is_edge_tag("0.5.4-edge.1"));
        assert!(!is_edge_tag("v0.5.4-edge."));
        assert!(!is_edge_tag("v0.5.4-edge.next"));
        assert!(!is_edge_tag("v0.5.4"));
        assert!(!is_edge_tag("v0.5.4-beta.1"));
        assert!(!is_edge_tag("edge"));
    }

    #[test]
    fn release_list_resolves_the_newest_tag_per_channel() {
        let payload: serde_json::Value = serde_json::from_str(
            r#"[
              {"tag_name":"v0.5.5","draft":true,"prerelease":false,"created_at":"2026-12-01T10:00:00Z"},
              {"tag_name":"v0.5.4-edge.42","draft":false,"prerelease":true,"created_at":"2026-12-02T12:00:00Z"},
              {"tag_name":"v0.5.4-edge.41","draft":false,"prerelease":true,"created_at":"2026-12-01T12:00:00Z"},
              {"tag_name":"v0.5.4-beta.2","draft":false,"prerelease":true,"created_at":"2026-11-30T12:00:00Z"},
              {"tag_name":"v0.5.4-rc.1","draft":false,"prerelease":true,"created_at":"2026-11-29T12:00:00Z"},
              {"tag_name":"v0.5.3","draft":false,"prerelease":false,"created_at":"2026-11-27T12:00:00Z"}
            ]"#,
        )
        .unwrap();
        assert_eq!(
            select_release_tag(UpdateChannel::Stable, &payload).as_deref(),
            Some("v0.5.3")
        );
        assert_eq!(
            select_release_tag(UpdateChannel::Early, &payload).as_deref(),
            Some("v0.5.4-edge.42")
        );
        assert_eq!(
            select_release_tag(UpdateChannel::Early, &serde_json::json!([])),
            None
        );
        // A beta is not an edge build: the early channel stays empty.
        let beta_only = serde_json::json!([
            {"tag_name":"v0.6.0-beta.1","draft":false,"prerelease":true,"created_at":"2026-12-01T00:00:00Z"}
        ]);
        assert_eq!(select_release_tag(UpdateChannel::Early, &beta_only), None);
    }

    #[test]
    fn channel_parsing_accepts_known_values_only() {
        assert_eq!(parse_channel("stable"), Some(UpdateChannel::Stable));
        assert_eq!(parse_channel(" Stable "), Some(UpdateChannel::Stable));
        assert_eq!(parse_channel("early"), Some(UpdateChannel::Early));
        assert_eq!(parse_channel("EARLY"), Some(UpdateChannel::Early));
        assert_eq!(parse_channel("beta"), None);
        assert_eq!(parse_channel(""), None);
    }

    #[test]
    fn release_urls_follow_the_channel() {
        assert_eq!(
            release_url_for(UpdateChannel::Stable, "0.3.2"),
            "https://github.com/cleeryy/ludex/releases/tag/v0.3.2"
        );
        // A leading v is not doubled.
        assert_eq!(
            release_url_for(UpdateChannel::Stable, "v0.3.2"),
            "https://github.com/cleeryy/ludex/releases/tag/v0.3.2"
        );
        // The early channel links to the exact per-build release, not a
        // rolling tag.
        assert_eq!(
            release_url_for(UpdateChannel::Early, "0.3.2-edge.179"),
            "https://github.com/cleeryy/ludex/releases/tag/v0.3.2-edge.179"
        );
        assert_eq!(
            release_url_for(UpdateChannel::Early, ""),
            "https://github.com/cleeryy/ludex/releases"
        );
        assert_eq!(
            release_url_for(UpdateChannel::Stable, "  "),
            "https://github.com/cleeryy/ludex/releases/latest"
        );
    }

    #[test]
    fn edge_versions_expose_their_build_number() {
        assert_eq!(edge_build_number("0.3.2-edge.179"), Some(179));
        assert_eq!(edge_build_number("0.3.2-edge.1"), Some(1));
        assert_eq!(edge_build_number("0.3.2"), None);
        assert_eq!(edge_build_number("0.3.2-edge.next"), None);
        assert_eq!(edge_build_number("0.3.2-edge.0"), None);
        assert!(is_prerelease_version("0.3.2-edge.179"));
        assert!(!is_prerelease_version("0.3.2"));
    }

    #[test]
    fn skipping_is_exact_and_only_silences_notifications() {
        // No update, nothing to skip.
        assert!(!version_is_skipped(None, Some("0.3.2")));
        assert!(!should_notify(None, None));
        // A skipped version is not announced...
        assert!(version_is_skipped(Some("0.3.2"), Some("0.3.2")));
        assert!(!should_notify(Some("0.3.2"), Some("0.3.2")));
        // ...but a newer one is.
        assert!(!version_is_skipped(Some("0.3.3"), Some("0.3.2")));
        assert!(should_notify(Some("0.3.3"), Some("0.3.2")));
        // Blank values never suppress prompts.
        assert!(!version_is_skipped(Some("0.3.2"), Some("   ")));
        assert!(!version_is_skipped(None, Some("   ")));
        assert!(should_notify(Some(" 0.3.2 "), None));
        // Trimming keeps a hand-edited settings file understandable.
        assert!(version_is_skipped(Some(" 0.3.2 "), Some("0.3.2 ")));
        // Edge builds are skipped one build at a time: the next build prompts.
        assert!(should_notify(
            Some("0.3.2-edge.180"),
            Some("0.3.2-edge.179")
        ));
    }

    #[test]
    fn install_info_names_the_package_and_its_command() {
        let pacman = InstallInfo::from_kind(&InstallKind::PackageManaged {
            owner: install_kind::PackageOwner {
                manager: install_kind::PackageManager::Pacman,
                package: "ludex-bin".to_string(),
            },
            exe: std::path::PathBuf::from("/opt/ludex/ludex"),
        });
        assert_eq!(pacman.kind, "pacman");
        assert_eq!(pacman.package.as_deref(), Some("ludex-bin"));
        assert_eq!(pacman.target.as_deref(), Some("/opt/ludex/ludex"));
        assert_eq!(
            pacman.command.as_deref(),
            Some("sudo pacman -Syu ludex-bin")
        );
        assert_eq!(
            pacman.alternate_commands,
            vec!["yay -Syu ludex-bin", "paru -Syu ludex-bin"]
        );
        // dpkg keeps its own command and has no AUR helper form.
        let dpkg = InstallInfo::from_kind(&InstallKind::PackageManaged {
            owner: install_kind::PackageOwner {
                manager: install_kind::PackageManager::Dpkg,
                package: "ludex".to_string(),
            },
            exe: std::path::PathBuf::from("/usr/bin/ludex"),
        });
        assert_eq!(
            dpkg.command.as_deref(),
            Some("sudo apt install --only-upgrade ludex")
        );
        assert!(dpkg.alternate_commands.is_empty());
        // A portable install never carries a command: Ludex does it itself.
        let portable = InstallInfo::from_kind(&InstallKind::Portable {
            target: std::path::PathBuf::from("/home/x/.local/bin/ludex"),
        });
        assert_eq!(portable.kind, "portable");
        assert!(portable.command.is_none());
        assert!(portable.alternate_commands.is_empty());
        assert_eq!(
            InstallInfo::from_kind(&InstallKind::Bundled).kind,
            "bundled"
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_system_install_exposes_the_target_for_the_sudo_command() {
        let info = InstallInfo::from_kind(&InstallKind::System {
            target: std::path::PathBuf::from("/opt/ludex/ludex"),
        });
        assert_eq!(info.kind, "system");
        assert_eq!(info.target.as_deref(), Some("/opt/ludex/ludex"));
        // The web builds the copyable command from the target: the update is
        // downloaded from the release page, then installed with `sudo install`.
        assert!(info.command.is_none());
        assert!(info.alternate_commands.is_empty());
        // A portable install never carries a command either.
        let portable = InstallInfo::from_kind(&InstallKind::Portable {
            target: std::path::PathBuf::from("/home/x/.local/bin/ludex"),
        });
        assert!(portable.command.is_none());
    }

    #[test]
    fn install_errors_are_actionable() {
        let signature = install_error_message(
            "failed to verify signature: invalid minisign signature for the update",
        );
        assert!(signature.contains("signature"));
        assert!(signature.contains("refused"));

        let disk = install_error_message("write failed: No space left on device (os error 28)");
        assert!(disk.contains("disk is full"));

        let network = install_error_message("error sending request: connection timed out");
        assert!(network.contains("connection"));

        let permission = install_error_message("Permission denied (os error 13)");
        assert!(permission.contains("permissions"));

        // #312: the plugin's generic string is explained instead of repeated.
        let generic = install_error_message("Failed to install package");
        assert!(generic.contains("system installer"), "{generic}");
        assert!(!generic.contains("Failed to install package"), "{generic}");
        let format = install_error_message("invalid updater binary format");
        assert!(format.contains("not a format"), "{format}");

        // Unknown errors keep their detail, bounded, with the common prefix.
        let other = install_error_message("some unexpected updater failure");
        assert!(other.starts_with("Could not install the update."));
        assert!(other.contains("some unexpected updater failure"));
        assert_eq!(
            install_error_message("   "),
            "Could not install the update."
        );
        let long = install_error_message(&"x".repeat(1000));
        assert!(long.chars().count() < 300);
    }
}
