# Console — build notes and brief deviations

Durable record of the places where a mission brief met the code and the
conservative option won. Every entry names the instruction, what the code
actually does, and the choice that was applied.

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
2. **Menu order.** M2.5 fixed the order (Home, Library, Search, Downloads,
   Notifications, Collections, Settings…), which puts Settings six Downs away.
   M3.7(c) requires ≤ 3 presses, so Settings and Notifications moved to slots 2
   and 3. The latest gate wins; the M2.5 order is superseded.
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

## M4 (library grid + game page) — in progress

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
- **M4.2/M4.3/M4.4 not done**: the game-page redesign (Palier B), the
  `14-console-library-game` gates and the baselines/PR (Palier C) are not
  implemented; no PR is open. The branch stops after a green Palier A.
