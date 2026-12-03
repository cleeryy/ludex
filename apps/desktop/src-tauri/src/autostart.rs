//! Launch at login and start-minimized-to-tray (#393).
//!
//! The OS entry itself belongs to `tauri-plugin-autostart` (the official
//! plugin): a LaunchAgent on macOS, an XDG autostart entry on Linux and the
//! current-user `Run` registry value on Windows. Ludex never adds a service,
//! never asks for elevation and never writes a system-wide entry; disabling the
//! switch removes exactly what enabling wrote. `docs/STARTUP.md` lists the
//! paths and the exact contents.
//!
//! What lives here is everything the plugin does not decide:
//!
//! - the `--autostart` argument every entry passes, so a login start can be
//!   told apart from a manual one ([`launched_by_entry`]);
//! - the startup window decision ([`startup_window`]), pure so the whole truth
//!   table is a unit test: a manual launch and a console session always show
//!   the window, and `startMinimized` alone never hides anything;
//! - the enable/disable call ([`apply_launch_at_login`]) plus the Windows
//!   quoting repair the upstream crate needs ([`quote_run_entry`]).

use tauri::AppHandle;
use tauri_plugin_autostart::ManagerExt;

use crate::console::ConsoleMode;

/// Argument the OS entry passes to Ludex on every platform.
///
/// The plugin writes it into the entry it creates, so it appears on a login
/// start and never on a manual one. It is also the only thing that makes
/// "start minimized" safe: without it the app would hide on every launch.
pub const AUTOSTART_FLAG: &str = "--autostart";

/// Name of the entry: the Windows `Run` value name, the Linux `.desktop` file
/// stem and the macOS LaunchAgent label. The product name, not the crate name
/// (`ludex-desktop`), because that is what the user sees in their OS settings.
pub const APP_NAME: &str = "Ludex";

/// What the main window does once the app has started.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StartupWindow {
    /// Normal start: open the window and focus it.
    Shown,
    /// Login start with `startMinimized` on: only the tray is visible.
    Hidden,
}

/// Everything the startup decision reads.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StartupInput {
    /// The process was started with [`AUTOSTART_FLAG`].
    pub launched_by_entry: bool,
    /// The `startMinimized` setting.
    pub start_minimized: bool,
    /// A console session (#172) must never be hidden: Moonlight has to see it.
    pub console_active: bool,
}

/// Resolve the startup window.
///
/// Pure, so "manual launches always open the window" and "a console session is
/// never minimized" are one test instead of a manual check on three OSes.
pub fn startup_window(input: StartupInput) -> StartupWindow {
    if input.launched_by_entry && input.start_minimized && !input.console_active {
        StartupWindow::Hidden
    } else {
        StartupWindow::Shown
    }
}

/// Whether this argv asks for the login entry.
///
/// Every argument is inspected: on Windows the forwarded argv starts with the
/// executable path, and the flag is unambiguous either way.
pub fn launched_by_entry<I, S>(args: I) -> bool
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter().any(|arg| arg.as_ref() == AUTOSTART_FLAG)
}

/// Whether a forwarded second instance is only the login entry.
///
/// The OS can fire the entry while Ludex already runs (a fast user switch, a
/// login after `--console` promotion). That launch must not pop the window the
/// user hid; a `--console` in the same argv still promotes (#227).
pub fn login_entry_only(argv: &[String]) -> bool {
    launched_by_entry(argv) && !ConsoleMode::from_forwarded_argv(argv).active
}

/// Write or remove the OS login entry.
///
/// The plugin call is the source of truth: the caller persists `launchAtLogin`
/// only once this returns `Ok`, so the settings file never claims an entry the
/// machine refused (a read-only XDG autostart folder, a locked registry). The
/// error is the plugin's message, shown to the user as-is.
pub fn apply_launch_at_login(app: &AppHandle, enabled: bool) -> Result<(), String> {
    let manager = app.autolaunch();
    let result = if enabled {
        manager.enable()
    } else {
        manager.disable()
    };
    result.map_err(|error| error.to_string())?;
    #[cfg(windows)]
    if enabled {
        quote_run_entry();
    }
    Ok(())
}

