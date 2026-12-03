//! Which kind of Linux install is running (#312).
//!
//! The Tauri updater decides how to install from a value compiled into the
//! binary at bundle time: a build produced for the `.rpm` bundle keeps calling
//! `rpm` even when the file was hand-placed in `/opt/ludex` on a machine with
//! no `rpm` at all. The plugin then reports its generic
//! "Failed to install package" and nothing explains why.
//!
//! This module answers the question at *update time*, from the running system:
//!
//! - the executable — or the AppImage it runs from — belongs to a `dpkg`,
//!   `rpm` or `pacman` package: the package manager owns the file. This wins
//!   even when `$APPIMAGE` is set (the AUR `ludex-bin` ships its AppImage under
//!   `/opt`), so a root-owned file is never handed to the AppImage replace. The
//!   package, the upgrade command and (for a `pacman` package, usually from the
//!   AUR) the helper form are named in the UI and in the error.
//! - `$APPIMAGE` set and no package owns it: the file the updater must replace
//!   is the AppImage in the mount's environment; the plugin already handles it.
//! - a non-writable file under `/opt`, `/usr` or `/usr/local` that no package
//!   owns (a hand-extracted PKGBUILD, a manual copy): a *system* install. The
//!   updater keeps the verified download and asks for the exact `sudo install`
//!   command instead of attempting a replace it cannot do.
//! - anything else (a bare ELF in a writable folder, a hand-extracted rpm/deb
//!   payload): a *portable* install. Ludex replaces the executable itself,
//!   atomically, and says exactly what blocked it when the folder is not
//!   writable.
//!
//! `install.sh`'s record (`~/.local/share/ludex/install.json`) is used to
//! resolve the real file behind a wrapper or a symlink; it never overrides the
//! package database, and a stale record from another prefix is ignored.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

/// Package manager that owns a system install.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PackageManager {
    Dpkg,
    Rpm,
    Pacman,
}

impl PackageManager {
    /// Short name used in logs and messages.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Dpkg => "dpkg",
            Self::Rpm => "rpm",
            Self::Pacman => "pacman",
        }
    }

    /// Command a user can run to upgrade the package themselves.
    #[must_use]
    pub fn upgrade_command(self, package: &str) -> String {
        match self {
            Self::Dpkg => format!("sudo apt install --only-upgrade {package}"),
            Self::Rpm => format!("sudo dnf upgrade {package}"),
            Self::Pacman => format!("sudo pacman -Syu {package}"),
        }
    }

    /// Other commands that upgrade the same package.
    ///
    /// `ludex-bin` lives on the AUR, which `pacman` alone cannot install from:
    /// the helper form is what most Arch users actually run.
    #[must_use]
    pub fn alternate_commands(self, package: &str) -> Vec<String> {
        match self {
            Self::Dpkg | Self::Rpm => Vec::new(),
            Self::Pacman => vec![
                format!("yay -Syu {package}"),
                format!("paru -Syu {package}"),
            ],
        }
    }
}

/// A package that owns the running executable.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PackageOwner {
    pub manager: PackageManager,
    pub package: String,
}

impl PackageOwner {
    /// Sentence appended to an updater failure: names the package, the manager
    /// and the command that actually upgrades it.
    #[must_use]
    pub fn hint(&self) -> String {
        let mut commands = format!("`{}`", self.manager.upgrade_command(&self.package));
        let alternates = self.manager.alternate_commands(&self.package);
        if !alternates.is_empty() {
            let list: Vec<String> = alternates
                .iter()
                .map(|command| format!("`{command}`"))
                .collect();
            commands.push_str(&format!(" (or {} from the AUR)", list.join(" / ")));
        }
        format!(
            "This Ludex belongs to the {} package {}, so the update has to go through it: run {commands}, then start Ludex again.",
            self.manager.as_str(),
            self.package
        )
    }
}

/// How the running Ludex is installed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum InstallKind {
    /// Running from an AppImage (`$APPIMAGE`).
    AppImage { image: PathBuf },
    /// The executable belongs to a dpkg/rpm/pacman package.
    PackageManaged { owner: PackageOwner, exe: PathBuf },
    /// A non-writable file under `/opt`, `/usr` or `/usr/local` that no package
    /// owns: Ludex must not replace it, and asks for `sudo install` instead.
    System { target: PathBuf },
    /// A plain executable Ludex can replace itself.
    Portable { target: PathBuf },
    /// Windows NSIS/MSI or a macOS bundle: the plugin installs it.
    Bundled,
}

