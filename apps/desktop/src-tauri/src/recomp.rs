//! Recomp build flow: drive an already-installed upstream builder.
//!
//! `docs/RECOMP-BUILD.md` freezes the flow. v1 does **not** download, verify or
//! install a builder: it runs the one the user already has, detected through
//! the catalog's `toolchain.detect` names in a configured folder and then on
//! `PATH`, and it refuses with an actionable message when the tool is absent.
//!
//! Everything that leaves this module is an argv array. There is no shell, no
//! `sh -c`, no elevation and no network call: a dump path or an output folder
//! containing shell metacharacters is just one argument value. The exact argv
//! is emitted as `recomp://start` before the child spawns and returned with the
//! result; output lines follow as `recomp://output`, so the user sees what ran.
//!
//! Paths are canonicalized and confined:
//!
//! - the dump must exist and be a file;
//! - a build output lives under `{appDataDir}/recomp/<entry-id>/`, and the
//!   `<game-id>` folder is created there when missing;
//! - a registered executable must be a file inside the build folder.
//!
//! Catalogue entries come from [`crate::bridge::recomp`], compiled into the
//! desktop, so no catalog fetch is involved either.

use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use rusqlite::Connection;
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::db::{self, InstalledGame};
use crate::state::AppState;
use crate::util::now_rfc3339;

/// Event emitted for every stdout/stderr line of a check or build.
pub const OUTPUT_EVENT: &str = "recomp://output";

/// Event emitted once with the exact argv, before the builder starts. The UI
/// can display it before any line arrives; the result carries it again.
pub const START_EVENT: &str = "recomp://start";

/// App-data subfolder holding every recomp build.
const RECOMP_DIR: &str = "recomp";

/// How long `<tool> --version` may take before the probe is abandoned. A
/// missing `--version` support exits quickly; a hung probe must not block the
/// status command.
const VERSION_TIMEOUT: Duration = Duration::from_secs(5);

/// Poll interval while the builder runs. Small enough to stop the child
/// promptly, large enough not to spin.
const CANCEL_POLL: Duration = Duration::from_millis(25);

/// Longer than this and an event line is truncated: a builder dumping a whole
/// file into one line cannot flood the webview.
const MAX_EVENT_LINE: usize = 4096;

/// Fallback headroom when an entry declares no parseable disk requirement.
/// Longshot publishes "~5 GB free disk", so this is the same figure rather than
/// a new claim.
const DEFAULT_BUILD_DISK_BYTES: u64 = 5 * 1024 * 1024 * 1024;

const GIB: u64 = 1024 * 1024 * 1024;

/// Which stream a line came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum OutputStream {
    Stdout,
    Stderr,
}

/// One line of builder output, emitted as `recomp://output`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecompOutputEvent {
    pub entry_id: String,
    /// `check` or `build`.
    pub command: String,
    pub stream: OutputStream,
    pub line: String,
}

/// Payload of `recomp://start`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecompStartEvent {
    pub entry_id: String,
    /// `check` or `build`.
    pub command: String,
    pub argv: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub out_dir: Option<String>,
}

/// Result of `recomp_tool_status`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecompToolStatus {
    pub found: bool,
    pub path: Option<String>,
    pub version: Option<String>,
}

/// Result of `recomp_check`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecompCheckResult {
    pub exit_code: Option<i32>,
    pub ok: bool,
    pub cancelled: bool,
    /// Exactly what ran, program first, for the UI to display.
    pub argv: Vec<String>,
}

/// Result of `recomp_build`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecompBuildResult {
    pub exit_code: Option<i32>,
    pub ok: bool,
    pub cancelled: bool,
    pub argv: Vec<String>,
    /// The `<game-id>` folder the builder wrote to.
    pub out_dir: String,
}

/// Values substituted into a catalog command. `{profile}` and `{out}` are
/// optional so a check command that only needs `{game}` cannot silently get a
/// made-up profile folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CommandVars {
    pub game: PathBuf,
    pub profile: Option<PathBuf>,
    pub out: Option<PathBuf>,
}

/// A builder invocation: resolved program plus argv arguments.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedCommand {
    pub program: PathBuf,
    pub args: Vec<String>,
}

impl ResolvedCommand {
    /// The full argv, program first.
    #[must_use]
    pub fn argv(&self) -> Vec<String> {
        std::iter::once(self.program.to_string_lossy().to_string())
            .chain(self.args.iter().cloned())
            .collect()
    }
}

/// The catalog entry with this id.
pub fn entry(entry_id: &str) -> Result<&'static crate::bridge::recomp::RecompEntry, String> {
    crate::bridge::recomp::catalog()
        .entries
        .iter()
        .find(|entry| entry.id == entry_id)
        .ok_or_else(|| format!("Unknown recomp entry \"{entry_id}\"."))
}

/// True when the catalog entry is driven by a documented command line.
#[must_use]
pub fn is_cli(entry: &crate::bridge::recomp::RecompEntry) -> bool {
    entry.automation == "cli"
}

/// Replace `{game}`, `{profile}` and `{out}` per token.
///
/// Substitution happens inside one argv element, never in a joined string, so
/// a path is passed to the child verbatim even when it contains spaces, quotes
/// or `;`.
///
/// # Errors
///
/// Returns an error when a token uses `{profile}` or `{out}` but the caller did
/// not resolve that value.
pub fn substitute(tokens: &[String], vars: &CommandVars) -> Result<Vec<String>, String> {
    let game = vars.game.to_string_lossy().to_string();
    let profile = vars
        .profile
        .as_deref()
        .map(|path| path.to_string_lossy().to_string());
    let out = vars
        .out
        .as_deref()
        .map(|path| path.to_string_lossy().to_string());

    tokens
        .iter()
        .map(|token| {
            let mut value = token.replace("{game}", &game);
            if value.contains("{profile}") {
                let profile = profile.as_deref().ok_or_else(|| {
                    "The command uses {profile} but no profile folder was resolved.".to_string()
                })?;
                value = value.replace("{profile}", profile);
            }
            if value.contains("{out}") {
                let out = out.as_deref().ok_or_else(|| {
                    "The command uses {out} but no output folder was resolved.".to_string()
                })?;
                value = value.replace("{out}", out);
            }
            Ok(value)
        })
        .collect()
}

/// Build the argv for one catalog command, using the already-detected tool as
/// the program. The catalog's first token is the detection name; it is never
/// executed directly, so the configured path always wins.
///
/// # Errors
///
/// Returns an error when the entry declares no command for this step, or when
/// a placeholder cannot be resolved.
pub fn command_for(
    entry: &crate::bridge::recomp::RecompEntry,
    tool: &Path,
    tokens: &[String],
    vars: &CommandVars,
) -> Result<ResolvedCommand, String> {
    if tokens.is_empty() {
        return Err(format!(
            "{} does not publish a command for this step.",
            entry.id
        ));
    }
    Ok(ResolvedCommand {
        program: tool.to_path_buf(),
        args: substitute(&tokens[1..], vars)?,
    })
}

