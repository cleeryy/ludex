# Launch at login and start minimized (#393)

Two device settings in the desktop app:

| Setting | `settings.json` | Default | What it does |
|---|---|---|---|
| Launch at login | `launchAtLogin` | `false` | Registers one OS entry for the current user, so Ludex starts when they sign in. |
| Start minimized to tray | `startMinimized` | `false` | A start made by that entry stays in the tray. A manual launch always opens the window. |

Both live in **Settings → Appearance → Startup**, only in the desktop app. The
login switch applies immediately: `set_launch_at_login` writes the OS entry
first and persists the flag only when that succeeded, so the switch never
claims an entry the machine refused. Turning the login switch off also clears
`startMinimized` (`LocalSettings::normalize` enforces the pair on every save):
a tray-only start describes the login entry, not the app.

Nothing is elevated and no service is installed. Disabling removes exactly what
enabling wrote.

## What the autostart entry writes

The entry belongs to `tauri-plugin-autostart` 2.7.0 (`auto-launch` 0.6), with
the entry name `Ludex`. The app only adds the `--autostart` argument, which is
what tells a login start apart from a manual one.

### Linux — XDG autostart

`~/.config/autostart/Ludex.desktop`:

```ini
[Desktop Entry]
Type=Application
Version=1.0
Name=Ludex
Comment=Ludex startup script
Exec=/usr/bin/ludex --autostart
StartupNotify=false
Terminal=false
```

- `Exec` points at the running executable, or at `$APPIMAGE` when the app runs
  from an AppImage (the mounted `/tmp/.mount_*` binary does not survive a
  logout). A `.deb` install therefore gets `/usr/bin/ludex --autostart`.
- Disabling deletes the file. The session's own autostart folder is the only
  place touched; no `/etc/xdg/autostart` entry, no systemd unit.

### macOS — LaunchAgent

`~/Library/LaunchAgents/Ludex.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>Label</key>
    <string>Ludex</string>
    <key>AssociatedBundleIdentifiers</key>
    <array></array>
    <key>ProgramArguments</key>
    <array><string>/Applications/Ludex.app/Contents/MacOS/ludex</string><string>--autostart</string></array>
    <key>RunAtLoad</key>
    <true/>
  </dict>
</plist>
```

- `MacosLauncher::LaunchAgent`, never AppleScript: AppleScript adds a login item
  through "System Events", which needs an automation grant and shows a prompt at
  login. The plist is written directly.
- LaunchAgent mode starts the executable inside the bundle, not the `.app`
  through LaunchServices; the window still becomes a normal app window when it
  is shown (`tray::show_window` sets the activation policy).
- Disabling deletes the plist.

### Windows — current-user `Run` key

`HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run`, value name
`Ludex`:

```
"%LOCALAPPDATA%\Ludex\Ludex.exe" --autostart
```

(full path: `C:\Users\<user>\AppData\Local\Ludex\Ludex.exe`)

- The current-user key, so no elevation and no machine-wide startup. The
  plugin's "dynamic" mode tries the machine key first and falls back here when
  it is not elevated; Ludex therefore never installs a per-machine entry in
  practice.
- `auto-launch` 0.6 writes the value **unquoted**, which breaks a path that
  contains a space (`C:\Users\John Smith\…`). `autostart::quote_run_entry`
  rewrites the value with quotes right after enabling; it only touches HKCU, so
  an entry the plugin managed machine-wide is left alone.
- The plugin also marks the value enabled under
  `…\Explorer\StartupApproved\Run`, so Task Manager's Startup tab shows it as
  on.
- Disabling deletes the value from both the machine and current-user keys (the
  plugin's own behaviour); the machine key is normally absent.

## The startup decision

`autostart::startup_window` is pure and covers the whole matrix:

| Started by | `startMinimized` | Console session | Window |
|---|---|---|---|
| the login entry (`--autostart`) | on | no | **hidden**, tray only |
| the login entry | on | yes (`--console`) | shown |
| the login entry | off | either | shown |
| the user | either | either | shown |

- The config creates the main window with `"visible": false`; the Tauri `setup`
  hook is the only place that opens it, so a login start never flashes on
  screen. `tauri-plugin-window-state` keeps its size/position/maximised flags
  but not `VISIBLE`, which would otherwise show the hidden window at creation.
- On a hidden start `tray::hide_window` also drops the macOS Dock icon.
- The OS can fire the entry while Ludex already runs (a fast user switch). The
  single-instance callback forwards `--autostart` to the running process and
  `autostart::login_entry_only` keeps the current window state instead of
  popping a window the user hid; a forwarded `--console` still promotes (#227).

## Related files

| Area | File |
|---|---|
| Plugin registration, startup decision, command | `apps/desktop/src-tauri/src/autostart.rs`, `lib.rs` |
| Settings fields (`launchAtLogin`, `startMinimized`) | `apps/desktop/src-tauri/src/settings.rs` |
| Tauri command | `commands::set_launch_at_login` |
| UI | `apps/web/src/components/settings/startup-panel.tsx` (rendered from `sections-account.tsx`) |
| Contract | [`CONTRACT.md`](CONTRACT.md) |

Tests: `autostart::tests` (argument parsing, the full startup table, the
forwarded-entry rule), `settings::tests::startup_settings_default_off_and_round_trip`,
`settings::tests::start_minimized_needs_launch_at_login`, and
`apps/web/src/lib/startup.test.ts` (the browser never calls the command).

## Not covered

- No "run as a service" mode and no pre-login start: the entry only runs at
  sign-in.
- No portable-mode variant on Windows (the Run value would keep pointing at the
  old path after the folder moves; turn the switch off and on to rewrite it).
- Wayland compositors that ignore XDG autostart (some minimal sessions) start
  nothing; the entry itself is still written.
- `auto-launch` 0.6 writes the Linux `Exec=` line verbatim, so an executable
  path containing a space (an AppImage moved into such a folder) is not quoted
  and the session cannot parse it. Keep AppImages in a space-free folder. The
  macOS plist is an argument array and the Windows value is quoted by the app,
  so neither is affected.
