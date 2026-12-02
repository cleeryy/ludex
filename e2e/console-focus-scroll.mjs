#!/usr/bin/env node
/**
 * Console focus-on-screen check (console audit 2026-12, finding 1).
 *
 * Finding 1 of `docs/console/AUDIT-2026-12.md`: at 1280x720 the focus ring
 * leaves the screen in Quick actions, Settings -> Controllers and the Game
 * page. The ring was never un-rendered — it was scrolled out of its container
 * and never brought back, because every focus move used `preventScroll`.
 *
 * This harness proves the fix on the shipped demo build (`VITE_USE_MOCKS=true`,
 * no server), at the exact viewport the audit measured:
 *
 *   node e2e/console-focus-scroll.mjs               # build, serve, assert
 *   node e2e/console-focus-scroll.mjs --skip-build  # reuse apps/web/dist
 *
 * For each surface it presses Down the way a player would, then requires:
 *   1. the focused control is *fully painted* — its unclipped box, intersected
 *      with every scroll container's padding box, keeps its full height;
 *   2. the painted box sits inside the 5 % action-safe band (a TV may crop the
 *      outer band, so a ring there is not on screen either);
 *   3. the surface actually scrolled where it has to (the Game page's bottom
 *      panel is only reachable if `scrollTop` reaches its maximum).
 *
 * Nothing here writes a screenshot or touches the approved baselines: the
 * numbers are the evidence.
 */
import { spawn } from "node:child_process";
import { statSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");

/** The audit's TV viewport, and the crop a 5 % overscan panel may apply. */
const VIEWPORT = { width: 1280, height: 720 };
const SAFE = 0.05;
/** What the player's press is worth in the real world; keep it deterministic. */
const SETTLE_MS = 350;

const args = process.argv.slice(2);
const skipBuild = args.includes("--skip-build");

function log(message) {
  process.stdout.write(`${message}\n`);
}

function fail(message) {
  process.stderr.write(`\n✗ ${message}\n`);
  process.exit(1);
}

function freePort() {
  return new Promise((resolvePromise, reject) => {
    const server = createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolvePromise(port));
    });
  });
}

async function waitForHttp(url, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      /* not listening yet */
    }
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`timed out waiting for ${url}`);
}

function run(command, argv, { env = {} } = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, argv, { cwd: ROOT, env: { ...process.env, ...env }, stdio: "inherit" });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolvePromise() : reject(new Error(`${command} exited ${code}`))));
  });
}

/**
 * The demo session and the Cabinet room, seeded exactly like
 * `console-screenshots.mjs` seeds them: signed in against the mock adapter,
 * fixed room, per-server keys.
 */
function seedRoom() {
  try {
    Object.defineProperty(navigator, "onLine", { get: () => true, configurable: true });
  } catch {
    /* read-only in some engines */
  }
  localStorage.setItem("ludex.token", "mock.1.0");
  localStorage.setItem("ludex.locale", "en");
  localStorage.setItem("ludex.pwa.installDismissedAt", "1");
  localStorage.setItem("ludex.onboarding.gettingStartedDismissed", "1");
  sessionStorage.setItem("ludex.onboarding.skipped", "1");
  const servers = JSON.parse(localStorage.getItem("ludex.servers.v1") ?? "[]");
  const active = localStorage.getItem("ludex.activeServer.v1");
  const scoped = servers.find((server) => server.id === active);
  const prefix = scoped ? `ludex.server.${scoped.id}.` : "";
  localStorage.setItem(`${prefix}ludex.bigPicture.layout`, "shelf");
  localStorage.setItem(
    `${prefix}ludex.console.room`,
    JSON.stringify({
      v: 3,
      room: {
        room: "night",
        accent: "theme",
        wall: "artwork",
        corners: "soft",
        density: "comfortable",
        motion: "full",
        sound: "reduced",
        haptics: "standard",
      },
    }),
  );
}

async function settle(page, selector, hold = 900) {
  await page.waitForSelector(selector, { timeout: 30_000 });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(hold);
}

async function press(page, key, times = 1) {
  for (let index = 0; index < times; index += 1) {
    await page.keyboard.press(key);
    await page.waitForTimeout(70);
  }
  await page.waitForTimeout(SETTLE_MS);
}

/**
 * Measure the focused control: its real box, the part of it that is painted,
 * and the scroll container that owns it.
 */
async function measureFocused(page, selector) {
  return page.evaluate(
    ({ selector, safe }) => {
      const node = document.querySelector(selector);
      if (!node) return { missing: true };
      const full = node.getBoundingClientRect();
      let top = full.top;
      let bottom = full.bottom;
      let left = full.left;
      let right = full.right;
      let container = null;
      for (let parent = node.parentElement; parent; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        const scrolls = /(auto|scroll|overlay)/.test(style.overflowY) || /(auto|scroll|overlay)/.test(style.overflowX);
        if (!scrolls) continue;
        const box = parent.getBoundingClientRect();
        top = Math.max(top, box.top);
        bottom = Math.min(bottom, box.bottom);
        left = Math.max(left, box.left);
        right = Math.min(right, box.right);
        if (!container) {
          container = {
            scrollTop: Math.round(parent.scrollTop),
            maxScroll: Math.max(0, Math.round(parent.scrollHeight - parent.clientHeight)),
          };
        }
      }
      const insetX = Math.round(window.innerWidth * safe);
      const insetY = Math.round(window.innerHeight * safe);
      const painted = {
        top: Math.round(top),
        bottom: Math.round(bottom),
        left: Math.round(left),
        right: Math.round(right),
      };
      return {
        label: (node.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 42),
        box: {
          top: Math.round(full.top),
          bottom: Math.round(full.bottom),
          left: Math.round(full.left),
          right: Math.round(full.right),
        },
        painted,
        fullyPainted: painted.bottom - painted.top >= Math.round(full.height) - 1,
        inViewport: painted.top >= 0 && painted.bottom <= window.innerHeight,
        inSafeBand:
          painted.left >= insetX - 1 &&
          painted.right <= window.innerWidth - insetX + 1 &&
          painted.top >= insetY - 1 &&
          painted.bottom <= window.innerHeight - insetY + 1,
        safe: { left: insetX, top: insetY, right: window.innerWidth - insetX, bottom: window.innerHeight - insetY },
        container,
      };
    },
    { selector, safe: SAFE },
  );
}

