# Console — build notes and brief deviations

Durable record of the places where a mission brief met the code and the
conservative option won. Every entry names the instruction, what the code
actually does, and the choice that was applied.

**Where to start:** [README.md](README.md) is the delivered-state index
(surfaces, budgets, gates, wave → milestone). This file is the deviation log,
newest milestone last.

## M1 (motion foundation)

1. **Where the route transition lives.** The brief asked to wrap
   `<Routes>` in `app.tsx` with `AnimatePresence`. `app.tsx` also owns the
   `AppShell` layout route; keying that tree per pathname would remount the
   shell on every navigation, resetting the scroll positions, the command
   palette and the single input-owner state. The transition is therefore
   implemented inside `components/shell/app-shell.tsx`, around the outlet
   (`PageTransition`), and the Console is excluded structurally because it
   never mounts `AppShell`. The exiting page is frozen through `useOutlet()`
   so it cannot render the incoming route.
2. **160 ms enter.** The house scale has 120 ms (`--dur-1`) and 180 ms
   (`--dur-2`); no 160 ms token exists. The enter uses `--dur-2` (180 ms) and
   the exit `--dur-1` (120 ms). The 20 ms difference is deliberate: one scale,
   no ad-hoc value.
3. **"Settings → Display".** The app has no Display category; the motion row
   and the "Your system asks for less motion." line live in Settings →
   Appearance, next to the other device preferences, and in the Console's own
   Appearance section (same store).
4. **OS reduced motion.** `prefers-reduced-motion` no longer drives any rule.
   The CSS block is `[data-motion="calm"|"off"]`; the eleven Tailwind
   `motion-reduce:` utilities became `motion-calm:`. The OS query is read only
   to show the hint, and `useMotionPreference` never flips the mode from it.
5. **Console motion migration.** `ConsoleRoomSettings.motion` is removed; a
   stored room record that still carries it is sanitised away (no silent
   migration). The Console row reads and writes the app-wide `ludex.motion`.
6. **Progress bars.** The brief bans animating `width`. The four progress
   indicators that used `transition-[width]` now update instantly instead of
   being rewritten as `scaleX` (RTL and rounded ends make the rewrite a visual
   change, and progress is functional data). Colour hover transitions were
   left untouched as instructed.
7. **Presence context.** The shell's `AnimatePresence` no longer sets
   `initial={false}`: that flag also disabled the initial animation of every
   nested motion element (the Settings pane and the game entrance). The first
   page now fades in on boot; later enter/exit timings are unchanged.
8. **Exiting pages and side effects.** During the 120 ms exit the outgoing
   page still subscribes to the router. `screens/settings.tsx` normalises
   `?section=` from an effect; without a `pathname === "/settings"` guard it
   dragged every new route back to Settings. The guard is part of M1.2.
9. **i18n baseline.** Five strings were added or reworded and are translated in
   the ten top-10 locales. Those files remain at 95 % overall because of
   pre-existing gaps; the coverage gate (95 %) is green and the new keys are at
   100 %.
10. **E2E motion gate.** `[data-motion="off"]` still creates 0.01 ms CSS
    animations for one frame. The spec ignores animations whose timing duration
    is ≤ 20 ms: they are not perceptible motion, and counting them would make
    "off" fail for a frame that never reaches the eye.

## M0-R3 (runtime probe)

- The desktop has no URL bar: `LUDEX_PERF=1` is injected as
  `window.__LUDEX_PERF__` plus a `ludex:perf` event after every page load
  (`tauri::Builder::on_page_load`). The global covers an overlay that mounts
  late, the event one that mounted early.
- The WebKit "version" in the probe is the ABI tail read from
  `/proc/self/maps`; the package version is not in the user agent and is not
  guessed from the soname.

## M2 (console shell)

1. **M2.4 is partial.** `components/console/ui/{StatusStrip,Legend,SystemMenu,
   Sheet,Backdrop}.tsx` exist and the shell imports them, but they are the
   console-owned entry points over the existing implementations; the 2 300-line
   `console-shell.tsx` still holds the orchestration, and `motion.ts`,
   `entrance.ts`, `parts.tsx` and `launch-plate.ts` were not physically moved
   out of `big-picture/`. Moving them is a mechanical rename across ~40 imports
   and would move the MOTION table's home; it needs its own commit and its own
   test pass. No dead file was deleted: the replacement tests the brief asks for
   are not written yet.