/// Find the first detected tool name in the configured path, then on `PATH`.
///
/// The configured value may be the binary itself or a folder holding it. When
/// it does not resolve, the search falls through to `PATH` instead of failing.
#[must_use]
pub fn find_tool(names: &[String], configured: Option<&Path>) -> Option<PathBuf> {
    if let Some(configured) = configured {
        if is_executable(configured) {
            return Some(normalized(configured));
        }
        if configured.is_dir() {
            for name in names {
                for candidate in tool_candidates(configured, name) {
                    if is_executable(&candidate) {
                        return Some(normalized(&candidate));
                    }
                }
            }
        }
    }
    names
        .iter()
        .find_map(|name| crate::paths::find_on_path(name))
        .map(|path| normalized(&path))
}

/// The configured binary or its folder for one entry.
fn configured_tool_path(state: &AppState, entry_id: &str) -> Option<PathBuf> {
    state
        .settings_snapshot()
        .recomp_tool_paths
        .get(entry_id)
        .map(PathBuf::from)
}

/// Probe `<tool> --version`, bounded. A tool without support for the flag is
/// not an error: the path is still reported.
#[must_use]
pub fn probe_version(program: &Path) -> Option<String> {
    let argv = vec![
        program.to_string_lossy().to_string(),
        "--version".to_string(),
    ];
    let lines: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
    let sink_lines = Arc::clone(&lines);
    let outcome = run_argv(
        &argv,
        None,
        None,
        Some(VERSION_TIMEOUT),
        move |stream, line| {
            if stream == OutputStream::Stdout {
                if let Ok(mut collected) = sink_lines.lock() {
                    if collected.len() < 8 {
                        collected.push(line.to_string());
                    }
                }
            }
        },
    )
    .ok()?;
    if outcome.cancelled || outcome.timed_out || outcome.exit_code != Some(0) {
        return None;
    }
    let first = lines
        .lock()
        .ok()?
        .iter()
        .find(|line| !line.trim().is_empty())
        .map(|line| line.trim().to_string());
    first
}

/// A dump path that exists and is a regular file.
///
/// # Errors
///
/// Returns an actionable message when the path is empty, missing, unreadable or
/// a folder.
pub fn canonical_dump(dump_path: &str) -> Result<PathBuf, String> {
    let trimmed = dump_path.trim();
    if trimmed.is_empty() {
        return Err("A dump file is required.".to_string());
    }
    let path = Path::new(trimmed);
    let canonical = std::fs::canonicalize(path).map_err(|error| {
        format!(
            "The dump file {} could not be read: {error}",
            path.display()
        )
    })?;
    if !canonical.is_file() {
        return Err(format!(
            "The dump path {} is not a file.",
            canonical.display()
        ));
    }
    Ok(canonical)
}

/// Create (when missing) and canonicalize the `<game-id>` build folder.
///
/// The folder must stay under `{appData}/recomp/<entry-id>/`: an absolute path
/// outside it, a `..` component, or a symlink resolving outside is refused.
///
/// # Errors
///
/// Returns the refusal message when the folder is empty, escapes the root, or
/// cannot be created.
pub fn resolve_build_dir(
    app_data: &Path,
    entry_id: &str,
    out_dir: &str,
) -> Result<PathBuf, String> {
    let entry_root = app_data.join(RECOMP_DIR).join(entry_id);
    std::fs::create_dir_all(&entry_root).map_err(|error| {
        format!(
            "Could not create the recomp build root {}: {error}",
            entry_root.display()
        )
    })?;
    let entry_root = std::fs::canonicalize(&entry_root).map_err(|error| {
        format!(
            "Could not resolve the recomp build root {}: {error}",
            entry_root.display()
        )
    })?;

    let trimmed = out_dir.trim();
    if trimmed.is_empty() {
        return Err("A game folder is required for the build output.".to_string());
    }
    let requested = Path::new(trimmed);
    if requested
        .components()
        .any(|component| matches!(component, Component::ParentDir))
    {
        return Err("The build output folder must not contain '..'.".to_string());
    }
    let candidate = if requested.is_absolute() {
        requested.to_path_buf()
    } else {
        entry_root.join(requested)
    };

    // Verify the nearest existing ancestor before creating anything, so a
    // symlinked subfolder cannot make `create_dir_all` write outside the root.
    let existing = crate::paths::nearest_existing(&candidate).ok_or_else(|| {
        format!(
            "The build output folder {} has no existing ancestor.",
            candidate.display()
        )
    })?;
    let existing = std::fs::canonicalize(&existing).map_err(|error| {
        format!(
            "Could not resolve the build output folder {}: {error}",
            candidate.display()
        )
    })?;
    if existing != entry_root && !existing.starts_with(&entry_root) {
        return Err(format!(
            "The build output folder must stay under {}.",
            entry_root.display()
        ));
    }

    std::fs::create_dir_all(&candidate).map_err(|error| {
        format!(
            "Could not create the build output folder {}: {error}",
            candidate.display()
        )
    })?;
    let canonical = std::fs::canonicalize(&candidate).map_err(|error| {
        format!(
            "Could not resolve the build output folder {}: {error}",
            candidate.display()
        )
    })?;
    if canonical == entry_root || !canonical.starts_with(&entry_root) {
        return Err(format!(
            "The build output folder must be a game folder under {}.",
            entry_root.display()
        ));
    }
    Ok(normalized(&canonical))
}

/// Resolve an executable and require it to live inside the build folder.
///
/// A relative value is joined to `out_dir`. `..` components and symlinks that
/// resolve outside are refused.
///
/// # Errors
///
/// Returns an actionable message when the path is empty, missing, not a file or
/// outside `out_dir`.
pub fn resolve_registered_executable(out_dir: &Path, executable: &str) -> Result<PathBuf, String> {
    let out_dir = std::fs::canonicalize(out_dir).map_err(|error| {
        format!(
            "The build folder {} could not be read: {error}",
            out_dir.display()
        )
    })?;
    if !out_dir.is_dir() {
        return Err(format!(
            "The build folder {} is not a folder.",
            out_dir.display()
        ));
    }

    let trimmed = executable.trim();
    if trimmed.is_empty() {
        return Err("The produced executable is required.".to_string());
    }
    let requested = Path::new(trimmed);
    if requested
        .components()
        .any(|component| matches!(component, Component::ParentDir))
    {
        return Err("The executable must not contain '..'.".to_string());
    }
    let candidate = if requested.is_absolute() {
        requested.to_path_buf()
    } else {
        out_dir.join(requested)
    };
    let canonical = std::fs::canonicalize(&candidate).map_err(|error| {
        format!(
            "The produced executable {} could not be read: {error}",
            candidate.display()
        )
    })?;
    if !canonical.is_file() {
        return Err(format!(
            "The produced executable {} is not a file.",
            canonical.display()
        ));
    }
    if canonical == out_dir || !canonical.starts_with(&out_dir) {
        return Err(format!(
            "The executable must be inside the build folder {}.",
            out_dir.display()
        ));
    }
    Ok(normalized(&canonical))
}

