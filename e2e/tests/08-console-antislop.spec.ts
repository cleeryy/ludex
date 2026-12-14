import { expect, test } from "@playwright/test";

import { consoleUrl } from "./console-helpers";
import { signInAsAdmin } from "./helpers";

/**
 * Console anti-slop gates (#270 §8.3, rules from #268 / the console-mode-ui
 * skill).
 *
 * These run against the 2.0 `/console` shell (`data-console-route`,
 * `[data-bp-card]`, rooms from `theme/console-room.ts`), not the retired
 * `/bigpicture` markup. A rule that lives only in a source test can pass while
 * the rendered page still breaks it; each assertion below reads the real DOM.
 *
 * Run with `LUDEX_E2E_CONSOLE_PATH=/console`; the default is already
 * `/console` after #267.
 */

/**
 * The 24u type scale equals 24 px at 1080p and 17.28 px at 720p. The gate form
 * controls carry the separate 24 px absolute floor (audit H1): labels and
 * inputs never shrink below 24 px at either resolution.
 */
const TYPE_VIEWPORTS = [
  { width: 1280, height: 720, floor: 0.72 * 24 },
  { width: 1920, height: 1080, floor: 24 },
] as const;
const GATE_FLOOR_PX = 24;

test.describe("console anti-slop", () => {
  test.beforeEach(async ({ page }) => {
    await signInAsAdmin(page);
  });

  /** Leaf text nodes below `floor`, aria-hidden included, sr-only excluded. */
  async function typeOffenders(page: import("@playwright/test").Page, floor: number) {
    return page.evaluate((minimum) => {
      const hits: string[] = [];
      for (const node of Array.from(document.querySelectorAll<HTMLElement>("body *"))) {
        if (node.children.length > 0) continue;
        const text = (node.textContent ?? "").trim();
        if (!text) continue;
        // A clipped screen-reader node is not painted text; aria-hidden text
        // *is* scanned (M7-B): a hidden label is still shipped to the DOM.
        if (node.closest(".sr-only")) continue;
        const box = node.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) continue;
        const style = getComputedStyle(node);
        if (style.visibility === "hidden" || style.display === "none") continue;
        const size = Number.parseFloat(style.fontSize);
        if (Number.isFinite(size) && size < minimum) {
          hits.push(`${size}px ${node.tagName.toLowerCase()}: ${text.slice(0, 48)}`);
        }
      }
      return hits;
    }, floor);
  }

  for (const viewport of TYPE_VIEWPORTS) {
    test(`type floor on surfaces at ${viewport.width}×${viewport.height} (#268, #270, M7-B)`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      for (const route of ["", "/library", "/settings", "/power"]) {
        await page.goto(consoleUrl(route));
        await expect(page.locator(".bp-root")).toBeVisible();
        await page.waitForTimeout(900);
        expect(await typeOffenders(page, viewport.floor), `surface ${route || "/"}`).toEqual([]);
      }
    });
  }

  test("gate form controls keep the 24 px absolute floor at 720p and 1080p (M6-A, M7-B)", async ({
    page,
  }) => {
    await page.addInitScript(() => localStorage.removeItem("ludex.token"));
    for (const [index, viewport] of TYPE_VIEWPORTS.entries()) {
      await page.setViewportSize(viewport);
      // A goto to the same hash URL would not reload; leave the page between
      // viewports so the signed-out gate mounts fresh.
      if (index > 0) await page.goto("about:blank");
      await page.goto(consoleUrl());
      await expect(page.locator("[data-bp-pairing-code='true']")).toBeVisible({ timeout: 20_000 });
      await page.getByRole("button", { name: "Or sign in with an account" }).click();
      await expect(page.locator(".bp-gate-form")).toBeVisible();
      const offenders = await page.evaluate((floor) => {
        const hits: string[] = [];
        for (const node of Array.from(
          document.querySelectorAll<HTMLElement>(
            ".bp-gate-form label, .bp-gate-form input, [data-bp-gate-keys='true'] button, [data-bp-pairing-gate='true'] button",
          ),
        )) {
          const box = node.getBoundingClientRect();
          if (box.width === 0 || box.height === 0) continue;
          const size = Number.parseFloat(getComputedStyle(node).fontSize);
          if (Number.isFinite(size) && size < floor) {
            hits.push(`${size}px ${node.tagName.toLowerCase()}: ${(node.textContent ?? "").trim().slice(0, 32)}`);
          }
        }
        return hits;
      }, GATE_FLOOR_PX);
      console.log(`FLOOR gates ${viewport.width}x${viewport.height} offenders=${offenders.length}`);
      expect(offenders, `gates at ${viewport.width}`).toEqual([]);
    }
  });

  test("Cabinet rules: no layout picker, Soft/pastel tokens or index grid (#268, #270)", async ({ page }) => {
    await page.goto(consoleUrl());
    await expect(page).toHaveTitle(/console/i);
    await expect(page.locator("[data-bp-card='true']").first()).toBeVisible();

    // The 2.0 shell keeps three compositions and deletes the picker; Soft and
    // the five pastel accents are gone, so their names must not survive in the
    // DOM. The room attributes come from `theme/console-room.ts` (Night by
    // default) and the layout attribute from the composition.
    const violations = await page.evaluate(() => {
      const hits: string[] = [];
      if (document.querySelector("[aria-label*='layout' i], [data-layout-picker]")) hits.push("layout-picker");
      const markup = document.documentElement.outerHTML.toLowerCase();
      for (const token of ["bp-soft", "soft-accent", "coral", "mint", "lilac"]) {
        if (markup.includes(token)) hits.push(`token:${token}`);
      }
      const indexed = Array.from(document.querySelectorAll("[data-index]"))
        .map((node) => (node as HTMLElement).dataset.index ?? "")
        .filter((value) => /^0[1-6]$/.test(value));
      if (indexed.length >= 6) hits.push("six-index-grid");
      return hits;
    });

    expect(violations).toEqual([]);

    // The shell really is the Cabinet: one of the four room palettes and one
    // of the three compositions are on the root, and the retired six-layout
    // registry is not reachable.
    const root = page.locator(".bp-root");
    await expect(root).toHaveAttribute("data-console-room", /^(night|projector|daylight|arcade)$/);
    await expect(page.locator("[data-bp-layout]")).toHaveAttribute("data-bp-layout", /^(shelf|grid|compact)$/);
    await expect(page.locator("[data-console-route]")).toHaveAttribute("data-console-route", /^(home|library)$/);
  });

  test("no desktop leaks: no toast, desktop dialog or desktop route (#269, #270)", async ({ page }) => {
    await page.goto(consoleUrl());
    await expect(page).toHaveTitle(/console/i);
    await expect(page.locator("[data-bp-card='true']").first()).toBeVisible();

    // A toast viewport, an aria-modal desktop dialog and a link back into the
    // desktop router are the three leaks the shell boundary must prevent. A
    // pad layer is a desktop/onboarding concept: the Console owns the pad
    // through its scope stack, never through a layer.
    await expect(page.locator("[data-sonner-toaster], [data-toast-viewport]")).toHaveCount(0);
    await expect(page.locator("[role='dialog'][aria-modal='true']")).toHaveCount(0);
    await expect(page.locator("[data-pad-layer='true']")).toHaveCount(0);
    // The desktop shell never mounts inside the Console.
    await expect(page.getByLabel("Sidebar")).toHaveCount(0);

    const desktopRoutes = await page.evaluate(() => {
      const routes = ["/library", "/downloads", "/settings", "/game/", "/collections"];
      return Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href]"))
        .map((anchor) => anchor.getAttribute("href") ?? "")
        .filter((href) => routes.some((route) => href.startsWith(`#${route}`) || href.startsWith(route)));
    });

    expect(desktopRoutes).toEqual([]);
  });
});