2. **The safe band is the overscan token.** The e2e gate reads `--bp-safe-x/y`,
   i.e. `max(44u, 5vw)` / `max(24u, 5vh)`: at 1080p that is the brief's 96u/54u,
   at 720p it is 5 % of 1280×720 (64/36 px). Deriving 96u from `--bp-u` at 720p
   would demand a band wider than the TV's own 5 % crop.
3. **Never zero focus.** The empty Downloads and Notifications sheets render a
   Back row, so a sheet with nothing in it still owns exactly one ring.
4. **Game surface.** `/console/game/:id` writes `data-focused` from its own
   React state instead of `data-gamepad-focus`; the global gamepad mark is
   still accepted by the ring CSS during the scope migration.
5. **Sizes.** The strip is 64u (`--bp-bar-h`), the legend 56u
   (`--bp-legend-h`), the system menu a 520u side panel with 72u rows.

## M3 (Stage)

1. **M3.6 is not done.** The Stage lives in `components/console/stage/`, but
   `motion.ts`, `entrance.ts`, `navigation.ts`, `parts.tsx`,
   `console-backdrop.tsx` and `launch-plate.ts` were not physically moved out of
   `big-picture/`, and no old layout was deleted (that needs replacement
   assertions in the same commit).
2. **Menu order (superseded by M5.1).** M2.5 fixed the order (Home, Library,
   Search, Downloads, Notifications, Collections, Settings…), which puts
   Settings six Downs away. M3.7(c) required ≤ 3 presses, so Settings and
   Notifications moved to slots 2 and 3. M5.1 then chose usage frequency —
   Home, Library, Settings — which restores the Library to slot 2 and budgets
   Settings at four presses; the M3 order is obsolete.
3. **Tabs are the non-empty shelves.** With a library that has a single shelf
   the tab strip renders nothing; a real library shows Recently played /
   Installed / Bookmarks / All games.
4. **The stage ring is a child span.** Chromium clipped the `[data-focused]`
   pseudo-element of the transformed flex tile to its right edge once the cover
   filled it; the tile draws the same geometry (2u inset, 3u border, same
   tokens) as a child span, and the pseudo is suppressed for that element.
5. **Rail after a shelf switch (fixed).** The `overflow: hidden` rail frame is
   still programmatically scrollable: moving DOM focus to a tile made the
   browser scroll that frame, which offset every tile without touching
   `offsetLeft` or the transform (box.x went negative after RB + three Rights).
   The rail now resets `scrollLeft/scrollTop` after every commit and once more
   on the next frame. `13-console-stage.spec.ts` passes at 720p and 1080p.
6. **Backdrop fade (fixed).** The entering plate is committed at opacity 0,
   forced through a reflow, then faded on the next frame; setting both in the
   same frame mounted it at opacity 1 and no transition ran.

## M3 artifacts (for the owner's machine)

- Desktop debug binary: `apps/desktop/src-tauri/target/debug/ludex` (built from
  this branch; the web UI is `apps/web/dist`).
- `docs/console/assets/m3/home-rest-1080.png` — Console home at rest, `?perf=1`.
- `docs/console/assets/m3/home-hold-right-1080.png` — the same home during a
  2 s held Right: the rail has travelled, the ring and title follow, the
  overlay reports the rAF cadence.
- `docs/console/assets/m3/library-rest-1080.png` — the global library at rest,
  `?perf=1`.

## M4 (library grid + game page) — done (A, A-R, B, C)

- **M4.0 done.** WebKitGTK 2.52.6 under Xvfb, 1920×1080, `?perf=1`:

  | Surface | fps | p50 | p95 | running |
  |---|---|---|---|---|
  | console library, rest | 54.0 | 16.0 | 38.9 | 0 |
  | console library, 2 s held Down | 48.5 | 16.0 | 19.1 | 0 |
  | game page, rest | 61.0 | 16.0 | 17.0 | 0 |
  | home, rest | 59.7 | 16.0 | 18.0 | 0 |

  Captures and `webkitgtk-1080.json` in `docs/console/assets/m4/`. The CI host has
  no GPU: this is the software reference, not a hardware verdict.
