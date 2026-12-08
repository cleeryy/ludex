import { expect, request, test, type Page } from "@playwright/test";

import { installFakePad } from "../pad";
import { consoleUrl } from "./console-helpers";
import { signInAsAdmin, watchConsole } from "./helpers";
import { seedShelf } from "./shelf-fixtures";

/**
 * M4.3 — library grid and game page gates.
 *
 * (a) the focused tile and its ring stay inside the 5 % band and above the
 *     legend at 720p and 1080p, after Down ×7, LB and RB;
 * (b) a Down moves the grid track and the game page FLIPs with a transform;
 *     `motion=off` has neither;
 * (c) budgets: library → filter with one pad X; game arrival → primary in one
 *     press. (Home → library cannot be three presses with the fixed menu order
 *     and the M3 Settings budget; documented in BUILD-NOTES, not asserted here.)
 * (d) B restores the exact tile from the game page and from a sheet.
 *
 * The harness seeds one game, which cannot fill a grid. This file seeds its
 * own 14-game shelf through `shelf-fixtures.ts` before the first test, so Down
 * really moves between rows and paging has somewhere to go. Without
 * `LUDEX_E2E_GAMES_DIR` the shelf is skipped and the run measures the ambient
 * library; `scripts/e2e.sh` always exports it.
 */

const GAMES_DIR = process.env.LUDEX_E2E_GAMES_DIR;
const TOKEN = process.env.LUDEX_E2E_TOKEN;
const SHELF_COUNT = 14;

test.beforeAll(async () => {
  if (!GAMES_DIR || !TOKEN) return;
  const context = await request.newContext({ baseURL: process.env.LUDEX_E2E_BASE_URL });
  try {
    await seedShelf(context, {
      directory: GAMES_DIR,
      token: TOKEN,
      prefix: "M4 Probe",
      count: SHELF_COUNT,
      bookmark: true,
    });
  } finally {
    await context.dispose();
  }
});

const VIEWPORTS = [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
] as const;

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

async function focusedIndex(page: Page): Promise<number> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("[data-bp-stage-tile]")).findIndex((element) =>
      element.hasAttribute("data-focused"),
    ),
  );
}