/// The disk requirement an entry declares (`~5 GB free disk`).
///
/// The number and its unit may be separated by a space. Only requirements that
/// mention a disk are considered; `GB` and `GiB` are treated as GiB, the more
/// conservative reading.
#[must_use]
pub fn declared_disk_bytes(requirements: &[String]) -> Option<u64> {
    requirements
        .iter()
        .filter(|requirement| requirement.to_ascii_lowercase().contains("disk"))
        .find_map(|requirement| {
            let lower = requirement.to_ascii_lowercase();
            ["gib", "gb"].iter().find_map(|unit| {
                let index = lower.find(unit)?;
                let prefix = requirement[..index].trim_end();
                let number: String = prefix
                    .chars()
                    .rev()
                    .take_while(|character| character.is_ascii_digit() || *character == '.')
                    .collect::<String>()
                    .chars()
                    .rev()
                    .collect();
                let value: f64 = number.parse().ok()?;
                (value > 0.0).then_some((value * GIB as f64) as u64)
            })
        })
}

/// Refuse a build below the declared free-space requirement.
///
/// # Errors
///
/// Returns an error when the free space cannot be read or is below `required`.
pub fn ensure_disk_space(
    capacity: &dyn crate::space::Capacity,
    path: &Path,
    required: u64,
) -> Result<u64, String> {
    let free = capacity.free_bytes(path).ok_or_else(|| {
        format!(
            "Could not read the free space of {}; the build was refused.",
            path.display()
        )
    })?;
    if free < required {
        return Err(format!(
            "The build needs about {} of free space on {}, but only {} is available.",
            crate::util::human_bytes(required),
            path.display(),
            crate::util::human_bytes(free)
        ));
    }
    Ok(free)
}

/// The canonical `{appData}/recomp` root.
///
/// # Errors
///
/// Returns an error when the root does not exist or cannot be resolved. A
/// missing root means no recomp build exists, which the uninstall path treats
/// as a no-op; the launch path reports it.
pub fn build_root(app_data: &Path) -> Result<PathBuf, String> {
    let root = app_data.join(RECOMP_DIR);
    std::fs::canonicalize(&root).map_err(|error| {
        format!(
            "The recomp build root {} is unavailable: {error}",
            root.display()
        )
    })
}

/// Derive the `<entry-id>/<game-id>` build folder that owns `executable`.
///
/// The executable is canonicalized first. It must be a file below
/// `{appData}/recomp`, with `<entry-id>/<game-id>/` as its first two relative
/// components; the returned folder is those two components. This is the
/// path-derived build root used at launch, so no entry-id column is needed.
///
/// # Errors
///
/// Returns a clear error when the executable is missing, is not a file, is
/// outside `{appData}/recomp`, or is not nested under `<entry-id>/<game-id>/`.
pub fn build_folder_for_executable(app_data: &Path, executable: &Path) -> Result<PathBuf, String> {
    let root = build_root(app_data)?;
    let canonical = std::fs::canonicalize(executable).map_err(|error| {
        format!(
            "The recomp executable {} is missing or unreadable: {error}",
            executable.display()
        )
    })?;
    if !canonical.is_file() {
        return Err(format!(
            "The recomp executable {} is not a file.",
            canonical.display()
        ));
    }
    let relative = canonical.strip_prefix(&root).map_err(|_| {
        format!(
            "The recomp executable {} is outside the recomp build root {}.",
            canonical.display(),
            root.display()
        )
    })?;
    let mut components = relative.components();
    let entry = components.next();
    let game = components.next();
    let nested = components.next();
    match (entry, game, nested) {
        (Some(Component::Normal(entry)), Some(Component::Normal(game)), Some(_)) => {
            Ok(root.join(entry).join(game))
        }
        _ => Err(format!(
            "The recomp executable {} is not inside a <entry-id>/<game-id> build folder.",
            canonical.display()
        )),
    }
}

/// Delete a recomp `<entry-id>/<game-id>` build folder, confined to
/// `{appData}/recomp`.
///
/// A missing root or folder is a no-op. Any existing path outside the root, any
/// path that is not exactly two components below it, and the entry folder
/// itself are refused before anything is deleted.
///
/// # Errors
///
/// Returns the refusal message when the folder is outside the root or cannot be
/// resolved for a reason other than "not found".
pub fn remove_build_folder(app_data: &Path, install_path: &str) -> Result<(), String> {
    let root_path = app_data.join(RECOMP_DIR);
    let root = match std::fs::canonicalize(&root_path) {
        Ok(root) => root,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => {
            return Err(format!(
                "Could not resolve the recomp build root {}: {error}",
                root_path.display()
            ))
        }
    };
    let requested = Path::new(install_path.trim());
    let target = match std::fs::canonicalize(requested) {
        Ok(target) => target,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => {
            return Err(format!(
                "Could not resolve the recomp build folder {}: {error}",
                requested.display()
            ))
        }
    };
    let relative = target.strip_prefix(&root).map_err(|_| {
        format!(
            "Refusing to delete {} because it is outside the recomp build root {}.",
            target.display(),
            root.display()
        )
    })?;
    let components: Vec<Component<'_>> = relative.components().collect();
    if components.len() != 2
        || !components
            .iter()
            .all(|part| matches!(part, Component::Normal(_)))
    {
        return Err(format!(
            "Refusing to delete {}: it is not a <entry-id>/<game-id> folder under {}.",
            target.display(),
            root.display()
        ));
    }
    crate::paths::remove_installed_dir(&root, &target)
}

/// Remove a recomp build folder, then its install row and local side tables.
///
/// The folder goes first: a refused path returns before the row is touched, so
/// a row whose `install_path` points outside the build root stays intact.
///
/// # Errors
///
/// Returns the folder refusal, or a database error from the row cleanup.
pub fn uninstall_build(
    connection: &Connection,
    app_data: &Path,
    installed: &InstalledGame,
) -> Result<(), String> {
    remove_build_folder(app_data, &installed.install_path)?;
    db::remove_installed(connection, installed.game_id)?;
    db::remove_manifest(connection, installed.game_id)?;
    db::delete_save_paths(connection, installed.game_id)?;
    db::delete_save_detection(connection, installed.game_id)?;
    Ok(())
}