impl InstallKind {
    /// Stable label for logs and the update attempt summary.
    #[must_use]
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::AppImage { .. } => "appimage",
            Self::PackageManaged { owner, .. } => owner.manager.as_str(),
            Self::System { .. } => "system",
            Self::Portable { .. } => "portable",
            Self::Bundled => "bundled",
        }
    }
}

/// Directories whose contents belong to the system, not to the account that
/// runs Ludex. A file there is only replaceable with elevation.
pub const SYSTEM_DIRS: [&str; 3] = ["/opt", "/usr", "/usr/local"];

/// True when `path` lives under a system directory.
#[must_use]
pub fn is_system_prefix(path: &Path) -> bool {
    SYSTEM_DIRS.iter().any(|prefix| path.starts_with(prefix))
}

/// Everything detection reads, split out so it can be tested without the
/// machine it runs on.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct InstallFacts {
    /// `$APPIMAGE`, when set and non-empty.
    pub appimage: Option<PathBuf>,
    /// The running executable, symlinks already resolved.
    pub exe: Option<PathBuf>,
    /// Package that owns the executable, from `dpkg-query`/`rpm`/`pacman`.
    pub owner: Option<PackageOwner>,
    /// Whether the folder holding the executable accepted a probe file.
    /// `Some` only for a `/opt`, `/usr` or `/usr/local` executable that no
    /// package owns, so detection never probes a user-writable folder.
    pub dir_writable: Option<bool>,
    /// `install.sh`'s record, when it exists and parses.
    pub record: Option<InstallRecord>,
}

/// `~/.local/share/ludex/install.json`, written by `install.sh`.
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallRecord {
    #[serde(default)]
    pub version: Option<String>,
    #[serde(default)]
    pub channel: Option<String>,
    /// `appimage` or `deb`.
    #[serde(default)]
    pub method: Option<String>,
    /// Install prefix (`/opt/ludex` with `--dir`).
    #[serde(default)]
    pub prefix: Option<String>,
    /// Every file the installer wrote.
    #[serde(default)]
    pub files: Vec<String>,
}

impl InstallRecord {
    /// The executable among the recorded files.
    #[must_use]
    pub fn binary(&self) -> Option<&Path> {
        self.files.iter().map(Path::new).find(|path| {
            path.file_name()
                .and_then(OsStr::to_str)
                .is_some_and(|name| name == "ludex" || name.ends_with(".AppImage"))
        })
    }

    /// True when the record covers `exe`, either by listing it or because it
    /// lives under the recorded prefix.
    #[must_use]
    pub fn owns(&self, exe: &Path) -> bool {
        if self
            .files
            .iter()
            .any(|file| same_file(Path::new(file), exe))
        {
            return true;
        }
        self.prefix
            .as_deref()
            .filter(|prefix| !prefix.is_empty())
            .is_some_and(|prefix| exe.starts_with(prefix))
    }
}

/// Decide the install kind from what was observed.
///
/// Precedence: a package that owns the executable (or the AppImage it runs
/// from), then a bare AppImage, then a system-owned file nobody can write, then
/// the portable fast path.
///
/// `None` means the running executable could not be determined; the caller
/// keeps the plugin path, which reports its own error.
#[must_use]
pub fn detect_kind(facts: &InstallFacts) -> Option<InstallKind> {
    if let Some(owner) = &facts.owner {
        // The package database wins even over `$APPIMAGE`: the AUR `ludex-bin`
        // ships the AppImage under `/opt`, so replacing it would fail on a
        // root-owned file the package manager is supposed to update.
        let file = facts.appimage.as_ref().or(facts.exe.as_ref())?;
        return Some(InstallKind::PackageManaged {
            owner: owner.clone(),
            exe: file.clone(),
        });
    }
    if let Some(image) = facts
        .appimage
        .as_ref()
        .filter(|path| !path.as_os_str().is_empty())
    {
        return Some(InstallKind::AppImage {
            image: image.clone(),
        });
    }
    let exe = facts.exe.as_ref()?;
    if facts.dir_writable == Some(false) && is_system_prefix(exe) {
        return Some(InstallKind::System {
            target: exe.clone(),
        });
    }
    Some(InstallKind::Portable {
        target: portable_target(exe, facts.record.as_ref()),
    })
}

