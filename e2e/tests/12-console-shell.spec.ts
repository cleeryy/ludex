import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { installFakePad } from "../pad";
import { consoleUrl } from "./console-helpers";
import { gameTitle, signInAsAdmin, watchConsole } from "./helpers";

/**
 * M2.6 — the console shell gates.
 *
 * (a) every surface keeps the focused box inside the 5 % safe band and above
 *     the legend at 720p and 1080p, after walking to the last row;
 * (b) exactly one ring per active scope, through sheet push/pop;
 * (c) B restores the exact element the menu covered;
 * (d) the menu veil animates by opacity only, no backdrop-filter;
 * (e) the status strip and the legend never take the ring.
 *
 * The ring is `[data-focused="true"]`, written by React state (M2.1/M2.2).
 */

const VIEWPORTS = [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
] as const;

type Walk = "right" | "down";

interface Surface {
  id: string;
  /** Console path, or null for a sheet opened from Home. */
  path: string | null;
  walk: Walk;
  /** Pad presses before walking (opening a sheet). */
  open?: Array<"start" | "down" | "a">;
}

const SURFACES: Surface[] = [
  { id: "home", path: "/", walk: "right" },
  { id: "library", path: "/library", walk: "right" },
  { id: "game", path: "/game/__GAME__", walk: "down" },
  { id: "settings", path: "/settings", walk: "down" },
  { id: "downloads", path: "/downloads", walk: "down" },
  { id: "power", path: "/power", walk: "down" },
  { id: "menu", path: "/", walk: "down", open: ["start"] },
  // Menu order (M5.1): home, library, settings, search, downloads, notifications…
  { id: "notifications", path: "/", walk: "down", open: ["start", "down", "down", "down", "down", "down", "a"] },
];

async function seededGameId(request: APIRequestContext): Promise<number> {
  const token = process.env.LUDEX_E2E_TOKEN ?? "";
  const response = await request.get(`/api/games?q=${encodeURIComponent(gameTitle())}&limit=1`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.ok()).toBe(true);
  const payload = (await response.json()) as { items?: Array<{ id: number }> };
  const id = payload.items?.[0]?.id;
  if (!id) throw new Error("the seeded game was not indexed");
  return id;
}

async function openSurface(page: Page, surface: Surface, gameId: number) {
  await page.goto(consoleUrl((surface.path ?? "/").replace("__GAME__", String(gameId))));
  await expect(page.locator(".bp-root")).toBeVisible();
  await expect(page.locator("[data-console-route]")).toHaveCount(1);
  await page.waitForTimeout(700);
}

async function ringCount(page: Page): Promise<number> {
  return page.locator('[data-focused="true"]').count();
}

async function focusedLabel(page: Page): Promise<string | null> {
  return page
    .locator('[data-focused="true"]')
    .first()
    .getAttribute("aria-label")
    .catch(() => null);
}

/**
 * The 5 % safe band as the stylesheet computes it: `--bp-safe-x/y` are
 * `max(44u, 5vw)` / `max(24u, 5vh)`, i.e. exactly the overscan band the TV may
 * crop. Reading the tokens avoids re-deriving the rule in the spec.
 */
async function safeMetrics(page: Page) {
  return page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    const x = Number.parseFloat(style.getPropertyValue("--bp-safe-x"));
    const y = Number.parseFloat(style.getPropertyValue("--bp-safe-y"));
    return {
      safeX: Number.isFinite(x) && x > 0 ? x : window.innerWidth * 0.05,
      safeY: Number.isFinite(y) && y > 0 ? y : window.innerHeight * 0.05,
      vw: window.innerWidth,
      vh: window.innerHeight,
    };
  });
}

/** The legend or the sheet footer that bounds the ring from below. */
async function legendTop(page: Page): Promise<number | null> {
  const footer = page.locator("[data-bp-footer='true']");
  if ((await footer.count()) > 0 && (await footer.first().isVisible())) {
    return (await footer.first().boundingBox())?.y ?? null;
  }
  const sheetFooter = page.locator(".bp-sheet footer");
  if ((await sheetFooter.count()) > 0) {
    return (await sheetFooter.first().boundingBox())?.y ?? null;
  }
  return null;
}

for (const viewport of VIEWPORTS) {
  for (const surface of SURFACES) {
    test(`${surface.id} keeps the ring in the safe band at ${viewport.width}×${viewport.height}`, async ({
      page,
      request,
    }) => {
      const errors = watchConsole(page);
      await signInAsAdmin(page);
      const pad = await installFakePad(page);
      await page.setViewportSize(viewport);
      const gameId = surface.path === "/game/__GAME__" ? await seededGameId(request) : 0;

      await openSurface(page, surface, gameId);
      for (const press of surface.open ?? []) await pad.tap(press);
      await page.waitForTimeout(300);

      // Walk to the last row. Repeats are re-targeted (M2.3), so 14 presses is
      // the floor of every list; the surface clamps at the end.
      for (let step = 0; step < 14; step += 1) await pad.tap(surface.walk);
      await page.waitForTimeout(400);

      expect(await ringCount(page)).toBe(1);
      const box = await page.locator('[data-focused="true"]').first().boundingBox();
      expect(box).not.toBeNull();
      const { safeX, safeY, vw, vh } = await safeMetrics(page);
      const limit = (await legendTop(page)) ?? vh - safeY;
      const tolerance = 2;
      console.log(
        `SAFE ${surface.id} ${viewport.width}x${viewport.height} box=${JSON.stringify(box)} safeX=${safeX.toFixed(1)} safeY=${safeY.toFixed(1)} limit=${limit.toFixed(1)}`,
      );

      expect(box!.x).toBeGreaterThanOrEqual(safeX - tolerance);
      expect(box!.y).toBeGreaterThanOrEqual(safeY - tolerance);
      expect(box!.x + box!.width).toBeLessThanOrEqual(vw - safeX + tolerance);
      expect(box!.y + box!.height).toBeLessThanOrEqual(limit + tolerance);
      errors.assertClean();
    });
  }
}

