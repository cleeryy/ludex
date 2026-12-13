import { expect, test, type Page } from "@playwright/test";

import { installNativeBridge } from "../native";
import { installFakePad } from "../pad";
import { consoleUrl } from "./console-helpers";
import { gameTitle, signInAsAdmin, watchConsole } from "./helpers";

/**
 * M5 — the Settings rail, the About sink, downloads and notifications.
 *
 * (a) every Settings section keeps its last row entirely above the legend at
 *     720p and 1080p (the audit's P0: Settings → Controllers hid its last row);
 * (b) a section change fades by opacity, and `motion=off` is silent;
 * (c) the menu budgets: home → Library in three presses, Settings in four;
 * (d) About is the only place with the version and the server, and no player
 *     surface carries the stale copy ("Queued 100%", "Mb/s", …);
 * (e) Downloads draws one bar per task and fills it with `scaleX`.
 */

const SECTIONS = [
  "general",
  "display",
  "audio",
  "controllers",
  "library",
  "home",
  "downloads",
  "system",
] as const;

const VIEWPORTS = [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
] as const;

const FORBIDDEN = [
  "Queued 100%",
  "Mb/s",
  "Waiting for disk space",
  "Console mode",
  "Diagnostics bundle",
];

async function openSettings(page: Page) {
  await page.goto(consoleUrl("/settings"));
  await expect(page.locator("[data-bp-settings-rail]").first()).toBeVisible();
  await page.waitForTimeout(500);
}

async function selectSection(page: Page, id: string) {
  await page.locator(`[data-bp-settings-rail="${id}"]`).click();
  await page.waitForTimeout(250);
}

async function focusLastRow(page: Page) {
  const rows = page.locator("[data-bp-settings-row]");
  const count = await rows.count();
  for (let step = 0; step < count; step += 1) await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(300);
  return { rows, count };
}

