//! Runtime graphics probe for the Console (`?perf=1`).
//!
//! The TV build is WebKitGTK on Linux, and the engine's frame budget depends on
//! facts that live outside the web view: the DMABUF renderer, the compositing
//! mode, the session type, the GPU driver, the GTK animation setting and the
//! WebKit library actually loaded. This module reads them **as the running
//! process sees them** and returns them to the web overlay; it changes nothing.
//!
//! Rules encoded here:
//!
//! * every source is best effort — a missing file, a missing `gsettings` or a
//!   permission error yields `null`, never an error;
//! * nothing is inferred: the WebKit "version" is the ABI file version found in
//!   `/proc/self/maps` (e.g. `0.21.10` for WebKitGTK 2.52.6), not a package
//!   version guessed from it;
//! * the environment is read, never written. The startup override that may set
//!   `WEBKIT_DISABLE_DMABUF_RENDERER` is a separate decision and is not part of
//!   this probe.
//!
//! The parsers are pure so the fixtures in the tests cover the real formats
//! without needing a GPU, WebKit or a GTK session.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// Environment names the probe reports. Values are `None` when unset.
pub const DMABUF_RENDERER: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";
pub const COMPOSITING_MODE: &str = "WEBKIT_DISABLE_COMPOSITING_MODE";
pub const SESSION_TYPE: &str = "XDG_SESSION_TYPE";
pub const WAYLAND_DISPLAY: &str = "WAYLAND_DISPLAY";
pub const GTK_THEME: &str = "GTK_THEME";

/// JSON returned by `runtime_graphics_info`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeGraphicsInfo {
    /// `linux`, `windows`, `macos` or another `std::env::consts::OS` value.
    pub platform: String,
    pub env: GraphicsEnv,
    /// The first DRM card, when one is readable.
    pub gpu: Option<GpuProbe>,
    pub webkit: Option<WebkitProbe>,
    pub gtk: GtkProbe,
}

/// The variables that change WebKit's rendering path, as the process sees them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GraphicsEnv {
    pub dmabuf_renderer: Option<String>,
    pub compositing_mode: Option<String>,
    pub session_type: Option<String>,
    pub wayland_display: Option<String>,
    pub gtk_theme: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuProbe {
    /// PCI vendor id, e.g. `0x10de`.
    pub vendor_id: String,
    /// Friendly vendor derived from the PCI id, or `unknown` when unmapped.
    pub vendor: String,
    /// Kernel driver bound to the card, e.g. `nvidia`.
    pub driver: String,
}

/// The WebKit library the process has mapped.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebkitProbe {
    /// Path found in `/proc/self/maps`.
    pub library: String,
    /// File name of the resolved library, e.g. `libwebkit2gtk-4.1.so.0.21.10`.
    pub soname: String,
    /// ABI version tail (`0.21.10`), not the WebKitGTK package version.
    pub version: String,
}

/// The GTK animation setting, from the user's `settings.ini` and, when the
/// binary exists, from `gsettings`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GtkProbe {
    pub settings_ini_path: Option<String>,
    /// `gtk-enable-animations` from the ini file.
    pub animations_ini: Option<bool>,
    /// Raw `gsettings get org.gnome.desktop.interface enable-animations`
    /// answer (`true` / `false`), or `None` when the binary is absent.
    pub animations_gsettings: Option<String>,
}

impl RuntimeGraphicsInfo {
    /// Collects the live values. Never fails.
    pub fn collect() -> Self {
        Self::collect_from(
            |name| std::env::var(name).ok(),
            std::env::consts::OS,
            home_dir().as_deref(),
            &read_maps(),
            gpu_probe(),
            run_gsettings(),
        )
    }

    /// Pure assembly, so tests cover the shape without a real process.
    fn collect_from(
        env: impl Fn(&str) -> Option<String>,
        platform: &str,
        home: Option<&Path>,
        maps: &str,
        gpu: Option<GpuProbe>,
        gsettings: Option<String>,
    ) -> Self {
        let settings_path = home.map(|home| home.join(".config/gtk-3.0/settings.ini"));
        let (settings_ini_path, animations_ini) = match settings_path.as_deref() {
            Some(path) => (
                Some(path.display().to_string()),
                std::fs::read_to_string(path)
                    .ok()
                    .and_then(|text| parse_gtk_enable_animations(&text)),
            ),
            None => (None, None),
        };
        Self {
            platform: platform.to_string(),
            env: GraphicsEnv {
                dmabuf_renderer: env(DMABUF_RENDERER),
                compositing_mode: env(COMPOSITING_MODE),
                session_type: env(SESSION_TYPE),
                wayland_display: env(WAYLAND_DISPLAY),
                gtk_theme: env(GTK_THEME),
            },
            gpu,
            webkit: parse_maps_webkit(maps).map(|library| {
                let soname = library
                    .rsplit('/')
                    .next()
                    .unwrap_or(&library)
                    .to_string();
                let version = soname
                    .rsplit_once(".so.")
                    .and_then(|(_, tail)| tail.split_once('.').map(|(_, rest)| rest.to_string()))
                    .unwrap_or_default();
                WebkitProbe {
                    library,
                    soname,
                    version,
                }
            }),
            gtk: GtkProbe {
                settings_ini_path,
                animations_ini,
                animations_gsettings: gsettings,
            },
        }
    }
}

