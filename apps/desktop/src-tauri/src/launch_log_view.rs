//! In-app launch log viewer (#394).
//!
//! `launch.rs` mirrors the compatibility wrapper's output to
//! `<appDataDir>/logs/launch-<game_id>-<session_id>.log` (#280) and keeps the
//! five newest. A game that dies before its first frame (an id Tech
//! "Failed to allocate video memory") only left "Running" in the UI and a file
//! on disk, so the game page reads that file back here: `launch_logs` lists a
//! game's logs newest first, `launch_log_tail` returns the last lines and
//! `open_launch_log_folder` reveals the folder. No interpretation of the
//! output: the card shows the text and one neutral sentence when a fatal-looking
//! line is in the tail. The diagnostics bundle stays the support path.
//!
//! Confinement: a read is resolved against the log folder and must end on a
//! `launch-*.log` name whose canonical path is still inside that folder, so a
//! crafted argument cannot read an arbitrary file through the webview.

use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::state::AppState;

/// Most lines `launch_log_tail` returns.
pub const MAX_TAIL_LINES: usize = 2000;
/// Lines returned when the caller does not ask.
pub const DEFAULT_TAIL_LINES: usize = 400;
/// Bytes read from the end of a log. A finished log is trimmed to 512 KiB
/// (#280), so this window holds a whole file and then some.
const TAIL_WINDOW_BYTES: u64 = 1024 * 1024;
/// File name prefix of a per-launch log (#280).
const LAUNCH_LOG_PREFIX: &str = "launch-";
const LOG_EXTENSION: &str = ".log";

/// One retained launch log of a game.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchLogEntry {
    /// `launch-<game_id>-<session_id>.log`.
    pub name: String,
    /// Absolute path, as `launch_log_tail` and the opener take it.
    pub path: String,
    pub size: u64,
    /// RFC 3339 UTC, second precision.
    pub modified: String,
}

/// `<appDataDir>/logs`, where `ludex.log` and the launch logs live.
pub fn log_dir(app_data: &Path) -> PathBuf {
    app_data.join(crate::logging::LOG_SUBDIR)
}

/// True for a per-launch log file name and never a path.
///
/// The separator check is what keeps a name from naming a directory traversal:
/// `file_name()` alone would accept `..` on some platforms.
fn is_launch_log_name(name: &str) -> bool {
    name.starts_with(LAUNCH_LOG_PREFIX)
        && name.ends_with(LOG_EXTENSION)
        && name.len() > LAUNCH_LOG_PREFIX.len() + LOG_EXTENSION.len()
        && !name.contains('/')
        && !name.contains('\\')
}

/// RFC 3339 UTC for one file time.
fn modified_stamp(time: std::time::SystemTime) -> String {
    let datetime: chrono::DateTime<chrono::Utc> = time.into();
    datetime.to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}

/// The game's retained launch logs, newest first.
///
/// Symlinks are skipped: a link is not a log `launch.rs` wrote, and resolving
/// one is exactly how a viewer would leave the folder.
pub fn list(app_data: &Path, game_id: i64) -> Vec<LaunchLogEntry> {
    let dir = log_dir(app_data);
    let prefix = format!("{LAUNCH_LOG_PREFIX}{game_id}-");
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut logs: Vec<(std::time::SystemTime, LaunchLogEntry)> = entries
        .filter_map(|entry| entry.ok())
        .filter(|entry| {
            entry
                .file_type()
                .map(|kind| kind.is_file())
                .unwrap_or(false)
        })
        .filter_map(|entry| {
            let name = entry.file_name().to_str()?.to_string();
            if !name.starts_with(&prefix) || !is_launch_log_name(&name) {
                return None;
            }
            let metadata = entry.metadata().ok()?;
            let modified = metadata.modified().ok()?;
            Some((
                modified,
                LaunchLogEntry {
                    name,
                    path: entry.path().to_string_lossy().to_string(),
                    size: metadata.len(),
                    modified: modified_stamp(modified),
                },
            ))
        })
        .collect();
    // Two logs can share a timestamp on a coarse filesystem; the name breaks
    // the tie so a listing never reorders between two identical calls.
    logs.sort_by(|left, right| {
        right
            .0
            .cmp(&left.0)
            .then_with(|| right.1.name.cmp(&left.1.name))
    });
    logs.into_iter().map(|(_, entry)| entry).collect()
}

/// Resolve `path` to a launch log inside the log folder, refusing anything else.
fn resolve(app_data: &Path, path: &str) -> Result<PathBuf, String> {
    let candidate = Path::new(path);
    let name = candidate
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| "That path does not name a launch log.".to_string())?;
    if !is_launch_log_name(name) {
        return Err("Only launch logs can be read here.".to_string());
    }
    let dir = log_dir(app_data);
    // A bare file name is relative to the log folder; anything else is used as
    // given and must still resolve inside it.
    let candidate = if candidate.is_absolute() {
        candidate.to_path_buf()
    } else {
        dir.join(candidate)
    };
    let folder = dir
        .canonicalize()
        .map_err(|_| "The launch log folder does not exist yet.".to_string())?;
    let canonical = candidate
        .canonicalize()
        .map_err(|_| "That launch log does not exist.".to_string())?;
    if !canonical.starts_with(&folder) {
        return Err("That launch log is outside the Ludex log folder.".to_string());
    }
    if !canonical.is_file() {
        return Err("That launch log does not exist.".to_string());
    }
    Ok(canonical)
}