test("B restores the exact card the menu covered", async ({ page }) => {
  const errors = watchConsole(page);
  await signInAsAdmin(page);
  const pad = await installFakePad(page);
  await page.goto(consoleUrl("/"));
  await expect(page.locator(".bp-root")).toBeVisible();
  await page.waitForTimeout(700);

  await pad.tap("right");
  await pad.tap("right");
  await page.waitForTimeout(250);
  const before = await focusedLabel(page);
  expect(before).not.toBeNull();

  await pad.tap("start");
  await page.waitForTimeout(300);
  expect(await ringCount(page)).toBe(1);
  await pad.tap("b");
  await page.waitForTimeout(300);
  expect(await ringCount(page)).toBe(1);
  expect(await focusedLabel(page)).toBe(before);
  errors.assertClean();
});

test("B restores focus after a sheet push and pop", async ({ page }) => {
  const errors = watchConsole(page);
  await signInAsAdmin(page);
  const pad = await installFakePad(page);
  await page.goto(consoleUrl("/"));
  await expect(page.locator(".bp-root")).toBeVisible();
  await page.waitForTimeout(700);

  const before = await focusedLabel(page);
  await pad.tap("start");
  // Menu order (M5.1): home, library, settings, search, downloads, notifications.
  for (let step = 0; step < 5; step += 1) await pad.tap("down");
  await pad.tap("a");
  await page.waitForTimeout(350);
  expect(await ringCount(page)).toBe(1);
  await pad.tap("b");
  await page.waitForTimeout(350);
  expect(await ringCount(page)).toBe(1);
  expect(await focusedLabel(page)).toBe(before);
  errors.assertClean();
});

test("the menu veil animates by opacity and never uses backdrop-filter", async ({ page }) => {
  const errors = watchConsole(page);
  await signInAsAdmin(page);
  const pad = await installFakePad(page);
  await page.goto(consoleUrl("/"));
  await expect(page.locator(".bp-root")).toBeVisible();
  await page.waitForTimeout(700);

  // Sample from before the press: the scrim's 120 ms fade can finish between
  // the tap resolving and a single post-hoc read on a loaded runner.
  await page.evaluate(() => {
    const state = { seen: false };
    const timer = window.setInterval(() => {
      const scrim = document.querySelector('[role="presentation"]');
      if (!scrim) return;
      for (const animation of scrim.getAnimations()) {
        if (animation.playState !== "running") continue;
        const frames = animation.effect?.getKeyframes?.() ?? [];
        if (frames.some((frame) => "opacity" in frame)) state.seen = true;
      }
    }, 5);
    (window as unknown as { __veil: typeof state; __veilTimer: number }).__veil = state;
    (window as unknown as { __veilTimer: number }).__veilTimer = timer;
  });
  await pad.tap("start");
  await page.waitForTimeout(250);
  const veil = await page.evaluate(() => {
    const holder = window as unknown as {
      __veil: { seen: boolean };
      __veilTimer: number;
    };
    window.clearInterval(holder.__veilTimer);
    const scrim = document.querySelector('[role="presentation"]');
    const sheet = document.querySelector(".bp-sheet");
    return {
      opacityRunning: holder.__veil.seen,
      scrimFilter: scrim ? getComputedStyle(scrim).backdropFilter : null,
      sheetFilter: sheet ? getComputedStyle(sheet).backdropFilter : null,
    };
  });
  expect(veil.opacityRunning).toBe(true);
  expect(veil.scrimFilter === "none" || veil.scrimFilter === null).toBe(true);
  expect(veil.sheetFilter === "none" || veil.sheetFilter === null).toBe(true);
  errors.assertClean();
});

test("the status strip and the legend never take the ring", async ({ page }) => {
  const errors = watchConsole(page);
  await signInAsAdmin(page);
  const pad = await installFakePad(page);
  await page.goto(consoleUrl("/"));
  await expect(page.locator(".bp-root")).toBeVisible();
  await page.waitForTimeout(700);
  await pad.tap("right");
  await page.waitForTimeout(200);

  expect(await page.locator("[data-bp-safe-top] [data-focused]").count()).toBe(0);
  expect(await page.locator("[data-bp-footer] [data-focused]").count()).toBe(0);
  errors.assertClean();
});
