# Console mode (v2)

The Console is Ludex at three metres: the `/console/*` shell of the same SPA
as the desktop app, built to be driven with a gamepad alone on a TV, in the
spirit of the PS5 home and Steam Big Picture. This page describes the second
implementation, a from-scratch rewrite of the UI. It reuses the app's APIs,
stores, data hooks, Tauri commands, auth and business logic unchanged; nothing
of the first UI remains.

> The documents next to this one that describe milestones M0–M7, the 2026-12
> audit and the `bp-*` stylesheet (`BUILD-NOTES.md`, `REDESIGN-SPEC.md`,
> `AUDIT-2026-12.md`, `M0-REPORT.md`, `evidence.md`, `research/`, and
> `../big-picture/`) are the history of the first implementation. They are
> kept for the reasoning and the measurements; the code they point at is gone.
> `WEBKITGTK.md`, `PERFORMANCE.md` and `NATIVE-CHECKLIST.md` still apply: they
> are about the platform, not about one UI.

## Where things live

```
apps/web/src/
  components/console/
    console-app.tsx      lazy /console/* entry: gates, then the shell
    core/                no React UI: focus graph, geometry, pad vocabulary,
                         screen stack, dialogs store, legend store, keyboard model
    ui/                  the kit: FocusScope/Screen/Overlay/Focusable/Scroller,
                         controls, tiles and rails, dialogs, toasts, glyphs
    shell/               the frame: shell + screen stack, top bar, backdrop,
                         launch plate, power menu, gates, native event wiring
    screens/             one file per screen (+ a folder for its parts)
    data/                pure view models next to their unit tests
  lib/console/           logic shared with desktop settings (routes, display,
                         controller prefs, room, audio, session, power)
  lib/input/             the one gamepad loop and input-scope stack (shared)
  styles/console.css     the design system; console-<family>.css per screen family
```

The entry is mounted by `app.tsx` outside the desktop `Gate`, so the Console
owns its boot and sign-in screens. Providers stay global (QueryClient, Auth,
Settings, Preferences, Downloads, I18n, Toasts, one `InputProvider`).

## Screens

| Route | Screen | Notes |
|---|---|---|
| `/console` | Home | Rails: Continue playing, Installed, Favourites, Updates available, Ready to install. The wall and the hero follow the ring; A plays an installed game in one press, X opens its page. |
| `/console/library` | Library | The whole library in a windowed grid; filters, sort, collections, search. |
| `/console/search` | Search | Gamepad keyboard and live results. |
| `/console/collections`, `/console/collections/:id` | Collections | |
| `/console/game/:id` | Game page | Play / Resume / Install / Update / Uninstall, info, saves and data, game options, controller profile, properties. |
| `/console/downloads` | Downloads | Active, queue, history; pause, resume, cancel, retry, reorder. |
| `/console/notifications` | Notifications and activity | |
| `/console/settings[/section]` | Settings | `general`, `display`, `audio`, `controllers`, `library`, `home`, `downloads`, `system`. |
| `/console/power` | Power menu | Opens the menu over Home: exit Console mode, sign out, sleep, restart, quit. Start opens it anywhere. |
| (gates) | Boot, no server, setup pending, offline, pairing code, account sign-in, first-launch display step | Before the shell; same ring, legend and on-screen keyboard. |

`/bigpicture/*` still redirects to the matching `/console/*` path.

## Navigation model

**One input owner.** `lib/input/input-provider.tsx` runs the only gamepad
polling loop and keeps a stack of input scopes; the last enabled scope gets
every action and key. A Console surface is a `FocusScope` (`ui/scope.tsx`):
a `Screen`, an `Overlay`, or a gate.

**Real DOM focus, spatial moves.** Anything pressable is a `Focusable`, which
renders `data-cx-focus`. A direction picks the next element by geometry
(`core/spatial.ts`: candidates overlapping the ring on the cross axis win,
then the nearest; no wrap-around) and gives it real DOM focus, which is what
draws the ring. Containers shape the graph with attributes:

- `data-cx-group` re-enters on the child that last had the ring;
- `data-cx-contain="x|y|both"` stops the ring from leaving on that axis;
- `data-cx-entry` / `data-cx-autofocus` name the preferred child;
- `data-cx-snap` scrolls a whole block into view, not just the focused child.

A control can claim directions first (`onMove`: steppers, sliders).

**Scrolling is a transform.** `Scroller` renders a track moved with
`translate3d`; `core/focus.ts#reveal` walks every enclosing track when the
ring moves. There is no native scrolling and no `scrollTop` anywhere.

**B returns exactly where you were.** The shell keeps a stack of screens alive
(`core/stack.ts`): the five tabs stay mounted once visited, pushed screens sit
on top. Going back unhides the previous screen with its focus, scroll offset
and filters intact, because it was never unmounted. A scope takes the ring
when it becomes the input owner and remembers its last focused element, so
closing a dialog or the keyboard puts the ring back on the control that opened
it. Every in-Console navigation replaces the URL (`#/console/...`), so the
browser history never fights the pad.