/// Last `lines` lines of a file, decoded lossily.
///
/// Reads a window from the end instead of the whole file: a running log can be
/// open for append by the wrapper while the card polls it.
fn read_tail(path: &Path, lines: usize) -> std::io::Result<String> {
    let mut file = std::fs::File::open(path)?;
    let length = file.metadata()?.len();
    let start = length.saturating_sub(TAIL_WINDOW_BYTES);
    file.seek(SeekFrom::Start(start))?;
    let mut bytes = Vec::with_capacity((length - start) as usize);
    file.read_to_end(&mut bytes)?;
    let text = String::from_utf8_lossy(&bytes);
    let mut rows: Vec<&str> = text
        .split('\n')
        .map(|line| line.strip_suffix('\r').unwrap_or(line))
        .collect();
    // A log that ends on a newline yields one empty trailing row.
    if rows.last() == Some(&"") {
        rows.pop();
    }
    // A window that started mid-file starts mid-line; drop that partial line.
    if start > 0 && !rows.is_empty() {
        rows.remove(0);
    }
    if rows.len() > lines {
        rows.drain(..rows.len() - lines);
    }
    Ok(rows.join("\n"))
}

/// The last `lines` lines of one launch log, capped at [`MAX_TAIL_LINES`].
pub fn tail(app_data: &Path, path: &str, lines: Option<usize>) -> Result<String, String> {
    let file = resolve(app_data, path)?;
    let lines = lines.unwrap_or(DEFAULT_TAIL_LINES).clamp(1, MAX_TAIL_LINES);
    read_tail(&file, lines).map_err(|error| format!("Could not read the launch log: {error}"))
}

/// The game's launch logs, newest first (game page Launch section).
#[tauri::command]
pub fn launch_logs(state: State<'_, AppState>, game_id: i64) -> Vec<LaunchLogEntry> {
    list(&state.app_data, game_id)
}

/// The last lines of one launch log.
#[tauri::command]
pub fn launch_log_tail(
    state: State<'_, AppState>,
    path: String,
    lines: Option<usize>,
) -> Result<String, String> {
    tail(&state.app_data, &path, lines)
}