/// File a portable update replaces: the recorded binary when the record owns
/// the running executable, the executable itself otherwise.
#[must_use]
pub fn portable_target(exe: &Path, record: Option<&InstallRecord>) -> PathBuf {
    let Some(record) = record.filter(|record| record.owns(exe)) else {
        return exe.to_path_buf();
    };
    match record.binary() {
        Some(binary) if same_file(binary, exe) => binary.to_path_buf(),
        _ => exe.to_path_buf(),
    }
}

/// `install.sh`'s record path from the XDG variables.
#[must_use]
pub fn record_path_from(xdg_data_home: Option<&OsStr>, home: Option<&OsStr>) -> Option<PathBuf> {
    let base = xdg_data_home
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            home.filter(|value| !value.is_empty())
                .map(|home| PathBuf::from(home).join(".local").join("share"))
        })?;
    Some(base.join("ludex").join("install.json"))
}

/// Record path of this session.
#[must_use]
pub fn record_path() -> Option<PathBuf> {
    record_path_from(
        std::env::var_os("XDG_DATA_HOME").as_deref(),
        std::env::var_os("HOME").as_deref(),
    )
}

/// Read and parse an install record. A missing or malformed file is `None`:
/// the record is a hint, never a requirement.
#[must_use]
pub fn read_record(path: &Path) -> Option<InstallRecord> {
    let text = std::fs::read_to_string(path).ok()?;
    serde_json::from_str(&text).ok()
}

/// Observe the running machine.
#[must_use]
pub fn probe() -> InstallFacts {
    let appimage = std::env::var_os("APPIMAGE")
        .filter(|value| !value.is_empty())
        .map(PathBuf::from);
    let exe = std::env::current_exe().ok().map(|path| {
        // `/usr/bin/ludex` is usually a symlink into `/opt/ludex`; the updater
        // must replace the file at the end of the link, not the link.
        let resolved = std::fs::canonicalize(&path).unwrap_or(path);
        crate::paths::normalize_native_path(&resolved)
    });
    let record = record_path().as_deref().and_then(read_record);
    #[cfg(target_os = "linux")]
    let (owner, dir_writable) = {
        // A package can ship the AppImage itself (the AUR `ludex-bin` does).
        // `$APPIMAGE` is the packaged file while `current_exe()` is the
        // extracted binary, so the database is asked about the real AppImage
        // path; a plain install is asked about the executable.
        let owner = match appimage.as_deref() {
            Some(image) => {
                let image = std::fs::canonicalize(image).unwrap_or_else(|_| image.to_path_buf());
                package_owner(&image)
            }
            None => exe.as_deref().and_then(package_owner),
        };
        // Only a system folder is probed, and only when no package owns the
        // file and no AppImage runs: both win over the system heuristic.
        let dir_writable = if owner.is_none() && appimage.is_none() {
            exe.as_deref()
                .filter(|path| is_system_prefix(path))
                .and_then(|path| path.parent())
                .map(probe_dir_writable)
        } else {
            None
        };
        (owner, dir_writable)
    };
    #[cfg(not(target_os = "linux"))]
    let (owner, dir_writable) = (None, None);
    InstallFacts {
        appimage,
        exe,
        owner,
        dir_writable,
        record,
    }
}