- **M4.1 done (Palier A).** `components/console/library/LibraryGrid.tsx`:
  Stage Tile reused, 7 columns at ≥1600 px and 5 below, fixed row height
  (tile 2:3 + gap + title reserve; the focused title is absolute and cannot
  reflow a row — the A.1 bug), one vertical track moved by `translate3d`, frame
  scroll reset + double-rAF re-measure, focused row ±2 rendered, LB/RB page the
  grid, nav grid steps, sort (title/last played/added/size) and filter
  (all/installed/bookmarks) drive the shell's shelves, tile Options (primary,
  Details, Collections, Hide/Show), and closing a sheet restores the ring on
  the same tile because the index never moves.
  - **Pad X/Y (M4-A-R):** the console routing consumes the `menu` action (pad
    X) as Filter and the `downloads` action (pad Y) as Sort on the library grid
    only; every other scope keeps the global meaning. `libraryPadIntent` is the
    pure routing rule and has unit tests. The legend for the library now names
    X Filter / Y Sort (pad labels added per family). Keyboard X/Y/C still opens
    the same sheets. Genre filtering stays excluded (no genre picker in the
    console); the filter sheet has All / Installed / Bookmarks.
- **M4.2 done (Palier B).** Game page (`components/console/surfaces/
  console-game-surface.tsx` + `components/console/game/game-surface-plan.ts`):
  full-bleed hero with a 56u two-line title, one meta line, the install state
  as a pill, one primary pill (Install + size / Play / Update — the M3.3
  logic), two round secondaries at 48u (Controller, Details), then two tabs
  below the fold (Overview · Your data). Removed: the Back button, the
  duplicated Version/Size/Genres rows, the printed install folder and the
  "Manage" label. The entrance is a real FLIP: the shell captures the pressed
  tile's rect (`coverRectOfSelected`) into `gameOrigin`, `flipFromRect` turns
  it into a translate/scale start frame, and the surface settles on the
  `gameDetail` spring; a deep link with no tile gets the plain fade. B (pad or
  Escape) leaves the page and the shell restores the origin surface, tile index
  included; the origin clears as soon as the surface is no longer `game`.
  Details is the pad-Y sheet on the game page (`controller.ts` grew a `game`
  hint context: play / details / exit) and its rows are Your data, Controller
  (with the active profile), Open folder when installed, Close.
  - **The FLIP is real from the grid.** `coverRectOfSelected` (the #229 launch
    helper) only looked at the desktop card, so a game opened from the library
    fell back to the page fade while the gate still saw running animations.
    It now prefers `[data-bp-stage-tile][data-focused="true"]` — the shared
    console Tile — and `14` asserts a transform/scale keyframe, not just a
    running animation.
  - **B restores the origin shelf.** Opening the game page sets the nav to the
    game's slot on the "all" shelf (`findGameShelf` prefers it). The harness
    also ingests a second game whose title sorts before the seeded ones, so
    coming back to `/console/library` shifted the ring by one. `openGamePage`
    now records the origin shelf id and index in `gameReturn`, and returning to
    home/library re-selects that exact slot (B.3). Two traps: the effect runs
    once in the frame between setting the slot and the route commit (still
    `surface === "library"`), so it only restores after the game surface has
    actually mounted; and the first library render after the return can still
    have empty shelves while the query settles, so the slot is kept until the
    origin shelf exists.
  - **Round secondary fix.** `.bp-root .bp-button` is a labelled pill: 24u
    inline padding plus the object radius. Applied to a 48u circle it collapsed
    the grid content box to 0 px (empty circles) and squared the radius. The
    circle now carries `.bp-round`, which zeroes the padding, sets a 9999px
    radius and gives the glyph 24u. Caught in the M4.3 Chromium capture, not
    by a unit test; `game-*.png` baselines were approved after the fix.
