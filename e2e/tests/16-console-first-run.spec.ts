import { expect, test, type Page } from "@playwright/test";

import { installFakePad } from "../pad";
import { consoleUrl } from "./console-helpers";
import { signInAsAdmin, watchConsole } from "./helpers";

/**
 * M6 — controller-only first run.
 *
 * (a) cold boot → pairing screen → approval on a second device → first-run
 *     Display step → Home, with zero keyboard on the console page and at most
 *     three pad presses from approval to Home;
 * (b) the OSK path: type an identifier on the shared grid and sign in;
 * (c) an empty library offers scan / install the desktop app / change account,
 *     and Scan really calls the scan endpoint;
 * (d) the pairing, form, first-run and empty states keep every interactive
 *     element inside the 5 % band at 720p and 1080p.
 */

const VIEWPORTS = [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
] as const;

const KEY_ROWS = [
  ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
  ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
  ["a", "s", "d", "f", "g", "h", "j", "k", "l", "-"],
  ["z", "x", "c", "v", "b", "n", "m", "'"],
  ["backspace", "space", "clear"],
] as const;

function keyPosition(char: string): { row: number; col: number } {
  for (let row = 0; row < KEY_ROWS.length; row += 1) {
    const col = KEY_ROWS[row].indexOf(char as never);
    if (col !== -1) return { row, col };
  }
  throw new Error(`no grid key for ${char}`);
}

async function focusedCellIndex(page: Page): Promise<number> {
  return page.evaluate(() => {
    const cells = Array.from(document.querySelectorAll("[data-bp-gate-keys='true'] button"));
    return cells.findIndex((cell) => cell.hasAttribute("data-focused"));
  });
}

function cellPosition(index: number): { row: number; col: number } {
  let remaining = index;
  for (let row = 0; row < KEY_ROWS.length; row += 1) {
    if (remaining < KEY_ROWS[row].length) return { row, col: remaining };
    remaining -= KEY_ROWS[row].length;
  }
  return { row: KEY_ROWS.length - 1, col: 0 };
}

async function typeOnGrid(page: Page, text: string) {
  for (const char of text) {
    const target = keyPosition(char);
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const current = cellPosition(await focusedCellIndex(page));
      if (current.row === target.row && current.col === target.col) break;
      const key =
        target.row > current.row
          ? "ArrowDown"
          : target.row < current.row
            ? "ArrowUp"
            : target.col > current.col
              ? "ArrowRight"
              : "ArrowLeft";
      await page.keyboard.press(key);
      await page.waitForTimeout(30);
    }
    await page.keyboard.press("Enter");
    await page.waitForTimeout(60);
  }
}

async function assertInsideBand(page: Page, label: string) {
  const boxes = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    const parsedX = Number.parseFloat(style.getPropertyValue("--bp-safe-x"));
    const parsedY = Number.parseFloat(style.getPropertyValue("--bp-safe-y"));
    const safeX = Number.isFinite(parsedX) && parsedX > 0 ? parsedX : window.innerWidth * 0.05;
    const safeY = Number.isFinite(parsedY) && parsedY > 0 ? parsedY : window.innerHeight * 0.05;
    const footer = document.querySelector("[data-bp-footer]")?.getBoundingClientRect();
    const limit = footer ? footer.top : window.innerHeight - safeY;
    const items = Array.from(
      document.querySelectorAll<HTMLElement>(
        "[data-bp-pairing-gate='true'] button, [data-bp-pairing-gate='true'] input, " +
          ".bp-gate-form button, .bp-gate-form input, [data-bp-first-run='true'] button, [data-bp-first-run='true'] [data-focused], " +
          "[data-bp-empty-library='true'] button",
      ),
    );
    return {
      safeX,
      safeY,
      limit,
      vw: window.innerWidth,
      boxes: items
        .map((element) => element.getBoundingClientRect())
        .filter((box) => box.width > 0 && box.height > 0)
        .map((box) => ({ x: box.x, y: box.y, right: box.right, bottom: box.bottom })),
    };
  });
  console.log(
    `M6-BAND ${label} items=${boxes.boxes.length} safeX=${Math.round(boxes.safeX)} limit=${Math.round(boxes.limit)}`,
  );
  expect(boxes.boxes.length, `${label}: no interactive items measured`).toBeGreaterThan(0);
  for (const box of boxes.boxes) {
    const bad =
      box.x < boxes.safeX - 2 ||
      box.y < boxes.safeY - 2 ||
      box.right > boxes.vw - boxes.safeX + 2 ||
      box.bottom > boxes.limit + 2;
    if (bad) console.log(`M6-BAND-BAD ${label} ${JSON.stringify(box)} safeX=${boxes.safeX} safeY=${boxes.safeY} vw=${boxes.vw} limit=${boxes.limit}`);
    expect(box.x, `${label}: left edge`).toBeGreaterThanOrEqual(boxes.safeX - 2);
    expect(box.y, `${label}: top edge`).toBeGreaterThanOrEqual(boxes.safeY - 2);
    expect(box.right, `${label}: right edge`).toBeLessThanOrEqual(boxes.vw - boxes.safeX + 2);
    expect(box.bottom, `${label}: bottom edge`).toBeLessThanOrEqual(boxes.limit + 2);
  }
}

