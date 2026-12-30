# Changelog

All notable changes to Ludex are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project follows
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.7.1] - 2026-12-30

### Fixed

- **Controller: the d-pad and the triggers work in the desktop app.** Some web
  views (WebKitGTK above all) report a pad without its d-pad or with triggers
  stuck at zero. The desktop app now reads the pad itself and publishes it to
  its own windows in the standard layout (`pad://state`); the web side merges
  it with what the browser reports. In Console mode the d-pad always has its
  directions, whatever the saved profile, and the triggers act as the bumpers
  on screens that have nothing to page. On Windows the listener uses XInput,
  which keeps reading the pad while a game has the focus.
- **Console: the launch plate stays until the game is really on screen.** It
  used to close as soon as the launch command returned. It now waits for the
  game window to take the focus (or for the Ludex window to be covered), says
  "Waiting for the game to appear" meanwhile, and can be dismissed with B when
  a launch is slow. The window lookup follows the whole process tree, so a
  game started through a launcher or a wrapper is found too.
- **In-game overlay on Windows, Linux and macOS.** The overlay opened from
  Console mode was counted as open but never drawn; it is now shown there too.
  The floating window is driven by the desktop app's reading of the pad, so it
  no longer depends on the compositor giving it the keyboard focus. Linux: the
  window takes the focus once it is mapped and follows a change of monitor.
  Windows: opening the overlay from Settings no longer freezes the app. macOS:
  the floating window and the controller gesture (LB+RB+Start) are enabled,
  above fullscreen applications where the system allows it.

## [0.7.0] - 2026-12-29

### Changed

- **Console mode rewritten from scratch** (`/console/*`), in the spirit of the
  PS5 home and Steam Big Picture. The whole UI layer under
  `apps/web/src/components/console/` is new; APIs, stores, data hooks, Tauri
  commands, auth and business logic are reused unchanged, and the desktop mode
  is untouched.
  - Spatial navigation over real DOM focus: one ring (scale + ring + glow),
    D-pad/stick with natural repeat, A confirms, B always returns exactly
    where you were (screens stay mounted in a stack), LB/RB switch tabs,
    LT/RT page, Y searches, Start opens the power menu. Arrows, Enter, Esc and
    letter keys mirror every button, and the legend at the bottom is generated
    from what the buttons do on the surface that owns the pad.
  - Screens: Home (continue, installed, favourites, updates, one-press
    resume), Library (filters, sorts, search with an on-screen keyboard,
    collections), Game page (play, install, update, uninstall, info, saves and
    data, options, controller profile, properties), Downloads, Notifications
    and activity, Settings (General, Display, Audio, Controllers, Library,
    Home, Downloads, System), power menu, and gamepad-only first launch,
    pairing and sign-in.
  - Built for a TV at three metres: every size derives from one 1920×1080
    unit, nothing is set below 20 units, the safe area is honoured everywhere,
    and artwork fills the screen under bounded scrims that keep text at 7:1.
  - Built for WebKitGTK and WebView2: only `transform` and `opacity` animate,
    scrolling is a transform, and there is no `backdrop-filter` or blur.
    These rules are enforced by tests.
  - Controller-first logic the desktop settings share moved to
    `apps/web/src/lib/console/` and `apps/web/src/lib/input/`.

### Added

- Web-only sign-in for self-hosted servers: the desktop app no longer shows a
  password or administrator-creation form for a remote server. Connecting,
  first-run setup and any expired session open the server's own page in the
  system browser (`#/login` or `#/setup` when the server has no users) with
  `desktop_state`; after sign-in (password, MFA or OIDC) the session returns
  through the desktop handoff. Local mode keeps its embedded `127.0.0.1`
  connection without a browser. The handoff and code exchange are now
  provider-independent, so password/MFA-only servers (and console pairing)
  complete the same flow; OIDC start/callback still answer `404 oidc_disabled`
  when SSO is off.
- Desktop app lock (Settings → App lock): a 4–8 digit PIN, stored only as an
  Argon2id hash in `{appDataDir}/app_lock.json` (0600), locks the library at
  startup and after 5/15/30/60 minutes without activity (default 15, or never).
  Touch ID unlocks on macOS through `LocalAuthentication`; other platforms use
  the PIN. While locked the shell and auth provider stay unmounted, cached
  queries are cleared and `get_settings` withholds the JWT. The lock screen
  offers a forgotten-PIN reset that disables the lock (and signs out a remote
  session). New commands: `app_lock_status`, `enable_app_lock`,
  `change_app_lock_pin`, `disable_app_lock`, `set_app_lock_idle_minutes`,
  `lock_app`, `unlock_app_pin`, `unlock_app_biometric`, `reset_app_lock`.

## [0.6.3] - 2026-12-21

### Changed

- Console structure and gates (M7): the Big Picture modules now live under
  `components/console/` (the old `big-picture/` directory is gone), the shell
  is a 453-line view over a dedicated model, and a **console visual gate** runs
  on every pull request at 720p and 1080p, comparing all 13 approved views and
  their 5 % overscan crops. The console documentation is consolidated into a
  delivered-state index with the audit closed per finding.

- Console menu (M5.1): the System menu now follows usage frequency — Home,
  Library, Settings, Search, Downloads, Notifications, Collections,
  Diagnostics, Power. Library is three presses from the home screen, Settings
  four.

- Console home (M3): the Stage is one rail of portrait tiles (224×336u, 24u
  gap) moved by a single `translate3d`, the focused tile is the same instance
  that scales 1.08 under the one ring, the hero derives its action from install
  state (Install / Play / Update) and crossfades in 180 ms, tabs sit at the
  seam, and the backdrop crossfades two decoded layers in 280 ms. Settings and
  Notifications are within three presses of the system menu.

### Changed

- Console shell (M2): one inset focus ring drawn from React state
  (`data-focused`) replaces the card rim, the selection bars and the double
  outline; every console scroller reserves the legend; empty Downloads and
  Notifications sheets keep a Back row so focus is never lost; a held
  direction re-targets its tween instead of landing on the final frame; the
  strip, legend, menu, sheet and backdrop live under `console/ui` and the 5 %
  safe band is measured at 720p and 1080p.

- Motion foundation: Appearance gains a device **Motion** setting (Full, Calm,
  Off) shared by the desktop shell and Console mode. Full keeps every
  transition and no longer inherits `prefers-reduced-motion`; when the OS asks
  for less motion the panel says so and the player decides. Shell pages fade
  and lift 6 px on a route change (180 ms in, 120 ms out), the game page gets a
  two-step entrance, Settings crossfades its pane on a category change, and
  progress bars no longer animate width.

### Added

- Controller-only first run (M6): a cold console pairs by a 6-character code
  (`POST /api/auth/device` + approve, redeemed through the existing desktop
  handoff claim and OIDC exchange), the sign-in gate is pad-first on the
  shared on-screen keyboard with a 24 px label floor, the setup gate names
  the server address, offline counts playable installed games, one Display
  step precedes Home, and the empty library offers scan / install the desktop
  app / change account.

- Console settings, downloads and notifications (M5): a 440u section rail
  (General, Display, Audio, Controller, Library, Home, Downloads, System) with
  a 1000u pane whose values sit next to their labels; Display gets a live UI
  scale / safe-area preview and the global Motion control; System is the only
  place with the version, the server and the install folders, plus the
  persisted **Graphics rendering** choice (Auto / Compatible — Compatible sets
  `WEBKIT_DISABLE_DMABUF_RENDERER=1` before the next window is created and only
  for that launch). Downloads groups Active / Queue / History, draws one
  `scaleX` bar per task, names the honest phases (Preparing, Downloading,
  Installing, Space required) and quotes `MB/s`; Notifications is one list with
  unread dots, two-line titles and relative-under-a-week / absolute-after time.

- Console library and game page (M4): the library is a grid of the same Stage
  tile on one vertical `translate3d` track, with sort, filter and per-tile
  options sheets reachable by keyboard (X/Y/C) or by pad (X filter, Y sort on
  the library only); the game page opens with a FLIP from the pressed tile,
  keeps one primary pill derived from install state, two round secondaries
  (controller, details) and two tabs below the fold (Overview, Your data) — no
  Back button, because B is the back and restores the exact tile and index.
  Details is the pad-Y sheet on the game page. Screenshot baselines for the
  library and the game page join the gated console views.

- Diagnostics: `?perf=1` (or `LUDEX_PERF=1` for the desktop build) mounts a
  global runtime overlay: route, rAF fps and frame p95, running animations next
  to the raw `getAnimations()` count, reduced-motion, the Console motion
  setting, and the WebKit/GTK/GPU facts. The desktop answers it through the new
  `runtime_graphics_info` command. The flag survives a reload in
  `sessionStorage` and the panel closes itself; nothing about the rendering
  path changes.

## [0.6.2] - 2026-12-04

### Changed