/// The title recorded for the install: the catalog title when the build folder
/// lives under `recomp/<entry-id>/`, otherwise the executable file stem.
fn install_title(app_data: &Path, out_dir: &Path, executable: &Path) -> String {
    let root = app_data.join(RECOMP_DIR);
    let root = std::fs::canonicalize(&root).unwrap_or(root);
    if let Ok(relative) = out_dir.strip_prefix(&root) {
        if let Some(component) = relative.components().next() {
            let entry_id = component.as_os_str().to_string_lossy();
            if let Some(entry) = crate::bridge::recomp::catalog()
                .entries
                .iter()
                .find(|entry| entry.id == entry_id)
            {
                return entry.title.clone();
            }
        }
    }
    executable
        .file_stem()
        .map(|name| name.to_string_lossy().trim().to_string())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "Recomp build".to_string())
}

/* ------------------------------- running --------------------------------- */

type LineSink = Arc<dyn Fn(OutputStream, &str) + Send + Sync + 'static>;

struct RunOutcome {
    exit_code: Option<i32>,
    cancelled: bool,
    timed_out: bool,
}

/// Run one argv, streaming every output line to `on_line`.
///
/// No shell is involved. `cancel` is polled while the child runs and kills its
/// process tree; `timeout` does the same after the deadline (used by the
/// `--version` probe). The reader threads are joined before returning, so every
/// line was handed to the sink exactly once.
fn run_argv(
    argv: &[String],
    cwd: Option<&Path>,
    cancel: Option<&AtomicBool>,
    timeout: Option<Duration>,
    on_line: impl Fn(OutputStream, &str) + Send + Sync + 'static,
) -> Result<RunOutcome, String> {
    let Some(program) = argv.first() else {
        return Err("The command is empty.".to_string());
    };
    let mut command = crate::process::command(program);
    command
        .args(&argv[1..])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(cwd) = cwd {
        command.current_dir(cwd);
    }
    let mut child = command
        .spawn()
        .map_err(|error| format!("Could not start {program}: {error}"))?;

    let sink: LineSink = Arc::new(on_line);
    let mut readers = Vec::new();
    if let Some(stdout) = child.stdout.take() {
        readers.push(spawn_reader(
            stdout,
            OutputStream::Stdout,
            Arc::clone(&sink),
        ));
    }
    if let Some(stderr) = child.stderr.take() {
        readers.push(spawn_reader(
            stderr,
            OutputStream::Stderr,
            Arc::clone(&sink),
        ));
    }

    let started = Instant::now();
    let mut cancelled = false;
    let mut timed_out = false;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) => {}
            Err(error) => {
                terminate(&mut child);
                for reader in readers {
                    let _ = reader.join();
                }
                return Err(format!("Could not wait for {program}: {error}"));
            }
        }
        if cancel.is_some_and(|flag| flag.load(Ordering::SeqCst)) {
            cancelled = true;
            terminate(&mut child);
            break None;
        }
        if timeout.is_some_and(|limit| started.elapsed() >= limit) {
            timed_out = true;
            terminate(&mut child);
            break None;
        }
        std::thread::sleep(CANCEL_POLL);
    };

    for reader in readers {
        let _ = reader.join();
    }

    Ok(RunOutcome {
        exit_code: status.and_then(|status| status.code()),
        cancelled,
        timed_out,
    })
}

/// Kill the builder and its descendants. A build spawns compilers, so the
/// whole tree is signalled, children first.
fn terminate(child: &mut std::process::Child) {
    let mut sampler = crate::process_tree::ProcessSampler::new();
    let _ = sampler.kill_tree(child.id());
    let _ = child.kill();
    let _ = child.wait();
}

fn spawn_reader(
    mut reader: impl Read + Send + 'static,
    stream: OutputStream,
    sink: LineSink,
) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        let mut buffer = [0u8; 8192];
        let mut pending: Vec<u8> = Vec::new();
        loop {
            match reader.read(&mut buffer) {
                Ok(0) | Err(_) => break,
                Ok(read) => {
                    pending.extend_from_slice(&buffer[..read]);
                    while let Some(position) = pending
                        .iter()
                        .position(|byte| *byte == b'\n' || *byte == b'\r')
                    {
                        let line: Vec<u8> = pending.drain(..=position).collect();
                        emit_line(stream, &sink, &line[..line.len().saturating_sub(1)]);
                    }
                }
            }
        }
        if !pending.is_empty() {
            emit_line(stream, &sink, &pending);
        }
    })
}

fn emit_line(stream: OutputStream, sink: &LineSink, bytes: &[u8]) {
    let text = String::from_utf8_lossy(bytes);
    let text = text.trim_end();
    if text.is_empty() {
        return;
    }
    let text: String = text.chars().take(MAX_EVENT_LINE).collect();
    sink(stream, &text);
}

/* ------------------------------ run registry ----------------------------- */

/// One run per entry: a check and a build cannot drive the same builder at the
/// same time, and `recomp_cancel` has a single target.
fn running() -> &'static Mutex<std::collections::HashMap<String, Arc<AtomicBool>>> {
    static RUNNING: OnceLock<Mutex<std::collections::HashMap<String, Arc<AtomicBool>>>> =
        OnceLock::new();
    RUNNING.get_or_init(|| Mutex::new(std::collections::HashMap::new()))
}

struct RunGuard {
    entry_id: String,
    cancel: Arc<AtomicBool>,
}

impl RunGuard {
    fn begin(entry_id: &str) -> Result<Self, String> {
        let mut runs = running()
            .lock()
            .map_err(|_| "The recomp run registry is unavailable; restart Ludex.".to_string())?;
        if runs.contains_key(entry_id) {
            return Err(format!(
                "A check or build is already running for {entry_id}."
            ));
        }
        let cancel = Arc::new(AtomicBool::new(false));
        runs.insert(entry_id.to_string(), Arc::clone(&cancel));
        Ok(Self {
            entry_id: entry_id.to_string(),
            cancel,
        })
    }

    fn token(&self) -> Arc<AtomicBool> {
        Arc::clone(&self.cancel)
    }
}

impl Drop for RunGuard {
    fn drop(&mut self) {
        if let Ok(mut runs) = running().lock() {
            runs.remove(&self.entry_id);
        }
    }
}

/* ------------------------------- commands -------------------------------- */