/// Finds the `libwebkit2gtk-4.*` mapping in `/proc/self/maps`.
///
/// Each line ends with the mapped path after the inode column; the path is
/// taken from the first `/` on that line so a path containing spaces survives.
pub fn parse_maps_webkit(maps: &str) -> Option<String> {
    maps.lines().find_map(|line| {
        let start = line.find('/')?;
        let path = line[start..].trim();
        if path.contains("libwebkit2gtk-4.") {
            Some(path.to_string())
        } else {
            None
        }
    })
}

/// Reads `gtk-enable-animations` from a GTK `settings.ini`.
///
/// Accepts `true`/`false` and `1`/`0`, ignores comments and other keys.
pub fn parse_gtk_enable_animations(ini: &str) -> Option<bool> {
    ini.lines().find_map(|line| {
        let line = line.trim();
        if line.starts_with('#') || line.starts_with(';') {
            return None;
        }
        let (key, value) = line.split_once('=')?;
        if key.trim() != "gtk-enable-animations" {
            return None;
        }
        parse_bool(value.trim())
    })
}

fn parse_bool(raw: &str) -> Option<bool> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "true" | "1" | "yes" => Some(true),
        "false" | "0" | "no" => Some(false),
        _ => None,
    }
}

fn read_maps() -> String {
    std::fs::read_to_string("/proc/self/maps").unwrap_or_default()
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME").filter(|value| !value.is_empty()).map(PathBuf::from)
}

/// The first DRM card and its kernel driver, when `/sys` exposes them.
fn gpu_probe() -> Option<GpuProbe> {
    crate::launch_bundle::collect_gpus()
        .into_iter()
        .next()
        .map(|gpu| GpuProbe {
            vendor_id: gpu.vendor_id,
            vendor: gpu.vendor,
            driver: gpu.driver,
        })
}

/// `gsettings get org.gnome.desktop.interface enable-animations`, trimmed.
/// A missing binary, a missing schema or a non-zero exit all yield `None`.
fn run_gsettings() -> Option<String> {
    let output = std::process::Command::new("gsettings")
        .args([
            "get",
            "org.gnome.desktop.interface",
            "enable-animations",
        ])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if text.is_empty() {
        None
    } else {
        Some(text)
    }
}

/// `runtime_graphics_info` — the probe behind the `?perf=1` overlay.
#[tauri::command]
pub fn runtime_graphics_info() -> RuntimeGraphicsInfo {
    RuntimeGraphicsInfo::collect()
}

/// `LUDEX_PERF=1` (or `true`) enables the performance overlay without a URL.
///
/// The desktop build cannot be given a `?perf=1` query by hand, so the variable
/// is the second documented path. Anything else is off; an absent value is off.
pub fn perf_env_enabled(value: Option<&str>) -> bool {
    matches!(
        value.map(str::trim).map(str::to_ascii_lowercase).as_deref(),
        Some("1") | Some("true")
    )
}

/// Script injected into the main webview when `LUDEX_PERF` is on.
///
/// It sets a global the overlay reads at mount **and** dispatches an event for
/// the case where the overlay mounted before the injection: whichever happens
/// first, the panel opens.
pub const PERF_INIT_SCRIPT: &str =
    "window.__LUDEX_PERF__ = true; window.dispatchEvent(new Event('ludex:perf'));";