/// Whether a probe file can be created in `dir`, removed immediately.
///
/// This is the same test the portable replace performs before writing, answered
/// early so a root-owned `/opt/ludex` is classified as a system install instead
/// of being handed to a replace that cannot work.
#[cfg(target_os = "linux")]
fn probe_dir_writable(dir: &Path) -> bool {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.subsec_nanos())
        .unwrap_or(0);
    let probe = dir.join(format!(".ludex-write-probe-{}-{nanos}", std::process::id()));
    match std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe)
    {
        Ok(file) => {
            drop(file);
            let _ = std::fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

/// Detect the install kind on this machine.
///
/// `Bundled` is the fallback: when the running executable cannot be read, the
/// plugin's own install flow (and its error) is still better than doing
/// nothing.
#[must_use]
pub fn detect() -> InstallKind {
    #[cfg(not(target_os = "linux"))]
    {
        InstallKind::Bundled
    }
    #[cfg(target_os = "linux")]
    {
        let facts = probe();
        let kind = detect_kind(&facts);
        tracing::info!(
            kind = kind.as_ref().map_or("unknown", InstallKind::as_str),
            appimage = facts
                .appimage
                .as_deref()
                .map(|path| path.display().to_string())
                .unwrap_or_default(),
            exe = facts
                .exe
                .as_deref()
                .map(|path| path.display().to_string())
                .unwrap_or_default(),
            package = facts
                .owner
                .as_ref()
                .map(|owner| owner.package.as_str())
                .unwrap_or("none"),
            writable = facts
                .dir_writable
                .map(|value| if value { "yes" } else { "no" })
                .unwrap_or("n/a"),
            record = facts
                .record
                .as_ref()
                .map(|record| record.method.as_deref().unwrap_or("unknown"))
                .unwrap_or("none"),
            "install kind detected"
        );
        kind.unwrap_or(InstallKind::Bundled)
    }
}

/// Package that owns `exe`, asked from the package database (Linux only).
#[cfg(target_os = "linux")]
#[must_use]
pub fn package_owner(exe: &Path) -> Option<PackageOwner> {
    query_dpkg(exe)
        .or_else(|| query_rpm(exe))
        .or_else(|| query_pacman(exe))
}

#[cfg(target_os = "linux")]
fn query_dpkg(exe: &Path) -> Option<PackageOwner> {
    let output = std::process::Command::new("dpkg-query")
        .arg("-S")
        .arg(exe)
        .output()
        .or_else(|_| {
            std::process::Command::new("dpkg")
                .arg("-S")
                .arg(exe)
                .output()
        })
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let expected = exe.to_string_lossy();
    text.lines().find_map(|line| {
        // "ludex: /usr/bin/ludex" or "ludex, ludex-bin: /opt/ludex/ludex".
        let (packages, path) = line.split_once(": ")?;
        if path.trim() != expected {
            return None;
        }
        let package = packages.split(',').next()?.trim();
        if package.is_empty() || package.starts_with("diversion") {
            return None;
        }
        Some(PackageOwner {
            manager: PackageManager::Dpkg,
            package: package.to_string(),
        })
    })
}

#[cfg(target_os = "linux")]
fn query_rpm(exe: &Path) -> Option<PackageOwner> {
    let output = std::process::Command::new("rpm")
        .arg("-qf")
        .arg(exe)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let package = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if package.is_empty() || package.contains("not owned by any package") {
        return None;
    }
    Some(PackageOwner {
        manager: PackageManager::Rpm,
        package,
    })
}

/// `pacman -Qo`, with `pacman` itself possibly absent (no `pacman` on this
/// machine is "no owner", never an error).
#[cfg(target_os = "linux")]
fn query_pacman(exe: &Path) -> Option<PackageOwner> {
    query_pacman_with(exe, &|path| {
        let output = std::process::Command::new("pacman")
            .arg("-Qo")
            .arg(path)
            .output()
            .ok()?;
        Some(String::from_utf8_lossy(&output.stdout).into_owned())
    })
}

/// Pacman lookup with the command runner injected, so a missing binary and a
/// symlinked executable are testable without `pacman`.
#[cfg(target_os = "linux")]
fn query_pacman_with(exe: &Path, run: &dyn Fn(&Path) -> Option<String>) -> Option<PackageOwner> {
    let package = run(exe).as_deref().and_then(pacman_package).or_else(|| {
        // `pacman -Qo /usr/bin/ludex` answers for the symlink the package
        // installed; when it does not, ask for the file it points at.
        let resolved = std::fs::canonicalize(exe).ok()?;
        if resolved == exe {
            return None;
        }
        run(&resolved).as_deref().and_then(pacman_package)
    })?;
    Some(PackageOwner {
        manager: PackageManager::Pacman,
        package,
    })
}

/// Package name from `pacman -Qo` output.
///
/// The real shape is `/opt/ludex/ludex is owned by ludex-bin 0.5.3-1`; the
/// reversed `ludex-bin 0.5.3-1 is owned by ludex-bin` is tolerated too. A line
/// without a package (an `error:` line, a warning, unrelated text) is skipped,
/// and the first package wins when several lines are printed.
#[must_use]
pub fn pacman_package(output: &str) -> Option<String> {
    output.lines().find_map(|line| {
        let line = line.trim();
        if line.is_empty() || line.starts_with("error:") || line.starts_with("warning:") {
            return None;
        }
        let (left, right) = line.split_once(" is owned by ")?;
        let right = right.trim();
        let name = if right.starts_with('/') {
            left.split_whitespace().next()
        } else {
            right.split_whitespace().next()
        }?;
        let name = name.trim_end_matches(&['.', ','][..]);
        (!name.is_empty() && !name.contains('/')).then(|| name.to_string())
    })
}

/// `user:group` and `0755` for a path, when the platform exposes them.
pub(super) fn metadata_label(path: &Path) -> Option<(String, String)> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let metadata = std::fs::metadata(path).ok()?;
        let uid = metadata.uid();
        let gid = metadata.gid();
        let user = name_from_table(
            &std::fs::read_to_string("/etc/passwd").unwrap_or_default(),
            uid,
        )
        .unwrap_or_else(|| uid.to_string());
        let group = name_from_table(
            &std::fs::read_to_string("/etc/group").unwrap_or_default(),
            gid,
        )
        .unwrap_or_else(|| gid.to_string());
        Some((
            format!("{user}:{group}"),
            format!("{:04o}", metadata.mode() & 0o7777),
        ))
    }
    #[cfg(not(unix))]
    {
        let _ = path;
        None
    }
}