test("cold boot pairs by code, then lands Home within three pad presses", async ({ page, browser, request }) => {
  const errors = watchConsole(page);
  test.setTimeout(120_000);
  // The harness configures no OIDC provider, so the final exchange (the only
  // token issuer) is fulfilled at the HTTP boundary with the admin session;
  // device create/approve/claim above it are the real server routes.
  const adminToken = process.env.LUDEX_E2E_TOKEN ?? "";
  const me = await request.get("/api/auth/me", {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  const { user } = (await me.json()) as { user: unknown };
  await page.route("**/api/auth/oidc/exchange", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ token: adminToken, user }),
    });
  });
  const pad = await installFakePad(page);
  await page.goto(consoleUrl("/"));
  await expect(page.locator(".bp-root")).toBeVisible();

  const code = page.locator("[data-bp-pairing-code='true']");
  await expect(code).toBeVisible({ timeout: 20_000 });
  const shown = (await code.textContent())?.trim() ?? "";
  expect(shown).toMatch(/^[A-Z2-9]{6}$/);
  expect(await page.locator("[data-bp-pairing-address='true']").textContent()).toContain("127.0.0.1");
  console.log(`M6-PAIR code=${shown}`);

  // Approve on a second device: a signed-in browser at #/pair.
  const other = await browser.newContext();
  const approver = await other.newPage();
  await signInAsAdmin(approver);
  const base = process.env.LUDEX_E2E_BASE_URL ?? "";
  await approver.goto(`${base}/#/pair`);
  await approver.getByLabel("Pairing code").fill(shown);
  await approver.getByRole("button", { name: "Pair device" }).click();
  await expect(approver.getByText("Device paired. You can go back to the console.")).toBeVisible();
  await other.close();

  // The console polls (5 s interval) and lands on the first-run Display step.
  await expect(page.locator("[data-bp-first-run='true']")).toBeVisible({ timeout: 30_000 });

  let presses = 0;
  await pad.tap("down"); presses += 1;
  await pad.tap("down"); presses += 1;
  await pad.tap("a"); presses += 1;
  await expect(page.locator("[data-bp-stage-tile], [data-bp-card='true']").first()).toBeVisible({
    timeout: 15_000,
  });
  console.log(`M6-BUDGET boot->home presses=${presses}`);
  expect(presses).toBeLessThanOrEqual(3);
  errors.assertClean();
});

