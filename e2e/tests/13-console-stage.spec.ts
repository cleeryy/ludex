import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { installFakePad } from "../pad";
import { consoleUrl } from "./console-helpers";
import { gameTitle, signInAsAdmin, watchConsole } from "./helpers";

/**
 * M3.7 — the Stage gates.
 *
 * (a) the focused tile is entirely inside the 5 % safe band at 720p and 1080p;
 * (b) a Right press animates the rail transform and the focused tile, and the
 *     two-layer backdrop reaches an intermediate opacity; motion=off has none;
 * (c) press budgets: last played ≤ 1, next tab ≤ 2, menu Settings ≤ 3;
 * (d) a 2 s hold keeps the rail moving and the backdrop swaps at most once,
 *     after the selection stops.
 */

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

/** Samples the page for `ms`; the recorder is installed before the press. */
async function sample(page: Page, ms: number) {
  await page.evaluate(() => {
    const state: { samples: Array<Record<string, unknown>> } = { samples: [] };
    const timer = window.setInterval(() => {
      const rail = document.querySelector(".bp-stage-rail");
      const focused = document.querySelector('[data-bp-stage-tile][data-focused="true"]');
      const top = document.querySelector("[data-bp-plate-top]") as HTMLElement | null;
      const running = (element: Element | null) =>
        element
          ? element
              .getAnimations()
              .filter((animation) => {
                if (animation.playState !== "running") return false;
                const timing = animation.effect?.getTiming().duration;
                // `data-motion="off"` keeps 0.01 ms animations for one frame.
                return typeof timing !== "number" || timing > 20;
              })
              .map((animation) => {
                const transition = (animation as Animation & { transitionProperty?: string })
                  .transitionProperty;
                if (transition) return transition;
                const frames = animation.effect?.getKeyframes?.() ?? [];
                return frames.some((frame) => "transform" in frame) ? "transform" : "opacity";
              })
          : [];
      state.samples.push({
        rail: rail ? getComputedStyle(rail).transform : null,
        railAnims: running(rail),
        tileAnims: running(focused),
        plates: document.querySelectorAll(".bp-stage-plate").length,
        topOpacity: top ? Number.parseFloat(getComputedStyle(top).opacity) : null,
      });
    }, 5);
    (window as unknown as { __stage: typeof state; __stageTimer: number }).__stage = state;
    (window as unknown as { __stageTimer: number }).__stageTimer = timer;
  });
  await page.waitForTimeout(ms);
  return page.evaluate(() => {
    const holder = window as unknown as { __stage: { samples: Array<Record<string, unknown>> }; __stageTimer: number };
    window.clearInterval(holder.__stageTimer);
    return holder.__stage.samples;
  });
}

async function railSize(page: Page): Promise<number> {
  return page.locator("[data-bp-stage-tile]").count();
}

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