- Install dialog (#395): the transport is an explicit per-install choice —
  Automatic (recommended), Stream (ZIP only, resumes file by file) or Download
  archive — and the Stream card stays visible with the reason when it cannot
  run (non-ZIP archive, server veto, or disabled in Settings, with a link to
  the setting). The setup is split into Where / How it arrives / Disk cost, the
  header and actions stay fixed on short windows, and the progress view reports
  Done, speed, time left and files once, without the duplicated byte count or
  empty metric tile.

## [0.6.1] - 2026-12-03

### Changed

- First-run tour (#119/#393): the wizard follows the client flow — server,
  library, install and launch, cloud saves, controller and console, startup,
  administration for admins, done — and reads the live state of each step
  (connected profile, indexed games, install folders, sync switch, connected
  pads). Browser-irrelevant and admin-only steps are skipped. The desktop home
  now invites the player with a one-line “New here? Take the 60-second tour”
  strip instead of opening the wizard over the app, and Settings → Help gains
  “Replay the tour”. A advances, B steps back and Escape closes in console
  mode; open toasts move to the top while the tour is on screen.

### Added

- Launch at login and start minimized (#393): desktop Settings → Appearance →
  Startup gains two device switches. `launchAtLogin` writes one current-user OS
  entry through `tauri-plugin-autostart` (macOS LaunchAgent, Linux XDG
  autostart file, Windows `HKCU\…\Run`) carrying `--autostart`;
  `startMinimized` keeps that login start in the tray, while a manual launch and
  a console session always open the window. The main window is created hidden
  (`visible: false`) and opened by the setup hook, so a tray-only start never
  flashes; a forwarded login entry leaves a running instance's window alone.
  The Windows value is rewritten quoted, since `auto-launch` 0.6 writes a path
  with spaces unquoted. New command `set_launch_at_login`; paths and contents in
  `docs/STARTUP.md`.
- AUR publishing runs in the release: `release.yml` gains an `aur` job after
  `publish` (stable tags only) that runs `scripts/ci-publish-aur.sh` — it reads
  the release `SHA256SUMS`, bumps `pkgver` and the AppImage/icon digests,
  regenerates `.SRCINFO` in `archlinux:latest`, pushes `upgpkg: ludex-bin
  <ver>-1` and commits the refreshed packaging files back to `main`. Beta, RC
  and edge tags never touch the AUR, the job skips with a notice when
  `AUR_SSH_PRIVATE_KEY` is absent, and it fails with the public key to register
  until the owner adds it to their AUR account.

### Fixed

- Cloud saves on the desktop: every sign-in now persists the session in the
  native settings (`persist_session`), the sync reads the active profile's
  secret first, and a rejected session becomes an explicit "sign in again"
  state instead of a retried 401. Signing out clears the native session and the
  queued uploads, so nothing keeps uploading after logout.
- Update center on Arch/CachyOS: a package-owned binary is upgraded through the
  package manager, even when it is an AppImage. The AUR `ludex-bin` install now
  shows `sudo pacman -Syu ludex-bin` (or `yay`/`paru`) instead of an in-app
  replace that fails as root; a non-writable `/opt`/`/usr` install with no
  package owner keeps the verified binary and shows the `sudo install` command.

## [0.6.0] - 2026-12-03

### Added

- ROM dumps and native ports (#393): `ludex_core` identifies cartridge
  dumps from their headers (N64 game code/region/revision, GBA, NDS, GameCube,
  SNES) and `.nup` Switch 1/2 containers from the MIT format spec, with a
  byte-order-independent canonical SHA-256. The scanner and the upload path
  record the identity (`rom_identities` / `nup_identities`, migrations 0039 and
  0041), bare ROM upload lands in a ROM root, and `GET /api/games/{id}/recomp`
  matches it against the vendored catalog (Longshot, Recompia, Xenoblade and
  five N64 ports) with a `supported` / `differentBuild` verdict. The game page
  shows the match and, for CLI entries, drives the installed `longshot-builder`:
  check, build with the exact argv and streamed output, cancel, then register
  the produced binary as a `recomp` install that launches directly.
- Global save manager screen (#393): `/saves` lists every snapshot of the
  account with search, manual/auto/primary/conflict filters, one-click promote
  and unpromote, batch delete (conflicts refused) and a zip download; the rail
  badge counts open conflicts, and the desktop restores the promoted save.
- Server install (#393): `curl -fsSL …/install-server.sh | sh` and
  `irm …/install-server.ps1 | iex` one-liners, plus `ludex-server install`
  with the same interactive prompts and non-interactive flags, config-file
  precedence, a hardened systemd unit (or a user unit), `--status`,
  `--upgrade`, `--uninstall` and `--print-config`. Docker gets a standalone
  `compose.yaml` (image only, no clone) and a `docker run` one-liner.
- Windows server builds: `release.yml` gains a `server-windows` job that builds
  `ludex-server.exe` and `ludex-backup.exe` with the embedded web UI on
  `windows-latest` and attaches
  `ludex-server-<tag>-x86_64-pc-windows-msvc.zip` to the release before
  `SHA256SUMS` is generated, so the `install-server.ps1` one-liner installs a
  verified binary instead of stopping on the missing asset. `release.yml` gains a `server-windows` job that builds
  `ludex-server.exe` and `ludex-backup.exe` with the embedded web UI on
  `windows-latest` and attaches
  `ludex-server-<tag>-x86_64-pc-windows-msvc.zip` to the release before
  `SHA256SUMS` is generated, so the `install-server.ps1` one-liner installs a
  verified binary instead of stopping on the missing asset.
- Native-port setup in the desktop web UI (#393): a supported `cli` plate
  probes the catalogued builder, runs the project's own check and build on a
  local dump with the exact argv and streamed output, cancels cleanly, and
  registers the produced binary as a `recomp` install with Play. A missing
  builder writes `recompToolPaths` from a picker and keeps the guide as the
  secondary action; `guide` entries are unchanged. The demo build ships
  tool-found, tool-missing, check-fail and build-fail scenarios.
- Global save manager API (#393): `GET /api/saves` lists every snapshot for the
  signed-in account with keyset pagination, game title, device label,
  `isLatest`, `isPrimary` and the open conflict id. `POST
  /api/saves/{id}/promote` (and `DELETE .../promote`) maintains a per-game
  `save_primary` pointer (migration 0038) that `latest_snapshot` and the prune
  window now honour, so a promoted save is the one the next sync compares
  against. The per-game list and history mark the pointer target with
  `isPrimary`, and the desktop restore/sync picks that row instead of the newest
  one, so a promotion changes the next restore. `POST /api/saves/delete` batches
  up to 100 ids and refuses members of an open conflict; `POST
  /api/saves/archive` streams a zip of up to 50 snapshots.

### Changed

- Website (`apps/site`): dark is now the default theme (light stays available
  through a persisted toggle), with dedicated dark tokens instead of an
  inverted palette, an automated AA contrast check, and an OS-aware download
  card that recommends the Windows setup, the Linux AppImage or the macOS DMG.
  The docs stop advertising packages that do not exist: AUR `ludex-bin` is
  prepared in-repo but not published, `scripts/publish-aur.sh` performs the
  first push once an AUR account and key exist, winget and Scoop manifests are
  prepared but not submitted, and Homebrew stays blocked on a notarised DMG.
- Console art direction (`docs/console`): the player's three screens are now one
  composition each instead of a web page in a TV frame. **Home** is a single row
  whose selected game is a 16:9 printed hero card carrying its key art, title,
  one fact and the one install-derived action; the shelf continues beside it as
  covers, the key art is the full-bleed room behind the row and repaints with the
  ring, and the text-block hero, chip row, second action and top bar are gone.
  **Library** is the focused game's line (title, one fact, one action), a text
  shelf index and a wall of plates that fades at its fold. **Game page** opens on
  full-bleed key art, a hairline tab index and flat sections. The status bar is a
  floating line (monogram, where you are, clock, account), the legend is the only
  bar, and the demo build gets a deliberate 16:9 plate (moon, orbit hairlines,
  horizon ruler, grain and vignette) which also serves as every hero card's own
  drawing, so no screen shows a flat rectangle or a missing asset.
- Refreshed the `readme`, `docs`, `mobile` and `design-333` capture sets from the v0.5.3 demo build; the landing now reads the canonical sets plus the redesigned Console 2.0 Stage, and the duplicate version label in the header is gone.
- Rebuilt the GitHub Pages site (`apps/site`) as a product site: a new landing with real captures, quick-start install, browser/desktop/TV surfaces, honest GameVault/Playnite/Heroic differences, feature inventory and downloads; self-hosted Archivo, Instrument Sans and JetBrains Mono; a restyled Fumadocs shell; and fixed docs link rewriting plus paragraph-aware metadata descriptions. Canonical docs content is unchanged.
- Console shell follows SteamOS Game Mode (`docs/console/REDESIGN-SPEC.md`): global destinations moved out of the bottom band into a system menu on Menu/Guide (`M`) — Home, Library, Search, Downloads, Notifications, Collections, Settings, Diagnostics, Power — with a running game injected at the top. The status strip is status only (no server/IP, version, pad profile or second wordmark), the footer is a two-ended button legend, the Home chip row is gone, and one inset focus ring (3u light line over the room's ink) replaces the outside bracket everywhere. `Down` at the end of the games is now a dead end instead of a destination row.
- Dependency batch (Nov 30): `notify` 8.2.2 → 9.0.0 (workspace manifest, both
  lockfiles; the watcher API we use is unchanged), `zip` 9.8.1 → 9.8.2,
  `sha2` 0.11.1 → 0.11.2, `walkdir` 2.5.0 → 2.5.1, `rust-embed` 8.13 → 8.14,
  desktop `zstd` 0.14.4 → 0.14.5 and `sysinfo` 0.40.3 → 0.40.4; web
  `@tanstack/react-query` 5.108.4, `lucide-react` 1.81.0, `@playwright/test`
  1.65.1, `vitest`/`@vitest/coverage-v8` 5.1.2; GitHub Pages actions
  (`configure-pages` 6, `upload-pages-artifact` 5, `deploy-pages` 5) and the
  Docker web builder on `node:26-trixie-slim`.

### Fixed

- Desktop: a database written by a newer Ludex no longer exits silently. The app
  hides the window, shows a native dialog with the found and supported schema
  versions and the backup path, then exits non-zero (#394).
- Compatibility: a Windows game on a host without UMU falls back to an installed
  GE-Proton build or Wine instead of failing, and the plan sentence, the launch
  log and the header name the tool that actually ran.
- Security: bumped `sevenz-rust2` to 0.21.6 (RUSTSEC path traversal during
  extraction, fixed in 0.21.1) with a `../escape.txt` regression test. Ludex
  streams entries and applies its own entry-path guards, which stay the
  enforcement on that path.
- Console poster slots only take portrait art: a Steam app image resolves to the
  portrait capsule (`library_600x900.jpg`) and any landscape bitmap is measured
  on load and rejected in favour of the generated plate, so a 2:3 card can no
  longer show a cropped `header.jpg` banner.
- Restored the `no-control-regex` justification on `safe-url.ts` so `pnpm lint`
  stays at zero errors (matching C0 controls is the intent).

## [0.5.3] - 2026-11-25

### Added

- Content-hashed Steam portrait capsule (`library_capsule_2x` / `library_capsule`) and widescreen hero (`library_hero_2x` / `library_hero`) resolution via `IStoreBrowseService/GetItems/v1`, with PNG/JPEG/WebP header dimension sniffing so portrait covers are preferred over landscape fallbacks (#371).
- Interactive 5-game Home Hero Showcase with poster inset and switcher, 4-tile launcher telemetry strip, `16:9` "Ready to play" installed cards, and a Steam/GOG-style quick-launch game list in the left sidebar (#372).
- Library `Poster` (`2:3`), `Wide` (`16:9`), and `List` view switcher with `Compact` / `Standard` / `Large` card size controls, inline Genre picker, and streamlined 2-row sticky toolbar (#372).
- Full-bleed Console 2.0 Game Hub hero backdrop and screenshot gallery, plus `Recently played`, `Installed`, `Bookmarks`, `All games`, and `Collections` shelf tabs directly on the Console Stage (#372).
- Public landing & documentation site (`apps/site`) deployed to GitHub Pages (#370) and refreshed README for `v0.5` (#369).

### Changed

- Replaced the blurred-backdrop letterboxed `GameCover` fallback with clean full-bleed `2:3` poster art and optional `16:9` wide banner framing (#371).
- Upgraded `GameCard` with hover quick-Play/Update CTA overlay, floating bookmark control, single high-signal status badge, and clean rating chips (#372).
- Rebalanced Console 2.0 `.bp-stage-wash` and rail geometry for vivid full-bleed artwork and zero clipping from 720p to 4K, paired the monogram with `Ludex` in the status bar, and replaced the keyboard footer notice with `Keyboard and mouse` (#372).
- Elevated Game Detail hero with a Steam-style Action & Telemetry Ribbon, removed the duplicate desktop bottom download strip, and auto-hid the completed Getting Started card on Home (#372).

## [0.5.2] - 2026-11-25

### Added

- Competitive roadmap (`docs/COMPETITIVE-ROADMAP.md`, #351), library saved
  filter presets (`Ready to play`, `Unplayed backlog`, `Top rated`,
  `Short sessions`, plus custom presets) and `Surprise me` backlog picker
  (#348), per-game personal notes, and the Storage Space Manager under
  Settings → Storage (#349).
- Page-by-page UX & UI audit (`docs/UX-UI-AUDIT-2026-11.md`, #354, #355).

### Changed

- Unified default vs power-user progressive disclosure (#347): game launch
  and global settings hide deep technical panels by default behind a single
  Power-user mode toggle while keeping search and deep links working.
- Removed inert `eslint-disable` directives and extracted cohesive modules out
  of `sections-device.tsx`, `game-detail.tsx`, and `library.tsx` (#350).
- UX upgrades (#354): fixed topbar random-game filter forwarding on `/library`,
  added Your profile and Keyboard shortcuts to the account menu, fixed Settings
  deep links across Community/Friends/Profile/Remote/Home, gated destructive
  friend removal behind confirmation dialogs with toast feedback, kept Sort
  visible in the sticky desktop Library toolbar, and internationalized
  remaining hardcoded English strings across all 10 top-10 locales.
- UI polish (#355): unified card, callout, chip, and action surfaces to the
  ARC × Swiss/Bauhaus radius and border tokens (`rounded-[var(--r-md)]` /
  `--r-sm` / `--r-xs`), replaced raw loading pulses and alert blocks on Remote
  installs with `<Skeleton>` and `<ErrorState>`, dropped monospace from human
  collection owner names, and framed the 404 screen with the editorial signal
  accent.

### Fixed

- Game page synopsis clamping with expandable toggle, portrait cover handling
  for landscape legacy art, and Home hero backdrop fallbacks (#353).
- Linux ProtonDB badge now renders on the game detail page with native tier
  support and Steam App ID fallback lookup for IGDB-matched titles (#360).
- Rolling `edge` desktop CI uploads now prune stale platform assets so the prerelease stays under GitHub's 1000-asset limit.

## [0.5.1] - 2026-11-24

### Security

- Expiring accepted risks closed (#345): desktop `zip` 2.6.1 → 9.8.1
  (CVE-2026-115905/115909), `libsqlite3-sys` 0.30.1 → 0.40.0 via `sqlx` 0.9.1
  and desktop `rusqlite` 0.43 (RUSTSEC-2026-0459), `tokio-tar` 0.3.1 removed as
  an unused dependency (CVE-2025-62518) and `cookie` 0.18.3
  (RUSTSEC-2026-0594). `.trivyignore.yaml` is empty; the desktop advisory job
  is blocking again, with `chrono`/`humantime` and five desktop-only
  unmaintained build/toolkit advisories accepted until 2027-04-15.

### Security

- Security and quality sweep: bounded optional JSON bodies on the share-access
  and VirusTotal test endpoints to 64 KiB via `OptionalJsonBody<T>` with
  `deny_unknown_fields`, validated repository/tag inputs and HTTPS redirects in
  `scripts/check-packaging.mjs`, upgraded the Docker image from Debian bookworm
  to Debian trixie without `curl` (replaced by a built-in
  `ludex-server healthcheck` subcommand), and cleared the open CodeQL and
  Trivy image alerts.

## [0.5.0] - 2026-11-24

### Added

- Generalized design system (#333): the whole app now uses the ARC x Swiss/
  Bauhaus x shadcn system — eight presets (speranza default, bauhaus, braun,
  telemetry, blueprint, olive, kyoto, studio) with the five new tokens
  (`info` and the four-band hardware stripe), dual C1/C2 custom pickers with
  contrast validation and `.ludex-theme` compatibility, Inter/Instrument Sans
  with JetBrains Mono strictly reserved for numeric/technical data, 1px borders
  and surface-luminance depth (no glow, no heavy glass), an app-wide type scale,
  Swiss tables, segmented gauges, telemetry strips, a 236px sidebar and clean
  game covers. Console 2.0 follows the same tokens with one focus-mark owner,
  TV remote keys, the native game surface, install modal, power sign-out, a
  full downloads surface, a notifications sheet and an honest offline mode;
  TV baselines are captured at 720p/1080p/4K and the new strings are translated
  for the nine top-10 locales.

## [0.4.29] - 2026-11-23

### Added

- Portable Linux game bundles (#332): an installed Linux game gets
  `run.sh`, `install.sh`, `ludex-game.json` and `support/README.txt`, so the
  folder can be moved, renamed or copied to another machine and launched
  without Ludex. Scripts re-root from their own directory (no absolute Ludex or
  `$HOME` path), quote spaces/unicode, pick a bundled runtime then umu-run,
  GE-Proton/Proton or wine, keep the prefix inside `support/`, and refuse a
  foreign manifest, missing executable or missing runtime (with the exact
  packages per distro, never a false success). Generated files win over
  archive-shipped ones; the desktop exposes "Create portable Linux bundle" with
  a size estimate, destination copy (prefixes skipped) and progress, and new
  installs generate it automatically. Golden scripts + shellcheck in CI.

### Fixed

- The ingest E2E uses a unique title per attempt and reloads the library once,
  so a slow index or a Playwright retry no longer leaves two Done jobs (strict
  mode violation) or fails on a stale library page.

## [0.4.28] - 2026-11-23

### Changed

- Dependencies refreshed as one batch with the required code adaptations:
  `jsonwebtoken` 9 → 12 (aws-lc-rs crypto provider, `from_secret` now returns a
  `Result`; legacy HS256 tokens still decode and an empty HMAC secret is
  rejected), `zip` 9.8.1, `bytes` 1.12.2, `uuid` 1.29.3, `crc32fast` 1.5.5,
  desktop `tauri` 2.12.7 / `tauri-build` 2.7.6 / `sha2` 0.11, and the web
  toolchain (`@tauri-apps/api` 2.12.5, `@tauri-apps/cli` 2.12.6,
  `react-router-dom` 7.18.6, `typescript-eslint` 8.73.0, `vitest` and
  `@vitest/coverage-v8` 5.1.1); `url` 2.5.9 fixes RUSTSEC-2026-0592. The
  dependency-review action moves to v5.0.1.

### Fixed

- The fake systemd-inhibit test retries `ETXTBSY` when a freshly written wrapper
  is still held open, instead of failing the desktop suite on a loaded runner.

## [0.4.27] - 2026-11-20

### Added

- Per-game audio output routing (#289): sinks are discovered through
  PipeWire/Pulse (`pactl`), a per-game sink plus a global override are applied
  after spawn by moving the game's sink-inputs keyed by its PID tree, a Test
  action plays a short tone on the chosen device, and a device that disappeared
  falls back to the profile default with a notice instead of muting the game.
  Console mode owns its volume OSD (pad and media keys) instead of the
  desktop's.
- Optional shader warm start after install (#293): a bounded, cancelable
  background job launches the game once through its normal compat plan with
  every DXVK/VKD3D/Mesa cache pinned under the app data dir, stops on exit, a
  cache-growth plateau or the budget, reports the per-game cache size and last
  prepared date, and can clear the cache; a failed preparation never blocks the
  game. `docs/SHADERS.md` documents what a true headless precompile cannot do.
- Save continuity across Windows and Linux (#294): a logical save identity
  (game + root kind + relative path) replaces absolute paths, resolved per
  platform including `Documents/My Games`, OneDrive redirection, case-only
  differences and CRLF normalisation; ambiguous mappings ask once, a root that
  exists on one platform is labelled as such instead of "missing".
- Save manager (#295): per-session restore points captured on exit (retention
  window, newest and pinned points always kept), one-click rollback that
  verifies the archive and keeps a `pre_restore` copy, server snapshot history
  and restore receipts (migration 0036, desktop schema V27) and a "My saves"
  panel with last local change, last synced, device, size and restore actions.
- Multi-device save conflict policy (#296): a shared decision chain — content
  hash, per-game "always prefer this device", strict descendant with the game's
  counter as a veto, clock-skew guard — that never overwrites: both sides are
  kept, the loser becomes a restore point, the choice is offered side by side,
  and an offline upload is re-evaluated against the current server bytes on
  reconnect (migration 0037, desktop schema V28).
- Per-game launch auto-configuration (#297): a rules engine turns exe metadata,
  engine, GAMEID, archive origin and GPU/driver into a launch plan shown as one
  sentence, persisted per game and overridable field by field; prerequisites
  run automatically with progress and cancel, and a failing plan signals the
  auto-revert path instead of looping.
- Auto-revert and diagnostics bundle (#298): a failure is classified (no first
  frame inside the budget or a known fatal exit), the second consecutive
  failure with the same profile rolls back to the last working plan and says so
  in one sentence, and a pad-reachable action produces a redacted zip with the
  per-launch logs, resolved plan, prefix health, GPU/driver/UMU/Proton versions
  plus a prefilled report link.
- One settings surface with three tiers (#299): a computed "ready" state with a
  single fix action, six curated per-game switches each with a translated
  reason (wrapper, frame limit, HDR, adaptive sync, overlay, audio device), and
  the existing launch options behind a device-local "unlock advanced view".
- Declarative per-game profiles (#300): a versioned TOML document per game
  (launch plan, display, prerequisites, notes, version stamps) exported without
  absolute paths or usernames, imported as a proposal that shows the diff
  before writing, unknown keys preserved, and a pure diff for "what changed
  since it worked".
- Virtual gamepad per game (#315): a Linux `uinput` device that the launched
  game opts into, fed by the pad Ludex already selected, with every physical
  joystick hidden from SDL only once the virtual device exists; a missing
  `/dev/uinput` or permission falls back to the untouched pad environment with
  a launch-log warning, and Settings → Controllers shows the host state.
- Compatibility rules database (#301): a shipped, versioned TOML rule set with
  a detached minisign signature, background refresh, atomic cache, local
  overrides first, schema validation with no dead keys, and a read-only "why"
  panel that names the rule, its confidence and its human reason.
- Preferred controller per game (#314): a read-only inventory of the pads,
  wheels, mice and keyboards the game will see (VID:PID, js index), a per-game
  preferred pad, and the SDL ignore list for every other joystick at launch,
  with a warning instead of a hidden-everything launch when the device is gone.

### Fixed

- Portable Linux installs update themselves (#312): the install kind is decided
  at update time (AppImage, package-managed, bare ELF), the portable path
  verifies the release signature and SHA-256, replaces the binary atomically
  with a rollback and keeps the old one, explains a non-writable target with
  the exact manual command, and logs every step; the generic "Failed to
  install package" is gone.
- 32-bit Vulkan readiness no longer reports a false positive on Arch (#313):
  an arch-agnostic ICD resolvable by the 32-bit loader counts as OK, the
  guidance no longer suggests a package transaction that could remove working
  driver modules, and `docs/HOST.md` names the accurate manual check.
- Webhook deliveries are matched by event in the integration tests, so a
  concurrent `user.created` delivery can no longer make the suite flaky.

## [0.4.26] - 2026-11-19

### Added

- Libraries on removable and network mounts (#290): mount-aware roots with one
  automount attempt, an offline state that keeps rows and resumes without a
  full rescan when the mount identity is unchanged, a per-root free-space floor
  (migration 0035) with the archive×1.1 preflight, a paused-not-corrupted
  install when a drive disappears, and a journaled verified "move install to
  another library" (desktop schema V25).
- Streaming host prerequisites (#291): a "Stream to another device" wizard that
  detects Sunshine, self-tests the capture stack with distinct messages, writes
  only `output_name`/`stream_audio`/MTU-derived `packet_size` with a
  byte-identical backup and revert, opens exactly the Sunshine port ranges
  through ufw/firewalld/nftables, and pairs through the API (windowed fallback).
- Capability-aware HDR and adaptive sync (#292): per-output DRM/EDID probing
  (VRR, HDR, max refresh, colour depth) and two per-game switches applied only
  through nested gamescope, with the exact reason shown when unavailable.

### Fixed

- A compressed ZIP entry can no longer hang a resumed stream install (#309):
  the server refuses an expensive resume with `409 entry_resume_restart` +
  `X-Ludex-Entry-Resume: restart`, the client restarts that entry once from 0
  (`?restart=1`) and never loops or commits a short file; stored entries keep
  their `206` range resume.
- Reverse proxies no longer buffer the entry stream (#310): stream responses
  carry `Cache-Control: … no-transform`, `X-Accel-Buffering: no` and
  `Incremental: ?1`, and the documented Caddy matcher keeps `encode` off the
  streaming routes for versions before 2.11.7.
- A missing configured executable no longer discards a completed extraction
  (#311): Ludex detects another `.exe` or commits with the executable unset and
  a warning; the staging folder is kept and the job ends `done`.
- The machine stays awake while Ludex is downloading, verifying, playing or
  streaming (#288): one `systemd-inhibit` lock, released on the last job and
  after the configurable grace window, with a dismissible banner and Console
  notice.

## [0.4.25] - 2026-11-19

### Added

- Host preflight and runtime bootstrap (#285): probes GPU/driver, Vulkan (64/32-bit),
  WebKitGTK 4.1, UMU, Proton, gamemode, MangoHud and gamescope, classifies each
  finding with a human sentence, and can install the missing packages per distro
  family (pacman/dnf/apt/zypper) behind an explicit consent screen through
  `pkexec`; drivers are never installed, the result is persisted, and the Host
  settings section + first-run prompt surface it (`docs/HOST.md`).
- A bootable console session (#286): a shipped `ludex-console.desktop` Wayland
  session plus a "Boot straight into console mode" toggle that detects
  SDDM/GDM/greetd/LightDM, writes the autologin config with byte-identical
  backups, dry-runs the plan, reverts safely, refuses ambiguity and warns when
  the seat is not a wayland active session (`docs/CONSOLE-SESSION.md`).
- Per-game Gamescope display profiles (#287): desktop default stays a no-op;
  a profile wraps native/Wine/UMU/Proton launches with capability-checked
  `gamescope` flags (`-w/-h/-r`, `--filter`, `--hdr-enabled` only when the
  installed build advertises them), falls back unwrapped with a reason, keeps
  the launch log and stores the profile in schema v24 (`docs/GAMESCOPE.md`).

## [0.4.24] - 2026-11-19

### Fixed

- Game launches from the AppImage no longer inherit the bundle environment
  (#278): `PYTHONHOME`, `PYTHONPATH`, `LD_LIBRARY_PATH`, `LD_PRELOAD` and the
  GTK/GIO loader variables are removed for spawned compatibility tools and the
  `/.mount_*` entries are dropped from `PATH`, so `umu-run` (a Python zipapp)
  and its OpenSSL load the host libraries; host installs keep their
  environment unchanged.
- Proton launch mode runs the chosen Proton build through UMU when UMU is
  installed (#279): the selection becomes a UMU launch with `PROTONPATH` set to
  the chosen build, honouring a non-default preferred Proton; bare `proton run`
  remains only as the fallback when UMU is absent.
- Every compatibility launch now writes
  `<appDataDir>/logs/launch-<game>-<session>.log` with the wrapper's
  stdout/stderr (header with tool/prefix/exe/GAMEID, 512 KiB tail cap, five
  files kept), and an immediate exit logs the file path plus a cause hint
  (#280). `docs/LINUX-GAMING.md` covers the AppImage environment, the
  Proton/UMU routing, exit codes (including 53/0x35), the ~30 s `noWindow`
  budget and Unity + OnlineFix/StubDRM troubleshooting; game-emulator exits
  remain outside Ludex's control.

### Added

- Native `.rpm` bundles in releases (#281): the Linux desktop job builds
  `appimage,deb,rpm`, so Fedora/RHEL users get a normal package install and
  avoid the AppImage `/.mount_*` environment leaking into spawned games
  (cf. #278). `docs/INSTALL.md` and `docs/install/linux.md` list the channel.

## [0.4.23] - 2026-11-18

### Added

- Packaging and the install page (#277): an AUR `ludex-bin` package (pinned
  AppImage, `/opt/ludex` + `--appimage-extract-and-run` wrapper, desktop entry
  and icon, no scriptlets) with a generated `.SRCINFO`, a dependency-free
  `check-packaging` (offline consistency + digest against the release
  `SHA256SUMS`, `.SRCINFO` drift), an Arch-container CI job (makepkg/namcap),
  `docs/INSTALL.md` for every channel, and release assets for `install.sh`,
  `install.ps1`, `ludex-bin.PKGBUILD`/`.SRCINFO`.

### Added

- One-line installers (#275, #276): `install.sh` (POSIX, minisign-verified
  `SHA256SUMS` before the AppImage is fetched, `libwebkit2gtk-4.1` preflight,
  per-user install with desktop entry and uninstall record, stable/edge
  channels, refuses non-x86_64) and `install.ps1` (Windows, SHA-256 plus
  minisign when present, per-user NSIS `/S`, `-WhatIf`/`-Uninstall`, explicit
  SmartScreen/Authenticode note). Both have fixture test suites and CI jobs.

### Fixed

- Save detection works with the official Ludusavi manifest again (#236): the
  parser now understands the manifest's `files:` mapping shape (not only the
  legacy sequence), reads the 17.8 MB file in bounded chunks (250k games,
  64 MiB file, 4 MiB per entry, 16M YAML nodes, no anchors/aliases) with a
  per-path cache, and rejects oversized input with the real numbers instead of
  reporting no saves. Measured on the 2026-11-18 file: 53,557 games, Hades 3
  file paths, Stardew Valley 6, peak RSS ~140 MB (was 670 MB), cached read 1.4 s.

## [0.4.22] - 2026-11-17

### Fixed

- The file-manifest benchmark reads its download log with tab separators, so a
  corrupted file whose path contains spaces is reported as detected and
  re-downloaded instead of being counted as a pass (#273); `cargo deny` accepts
  the two unmaintained-advisory ids (chrono, humantime) with review dates and
  documented reasons, so the security gate is green again.

### Changed

- The 50.9 GiB homelab campaign for #231 is recorded in `docs/PERFORMANCE.md`:
  classic 2,942.9 s and 106.8 GiB peak client disk vs manifest 1,453.7 s and
  53.4 GiB peak, 2.02x end to end (the issue gate is 1.5x), with the resume and
  corrupted-file recovery cases verified in the same run.

## [0.4.21] - 2026-11-17

### Fixed

- The file-manifest benchmark works end to end (#231): the peak sampler no
  longer hangs the command substitution, the extract poll uses POST (the GET
  form answered 405 and retried forever), and the corrupted-file phase reports
  detection when the file is re-downloaded and repaired instead of only when
  the pass fails. Validated on a 128 MB archive: classic 1.49 s vs manifest
  0.66 s, resume keeps the completed file, corrupted file detected and
  re-downloaded; the 40 GB gate is unchanged.

## [0.4.20] - 2026-11-16

### Changed

- Console wallpaper cost (#270): the full-screen `filter: blur()` layer is baked
  once into a 256×144 plate off the rail's path, so a scroll composites a small
  static texture instead of re-running the Gaussian; measured p95 50.1 → 33.4 ms
  at 1080p and 4K scroll long tasks 6–11 → 0–1, with the wallpaper still
  visible (`docs/console/PERFORMANCE.md`). Closing the quick-actions sheet now
  re-focuses after the scope restore, so the ring no longer drops.

### Added

- Extracted-cache operations UI (#231): an admin cache screen shows on/off,
  budget vs used, entries with size/files/last use and per-entry eviction
  (optimistic, rolled back when a download holds the entry), plus a
  "Prepare file transport" action on a game version that starts the server
  extraction and follows its progress to ready/failed.

## [0.4.19] - 2026-11-16

### Changed

- Server structure (#237 wave 4): the archive transport moved into
  `crates/ludex-server/src/transfer/` (range/If-Range, local serving, object
  proxying, tar/ZIP streams), `AppState` is grouped into subsystem `Arc`s, the
  3,300-line `routes/games.rs` is split by concern under `routes/games/`, and
  every router declares its own OpenAPI operations next to its handlers. The
  OpenAPI document is byte-identical before/after (sha256 496a3fa6…, 624,151
  bytes) and the equality test stays green.

### Changed

- Contract and frontend hygiene (#237 waves 1 and 5): API response DTOs have a
  single definition in `ludex-core::models` (server re-exports, desktop shadow
  types deleted), `apps/web/src/lib/types.gen.ts` is generated from the live
  OpenAPI document with a `Types (generated, up to date)` CI gate, the desktop
  `saves/` and `update/` lanes and the server `saves/` module are real module
  directories, `bridge.rs` is enforced as the only `ludex_core::` seam, and the
  controller/queue fixtures are shared by the Rust and web suites; the web now
  has one `lib/query-keys.ts` factory, `lib/api.ts` as the only fetch adapter,
  and one `useInstallAction()`/action matrix used by cards, game page, Console
  and the install dialog.

### Fixed

- The parental-control test no longer races the startup scan: it asserts the
  age filter with `status=all`, so an archive-less fixture row being marked
  missing by the scanner can no longer turn the test red (#parental flake).

### Added

- Console evidence (#270): the fake-pad suites now run every gate (overlay
  single-dispatch, 24u type floor, Cabinet rules, no desktop leaks), a new
  opt-in probe measures boot-to-home, rail frame deltas, long tasks, JS heap and
  rAF chains at 1080p/4K, and the WebKitGTK spike + Windows/Sunshine hardware
  checklists are documented in `docs/console/`.

### Changed

- Install pipeline split (#237): the 8,598-line `install.rs` becomes
  `install/{job,plan,scheduler,source,download,files,verify,commit}` with the
  transport primitives in `net/{retry,progress,cancel}`; the 828-line
  `execute()` is a small orchestrator over named stages, behaviour unchanged
  (installed-tree digest pinned by a gate test), and the module map is in
  `docs/DESKTOP-INSTALL.md`.

## [0.4.18] - 2026-11-16

### Added

- Console power and window policy (#269): the Power surface runs the real
  commands (sleep, restart, quit) with an installs-in-flight guard, and one
  shared window policy drives fullscreen, tray and close behaviour on desktop
  and Console.
- Console end-to-end evidence (#270): a fake-pad harness drives the real
  `/console/*` shell in Playwright (pad traversal, activation, back/escape),
  with visual and anti-slop specs covering 720p/1080p/4K and a checksummed
  evidence manifest.

### Changed

- Console 2.0 Cabinet design system (#268): Studio/Soft/pastels and the
  six-layout picker are gone, replaced by four rooms (Night, Projector,
  Daylight, Arcade) driven by eight device-local knobs with a live preview;
  depth comes from luminance on one static wallpaper, the signal yellow is the
  only chromatic event, all console text follows the 24/28/34/56u scale
  (>=7:1 contrast measured across rooms), and the wordmark ships a Console cut
  plus a monogram for the bar.

### Added

- Console 2.0 shell (#267): a lazy `/console/*` shell (home, library, game,
  settings, downloads, search, power) with its own gates and notice surface,
  desktop globals kept in the desktop shell, a single input owner (one polling
  loop, a focus/scope stack, one press = one action with the overlay open), a
  `console_v2` device flag, per-job progress folding instead of full refreshes,
  library pagination past 200 items, and the 2,748-line screen split into
  shell/routes/input/surfaces. `/bigpicture` redirects; boot to home ~0.5 s.

### Security

- CodeQL triage (#266): all 36 remaining alerts are resolved and the Security
  tab is at zero open — path injection is confined by the new `paths` module
  (single components, lexical and canonical containment), archive password
  errors and tokens no longer appear in logs, VirusTotal enforces HTTPS, temp
  files/races/regex/origin checks are fixed in the scripts, the web has a single
  `SafeUrl` boundary for `src`/`href`/redirects, and the two request-forgery
  sinks build their IGDB URLs from compile-time endpoints. Each dismissal names
  its sanitizer and proving test in `docs/SECURITY.md`.

### Changed

- Data safety (#237): desktop migrations run in a single transaction with a
  pre-migration `VACUUM INTO` snapshot (three kept), and a downgrade guard
  refuses an unknown newer schema; the server gained `db::with_tx` with
  `BEGIN IMMEDIATE` on SQLite and one per-backend unique-violation mapper used
  by the multi-write sites; playtime sync is now an idempotent outbox keyed by
  message id (desktop retry/backoff, server receipts, migration 0034).

### Changed

- Frontend performance and hygiene (#237): Downloads exposes selector hooks
  over an external store with value reconciliation and a 2 s poll only while an
  install is active and the window visible, so the 1 Hz whole-product repaint is
  gone; the entry bundle drops from 2.17 MB to 997 kB (568→248 kB gzip) via lazy
  admin/console routes, vendor chunks, compile-time mock exclusion and locale
  chunks out of the precache; the API client has a 30 s timeout; game cards and
  console rows are memoised; ESLint (flat config) and render/timeout tests are
  in place.

### Security

- Artwork and metadata fetches are SSRF-guarded (#237): a shared `UrlGuard`
  enforces http/https, rejects private/loopback/link-local/CGNAT/metadata/
  multicast addresses (IPv4 and IPv6), follows redirects manually with a fresh
  check per hop, pins the connection to the validated IP, and caps body size,
  content type and timeout; a refused URL is skipped without failing the apply.

### Changed

- Console polish (#237): Studio is the default appearance (Soft stays opt-in and
  no longer forces cream/coral or disables the theme row), console typography
  scales with `--bp-u` to the 10-foot rule (label 28 px at 1080p, 56 px at 4K)
  with a regression test, pads traverse real dialogs and close with B, route
  changes set `document.title` and focus the screen heading, the game page opens
  at the top on mobile, and 163 arbitrary px sizes moved to the type scale
  (1768 remain, documented).

## [0.4.17] - 2026-11-16

### Changed

- Files are hashed while they are extracted (#240): ZIP (sequential and
  parallel workers), 7z (crate and native) and RAR stream every byte into a
  per-file SHA-256, so the install manifest no longer re-reads the whole
  installed tree; the verified archive digest is stored as
  `trusted_archive_sha256` (schema v22) and the fallback `build_manifest` stays
  only for legacy installs and repairs.

## [0.4.16] - 2026-11-16

### Added

- Flagship repository presentation (#262): the README is rewritten with badges,
  a feature tour, Docker/desktop quick start, a Mermaid architecture diagram,
  the install-flow explanation, a docs index and an honest roadmap, plus
  `docs/REPO.md`, `docs/SCREENSHOTS.md` and asset rules.
- Screenshots and assets are automated (#265): 16 fresh captures and a social
  preview under `docs/assets/`, a manual screenshots workflow, and a docs asset
  checker wired into CI.

### Changed

- CI and repository hardening (#263): coverage jobs (Rust workspace, desktop
  crate, web) with Codecov flags, Trivy filesystem/image scans with a reviewed
  allowlist, CodeQL for Rust and TypeScript, cargo-deny + pnpm audit +
  dependency review, CycloneDX SBOMs on release, and an idempotent
  branch-protection script documented in `docs/CI.md`.
- Release automation (#264): curated notes generated from the changelog with
  contributor credits, `SHA256SUMS` + minisign signature, a draft-then-publish
  flow, and stable/edge channel guards (edge always a prerelease, `latest.json`
  can never point at edge).

### Fixed

- The file transport works in local mode (#241): the embedded server enables
  the extracted cache by default with a bounded budget (Settings → Downloads,
  default 50 GiB), so the automatic download policy can pick the manifest path;
  remote/server deployments keep the env opt-in and a disabled cache still falls
  back silently to stream/classic.

## [0.4.15] - 2026-11-16

### Changed

- The launcher-style download is the automatic default (#235): `downloadPolicy`
  (`automatic | stream | classic`, default automatic) resolves per version —
  server file manifest when available, else ZIP stream, else classic archive
  with the honest preflight copy; probe misses fall back silently and only
  mid-install failures are shown; `downloadStaging` now defaults to the install
  volume (no SMB re-read) with migration of the old default, and the legacy
  `installTransport` setting migrates automatically. The actual file transport
  stays gated on the #231 server flag until its benchmark.

### Added

- Optional periodic VirusTotal re-check (#239): an admin policy
  (`{enabled, intervalHours, includeMalicious}`, default off) with a
  server-side worker that re-scans versions whose cached report is older than
  the interval, oldest first, skipping `malicious` unless opted in and never
  exceeding the 4/min + 500/day budget; the integration page shows next/last
  run and the last error, and policy/run are audited.

### Changed

- CI and desktop robustness (Wave 0 of #237): CI now runs the desktop crate's
  fmt/clippy/check/tests and a Windows `cargo check` on PRs; the settings save is
  atomic (temp + fsync + rename, `.bak` recovery) and local-mode pending installs
  refresh their server URL on resume; pre-existing desktop clippy findings were
  fixed. (#237 remains an open program for waves 1–5.)

### Fixed

- A download crash can no longer brick startup (#234): the desktop release
  builds with `panic = "unwind"` (+5.3 MiB), install/resume/verify workers run
  under `catch_unwind` so a panic becomes a job error (keeping `.part`/staging)
  instead of killing the app, a persisted two-strike startup circuit breaker
  parks a job that crashed the app twice ("Resume disabled after repeated
  crashes…"), markers are cleared after 15 s healthy or a clean exit, manual
  resume resets the streak, and `LUDEX_SAFE_MODE=1`/`--safe-mode` skips
  auto-resume.

### Changed

- VirusTotal bulk scans keep running across routes (#238): the 4/min queue is
  an app-level provider mounted above the router, so leaving Admin → Games no
  longer stops it; it dedupes ids, appends on a second start, keeps the ETA and
  stop control, invalidates admin games/integration/game reports and toasts from
  any route, with a small admin indicator in the shell.

## [0.4.14] - 2026-11-15

### Changed

- Classic extraction is much faster (#232): ZIP entries extract in parallel
  (up to 8 workers, measured 3.8× on 8 vCPU), 7z uses a system `7z`/`7zz` with
  `-mmt=on` when present (measured 4.8–5×, clean fallback to the crate), RAR
  stays sequential and says so, 4 MiB buffers and pre-created directories
  reduce I/O, extraction reports entries/bytes per second and a real ETA, and
  cancel stops within ~10 ms while keeping staging. The inflate-backend
  alternative (zlib-ng, 1.1×) was measured and rejected.

## [0.4.13] - 2026-11-15

### Added

- Server-side extracted cache and file-manifest transport, prototype and off by
  default (#231): with `LUDEX_EXTRACTED_CACHE=1` the server extracts an archive
  once into a content-addressed cache (per-file SHA-256 manifest, modes, empty
  dirs, TTL/LRU/budget eviction, dedup, leases), serves files with
  Range/If-Range and a per-file hash, and exposes admin cache controls;
  `scripts/bench-file-manifest.sh` compares classic vs 4/8 parallel file
  downloads on a 40 GB 7z so the 1.5–2× gate can be measured before enabling it.
- File-manifest install transport on the desktop, opt-in (#231): an
  `installTransport` setting (classic/auto/files) downloads a validated manifest
  with 4–8 parallel workers, per-file Range resume and SHA-256, commits through
  temp + fsync + rename (never an archive, never client extraction), resumes
  after a restart via schema-v20 checkpoints, charges the #222 ledger, reuses
  the `verifying` phase, and falls back to classic with a visible message; the
  default stays classic until the 40 GB benchmark clears the 1.5–2× gate.

## [0.4.12] - 2026-11-15

### Added

- Console has a soft, Switch-like appearance (#229): a new `soft` theme
  (cream surfaces, restrained coral accent, soft shadows, rounded tiles), static
  backdrop blur on the chrome, artwork/gradient backgrounds, a radius scale and
  curated accents. Console → Settings → Appearance exposes Soft/Studio, accent,
  background and corners with instant preview; `prefers-reduced-transparency`
  and `prefers-contrast` fall back to opaque/high-contrast surfaces.

- Any controller is usable with a remembered profile (#230): a stable USB
  vendor/product fingerprint (or a normalised-name hash), a device-local
  `ludex.controllers.v1` store, per-device profile assignment (Auto/Account/
  Game/Preset), glyph themes including Switch/Numbers and Steam Input virtual
  pads, A/B swap, and a controller manager listing connected and remembered
  pads. Non-standard mappings get a safe generic fallback (hat/trigger aware)
  and a "Reset to automatic" escape instead of a dead end.

## [0.4.11] - 2026-11-15

### Added

- VirusTotal scanning (#224): admins store a VirusTotal API key (AES-GCM at
  rest, `LUDEX_VIRUSTOTAL_API_KEY` override, masked fingerprint, test/save/
  delete), scan archives by their full SHA-256 (nothing uploaded by default)
  with a persisted 4/min + 500/day budget, cache TTLs, single-flight dedupe and
  distinct invalid-key/quota/outage errors. Verdicts are
  clean/suspicious/malicious/not_found/unknown and never turn unknown into
  clean; audit `game.scanned`. The UI shows a badge and a detail popover (stats,
  top detections, permalink, Scan now), an admin Integrations page with quota, a
  Scan action/column and "Scan unscanned" queue in Admin → Games, an explicit
  per-file upload (≤32 MB direct / ≤650 MB via upload URL, consent-gated, never
  automatic), and a non-blocking warning before installing a flagged archive.

## [0.4.10] - 2026-11-15

### Added

- Console mode rename and first motion pass (#229): user-facing "Big Picture"
  is now **Console mode** (the Sunshine publisher is **Console app**); a dry
  `click` cue replaces the air-sweep chrome sounds while the loved tile-move
  and launch cues are byte-identical and hash-guarded; overlay, panels, screen
  push and the launch handoff use interruptible springs, and launching a game
  plays a full-bleed cover handoff with a hold frame until the session starts.
- Overlay diagnostics (#228): the panel now shows the effective gesture, the
  listener backend/running state, controller count, last button, buttons seen,
  the forced floating-window result and monitor. "Send test overlay" forces the
  real window instead of silently rendering in-app.

### Fixed

- `--console` now works while Ludex is already running (#227): the
  single-instance handler parses the forwarded argv and promotes the running
  process to the console session (undecorated fullscreen, tray removed,
  `/bigpicture`), instead of only focusing the desktop shell. A `--windowed`
  variant is honored, and a launch receipt before Tauri starts proves a
  swallowed launch.
- The overlay default is the LB+RB+Start chord on Windows (the Guide button is
  not exposed by WGI), a stored `doubleHome` is migrated, a failed window
  attempt no longer leaves a phantom-open state, and closing the overlay no
  longer hides Ludex. Tracing is mirrored to `{appDataDir}/logs/ludex.log`.

## [0.4.9] - 2026-11-14

### Added

- Download transport is visible before the first byte (#226): every version
  payload now publishes `archiveFormat` and `streamSupported`, the install
  dialog states "Streaming entries, no archive kept" for ZIP and "Download the
  archive, then extract" for 7z/RAR, and a non-ZIP stream fallback names the
  format instead of a generic message.
- New `downloadStaging` setting (`configured` | `installVolume`, #226): staging
  the archive next to the install root avoids writing it to a NAS and reading it
  back over SMB for SHA-256 and extraction. The disk ledger and peak estimate
  follow the chosen volume; an existing resumable `.part` is never relocated.

### Fixed

- Finishing an install leaves exactly one folder (#225): the startup sweep now
  runs after interrupted jobs are rebuilt, covers every configured install
  root and the legacy `slug-staging-<id>` name, and never deletes a staging
  folder a resumable job still owns. A successful job removes its own staging
  and stale siblings, an adopted stream checkpoint is committed from the folder
  it actually wrote to, and the library scanners no longer index staging
  folders as games.
- Downloads history shows one row per game (#225): an active job hides its
  history row, superseded attempts are hidden, and older terminal rows collapse
  to the newest `done` or newest attempt. Verifying/finalizing rows use an
  indeterminate bar instead of a frozen 100%, and a queued job no longer shows
  a misleading `0/N files`.

## [0.4.8] - 2026-11-13

### Added

- Disk space is reserved before a download (#222): a per-volume ledger projects
  the archive + extraction peak (1.5x when unknown, 5% + 2 GiB margin), refuses
  or parks jobs in a "waiting for space" state naming the volume and numbers,
  re-checks before extraction, keeps the `.part` on ENOSPC and shows ledger
  totals in Settings.

- Installs are pipelined (#221): the download slot is separate from the single
  extract slot, so the next queued game downloads while the current one
  verifies/extracts (`prefetching`), with queue order preserved, stream installs
  holding both slots and every start gated by the space ledger.

### Changed

- Big Picture has one motion vocabulary (#220): tokens and a transition table
  for boot, focus, shelf, page, layout, screen push/pop, overlays, power and
  settings, an interruptible hub that never blocks input, instant commits for
  held keys, sound cues fired once at the motion they describe, reduced-motion
  mapped to opacity-only, and composite-only animations (tween layout cost
  ≤0.6 ms in the console probe); the library is now a persistent layer with
  apps pushed over it.

### Fixed

- Archive verification is a visible phase (#223): a `verifying` phase with real
  read progress, an indeterminate bar, elapsed time and a digest sidecar so an
  unchanged archive is not rehashed; the row shows the digest and never a frozen
  100% speed.

- Launching a game brings its window to the foreground (#219): after spawn,
  Ludex grants foreground rights, waits up to 30 s for the game's own top-level
  window (skipping tool windows), then restores and focuses it (Windows
  `SetForegroundWindow` + `AttachThreadInput` workaround, Linux `xdotool`),
  hides Ludex only after a confirmed success, and reports a failure through
  `game://focus` with a toast pointing at the game page's Resume / Force close
  actions; macOS is a documented no-op and Wayland falls back to the toast.

- Field-report fixes from the v0.4.7 campaign (#211, #217):
  `bench-download.sh` sends the real bearer token, parses iperf3 `[SUM]` for
  `-P8`, and its direct-vs-Caddy verdict has three bands; the server logs
  `complete` instead of `client_abort` when a body is fully delivered, honours
  `If-Range` (a stale ETag now returns the full 200 instead of a 206), and
  serves 1 MiB chunks (measured 373 → ~700 MB/s on cold storage); the docs
  record the 40 GB field matrix and the #217 verdict (parallel client not
  implemented: WAN 1.12×, LAN cold 0.64×, below the 1.5× gate), plus the
  ticket-in-proxy-log filter and the `content_sha256` backfill note.
- Big Picture no longer clips the selected tile or its ring at the edges of a
  row: every rail shares a safe gutter and block padding sized for the Dock
  lift/scale, Spotlight scale and the cover ring (#218). Game cards draw only
  the cover-hugging ring (the global gamepad outline is suppressed on them, so
  no duplicate/ghost outlines), and the cursor hides after ~1.6 s of pointer
  inactivity and returns on movement.

## [0.4.7] - 2026-11-13

### Fixed

- Every archive is verified by full SHA-256 before install (#216): the server
  computes the digest in a background job (S3 streamed without staging),
  exposes `contentSha256` and `X-Ludex-Archive-Sha256`, and the desktop hashes
  the `.part` while writing (or rehashes from byte 0 after a resume), refuses
  corrupt bytes, retries once from zero and then fails with expected/actual and
  a changed-vs-corrupted reason; local-library and repair archives are verified
  too, and legacy rows without a hash warn but still install.

## [0.4.6] - 2026-11-13

### Documentation

- [docs/DOWNLOADS.md](docs/DOWNLOADS.md) now compares SteamPipe, Epic BPS,
  gogdl and Battle.net TACT, and records what Ludex copies (full archive
  SHA-256 #216, measured parallel ranges #217, entry manifest) versus what it
  deliberately does not build (CDN, chunk store, delta pipeline).

### Added

- Long-horizon automatic retry for downloads (#212): transient failures no
  longer need a manual Resume — classic installs retry with capped backoff for
  a configurable window (default 6 h, or until the app closes), permanent errors
  (400/401/403/404/415, changed archive, disk full, invalid range) stop at once
  with a circuit breaker, stream jobs retry the same checkpoint after per-entry
  exhaustion, interrupted resumable jobs auto-resume on launch (paused and
  cancelled ones never do, queue position kept), and the Downloads screen shows
  the attempt, a "Retrying in N s" countdown, a waiting-for-network state and a
  "Retry now" button. The diagnostics bundle now includes the job's attempt,
  offset, HTTP status and redacted last error.

### Changed

- Parallel ranged downloads are server-ready (#217): the download limiter is
  job-aware (a named job gets 240 part requests/min and up to 8 concurrent
  parts, with higher per-address caps), single-stream clients keep the exact
  previous 120/min budget, part requests log job/part/range/bytes without
  tokens, and `/api/config` advertises `parallelPartsMax`. The client-side
  parallel download stays gated on the measured 1.5x threshold.

## [0.4.5] - 2026-11-13

### Documentation

- Added [docs/DOWNLOADS.md](docs/DOWNLOADS.md): classic vs stream installs,
  `.part`/per-entry resume, queue ordering, stall/backoff behavior, Cloudflare
  524 troubleshooting and the 40 GB field acceptance matrix; the README feature
  table and `docs/PERFORMANCE.md` link to it (#211).

### Added

- Update notifications (#213): one persistent in-app card per version (Open
  update center / Later / Skip this version, deduplicated by version and
  suppressed on the update/setup/login pages) plus desktop OS notifications
  through the Tauri notification plugin when the window is unfocused or
  minimized, with an account "Update notifications" preference (in-app + OS /
  in-app only / off); OS notifications never fire while a game or the console
  shell is running, and clicking one brings Ludex forward on `/updates`.
- Repack archives with a `setup.exe` install properly (#214): after extraction,
  Ludex detects a setup payload at the archive root or its wrapper, ranks
  setup/install executables while excluding prerequisites and uninstallers, and
  the Installer panel leads with "Run the installer": it runs interactively
  (no elevation, no shell), waits, rescans the install folder and Wine prefix,
  records the single game executable or offers a picker, and keeps the files
  with Retry/Choose on failure; a ready install never re-offers the setup.
- Admin Games manager (#209): a dense, URL-filtered table of every game with
  status facets and pagination, a detail drawer (versions, installed reports,
  rescan), single actions (refresh metadata, set the default version, delete a
  version, relink) and bulk actions with a preview and typed confirmation;
  destructive deletions run as a background job with progress. New
  `GET /api/admin/games`, `POST /api/admin/games/bulk` and
  `DELETE /api/games/{id}` (rows-only vs archives, canonical path checks,
  symlink refusal, audit).

### Fixed

- `.minecraft` is no longer offered as a save folder for every game (#215):
  save engine layouts are now title-gated (a pattern must contain a title token
  or the engine declares `titles`), so the Minecraft layout only appears for
  Minecraft editions (not Dungeons/Legends), the Flatpak leak is gone, and an
  ignored candidate can never be auto-promoted.
- A deleted archive no longer looks like a normal game (#210): game summaries
  expose available/missing version counts and a status, the default library
  hides games with no available archive behind a "Show missing" toggle with a
  count, the game page shows a "No archive available" notice with the missing
  path/root, last seen, Relink/rescan and a confirmed Remove-from-library
  action, and scans still never delete metadata.

## [0.4.4] - 2026-11-13

### Added

- The install/download queue can be reordered (#202): a persisted
  `queue_position` and a real scheduler start the lowest-position queued job
  when a slot frees, so a newly added game can jump ahead of older jobs; the
  Downloads screen shows the queue rank with move-to-top/up/down controls
  (running and finished jobs are refused), the queue compacts after completion,
  and classic and stream installs share the same order.

## [0.4.3] - 2026-11-12

### Added

- Account settings sync through the server (#201): a validated per-account
  preference document (`user_preferences`, revision/If-Match, 64 KiB cap,
  allowlisted keys) carries theme, language, Big Picture layout, sound/haptics,
  library view and update reminders across devices; the web hydrates before the
  first render, debounces writes, queues offline changes, resolves conflicts
  explicitly, and the desktop mirrors account-owned fields into `settings.json`
  without touching device paths. Secrets and paths never sync.
- Big Picture has its own sound and haptics language (#198): 14 original cues
  generated by a committed synthesis script (mono 48 kHz, dry, no samples or
  console motifs) for move, confirm, back, launch, error, install complete,
  power and more, with dedupe, silence while a game runs, reduced-motion
  handling and a volume setting; pad haptics gained per-cue patterns and an
  Off/Standard/Strong strength setting, and keyboard/mouse never rumble.
- Two new Big Picture layouts (#197): a Switch-style bottom Dock and a
  PlayStation-style Spotlight, selectable in Settings → Appearance and in the
  console settings; each has its own keyboard/gamepad navigation (zones, wrap,
  focus restoration on switch), the existing layouts stay available, and the
  choice persists and applies immediately.
- Ludex artwork for the Sunshine console app (#207): the managed `Ludex` app now
  publishes a bundled 600x900 box-art `image-path`, materialized once under the
  app data directory with a content hash (refreshed on change, old copies
  pruned), so Moonlight shows the logo instead of a blank tile.

### Changed

- Network architecture decision record (#200): `docs/NETWORK-ARCHITECTURE.md`
  evaluates direct vs Caddy, port-forward/UPnP, parallel ranges, TCP/BBR tuning,
  STUN/TURN and QUIC/HTTP3 against the measured path (and notes the desktop
  client is HTTP/1.1 today), with explicit decision thresholds;
  `scripts/bench-download.sh` runs the whole measurement matrix and prints
  verdicts, and the deploy/performance docs cover Caddy, HTTP/3 and the numbers
  to collect. No speculative protocol code.

### Fixed

- Stream installs resume instead of restarting (#203, #204, #205, #208):
  retries reuse the same job id and history row, the desktop persists the job
  request and rebuilds a worker for paused/failed/interrupted jobs (including
  from a previous app run) at the exact `.part`/entry checkpoint, the per-entry
  stream gained a stall timeout with bounded backoff and exact-byte Range
  resume, non-resumable formats fall back to the classic resumable download
  before writing anything, and the UI distinguishes Resume from Restart with an
  explicit confirmation.
- The remote-play wizard shows the VPN/mesh address (#206): it enumerates every
  interface, prefers Netbird/Tailscale/WireGuard/ZeroTier addresses over the
  default-route LAN IP, never advertises CGNAT, Docker, loopback or link-local
  addresses, lists alternatives to copy, and warns when a VPN is detected
  without an address.

## [0.4.2] - 2026-11-12

### Added

- One shared one-shot elevation flow (#192): privileged actions go through a
  whitelisted elevation module (path ACL, signed installer, service/driver,
  firewall rule, config write) that validates every path, launches a single
  hidden helper with one UAC prompt and maps cancellation, timeout and failure;
  the Sunshine grant now uses it, the runtime installer and remote-play wizard
  reuse it, and a reusable confirmation dialog shows the exact operation,
  target and reason before asking.
- Resume and Force close on the game page (#191): while a game runs, Overview
  shows Resume as the primary action (finds the game's top-level window by PID,
  restores and focuses it, or tells you to alt-tab when no window can be found)
  next to a confirmed Force close that stops the whole process tree; the running
  session is polled and cleared on `game://exited`.
- Big Picture is a complete console shell (#196): a top system bar (time,
  account/avatar, server and online state, downloads, pad family, battery), a
  home row (Continue, Library, Downloads, Collections, Settings, Power), an
  in-shell Settings app (language/account, appearance, controllers, streaming)
  and a mode-aware power screen with confirmations. Keyboard/gamepad navigation
  works on every surface, apps are URL-addressable, and the layout scales with
  safe areas down to 720p.
- Account and server default language (#188): users carry a `locale` preference
  (exposed on `/api/me`, login/OIDC responses and the account profile), admins
  set a server default published in the public config, and the web resolves
  device override → account → server → system → English with no flash on reload.
  The language panel shows the effective value and its source, lists every
  registered locale (below-gate ones visible but disabled with the reason),
  saves to the account by default with a device-only option, and the desktop
  mirrors the account locale for game-config sync.

### Changed

- Network speeds are shown in bits per second (#199): download, update, stream
  and bandwidth-cap figures now read `Kb/s`/`Mb/s`/`Gb/s` (decimal), while file
  sizes stay in bytes; the cap is edited in Mb/s and still stored as KiB.
- The game page now reads like Settings (#189): one sticky sub-nav and one group
  at a time (Overview, Files, Launch, Settings, Saves, Achievements, ROM),
  addressable with `?tab=`, one 1240px content width, consistent headings and
  empty states, editor-only actions moved into their group, duplicate hero/aside
  facts removed, and every panel region named for screen readers. No visual
  redesign.

### Fixed

- Large downloads survive dropped connections (#195): an idle timeout detects a
  stalled stream, the client reconnects with bounded backoff and `Range` from the
  last flushed byte, shows "Connection lost, resuming from X%", and restarts
  explicitly when the archive changed; the server logs per-stream
  bytes/elapsed/outcome and rate-limits reconnect storms. The download path also
  got larger stream chunks, a stable ETag, TCP keepalive/NODELAY, a documented
  measurement matrix and `scripts/bench-download.sh` (#194); parallel ranged
  downloads wait for measurements on the user's network.
- The in-game overlay now says why it does not open and self-heals (#190):
  `overlay_status` reports controller names/ids, trigger deliverability (the
  Guide button is never delivered on Windows XInput, so the chord fallback is
  used), global and per-game enablement, presentation/fullscreen state, the
  running game pid and the last trigger verdict; the listener restarts with
  capped backoff, re-arms on hot-plug, logs every trigger and open/close attempt
  with its reason, creates and focuses the overlay window on demand, and
  Settings → Profiles shows the checklist plus an "Open the overlay now" test.
- PowerShell/console windows are gone for good (#193): every internal helper,
  silent installer and runtime setup now goes through the no-window helper, the
  source-scan test covers twelve programs plus `.exe`/absolute-path literals,
  the game installer's interactive-vs-silent window choice is explicit instead
  of inferred from the timeout, and game/emulator/Moonlight spawns stay
  user-visible by marker.
- Windows updates now replace the app binary (#186): every build carries a
  `LUDEX_BUILD_COMMIT` stamp, the updater records the version it installs and
  verifies it on the next start, startup logs the running exe/version/commit and
  warns about a second `ludex.exe` in the usual install roots, and a mismatch
  shows a danger toast instead of "updated". The NSIS bundle is pinned to a
  per-user install and the release CI verifies the payload's build stamp.
- Adopted games on Windows launch again (#187): verbatim `\\?\` paths are
  normalized before `Command::new`/`current_dir` (drive and UNC forms, keeping
  the prefix only past MAX_PATH) at launch, adoption storage and DB reads, the
  working-directory override is persisted and wins over the adopted rule, and a
  process that dies within 5 s now surfaces a danger toast with its exit code
  (`0x…`) instead of doing nothing.

## [0.4.1] - 2026-11-12

### Added

- Guided "Make it run" runtime installer (#178): diagnoses why a game cannot
  launch, shows a numbered consent-gated plan, downloads and extracts from an
  allow-listed catalog (UMU/GE-Proton on Linux, VC++/.NET/DirectX on Windows,
  Rosetta/wrappers/GPTK import on macOS) with size/checksum limits, progress
  events and cancel, and records installs plus per-game choices locally so a
  runtime can be reused or removed.
- Server-side device registry and targeted remote installs (#184): each desktop
  registers a stable device id and heartbeats every 25 s (platform, app version,
  installed game count, free disk, streaming availability); the phone lists
  "Your PCs" with online/offline state and can target an install at one device.
  Offline targets stay queued until the PC reconnects, revoked devices are
  rejected, and the account-wide queue still works when no device is chosen.
- User avatars (#183): accounts can upload a PNG/JPEG/WebP logo (magic-byte
  checked, 2 MiB and 4096x4096 capped) and remove it; files are stored
  content-addressed with old-file cleanup, and the avatar shows in the sidebar,
  account menu, community profile, activity feed and member lists with an
  initials fallback. Private profiles keep initials on public surfaces.
- Remote play away from home (#179): a VPN-first wizard detects the LAN IP,
  VPNs, Sunshine config/ports and the router's UPnP IGD, then offers an advanced
  consent-gated mapping mode with a short lease, per-port verification, a
  mapping-removal action and automatic cleanup (startup sweep included). CGNAT,
  double NAT, public/non-private IGDs, unsafe Sunshine origins and ports owned
  by other programs are refused; the Sunshine Web UI port and mDNS are never
  mapped. Moonlight instructions and a cleanup summary close the flow.

### Changed

- Save folders confirm themselves (#180): high-confidence paths (manifest match,
  Steam ground truth, already confirmed) are promoted without a prompt, the
  pre-launch snapshot is diffed against the post-exit tree so changed candidates
  are promoted automatically (one → that path, several → all with the largest as
  primary, none → keep the confirmed path), and broad roots, symlinks, oversized
  folders and folders that did not exist before are skipped with a visible
  reason; the panel shows "Saving", "Waiting for the first session" or
  "Skipped: too broad" instead of asking for a confirmation.
- Game archive uploads keep running when you leave the Upload screen (#185): an
  app-wide upload provider owns the resumable chunk loop and server session, the
  screen is only a view of it, a shell indicator shows live progress from any
  route, completion refreshes games/stats/scan with a toast, cancel deletes the
  server session, and a reload offers to resume from the received parts.

### Fixed

- The game page no longer freezes on open (#159): `list_game_configs`,
  `game_config_adapters` and `stream_target` now run on the blocking pool
  instead of the UI thread, and a scan slower than 50 ms logs one warning with
  its directory/file counters so lag can be measured in the field. The
  engine-adapter walk also skips bulk asset folders (`Content`, `Data`,
  `Engine`, `Binaries`, `Paks`, `Movies`, `Audio`) and non-config files; the
  raw config editor keeps listing every supported config, including those under
  asset folders (#147).
- The cloud-save panel no longer blocks the game page (#159): the status scan
  runs on the blocking pool with hard caps (50,000 entries, depth 64, deadline),
  a 45-second cache invalidated by detection or exit changes, and the section
  mounts lazily with a skeleton; a slow or failed server call cannot freeze the
  page, and media thumbnails load lazily.
- Windows desktop updates now show the new web UI immediately: Tauri no longer
  registers the PWA service worker, and the WebView2 `Service Worker`/`Cache`
  directories are reset once per app version before the window opens (#177).
- Sunshine publishing from a Program Files install now offers an explicit
  one-time UAC grant for the config folder instead of requiring Ludex to run as
  administrator; cancelling changes nothing and later syncs work without a
  prompt (#182).
- Internal Windows helper commands (`reg`, `powershell`, `cmd`, Ludusavi,
  winetricks, `secret-tool`, `xdotool`) no longer flash console windows: every
  helper spawn goes through one `process::command`/`capture` helper that sets
  `CREATE_NO_WINDOW`, while game, emulator and Moonlight launches keep their own
  window (#181).

## [0.4.0] - 2026-11-12

### Added

- Backup and restore from the admin UI (#169): list/create (dry-run, media,
  S3), verify, download, restore with checksum preview + typed confirmation and
  a mandatory safety copy, delete; confined to `LUDEX_BACKUP_DIR`, audited.
- Admin observability dashboard (#170): bounded 1 h/24 h snapshot of requests,
  latency, error classes, active work, DB pool/size, storage roots/media/saves/
  backups, audit events, webhook failures and integrity findings, with SVG
  sparklines and Prometheus links.
- Opt-in anonymous diagnostics (#171): default-OFF local redacted crash/error
  reports with exact-payload preview, manual send, delete; bounded rate-limited
  server storage with admin view; shared redaction of paths/users/IPs/tokens.
- Ludex console mode (#172): Sunshine publishes one managed `Ludex` console app
  whose command opens Big Picture fullscreen (`--console`), migrates per-game
  entries on first sync, no tray/close-to-tray, configurable exit chord.
- Shareable collections (#173): private/unlisted/public visibility, expiring
  optional-password public token pages with no user data, copy-to-collections
  with per-name idempotency, visibility-aware profiles/feed.
- Mobile companion (#167): phone PWA remote-install queue (`/remote`) with
  progress, desktop claim through the Tauri shell, status/retry/cancel, PWA
  shortcut; documented VPN/reverse-proxy remote access (no bundled tunnel).
- Library Health Center (#165): cached report of missing/unavailable archives,
  orphaned media/games, duplicates, metadata gaps, count mismatches and
  integrity findings with evidence and explicit repairs (never deletes archives).
- Invitations and account security (#166): expiring single-use invitation links
  and public accept page, TOTP 2FA with recovery codes and no session before
  2FA, session/device list with revoke one/all, admin password reset that evicts
  devices (passkeys documented as a follow-up).
- Community phase 2 (#161): friend requests/accept/decline/remove, blocks,
  privacy-gated presence and friends-only activity, in-app notifications
  (read/all-read, retention) with a bell, friend achievement/collection events.
- Public download page scrolling fix is listed below (#176).

### Fixed

- Public pages scroll again (#176): `body { overflow: hidden }` (the app shell's
  viewport lock) no longer propagates to account-free routes. A `PublicPage`
  wrapper and a scoped `body:has(.public-page) { overflow-y: auto }` rule restore
  document scrolling on `/download`, shared game/collection links, login, setup
  and register, with iOS safe-area padding; the authenticated shell and Big
  Picture keep their own scrollers.
- First-run desktop sign-in now opens the server's real web login (SSO or
  password) in the system browser and hands the session back, instead of an
  in-app password form with no SSO; the auth screens show the build version
  instead of a hard-coded `v0.1.0` (#175).

## [0.3.2] - 2026-11-11

### Added

- Game version management and rollback (#168): versions can be listed,
  pinned as preferred/default (downloads, tickets, latest/update detection and
  the install dialog follow it), rolled back explicitly, downloaded per version
  and deleted (archive bytes only, confirmed, refuses missing/offline/in-use
  archives and the last available version; audit `game.version_*`). Game page
  gains a Versions manager with read-only states for users and editor actions.
- Big Picture controller-first operation (#138): one input→command router for
  keyboard and pad, Xbox/DualSense/Steam Deck hint strips, Start/Guide/trigger
  discrimination, gamepad-operable quick actions/downloads/profiles/exit
  overlays, on-screen QWERTY search sharing the d-pad grid, live profile switch
  and optional haptics.
- In-game controller overlay (#144): native global `gilrs` listener (hot-plug,
  battery, 400 ms double-Home detector, LB+RB+Start chord, Shift+Tab), an
  always-on-top transparent overlay over the running game (or in-app when
  focused) with Now playing, Resume/Exit, quick launch, downloads, achievements,
  controller status and Big Picture link; focus is restored to the game, no
  injection, downloads continue. Settings for trigger/opacity/scale/tabs and
  per-game opt-out.
- Manual metadata matching (#135): editors can search IGDB/configured providers/
  Steam from the game page, compare candidates and apply the right record;
  applies by provider id, caches artwork, updates metadata and provider refs,
  preserves hand-edited fields unless explicitly replaced (migration 0020
  `manual_fields_json`), audits `game.metadata_matched`, and later refreshes
  fetch the selected id instead of re-searching by title.
- Multiple Big Picture layouts (#141): Shelf, Hero, Grid and Compact with a
  persisted preference, unified keyboard/gamepad navigation, layout switcher
  (L/X) and Settings control, responsive 1080p/4K/small screens, entrance
  cascade only on open, and reduced-motion support.
- Save-discovery registry (#146): versioned `data/save-roots.yaml` with Windows
  known-folder ids (Saved Games, LocalLow, ProgramData, Public), OneDrive
  redirects, XDG/Flatpak/Proton/macOS roots, Unity/Unreal/Godot/Ren'Py/
  Minecraft patterns, Steam ground truth, confidence/provenance; candidates are
  stored separately and never become syncable until explicitly confirmed in
  Settings → Saves.
- Update center (#163): `/updates` with current/available version, release notes,
  channel switch with early warning, skip-version, remind-later, download
  progress/speed and actionable signature/disk/network errors; Settings keeps a
  compact status and the app prompts once per version.
- Desktop SSO handoff, launcher source selection and common config fields are
  captured in the entries above.
- Top-10 i18n (#139): locale registry (native names, RTL, tier/status),
  95 % selectable gate with 100 % strict for top-10, browser/`?lang=`
  detection, pseudo-locale `en-XA`, hardcoded-English lint, rewritten
  validation and docs; complete catalogs for zh-CN, ru, es, pt-BR, de, fr, ja,
  ko, pl, tr, it (plus ar preview and nl/uk not shipped).
- Common config fields (#148): the game settings editor recognises language and
  player-name keys across editable INI/JSON/CFG/TOML files (Unreal, Unity,
  Godot, GOG, generic; case-insensitive aliases, confidence/source badges,
  ambiguity never auto-picked). A "Common fields" panel shows the detected
  file/key/value, previews a normalised change (fr/French/Français, allowed
  values, name validation, encoding preserved) before writing with a backup,
  supports pinned per-game mappings/export and an opt-in "keep in sync" applied
  at launch. Raw editor unchanged; no detection writes.
- Selectable launcher sources (#155): Settings → Integrations lists the nine
  launcher sources with a checkbox each, Select all/None and per-source status
  (detected/no games/not detected/disabled). The enabled set is persisted,
  passed to `launcher_scan`/`launcher_import`, and disabled collectors are not
  invoked at all; their entries cannot be imported, while already-imported rows
  are never removed or hidden by disabling. Re-enabling restores the scan
  without a restart.
## [0.3.1] - 2026-11-11

### Added

- Desktop SSO through the web page (#157): the desktop app opens
  `{server}/#/login?desktop_state=…` in the system browser; after SSO or
  password login the authenticated web page creates a state-bound one-time
  handoff (120 s TTL, single use, in-memory, rate-limited) and the desktop polls
  and redeems it through the existing `/api/auth/oidc/exchange` — no loopback
  listener, no custom scheme, no JWT in any URL. The SSO button now appears in
  the desktop app with progress/cancel/error and an "Open web login" fallback.
  Audit records create/claim/failure without state or code; limits and TTL are
  configurable (`LUDEX_DESKTOP_HANDOFF_TTL_SECONDS`).
- Auto-managed Ludusavi manifest (#153): the desktop app downloads the
  canonical manifest into `{appDataDir}/manifest/` with ETag/304, atomic
  replace, optional checksum verification, size/timeout limits and a 24 h
  throttle; the previous copy is kept on any failure and an explicit consent
  toggle controls automatic updates (URL override supported). Detection
  precedence is explicit path → managed copy → user manifest → optional CLI,
  and Settings → Save database shows version, timestamps, size, source and
  Update/Remove actions with the MIT/CC BY-NC-SA attribution. No manifest is
  bundled in the repo or image.
- Drive-based install root suggestions (#145): `suggest_storage_locations`
  detects writable fixed drives (Windows) or common mounts/home (Linux/macOS),
  proposes `<drive>:\Games` / `~/Games` with free space, writability and a
  recommended default (current choice, else largest free, else app-data), and
  never creates a directory. Settings → Storage gains a quick-add panel with
  checkboxes, roles and nearly-full warnings; the install dialog preselects the
  recommendation for users who never confirmed a root, while existing paths are
  untouched.
- Generic text config editor (#147): every INI/CFG/CONF/TOML/JSON/INFO file
  under the install folder is listed and editable — the crack/Steam-emulator
  name blacklist is gone (only hidden dirs, Wine `drive_c`, symlinks and files
  over 1 MiB are skipped, the latter listed read-only with a reason).
  UTF-8 ±BOM, UTF-16LE/BE and Windows-1252 round-trip with their exact
  encoding/BOM and CRLF/LF; unrepresentable values are refused, restore writes
  the backup bytes verbatim, and the UI never queries a read-only file.
- Sunshine/Moonlight Windows fixes (#150, #151): empty/whitespace/BOM/UTF-16
  `apps.json` is treated as "no apps yet", re-encoded in its original format on
  write with byte-exact backups, and `Program Files` permission failures are
  reported explicitly (no silent copy); Tauri string rejections now surface in
  toasts instead of "Something went wrong". Moonlight on Windows is detected
  through the portable `Moonlight.ini` and the read-only
  `HKCU\SOFTWARE\Moonlight Game Streaming Project` registry (injectable
  reader), with distinct not-found/unreadable/no-host messages and a manual
  host fallback.
- Theme system beyond light/dark (#140): five complete data-driven themes
  (midnight, light/Paper, nord, gruvbox, amber) with 26 semantic tokens each,
  a system-following option, custom accent and background tint with measured
  WCAG AA contrast (focus rings 3:1, TV 7:1/4.5:1), JSON theme import/export
  with validation, no-flash startup from `localStorage`, and a live Settings →
  Appearance preview. Big Picture uses the same tokens with a TV variant;
  hardcoded colours are gone from components and a test enforces it. Legacy
  dark/light/system preferences migrate automatically.
- Installable desktop prereleases on every `main` push (#149): a new
  `edge-desktop` CI matrix (Linux AppImage/deb, Windows NSIS) stamps a
  monotonic `<next patch>-edge.<run_number>` version for the build only, signs
  the bundles, merges the updater `latest.json` and uploads them with
  `.sha256` checksums to the rolling `edge` prerelease; the same files are kept
  as a 14-day workflow artifact. E2E-gated, never on pull requests; stable
  releases and `/releases/latest` are untouched.
- Executable pickers in Launch options (#143): `list_game_executables` walks
  the installed folder (depth 4–8, loop-safe, root-confined, 5 s cache) and
  classifies entries as launch/installer/uninstaller/other with the detected
  main executable marked "Detected". Launch, installer and uninstaller values
  are chosen from searchable, keyboard-navigable lists (path + size, Refresh,
  Browse folder, manual entry kept as an advanced fallback); games without a
  local install keep the manual fields. `check_game_executable` validates every
  saved value (traversal, absolute and symlink escapes rejected) and syncs the
  local installed row; the listing is invalidated after move, repair, installer
  run and install completion.
- GameVault folder adoption rework (#134): matched folders are never silently
  dropped — a game without a detected executable stays in the list with a note,
  ranked `.exe` candidates and path-bearing warnings, and can be linked with a
  manually chosen executable. Discovery walks 4–8 levels (default 6), follows
  junctions/symlinks with loop guards, retries long Windows paths, skips
  redist/support/installer folders and never auto-picks among unrelated
  executables. Multiple GameVault roots are stored, scanned together, deduped
  by canonical folder, with add/remove/reorder and read-only auto-detection;
  per-root failures are reported instead of a generic "no executable".
- Big Picture refreshes on open and plays a short entrance (#142): one throttled
  refetch of games/installed/updates with cached content kept on failure, a
  subtle 434 ms staged opacity/transform reveal (backdrop, hero, header, cards
  with 22 ms stagger) using the house easing, no replay on shelf/index changes,
  and an opacity-only 120 ms branch under `prefers-reduced-motion`.
## [0.3.0] - 2026-11-11

### Added

- PostgreSQL backend option (#46): `LUDEX_DATABASE_URL=postgres://…` (or
  `LUDEX_DATABASE_BACKEND`) runs the server on PostgreSQL while SQLite stays the
  default. A mirrored migration set (`migrations_postgres/`, 0001–0019), a
  backend-neutral query layer with `?` → `$n` rewriting and documented dialect
  branches (JSON arrays, case-insensitive indexes, `SUM` casts), a configurable
  pool (`LUDEX_DATABASE_MAX_CONNECTIONS`), redacted connection URLs, backend and
  pool details in `/api/health/details`, a real-PostgreSQL integration test
  (`LUDEX_TEST_POSTGRES_URL`, skipped by default), and `docs/POSTGRES.md`.
  `ludex-backup` now refuses PostgreSQL explicitly (use `pg_dump`/`pg_restore`).

## [0.2.9] - 2026-11-11

### Added

- Controller profiles (#51): per-account and per-game deadzone, sensitivity,
  response curve, axis inversion, button/axis remapping, analog trigger
  threshold and vibration, with Xbox, DualSense, Steam Deck and generic
  presets. The same document is validated in `ludex_core::gamepad`, stored in
  SQLite (migration `0019_core_gaming.sql`), applied by the web Gamepad layer
  in the library and Big Picture, and editable with live button detection,
  JSON import/export and reset.
- Emulator and ROM libraries (#52): `kind=rom` library roots, ROM extension and
  platform detection, region/revision grouping, `.cue`/`.bin` and
  descriptor/track deduplication, `gamelist.xml` metadata and local artwork,
  an emulator registry with `%ROM%` command templates validated without a
  shell, per-platform defaults, per-game emulator overrides, platform
  shelves/filters, a ROM badge and desktop launch with recorded playtime.
  Migration `0019_core_gaming.sql`; docs in `docs/EMULATORS.md`.
### Added

- PostgreSQL backend option (#46): `LUDEX_DATABASE_URL=postgres://…` (or
  `LUDEX_DATABASE_BACKEND`) runs the server on PostgreSQL while SQLite stays the
  default. A mirrored migration set (`migrations_postgres/`, 0001–0018), a
  backend-neutral query layer with `?` → `$n` rewriting and documented dialect
  branches (JSON arrays, case-insensitive indexes, `SUM` casts), a configurable
  pool (`LUDEX_DATABASE_MAX_CONNECTIONS`), redacted connection URLs, backend and
  pool details in `/api/health/details`, a real-PostgreSQL integration test
  (`LUDEX_TEST_POSTGRES_URL`, skipped by default), and `docs/POSTGRES.md`.
  `ludex-backup` now refuses PostgreSQL explicitly (use `pg_dump`/`pg_restore`).

## [0.2.8] - 2026-11-11

### Added

- Named install, download and temp locations (#99): a list of folders with a
  label, path, kind and one default per kind replaces the two single folders.
  Settings → Locations adds, renames, removes, checks (writability, free space,
  missing drive) and marks a default; the install dialog picks an install
  location and a download/temp location, shows free space and blocks a job that
  cannot fit. Installs probe and pin their folders before queueing, a missing
  drive fails only that job, the archive is unpacked straight into the install
  volume when the download folder is elsewhere, and an old settings file is
  migrated automatically.
- Per-game settings editor (#105): installed games gain a Settings tab that
  lists ini/cfg/TOML/JSON config files under the install folder, edits scalar
  keys without losing comments or ordering, validates the existing type, backs
  up every file under `{appDataDir}/config-backups/game-<id>/`, shows a line
  diff history and restores a backup (itself backed up first). Binary files,
  non-UTF-8, files over 1 MiB and paths outside the install folder are refused.
- Built-in engine adapters (#106): Unreal Engine, GOG, Godot and Unity are
  detected by marker files and expose resolution, window mode, V-Sync, frame
  limit, quality and language as typed controls; settings stored in the Windows
  registry or outside the install folder are read-only with an explanation.

## [0.2.7] - 2026-11-11

### Added

- Adopt an existing local installation (#129): link a folder that already
  exists (including a GameVault install) as an `adopted` install without copying
  or moving files. The flow canonicalises and validates the path, runs
  executable detection, shows a preview (folder, executable, size, file count)
  and an explicit server-version choice, and refuses launcher-owned or
  overlapping installs. Adopted games launch through the normal pipeline with
  process-tree playtime; updates are not offered (Ludex does not own the files).
  Verify/Repair require an on-demand manifest build, "Remove from Ludex" keeps
  files, and "Uninstall and delete files" deletes only after an exact path
  confirmation inside an allowlisted root. Settings → Installed gains a
  GameVault folder scan with exact/containment/ambiguity matching and bulk
  adoption. 18 new desktop tests.
- Launcher discovery and import (#116): the desktop app reads the metadata
  Steam, Epic Games, GOG Galaxy, the EA app, Ubisoft Connect, Xbox/Microsoft
  Store, itch.io, Heroic and Lutris already keep on disk and imports the games
  the user selects as external entries with a launch URI (`steam://`,
  `com.epicgames.launcher://`, `goggalaxy://`, `origin://`, `uplay://`,
  `shell:AppsFolder\…`, `itch://caves/…/launch`, `heroic://launch/…`,
  `lutris:rungameid/…`). The preview groups findings by launcher, matches titles
  against the server library (edition suffixes stripped, ambiguity never
  guessed), supports manual mapping and a manual URI for clients without a
  documented deep link, and refuses duplicates by launch URI and by install
  folder. Nothing is downloaded, copied or deleted: uninstalling an import only
  removes the index row. Parsers are pure and covered by fixtures for every
  format, including missing and malformed files (`launcher_scan`,
  `launcher_import`). The Settings → Integrations panel now lists every
  launcher, Steam included, in one place.


## [0.2.6] - 2026-11-10

### Added

- Metadata provider plugins (#28): an HTTP sidecar contract plus an admin
  registry (`metadata_providers`, migration `0018_metadata_providers.sql`,
  encrypted write-only tokens, priority, enabled flag, optional field mapping,
  fetch history). Enrichment runs IGDB → enabled providers by priority → Steam,
  a failing provider never aborts a scan, and provider data only fills empty
  fields (manual edits and IGDB win). New admin API under
  `/api/admin/metadata-providers` (CRUD, reorder, test) with secret-free audit,
  an Admin → Metadata providers screen, `docs/INTEGRATIONS.md` and a runnable
  dependency-free example provider under `examples/metadata-provider/`.
- Custom title bar on desktop (#111): Windows and Linux now run undecorated
  (`decorations: false` in the base Tauri config) and Ludex draws its own
  chrome inside the existing top bar — compact wordmark, the usual search and
  actions, then minimize / maximize-restore / close with 44 px targets,
  `aria-label`s, focus rings and a hairline separator. The empty parts of the
  bar drag the window (`data-tauri-drag-region`), double-click toggles maximize,
  and all eight edges keep resizing through the undecorated frame. Close still
  goes through `CloseRequested`, so "Close to tray" keeps working. The bar hides
  in fullscreen and Big Picture, and the boot, login, setup and shared-link
  screens get the same controls in the corner because they live outside the
  shell. macOS keeps its native title bar and traffic lights through
  `tauri.macos.conf.json`. A new Settings → Appearance toggle, "Use the native
  title bar" (off by default, `nativeTitleBar` in `settings.json`, applied by the
  `set_native_title_bar` command without a restart), restores the system frame
  for Snap Layouts, screen readers and remote desktop. Windows 11 Snap Layouts
  stay unavailable while the custom bar is on: documented with the 500 px
  constraint in `docs/WINDOW-CHROME.md`, along with the manual Windows 10/11 and
  Linux test matrix that still has to be run.

- Sunshine host integration (#97): Settings → Streaming detects Sunshine
  (`Program Files`, Flatpak, XDG and `/etc/sunshine` paths, plus manual
  overrides), previews every add/update/removal, and publishes the installed
  Ludex/Steam library as app entries with a cover image, a working directory,
  `detached: true` and a `ludex` marker. Only marked entries for the current
  server are touched, user apps always survive, a re-sync is a no-op, and every
  real write backs `apps.json` up first. Malformed files are reported, never
  overwritten.
- Moonlight client integration (#98): detection of the binary and of
  `Moonlight.conf`, host parsing with pairing state, and a **Stream** action on
  published game pages that runs `moonlight stream <host> <app>`. Missing
  Moonlight, missing hosts, unpaired hosts and unpublished games each report a
  specific error.
- Multiple servers and accounts (#24): saved server profiles with per-profile
  tokens (OS keychain when available, SQLite fallback with an explicit warning),
  a shell switcher and an add/edit/remove/test dialog, per-profile desktop
  indexes (`{appDataDir}/servers/<id>/index.db`) and per-server browser token,
  view and filter namespaces. The existing single-server setup is migrated on
  launch; switching is refused while a game or download is active.
## [0.2.5] - 2026-11-10

### Added

- First-run onboarding (#119): per-account `onboardingCompletedAt` /
  `onboardingStep` (migration `0017_onboarding.sql`) with a self-service
  `PUT /api/auth/onboarding` route; the admin PATCH cannot write those fields.
  A non-blocking, skippable wizard opens once after the first login and covers
  Welcome, Library, Downloads, Saves & integrations, Appearance, an admin-only
  Server step and Finish, with Back/Next/Skip, progress dots, keyboard and
  screen-reader support, conditional steps (role/platform) and server-persisted
  resume across web/desktop. A Getting-started card on Home and Settings → Help
  offers Resume/Restart; dismissing never changes a setting silently. 60 new
  i18n ids (FR translated).
- Updater signing provisioned (#124): minisign key pair generated, private key
  and password stored as GitHub Actions secrets, public key committed in
  `plugins.updater.pubkey`, `bundle.createUpdaterArtifacts` enabled. Release
  builds now sign the Windows NSIS and Linux AppImage bundles (`.sig` assets);
  a new `updater-manifest` job assembles a single stable `latest.json` with the
  version, notes, `pub_date` and per-platform URL + signature, and the desktop
  job fails fast when the secrets are missing. Docs cover offline key backup,
  rotation (ship the new public key in the previous release) and post-release
  verification. The `early` channel is documented as unpublished until an edge
  desktop build exists.
- Big Picture now enters real borderless fullscreen on desktop and restores the
  previous window state on every exit path, with the minimal Tauri window
  permissions and a graceful fallback when the OS refuses (#126).

## [0.2.3] - 2026-11-10

### Added

- Web i18n, themes and PWA (#23, #29, #110): a gettext-style message catalog
  (`src/lib/i18n.tsx`) with English as the source language, full English and
  French official locales, community seeds for German, Spanish and Arabic
  (RTL, unreviewed), lazy locale chunks discovered from `locales/*.json`, a
  JSON locale manifest that needs no TypeScript change for a new language,
  `Intl` dates/numbers/plurals, and a CI gate (`scripts/i18n.mjs`) that fails on
  missing official keys, unknown ids, empty values, placeholder mismatches and
  stale coverage. Settings gains a grouped language picker with per-locale
  coverage; the theme bootstrap now runs before first paint and a WCAG AA
  contrast test covers dark, light and the `force-dark` game stage. The web app
  is installable (manifest, maskable icons), ships a content-versioned service
  worker that precaches the shell and public media only, an offline fallback
  page, dismissible install and update prompts, logical-property RTL support,
  mirrored directional icons and mobile safe-area/16 px input polish. Docs in
  `docs/I18N.md`.
- macOS signing, notarization and Apple Silicon (#27): the release matrix builds
  a universal DMG (`aarch64` + `x86_64`) on `macos-latest`; Tauri signs with the
  hardened runtime and notarizes/staples when the `APPLE_*` secrets exist, and
  publishes an explicitly unsigned DMG otherwise. New `macos-check` CI job runs
  `cargo check --locked` on Apple Silicon; minimum macOS is 11.0 and
  `docs/RELEASING.md` documents certificate export, secrets and verification.
- Parental controls (#39): `users.age_limit` (0–21, nullable) is
  enforced in game lists, the random picker, title suggestions, game detail and
  download tickets. Restricted games answer exactly like missing ones (404
  `game_not_found`) so the library cannot be enumerated, and the refusal is
  audited as `game.access_denied` with `reason=age_restricted`. Unrated games
  stay visible; administrators can raise or clear the limit through
  `PATCH /api/users/{id}` (`ageLimit`, `null` clears). Migration
  `0016_parental.sql`. The admin user editor exposes the age limit (empty =
  unrestricted). Integration tests cover list/detail/download/suggest and limit
  validation.
- Custom artwork upload (#38): editors can `POST /api/games/{id}/artwork`
  (multipart `kind=cover|background`, `file`) to replace a cover or background.
  Images are sniffed from their magic bytes (PNG/JPEG/WebP/GIF, SVG rejected),
  capped at 8 MiB and stored in the media cache under a cache-busting name; the
  game row is updated and the change audited (`game.artwork_updated`).
  `DELETE /api/games/{id}/artwork?kind=...` resets to provider art and removes
  the custom file. Routes are in the OpenAPI table and covered by integration
  tests. The game page gains an editor "Artwork" dialog with local preview,
  upload and reset-to-provider confirmation. Migration numbering fixed after the
  achievements merge (OIDC settings is `0014_oidc_settings.sql`, save sync
  `0015_save_sync.sql`).
- Automatic cloud save sync (#108): the desktop app archives the save paths
  detected in #107 after `game://exited` (3 s debounce), hashes the archive and
  uploads it as an `auto` snapshot. An unchanged SHA-256 is a no-op, empty
  detection never creates an empty snapshot, symlinks and huge trees are
  skipped/bounded, and failed uploads are persisted in SQLite and retried with
  bounded exponential backoff. New `cloud_save_status`,
  `set_cloud_save_sync` (global or per-game override with `on`/`global_off`/
  `game_off` reasons), `sync_cloud_save_now`, `restore_cloud_save` and
  `resolve_cloud_save_conflict` Tauri commands. Restore verifies the SHA-256,
  writes a timestamped local backup before overwriting newer saves, refuses
  traversal/symlink entries, and runs once per snapshot; `keep_local` records
  and uploads the local state instead. Snapshot uploads now carry `source` and
  `deviceId`, duplicate automatic hashes return the existing snapshot, and
  automatic snapshots are pruned to the newest 10 per user and game (manual
  snapshots are never pruned). Desktop migration `SCHEMA_V9`; the game page
  gains automatic-backup status, Sync now, Restore and a conflict dialog, and
  Settings gains the global default, device name and a privacy note. The
  browser build explains that automatic sync needs the desktop app.
(docs: document i18n, themes and PWA)
- Achievements framework (#117): per-game and global definitions, per-account
  unlock state with a unique `(user, achievement)` constraint, points, hidden
  definitions, global unlock percentages, and completion summaries. Routes:
  `GET /api/games/{id}/achievements`, `GET /api/me/achievements`,
  `GET /api/users/{id}/achievements` (follows the community profile opt-in),
  admin `POST/PATCH/DELETE /api/games/{id}/achievements[/{key}]`, idempotent
  `POST /api/games/{id}/achievements/{key}/unlock`, and
  `POST /api/games/{id}/achievements/scan`. New unlocks emit
  `achievement.unlocked` (audit + webhooks). The game page gains an
  achievements section (progress, points, locked/unlocked states, hidden
  masking, per-achievement unlock percentage, icon fallback) and public
  profiles show an achievement showcase. Desktop and web demo data included.
  Migration `0013_achievements.sql`; documented in the generated OpenAPI
  document (routes in `openapi::ROUTES`, `ToSchema` DTOs); contract and
  `docs/ACHIEVEMENTS.md`.
- Local achievement providers (#118): `game_files` (Steam emulation
  `UserStats/Stats.ini`, `steam_settings/achievements.ini` and Goldberg
  `steam_settings/achievements.json`), `gog_galaxy_api` (loopback JSON with
  configurable `{appId}` URL patterns) and `gog_galaxy_sqlite` (read-only
  `galaxy-2.0.db` introspection). Scans are allowlisted
  (`LUDEX_ACHIEVEMENT_SCAN_ROOTS`), idempotent, tolerant of malformed files,
  record per-provider outcomes and raw payloads, and can rescan on a schedule
  (`LUDEX_ACHIEVEMENT_SCAN_INTERVAL_HOURS`, 0 = off) from the remembered source
  per game and account.
- Resumable stream installs (#115): `GET /api/games/{id}/versions/{vid}/stream/manifest`
  returns the ordered ZIP central directory (`index`, `path`, `size`,
  `compressedSize`, `mode`, `crc32`, `isDir`) and
  `GET …/stream/entries/{index}` serves one entry with single-Range support
  (`206`/`416`, exact `Content-Length`; stored entries seek directly, compressed
  ones decompress and skip). Same auth as `/stream` (Bearer or download
  ticket); non-ZIP answers `415 stream_unsupported` and path traversal is
  rejected. The sequential tar stream stays for compatibility and 7z/RAR.
- Desktop: per-entry stream installs write files straight into staging, two at
  a time, verify size and CRC-32, and persist the manifest plus a completed
  entry bitset in SQLite (schema v9, `install_stream_manifests` +
  `install_jobs.stream_completed`). A retry, pause/resume or app restart keeps
  completed files, resumes a partial entry with Range and downloads only
  missing entries; the install dialog shows `n/N files`, the current entry and
  "Resumed N files". Cancel stops between entries and keeps completed files
  when at least one exists. `InstallJob` gains `resumable`, `entriesDone`,
  `entriesTotal`, `currentEntry` and `resumedEntries`.

### Changed

- A failed per-entry stream install now offers "Resume" (the checkpoint makes it
  genuinely resumable); "Retry as download" remains for sequential tar jobs and
  unsupported formats. The settings copy no longer says stream installs restart
  from zero.

## [0.2.2] - 2026-11-10

### Added

- Save folder detection (#107): the desktop app resolves a game's save files
  and folders from a user-installed Ludusavi CLI (preview API), a user-provided
  Ludusavi manifest, or manual per-game paths. Steam App ID and normalized
  title matching, store/OS `when` filters, Windows/Linux/Wine path templates
  (`<base>`, `<home>`, `<winAppData>`, `<winLocalAppData>`, `<winDocuments>`,
  prefix `drive_c/users/<user>`, multi-profile aggregation) and a per-game
  primary path. Paths stay on the machine; the manifest is never bundled.
  Detection results are persisted with sizes, timestamps, source and notes,
  manual overrides survive re-detection, and traversal/symlink escapes are
  rejected. Covered by 17 unit tests with fixture manifest and prefix trees.
- Stream installs for RAR4/RAR5 (#8): `archive_tar_size` and
  `stream_archive_as_tar` now plan and stream RAR archives with the same
  bounded-memory, path-sanitised tar writer as ZIP/7z; encrypted archives are
  rejected with a clear error and the HTTP route accepts RAR (only genuinely
  unsupported files keep the 415). Real RAR4/RAR5/encrypted/symlink fixtures and
  end-to-end tar tests cover the new path.
- GameVault import (#6): `ludex-server import-gamevault --dump <file>
  [--dry-run] [--json]` reads the versioned JSON exported by
  `scripts/gamevault-export.sql` (never the live PostgreSQL database), matches
  games by relative path then title+size (ambiguity is reported, never
  guessed), imports progress/playtime with the documented state mapping,
  bookmarks, news and metadata edits, and creates local accounts with one-time
  temporary passwords (GameVault hashes are never reused). The dry run writes
  nothing, the import is idempotent, and `docs/MIGRATION.md` documents the
  export, dry-run, apply and verification steps.
- Share link web UI (#9): a public, account-free `#/share/<token>` page renders
  only the shared game's metadata, offers the password prompt when needed and
  downloads through the short-lived ticket. Editors get a Share dialog on the
  game page to create (version, expiry, password, download cap, label), copy the
  public URL once and revoke existing links.
- User account editing (#101): the public `User` now exposes `source`
  (`local`/`oidc`) and `oidcIssuer`; `PATCH /api/users/{id}` accepts `username`
  and write-only `password` for local accounts (unique usernames, Argon2,
  `user.password_reset` audit event) and rejects identity edits on SSO accounts
  with `409 managed_by_idp` while role/activation stay editable. The admin Users
  screen shows Local/SSO badges and an edit dialog with read-only SSO identity
  fields.
- Smooth download ETA and transfer graph (#102): per-job 1 Hz sampling with a
  rolling-median smoothed speed, a material-change gate on the displayed ETA,
  honest "Estimating…"/phase labels, an aggregate ETA only when every running
  download has a known total, and a two-minute SVG speed graph with
  current/peak/average labels and an accessible summary. Helpers are unit-tested
  with Vitest and the web test step runs in CI.

## [0.2.1] - 2026-11-10

### Added

- Share links (#9): editor-created, expiring, revocable and optionally
  password-protected public links to a game or one version. Public routes
  `/api/share/{token}` (metadata only) and `/api/share/{token}/access`
  (short-lived download ticket) need no account; management lives at
  `POST /api/games/{id}/shares`, `GET /api/shares` and
  `DELETE /api/shares/{id}`. Tokens are stored as SHA-256 only and returned
  once, passwords as Argon2id. Downloads reuse the scoped download-ticket path
  (Range and object storage unchanged); access is rate-limited per token,
  `maxDownloads` is reserved atomically, and the public payload never carries
  progress, bookmarks, playtime, paths or other games. Migration
  `0011_share_links.sql`, new `docs/CONTRACT.md` "Share links" section.
- Downloads history (#100): `delete_install_job` removes one finished entry and
  `clear_finished_install_jobs` removes every finished entry from the desktop
  SQLite index; active and paused jobs are refused. The Downloads screen gains a
  per-row "Remove from history" action (with a confirmation for failed or
  interrupted jobs) and "Clear finished" now persists instead of hiding rows
  client-side. Install folders, archives and `.part` downloads are kept.
- Desktop Linux compatibility detection (#90): `compat_scan` reports Steam
  roots, Proton builds in `steamapps/common` and `compatibilitytools.d`,
  `umu-run`, `wine`/`wine64`, `winetricks` and `protonfixes`, with per-path
  overrides (`compatUmuPath`, `compatProtonPath`, `compatWinePath`) and a
  Settings → Compatibility panel. Detection is filesystem-only and unit tested
  with fixture trees.
- Desktop Proton/UMU launches (#89): per-game `launchOptions` (`auto`, `native`,
  `proton`, `umu`), tool selection (UMU → GE-Proton/Proton → Wine) with
  fallbacks, and the environment each mode needs (`PROTONPATH`, `GAMEID`,
  `UMU_LOG`, `STEAM_COMPAT_DATA_PATH`, `STEAM_COMPAT_CLIENT_INSTALL_PATH`,
  `WINEPREFIX`). `auto` is the Linux default for `.exe`; no tool means an
  explicit error. Playtime tracking is unchanged.
- ProtonDB ratings (#91): `protondb_rating` fetches the public summary, caches
  it in SQLite for seven days, degrades to stale/offline instead of failing, and
  supports a manual Steam app id. The game page shows the tier badge with a
  ProtonDB link.
- Per-game Wine prefixes (#92): `{installPath}/.prefix` by default or a custom
  path, `wine_prefix_info`, `reset_wine_prefix` with a confirmation and safety
  checks, validated environment overrides, and on-demand
  `run_winetricks` (`-q`, Proton Wine binary, 30-minute timeout, bounded log).
- Repack installers under Proton/Wine (#93): `run_installer` now runs on Linux
  through the game's UMU/Proton/Wine tool in the game prefix, captures the log
  (`logTail`) and detects the installed binary under `drive_c`. Windows
  behaviour is unchanged; macOS asks for a manual run.
- Settings: `defaultLaunchMode` and the three compatibility path overrides;
  schema v6 adds `game_launch_options` and `protondb_reports`.
- OpenAPI 3.1 discovery (#17): public `GET /api/openapi.json` generated from the
  server route table and `utoipa` DTO schemas, optional `/api/docs` explorer
  (`LUDEX_OPENAPI_DOCS`), and a contract test that fails when a registered
  route is missing from the document, a `$ref` is unresolved, or a documented
  path is not mounted. See `docs/OPENAPI.md`.
- Auth hardening (#19): per-IP + username login throttle with exponential
  backoff and lockout, global per-IP API rate limit (`LUDEX_RATE_LIMIT_*`),
  `jti`-backed sessions with server-side revocation (`token_revocations`,
  `auth_sessions`, `users.tokens_valid_after`), session listing/revocation,
  logout revocation, password change that signs out every other session,
  admin revoke-all, constant-time unknown-user verification and `Retry-After`
  on 429s. See `docs/SECURITY.md`.
- Resumable archive uploads (#21): `POST /api/uploads`,
  `PUT /api/uploads/{id}/parts/{n}`, `GET /api/uploads/{id}`,
  `POST /api/uploads/{id}/complete`, `DELETE /api/uploads/{id}`; idempotent
  chunks, SHA-256/size verification, stale cleanup and indexing through the
  normal scanner. New "Upload game" admin screen with drag-and-drop and
  resume-after-reload.
- Docs: `docs/OPENAPI.md`, `docs/SECURITY.md`, contract and changelog updates.
- Desktop silent installers (#7): `installer_plan`, `run_installer`,
  `cancel_installer`, `set_executable` and `choose_executable`. Silent switch
  presets (`/S`, `/silent`, `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART`,
  `--silent`) are tried in order with per-attempt timeouts, exit-code handling
  (`0` and `3010` count as installed), cancellation and an interactive fallback;
  the game executable is recorded afterwards. Configurable with
  `installerSilentArgs` and `installerTimeoutSecs`. Windows execution plus a
  Linux compatibility launch; cross-platform tests.
- Desktop Discord Rich Presence (#12): optional `discordPresence` setting and
  `discordClientId` application id, game title/cover/elapsed time, idle state,
  reconnect with backoff, `presence_status` and clean no-op without Discord.
- Desktop Steam library import (#13): VDF/ACF parsing of
  `libraryfolders.vdf` and `appmanifest_*.acf`, platform path discovery,
  conservative title matching, `steam_scan`/`steam_import`, entries launched via
  `steam://rungameid/<appid>`, `source`/`launchUri` columns (schema v5) and a
  Settings → Integrations preview with checkboxes.
- Playnite library plugin (#14) under `integrations/playnite/`: read-only
  `GET /api/games` sync, one Playnite entry per game, Play action to a Ludex URL,
  file-based configuration and manual `dotnet` build instructions.
- `docs/INTEGRATIONS.md` gains a "Desktop integrations" section; the desktop
  README documents the new settings, commands and events.
- S3-compatible object storage for game archives (#47):
  `LUDEX_STORAGE_BACKEND=local|s3` with `LUDEX_S3_ENDPOINT`, `LUDEX_S3_REGION`,
  `LUDEX_S3_BUCKET`, `LUDEX_S3_ACCESS_KEY`, `LUDEX_S3_SECRET_KEY`,
  `LUDEX_S3_PATH_STYLE` and `LUDEX_S3_PREFIX`. Archives are uploaded by the
  scanner (new, replaced or still-local rows); `game_versions` stores
  `storage_backend`, `object_key` and `etag` (migration `0010_storage_ops.sql`).
  Downloads and stream installs proxy S3 with HTTP Range support, never
  redirecting to signed URLs; the local file stays as the fallback. Media and
  saves stay local. New `docs/STORAGE.md`.
- Backup and restore CLI (#49): `ludex-backup backup|restore|verify` creates a
  `.tar.gz` with a `VACUUM INTO` SQLite snapshot, `media/`, `saves/`, a
  non-secret config manifest and a JSON manifest holding sizes and SHA-256
  checksums. Restore verifies every checksum, refuses non-empty destinations
  without `--force`, supports `--dry-run` and `--upload-s3`, and is documented
  in `docs/BACKUP.md`.
- Metrics and health details (#48): `GET /metrics` in Prometheus text format
  (HTTP counts/latency histogram, library/root/ingest/scan/webhook/media/disk/DB
  gauges, uptime, build and storage backend), protected by
  `LUDEX_METRICS_TOKEN` when set and rate-limited otherwise; and
  `GET /api/health/details` with database, disk, library, ingest, watcher,
  integrity and version/commit details. No paths or secrets are exposed.
- Docker image now ships `/usr/local/bin/ludex-backup`.
- Multiple library roots (#45): ordered `library_roots` table with label,
  path, enabled flag and availability, `LUDEX_LIBRARY_ROOTS` configuration,
  admin CRUD at `/api/library/roots` and per-root scans at
  `/api/library/roots/{id}/scan`. Versions record their root, identical
  archives mirrored across roots are indexed once (SHA-256), and a missing or
  unmounted root marks its versions `root_unavailable` instead of deleting
  games. Existing installs are backfilled to root #1 by migration
  `0006_library_ops.sql`.
- Optional folder watcher (#44): `notify`-based recursive watch of enabled
  roots with a debounced scan trigger (`LUDEX_WATCHER_ENABLED`,
  `LUDEX_WATCHER_DEBOUNCE_MS`), ignored partial/hidden files, runtime root
  changes and `GET /api/library/watcher` status.
- Integrity checks (#43): SHA-256 baselines for archives
  (`game_versions.content_hash`) and cached media (`media_manifest`), a
  scheduled read-only check (`LUDEX_INTEGRITY_INTERVAL_HOURS`) and
  `/api/integrity/check` + `/api/integrity/reports` endpoints with
  `missing`/`corrupt`/`size_mismatch` findings. Nothing is deleted.
- Media cache garbage collection (#18): `POST /api/media/gc` (dry-run by
  default) removes only unreferenced artwork older than
  `LUDEX_MEDIA_GC_GRACE_HOURS`, with an optional schedule
  (`LUDEX_MEDIA_GC_INTERVAL_HOURS`) and a `media_gc_runs` history.
- `docs/LIBRARY.md` documenting roots, watcher, integrity and GC operations,
  including platform limits and safety rules.
- Trailer and media playback (#31): IGDB `videos` are stored with their
  YouTube id and provider, exposed as `videos[]` on `GameDetail`, and played in
  the web UI through a privacy-enhanced `youtube-nocookie.com` embed that only
  loads after a click. Game pages gain a trailer section and a combined
  screenshots/videos gallery with arrow-key lightbox navigation and fullscreen.
- Collections and smart lists (#25): per-user manual shelves and rule-based
  smart collections (`genre`, `year`, `players`, `playtime`, `rating`,
  `installed`, `provider`, `title`, AND/OR) with CRUD, add/remove, public
  visibility, a collection page, a create/edit dialog with rule builder and a
  picker, and an add-to-collection flow from game detail.
- Community (#10): opt-in public profiles (`publicProfile`, `displayName`,
  `bio`), a member directory, public profile pages with library/collections/
  activity, and a paginated activity feed recorded for library additions,
  installs, play sessions, completions and collection creation. Private
  profiles return 404 to other accounts.
- Migration `0008_collections_community.sql` with `collections`,
  `collection_games` and `activities`, plus public-profile columns on `users`.
- `POST /api/games/{id}/installed` for the desktop to report an install without
  flooding the feed (deduped hourly).
- Demo data and mock coverage for trailers, collections (manual and smart),
  public profiles and the activity feed.

- Desktop: tray icon (#15) with Show/Hide, Downloads, a Recent games submenu,
  Check for updates and Quit; left click toggles the window and the tooltip
  reports active downloads. `closeToTray` (default true) hides the window
  instead of quitting, and Home lists the games installed on this device with
  one-click launch.
- Desktop: in-app updates (#16) with `stable` and `early` channels, a startup
  check throttled to once per 24 h, manual checks in Settings, download progress
  and a restart prompt. Builds without a signing key report the missing key and
  refuse to install instead of failing silently.
- Desktop: game update detection (#30). The server exposes
  `GET /api/games/{id}/versions/latest` with the version label, archive size,
  sampled archive fingerprint and last update; installed games show an
  "Update" badge and button on cards and on the game page, and `update_game`
  reuses the install pipeline, keeps the previous install until the new files
  are in place, and never touches save files.
- Desktop: process-tree playtime tracking (#26). Sessions stay open while any
  descendant of the launched game runs, `stop_game` kills the whole tree, and
  the desktop DB records exact seconds. The game page shows "Played Xh" and the
  recent sessions on this device.
- Server: `game_versions.archive_hash`, `file_modified` and `updated_at`
  (migration 0009), computed by the scanner; `archiveHash` and `updatedAt` on
  `GameVersion`.
- Core: `ludex_core::fingerprint` — a cheap sampled archive fingerprint
  (`sha256-sample:` over size + first/last MiB) shared by the server scanner and
  the desktop installer.
- Advanced library filters: genre, release year range, player count, playtime
  range, installed state, metadata provider, minimum rating and sort by
  playtime. Filters combine, live in the URL, persist in localStorage, and are
  shown as removable chips with a clear-all action.
- Fuzzy search over titles, sort titles and provider aliases, tolerant to typos
  and accents, with ranked results and matched-field metadata. `GET
  /api/games/suggest?q=` returns the top eight type-ahead suggestions.
- Library search field with debounced suggestions, keyboard navigation,
  matched-substring highlighting and an empty state.
- Global keyboard shortcuts (`/`, `g h`, `g l`, `g d`, `g s`, `d`, `f`, `?`,
  `Esc`) and a shortcuts help sheet. The command palette gains fuzzy filtering,
  filter commands and shortcut hints.
- Gamepad navigation in the library and Big Picture: d-pad/stick focus movement
  with repeat, A select, B back, X filters, Y downloads, LB/RB tabs or shelves,
  a visible focus ring and a graceful keyboard-only fallback.
- `maxPlayers` and `altTitles` on the API, populated from IGDB where available
  and editable by editors; indexes for the new filter columns.

- API keys for integrations (#40): create/list/revoke `ldx_` bearer tokens with
  `read`/`write`/`admin` scopes, SHA-256 at rest, one-time secret display and
  `lastUsedAt` tracking. Keys work anywhere a JWT does.
- Audit log (#42): append-only `audit_logs` table covering logins, user and API
  key changes, game ingest/delete, downloads, saves, settings, webhook changes
  and OIDC login/link; `GET /api/audit` for administrators with `limit`/`before`
  pagination and actor/action/target filters.
- Outbound webhooks (#41): admin CRUD plus test delivery, HMAC-SHA256
  `X-Ludex-Signature`, async delivery with 5 attempts and exponential backoff,
  10 s timeout and SSRF protection (`LUDEX_WEBHOOKS_ALLOW_PRIVATE` for tests).
  Events: `game.ingested`, `game.deleted`, `download.completed`,
  `user.created`, `save.uploaded`.
- `docs/INTEGRATIONS.md` with curl, signature-verification and payload examples.
- Desktop: move an installed game to another folder or drive (#36). A move on
  the same filesystem is an atomic rename; a cross-drive move copies, verifies
  the byte count, then deletes the old folder. The index, executable path and
  file manifest follow the game.
- Desktop: verify and repair installed files (#37). Installs now record a
  manifest (relative path, size, SHA-256); Verify reports missing, corrupt and
  extra files, and Repair restores only the damaged files from the version
  archive, with a clear reinstall prompt when no archive is available.
- Desktop: pause and resume installs (#20). Pausing keeps the partial archive
  and resuming continues from the byte offset with an HTTP Range request,
  including after an app restart; paused jobs stay in the queue.
- Desktop: global bandwidth limit in KiB/s (0 = unlimited) for archive
  downloads, repairs and stream installs.

### Changed

- Desktop: the local database is schema v4, adding `installed_games.archive_hash`
  and `sessions.seconds` (exact durations; `minutes` is still synced to the
  server). `game://exited` gains `secondsPlayed`.
- `GET /api/games?q=` now ranks by relevance instead of substring order and
  searches aliases as well as titles. `sort=playtime` is supported.
- Desktop: the local database is schema v3, adding the `install_manifests`
  table. The migration is additive and runs automatically on start.

### Fixed

- Windows cloud-save discovery and game-page freeze (#158, #159): detection now
  reports per-root diagnostics (Saved Games/Documents/OneDrive/LocalLow/
  ProgramData/Proton), trusts the managed manifest but always runs the registry,
  resolves `<winSavedGames>`/`<winLocalAppDataLow>`, and re-runs the same
  detection path after a game exits. Cloud status scans on the blocking pool
  with hard caps and a short cache, the panel mounts lazily with one request and
  no retry loop, and the media gallery is windowed with lazy images.
- Public desktop download page and app prompt (#164): unauthenticated
  `GET /api/desktop/download` (cached GitHub release metadata, platform mapping,
  offline/rate-limit fallback), `#/download` page with OS detection, installers,
  size/checksum and mobile guidance, and a one-per-session browser prompt.
- Navigation groups, settings taxonomy and grouped command palette (#174): the
  rail is split into Library/Play/Community/Admin with fold state, the settings
  page becomes 12 deep-linkable (`?section=`) categories with search, and every
  destination is driven by one tested registry.
- Launcher imports appear in the Library and Installed views (#154): server games
  and local launcher entries are merged by a pure model, matched imports show a
  source badge on the existing card (no duplicate), and unmatched negative-id
  entries get local cards plus a sheet (Play via the launcher, Open folder,
  Open in <launcher>, index-only Remove). Source chips/filters, search/sort and
  the installed count include imports; negative ids never open `/game/<id>`
  (route guard). Settings → Installed remains the full index.
- Trailers in the packaged desktop app (#152): the CSP already allows
  `youtube-nocookie`/YouTube/Vimeo frames and a regression test pins it; the
  player always offers an "Open on YouTube" fallback with an explanation for
  embedding-disabled or region-blocked videos.
- Gamepad navigation is reliable in Library and Big Picture (#137): detection
  now handles hot-plug/unplug, pads that only appear after a button press,
  window focus return and multiple controllers (latest input wins); sticks are
  decoded as axis 0/1 and 2/3 (the old code read `axes[axis*2]`, so up moved
  left), with dominant-direction diagonals, deadzone/curve/sign from the active
  profile and edge-detected repeat (380 ms initial, 130 ms repeat). Movement is
  geometry-based and focus is restored after a modal closes; only true
  `aria-modal` dialogs block input. `?gamepadDebug=1` adds an on-screen pad
  overlay and console trace. 40+ new pure-logic tests (143 web tests total).
- UTF-16 config files are written as real UTF-16 again: the encoder previously
  used `encoding_rs::Encoding::encode`, which returns UTF-8 for UTF-16, so a
  UTF-16LE INI gained a UTF-16 BOM followed by UTF-8 bytes. Code units are now
  encoded explicitly; the Windows-1252 and BOM/CRLF round-trip tests pass.
- Config editor ignores crack/Steam-emulator files and refuses non-UTF-8 INIs
  (#136): `Cracks/`, `steam_settings/`, Goldberg/RUNE/CODEX/PLAZA/SKIDROW/
  RELOADED/Empress folders and `steam_emu.ini`/`steam_api*.ini`/
  `cream_api.ini` are never listed as game settings. Binary, oversized or
  non-UTF-8 files stay listed read-only with the reason, and the web editor no
  longer tries to open them.
- Stream install failures are actionable (#114): install jobs persist a
  `stream` flag, a dropped stream shows "Retry as download" (the resumable
  Range path) as the primary action plus a warned "Retry stream", and
  "Resume" is never offered for a stream job. Pausing is refused for stream
  jobs in the UI, the error no longer depends on parsing English text, and the
  Settings/install-dialog copy explains that streams cannot resume. The failed
  history row and its message are kept for diagnostics.
- Dialog forms no longer lose focus on every keystroke: the open/close effect no
  longer re-runs when callers pass inline `onOpenChange` callbacks (news editor,
  create-user form and every other dialog). Added a Playwright regression test.

## [0.2.0] - 2026-11-10

### Added

- Global downloads manager: queue and history, background installs that survive
  closing the install window, per-job progress/speed/ETA, cancel and resume.
- Custom install and download folders, plus stream-install settings in the
  desktop app.
- Stream install for ZIP and 7z archives: extract while downloading without
  keeping the full archive on disk. RAR still uses the normal download path.
- Big Picture mode with keyboard and gamepad navigation, a full-screen shelf and
  Escape-to-exit.
- SSO OIDC login (Authorization Code + PKCE, discovery/JWKS, account linking and
  optional admin-group mapping) for Authentik/Keycloak/Authelia, with a local
  login fallback.
- Per-user cloud saves: upload/list/download/delete opaque `.zip` snapshots,
  isolated per account, 2 GiB default limit. Ludusavi automation is roadmap.
- Higher-resolution IGDB artwork: 2x covers and 1080p backgrounds/screenshots
  are requested and cached locally.
- Playwright browser E2E suite (library, search/filter, detail, download, setup,
  ingest, navigation, Big Picture). The `E2E` job is a required check and the
  release workflow is gated on it.
- Rolling `edge` prerelease from `main`, with an auth-free server archive and
  SHA-256 for pull-based GitOps updates.

### Changed

- License: Ludex v0.2.0 and later is **AGPL-3.0-or-later**. v0.1.0 was released
  under MIT OR Apache-2.0; that historical grant is not revoked.
- Desktop installs are managed by the shared downloads provider, so progress and
  history are visible outside the install dialog.

### Security

- OIDC state/nonce/PKCE, one-time exchange codes and JWKS signature verification
  are covered by the server integration tests. API keys and share links remain
  on the roadmap.

## [0.1.0] - 2026-11-09

### Added

- Rust server with SQLite, JWT auth, roles (`admin`, `editor`, `user`), library
  scanning, IGDB/Steam metadata, search/filter/sort, bookmarks, progress states,
  playtime, versions and news.
- Range download streaming, download tickets and the URL-based ingest queue with
  resume and archive verification.
- React web UI and Tauri 2 desktop app for Windows/Linux, including local mode
  with an embedded server.
- Docker image, Compose example, GameVault archive-volume migration path and
  deployment documentation.