/** One surface: open it, press Down, and say what the player would see. */
async function checkSurface(browser, base, spec) {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    colorScheme: "dark",
    locale: "en-US",
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.clock.setFixedTime(new Date("2026-11-16T10:24:00Z"));
  await page.addInitScript(seedRoom);

  // Boot once so the demo adapter registers its server id, seed the keyed
  // room against it, then cold-load the surface.
  await page.goto(`${base}/#/`, { waitUntil: "domcontentloaded" });
  await settle(page, "main, h1", 300);
  await page.evaluate(seedRoom);
  await page.goto(`${base}/?view=focus#${spec.route}`, { waitUntil: "domcontentloaded" });
  await settle(page, "[data-bp-band-item='true'], [data-bp-settings-row='true'], h1", 1_200);

  for (const key of spec.open) await press(page, key);
  if (spec.open.length > 0) await page.waitForTimeout(600);
  await press(page, "ArrowDown", spec.downs);

  const result = await measureFocused(page, spec.selector);
  await context.close();
  return { ...result, errors, id: spec.id, title: spec.title, downs: spec.downs };
}

const SURFACES = [
  {
    id: "system-menu",
    title: "System menu (Start), last row",
    route: "/console",
    open: ["m"],
    downs: 8,
    selector: "[data-overlay-active='true']",
    /**
     * Since the 2026-12 redesign the menu is nine single-line destinations and
     * fits at 720p, so the sheet no longer has to scroll. The regression is
     * still covered: a row under the clip edge fails `fullyPainted`, which is
     * the property that was broken. Settings and the Game page below still
     * prove the scrolling path.
     */
  },
  {
    id: "settings",
    title: "Settings -> Controllers, last row",
    route: "/console/settings/controllers",
    open: [],
    downs: 6,
    selector: "[data-system-active='true']",
    requireScroll: true,
  },
  {
    id: "game",
    title: "Game page, Down past the tab strip",
    route: "/console",
    open: ["g"],
    downs: 5,
    selector: "[data-gamepad-focus='true']",
    /** The bottom panel is only reachable if the page reached its floor. */
    requireScroll: true,
    requireFloor: true,
  },
];

const started = Date.now();
let server = null;
let browser = null;

try {
  if (!skipBuild) {
    log("== building the web UI with the demo adapter ==");
    await run("pnpm", ["--filter", "@ludex/web", "build"], { env: { VITE_USE_MOCKS: "true" } });
  } else if (!statSync(join(ROOT, "apps", "web", "dist", "index.html"), { throwIfNoEntry: false })) {
    fail("apps/web/dist is missing; run without --skip-build first");
  }

  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  server = spawn(
    "pnpm",
    ["--filter", "@ludex/web", "exec", "vite", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
    { cwd: ROOT, stdio: "ignore" },
  );
  server.on("error", (error) => fail(`vite preview failed: ${error.message}`));
  await waitForHttp(base);

  browser = await chromium.launch();
  const failures = [];
  log(`== focus on screen at ${VIEWPORT.width}x${VIEWPORT.height} (${SAFE * 100}% action-safe band) ==`);

  for (const spec of SURFACES) {
    const result = await checkSurface(browser, base, spec);
    if (result.missing) {
      failures.push(`${spec.id}: no focused control (${spec.selector})`);
      log(`   ✗ ${spec.id}: no focused control`);
      continue;
    }
    const problems = [];
    if (!result.fullyPainted) problems.push(`clipped (${result.box.top}-${result.box.bottom} vs painted ${result.painted.top}-${result.painted.bottom})`);
    if (!result.inViewport) problems.push("outside the viewport");
    if (!result.inSafeBand) problems.push(`outside the safe band ${JSON.stringify(result.safe)}`);
    if (spec.requireScroll && (result.container?.scrollTop ?? 0) === 0) problems.push("the scroll container never moved");
    if (spec.requireFloor && result.container && result.container.scrollTop < result.container.maxScroll) {
      problems.push(`the page stopped at ${result.container.scrollTop}/${result.container.maxScroll}`);
    }
    if (result.errors.length > 0) problems.push(`page errors: ${result.errors.join(" | ")}`);

    const scroll = result.container
      ? ` scrollTop ${result.container.scrollTop}/${result.container.maxScroll}`
      : " no scroller";
    if (problems.length > 0) {
      failures.push(`${spec.id}: ${problems.join("; ")}`);
      log(`   ✗ ${spec.id}  "${result.label}" ${result.box.top}-${result.box.bottom}${scroll}`);
      for (const problem of problems) log(`       ${problem}`);
    } else {
      log(
        `   ✓ ${spec.id}  "${result.label}" ${result.painted.top}-${result.painted.bottom}` +
          ` inside ${result.safe.top}-${result.safe.bottom}${scroll}`,
      );
    }
  }

  if (failures.length > 0) {
    fail(`the focus ring is not on screen:\n - ${failures.join("\n - ")}`);
  }
  log(`\n3 surfaces, focused and inside the band, done in ${((Date.now() - started) / 1000).toFixed(1)}s`);
} finally {
  await browser?.close().catch(() => {});
  if (server) server.kill("SIGTERM");
}