/// `recomp_tool_status(entryId)`.
///
/// Looks for the entry's detected builder in the configured path, then on
/// `PATH`, and probes `--version` when the binary answers.
#[tauri::command]
pub async fn recomp_tool_status(
    state: State<'_, AppState>,
    entry_id: String,
) -> Result<RecompToolStatus, String> {
    let entry = entry(&entry_id)?.clone();
    let configured = configured_tool_path(&state, &entry_id);
    tauri::async_runtime::spawn_blocking(move || {
        let found = find_tool(&entry.toolchain.detect, configured.as_deref());
        let version = found.as_deref().and_then(probe_version);
        Ok(RecompToolStatus {
            found: found.is_some(),
            path: found.as_deref().map(display_path),
            version,
        })
    })
    .await
    .map_err(|error| format!("The tool check task failed: {error}"))?
}

/// `recomp_check(entryId, dumpPath)`.
///
/// Runs the catalog check command with `{game}` set to the canonical dump path.
/// A missing dump or a missing builder is refused before spawning.
#[tauri::command]
pub async fn recomp_check(
    app: AppHandle,
    state: State<'_, AppState>,
    entry_id: String,
    dump_path: String,
) -> Result<RecompCheckResult, String> {
    let entry = entry(&entry_id)?.clone();
    if !is_cli(&entry) || entry.toolchain.check.is_empty() {
        return Err(format!("{} does not publish a check command.", entry.id));
    }
    let dump = canonical_dump(&dump_path)?;
    let configured = configured_tool_path(&state, &entry_id);
    let tool = tool_for(&entry, configured.as_deref())?;
    let vars = CommandVars {
        game: dump.clone(),
        profile: None,
        out: None,
    };
    let command = command_for(&entry, &tool, &entry.toolchain.check, &vars)?;
    let argv = command.argv();

    let guard = RunGuard::begin(&entry_id)?;
    let _ = app.emit(
        START_EVENT,
        RecompStartEvent {
            entry_id: entry.id.clone(),
            command: "check".to_string(),
            argv: argv.clone(),
            out_dir: None,
        },
    );
    let cancel = guard.token();
    let run_argv_copy = argv.clone();
    let cwd = dump.parent().map(Path::to_path_buf);
    let emit_app = app.clone();
    let emit_entry = entry.id.clone();
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        run_argv(
            &run_argv_copy,
            cwd.as_deref(),
            Some(&cancel),
            None,
            move |stream, line| {
                let _ = emit_app.emit(
                    OUTPUT_EVENT,
                    RecompOutputEvent {
                        entry_id: emit_entry.clone(),
                        command: "check".to_string(),
                        stream,
                        line: line.to_string(),
                    },
                );
            },
        )
    })
    .await
    .map_err(|error| format!("The recomp check task failed: {error}"))??;
    drop(guard);

    Ok(RecompCheckResult {
        exit_code: outcome.exit_code,
        ok: outcome.exit_code == Some(0) && !outcome.cancelled,
        cancelled: outcome.cancelled,
        argv,
    })
}

/// `recomp_build(entryId, dumpPath, outDir)`.
///
/// `outDir` is the `<game-id>` folder, relative to
/// `{appDataDir}/recomp/<entry-id>/` or absolute inside it; it is created when
/// missing. The declared free-space requirement is checked before the builder
/// starts, and `recomp_cancel` kills the child.
#[tauri::command]
pub async fn recomp_build(
    app: AppHandle,
    state: State<'_, AppState>,
    entry_id: String,
    dump_path: String,
    out_dir: String,
) -> Result<RecompBuildResult, String> {
    let entry = entry(&entry_id)?.clone();
    if !is_cli(&entry) || entry.toolchain.build.is_empty() {
        return Err(format!("{} does not publish a build command.", entry.id));
    }
    let dump = canonical_dump(&dump_path)?;
    let configured = configured_tool_path(&state, &entry_id);
    let tool = tool_for(&entry, configured.as_deref())?;
    let build_dir = resolve_build_dir(&state.app_data, &entry.id, &out_dir)?;

    let required =
        declared_disk_bytes(&entry.toolchain.requirements).unwrap_or(DEFAULT_BUILD_DISK_BYTES);
    ensure_disk_space(&crate::space::SystemCapacity, &build_dir, required)?;

    // Longshot's `build --profile <id|dir>` takes the game folder: the profile
    // directory and the output folder are the same `<game-id>` folder. `{out}`
    // is filled too, for entries that declare an `--out` argument instead.
    let vars = CommandVars {
        game: dump,
        profile: Some(build_dir.clone()),
        out: Some(build_dir.clone()),
    };
    let command = command_for(&entry, &tool, &entry.toolchain.build, &vars)?;
    let argv = command.argv();
    let build_dir_text = display_path(&build_dir);

    let guard = RunGuard::begin(&entry_id)?;
    let _ = app.emit(
        START_EVENT,
        RecompStartEvent {
            entry_id: entry.id.clone(),
            command: "build".to_string(),
            argv: argv.clone(),
            out_dir: Some(build_dir_text.clone()),
        },
    );
    let cancel = guard.token();
    let run_argv_copy = argv.clone();
    let run_cwd = build_dir.clone();
    let emit_app = app.clone();
    let emit_entry = entry.id.clone();
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        run_argv(
            &run_argv_copy,
            Some(&run_cwd),
            Some(&cancel),
            None,
            move |stream, line| {
                let _ = emit_app.emit(
                    OUTPUT_EVENT,
                    RecompOutputEvent {
                        entry_id: emit_entry.clone(),
                        command: "build".to_string(),
                        stream,
                        line: line.to_string(),
                    },
                );
            },
        )
    })
    .await
    .map_err(|error| format!("The recomp build task failed: {error}"))??;
    drop(guard);

    Ok(RecompBuildResult {
        exit_code: outcome.exit_code,
        ok: outcome.exit_code == Some(0) && !outcome.cancelled,
        cancelled: outcome.cancelled,
        argv,
        out_dir: build_dir_text,
    })
}

/// `recomp_cancel(entryId)`.
///
/// Asks the running check/build for this entry to stop. Returns false when
/// nothing is running; the child is killed by the run loop.
#[tauri::command]
pub fn recomp_cancel(entry_id: String) -> bool {
    let Ok(runs) = running().lock() else {
        return false;
    };
    let Some(cancel) = runs.get(&entry_id) else {
        return false;
    };
    cancel.store(true, Ordering::SeqCst);
    true
}

