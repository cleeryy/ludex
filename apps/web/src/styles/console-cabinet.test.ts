import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { COMMAND_ITEMS, systemMenuItems } from "../components/console/system-menu";

/* --------------------------------------------------------------------------
   Cabinet anti-slop (#268).

   Every rule that matters is a test, because a rule without one is gone in three
   releases. These assertions cover the kill list across the whole console tree —
   the shared components, the `/console` shell, its surfaces and its gates: no
   Soft preset or pastel accents, no six-tile grid or decorative indexes, no
   layout picker, no uppercase mono words, no second focus ring, one legend,
   no permanent navigation bar, no toasts and no outside icon set inside the
   console chrome.
   -------------------------------------------------------------------------- */

const srcRoot = new URL("..", import.meta.url).pathname;
const consoleDir = path.join(srcRoot, "components", "console");

function tree(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return tree(full);
    // Tests are not product code: the toast-boundary test imports the desktop
    // provider on purpose, to prove it cannot paint inside Console.
    if (/\.test\.(ts|tsx)$/.test(entry.name)) return [];
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

// M7: everything Big Picture is under components/console now; tree() recurses.
const consoleSources = tree(consoleDir);
const componentTsx = consoleSources.filter((file) => file.endsWith(".tsx"));
// M7: the shell's JSX lives in console-shell.tsx; its orchestration closure
// (footer conditions, notice host) lives in use-console-shell-model.tsx.
const shell = [
  fs.readFileSync(path.join(consoleDir, "shell", "console-shell.tsx"), "utf8"),
  fs.readFileSync(path.join(consoleDir, "shell", "use-console-shell-model.tsx"), "utf8"),
].join("\n");
const css = fs.readFileSync(path.join(srcRoot, "styles", "index.css"), "utf8");

function code(file: string): string {
  return fs
    .readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

function offenders(rule: (source: string) => boolean): string[] {
  return consoleSources.filter((file) => rule(code(file))).map((file) => path.relative(srcRoot, file));
}

describe("the kill list", () => {
  it("has no Soft preset, no curated pastel accent and no appearance branch", () => {
    expect(fs.existsSync(path.join(srcRoot, "theme", "console-appearance.ts"))).toBe(false);
    expect(fs.existsSync(path.join(consoleDir, "use-console-appearance.ts"))).toBe(false);
    for (const file of consoleSources) {
      const source = code(file);
      expect(source).not.toMatch(/CONSOLE_PRESETS|CONSOLE_ACCENT_IDS|data-console-appearance/);
      expect(source).not.toMatch(/"soft"\s*\|\s*"studio"|preset:\s*"soft"/);
      for (const pastel of ["coral", "mint", "sky", "lilac", "sun"]) {
        // A pastel hex or a curated accent id is slop; the words themselves may
        // appear in a comment about their removal.
        expect(source).not.toMatch(new RegExp(`#ffc2b8|#93e3b6|#a6d2ff|#dccbff|${pastel}:\\s*\\{`));
      }
    }
    expect(css).not.toContain("data-console-appearance");
    expect(css).not.toMatch(/coral|mint|lilac/);
  });

  it("keeps global destinations in the system menu, not a permanent nav bar", () => {
    expect(COMMAND_ITEMS.map((item) => item.id)).toEqual([
      "home",
      "library",
      "settings",
      "search",
      "downloads",
      "notifications",
      "collections",
      "diagnostics",
      "exit",
    ]);
    // A running game is injected at the top of the menu, Big Picture style.
    const withGame = systemMenuItems("Hades");
    expect(withGame).toHaveLength(COMMAND_ITEMS.length + 1);
    expect(withGame[0]?.id).toBe("running");
    expect(systemMenuItems(null)).toHaveLength(COMMAND_ITEMS.length);
    // The shell draws no band and no own nav list: the menu is the only map.
    expect(shell).not.toContain("HomeBand");
    expect(shell).not.toContain("data-bp-band-item");
    expect(offenders((source) => /grid-cols-6|lg:grid-cols-6/.test(source))).toEqual([]);
  });

  it("has no decorative index", () => {
    expect(offenders((source) => /padStart\(2,\s*"0"\)/.test(source))).toEqual([]);
    expect(offenders((source) => /String\(index \+ 1\)/.test(source))).toEqual([]);
  });

  it("has no layout picker", () => {
    for (const retired of [
      "layout-switcher",
      "layout-preview",
      "layout-panel",
      "layout-dock",
      "layout-hero",
      "layout-spotlight",
    ]) {
      expect(fs.existsSync(path.join(consoleDir, `${retired}.tsx`))).toBe(false);
    }
    expect(shell).not.toMatch(/LayoutPicker|pickerOpen|openPicker/);
    expect(fs.readFileSync(path.join(consoleDir, "surfaces", "console-dialogs.tsx"), "utf8")).not.toContain(
      "LayoutPicker",
    );
  });

  it("uses no uppercase mono words", () => {
    expect(offenders((source) => /uppercase/.test(source))).toEqual([]);
  });

  it("keeps mono for numerals and units, not for labels", () => {
    const offendersList = componentTsx.filter((file) => {
      const lines = code(file).split("\n");
      return lines.some((line) => /font-mono/.test(line) && !/\bnum\b|text-bp|%"|\$\{|title=/.test(line));
    });
    expect(offendersList.map((file) => path.relative(srcRoot, file))).toEqual([]);
  });

  it("never goes below the 24u type floor", () => {
    expect(offenders((source) => /text-bp-micro|text-\[\d+(?:\.\d+)?px\]|text-\[clamp\(/.test(source))).toEqual(
      [],
    );
  });

  it("draws one ring per object and no second ring", () => {
    expect(offenders((source) => /ring-2\b|role="button"/.test(source))).toEqual([]);
    expect(offenders((source) => /data-bp-zone-underline/.test(source))).toEqual([]);
    // M2.1: the FocusRing component is retired; the focused object draws the
    // one ring from `data-focused`, and nothing renders a second span for it.
    const ringUsers = componentTsx.filter((file) => code(file).includes("<FocusRing"));
    expect(ringUsers).toEqual([]);
    expect(css).toContain('[data-focused="true"]');
    expect(css).toContain("border: var(--bp-ring-width) solid var(--bp-ring-color)");
    // One token set, defined once on the console root and read everywhere.
    expect(css).toContain("--bp-ring-width:");
    expect(css).toContain("--bp-ring-color:");
    expect(css).not.toContain("[data-bp-bracket");
    expect(css).not.toContain("[data-bp-rim");
  });

  it("keeps one legend: the footer hides while a sheet or the plate is up", () => {
    // Sheets own their own strip; the shell's bottom row is the legend.
    const strips = componentTsx.filter((file) => code(file).includes("<HintStrip"));
    expect(strips.map((file) => path.basename(file)).sort()).toEqual(["overlays.tsx"]);
    expect(shell).toContain("const footerVisible = !overlay && !pendingPower && !launchPlate;");
    expect(shell).toContain("{footerVisible && (");
    const parts = fs.readFileSync(path.join(consoleDir, "parts.tsx"), "utf8");
    expect(parts).toContain("hintsFor(context");
    expect(parts).toContain(".slice(0, 3)");
    // The legend states actions only: no pad family, no profile, no version.
    expect(parts).not.toContain("profileName");
    expect(parts).not.toContain("Keyboard and mouse");
  });

  it("has no toast inside Console", () => {
    expect(offenders((source) => /useToast|from "@\/state\/toasts"/.test(source))).toEqual([]);
    expect(shell).toContain("useConsoleNotice()");
  });

  it("uses the drawn glyph set, not an outside icon library", () => {
    expect(offenders((source) => /from "lucide-react"/.test(source))).toEqual([]);
    const glyphs = fs.readFileSync(path.join(consoleDir, "glyphs.tsx"), "utf8");
    expect(glyphs).toContain("strokeWidth={2}");
  });

  it("keeps one blurred wallpaper layer and no per-panel glass", () => {
    expect(css).not.toContain("bp-glass-tile");
    expect(css).not.toContain(".bp-home");
    expect(css).toContain(".bp-backdrop-art");
    expect(css).toContain("--bp-wall-opacity: 0.4;");
  });

  it("keeps the wordmark out of the bar and the monogram in", () => {
    const bar = fs.readFileSync(path.join(consoleDir, "system-bar.tsx"), "utf8");
    expect(bar).not.toContain("<Wordmark");
    expect(bar).toContain("<Monogram");
    expect(bar).not.toMatch(/tracking-\[0\.18em\]/);
  });

  it("keeps the stage composition: stage and rail, no chip row, no KPI grid", () => {
    // M7: layout-shelf was dead after M3; the live composition is stage/.
    const stage = fs.readFileSync(path.join(consoleDir, "stage", "Stage.tsx"), "utf8");
    const rail = fs.readFileSync(path.join(consoleDir, "stage", "Rail.tsx"), "utf8");
    expect(stage).toContain("bp-stage");
    expect(rail).toContain("bp-stage-rail");
    expect(stage).not.toContain("ShelfChips");
    expect(rail).not.toContain("ShelfChips");
    expect(fs.existsSync(path.join(consoleDir, "stage", "home-row.tsx"))).toBe(false);
  });

  it("never escapes to desktop dialogs or desktop routes from Console", () => {
    expect(offenders((source) => /InstallDialog|from "@\/components\/game\/install-dialog"/.test(source))).toEqual([]);
    expect(
      offenders((source) =>
        /navigate\(\s*["'`]\/(?:downloads|collections\/|remote|game\/)/.test(source),
      ),
    ).toEqual([]);
  });
});