- **M4.3 done (Palier C).** `e2e/tests/14-console-library-game.spec.ts`:
  - (a) the focused tile and its ring stay inside the 5 % band and above the
    legend at 1280×720 and 1920×1080 after Down ×7, LB, RB. The first run
    failed at 720p with `y=-234` because programmatic focus scrolling moves the
    clipped frame (`scrollTop` 517 px) exactly like the M3 Stage rail; the
    frame now resets `scrollLeft/scrollTop` on commit, on the next frame and on
    every `scroll` event. The focused row is +2/−2 so Down ×7 lands at index 10
    of 12 with the band intact.
  - (b) a Down leaves a `transform` animation running on `.bp-library-grid-
    track`, the game page runs three `motion` animations on FLIP, and
    `motion=off` leaves zero on both.
  - (c) pad X opens the Filters sheet in one press and B restores the same
    tile index; the game page arrives on its primary action (one press).
  - (d) B from the game page restores the exact tile index (7 in the run), and
    from a sheet the ring comes back on the same tile.
  - `watchConsole().assertClean()` guards every test.
  - **Seeded shelf.** `scripts/e2e.sh` seeds one bookmarked archive, which is
    exactly one tile and makes every Down a no-op. The M4 spec seeds 14
    deterministic archives into `LUDEX_E2E_GAMES_DIR` through the shared
    `shelf-fixtures.ts` (the same writer the #270 perf probe uses), runs the
    real `/api/library/scan`, waits for the API to return them and bookmarks
    them so they land on the library's default shelf. Gate (a) asserts the
    ring moved to index ≥5, so a one-game shelf fails the gate instead of
    passing it vacuously.
- **Baselines.** `e2e/console-screenshots.mjs` gains `library` and `game` views
  and gates them alongside stage/wall; the update run produced 21 captures
  (…, 2160) with 0 overscan violations. Only the library and game PNGs are
  re-approved in this PR; every other view's baseline was restored with
  `git checkout`, so unrelated surfaces keep their old approval. The
  regenerated `manifest.json` records the M4 run's measurement counts for all
  views; the PNGs it describes for the five pre-M4 surfaces are still the old
  approvals (the manifest carries no hash), so their counts and their pixels
  come from different runs until the next full re-approval. Caught here
  because the update run rebuilt every view, not just the two new ones. Reference
  captures: `docs/console/assets/m4/library-grid-1080.png` and
  `game-page-1080.png` (Chromium, 1920×1080, `?perf=1`).
- **Deviations, all deliberate:**
  1. **Pad X/Y on the library.** The console consumes the `menu` action (pad X)
     as Filter and `downloads` (pad Y) as Sort on the library grid only;
     `libraryPadIntent` is the pure rule, unit-tested. Pad Y on the game page
     opens Details (the brief's Y = Détails). Every other scope keeps the
     global action meaning and `lib/gamepad*` is untouched.
  2. **Home → library ≤ 3 (resolved by M5.1).** Under the M3 order (home,
     settings, notifications, library, …) the budget was unattainable and the
     M4 test documented it instead of asserting it. M5.1 puts the Library
     second again (home, library, settings, …), so `15-console-settings`
     asserts home → library = 3 and home → settings = 4.
  3. **No genre filter.** The console has no genre picker; the filter sheet is
     All / Installed / Bookmarks, as in Palier A.
  4. **The second round secondary is Details, not Settings.** B.1 lists
     manette / réglages / état d'installation; M5 forbids settings work and
     B.2 makes Y the Details sheet on this page, so Details is the second
     circle and the installation state is the pill next to the primary. A
     Settings circle would either leave the page or open a sheet that does not
     exist yet. Revisit in M5.
  5. **No new navigation abstraction.** The sheet state, the game origin and
     the FLIP origin all live in the existing shell state; no route or
     navigation module was added.

## M5 (settings, downloads, notifications) — done

- **M5.1 menu order.** Home · Library · Settings · Search · Downloads ·
  Notifications · Collections · Diagnostics · Power. Usage frequency decided it:
  Library is three presses from home, Settings four. The M3 "Settings second"
  order is obsolete; `13-console-stage` and `12-console-shell` follow the new
  positions.
- **M5.2 settings rail.** 440u rail + 1000u pane; each row's value sits next to
  its label (the audit #9 complaint about a value at the far edge). Eight
  sections; the last row of every section is reachable above the legend at
  720p and 1080p (`15-console-settings` asserts it), which closes audit P0.
  The old footer table (Version / Server / Account / Controllers) is deleted;
  System → About is the only place those facts and the install folders appear.
  Display adds device-local **UI scale** (90/100/110 %) and **safe area**
  (5/7/9 %) with a live 16:9 preview, applied as `--bp-ui-scale` and
  `--bp-overscan` on the console root; defaults are the shipped ones. Copy that
  still said "room", "eight knobs" or described materials in player terms was
  rewritten (Style / Background / Accent / Corners / Spacing).
- **M5.4 graphics rendering.** `LocalSettings.graphicsMode` (`auto` |
  `compatible`) persists in the desktop settings file. Before `tauri::Builder`
  creates the window, `settings::apply_persisted_graphics_mode` loads that file
  (identifier + XDG/HOME, the `webview_profile` seam) and sets
  `WEBKIT_DISABLE_DMABUF_RENDERER=1` only for Compatible; Auto never writes the
  variable and never forces it to 0. Linux-only in effect; the enum round-trips
  on every platform. About prints the `runtime_graphics_info` values instead of
  duplicating a probe.
- **M5.3 downloads.** Active → Queue → History, one bar per task filled by
  `transform: scaleX(percent)` (no width animation), opacity-only breathing when
  the percent is unknown. Phases read Preparing / Downloading / Installing /
  Space required; a percent is printed only when the bar is determinate, so
  "Queued 100 %" and "Waiting for disk space 0 %" cannot occur. Speed is bytes
  with a space (`38 MB/s`, `t("MB/s")` → `Mo/s` in French) instead of bits.
- **M5.3 notifications.** One list (no 3-item cap, no "Showing x of y"),
  unread dot, titles clamp at two lines, details one line, relative time below
  seven days and an absolute date after.
- **Baselines.** Settings, Downloads and Notifications join the gated console
  views; the update run made 27 captures with 0 overscan violations. Stills seed
  `ludex.motion=off` so an indeterminate download bar cannot repaint forever and
  block `stableScreenshot`; this changes no geometry. Other views keep their
  previous approvals (their PNGs were restored).
- **13-console-stage flake (fixed).** The animation recorder started 300 ms
  after RB, inside the shelf's own 140 ms debounce + 280 ms crossfade, so a slow
  frame could attribute both plates to the Right press. The test now waits for
  the RB top plate to detach before sampling; the Right measurement is
  unchanged. Green locally and on CI.

### Deviations, all deliberate

1. **Section fade is CSS, not a Motion child.** The Settings fade used a keyed
   `motion.div`, but the app screen's `AnimatePresence initial={false}` context
   suppressed its `initial`, so no fade ran. It is now a 160 ms CSS keyframe
   (same numbers as `MOTION.settings`, opacity only) driven by `data-motion`:
   Calm 90 ms, Off none. The gate samples computed opacity across frames.
2. **Downloads keeps an aggregate bar** above the rows, in addition to the one
   bar per task; the per-task rule is asserted.
3. **Library section is scan + hidden.** It exposes "Rescan library" and brings
   hidden games back; it does not persist the grid sort/filter (those stay
   session surfaces, not device settings).
4. **Downloads section needs the desktop bridge.** Download method, keep
   archives and parallel downloads are the Rust settings; in a browser they are
   disabled with "Available in the desktop app.", like Graphics rendering.
5. **No first-launch/pairing/empty-library work** (M6) and no module split (M7).

## M6 (first run, pad-only)

- **M6-A done.** Every gate now mounts its own `InputProvider` scope, so a cold
  console answers the pad before the shell exists. The sign-in gate is
  pad-first: form stops, then the shared search on-screen keyboard (one OSK),
  and a real physical keystroke takes the visible input model back. Labels and
  fields carry the 24 px absolute floor (`max(24px, 28u)`, audit H1). The
  setup gate names the server address (`host:port` from the API base) and works
  "Try again" through `retryBoot`. The offline gate counts locally installed
  games and offers "Play offline" when there are any.
- **M6-A deviation.** The gate scope lives in `ConsoleGateFrame` (`InputProvider`
  around the frame), so no global provider changes were needed and jsdom gate
  tests mount a `QueryClient` for the profile query the provider reads.
- **M6-B done (server).** `POST /api/auth/device` (public, 10/IP/min) mints a
  6-char unambiguous code + 256-bit state; `POST /api/auth/device/approve`
  (session + write, 12/account/min) binds it exactly like the desktop handoff
  (bounded 1024 store, lazy expiry, constant-time compare, 410
  `device_unavailable` for unknown/expired, 409 on cross-account conflict) and
  inserts into the existing `DesktopHandoffs`, so claim + `oidc/exchange` are
  untouched. Audit names follow the repo convention (`device.code_created` /
  `device.code_approved`) instead of the brief's underscores.
- **QR: out of scope.** No QR encoder exists anywhere in the tree
  (pnpm-lock, package.json, Cargo) and M6 forbids new dependencies. Tracked as a
  follow-up, not installed.
- **M6-B deviation (corrected).** The first implementation gated device
  creation on a configured OIDC provider, mirroring `desktop-handoff`. The
  brief makes create public and provider-independent, so the gate was removed:
  create/approve are store operations; only `oidc/exchange` (unchanged) needs
  a provider. On a server without SSO the pairing screen mints codes that
  cannot be redeemed — the poll keeps waiting and regenerates at expiry.
- **M6-C done.** The signed-out gate defaults to pairing (6-char code at 56u,
  server address, polling every `intervalSeconds` ≥ 2 s, minute countdown,
  regeneration at expiry, clean stop at unmount); "Or sign in with an account"
  opens the pad-first form from M6-A. After sign-in, one Display step
  (UI scale + safe area with the M5 preview, skippable with B, replayable in
  Settings) precedes Home. The empty library offers Scan (admins), Install the
  desktop app and Change account on the pad. A filter that empties the shelves
  now says so and offers "Show all games" instead of the empty-library copy.
- **M6-D e2e note.** The harness configures no OIDC provider, so spec 16
  fulfils only `POST /api/auth/oidc/exchange` at the HTTP boundary (with the
  real admin session); device create/approve/claim are the real server
  routes, and the Rust suite covers the exchange end-to-end against a stub
  provider.

## M7 (module cut, visual gate, docs) — done

- **M7-A move.** Everything the console consumes moved from
  `components/big-picture/` to `components/console/` (tests with their
  modules, same content). `sound-panel.tsx` (desktop-only) moved to
  `components/settings/`. `big-picture/` is gone. Dead code removed in a
  separate commit: `layout-shelf.tsx` (pre-M3 shelf layout), `room-preview.tsx`
  (replaced by DisplayPreview in M5), `ui/SystemMenu.tsx` (unused re-export).
- **M7-A shell cut.** `console-shell.tsx` is now 415 lines (was 2517): a view
  that destructures the shell model and renders the JSX. The orchestration
  lives in `shell/use-console-shell-model.tsx`, the effects in
  `shell/use-console-watchers.ts` (sound wiring, route sync, phase witness,
  sleep probe, overlay clamp, search debounce, entrance, refresh) and the
  module helpers in `shell/console-shell-helpers.ts`. Launch plate and menu
  hosts stay in `surfaces/console-dialogs.tsx` / `console-overlays.tsx`.
  **Overshoot:** `use-console-shell-model.tsx` is ~2200 lines, above the
  400-line guideline: the handlers (overlay activation, commands, gamepad,
  keyboard, power) form one mutually recursive closure over the shell state.
  Splitting it further needs context-typed sub-hooks; tracked as follow-up.

### M7-C — docs consolidation

- `README.md` now describes what shipped, the budget/gate table and the wave →
  milestone mapping instead of the pre-redesign blueprint.
- `REDESIGN-SPEC.md` carries a delivered banner + mapping; the spec text is
  unchanged (design of record).
- `AUDIT-2026-12.md` is archived with the per-finding status (#1–#8, #10
  corrected; #9 partial by design — surfaces keep the 24u scale, gates carry
  the absolute 24 px floor; QR on the pairing gate is tracked separately).
- `PERFORMANCE.md` records the M4 software reference; `E2E.md` unchanged.