/// `recomp_register(gameId, outDir, executable)`.
///
/// Records the built port as a desktop install with `source = 'recomp'` and
/// `versionId = 0`. The executable must be a file inside `outDir`; an existing
/// install row for the game is never overwritten.
#[tauri::command]
pub fn recomp_register(
    state: State<'_, AppState>,
    game_id: i64,
    out_dir: String,
    executable: String,
) -> Result<InstalledGame, String> {
    let build_dir = std::fs::canonicalize(out_dir.trim()).map_err(|error| {
        format!(
            "The build folder {} could not be read: {error}",
            out_dir.trim()
        )
    })?;
    if !build_dir.is_dir() {
        return Err(format!(
            "The build folder {} is not a folder.",
            build_dir.display()
        ));
    }
    let executable = resolve_registered_executable(&build_dir, &executable)?;
    let build_dir_text = display_path(&build_dir);
    let executable_text = display_path(&executable);
    let game = InstalledGame {
        game_id,
        version_id: 0,
        title: install_title(&state.app_data, &build_dir, &executable),
        version: None,
        install_path: build_dir_text.clone(),
        executable: Some(executable_text.clone()),
        size_bytes: 0,
        installed_at: now_rfc3339(),
        last_launched_at: None,
        archive_hash: None,
        install_root: Some(build_dir_text),
        source: db::SOURCE_RECOMP.to_string(),
        launch_uri: Some(executable_text),
    };

    let connection = state
        .db
        .lock()
        .map_err(|_| "The local database is unavailable; restart Ludex.".to_string())?;
    db::insert_recomp_install(&connection, &game)?;
    Ok(game)
}

/* -------------------------------- helpers -------------------------------- */

/// Resolve a builder, or explain the configured-path/PATH search.
fn tool_for(
    entry: &crate::bridge::recomp::RecompEntry,
    configured: Option<&Path>,
) -> Result<PathBuf, String> {
    if entry.toolchain.detect.is_empty() {
        return Err(format!(
            "{} does not declare which builder to detect.",
            entry.id
        ));
    }
    find_tool(&entry.toolchain.detect, configured).ok_or_else(|| {
        format!(
            "{} was not found in the configured path or on PATH. Install it and retry, or set its path for this entry in Settings.",
            entry.toolchain.detect.join(", ")
        )
    })
}

fn display_path(path: &Path) -> String {
    crate::paths::normalize_native_path(path)
        .to_string_lossy()
        .to_string()
}

fn normalized(path: &Path) -> PathBuf {
    let canonical = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    crate::paths::normalize_native_path(&canonical)
}

#[cfg(windows)]
fn tool_candidates(directory: &Path, name: &str) -> Vec<PathBuf> {
    let mut candidates = vec![directory.join(name)];
    if !name.to_ascii_lowercase().ends_with(".exe") {
        candidates.push(directory.join(format!("{name}.exe")));
    }
    candidates
}

#[cfg(not(windows))]
fn tool_candidates(directory: &Path, name: &str) -> Vec<PathBuf> {
    vec![directory.join(name)]
}

#[cfg(unix)]
fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    path.is_file()
        && path
            .metadata()
            .map(|metadata| metadata.permissions().mode() & 0o111 != 0)
            .unwrap_or(false)
}