/// Reveal the launch log folder in the file manager.
#[tauri::command]
pub fn open_launch_log_folder(
    app: AppHandle,
    state: State<'_, AppState>,
    game_id: i64,
) -> Result<(), String> {
    let dir = log_dir(&state.app_data);
    std::fs::create_dir_all(&dir)
        .map_err(|error| format!("Could not create the launch log folder: {error}"))?;
    app.opener()
        .open_path(dir.to_string_lossy().to_string(), None::<&str>)
        .map_err(|error| {
            format!("Could not open the launch log folder for game {game_id}: {error}")
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, SystemTime};

    fn temp_root(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "ludex-launch-log-{name}-{}-{}",
            std::process::id(),
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(dir.join(crate::logging::LOG_SUBDIR)).unwrap();
        dir
    }

    fn write_log(app_data: &Path, name: &str, body: &str) -> PathBuf {
        let path = log_dir(app_data).join(name);
        std::fs::write(&path, body).unwrap();
        path
    }

    fn age(path: &Path, older: Duration) {
        let file = std::fs::File::options().write(true).open(path).unwrap();
        file.set_modified(SystemTime::now() - older).unwrap();
    }

    #[test]
    fn a_log_name_is_never_a_path() {
        assert!(is_launch_log_name("launch-14-0f8fad5b.log"));
        assert!(!is_launch_log_name("ludex.log"));
        assert!(!is_launch_log_name("launch-14-x.txt"));
        assert!(!is_launch_log_name("launch-.log"));
        assert!(!is_launch_log_name("launch-14-../x.log"));
        assert!(!is_launch_log_name("launch-14-a/b.log"));
        assert!(!is_launch_log_name("../launch-14-x.log"));
    }

    #[test]
    fn the_newest_log_comes_first_and_other_games_stay_out() {
        let root = temp_root("order");
        let oldest = write_log(&root, "launch-14-old.log", "old\n");
        let newest = write_log(&root, "launch-14-new.log", "new\n");
        let middle = write_log(&root, "launch-14-mid.log", "mid\n");
        write_log(&root, "launch-15-other.log", "other game\n");
        write_log(&root, "ludex.log", "app log\n");
        age(&oldest, Duration::from_secs(120));
        age(&middle, Duration::from_secs(60));
        let _ = newest;

        let logs = list(&root, 14);
        let names: Vec<&str> = logs.iter().map(|log| log.name.as_str()).collect();
        assert_eq!(
            names,
            vec![
                "launch-14-new.log",
                "launch-14-mid.log",
                "launch-14-old.log"
            ]
        );
        assert_eq!(logs[0].size, 4);
        assert!(logs[0].path.ends_with("launch-14-new.log"));
        assert!(logs[0]
            .path
            .starts_with(&root.to_string_lossy().to_string()));
        assert_eq!(logs[0].modified.len(), 20, "RFC 3339 with a Z suffix");

        // No logs folder at all: empty, never an error.
        let empty = std::env::temp_dir().join(format!(
            "ludex-launch-log-none-{}-{}",
            std::process::id(),
            uuid::Uuid::new_v4()
        ));
        assert!(list(&empty, 14).is_empty());

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_tail_is_capped_and_defaults_to_four_hundred_lines() {
        let root = temp_root("cap");
        let body: String = (0..3000).map(|line| format!("line {line}\n")).collect();
        let path = write_log(&root, "launch-14-cap.log", &body);

        let capped = tail(&root, &path.to_string_lossy(), Some(9000)).unwrap();
        let rows: Vec<&str> = capped.lines().collect();
        assert_eq!(rows.len(), MAX_TAIL_LINES);
        assert_eq!(rows[0], "line 1000");
        assert_eq!(rows[rows.len() - 1], "line 2999");

        let default = tail(&root, &path.to_string_lossy(), None).unwrap();
        assert_eq!(default.lines().count(), DEFAULT_TAIL_LINES);
        assert_eq!(default.lines().next(), Some("line 2600"));

        // Zero lines still returns a readable tail rather than an empty card.
        let floored = tail(&root, &path.to_string_lossy(), Some(0)).unwrap();
        assert_eq!(floored.lines().count(), 1);

        // A short log comes back whole, without a trailing newline.
        let short = write_log(&root, "launch-14-short.log", "one\ntwo\nthree\n");
        let whole = tail(&root, &short.to_string_lossy(), Some(400)).unwrap();
        assert_eq!(whole, "one\ntwo\nthree");

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn invalid_utf8_is_read_lossily() {
        let root = temp_root("lossy");
        let path = log_dir(&root).join("launch-14-binary.log");
        std::fs::write(&path, b"ok\n\xff\xfe broken\n").unwrap();

        let text = tail(&root, &path.to_string_lossy(), Some(10)).unwrap();
        assert!(text.contains("ok"));
        assert!(text.contains('\u{FFFD}'));
        assert!(text.contains("broken"));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_path_outside_the_log_folder_is_refused() {
        let root = temp_root("escape");
        let outside = root.join("secret.log");
        std::fs::write(&outside, "secret\n").unwrap();
        write_log(&root, "launch-14-ok.log", "ok\n");

        // A launch log outside the folder, however it is spelled.
        let absolute = outside.to_string_lossy().to_string();
        assert!(tail(&root, &absolute, None).is_err());
        let traversal = log_dir(&root)
            .join("..")
            .join("secret.log")
            .to_string_lossy()
            .to_string();
        assert!(tail(&root, &traversal, None).is_err());
        assert!(tail(&root, "../../etc/passwd", None).is_err());

        // A name that is not a launch log, even inside the folder.
        write_log(&root, "ludex.log", "app\n");
        let app_log = log_dir(&root).join("ludex.log");
        assert!(tail(&root, &app_log.to_string_lossy(), None).is_err());
        write_log(&root, "notes.txt", "notes\n");
        let notes = log_dir(&root).join("notes.txt");
        assert!(tail(&root, &notes.to_string_lossy(), None).is_err());

        // Missing file and missing folder are refusals, not panics.
        assert!(tail(&root, "/nowhere/launch-14-gone.log", None).is_err());
        let empty = std::env::temp_dir().join(format!(
            "ludex-launch-log-missing-{}-{}",
            std::process::id(),
            uuid::Uuid::new_v4()
        ));
        assert!(tail(&empty, "launch-14-x.log", None).is_err());

        // A bare name resolves against the log folder.
        write_log(&root, "launch-14-bare.log", "bare\n");
        assert_eq!(tail(&root, "launch-14-bare.log", None).unwrap(), "bare");

        let _ = std::fs::remove_dir_all(&root);
    }

    /// A symlink named like a launch log must not become a read of its target.
    #[cfg(unix)]
    #[test]
    fn a_symlink_escaping_the_folder_is_refused() {
        let root = temp_root("symlink");
        let outside = root.join("outside.log");
        std::fs::write(&outside, "secret\n").unwrap();
        let link = log_dir(&root).join("launch-14-link.log");
        std::os::unix::fs::symlink(&outside, &link).unwrap();

        assert!(tail(&root, &link.to_string_lossy(), None).is_err());
        // Symlinks are skipped by the listing too.
        assert!(list(&root, 14).is_empty());

        let _ = std::fs::remove_dir_all(&root);
    }
}