/// Name of an id in a `passwd`-style table (the id is the third field in both
/// `/etc/passwd` and `/etc/group`).
fn name_from_table(table: &str, id: u32) -> Option<String> {
    table.lines().find_map(|line| {
        let mut fields = line.split(':');
        let name = fields.next()?;
        let value: u32 = fields.nth(1)?.parse().ok()?;
        (value == id && !name.is_empty()).then(|| name.to_string())
    })
}

/// Same file on disk, following symlinks when both resolve.
fn same_file(a: &Path, b: &Path) -> bool {
    if a == b {
        return true;
    }
    match (std::fs::canonicalize(a), std::fs::canonicalize(b)) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(method: &str, prefix: &str, files: &[&str]) -> InstallRecord {
        InstallRecord {
            version: Some("0.4.24".to_string()),
            channel: Some("stable".to_string()),
            method: Some(method.to_string()),
            prefix: Some(prefix.to_string()),
            files: files.iter().map(|file| (*file).to_string()).collect(),
        }
    }

    fn facts(
        appimage: Option<&str>,
        exe: Option<&str>,
        owner: Option<PackageOwner>,
    ) -> InstallFacts {
        InstallFacts {
            appimage: appimage.map(PathBuf::from),
            exe: exe.map(PathBuf::from),
            owner,
            dir_writable: None,
            record: None,
        }
    }

    #[test]
    fn a_package_owned_appimage_resolves_to_the_package_manager() {
        // The AUR `ludex-bin` layout: `/opt/ludex/ludex.AppImage` belongs to
        // pacman, and the runtime sets `$APPIMAGE` to it. The AppImage path must
        // never reach the plugin's replace.
        let owner = PackageOwner {
            manager: PackageManager::Pacman,
            package: "ludex-bin".to_string(),
        };
        let observed = facts(
            Some("/opt/ludex/ludex.AppImage"),
            Some("/tmp/.mount_ludex/usr/bin/ludex"),
            Some(owner.clone()),
        );
        let kind = detect_kind(&observed).expect("the install is known");
        assert_eq!(kind.as_str(), "pacman");
        assert_eq!(
            kind,
            InstallKind::PackageManaged {
                owner,
                exe: PathBuf::from("/opt/ludex/ludex.AppImage"),
            }
        );
        let InstallKind::PackageManaged { owner, .. } = &kind else {
            panic!("expected a package-managed install");
        };
        assert_eq!(
            owner.manager.upgrade_command(&owner.package),
            "sudo pacman -Syu ludex-bin"
        );
        assert_eq!(
            owner.manager.alternate_commands(&owner.package),
            vec!["yay -Syu ludex-bin", "paru -Syu ludex-bin"]
        );

        // Same with an rpm/dpkg owner: the database wins over `$APPIMAGE`.
        for (manager, label) in [(PackageManager::Dpkg, "dpkg"), (PackageManager::Rpm, "rpm")] {
            let owned = facts(
                Some("/opt/ludex/ludex.AppImage"),
                Some("/opt/ludex/ludex.AppImage"),
                Some(PackageOwner {
                    manager,
                    package: "ludex".to_string(),
                }),
            );
            assert_eq!(detect_kind(&owned).unwrap().as_str(), label);
        }

        // An AppImage no package owns keeps the one-click plugin path.
        let unowned = detect_kind(&facts(
            Some("/home/x/.local/bin/ludex.AppImage"),
            Some("/tmp/.mount_ludex/usr/bin/ludex"),
            None,
        ));
        assert_eq!(
            unowned,
            Some(InstallKind::AppImage {
                image: PathBuf::from("/home/x/.local/bin/ludex.AppImage")
            })
        );
    }

    #[test]
    fn a_plain_ludex_binary_still_needs_an_owner_to_be_managed() {
        // An empty APPIMAGE (an exported but unset shell variable) is no signal.
        assert!(matches!(
            detect_kind(&facts(None, Some("/opt/ludex/ludex"), None)),
            Some(InstallKind::Portable { .. })
        ));
        // A package-owned plain binary is unchanged by the new precedence.
        assert!(detect_kind(&facts(
            None,
            Some("/opt/ludex/ludex"),
            Some(PackageOwner {
                manager: PackageManager::Dpkg,
                package: "ludex".to_string()
            })
        ))
        .is_some_and(|kind| kind.as_str() == "dpkg"));
    }

    #[test]
    fn the_package_database_marks_a_managed_install() {
        let owner = PackageOwner {
            manager: PackageManager::Rpm,
            package: "ludex-0.4.24-1.x86_64".to_string(),
        };
        let kind = detect_kind(&facts(None, Some("/usr/bin/ludex"), Some(owner.clone())))
            .expect("a managed install is still an install");
        assert_eq!(kind.as_str(), "rpm");
        let expected = InstallKind::PackageManaged {
            owner: owner.clone(),
            exe: PathBuf::from("/usr/bin/ludex"),
        };
        assert_eq!(kind, expected);
        let hint = owner.hint();
        assert!(hint.contains("rpm"), "{hint}");
        assert!(hint.contains("dnf upgrade"), "{hint}");
        assert!(hint.contains("ludex-0.4.24-1.x86_64"), "{hint}");
        assert!(PackageManager::Dpkg
            .upgrade_command("ludex")
            .contains("apt install --only-upgrade ludex"));

        // #312: Arch installs are owned by `pacman`, and `ludex-bin` is on the
        // AUR, so the hint names the helper form too.
        let pacman = PackageOwner {
            manager: PackageManager::Pacman,
            package: "ludex-bin".to_string(),
        };
        let kind = detect_kind(&facts(None, Some("/opt/ludex/ludex"), Some(pacman.clone())))
            .expect("a managed install is still an install");
        assert_eq!(kind.as_str(), "pacman");
        assert_eq!(
            PackageManager::Pacman.upgrade_command("ludex-bin"),
            "sudo pacman -Syu ludex-bin"
        );
        assert_eq!(
            PackageManager::Pacman.alternate_commands("ludex-bin"),
            vec!["yay -Syu ludex-bin", "paru -Syu ludex-bin"]
        );
        let hint = pacman.hint();
        assert!(hint.contains("pacman package ludex-bin"), "{hint}");
        assert!(hint.contains("sudo pacman -Syu ludex-bin"), "{hint}");
        assert!(hint.contains("yay -Syu ludex-bin"), "{hint}");
        assert!(hint.contains("paru -Syu ludex-bin"), "{hint}");
        // dpkg/rpm have no AUR helper form.
        assert!(PackageManager::Dpkg.alternate_commands("ludex").is_empty());
    }

    #[test]
    fn detection_prefers_packages_then_appimage_then_system_then_portable() {
        let pacman = PackageOwner {
            manager: PackageManager::Pacman,
            package: "ludex-bin".to_string(),
        };
        let system = InstallFacts {
            dir_writable: Some(false),
            ..facts(None, Some("/opt/ludex/ludex"), None)
        };
        // 1. A package owner wins, even when the file is an AppImage.
        let owned_appimage = facts(
            Some("/opt/ludex/ludex.AppImage"),
            Some("/tmp/.mount_ludex/usr/bin/ludex"),
            Some(pacman),
        );
        assert_eq!(detect_kind(&owned_appimage).unwrap().as_str(), "pacman");
        // 2. A bare AppImage no package owns is still one-click.
        assert_eq!(
            detect_kind(&facts(
                Some("/home/x/.local/bin/ludex.AppImage"),
                Some("/tmp/.mount_ludex/usr/bin/ludex"),
                None,
            )),
            Some(InstallKind::AppImage {
                image: PathBuf::from("/home/x/.local/bin/ludex.AppImage")
            })
        );
        // An AppImage also wins over the system-folder heuristic.
        assert!(matches!(
            detect_kind(&InstallFacts {
                dir_writable: Some(false),
                ..facts(
                    Some("/opt/ludex/ludex.AppImage"),
                    Some("/tmp/.mount_ludex/usr/bin/ludex"),
                    None,
                )
            }),
            Some(InstallKind::AppImage { .. })
        ));
        // 3. The package database wins over the system-folder heuristic.
        for (manager, label) in [
            (PackageManager::Dpkg, "dpkg"),
            (PackageManager::Rpm, "rpm"),
            (PackageManager::Pacman, "pacman"),
        ] {
            let owned = InstallFacts {
                owner: Some(PackageOwner {
                    manager,
                    package: "ludex".to_string(),
                }),
                ..system.clone()
            };
            assert_eq!(detect_kind(&owned).unwrap().as_str(), label);
        }
        // 4. No owner and a non-writable system folder: system-owned.
        let kind = detect_kind(&system).expect("the executable is known");
        assert_eq!(
            kind,
            InstallKind::System {
                target: PathBuf::from("/opt/ludex/ludex")
            }
        );
        assert_eq!(kind.as_str(), "system");
        assert_eq!(
            detect_kind(&InstallFacts {
                dir_writable: Some(false),
                ..facts(None, Some("/usr/local/bin/ludex"), None)
            }),
            Some(InstallKind::System {
                target: PathBuf::from("/usr/local/bin/ludex")
            })
        );
        // 5. Writable, or outside the system prefixes: portable.
        assert!(matches!(
            detect_kind(&InstallFacts {
                dir_writable: Some(true),
                ..system.clone()
            }),
            Some(InstallKind::Portable { .. })
        ));
        assert!(matches!(
            detect_kind(&InstallFacts {
                dir_writable: Some(false),
                ..facts(None, Some("/home/x/.local/bin/ludex"), None)
            }),
            Some(InstallKind::Portable { .. })
        ));
        // A sibling folder with a common prefix is not a system directory.
        assert!(!is_system_prefix(Path::new("/optimum/ludex")));
        assert!(is_system_prefix(Path::new("/usr/bin/ludex")));
        assert!(is_system_prefix(Path::new("/opt/ludex/ludex")));
    }

    #[test]
    fn the_pacman_output_names_the_owning_package() {
        // The real `pacman -Qo` shape.
        assert_eq!(
            pacman_package("/opt/ludex/ludex is owned by ludex-bin 0.5.3-1\n").as_deref(),
            Some("ludex-bin")
        );
        // The reversed shape and a bare package name are tolerated.
        assert_eq!(
            pacman_package("ludex-bin 0.5.3-1 is owned by ludex-bin").as_deref(),
            Some("ludex-bin")
        );
        // No owner, warnings and unrelated text never name a package.
        assert_eq!(
            pacman_package("error: No package owns /opt/ludex/ludex"),
            None
        );
        assert_eq!(
            pacman_package("warning: database file for 'core' does not exist"),
            None
        );
        assert_eq!(pacman_package(""), None);
        assert_eq!(pacman_package("garbage without the separator"), None);
        assert_eq!(pacman_package(" /opt/x is owned by "), None);
        // Several owners: the first parseable line wins, never a panic.
        assert_eq!(
            pacman_package(
                "error: ltrace\n\
                 /opt/ludex/ludex is owned by ludex-bin 0.5.3-1\n\
                 /opt/ludex/ludex is owned by other 1.0-1\n"
            )
            .as_deref(),
            Some("ludex-bin")
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_missing_pacman_is_not_an_owner() {
        // `Command::new("pacman")` fails with ENOENT on a machine without it;
        // the injected runner stands in for that.
        assert_eq!(
            query_pacman_with(Path::new("/opt/ludex/ludex"), &|_| None),
            None
        );
        // A symlink the package does not own is followed to the real file.
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|elapsed| elapsed.as_nanos())
            .unwrap_or(0);
        let root = std::env::temp_dir().join(format!("ludex-kind-{}-{nanos}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let real = root.join("ludex");
        std::fs::write(&real, b"elf").unwrap();
        let link = root.join("ludex-link");
        std::os::unix::fs::symlink(&real, &link).unwrap();
        let owner = query_pacman_with(&link, &|path| {
            if path == link {
                Some("error: No package owns this file".to_string())
            } else {
                Some(format!("{} is owned by ludex-bin 0.5.3-1", path.display()))
            }
        })
        .expect("the real file is owned");
        assert_eq!(owner.manager, PackageManager::Pacman);
        assert_eq!(owner.package, "ludex-bin");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_bare_elf_is_portable() {
        // The exact shape of #312: `/usr/bin/ludex` -> `/opt/ludex/ludex`,
        // no APPIMAGE, no dpkg/rpm/pacman owner, no install record. The folder
        // is user-writable (or was never probed), so Ludex replaces the file.
        let kind = detect_kind(&facts(None, Some("/opt/ludex/ludex"), None))
            .expect("the executable is known");
        assert_eq!(
            kind,
            InstallKind::Portable {
                target: PathBuf::from("/opt/ludex/ludex")
            }
        );
        assert_eq!(kind.as_str(), "portable");
        // Without an executable there is nothing to decide.
        assert_eq!(detect_kind(&facts(None, None, None)), None);
    }

    #[test]
    fn ids_are_resolved_from_the_passwd_table() {
        let passwd = "root:x:0:0:root:/root:/bin/bash\ncleeryy:x:1000:1000::/home/c:/bin/sh\n";
        assert_eq!(name_from_table(passwd, 0).as_deref(), Some("root"));
        assert_eq!(name_from_table(passwd, 1000).as_deref(), Some("cleeryy"));
        assert_eq!(name_from_table(passwd, 4242), None);
        assert_eq!(name_from_table("", 0), None);
    }

    #[test]
    fn the_install_record_only_redirects_to_the_same_file() {
        let recorded = record(
            "appimage",
            "/opt/ludex",
            &["/opt/ludex/ludex.AppImage", "/opt/ludex/ludex"],
        );
        let exe = Path::new("/opt/ludex/ludex");
        assert!(recorded.owns(exe));
        assert_eq!(
            recorded.binary(),
            Some(Path::new("/opt/ludex/ludex.AppImage"))
        );
        // The recorded binary is a different file here, so the running file is
        // the one replaced: the record never points the update elsewhere.
        assert_eq!(portable_target(exe, Some(&recorded)), exe);
        // A record for another prefix does not claim this executable.
        let stale = record("appimage", "/home/x/.local", &["/home/x/.local/bin/ludex"]);
        assert!(!stale.owns(exe));
        assert_eq!(portable_target(exe, Some(&stale)), exe);
        // No record at all is the common portable case.
        assert_eq!(portable_target(exe, None), exe);
    }

    #[test]
    fn the_record_path_follows_xdg() {
        assert_eq!(
            record_path_from(Some(OsStr::new("/data")), Some(OsStr::new("/home/x"))),
            Some(PathBuf::from("/data/ludex/install.json"))
        );
        assert_eq!(
            record_path_from(None, Some(OsStr::new("/home/x"))),
            Some(PathBuf::from("/home/x/.local/share/ludex/install.json"))
        );
        // An empty XDG_DATA_HOME falls back to HOME, an empty HOME is unknown.
        assert_eq!(
            record_path_from(Some(OsStr::new("")), Some(OsStr::new("/home/x"))),
            Some(PathBuf::from("/home/x/.local/share/ludex/install.json"))
        );
        assert_eq!(record_path_from(None, None), None);
    }

    #[test]
    fn a_record_is_schema_tolerant() {
        let parsed: InstallRecord = serde_json::from_str(
            r#"{"version":"0.4.24","channel":"stable","method":"deb","prefix":"/usr","files":[]}"#,
        )
        .unwrap();
        assert_eq!(parsed.method.as_deref(), Some("deb"));
        assert!(parsed.binary().is_none());
        // install.sh writes exactly this shape.
        let parsed: InstallRecord = serde_json::from_str(
            r#"{"version":"0.4.24","channel":"stable","method":"appimage","prefix":"/home/x/.local","installedAt":"2026-11-19T00:00:00Z","files":["/home/x/.local/bin/ludex","/home/x/.local/share/applications/ludex.desktop"]}"#,
        )
        .unwrap();
        assert_eq!(parsed.binary(), Some(Path::new("/home/x/.local/bin/ludex")));
        assert!(parsed.owns(Path::new("/home/x/.local/bin/ludex")));
        assert!(!parsed.owns(Path::new("/opt/ludex/ludex")));
        // Unknown fields and a missing method do not break detection.
        let parsed: InstallRecord = serde_json::from_str(r#"{"files":[]}"#).unwrap();
        assert_eq!(parsed.method, None);
        assert!(parsed.binary().is_none());
    }
}