#[cfg(not(unix))]
fn is_executable(path: &Path) -> bool {
    path.is_file()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicBool;

    fn vars(game: &str) -> CommandVars {
        CommandVars {
            game: PathBuf::from(game),
            profile: None,
            out: None,
        }
    }

    #[test]
    fn placeholders_are_substituted_per_argument() {
        let vars = CommandVars {
            game: PathBuf::from("/dumps/a b;$(touch pwned).nup"),
            profile: Some(PathBuf::from("/data/recomp/longshot-oot-switch2/42")),
            out: Some(PathBuf::from("/data/recomp/longshot-oot-switch2/42")),
        };
        let tokens: Vec<String> = [
            "{game}",
            "--profile",
            "{profile}",
            "--out",
            "{out}",
            "literal",
        ]
        .into_iter()
        .map(str::to_string)
        .collect();
        assert_eq!(
            substitute(&tokens, &vars).unwrap(),
            [
                "/dumps/a b;$(touch pwned).nup",
                "--profile",
                "/data/recomp/longshot-oot-switch2/42",
                "--out",
                "/data/recomp/longshot-oot-switch2/42",
                "literal",
            ]
        );
    }

    #[test]
    fn a_placeholder_without_a_value_is_refused() {
        let tokens = vec!["--profile".to_string(), "{profile}".to_string()];
        let error = substitute(&tokens, &vars("/dumps/game.nup")).unwrap_err();
        assert!(error.contains("{profile}"), "{error}");

        let tokens = vec!["--out".to_string(), "{out}".to_string()];
        let error = substitute(&tokens, &vars("/dumps/game.nup")).unwrap_err();
        assert!(error.contains("{out}"), "{error}");
    }

    #[test]
    fn the_longshot_check_argv_is_exact() {
        let entry = entry("longshot-oot-switch2").unwrap();
        let tool = Path::new("/opt/longshot/longshot-builder");
        let command =
            command_for(entry, tool, &entry.toolchain.check, &vars("/dumps/OoT.nup")).unwrap();
        assert_eq!(
            command.argv(),
            [
                "/opt/longshot/longshot-builder",
                "check",
                "--game",
                "/dumps/OoT.nup",
            ]
        );
    }

    #[test]
    fn the_longshot_build_argv_is_exact() {
        let entry = entry("longshot-oot-switch2").unwrap();
        let tool = Path::new("/opt/longshot/longshot-builder");
        let out = PathBuf::from("/data/recomp/longshot-oot-switch2/42");
        let vars = CommandVars {
            game: PathBuf::from("/dumps/OoT.nup"),
            profile: Some(out.clone()),
            out: Some(out),
        };
        let command = command_for(entry, tool, &entry.toolchain.build, &vars).unwrap();
        assert_eq!(
            command.argv(),
            [
                "/opt/longshot/longshot-builder",
                "build",
                "--profile",
                "/data/recomp/longshot-oot-switch2/42",
                "--game",
                "/dumps/OoT.nup",
            ]
        );
    }

    fn recomp_row(game_id: i64, install_path: &str) -> InstalledGame {
        InstalledGame {
            game_id,
            version_id: 0,
            title: "The Legend of Zelda: Ocarina of Time (Switch 2)".to_string(),
            version: None,
            install_path: install_path.to_string(),
            executable: Some(format!("{install_path}/longshot")),
            size_bytes: 0,
            installed_at: now_rfc3339(),
            last_launched_at: None,
            archive_hash: None,
            install_root: Some(install_path.to_string()),
            source: db::SOURCE_RECOMP.to_string(),
            launch_uri: Some(format!("{install_path}/longshot")),
        }
    }

    #[test]
    fn a_recomp_build_folder_is_only_removed_inside_the_root() {
        let root = std::env::temp_dir().join(format!(
            "ludex-recomp-uninstall-{}",
            crate::util::short_id(&uuid::Uuid::new_v4().to_string())
        ));
        let entry = root.join(RECOMP_DIR).join("longshot-oot-switch2");
        let game = entry.join("42");
        std::fs::create_dir_all(&game).unwrap();
        std::fs::write(game.join("longshot"), b"binary").unwrap();

        remove_build_folder(&root, &game.to_string_lossy()).unwrap();
        assert!(!game.exists(), "the <game-id> folder is removed");
        assert!(entry.exists(), "the entry folder is kept");

        let outside = root.join("elsewhere");
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("longshot"), b"binary").unwrap();
        let error = remove_build_folder(&root, &outside.to_string_lossy()).unwrap_err();
        assert!(error.contains("outside the recomp build root"), "{error}");
        assert!(outside.exists(), "nothing outside the root is deleted");

        let error = remove_build_folder(&root, &entry.to_string_lossy()).unwrap_err();
        assert!(error.contains("<entry-id>/<game-id>"), "{error}");
        assert!(entry.exists(), "the shared entry folder is never deleted");

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_refused_uninstall_leaves_the_install_row_intact() {
        let root = std::env::temp_dir().join(format!(
            "ludex-recomp-uninstall-row-{}",
            crate::util::short_id(&uuid::Uuid::new_v4().to_string())
        ));
        std::fs::create_dir_all(root.join(RECOMP_DIR)).unwrap();
        let outside = root.join("elsewhere");
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("longshot"), b"binary").unwrap();

        let connection = db::open_in_memory_for_tests();
        let refused = recomp_row(7, &outside.to_string_lossy());
        db::insert_recomp_install(&connection, &refused).unwrap();
        let error = uninstall_build(&connection, &root, &refused).unwrap_err();
        assert!(error.contains("outside the recomp build root"), "{error}");
        assert!(db::get_installed(&connection, 7).unwrap().is_some());
        assert!(outside.exists());

        let inside = root.join(RECOMP_DIR).join("longshot-oot-switch2").join("8");
        std::fs::create_dir_all(&inside).unwrap();
        std::fs::write(inside.join("longshot"), b"binary").unwrap();
        let accepted = recomp_row(8, &inside.to_string_lossy());
        db::insert_recomp_install(&connection, &accepted).unwrap();
        uninstall_build(&connection, &root, &accepted).unwrap();
        assert!(!inside.exists());
        assert!(db::get_installed(&connection, 8).unwrap().is_none());

        let _ = std::fs::remove_dir_all(&root);
    }

    struct FakeCapacity(Option<u64>);

    impl crate::space::Capacity for FakeCapacity {
        fn free_bytes(&self, _path: &Path) -> Option<u64> {
            self.0
        }
    }

    #[test]
    fn a_build_below_the_declared_free_space_is_refused() {
        let required = 5 * GIB;
        let error =
            ensure_disk_space(&FakeCapacity(Some(GIB)), Path::new("/tmp"), required).unwrap_err();
        assert!(error.contains("free space"), "{error}");
        assert_eq!(
            ensure_disk_space(&FakeCapacity(Some(10 * GIB)), Path::new("/tmp"), required).unwrap(),
            10 * GIB
        );
        assert!(ensure_disk_space(&FakeCapacity(None), Path::new("/tmp"), required).is_err());
    }

    #[test]
    fn a_missing_dump_is_refused() {
        let error = canonical_dump("").unwrap_err();
        assert!(error.contains("dump file"), "{error}");

        let missing = std::env::temp_dir().join(format!(
            "ludex-recomp-missing-{}",
            crate::util::short_id(&uuid::Uuid::new_v4().to_string())
        ));
        let error = canonical_dump(&missing.to_string_lossy()).unwrap_err();
        assert!(error.contains("could not be read"), "{error}");
    }

    #[test]
    fn the_declared_disk_requirement_is_read_from_the_entry() {
        let requirements: Vec<String> = [
            "Vulkan 1.3",
            "16 GB RAM",
            "~5 GB free disk",
            "x86-64-v3 CPU",
        ]
        .into_iter()
        .map(str::to_string)
        .collect();
        assert_eq!(declared_disk_bytes(&requirements), Some(5 * GIB));

        let entry = entry("longshot-oot-switch2").unwrap();
        assert_eq!(
            declared_disk_bytes(&entry.toolchain.requirements),
            Some(5 * GIB)
        );
    }

    #[cfg(unix)]
    mod fixture {
        use super::*;
        use std::os::unix::fs::PermissionsExt;

        /// A temp tree removed on drop.
        pub struct TempTree(pub PathBuf);

        impl TempTree {
            pub fn new(label: &str) -> Self {
                let path = std::env::temp_dir().join(format!(
                    "ludex-recomp-{label}-{}",
                    crate::util::short_id(&uuid::Uuid::new_v4().to_string())
                ));
                std::fs::create_dir_all(&path).unwrap();
                Self(path)
            }
        }

        impl Drop for TempTree {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.0);
            }
        }

        /// Copy the fake builder fixture into `root/bin` and make it executable.
        pub fn fake_builder(root: &Path) -> PathBuf {
            let bin = root.join("bin");
            std::fs::create_dir_all(&bin).unwrap();
            let target = bin.join("longshot-builder");
            let source =
                Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/longshot-builder.sh");
            std::fs::copy(source, &target).unwrap();
            let mut permissions = std::fs::metadata(&target).unwrap().permissions();
            permissions.set_mode(0o755);
            std::fs::set_permissions(&target, permissions).unwrap();
            target
        }

        #[test]
        fn the_fake_builder_streams_the_check_argv_and_exit_code() {
            let root = TempTree::new("check");
            let tool = fake_builder(&root.0);
            let dump = root.0.join("game.nup");
            std::fs::write(&dump, b"dump").unwrap();
            let dump = canonical_dump(&dump.to_string_lossy()).unwrap();
            let entry = entry("longshot-oot-switch2").unwrap();
            let command = command_for(
                entry,
                &tool,
                &entry.toolchain.check,
                &CommandVars {
                    game: dump.clone(),
                    profile: None,
                    out: None,
                },
            )
            .unwrap();

            let lines: Arc<Mutex<Vec<(OutputStream, String)>>> = Arc::new(Mutex::new(Vec::new()));
            let sink_lines = Arc::clone(&lines);
            let outcome = run_argv(
                &command.argv(),
                Some(&root.0),
                None,
                None,
                move |stream, line| {
                    sink_lines.lock().unwrap().push((stream, line.to_string()));
                },
            )
            .unwrap();

            assert_eq!(outcome.exit_code, Some(0));
            assert!(!outcome.cancelled);
            let lines = lines.lock().unwrap();
            let stdout: Vec<&str> = lines
                .iter()
                .filter(|(stream, _)| *stream == OutputStream::Stdout)
                .map(|(_, line)| line.as_str())
                .collect();
            assert_eq!(
                stdout,
                [
                    "check".to_string(),
                    "--game".to_string(),
                    dump.to_string_lossy().to_string(),
                ]
            );
            assert!(lines
                .iter()
                .any(|(stream, line)| *stream == OutputStream::Stderr
                    && line.contains("fake builder diagnostic")));
        }

        #[test]
        fn a_rejected_dump_exits_one() {
            let root = TempTree::new("rejected");
            let tool = fake_builder(&root.0);
            let dump = root.0.join("rejected.nup");
            std::fs::write(&dump, b"dump").unwrap();
            let dump = canonical_dump(&dump.to_string_lossy()).unwrap();
            let entry = entry("longshot-oot-switch2").unwrap();
            let command = command_for(
                entry,
                &tool,
                &entry.toolchain.check,
                &CommandVars {
                    game: dump,
                    profile: None,
                    out: None,
                },
            )
            .unwrap();

            let outcome = run_argv(&command.argv(), None, None, None, |_, _| {}).unwrap();
            assert_eq!(outcome.exit_code, Some(1));
        }

        #[test]
        fn the_configured_folder_wins_over_path() {
            let root = TempTree::new("configured");
            let tool = fake_builder(&root.0);
            let found = find_tool(
                &["longshot-builder".to_string()],
                Some(tool.parent().unwrap()),
            )
            .expect("the configured folder holds the fake builder");
            assert_eq!(found, normalized(&tool));

            let absent = format!(
                "ludex-absent-builder-{}",
                crate::util::short_id(&uuid::Uuid::new_v4().to_string())
            );
            assert!(find_tool(&[absent], Some(&root.0)).is_none());
        }

        #[test]
        fn the_version_probe_runs_the_tool_with_dash_dash_version() {
            let root = TempTree::new("version");
            let tool = fake_builder(&root.0);
            assert_eq!(probe_version(&tool).as_deref(), Some("--version"));
        }

        #[test]
        fn cancellation_kills_the_child() {
            let root = TempTree::new("cancel");
            let tool = fake_builder(&root.0);
            let argv = vec![tool.to_string_lossy().to_string(), "sleep".to_string()];
            let cancel = Arc::new(AtomicBool::new(false));
            let flag = Arc::clone(&cancel);
            let started = Instant::now();
            let handle =
                std::thread::spawn(move || run_argv(&argv, None, Some(&flag), None, |_, _| {}));
            std::thread::sleep(Duration::from_millis(300));
            cancel.store(true, Ordering::SeqCst);
            let outcome = handle.join().unwrap().unwrap();
            assert!(outcome.cancelled);
            assert_eq!(outcome.exit_code, None);
            assert!(started.elapsed() < Duration::from_secs(10));
        }
    }

    #[test]
    fn the_build_folder_is_confined_to_the_entry_root() {
        let root = std::env::temp_dir().join(format!(
            "ludex-recomp-confine-{}",
            crate::util::short_id(&uuid::Uuid::new_v4().to_string())
        ));
        std::fs::create_dir_all(&root).unwrap();

        let entry_root = root.join(RECOMP_DIR).join("longshot-oot-switch2");
        let resolved = resolve_build_dir(&root, "longshot-oot-switch2", "42").unwrap();
        assert_eq!(
            resolved,
            std::fs::canonicalize(&entry_root).unwrap().join("42")
        );
        assert!(resolved.is_dir());

        let inside = entry_root.join("7");
        let absolute_inside =
            resolve_build_dir(&root, "longshot-oot-switch2", &inside.to_string_lossy()).unwrap();
        assert_eq!(absolute_inside, std::fs::canonicalize(&inside).unwrap());

        let outside = root.join("elsewhere");
        std::fs::create_dir_all(&outside).unwrap();
        let error = resolve_build_dir(&root, "longshot-oot-switch2", &outside.to_string_lossy())
            .unwrap_err();
        assert!(error.contains("must stay under"), "{error}");

        let error = resolve_build_dir(&root, "longshot-oot-switch2", "../escape").unwrap_err();
        assert!(error.contains("'..'"), "{error}");

        let error = resolve_build_dir(&root, "longshot-oot-switch2", "").unwrap_err();
        assert!(error.contains("game folder"), "{error}");

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_registered_executable_must_be_inside_the_build_folder() {
        let root = std::env::temp_dir().join(format!(
            "ludex-recomp-exec-{}",
            crate::util::short_id(&uuid::Uuid::new_v4().to_string())
        ));
        let build = root.join("build");
        std::fs::create_dir_all(&build).unwrap();
        let inside = build.join("longshot");
        std::fs::write(&inside, b"binary").unwrap();
        let outside = root.join("outside");
        std::fs::write(&outside, b"binary").unwrap();

        assert_eq!(
            resolve_registered_executable(&build, &inside.to_string_lossy()).unwrap(),
            normalized(&inside)
        );
        assert_eq!(
            resolve_registered_executable(&build, "longshot").unwrap(),
            normalized(&inside)
        );
        let error = resolve_registered_executable(&build, &outside.to_string_lossy()).unwrap_err();
        assert!(error.contains("inside the build folder"), "{error}");
        let error = resolve_registered_executable(&build, "../outside").unwrap_err();
        assert!(error.contains("'..'"), "{error}");
        let error = resolve_registered_executable(&build, &build.to_string_lossy()).unwrap_err();
        assert!(error.contains("not a file"), "{error}");

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn registration_refuses_an_existing_install_row() {
        let connection = db::open_in_memory_for_tests();
        let game = InstalledGame {
            game_id: 42,
            version_id: 0,
            title: "The Legend of Zelda: Ocarina of Time (Switch 2)".to_string(),
            version: None,
            install_path: "/tmp/out".to_string(),
            executable: Some("/tmp/out/longshot".to_string()),
            size_bytes: 0,
            installed_at: now_rfc3339(),
            last_launched_at: None,
            archive_hash: None,
            install_root: Some("/tmp/out".to_string()),
            source: db::SOURCE_RECOMP.to_string(),
            launch_uri: Some("/tmp/out/longshot".to_string()),
        };
        db::insert_recomp_install(&connection, &game).unwrap();
        let stored = db::get_installed(&connection, 42).unwrap().unwrap();
        assert_eq!(stored.source, db::SOURCE_RECOMP);
        assert_eq!(stored.version_id, 0);
        assert_eq!(stored.launch_uri.as_deref(), Some("/tmp/out/longshot"));

        let error = db::insert_recomp_install(&connection, &game).unwrap_err();
        assert!(error.contains("already has an install"), "{error}");
    }
}