for (const viewport of VIEWPORTS) {
  test(`every Settings section keeps its last row above the legend at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    const errors = watchConsole(page);
    await signInAsAdmin(page);
    await page.setViewportSize(viewport);
    await openSettings(page);

    for (const section of SECTIONS) {
      await selectSection(page, section);
      const { rows, count } = await focusLastRow(page);
      expect(count, `${section} must have rows`).toBeGreaterThan(0);

      const last = await rows.nth(count - 1).boundingBox();
      const footer = await page.locator("[data-bp-footer]").first().boundingBox();
      expect(last, `${section}: last row must have a box`).not.toBeNull();
      expect(footer, `${section}: the legend must have a box`).not.toBeNull();
      console.log(
        `M5-ROW ${viewport.width}x${viewport.height} ${section} rows=${count} bottom=${Math.round(
          last!.y + last!.height,
        )} legend=${Math.round(footer!.y)}`,
      );
      expect(last!.y + last!.height, `${section}: last row below the legend`).toBeLessThanOrEqual(
        footer!.y + 1,
      );
      expect(last!.y, `${section}: last row above the screen`).toBeGreaterThanOrEqual(0);
    }
    errors.assertClean();
  });
}

test("a section change fades by opacity and motion=off is silent", async ({ page }) => {
  const errors = watchConsole(page);
  await signInAsAdmin(page);
  await openSettings(page);

  // Motion animates opacity through rAF, so getAnimations() is empty: sample
  // the computed opacity across frames instead — the same evidence the stage
  // backdrop gate uses.
  const sampleFade = () =>
    page.evaluate(async () => {
      const node = document.querySelector(
        "[data-bp-screen='settings'] [data-bp-scroll-body] > div",
      );
      if (!node) return null;
      const samples: number[] = [];
      for (let frame = 0; frame < 24; frame += 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        samples.push(Number.parseFloat(getComputedStyle(node).opacity));
      }
      return samples;
    });

  await page.locator('[data-bp-settings-rail="display"]').click();
  const fade = await sampleFade();
  const intermediate = (fade ?? []).some((value) => value > 0.05 && value < 0.98);
  console.log(`M5-FADE intermediate=${intermediate} samples=${fade?.slice(0, 6).join(",")}`);
  expect(intermediate).toBe(true);
  await page.waitForTimeout(400);

  await page.addInitScript(() => localStorage.setItem("ludex.motion", "off"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-motion", "off");
  await page.waitForTimeout(500);
  await page.locator('[data-bp-settings-rail="audio"]').click();
  const off = await sampleFade();
  const moved = (off ?? []).some((value) => value < 0.99);
  console.log(`M5-FADE-OFF moved=${moved} samples=${off?.slice(0, 4).join(",")}`);
  expect(moved).toBe(false);
  errors.assertClean();
});

test("the menu reaches the Library in 3 presses and Settings in 4", async ({ page }) => {
  const errors = watchConsole(page);
  await signInAsAdmin(page);
  const pad = await installFakePad(page);

  await page.goto(consoleUrl("/"));
  await expect(page.locator(".bp-root")).toBeVisible();
  await page.waitForTimeout(700);
  await pad.tap("start");
  await page.waitForTimeout(200);
  await pad.tap("down");
  await pad.tap("a");
  await expect(page).toHaveURL(/\/console\/library/);
  console.log("M5-BUDGET library=3");

  await page.goto(consoleUrl("/"));
  await expect(page.locator(".bp-root")).toBeVisible();
  await page.waitForTimeout(700);
  await pad.tap("start");
  await page.waitForTimeout(200);
  await pad.tap("down");
  await pad.tap("down");
  await pad.tap("a");
  await expect(page).toHaveURL(/\/console\/settings/);
  console.log("M5-BUDGET settings=4");
  errors.assertClean();
});

test("About owns the version and the server; player surfaces carry no stale copy", async ({
  page,
}) => {
  const errors = watchConsole(page);
  await signInAsAdmin(page);
  await openSettings(page);
  await selectSection(page, "system");

  const about = page.locator("[data-bp-settings-about]");
  await expect(about).toBeVisible();
  await expect(about).toContainText(/v\d+\.\d+\.\d+/);
  const facts = about.locator("dd");
  const server = (await facts.nth(1).textContent())?.trim() ?? "";
  expect(server.length).toBeGreaterThan(0);
  expect(server).not.toBe("Unavailable");
  console.log(`M5-ABOUT version+server ok server=${server}`);

  const checkCopy = async (label: string, root: string) => {
    const text = await page.locator(root).innerText();
    for (const forbidden of FORBIDDEN) {
      expect(text, `${label} must not print "${forbidden}"`).not.toContain(forbidden);
    }
  };

  await checkCopy("settings", "[data-bp-screen='settings']");

  await page.goto(consoleUrl("/downloads"));
  await expect(page.locator("[data-big-picture-overlay='downloads']")).toBeVisible();
  await checkCopy("downloads", "[data-big-picture-overlay='downloads']");

  await page.goto(consoleUrl("/"));
  await expect(page.locator(".bp-root")).toBeVisible();
  await page.waitForTimeout(700);
  // The pad path is covered by 12-console-shell; this test only needs the
  // surface open, and the menu is one key.
  // The bell in the status bar opens the same sheet; the menu path is covered
  // by 12-console-shell, and this test only needs the surface.
  await page.locator("button[aria-label^='Notifications']").first().click();
  await expect(page.locator("[data-big-picture-overlay='notifications']")).toBeVisible();
  await checkCopy("notifications", "[data-big-picture-overlay='notifications']");
  errors.assertClean();
});

test("downloads draw one bar per task and fill it with scaleX", async ({ page }) => {
  const errors = watchConsole(page);
  const serverUrl = process.env.LUDEX_E2E_BASE_URL ?? "http://127.0.0.1:8080";
  const token = process.env.LUDEX_E2E_TOKEN ?? "";
  const bridge = await installNativeBridge(page, { serverUrl, token, installed: [] });
  // M6-C.2: this test targets Downloads, not the first-run display step.
  await signInAsAdmin(page);
  const pad = await installFakePad(page);

  await page.goto(consoleUrl("/"));
  await expect(page.locator("[data-bp-card='true']").first()).toBeVisible();
  await page.waitForTimeout(900);
  const hero = page.locator("[data-bp-hero='true'][aria-current='true']");
  const onHero =
    (await hero.count()) > 0 && (await hero.getAttribute("aria-label")) === gameTitle();
  if (!onHero) {
    await page.getByRole("button", { name: gameTitle(), exact: true }).first().click();
  }
  await pad.tap("a");

  const installSheet = page.getByRole("group", { name: `Install ${gameTitle()}` });
  await expect(installSheet).toBeVisible();
  await installSheet.getByRole("button", { name: /^Install/ }).click();
  const overlay = page.locator("[data-big-picture-overlay='downloads']");
  await expect(overlay).toBeVisible();

  const [job] = await bridge.jobs();
  expect(job, "the bridge must have created a job").toBeTruthy();
  await bridge.emit("install://progress", { ...job, bytesDone: 1_800_000 });
  await page.waitForTimeout(300);

  const task = overlay.locator("li").filter({ hasText: gameTitle() }).first();
  await expect(task).toBeVisible();
  const bars = task.locator("[data-bp-download-bar]");
  expect(await bars.count(), "one bar per task").toBe(1);
  const fill = task.locator("[data-bp-download-fill]");
  const transform = await fill.evaluate((element) => (element as HTMLElement).style.transform);
  console.log(`M5-BAR ${transform}`);
  expect(transform).toMatch(/^scaleX\(0\.\d+\)$/);
  errors.assertClean();
});
