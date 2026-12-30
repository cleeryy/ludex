import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { FakePad } from "../pad";
import { installNativeBridge } from "../native";
import { watchConsole } from "./helpers";
import {
  FAVOURITES,
  SHELF,
  activeHost,
  bootConsole,
  expectLegend,
  expectSurface,
  legendMap,
  oskType,
  oskValue,
  ring,
  ringId,
  seedConsoleLibrary,
  settle,
  shelfGames,
  step,
  trackOffsets,
  waitForRing,
  walkTo,
} from "./console-helpers";

/**
 * Home, Library, Search, Collections and the game page, driven with the pad.
 *
 * Two kinds of device: a browser (a companion that browses and downloads) and
 * the desktop app (which installs and plays). The desktop is simulated by the
 * Tauri bridge in `e2e/native.ts`; the input loop, the shell and the server
 * are the real ones in both.
 */

const auth = () => ({ Authorization: `Bearer ${process.env.LUDEX_E2E_TOKEN ?? ""}` });

async function libraryTotal(request: APIRequestContext, query = ""): Promise<number> {
  const response = await request.get(`/api/games?limit=1${query ? `&q=${encodeURIComponent(query)}` : ""}`, { headers: auth() });
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { total: number }).total;
}

async function asDesktop(page: Page, request: APIRequestContext, installed: number, holdLaunch = true) {
  const games = await shelfGames(request, FAVOURITES.prefix);
  const bridge = await installNativeBridge(page, {
    serverUrl: process.env.LUDEX_E2E_BASE_URL ?? "",
    token: process.env.LUDEX_E2E_TOKEN ?? "",
    installed: games.slice(0, installed).map((game) => ({ gameId: game.id, title: game.title })),
    holdLaunch,
  });
  return { bridge, games };
}

const heroTitle = (page: Page) => page.getByTestId("home-hero-title");

/** The ring sits inside the element with this test id. */
async function ringInside(page: Page, testId: string): Promise<boolean> {
  return page.evaluate(
    (id) => Boolean(document.activeElement?.closest(`[data-testid="${id}"]`)),
    testId,
  );
}

/** Grid position of the focused tile: its row, and how many tiles a full row holds. */
async function gridPlace(page: Page): Promise<{ row: number; column: number; columns: number; gameId: number } | null> {
  return page.evaluate(() => {
    const active = document.activeElement;
    const row = active?.closest<HTMLElement>(".cx-grid-row");
    if (!(active instanceof HTMLElement) || !row) return null;
    const tiles = Array.from(row.querySelectorAll("[data-cx-focus]"));
    const grid = row.closest("[data-cx-grid]");
    const columns = Math.max(...Array.from(grid?.querySelectorAll(".cx-grid-row") ?? []).map((item) => item.querySelectorAll("[data-cx-focus]").length));
    return {
      row: Number(row.dataset.row ?? "-1"),
      column: tiles.indexOf(active),
      columns,
      gameId: Number(active.getAttribute("data-game-id") ?? "0"),
    };
  });
}

async function place(page: Page) {
  const value = await gridPlace(page);
  if (!value) throw new Error(`the ring is not on a grid tile (it is on ${await ringId(page)})`);
  return value;
}

/** Types on the Search screen's own keys: walk to each key, press A. */
async function searchType(page: Page, pad: FakePad, text: string): Promise<void> {
  for (const char of Array.from(text)) {
    if (char === " ") {
      await pad.tap("y");
      continue;
    }
    await walkTo(page, pad, page.locator(`[data-search-key=${JSON.stringify(char)}]`), { maxSteps: 24 });
    await pad.tap("a");
  }
}

const searchValue = (page: Page) => page.getByTestId("search-field").locator(".cx-search-value");