test("the OSK path types an identifier on the grid and signs in", async ({ page, request }) => {
  const errors = watchConsole(page);
  test.setTimeout(120_000);
  const token = process.env.LUDEX_E2E_TOKEN ?? "";
  const created = await request.post("/api/users", {
    headers: { Authorization: `Bearer ${token}` },
    data: { username: "pairpad", password: "console-pad-1", role: "user" },
  });
  expect(created.ok() || created.status() === 409).toBe(true);

  await page.goto(consoleUrl("/"));
  await expect(page.locator("[data-bp-pairing-code='true']")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Or sign in with an account" }).click();
  await expect(page.locator(".bp-gate-form")).toBeVisible();

  // Username field → grid → type → password field → grid → type → submit.
  await page.keyboard.press("Enter"); // A on username opens the keyboard zone
  await page.waitForTimeout(150);
  await typeOnGrid(page, "pairpad");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(100);
  await page.keyboard.press("ArrowDown"); // → password
  await page.keyboard.press("Enter");
  await page.waitForTimeout(150);
  await typeOnGrid(page, "console-pad-1");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(100);
  await page.keyboard.press("ArrowDown"); // → submit
  await page.keyboard.press("Enter");

  // First-run step (fresh context): skip it with B once it has mounted.
  await expect(page.locator("[data-bp-first-run='true']")).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-bp-stage-tile], [data-bp-card='true']").first()).toBeVisible({
    timeout: 20_000,
  });
  errors.assertClean();
});

for (const viewport of VIEWPORTS) {
  test(`gates keep interactive items in the safe band at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    const errors = watchConsole(page);
    await signInAsAdmin(page);
    await page.setViewportSize(viewport);

    // Pairing (signed out on a second context is covered by the cold-boot
    // test; here the form state of the same gate).
    await page.addInitScript(() => localStorage.removeItem("ludex.token"));
    await page.goto(consoleUrl("/"));
    await expect(page.locator("[data-bp-pairing-code='true']")).toBeVisible({ timeout: 20_000 });
    await assertInsideBand(page, `pairing ${viewport.width}`);

    await page.getByRole("button", { name: "Or sign in with an account" }).click();
    await expect(page.locator(".bp-gate-form")).toBeVisible();
    await assertInsideBand(page, `form ${viewport.width}`);
    errors.assertClean();
  });
}

test("first-run display step stays in the band", async ({ page }) => {
  const errors = watchConsole(page);
  // Token only (no helper flag): the helper would re-set firstRunDone on reload.
  const token = process.env.LUDEX_E2E_TOKEN ?? "";
  await page.addInitScript((value: string) => {
    window.localStorage.setItem("ludex.token", value);
  }, token);
  await page.goto(consoleUrl("/"));
  await page.evaluate(() => localStorage.removeItem("ludex.console.firstRunDone"));
  await page.reload();
  await expect(page.locator("[data-bp-first-run='true']")).toBeVisible({ timeout: 20_000 });
  await assertInsideBand(page, "first-run 720");
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-bp-stage-tile], [data-bp-card='true']").first()).toBeVisible({
    timeout: 20_000,
  });
  errors.assertClean();
});

test("an empty library offers scan, install and change-account; scan calls the endpoint", async ({
  page,
  request,
}) => {
  const errors = watchConsole(page);
  const setupUrl = process.env.LUDEX_E2E_SETUP_URL;
  test.skip(!setupUrl, "LUDEX_E2E_SETUP_URL not set");

  const login = await request.post(`${setupUrl}/api/auth/login`, {
    data: { username: "e2e-setup-admin", password: "E2E-Setup-Password-123" },
  });
  expect(login.ok(), await login.text()).toBe(true);
  const { token } = (await login.json()) as { token: string };

  let scans = 0;
  await page.route("**/api/library/scan", async (route) => {
    if (route.request().method() === "POST") scans += 1;
    await route.continue();
  });
  await page.addInitScript((value: string) => {
    window.localStorage.setItem("ludex.token", value);
    window.localStorage.setItem("ludex.console.firstRunDone", "1");
  }, token);
  await page.goto(`${setupUrl}/#/console`);
  await expect(page.locator("[data-bp-empty-library='true']")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-bp-empty-action='rescan']")).toBeVisible();
  await expect(page.locator("[data-bp-empty-action='install-app']")).toBeVisible();
  await expect(page.locator("[data-bp-empty-action='change-account']")).toBeVisible();
  await assertInsideBand(page, "empty");

  await page.locator("[data-bp-empty-action='rescan']").click();
  await expect.poll(() => scans, { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
  console.log(`M6-EMPTY scans=${scans}`);
  errors.assertClean();
});
