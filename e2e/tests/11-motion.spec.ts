import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { gameTitle, signInAsAdmin, watchConsole } from "./helpers";

/**
 * Motion foundation proofs (M1.4).
 *
 * Every assertion reads `document.getAnimations()` and filters
 * `playState === "running"`: the raw length also counts finished CSS
 * animations (audit trap, docs/console/M0-REPORT.md §3.4). A sample counts only
 * when the running animation actually drives `opacity`, `transform`,
 * `translate` or `scale` — a colour transition never satisfies a motion gate.
 *
 * The recorder samples every 10 ms from an init script, so a 120–180 ms fade is
 * caught even on a loaded CI runner.
 */

const RECORDER = () => {
  type Sample = string[];
  const state: { active: boolean; samples: Sample[] } = { active: false, samples: [] };
  const MOTION = new Set(["transform", "opacity", "translate", "scale"]);
  const props = (animation: Animation): string[] => {
    const found = new Set<string>();
    const transition = (animation as Animation & { transitionProperty?: string }).transitionProperty;
    if (transition) {
      for (const name of transition.split(",")) {
        const trimmed = name.trim();
        if (MOTION.has(trimmed)) found.add(trimmed);
      }
    }
    try {
      const frames = animation.effect?.getKeyframes?.() ?? [];
      for (const frame of frames) {
        for (const key of Object.keys(frame)) {
          if (MOTION.has(key)) found.add(key);
        }
      }
    } catch {
      /* an animation without readable keyframes cannot satisfy the gate */
    }
    return [...found];
  };
  window.setInterval(() => {
    if (!state.active) return;
    for (const animation of document.getAnimations()) {
      if (animation.playState !== "running") continue;
      // `[data-motion="off"]` keeps 0.01 ms CSS animations; they are not
      // perceptible motion and must not satisfy (or break) the gate.
      const duration = animation.effect?.getTiming().duration;
      if (typeof duration === "number" && duration <= 20) continue;
      const found = props(animation);
      if (found.length > 0) state.samples.push(found);
    }
  }, 10);
  (window as Window & { __motion?: unknown }).__motion = {
    start() {
      state.samples = [];
      state.active = true;
    },
    stop() {
      state.active = false;
      return state.samples;
    },
  };
};

type MotionWindow = Window & {
  __motion: { start: () => void; stop: () => string[][] };
};

async function startRecording(page: Page) {
  await page.evaluate(() => (window as unknown as MotionWindow).__motion.start());
}

async function stopRecording(page: Page): Promise<string[]> {
  const samples = await page.evaluate(() => (window as unknown as MotionWindow).__motion.stop());
  return samples.flat();
}

/** One line per proof, so the run is its own evidence. */
function reportSamples(label: string, samples: string[]) {
  const unique = [...new Set(samples)].sort();
  console.log(`MOTION ${label} samples=${samples.length} properties=${unique.join(",") || "none"}`);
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

/** Waits for the shell page (the transition wrapper) and its first paint. */
async function waitForShell(page: Page) {
  await expect(page.locator("main [data-page-transition='true']")).toHaveCount(1);
  await page.waitForTimeout(450);
}

const VIEWPORTS = [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
] as const;

for (const viewport of VIEWPORTS) {
  test(`a shell route change animates at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    const errors = watchConsole(page);
    await signInAsAdmin(page);
    await page.addInitScript(RECORDER);
    await page.setViewportSize(viewport);
    await page.goto("/#/library");
    await waitForShell(page);

    await startRecording(page);
    await page.evaluate(() => {
      window.location.hash = "#/settings";
    });
    await page.waitForTimeout(600);
    const props = await stopRecording(page);
    reportSamples(`route-${viewport.width}`, props);
    await test.info().attach("motion-samples", {
      body: JSON.stringify({ viewport, samples: props }),
      contentType: "application/json",
    });

    expect(props).toContain("opacity");
    expect(props.some((prop) => ["opacity", "transform", "translate", "scale"].includes(prop))).toBe(true);
    errors.assertClean();
  });
}

test("motion=off makes the same route change instant", async ({ page }) => {
  const errors = watchConsole(page);
  await signInAsAdmin(page);
  await page.addInitScript(() => {
    window.localStorage.setItem("ludex.motion", "off");
  });
  await page.addInitScript(RECORDER);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/#/library");
  await expect(page.locator("main h1").first()).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-motion", "off");
  await page.waitForTimeout(450);

  // No wrapper: the shell renders the page directly under `off`.
  await expect(page.locator("main [data-page-transition='true']")).toHaveCount(0);

  await startRecording(page);
  await page.evaluate(() => {
    window.location.hash = "#/settings";
  });
  await page.waitForTimeout(600);
  const props = await stopRecording(page);
  reportSamples("off", props);
  await test.info().attach("motion-samples", {
    body: JSON.stringify({ mode: "off", samples: props }),
    contentType: "application/json",
  });
  expect(props).toEqual([]);
  errors.assertClean();
});

test("the command palette reports running animations", async ({ page }) => {
  const errors = watchConsole(page);
  await signInAsAdmin(page);
  await page.addInitScript(RECORDER);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/#/library");
  await waitForShell(page);

  await startRecording(page);
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog", { name: "Search and commands" })).toBeVisible();
  await page.waitForTimeout(400);
  const props = await stopRecording(page);
  reportSamples("palette", props);
  await test.info().attach("motion-samples", {
    body: JSON.stringify({ surface: "command-palette", samples: props }),
    contentType: "application/json",
  });

  expect(props).toContain("opacity");
  errors.assertClean();
});

test("a Settings category change fades the pane", async ({ page }) => {
  const errors = watchConsole(page);
  await signInAsAdmin(page);
  await page.addInitScript(RECORDER);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/#/settings");
  await waitForShell(page);

  await startRecording(page);
  await page.getByRole("link", { name: /^Appearance$/ }).first().click();
  await page.waitForTimeout(500);
  const props = await stopRecording(page);
  reportSamples("settings-pane", props);
  await test.info().attach("motion-samples", {
    body: JSON.stringify({ surface: "settings-pane", samples: props }),
    contentType: "application/json",
  });

  expect(props).toContain("opacity");
  errors.assertClean();
});

test("the game page entrance runs on arrival", async ({ page, request }) => {
  const errors = watchConsole(page);
  await signInAsAdmin(page);
  await page.addInitScript(RECORDER);
  await page.setViewportSize({ width: 1920, height: 1080 });
  const gameId = await seededGameId(request);

  await page.goto("/#/library");
  await waitForShell(page);

  await startRecording(page);
  await page.evaluate((id) => {
    window.location.hash = `#/game/${id}`;
  }, gameId);
  await page.waitForTimeout(700);
  const props = await stopRecording(page);
  reportSamples("game-entrance", props);
  await test.info().attach("motion-samples", {
    body: JSON.stringify({ surface: "game-entrance", samples: props }),
    contentType: "application/json",
  });

  expect(props).toContain("opacity");
  errors.assertClean();
});