test.describe("console home, library and game", () => {
  test.beforeAll(async () => {
    await seedConsoleLibrary();
  });

  /* ---------------------------------- home --------------------------------- */

  test("home: the hero names the game under the ring, along a rail and across rails", async ({ page }) => {
    const errors = watchConsole(page);
    const pad = await bootConsole(page);
    await expectSurface(page, "home");

    // A browser installs nothing: Favourites first, then the rest of the library.
    const rails = await page.locator("[data-testid^='home-rail-']").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-testid")));
    expect(rails).toEqual(["home-rail-favourites", "home-rail-library"]);
    await expectLegend(page, { start: "Menu", y: "Search", a: "Details" });

    // Along the rail: the hero follows every step.
    for (let index = 0; index < 4; index += 1) {
      const tile = await ring(page);
      expect(tile.gameId, "the ring is on a game tile").not.toBeNull();
      await expect(heroTitle(page)).toHaveText(tile.label);
      expect(await ringInside(page, "home-rail-favourites")).toBe(true);
      await step(page, pad, "right");
    }
    expect((await ring(page)).label).toBe("Console Fav 05");

    // The end of a rail is an edge, not a wrap.
    await step(page, pad, "right", 6);
    expect((await ring(page)).label).toBe(`Console Fav 0${FAVOURITES.count}`);
    const [, favouritesOffset] = [0, ...(await trackOffsets(page)).filter((offset) => offset > 0)];
    expect(favouritesOffset, "the rail slid to keep the ring on screen").toBeGreaterThan(0);

    // Across rails: the next rail opens where it was left (its first tile).
    await step(page, pad, "down");
    expect(await ringInside(page, "home-rail-library")).toBe(true);
    const second = await ring(page);
    await expect(heroTitle(page)).toHaveText(second.label);
    await step(page, pad, "up");
    expect((await ring(page)).label, "the rail remembers its tile").toBe(`Console Fav 0${FAVOURITES.count}`);
    await expect(heroTitle(page)).toHaveText(`Console Fav 0${FAVOURITES.count}`);

    // The last tile of a long rail leads to the whole library.
    await step(page, pad, "down");
    const more = page.getByTestId("home-rail-library").locator(".cx-tile-more");
    await expect(more).toHaveCount(1);
    await walkTo(page, pad, more, { order: "horizontal" });
    expect((await ring(page)).onScreen, "the far end of the rail is on screen").toBe(true);
    await pad.tap("a");
    await expectSurface(page, "library");
    await pad.tap("b");
    await expectSurface(page, "home");
    expect(await page.evaluate(() => document.activeElement?.classList.contains("cx-tile-more"))).toBe(true);

    errors.assertClean();
  });

  test("a launch that starts: the plate stays until the game is on screen", async ({ page, request }) => {
    test.setTimeout(60_000);
    const errors = watchConsole(page);
    const { bridge, games } = await asDesktop(page, request, 2, false);
    const pad = await bootConsole(page);
    await expectSurface(page, "home");
    expect((await ring(page)).gameId).toBe(games[0].id);

    // A: `launch_game` answers at once (the process exists). The game has not
    // drawn anything yet, so the plate must not leave.
    await pad.tap("a");
    const plate = page.getByTestId("launch-plate");
    await expect(plate).toHaveAttribute("data-status", "starting");
    await expect(plate).toContainText(`Starting ${games[0].title}`);
    await expect(plate).toContainText("Waiting for the game to appear");
    await expectLegend(page, {});
    // Well past the old 900 ms: still there, and it still owns the pad.
    await page.waitForTimeout(3_500);
    await expect(plate).toHaveAttribute("data-status", "starting");
    for (const button of ["a", "b", "start"] as const) await pad.tap(button);
    await expect(plate).toHaveAttribute("data-status", "starting");
    expect(await bridge.callCount("launch_game")).toBe(1);
    await expect(page.getByTestId("power-menu")).toHaveCount(0);

    // A report about another game changes nothing.
    await bridge.emit("game://focus", { gameId: games[1].id, sessionId: "other", focused: true, window: "1" });
    await page.waitForTimeout(1_200);
    await expect(plate).toHaveAttribute("data-status", "starting");

    // The desktop app put the game's window in the foreground: the plate leaves.
    await bridge.emit("game://focus", { gameId: games[0].id, sessionId: "e2e-session", focused: true, window: "42" });
    await expect(plate).toHaveCount(0, { timeout: 5_000 });
    await waitForRing(page);
    expect((await ring(page)).gameId, "the ring is back on the game that was started").toBe(games[0].id);

    errors.assertClean();
  });

  test("the desktop app's own reading of the pad drives the Console: d-pad and triggers", async ({ page, request }) => {
    test.setTimeout(60_000);
    const errors = watchConsole(page);
    const { bridge, games } = await asDesktop(page, request, 3);
    await bootConsole(page);
    await expectSurface(page, "home");
    expect((await ring(page)).gameId).toBe(games[0].id);

    // The web view's pad reports no d-pad and no trigger (the fake pad is
    // idle). The desktop app reads them itself and says so in `pad://state`.
    const frame = (pressed: number[], target = "main") => {
      const buttons = Array.from({ length: 17 }, (_, index) => (pressed.includes(index) ? 1 : 0));
      return { target, pads: [{ index: 0, id: "Pad (STANDARD GAMEPAD)", buttons, axes: [0, 0, 0, 0] }] };
    };
    const tap = async (button: number, target = "main") => {
      await bridge.emit("pad://state", frame([button], target));
      await page.waitForTimeout(90);
      await bridge.emit("pad://state", frame([], target));
      await page.waitForTimeout(160);
    };

    // D-pad right, then left: the ring moves along the rail and comes back.
    await tap(15);
    expect((await ring(page)).gameId).toBe(games[1].id);
    await tap(14);
    expect((await ring(page)).gameId).toBe(games[0].id);

    // A frame addressed to the floating overlay is not this window's to act on.
    await tap(15, "overlay");
    expect((await ring(page)).gameId).toBe(games[0].id);
    // The pad comes back to this window with nothing held.
    await bridge.emit("pad://state", frame([]));
    await page.waitForTimeout(160);

    // Home has nothing to page, so the triggers are not dead there: they act
    // as the bumpers next to them. Right trigger: the next tab. The Library
    // pages with its triggers, so the left bumper is the way back.
    await tap(7);
    await expectSurface(page, "library");
    await tap(4);
    await expectSurface(page, "home");

    // The right bumper, read the same way: the Library, ring on its first tile.
    await tap(5);
    await expectSurface(page, "library");
    await waitForRing(page);
    expect(await place(page)).toMatchObject({ row: 0, column: 0 });

    // D-pad down and up walk the grid.
    await tap(13);
    expect((await place(page)).row).toBe(1);
    await tap(12);
    expect((await place(page)).row).toBe(0);

    // The triggers page the grid: right trigger down, left trigger back up.
    await tap(7);
    expect((await place(page)).row, "RT moves more than one row").toBeGreaterThan(1);
    await tap(6);
    expect((await place(page)).row).toBe(0);

    // An analog trigger that is only half pulled still counts as pulled.
    await bridge.emit("pad://state", {
      target: "main",
      pads: [{ index: 0, id: "Pad (STANDARD GAMEPAD)", buttons: Array.from({ length: 17 }, (_, index) => (index === 7 ? 0.7 : 0)), axes: [0, 0, 0, 0] }],
    });
    await page.waitForTimeout(90);
    await bridge.emit("pad://state", frame([]));
    await page.waitForTimeout(160);
    expect((await place(page)).row).toBeGreaterThan(1);

    errors.assertClean();
  });

  test("the in-game overlay opens over the Console, owns the pad, and tells the desktop app when it closes", async ({ page, request }) => {
    test.setTimeout(60_000);
    const errors = watchConsole(page);
    const { bridge, games } = await asDesktop(page, request, 3);
    const pad = await bootConsole(page);
    await expectSurface(page, "home");
    expect((await ring(page)).gameId).toBe(games[0].id);

    // The overlay gesture was made while the Console itself has the focus: the
    // desktop app asks the main window to draw the overlay in place.
    const overlay = page.locator('[data-overlay-mode="in-app"]');
    await expect(overlay).toHaveCount(0);
    await bridge.emit("overlay://open", null);
    await expect(overlay).toBeVisible();
    await expect(overlay).toContainText("Ludex overlay");
    // The ring is inside the panel, on one of its own targets.
    await expect.poll(() => page.evaluate(() => document.activeElement?.hasAttribute("data-overlay-target") ?? false)).toBe(true);

    // The pad drives the panel and nothing underneath: the Console stays on
    // Home, no game starts, the power menu does not open.
    for (const button of ["right", "down", "left", "up", "rb", "lb", "start"] as const) await pad.tap(button);
    await expect(overlay).toBeVisible();
    await expect(page.locator(".cx-root")).toHaveAttribute("data-cx-surface", "home");
    expect(await page.evaluate(() => document.activeElement?.hasAttribute("data-overlay-target") ?? false), "the ring never left the panel").toBe(true);
    expect(await bridge.callCount("launch_game")).toBe(0);
    await expect(page.getByTestId("power-menu")).toHaveCount(0);
    await expect(page.getByTestId("launch-plate")).toHaveCount(0);

    // B closes it, the desktop app is told, and the ring is back on the tile.
    const closesBefore = await bridge.callCount("close_overlay");
    await pad.tap("b");
    await expect(overlay).toHaveCount(0);
    expect(await bridge.callCount("close_overlay")).toBe(closesBefore + 1);
    await waitForRing(page);
    expect((await ring(page)).gameId).toBe(games[0].id);

    // The Console answers the pad again.
    await step(page, pad, "right");
    expect((await ring(page)).gameId).toBe(games[1].id);

    // Closed from the desktop side (the gesture again): the panel leaves too.
    await bridge.emit("overlay://open", null);
    await expect(overlay).toBeVisible();
    await bridge.emit("overlay://close", null);
    await expect(overlay).toHaveCount(0);
    await waitForRing(page);
    expect((await ring(page)).gameId).toBe(games[1].id);

    errors.assertClean();
  });

  test("home on a device with installs: Installed leads, A plays, X opens the page, the launch owns the pad", async ({ page, request }) => {
    test.setTimeout(90_000);
    const errors = watchConsole(page);
    const { bridge, games } = await asDesktop(page, request, 2);
    const pad = await bootConsole(page);
    await expectSurface(page, "home");

    const rails = await page.locator("[data-testid^='home-rail-']").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-testid")));
    expect(rails[0]).toBe("home-rail-installed");
    expect(await ringInside(page, "home-rail-installed")).toBe(true);
    const tile = await ring(page);
    expect(tile.gameId).toBe(games[0].id);
    await expectLegend(page, { start: "Menu", y: "Search", x: "Details", a: "Play" });

    // X: the game page, with Play as its main button.
    await pad.tap("x");
    await expectSurface(page, "game");
    await expect(page.getByTestId("game-title")).toHaveText(games[0].title);
    await expect(page.getByTestId("game-primary")).toContainText("Play");
    await pad.tap("b");
    await expectSurface(page, "home");
    expect((await ring(page)).gameId).toBe(games[0].id);

    // A: the launch plate takes the screen and the pad at once.
    await pad.tap("a");
    const plate = page.getByTestId("launch-plate");
    await expect(plate).toHaveAttribute("data-status", "launching");
    await expect(plate).toContainText(`Starting ${games[0].title}`);
    await expectLegend(page, {});
    // Mashing A cannot start it twice, and B cannot abandon a launch in flight.
    for (const button of ["a", "a", "b", "start", "a"] as const) await pad.tap(button);
    await expect(plate).toHaveAttribute("data-status", "launching");
    await expectSurface(page, "home").catch(() => undefined);
    expect(await bridge.callCount("launch_game")).toBe(1);
    await expect(page.getByTestId("power-menu")).toHaveCount(0);

    // A launch that takes too long says so and can be dismissed.
    await expect(plate).toHaveAttribute("data-status", "slow", { timeout: 15_000 });
    await expect(plate).toContainText("taking longer than usual");
    await expectLegend(page, { b: "Dismiss" });
    await pad.tap("b");
    await expect(plate).toHaveCount(0);
    await waitForRing(page);
    expect((await ring(page)).gameId, "the ring is back on the game that was started").toBe(games[0].id);
    expect(await bridge.callCount("launch_game")).toBe(1);

    errors.assertClean();
  });

  /* --------------------------------- library -------------------------------- */

  test("library: the grid is walked with the D-pad, paged with the triggers, and B goes back to the top", async ({ page, request }) => {
    const errors = watchConsole(page);
    const total = await libraryTotal(request);
    const pad = await bootConsole(page, "/library");
    await expectSurface(page, "library");
    await expect(page.getByTestId("library-count")).toHaveText(`${total} games`);
    await expectLegend(page, { start: "Menu", y: "Search", x: "Filter & sort", lt: "Page", rt: "Page", b: "Back", a: "Details" });

    const start = await place(page);
    expect(start).toMatchObject({ row: 0, column: 0 });
    const { columns } = start;
    expect(columns).toBeGreaterThanOrEqual(4);

    // Along a row, to its end; the edge does not wrap to the next row.
    await step(page, pad, "right", columns - 1);
    expect(await place(page)).toMatchObject({ row: 0, column: columns - 1 });
    await step(page, pad, "right");
    expect(await place(page)).toMatchObject({ row: 0, column: columns - 1 });

    // Down keeps the column; Up comes back row by row (the row above is clipped
    // under the top bar by then: it is still the row above).
    const corner = (await place(page)).gameId;
    await step(page, pad, "down");
    expect(await place(page)).toMatchObject({ row: 1, column: columns - 1 });
    await expectLegend(page, { start: "Menu", y: "Search", x: "Filter & sort", lt: "Page", rt: "Page", b: "Back to top", a: "Details" });
    await step(page, pad, "down");
    expect(await place(page)).toMatchObject({ row: 2, column: columns - 1 });
    await step(page, pad, "up");
    expect(await place(page)).toMatchObject({ row: 1, column: columns - 1 });
    await step(page, pad, "up");
    expect(await place(page)).toMatchObject({ row: 0, column: columns - 1, gameId: corner });

    // The triggers page; the ring stays on a tile and on screen.
    await step(page, pad, "rt");
    const paged = await place(page);
    expect(paged.row, "RT moves more than one row").toBeGreaterThan(1);
    expect((await ring(page)).onScreen).toBe(true);
    await step(page, pad, "lt");
    expect((await place(page)).row).toBe(0);

    // To the very end: every game of the library is reachable.
    const lastRow = Math.floor((total - 1) / columns);
    for (let index = 0; index < lastRow + 2; index += 1) await step(page, pad, "down");
    const end = await place(page);
    expect(end.row).toBe(lastRow);
    expect((await ring(page)).onScreen).toBe(true);
    await step(page, pad, "down");
    expect((await place(page)).gameId, "Down on the last row is an edge").toBe(end.gameId);

    // B: first back to the top, then out.
    await pad.tap("b");
    await settle(page);
    expect(await place(page)).toMatchObject({ row: 0, column: 0, gameId: start.gameId });
    expect((await trackOffsets(page)).every((offset) => offset === 0)).toBe(true);
    await expectLegend(page, { start: "Menu", y: "Search", x: "Filter & sort", lt: "Page", rt: "Page", b: "Back", a: "Details" });

    // Above the grid: the filter chips, the tools, then the top bar.
    await step(page, pad, "up");
    expect((await ring(page)).testId).toBe("library-chip-all");
    await step(page, pad, "up");
    expect(["library-search", "library-collections"]).toContain((await ring(page)).testId);
    await step(page, pad, "up");
    expect((await ring(page)).tab ?? (await ringId(page))).toBeTruthy();
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest(".cx-topbar")))).toBe(true);
    await step(page, pad, "down", 3);
    expect(await place(page)).toMatchObject({ row: 0 });

    await pad.tap("b");
    await expectSurface(page, "home");
    errors.assertClean();
  });

  test("library: filter and sort from the sheet or the chips; the choice is remembered", async ({ page, request }) => {
    const errors = watchConsole(page);
    const total = await libraryTotal(request);
    const pad = await bootConsole(page, "/library");
    await expectSurface(page, "library");
    const count = page.getByTestId("library-count");
    const sheet = page.getByTestId("library-filter-sheet");
    const storedView = () => page.evaluate(() => JSON.parse(window.localStorage.getItem("ludex.console.libraryView") ?? "null") as unknown);

    // X: the sheet opens on the current choice.
    await pad.tap("x");
    await expect(sheet).toBeVisible();
    await waitForRing(page);
    expect((await ring(page)).testId).toBe("library-status-all");
    await expect(page.getByTestId("library-status-all")).toHaveAttribute("aria-checked", "true");
    await expectLegend(page, { b: "Close", a: "Select" });
    // A browser cannot tell what is installed: it does not offer the filter.
    await expect(page.getByTestId("library-status-installed")).toHaveCount(0);

    // Favourites: applied at once, behind the open sheet.
    await walkTo(page, pad, page.getByTestId("library-status-favourites"));
    await pad.tap("a");
    await expect(page.getByTestId("library-status-favourites")).toHaveAttribute("aria-checked", "true");
    await expect(count).toHaveText(`${FAVOURITES.count} of ${total} games`);
    await expectLegend(page, { x: "Clear filters", b: "Close", a: "Select" });

    // A sort, further down the same sheet.
    await walkTo(page, pad, page.getByTestId("library-sort-recent"));
    expect((await ring(page)).onScreen, "the sheet slid to the row").toBe(true);
    await pad.tap("a");
    await expect(page.getByTestId("library-sort-recent")).toHaveAttribute("aria-checked", "true");
    expect(await storedView()).toEqual({ status: "favourites", genre: null, sort: "recent" });

    // B closes; the grid holds the favourites and the ring.
    await pad.tap("b");
    await expect(sheet).toHaveCount(0);
    await waitForRing(page);
    await expect(page.getByTestId("library-chip-favourites")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("library-chip-sort")).toContainText("Recently played");
    const tiles = activeHost(page).locator("[data-cx-grid] [data-game-id]");
    await expect(tiles).toHaveCount(FAVOURITES.count);
    for (const label of await tiles.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label") ?? ""))) {
      expect(label).toContain(FAVOURITES.prefix);
    }

    // Remembered across a reload.
    await page.reload();
    await expectSurface(page, "library");
    await expect(count).toHaveText(`${FAVOURITES.count} of ${total} games`);
    await expect(page.getByTestId("library-chip-favourites")).toHaveAttribute("aria-checked", "true");

    // X in the sheet clears the filters and leaves the order alone.
    await pad.tap("x");
    await expect(sheet).toBeVisible();
    await waitForRing(page);
    expect((await ring(page)).testId, "the sheet opens on the current filter").toBe("library-status-favourites");
    await pad.tap("x");
    await expect(count).toHaveText(`${total} games`);
    expect(await storedView()).toEqual({ status: "all", genre: null, sort: "recent" });
    await walkTo(page, pad, page.getByTestId("library-sort-title"));
    await pad.tap("a");
    await pad.tap("b");
    await expect(sheet).toHaveCount(0);
    expect(await storedView()).toEqual({ status: "all", genre: null, sort: "title" });

    // The chips above the grid do the same in one press.
    await waitForRing(page);
    await walkTo(page, pad, page.getByTestId("library-chip-favourites"));
    await pad.tap("a");
    await expect(count).toHaveText(`${FAVOURITES.count} of ${total} games`);
    await expect(page.getByTestId("library-chip-favourites")).toHaveAttribute("aria-checked", "true");
    expect((await ring(page)).testId, "the ring stays on the chip").toBe("library-chip-favourites");
    // The sort chip opens the sheet on its section.
    await walkTo(page, pad, page.getByTestId("library-chip-sort"));
    await pad.tap("a");
    await expect(sheet).toBeVisible();
    await waitForRing(page);
    expect((await ring(page)).testId).toBe("library-sort-title");
    await pad.tap("b");
    await waitForRing(page);
    expect((await ring(page)).testId, "closing gives the ring back to the chip").toBe("library-chip-sort");
    await walkTo(page, pad, page.getByTestId("library-chip-all"));
    await pad.tap("a");
    await expect(count).toHaveText(`${total} games`);

    errors.assertClean();
  });

  /* ---------------------------------- search -------------------------------- */

  test("search: typed with the pad, results beside the keys, B returns to the query", async ({ page, request }) => {
    test.setTimeout(120_000);
    const errors = watchConsole(page);
    const pad = await bootConsole(page, "/library");
    await expectSurface(page, "library");
    await page.evaluate(() => {
      (window as unknown as { __keys: number }).__keys = 0;
      window.addEventListener("keydown", () => ((window as unknown as { __keys: number }).__keys += 1), true);
    });

    // Y opens Search from anywhere, with the ring on the keys.
    await pad.tap("y");
    await expectSurface(page, "search");
    expect(await page.evaluate(() => document.activeElement?.getAttribute("data-search-key"))).toBe("a");
    await expectLegend(page, { start: "Menu", x: "Delete", y: "Space", b: "Back", a: "Type" });
    await expect(page.getByTestId("search-field")).toHaveAttribute("data-empty", "true");

    // Type, with a typo: X deletes, Y is the space bar.
    await searchType(page, pad, "shelg");
    await expect(searchValue(page)).toHaveText("shelg");
    await pad.tap("x");
    await searchType(page, pad, "f 0");
    await expect(searchValue(page)).toHaveText("shelf 0");
    await pad.tap("x");
    await pad.tap("x");
    await expect(searchValue(page)).toHaveText("shelf");

    // Results arrive on their own, while the ring stays on the keys.
    const expected = await libraryTotal(request, "shelf");
    expect(expected).toBe(SHELF.count);
    await expect(page.getByTestId("search-count")).toContainText(`${expected} games`);
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest("[data-search-keys]")))).toBe(true);

    // Right from the keys enters the results; A opens the game; B returns here.
    const firstResult = activeHost(page).locator(".cx-search-results [data-game-id]").first();
    await walkTo(page, pad, firstResult, { order: "horizontal" });
    const picked = await ring(page);
    expect(picked.label).toContain(SHELF.prefix);
    expect((await legendMap(page)).a).toBe("Details");
    await step(page, pad, "right");
    const neighbour = await ring(page);
    expect(neighbour.gameId).not.toBe(picked.gameId);
    await pad.tap("a");
    await expectSurface(page, "game");
    await expect(page.getByTestId("game-title")).toHaveText(neighbour.label);
    await pad.tap("b");
    await expectSurface(page, "search");
    await expect(searchValue(page)).toHaveText("shelf");
    expect((await ring(page)).gameId, "the ring is back on the result that was opened").toBe(neighbour.gameId);

    // The field opens the full keyboard for anything the short keys lack.
    await walkTo(page, pad, page.getByTestId("search-field"), { order: "horizontal" });
    await pad.tap("a");
    await expect(page.getByTestId("osk-field")).toBeVisible();
    expect(await oskValue(page)).toBe("shelf");
    for (let index = 0; index < 5; index += 1) await pad.tap("x");
    await oskType(page, pad, "Fav");
    await pad.tap("start");
    await expect(page.getByTestId("osk-field")).toHaveCount(0);
    await expect(searchValue(page)).toHaveText("Fav");
    await expect(page.getByTestId("search-count")).toContainText(`${FAVOURITES.count} games`);

    // Nothing matches: the screen says so instead of going blank.
    await waitForRing(page);
    await searchType(page, pad, "zzq");
    await expect(page.getByTestId("search-count")).toHaveCount(0);
    await expect(activeHost(page).locator(".cx-search-results")).toContainText(/No game|Nothing|no match/i);

    // Opened searches are offered again on an empty field.
    await walkTo(page, pad, page.locator("[data-search-key='clear']"));
    await pad.tap("a");
    await expect(page.getByTestId("search-field")).toHaveAttribute("data-empty", "true");
    await expect(page.getByTestId("search-recent-0")).toHaveText(/shelf/);
    await walkTo(page, pad, page.getByTestId("search-recent-0"), { order: "horizontal" });
    await pad.tap("a");
    await expect(searchValue(page)).toHaveText("shelf");
    await expect(page.getByTestId("search-count")).toContainText(`${SHELF.count} games`);

    expect(await page.evaluate(() => (window as unknown as { __keys: number }).__keys), "no physical key was pressed").toBe(0);

    // A real keyboard types straight into the query.
    await page.keyboard.type(" 07");
    await expect(searchValue(page)).toHaveText("shelf 07");

    // B leaves Search for the screen it was opened from.
    await waitForRing(page);
    for (let index = 0; index < 3 && (await page.locator(".cx-root").getAttribute("data-cx-surface")) === "search"; index += 1) {
      await pad.tap("b");
      await settle(page);
    }
    await expectSurface(page, "library");
    errors.assertClean();
  });

  /* ------------------------------- collections ------------------------------ */

  test.describe("collections", () => {
    const NAME = "Couch";

    async function dropShelves(request: APIRequestContext) {
      const response = await request.get("/api/collections", { headers: auth() });
      if (!response.ok()) return;
      const list = (await response.json()) as Array<{ id: number | string; name: string }> | { items?: Array<{ id: number | string; name: string }> };
      const shelves = Array.isArray(list) ? list : (list.items ?? []);
      for (const shelf of shelves) {
        if (shelf.name.startsWith(NAME)) await request.delete(`/api/collections/${shelf.id}`, { headers: auth() });
      }
    }

    test.beforeEach(async ({ request }) => dropShelves(request));
    test.afterEach(async ({ request }) => dropShelves(request));

    test("a shelf is created, filled, trimmed, renamed and deleted with the pad", async ({ page }) => {
      test.setTimeout(150_000);
      const errors = watchConsole(page);
      const pad = await bootConsole(page, "/library");
      await expectSurface(page, "library");
      await walkTo(page, pad, page.getByTestId("library-collections"));
      await pad.tap("a");
      await expectSurface(page, "collections");

      // New collection: the name is typed on the on-screen keyboard.
      await walkTo(page, pad, activeHost(page).getByTestId("collections-create"));
      await pad.tap("a");
      await expect(page.getByTestId("osk-field")).toBeVisible();
      await oskType(page, pad, NAME);
      expect(await oskValue(page)).toBe(NAME);
      await pad.tap("start");
      await expect(page.getByTestId("console-toast").filter({ hasText: "Collection created" })).toBeVisible();
      await expectSurface(page, "collection");
      await expect(page.getByTestId("collection-title")).toHaveText(NAME);
      expect(await page.evaluate(() => location.hash)).toMatch(/^#\/console\/collections\/[\w-]+$/);

      // Add games: tick two, Start adds them.
      await walkTo(page, pad, page.getByTestId("collection-add-games"));
      await pad.tap("a");
      const picker = page.getByTestId("collection-add");
      await expect(picker).toBeVisible();
      await waitForRing(page);
      await expectLegend(page, { start: "Done", lt: "Page", rt: "Page", b: "Cancel", a: "Tick" });
      const first = await ring(page);
      await pad.tap("a");
      await expect(page.getByTestId("collection-add-count")).toHaveText("1 game ticked");
      await step(page, pad, "right");
      const second = await ring(page);
      await pad.tap("a");
      await expect(page.getByTestId("collection-add-count")).toHaveText("2 games ticked");
      // A second A unticks.
      await pad.tap("a");
      await expect(page.getByTestId("collection-add-count")).toHaveText("1 game ticked");
      await pad.tap("a");
      await expectLegend(page, { start: "Add 2 games", lt: "Page", rt: "Page", b: "Cancel", a: "Tick" });
      await pad.tap("start");
      await expect(picker).toHaveCount(0);
      await expect(page.getByTestId("console-toast").filter({ hasText: "2 games added" })).toBeVisible();
      const shelfTiles = activeHost(page).locator("[data-cx-grid] [data-game-id]");
      await expect(shelfTiles).toHaveCount(2);
      expect(await shelfTiles.evaluateAll((nodes) => nodes.map((node) => Number(node.getAttribute("data-game-id"))).sort())).toEqual(
        [first.gameId, second.gameId].sort(),
      );

      // X on a tile removes it from the shelf, after a confirmation that opens on Cancel.
      await waitForRing(page);
      await walkTo(page, pad, shelfTiles.first());
      expect((await legendMap(page)).x).toBe("Remove");
      await pad.tap("x");
      await expect(page.getByTestId("confirm-cancel")).toBeFocused();
      await pad.tap("a");
      await expect(page.getByTestId("confirm-cancel")).toHaveCount(0);
      await expect(shelfTiles).toHaveCount(2);
      await waitForRing(page);
      await pad.tap("x");
      await expect(page.getByTestId("confirm-cancel")).toBeFocused();
      await walkTo(page, pad, page.getByTestId("confirm-accept"), { order: "horizontal" });
      await pad.tap("a");
      await expect(shelfTiles).toHaveCount(1);
      await waitForRing(page);

      // Rename: the keyboard opens on the current name.
      await walkTo(page, pad, page.getByTestId("collection-rename"));
      await pad.tap("a");
      await expect(page.getByTestId("osk-field")).toBeVisible();
      expect(await oskValue(page)).toBe(NAME);
      await oskType(page, pad, " 2");
      await pad.tap("start");
      await expect(page.getByTestId("collection-title")).toHaveText(`${NAME} 2`);

      // The list shows the shelf; B went back to it.
      await waitForRing(page);
      await pad.tap("b");
      await expectSurface(page, "collections");
      const shelf = activeHost(page).locator("[data-testid^='collection-']").filter({ hasText: `${NAME} 2` });
      await expect(shelf).toHaveCount(1);
      await walkTo(page, pad, shelf);
      expect((await legendMap(page)).a).toBe("Open");
      await pad.tap("a");
      await expectSurface(page, "collection");

      // Delete: Cancel first, then for real.
      await walkTo(page, pad, page.getByTestId("collection-delete"));
      await pad.tap("a");
      await expect(page.getByTestId("confirm-cancel")).toBeFocused();
      await pad.tap("b");
      await expect(page.getByTestId("confirm-cancel")).toHaveCount(0);
      await expect(page.getByTestId("collection-title")).toHaveText(`${NAME} 2`);
      await waitForRing(page);
      await pad.tap("a");
      await expect(page.getByTestId("confirm-cancel")).toBeFocused();
      await walkTo(page, pad, page.getByTestId("confirm-accept"), { order: "horizontal" });
      await pad.tap("a");
      await expect(page.getByTestId("console-toast").filter({ hasText: "Collection deleted" })).toBeVisible();
      await expectSurface(page, "collections");
      await expect(activeHost(page).locator("[data-testid^='collection-']").filter({ hasText: NAME })).toHaveCount(0);

      errors.assertClean();
    });
  });

  /* --------------------------------- game page ------------------------------ */

  test("game page: the main button first, sections on LB/RB, X toggles the favourite, B returns", async ({ page, request }) => {
    const errors = watchConsole(page);
    const [game] = await shelfGames(request, SHELF.prefix);
    const pad = await bootConsole(page);
    await expectSurface(page, "home");

    // From Home: down to the second rail, open its first tile.
    await walkTo(page, pad, page.locator(`[data-testid='home-rail-library'] [data-game-id='${game.id}']`));
    await pad.tap("a");
    await expectSurface(page, "game");
    await expect(page.getByTestId("game-title")).toHaveText(game.title);
    expect((await ring(page)).testId, "the page opens on its main button").toBe("game-primary");
    // A browser downloads; it does not install.
    await expect(page.getByTestId("game-primary")).toContainText("Download");
    await expectLegend(page, { start: "Menu", y: "Search", x: "Favourite", lb: "Sections", rb: "Sections", b: "Back", a: "Select" });

    // RB walks the sections; each has rows the ring can enter and leave.
    const sections = ["overview", "saves", "options", "controller", "properties"] as const;
    await expect(page.getByTestId("game-tab-overview")).toHaveAttribute("aria-selected", "true");
    for (const [index, section] of sections.entries()) {
      if (index > 0) await pad.tap("rb");
      const tab = page.getByTestId(`game-tab-${section}`);
      await expect(tab).toHaveAttribute("aria-selected", "true");
      await settle(page);
      if (index > 0) expect((await ring(page)).testId, "RB moves the ring to the section it opens").toBe(`game-tab-${section}`);
      else await walkTo(page, pad, tab);
      await step(page, pad, "down");
      const row = await ring(page);
      expect(row.testId, `${section} has something below its tab`).not.toBe(`game-tab-${section}`);
      expect(row.onScreen).toBe(true);
      await step(page, pad, "up");
      expect((await ring(page)).testId).toBe(`game-tab-${section}`);
    }
    // The ends are edges, like the shell's own tabs.
    await pad.tap("rb");
    await expect(page.getByTestId("game-tab-properties")).toHaveAttribute("aria-selected", "true");
    for (let index = 0; index < sections.length + 1; index += 1) await pad.tap("lb");
    await expect(page.getByTestId("game-tab-overview")).toHaveAttribute("aria-selected", "true");

    // X: favourite and back, with a toast each time and the legend following.
    await pad.tap("x");
    await expect(page.getByTestId("console-toast").filter({ hasText: "Added to favourites" })).toBeVisible();
    await expect.poll(async () => (await legendMap(page)).x).toBe("Remove from favourites");
    await pad.tap("x");
    await expect(page.getByTestId("console-toast").filter({ hasText: "Removed from favourites" })).toBeVisible();
    await expect.poll(async () => (await legendMap(page)).x).toBe("Favourite");

    // B: Home, on the tile that was opened.
    await pad.tap("b");
    await expectSurface(page, "home");
    expect((await ring(page)).gameId).toBe(game.id);
    errors.assertClean();
  });

  test("game page on a device: Install asks first and then shows progress; Uninstall asks, opening on Cancel", async ({ page, request }) => {
    const errors = watchConsole(page);
    const { bridge, games } = await asDesktop(page, request, 2);
    const [installed, , fresh] = games;

    // Not installed: Install opens the sheet, the sheet opens on its button.
    const pad = await bootConsole(page, `/game/${fresh.id}`);
    await expectSurface(page, "game");
    const primary = page.getByTestId("game-primary");
    await expect(primary).toContainText("Install");
    await pad.tap("a");
    const sheet = page.getByTestId("game-install-sheet");
    await expect(sheet).toBeVisible();
    await waitForRing(page);
    expect((await ring(page)).testId).toBe("install-confirm");
    await expect(page.getByTestId("install-version")).toContainText(fresh.title);
    await expect(page.getByTestId("install-location")).toContainText("/tmp/ludex-e2e/install");
    // B: nothing was started.
    await pad.tap("b");
    await expect(sheet).toHaveCount(0);
    expect(await bridge.callCount("install_game")).toBe(0);
    await waitForRing(page);
    expect((await ring(page)).testId).toBe("game-primary");

    // A, A: one install, however fast the second press comes.
    await pad.tap("a");
    await expect(sheet).toBeVisible();
    await waitForRing(page);
    await pad.tap("a");
    await expect(sheet).toHaveCount(0);
    await expect(primary).toContainText("Installing");
    await expect(page.getByTestId("game-progress")).toBeVisible();
    expect(await bridge.callCount("install_game")).toBe(1);
    // The main button now leads to the queue.
    await waitForRing(page);
    await expect(primary).toContainText("Open Downloads");
    await walkTo(page, pad, primary, { order: "horizontal" });
    await pad.tap("a");
    await expectSurface(page, "downloads");
    await expect(page.getByTestId("downloads-hero-title")).toHaveText(fresh.title);

    // Installed: Play, and Uninstall behind a confirmation that opens on Cancel.
    await page.goto(`/#/console/game/${installed.id}`);
    await page.reload();
    await expectSurface(page, "game");
    await expect(primary).toContainText("Play");
    for (let index = 0; index < 4; index += 1) await pad.tap("rb");
    await expect(page.getByTestId("game-tab-properties")).toHaveAttribute("aria-selected", "true");
    await settle(page);
    await walkTo(page, pad, page.getByTestId("game-uninstall"));
    expect((await ring(page)).onScreen).toBe(true);
    await pad.tap("a");
    await expect(page.getByTestId("confirm-cancel")).toBeFocused();
    await pad.tap("a");
    await expect(page.getByTestId("confirm-cancel")).toHaveCount(0);
    const calls = await bridge.commands();
    expect(calls.filter((name) => /uninstall/i.test(name))).toEqual([]);
    await waitForRing(page);
    expect((await ring(page)).testId, "the ring is back on Uninstall").toBe("game-uninstall");

    // Play from the page: the plate, once.
    await walkTo(page, pad, primary);
    await pad.tap("a");
    await expect(page.getByTestId("launch-plate")).toHaveAttribute("data-status", "launching");
    await pad.tap("a");
    expect(await bridge.callCount("launch_game")).toBe(1);

    errors.assertClean();
  });
});