/// Rewrite the Windows `Run` value with a quoted executable path.
///
/// `auto-launch` 0.6 writes `{exe} --autostart` unquoted, so a path containing
/// a space (the per-user NSIS folder is under `%LOCALAPPDATA%`, which carries
/// the user name) makes Windows try to start `C:\Users\John` at login. Only
/// the current-user value is touched: if the plugin managed the machine-wide
/// key instead (an elevated run), HKCU has no value and nothing happens here.
#[cfg(windows)]
fn quote_run_entry() {
    use windows_registry::CURRENT_USER;

    const RUN_KEY: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Run";

    let Ok(key) = CURRENT_USER.open(RUN_KEY) else {
        return;
    };
    let Ok(value) = key.get_string(APP_NAME) else {
        return;
    };
    if value.starts_with('"') {
        return;
    }
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let quoted = format!("\"{}\" {AUTOSTART_FLAG}", exe.display());
    if let Err(error) = key.set_string(APP_NAME, quoted) {
        tracing::warn!(
            %error,
            "could not quote the Windows login entry; a path with spaces may not start"
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn argv(args: &[&str]) -> Vec<String> {
        args.iter().map(|arg| arg.to_string()).collect()
    }

    fn input(launched_by_entry: bool, start_minimized: bool, console_active: bool) -> StartupInput {
        StartupInput {
            launched_by_entry,
            start_minimized,
            console_active,
        }
    }

    #[test]
    fn the_entry_argument_is_recognised_among_other_arguments() {
        assert!(launched_by_entry(argv(&["ludex", AUTOSTART_FLAG])));
        assert!(launched_by_entry(argv(&[
            "ludex",
            "--autostart",
            "--windowed"
        ])));
        // The executable path never matches, and neither does a lookalike.
        assert!(!launched_by_entry(argv(&["/usr/bin/ludex"])));
        assert!(!launched_by_entry(argv(&["ludex", "--autostart-later"])));
        assert!(!launched_by_entry(Vec::<String>::new()));
    }

    #[test]
    fn only_a_login_start_with_start_minimized_stays_hidden() {
        for launched_by_entry in [false, true] {
            for start_minimized in [false, true] {
                for console_active in [false, true] {
                    let window =
                        startup_window(input(launched_by_entry, start_minimized, console_active));
                    let hidden = launched_by_entry && start_minimized && !console_active;
                    assert_eq!(
                        window == StartupWindow::Hidden,
                        hidden,
                        "entry={launched_by_entry} minimized={start_minimized} console={console_active}"
                    );
                }
            }
        }
    }

    #[test]
    fn a_manual_launch_always_shows_the_window() {
        // The setting says "start minimized", but the user clicked the icon.
        assert_eq!(
            startup_window(input(false, true, false)),
            StartupWindow::Shown
        );
    }

    #[test]
    fn a_console_session_is_never_minimized() {
        // Sunshine's entry is not the login entry, but even a manual
        // `--autostart --console` must reach Moonlight.
        assert_eq!(
            startup_window(input(true, true, true)),
            StartupWindow::Shown
        );
    }

    #[test]
    fn a_forwarded_login_entry_keeps_the_current_window() {
        assert!(login_entry_only(&argv(&["ludex", AUTOSTART_FLAG])));
        assert!(login_entry_only(&argv(&[
            "/opt/Ludex/ludex",
            AUTOSTART_FLAG
        ])));
        // A manual second launch still shows the window.
        assert!(!login_entry_only(&argv(&["ludex"])));
        // A console request must still promote the running instance (#227).
        assert!(!login_entry_only(&argv(&[
            "ludex",
            AUTOSTART_FLAG,
            "--console"
        ])));
    }
}