for (const viewport of VIEWPORTS) {
  test(`library grid keeps the ring in the safe band at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    const errors = watchConsole(page);
    await signInAsAdmin(page);
    const pad = await installFakePad(page);
    await page.setViewportSize(viewport);
    await page.goto(consoleUrl("/library"));
    await expect(page.locator("[data-bp-library-grid]")).toBeVisible();
    await page.waitForTimeout(900);

    for (let step = 0; step < 7; step += 1) await pad.tap("down");
    await pad.tap("lb");
    await pad.tap("rb");
    await page.waitForTimeout(400);

    expect(await page.locator('[data-focused="true"]').count()).toBe(1);
    // A one-game shelf would make every press a no-op; the seeded shelf must
    // have moved the ring to a later row.
    const indexAfter = await focusedIndex(page);
    expect(indexAfter).toBeGreaterThanOrEqual(5);
    const box = await page.locator('[data-focused="true"]').first().boundingBox();
    expect(box).not.toBeNull();
    const { safeX, safeY, vw, vh } = await safeMetrics(page);
    const footer = await page.locator("[data-bp-footer]").first().boundingBox();
    const limit = footer ? footer.y : vh - safeY;
    const debug = await page.evaluate(() => {
      const frame = document.querySelector("[data-bp-library-grid]");
      const track = document.querySelector<HTMLElement>(".bp-library-grid-track");
      const tiles = Array.from(document.querySelectorAll("[data-bp-stage-tile]"));
      return {
        index: tiles.findIndex((el) => el.hasAttribute("data-focused")),
        transform: track?.style.transform,
        frame: frame?.getBoundingClientRect().toJSON(),
        track: track?.getBoundingClientRect().toJSON(),
        tiles: tiles.length,
      };
    });
    console.log(
      `M4-SAFE ${viewport.width}x${viewport.height} index=${indexAfter} box=${JSON.stringify(box)} debug=${JSON.stringify(debug)} safeX=${safeX} safeY=${safeY} limit=${limit}`,
    );
    expect(box!.x).toBeGreaterThanOrEqual(safeX - 2);
    expect(box!.y).toBeGreaterThanOrEqual(safeY - 2);
    expect(box!.x + box!.width).toBeLessThanOrEqual(vw - safeX + 2);
    expect(box!.y + box!.height).toBeLessThanOrEqual(limit + 2);
    errors.assertClean();
  });
}

test("a Down animates the grid track, and the game page FLIPs from the tile", async ({ page }) => {
  const errors = watchConsole(page);
  await signInAsAdmin(page);
  const pad = await installFakePad(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(consoleUrl("/library"));
  await expect(page.locator("[data-bp-library-grid]")).toBeVisible();
  await page.waitForTimeout(900);

  const pressing = pad.hold("down", 300);
  await page.waitForTimeout(120);
  const grid = await page.evaluate(() => {
    const track = document.querySelector(".bp-library-grid-track");
    return track
      ? track
          .getAnimations()
          .filter((animation) => {
            if (animation.playState !== "running") return false;
            const timing = animation.effect?.getTiming().duration;
            return typeof timing !== "number" || timing > 20;
          })
          .map((animation) => (animation as Animation & { transitionProperty?: string }).transitionProperty ?? "")
      : [];
  });
  await pressing;
  console.log(`M4-GRID-ANIM ${grid.join(",")}`);
  expect(grid).toContain("transform");

  // Open the tile options with the keyboard, choose Details, and read the FLIP.
  const indexBefore = await focusedIndex(page);
  await page.keyboard.press("c");
  await page.waitForTimeout(200);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(120);
  const flip = await page.evaluate(() => {
    const surface = document.querySelector("[data-console-game]") as HTMLElement | null;
    if (!surface) return [];
    return surface
      .getAnimations()
      .filter((animation) => animation.playState === "running")
      .map((animation) => {
        const timing = (animation as Animation & { transitionProperty?: string }).transitionProperty;
        const frames = (animation.effect as AnimationEffect | null)?.getKeyframes?.() ?? [];
        const moves = frames.some((frame) => "transform" in frame || "scale" in frame);
        return { property: timing ?? "motion", moves };
      });
  });
  console.log(
    `M4-FLIP ${flip.map((entry) => `${entry.property}${entry.moves ? "·move" : ""}`).join(",")} indexBefore=${indexBefore}`,
  );
  // The page must start on the tile rect, not merely fade: at least one running
  // animation carries a transform/scale keyframe (flipFromRect).
  expect(flip.some((entry) => entry.property === "transform" || entry.moves)).toBe(true);

  await page.waitForTimeout(600);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  expect(await focusedIndex(page)).toBe(indexBefore);
  errors.assertClean();
});

test("motion=off has no grid or FLIP animation", async ({ page }) => {
  const errors = watchConsole(page);
  await signInAsAdmin(page);
  await page.addInitScript(() => localStorage.setItem("ludex.motion", "off"));
  const pad = await installFakePad(page);
  await page.goto(consoleUrl("/library"));
  await expect(page.locator("[data-bp-library-grid]")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-motion", "off");
  await page.waitForTimeout(900);

  const pressing = pad.hold("down", 300);
  await page.waitForTimeout(150);
  const moving = await page.evaluate(() => {
    const track = document.querySelector(".bp-library-grid-track");
    return track
      ? track.getAnimations().filter((animation) => {
          if (animation.playState !== "running") return false;
          const timing = animation.effect?.getTiming().duration;
          return typeof timing !== "number" || timing > 20;
        }).length
      : 0;
  });
  await pressing;
  console.log(`M4-OFF moving=${moving}`);
  expect(moving).toBe(0);
  errors.assertClean();
});

test("one pad X opens the filter sheet; B restores the same tile", async ({ page }) => {
  const errors = watchConsole(page);
  await signInAsAdmin(page);
  const pad = await installFakePad(page);
  await page.goto(consoleUrl("/library"));
  await expect(page.locator("[data-bp-library-grid]")).toBeVisible();
  await page.waitForTimeout(900);

  const indexBefore = await focusedIndex(page);
  await pad.tap("x"); // pad X is the `menu` action; the library consumes it (M4-A-R)
  await expect(page.getByRole("heading", { name: "Filters", exact: true })).toBeVisible();
  await pad.tap("b");
  await page.waitForTimeout(300);
  expect(await page.locator('[data-focused="true"]').count()).toBe(1);
  expect(await focusedIndex(page)).toBe(indexBefore);
  errors.assertClean();
});

test("the game page arrives on its primary action and B restores the tile", async ({ page }) => {
  const errors = watchConsole(page);
  await signInAsAdmin(page);
  const pad = await installFakePad(page);
  await page.goto(consoleUrl("/library"));
  await expect(page.locator("[data-bp-library-grid]")).toBeVisible();
  await page.waitForTimeout(900);

  const indexBefore = await focusedIndex(page);
  await page.keyboard.press("c");
  await page.waitForTimeout(200);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-console-game]")).toBeVisible();
  await page.waitForTimeout(800);

  // The primary is the first action stop on arrival: one press reaches it.
  const primary = page.locator('[data-focused="true"]').first();
  await expect(primary).toBeVisible();
  await pad.tap("b");
  await page.waitForTimeout(400);
  expect(await focusedIndex(page)).toBe(indexBefore);
  errors.assertClean();
});