**Buttons.**

| Pad | Keyboard | Does |
|---|---|---|
| D-pad / left stick (with repeat) | Arrows | Move the ring |
| A | Enter, Space | Press |
| B | Esc, Backspace | Back / close |
| X, Y | X, Y | Contextual shortcut; Y is Search unless a screen claims it |
| LB / RB | Q / E | Previous / next tab on tab screens; a pushed screen may use them |
| LT / RT | PageUp / PageDown | Page jump where the screen has one (Library grid, download queue); anywhere else they act as LB / RB, so a trigger is never dead |
| Start / Guide | Tab, F1 | Power menu |

The legend at the bottom is not written by hand: each scope publishes its
confirm label, back label and labelled shortcuts (`core/legend.ts`), and the
legend shows the scope that owns the pad, with the glyphs of the controller in
the player's hands (Xbox, DualSense, Switch, numbered, or keyboard keys).

**Text entry** always goes through the on-screen keyboard
(`useConsole().keyboard(...)`, `core/osk.ts`): X deletes, Y is space, LB
shifts, RB switches to symbols, Start submits, B cancels. A physical keyboard
types straight into it. There is no `<input>` in the Console; a test enforces
it.

**Dialogs** are promises (`confirm`, `choose`, `keyboard`) backed by a module
store, so gates can use them before the shell exists. A confirm opens on
Cancel. Overlays never set `aria-modal` (the pad loop stands down for
`aria-modal` dialogs, which belong to the desktop).

## Design system

`styles/console.css` is written under four rules, each pinned by
`styles/console-style.test.ts`:

1. **One unit.** `--u` is one pixel of a 1920×1080 frame
   (`min(100vw / 1920, 100vh / 1080) × UI scale`). Everything is sized in it,
   so 720p, 1080p and 4K show the same composition.
2. **Readable at 3 m.** Meta 24u, body 28u, lead 32u, title 40u, page title
   56u, hero 88u. Nothing below 20u.
3. **Safe area.** The band the TV is trusted to show is 5, 7 or 9 % in from
   each edge (`--cx-band-x` / `--cx-band-y`). `--safe-x` / `--safe-y` inset
   every screen; sideways content starts 20 units inside the band, so a
   focused tile that grows 8 % under its ring, and its caption, stay in the
   band. Rails bleed to the glass and keep their first tile on the margin.
   The first-launch step shows corner marks on the exact edge of the band.
4. **Compositor-only motion.** Only `transform` and `opacity` transition or
   animate. No `backdrop-filter`, no blur, no animated shadow: the focus glow
   is a static shadow on a pseudo-element whose opacity fades. This is what
   holds 60 fps on WebKitGTK (Wayland + NVIDIA) and WebView2.

Focus is a 4u ring with a glow, a scale, and an inverse fill on controls. The
wall is two stacked artwork layers that crossfade, under two static gradients;
`--cx-wall-opacity` and `--cx-wall-veil` bound how much artwork can reach a
word, and `theme/console-contrast.test.ts` holds the hero copy to 7:1 over the
worst artwork in every room and theme.

Colours are theme tokens only. The player's theme is re-cut for the room the
screen sits in (`theme/console-room.ts`: night, projector, daylight, arcade),
and the same desktop panels that edited the Console look still do.

## Writing a screen

```tsx
export function ExampleScreen() {
  const { nav, confirm, toast } = useConsole();
  return (
    <Screen id="example" aria-label={t("Example")} shortcuts={{ x: { label: t("Refresh"), run: refresh } }}>
      <TopBar /> {/* tab screens only */}
      <div className="cx-page">
        <Scroller axis="y" className="cx-column">
          <Row label={t("Open")} kind="nav" autoFocus onPress={() => nav.go(consolePathFor("game", { gameId: 1 }))} />
        </Scroller>
      </div>
    </Screen>
  );
}
```

Then add it to `lib/console/routes.ts` and `screens/index.tsx`. Keep logic in
`data/*.ts` with a unit test; keep the screen to layout and wiring. A disabled
action stays focusable and says why (`disabled` + `reason`).

## Tests

- `pnpm --filter @ludex/web test`: geometry, stack, pad vocabulary, keyboard
  model, kit behaviour in jsdom (`ui/scope.test.tsx`), gates
  (`console-app.test.tsx`), per-screen view models (`data/*.test.ts`), the
  stylesheet contract and contrast bounds.
- `e2e/tests/*console*`: the real UI in Chromium with a fake gamepad.
- `node e2e/console-screenshots.mjs`: captures every screen from the demo
  build (`VITE_USE_MOCKS=true`) at 720p, 1080p and 4K; `--gate` compares them
  with the baselines in `docs/assets/screenshots/console/`.
