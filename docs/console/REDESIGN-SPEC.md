# Console 2.0 — Big Picture redesign spec

**Status:** **delivered (M2–M6), 2026-12**. This document is now the design of
record, not a plan: every wave below shipped, the visual gate runs in PRs, and
the per-finding audit status is archived in [AUDIT-2026-12.md](AUDIT-2026-12.md).
Reference: Steam Big Picture / SteamOS Game Mode (2026), structure only.
Visual system: ARC × Swiss (#333).

| Wave | Shipped in | Merge |
|---|---|---|
| 1 — shell: menu, strip, legend, one ring | M2 | `69de6b2` |
| 2 — Home + Library (Stage, Wall, List, grid) | M3, M4 | `4dfa5fd`, `2e74c13` |
| 3 — Game page (hero, pill, round secondaries, Y details) | M4 | `2e74c13` |
| 4 — Settings rail, About sink, downloads copy/units | M5 | `b927c75` |
| 5 — first run: pairing, display step, offline, empty library | M6 | `a4a6216` |
| Cross-cutting — UI scale/underscan, visual gate in CI | M5, M7 | `b927c75`, this branch |
**Supersedes:** audit finding 8 ("persistent top nav rail") and its "one navigation layer (top)".
Big Picture has **no permanent navigation**: destinations live in a system menu opened by one
button, and the screen keeps a transparent status strip plus a bottom button legend.

| Surface | Big Picture | Ludex | Copy | Diverge |
|---|---|---|---|---|
| Home | Recent row → focused tile expands into the hero; tabs at the seam; feed | `/console` — hero of the focused game + rail | Focused item is the hero; metadata only there; tabs at the seam; content owns 100 % of the screen | No store, no social feed, no promoted content. Home is "resume + your library". |
| Library | Portrait art grid, no labels, X filter / Y sort, Options on a tile | `/console/library` — art grid default | Grid default; X filter, Y sort in the legend; Options opens the tile menu | Keep Poster / Wide / List as view modes inside Options (owner asked for a list view; none are deleted without sign-off). |
| Game page | Full-bleed hero, one green pill + round secondaries, tabs below the fold | `/console/game/:id` | Hero, one primary pill, round secondaries, tabs below the fold, Y for details | No store page, no community/compat tabs; our "community" is absent in v1. |
| System menu | Steam button → side menu: Home, Library, Store, Friends, Media, Downloads, Settings, Power; running game on top | Menu/Guide button → same panel | Item order below, running game injected at the top, no subtitle that explains the input | No Store/Friends/Media; Search, Notifications and Collections are peers because we have no strip affordance for them. |
| Status strip | Search, bell, network, battery, clock, avatar; drawn over content | Top strip | Status only, no focus stop: monogram, quiet state, downloads, network, battery, clock, avatar | Kept as an opaque strip (readability) but loses the wordmark, server, version, pad family and "Console mode". |
| Bottom legend | `STEAM MENU` left, `A SELECT B BACK` right | Legend strip | Menu key on the left; ≤3 context verbs on the right; the only place button semantics are taught | Verb glyphs are ours (keyboard/pad swap), never hardware names. |
| Settings | Left category rail, right pane, no search | `/console/settings` | Left rail + detail; sections hold content (Home), density (Library), scale (Display); About is the only place versions/serials exist | Our categories are smaller; no Apply button. |
| Downloads | Active item + queue (Up next / Scheduled) | `/console/downloads` | Active first, then queue and history, one bar per job | No drag reorder in v1 (same gap Valve shipped with). |
| Notifications | Bell in the strip, toasts mirrored | Menu item + avatar dot | One list, unread dot, open from the menu | Strip stays non-focusable; the menu is the pad path. |
| Power | Power inside the menu: Sleep, Shut down, Restart, Change account | `/console/power` | Same list; destructive rows confirm with Cancel selected | "Exit Console mode" stays out of the player's list (audit 7). |
| First run | Language → time zone → network → sign-in → update → Home; controller pairing on TV | gates | Wave 5: display size first, pairing, then Home | No account wall without a local path; the offline promise is the differentiator. |
| Offline | Installed games still launch; indicator in the strip | banner + strip | Keep the sentence "42 installed games still play" | The banner stays a separate line: it is the product promise, not chrome. |

## Shell model

**System menu** (one button: pad Menu/Guide, keyboard `M`; `Esc` still opens Power in a console
session). It is a non-modal panel: the library keeps its selected card, B restores it.

1. *Running game* (only while one runs): title + "Playing now" → its game page.
2. Home — `/console`
3. Library — `/console/library`
4. Search — `/console/search`
5. Downloads — `/console/downloads` (count as trailing state)
6. Notifications — unread dot as trailing state
7. Collections
8. Settings — `/console/settings`
9. Diagnostics — kept for #298 in Wave 1; moves to Settings → System in Wave 4
10. Power — `/console/power`

No item repeats an action already on the focused game (no "Play or install", no "Game page",
no "Manage"). Order is fixed; the menu is the only global navigation and never a tab bar.

**Status strip** — left: monogram (also the pointer path to the menu), then a quiet state
(refreshing). Right: downloads (count and percent), network state (a dot; the offline banner carries
the words), pad battery, clock, avatar with the unread dot. Removed: wordmark, server label/IP,
"Console mode", pad family/profile, version. No element in the strip takes the focus ring.

**Bottom legend** — fixed row inside the safe band: menu key on the left, up to three verbs on the
right (`A Play/Install`, `B Back`, plus `X Filter` / `Y Sort` on Library). One strip at a time: the
legend hides while a sheet or the launch plate is up, and the sheet carries its own.

**Disappears in this redesign:** the destination band (Search · Library · Downloads · Settings ·
Power), the metadata footer (pad family, profile name, vibration, "Keyboard only"), the
server/IP/version/path chrome, the Home shelf-chip row, the menu subtitle, and every label that
explains the input model.

## Focus language

- **One ring token.** `--bp-ring-width` (3u: ≈3 px at 1080, ≈2.2 px at 720), `--bp-ring-color`
  (`--stage-ink`: light in every room, so it reads on art and on the chrome), `--bp-ring-gap` (2u of
  the room's deepest ink between the ring and the object edge). It is drawn **inside** the object's
  bounds: a 5 % overscan crop cannot remove it, and a scroller cannot clip it.
- **Where it sits.** Cards and rows: an inset rim on the art or row (no bar outside the object; the
  6 px bracket is deleted). Controls: the same width and colour as an inset outline. One geometry,
  one colour, everywhere.
- **Safe area.** Interactive content stays inside the existing 5 % safe band (`--bp-safe-x/y`);
  the ring adds nothing outside the object, so the crop is decorative only.
- **Selection vs focus.** *Selected* is persistent: active tab underline, installed dot, "Playing
  now", the primary pill. *Focused* is the ring, and there is exactly one on screen. Moving region
  removes the old ring instead of dimming it; the selected card keeps its ring while it is the
  focused object and gets it back when a sheet closes.
- **Never zero focus.** Every route, sheet close, window focus and pad reconnect re-asserts the
  ring; no state may render with none.
- Motion: 120 ms ease-out on ring and scale, no bounce. A held direction lands on the final frame.

## Home model

The focused tile **is** the hero: focus a cover, the hero above it becomes that game — title,
one meta line, install state, one primary action. Metadata appears only there; the rail carries a
title under the focused cover and nothing under the rest. Tabs (Recently played · Installed ·
Bookmarks · All games) sit at the seam between hero and rail, moved by LB/RB; they stick on scroll.
No destination band, no chip row, no page title. Wave 1 keeps the current hero-above-rail
composition and drops the chips; Wave 2 adds the seam tab strip and the metadata budget.

## Library

Grid of 2:3 portrait art, no labels under tiles, focused tile scales ≈1.04 and wears the ring.
X filter (installed, bookmarks, collection, genre), Y sort (title, last played, date added, size),
both prompted in the legend. Options on a focused tile opens the same non-modal sheet: play/install,
details, collection, hide. Search is `/` or the menu. **View modes** (Poster / Wide / List) move into
Options; the default is the grid. Nothing is deleted before sign-off.

## Game page

Full-bleed hero with the title as the only heading. One primary pill pinned near the bottom of the
hero (Play / Resume / Install / Update), then round secondaries at 10u gaps: controller, settings,
install state. Tabs (Overview · Your stuff) start below the fold; Y opens the details sheet. No Back
button (B is the back), no version/size/folder row, no duplicated genres. Entry from a card: A plays,
Y opens details.

## Settings

Left category rail + right pane, no search, no Apply: General · Display · Audio · Controller ·
Library · Home · Downloads · System. Content preferences live under Home, density under Library,
scale and underscan under Display; **System → About** is the only place version, server and paths
exist. The current footer table of Version/Server/Account/Controllers is deleted in Wave 4.

## Five decisions that need the owner's taste

1. **Ring colour.** White ring (recommended: reads on any cover, on the vermilion primary, in every
   room) vs signal ring (brand-coloured, disappears on red art and on the primary button).
2. **Diagnostics in the menu.** Keep it as a 9th item for #298 (recommended for Wave 1) or move it
   to Settings → System and ship an 8-item menu? Recommendation: move it in Wave 4.
3. **View modes.** Keep Poster / Wide / List behind Options (recommended: the owner asked for a list
   view; Valve's grid-only library is a documented complaint) vs grid only.
4. **Home hero.** Keep hero-above-rail (recommended v1: our art is 2:3 and the 16:9 hero we have is
   a fallback; a true in-row 630×310 expansion needs authored wide art) vs in-row expanding tile.
5. **A second running game.** One running game with an explicit "Keep both" in an advanced dialog
   (recommended: consoles suspend, Valve's dialog is a documented confusion) vs Valve's
   launch-anyway flow.

## Wave plan

| Wave | Scope | Gate |
|---|---|---|
| **1 (this change)** | Shell: system menu, status strip, bottom legend, band/footer/metadata chrome removed, one ring token, Home without chips | unit tests, `tsc`, lint, focus-scroll at 720p, screenshot gate reported (not re-approved) |
| 2 | Home + Library: seam tabs, metadata budget, grid default, X/Y, Options sheet, view modes inside Options | screenshots at 720/1080, press budget ≤ 3 for Library |
| 3 | Game page: hero + pill + round secondaries, tabs below the fold, Y details, B only | B returns to the exact card; no plumbing text on the page |
| 4 | Settings + Downloads: left rail, About sink, one control grammar, honest download rows | 720p rows, copy review |
| 5 | First run + display: UI scale and underscan, device pairing, offline setup, empty-library actions | controller-only boot on hardware |

Cross-cutting: UI scale and underscan ship with Wave 5. `--bp-u` already tracks the viewport
(0.72 at 720p, 1 at 1080p, 2 at 4K); the ring and legend are expressed in it.

## Deliberately not copied

Store, Friends, Media, the QAM hardware rail, the in-game overlay dock, shader/compat/performance
surfaces, and any Steam string, icon or layout. Promoted content never enters Home. No permanent
navigation bar: content owns the screen.