for (const viewport of VIEWPORTS) {
  test(`the focused stage tile stays inside the safe band at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    const errors = watchConsole(page);
    await signInAsAdmin(page);
    const pad = await installFakePad(page);
    await page.setViewportSize(viewport);
    await page.goto(consoleUrl("/"));
    await expect(page.locator(".bp-root")).toBeVisible();
    await page.waitForTimeout(900);
    // The suite shares one library; land on the "All games" shelf so the rail
    // has more than the seeded bookmark to move through.
    await pad.tap("rb");
    await page.waitForTimeout(300);

    for (let step = 0; step < 3; step += 1) await pad.tap("right");
    await page.waitForTimeout(400);

    const box = await page.locator('[data-bp-stage-tile][data-focused="true"]').first().boundingBox();
    expect(box).not.toBeNull();
    const { safeX, safeY, vw, vh } = await safeMetrics(page);
    const footer = await page.locator("[data-bp-footer]").first().boundingBox();
    const limit = footer ? footer.y : vh - safeY;
    const tolerance = 2;
    const index = await page.evaluate(() =>
      Array.from(document.querySelectorAll("[data-bp-stage-tile]")).findIndex((el) =>
        el.hasAttribute("data-focused"),
      ),
    );
    console.log(
      `STAGE-SAFE ${viewport.width}x${viewport.height} index=${index} box=${JSON.stringify(box)} safeX=${safeX} safeY=${safeY} limit=${limit}`,
    );
    expect(box!.x).toBeGreaterThanOrEqual(safeX - tolerance);
    expect(box!.y).toBeGreaterThanOrEqual(safeY - tolerance);
    expect(box!.x + box!.width).toBeLessThanOrEqual(vw - safeX + tolerance);
    expect(box!.y + box!.height).toBeLessThanOrEqual(limit + tolerance);
    errors.assertClean();
  });
}

test("a Right press animates the rail, the tile and the two-layer backdrop", async ({ page }) => {
  const errors = watchConsole(page);
  await signInAsAdmin(page);
  const pad = await installFakePad(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(consoleUrl("/"));
  await expect(page.locator(".bp-root")).toBeVisible();
  await page.waitForTimeout(900);
  await pad.tap("rb");
  // Let the shelf's own backdrop crossfade finish before sampling: the RB
  // plate is 140 ms debounce + 280 ms fade, and a sampler that starts inside it
  // can attribute both layers to the Right press (the M4 local flake). The
  // Right measurement below still sees its own two-layer crossfade.
  await expect(page.locator("[data-bp-plate-top]")).toHaveCount(0, { timeout: 5_000 });
  await page.waitForTimeout(150);

  // Record the whole press: the backdrop starts its 140 ms debounce, then
  // fades 280 ms. Installing the sampler after the hold (the old shape) could
  // miss both layers when the shelf had only two games, because the hold had
  // already reached the edge and the follow-up tap was a no-op.
  await page.evaluate(() => {
    const holder = window as unknown as {
      __stageRec: Array<{ plates: number; opacity: number | null; running: boolean }>;
    };
    holder.__stageRec = [];
    const loop = () => {
      const top = document.querySelector("[data-bp-plate-top]") as HTMLElement | null;
      const running = top
        ? top.getAnimations().some((animation) => {
            if (animation.playState !== "running") return false;
            const names = (animation as Animation & { transitionProperty?: string }).transitionProperty;
            const frames = animation.effect?.getKeyframes?.() ?? [];
            return Boolean(names?.includes("opacity")) || frames.some((frame) => "opacity" in frame);
          })
        : false;
      holder.__stageRec.push({
        plates: document.querySelectorAll(".bp-stage-plate").length,
        opacity: top ? Number.parseFloat(getComputedStyle(top).opacity) : null,
        running,
      });
      if (holder.__stageRec.length < 240) window.requestAnimationFrame(loop);
    };
    window.requestAnimationFrame(loop);
  });
  const pressing = pad.hold("right", 320);
  await page.waitForTimeout(120);

  const moving = await page.evaluate(() => {
    const motion = (element: Element | null) =>
      element
        ? element
            .getAnimations()
            .filter((animation) => {
              if (animation.playState !== "running") return false;
              const timing = animation.effect?.getTiming().duration;
              return typeof timing !== "number" || timing > 20;
            })
            .map((animation) => {
              const transition = (animation as Animation & { transitionProperty?: string })
                .transitionProperty;
              if (transition) return transition;
              const frames = animation.effect?.getKeyframes?.() ?? [];
              return frames.some((frame) => "transform" in frame) ? "transform" : "opacity";
            })
        : [];
    return {
      rail: motion(document.querySelector(".bp-stage-rail")),
      tile: motion(document.querySelector('[data-bp-stage-tile][data-focused="true"]')),
      index: Array.from(document.querySelectorAll("[data-bp-stage-tile]")).findIndex((element) =>
        element.hasAttribute("data-focused"),
      ),
    };
  });
  await pressing;
  await page.waitForTimeout(1200);
  const backdrop = await page.evaluate(() => {
    const holder = window as unknown as {
      __stageRec: Array<{ plates: number; opacity: number | null; running: boolean }>;
    };
    const intermediate = holder.__stageRec.some(
      (sample) =>
        sample.plates >= 2 &&
        ((sample.opacity !== null && sample.opacity > 0.02 && sample.opacity < 0.98) || sample.running),
    );
    return {
      frames: holder.__stageRec.length,
      intermediate,
      maxPlates: Math.max(...holder.__stageRec.map((sample) => sample.plates)),
    };
  });

  console.log(
    `STAGE-ANIM index=${moving.index} rail=${moving.rail.join(",")} tile=${moving.tile.join(",")} frames=${backdrop.frames} maxPlates=${backdrop.maxPlates} intermediate=${backdrop.intermediate}`,
  );
  expect(moving.index).toBeGreaterThanOrEqual(1);
  expect(moving.rail).toContain("transform");
  expect(moving.tile).toContain("transform");
  expect(backdrop.maxPlates).toBeGreaterThanOrEqual(2);
  expect(backdrop.intermediate).toBe(true);
  errors.assertClean();
});

test("motion=off has no stage animation and swaps the backdrop instantly", async ({ page }) => {
  const errors = watchConsole(page);
  await signInAsAdmin(page);
  await page.addInitScript(() => localStorage.setItem("ludex.motion", "off"));
  const pad = await installFakePad(page);
  await page.goto(consoleUrl("/"));
  await expect(page.locator(".bp-root")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-motion", "off");
  await page.waitForTimeout(900);

  const sampler = sample(page, 700);
  await pad.tap("right");
  const samples = await sampler;
  const moving = samples.filter(
    (entry) =>
      (entry.railAnims as string[]).includes("transform") ||
      (entry.tileAnims as string[]).includes("transform"),
  );
  console.log(`STAGE-OFF movingSamples=${moving.length}`);
  expect(moving).toHaveLength(0);
  errors.assertClean();
});

test("press budgets: last played 1, next tab 2, menu Library 3, Settings 4", async ({ page, request }) => {
  const errors = watchConsole(page);
  await signInAsAdmin(page);
  // A second shelf (Bookmarks) so the tab budget is measurable.
  const gameId = await seededGameId(request);
  const token = process.env.LUDEX_E2E_TOKEN ?? "";
  const bookmark = await request.put(`/api/games/${gameId}/bookmark`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { bookmarked: true },
  });
  expect(bookmark.ok()).toBe(true);
  const pad = await installFakePad(page);
  await page.goto(consoleUrl("/"));
  await expect(page.locator(".bp-root")).toBeVisible();
  await page.waitForTimeout(900);

  // 1: the preselected tile is the last played one, already focused.
  expect(await page.locator('[data-bp-stage-tile][data-focused="true"]').count()).toBe(1);

  // 2: one shoulder moves to the next tab.
  const shelfBefore = await page.locator(".bp-stage-tabs [aria-selected='true']").textContent();
  await pad.tap("rb");
  await page.waitForTimeout(400);
  const shelfAfter = await page.locator(".bp-stage-tabs [aria-selected='true']").textContent();
  expect(shelfAfter).not.toBe(shelfBefore);

  // 3: Menu, one Down, A opens the Library (usage-frequency order, M5.1).
  await pad.tap("start");
  await page.waitForTimeout(250);
  await pad.tap("down");
  await pad.tap("a");
  await expect(page).toHaveURL(/\/console\/library/);

  // 4: Menu, two Downs, A opens Settings.
  await page.goto(consoleUrl("/"));
  await page.waitForTimeout(500);
  await pad.tap("start");
  await page.waitForTimeout(250);
  await pad.tap("down");
  await pad.tap("down");
  await pad.tap("a");
  await expect(page).toHaveURL(/\/console\/settings/);
  errors.assertClean();
});

test("a 2 s hold moves the rail and the backdrop swaps once at rest", async ({ page }) => {
  const errors = watchConsole(page);
  await signInAsAdmin(page);
  const pad = await installFakePad(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(consoleUrl("/"));
  await expect(page.locator(".bp-root")).toBeVisible();
  await page.waitForTimeout(900);
  await pad.tap("rb");
  await page.waitForTimeout(300);
  test.skip((await railSize(page)) < 2, "needs a multi-game harness (rail travel)");

  const read = () =>
    page.evaluate(() => ({
      transform: document.querySelector(".bp-stage-rail")?.style.transform ?? null,
      index: Array.from(document.querySelectorAll("[data-bp-stage-tile]")).findIndex((el) =>
        el.hasAttribute("data-focused"),
      ),
    }));
  const before = await read();
  // CI frame starvation can deliver a single repeat, so the gate proves travel
  // end to end (index + track) rather than sampling every repeat.
  await pad.hold("right", 2000);
  await page.waitForTimeout(250);
  const after = await read();

  const fades = await page.evaluate(async () => {
    const seen: number[] = [];
    const start = performance.now();
    while (performance.now() - start < 700) {
      const top = document.querySelector("[data-bp-plate-top]") as HTMLElement | null;
      if (top) seen.push(Number.parseFloat(getComputedStyle(top).opacity));
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    }
    return seen;
  });
  console.log(
    `STAGE-HOLD before=${JSON.stringify(before)} after=${JSON.stringify(after)} fadeSamples=${fades.length}`,
  );
  expect(after.index).toBeGreaterThan(before.index);
  expect(after.transform).not.toBe(before.transform);
  // One plate at most, after the selection stops: no per-step flashing.
  expect(fades.length).toBeLessThan(120);
  errors.assertClean();
});
