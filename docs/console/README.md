# Console — delivered state (M2–M7)

The Console is the 10-foot `/console/*` shell in the same SPA as the desktop
app. This page is the index; the per-surface detail lives in
[BUILD-NOTES.md](BUILD-NOTES.md) and the measurements in
[evidence.md](evidence.md), [PERFORMANCE.md](PERFORMANCE.md) and
[NATIVE-CHECKLIST.md](NATIVE-CHECKLIST.md).

**Status:** the redesign is delivered through M6 and hardened by M7. The
remaining work is hardware validation ([NATIVE-CHECKLIST.md](NATIVE-CHECKLIST.md))
and one tracked follow-up (QR on the pairing gate). The 2026-12 audit is
closed with its per-finding status in [AUDIT-2026-12.md](AUDIT-2026-12.md).

## What ships

- **One shell, one input owner.** `ConsoleApp` (lazy route, outside the desktop
  `Gate`) mounts `ConsoleShell`; one `InputProvider` stack owns pad/keyboard
  dispatch, the gates included. No desktop toasts, dialogs or sidebars can
  paint inside `/console`.
- **One focus ring.** `data-focused` is written from React state; every
  surface, sheet and gate draws the same ring and drops it when a layer above
  takes focus. The ring is always revealed inside the legend (audit #1).
- **System menu, not a nav bar.** Home · Library · Settings · Search ·
  Downloads · Notifications · Collections · Diagnostics · Power, plus the
  running game on top. Usage-frequency order (M5.1): Library in 3 presses,
  Settings in 4; both budgets asserted.
- **Home:** a Stage rail of portrait tiles on one `translate3d` track, a hero
  whose primary action is derived from install state, seam tabs, a two-layer
  backdrop (140 ms debounce, 280 ms fade). Wall and List are the other two
  compositions.
- **Library:** a grid of the same Tile, sort/filter/options sheets (keyboard
  X/Y/C, pad X/Y on the grid only), pages with LB/RB. The game page opens with
  a FLIP from the pressed tile and B restores the exact tile.
- **Game page:** hero, one primary pill, two round secondaries (Controller,
  Details), two tabs below the fold (Overview, Your data), details on pad Y.
  B is the only back.
- **Settings:** 440u rail + 1000u pane, eight sections, values next to labels.
  Display has UI scale and safe area with a live preview; System owns About
  (the only version/server/paths in the console) and the persisted Graphics
  rendering choice (Auto / Compatible, read before the window exists).
- **Downloads and notifications:** Active/Queue/History, one `scaleX` bar per
  task, honest phases and MB/s; one notification list with unread dots,
  two-line titles and relative-under-a-week / absolute-after time.
- **First run:** the signed-out gate defaults to 6-character device pairing
  (approved at `#/pair` on another device, redeemed through the existing
  desktop-handoff claim + OIDC exchange), with the shared on-screen keyboard
  one press away. One Display step precedes Home. The empty library offers
  Scan / Install the desktop app / Change account.

## Budgets and gates

| Gate | Where |
|---|---|
| Ring fully inside the 5 % band at 720p and 1080p, above the legend | `12-console-shell`, `13-console-stage`, `14-console-library-game`, `15-console-settings` |
| Press budgets: Library 3, Settings 4, library→filter ≤2, game→primary ≤1 | `13`, `14`, `15`, `16` |
| Type floor: 24u at 1080p / 17.28px at 720p on surfaces, 24 px absolute on gate controls, aria-hidden included | `08-console-antislop` |
| Motion: running transform/opacity on the named surfaces; `motion=off` silent | `11-motion`, `13`, `14` |
| One bar per download task, `scaleX`, no determinate 0 %/100 % lies | `15-console-settings` |
| Visual baselines: 13 views × 720p/1080p/4K + 5 % overscan crop, compared in PRs | `Console visual gate` job (`console-screenshots.mjs --gate`) |

The TV performance probe stays opt-in (`LUDEX_E2E_PERF=1`); its software
reference and procedure are in [PERFORMANCE.md](PERFORMANCE.md).

## Wave → milestone

| Spec wave | Milestone | Merge |
|---|---|---|
| Wave 1 — shell | M2 | `69de6b2` |
| Wave 2 — Home + Library | M3 / M4 | `4dfa5fd` / `2e74c13` |
| Wave 3 — Game page | M4 | `2e74c13` |
| Wave 4 — Settings + Downloads | M5 | `b927c75` |
| Wave 5 — first run | M6 | `a4a6216` |
| Visual gate + docs + module cut | M7 | this branch |

The wave plan and design rationale remain in
[REDESIGN-SPEC.md](REDESIGN-SPEC.md); the research corpus under `research/` is
historical and no longer the source of truth.

## Documents

| Document | What it is |
|---|---|
| [BUILD-NOTES.md](BUILD-NOTES.md) | Deviations, fixes and why, milestone by milestone |
| [REDESIGN-SPEC.md](REDESIGN-SPEC.md) | The design of record (delivered M2–M6) |
| [AUDIT-2026-12.md](AUDIT-2026-12.md) | The independent audit, archived with per-finding status |
| [evidence.md](evidence.md) | Safe-area, press-budget and anti-slop evidence |
| [E2E.md](E2E.md) | The browser harness, the native bridge, how to add a spec |
| [PERFORMANCE.md](PERFORMANCE.md) | TV boot, rail frames, long tasks, heap, the opt-in probe |
| [WEBKITGTK.md](WEBKITGTK.md) | Engine spike (software compositor, no hardware verdict) |
| [NATIVE-CHECKLIST.md](NATIVE-CHECKLIST.md) | The real Windows + Sunshine measurement |
| [../CONSOLE-SESSION.md](../CONSOLE-SESSION.md) | The Wayland session, autologin, backups, rollback |