/// Applies `LUDEX_PERF` to a webview that finished loading.
///
/// Wired through `tauri::Builder::on_page_load`, so it covers the first load
/// and every reload. The environment is read here, in the desktop process; the
/// web layer only sees the injected global and event. Never fatal.
pub fn inject_perf_overlay(webview: &tauri::Webview) {
    if !perf_env_enabled(std::env::var("LUDEX_PERF").ok().as_deref()) {
        return;
    }
    if let Err(error) = webview.eval(PERF_INIT_SCRIPT) {
        tracing::warn!(error = %error, "LUDEX_PERF injection failed");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MAPS: &str = "\
55d0a0000000-55d0a0001000 r--p 00000000 08:01 1234 /usr/bin/ludex
7f0000000000-7f0000001000 r-xp 00000000 08:01 5678 /usr/lib/x86_64-linux-gnu/libwebkit2gtk-4.1.so.0.21.10
7f0000002000-7f0000003000 r--p 00000000 08:01 9012 /usr/lib/x86_64-linux-gnu/libgtk-3.so.0.2404.41
";

    const INI: &str = "\
[Settings]
# a comment
gtk-theme-name=Adwaita
gtk-enable-animations=false
gtk-font-name=Sans 10
";

    #[test]
    fn reads_the_webkit_mapping_and_its_abi_version() {
        let info = RuntimeGraphicsInfo::collect_from(
            |name| match name {
                DMABUF_RENDERER => Some("1".to_string()),
                SESSION_TYPE => Some("wayland".to_string()),
                _ => None,
            },
            "linux",
            None,
            MAPS,
            None,
            Some("false".to_string()),
        );
        let webkit = info.webkit.expect("webkit mapping");
        assert_eq!(
            webkit.library,
            "/usr/lib/x86_64-linux-gnu/libwebkit2gtk-4.1.so.0.21.10"
        );
        assert_eq!(webkit.soname, "libwebkit2gtk-4.1.so.0.21.10");
        assert_eq!(webkit.version, "21.10");
        assert_eq!(info.env.dmabuf_renderer.as_deref(), Some("1"));
        assert_eq!(info.env.compositing_mode, None);
        assert_eq!(info.env.session_type.as_deref(), Some("wayland"));
        assert_eq!(info.env.wayland_display, None);
        assert_eq!(info.gtk.animations_gsettings.as_deref(), Some("false"));
    }

    #[test]
    fn missing_sources_are_null_not_errors() {
        let info = RuntimeGraphicsInfo::collect_from(|_| None, "linux", None, "", None, None);
        assert_eq!(info.gpu, None);
        assert_eq!(info.webkit, None);
        assert_eq!(info.gtk.settings_ini_path, None);
        assert_eq!(info.gtk.animations_ini, None);
        assert_eq!(info.gtk.animations_gsettings, None);
    }

    #[test]
    fn parses_the_maps_line_that_carries_the_library() {
        assert_eq!(
            parse_maps_webkit(MAPS).as_deref(),
            Some("/usr/lib/x86_64-linux-gnu/libwebkit2gtk-4.1.so.0.21.10")
        );
        assert_eq!(parse_maps_webkit("no library here"), None);
        // A path with a space survives: the parser keeps everything after `/`.
        let spaced = "7f00-7f01 r-xp 0 08:01 42 /opt/My WebKit/libwebkit2gtk-4.0.so.0.1\n";
        assert_eq!(
            parse_maps_webkit(spaced).as_deref(),
            Some("/opt/My WebKit/libwebkit2gtk-4.0.so.0.1")
        );
    }

    #[test]
    fn parses_the_perf_environment_flag() {
        assert!(perf_env_enabled(Some("1")));
        assert!(perf_env_enabled(Some(" TRUE ")));
        assert!(!perf_env_enabled(Some("0")));
        assert!(!perf_env_enabled(Some("yes")));
        assert!(!perf_env_enabled(Some("")));
        assert!(!perf_env_enabled(None));
    }

    #[test]
    fn collect_reads_the_live_process_without_failing() {
        // No assertion on the values: this host may have no GPU, no gsettings
        // and no GTK ini. The contract is that the probe always answers.
        let info = RuntimeGraphicsInfo::collect();
        assert!(!info.platform.is_empty());
    }

    #[test]
    fn parses_gtk_enable_animations_in_both_spellings() {
        assert_eq!(parse_gtk_enable_animations(INI), Some(false));
        assert_eq!(
            parse_gtk_enable_animations("gtk-enable-animations = 1\n"),
            Some(true)
        );
        assert_eq!(parse_gtk_enable_animations("[Settings]\n"), None);
        assert_eq!(
            parse_gtk_enable_animations("# gtk-enable-animations=true\n"),
            None
        );
        assert_eq!(
            parse_gtk_enable_animations("gtk-enable-animations=maybe\n"),
            None
        );
    }
}
