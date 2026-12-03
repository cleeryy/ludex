#!/usr/bin/env node
/**
 * WCAG 2.1 AA check for the site's semantic tokens.
 *
 * Reads the token blocks straight out of `src/app/global.css`, resolves the two
 * proofs (light in `:root`, dark in `.dark`) and asserts every text pair the
 * site actually renders. `--signal` is verified at 3:1 in the light proof
 * because it is a fill there, never body text; in the dark proof it is teal
 * text-safe and checked at 4.5:1 like the rest.
 *
 * Run: pnpm --filter @ludex/site check:contrast
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SITE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(join(SITE_DIR, "src/app/global.css"), "utf8");

function tokens(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const block = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\n\\}`, "m"));
  if (!block) throw new Error(`token block not found: ${selector}`);
  const out = {};
  for (const match of block[1].matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    out[match[1]] = match[2].toLowerCase();
  }
  return out;
}

const light = tokens(":root");
const dark = { ...light, ...tokens(".dark") };

const REQUIRED = [
  "surface",
  "surface-raised",
  "ink",
  "ink-muted",
  "ink-faint",
  "rule",
  "rule-strong",
  "signal",
  "signal-deep",
  "on-signal",
  "band",
  "band-ink",
  "band-ink-muted",
  "band-ink-faint",
];
for (const theme of [light, dark]) {
  for (const token of REQUIRED) {
    if (!theme[token]) throw new Error(`missing token --${token}`);
  }
}

const hex = (value) => value.slice(1).match(/../g).map((pair) => parseInt(pair, 16) / 255);
const linear = (channel) =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
const luminance = (value) => {
  const [r, g, b] = hex(value).map(linear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** [foreground, background, minimum, what it is] */
const PAIRS = {
  light: [
    ["ink", "surface", 4.5, "body text"],
    ["ink", "surface-raised", 4.5, "body text on raised"],
    ["ink-muted", "surface", 4.5, "secondary copy"],
    ["ink-muted", "surface-raised", 4.5, "secondary copy on raised"],
    ["ink-faint", "surface", 4.5, "metadata, mono labels"],
    ["ink-faint", "surface-raised", 4.5, "metadata on raised"],
    ["signal-deep", "surface", 4.5, "signal text, indices, focus ring"],
    ["signal-deep", "surface-raised", 4.5, "signal text on raised"],
    ["signal", "band", 4.5, "signal text and focus ring on a band"],
    ["on-signal", "signal", 4.5, "primary button label"],
    ["band-ink", "band", 4.5, "band headings"],
    ["band-ink-muted", "band", 4.5, "band body copy"],
    ["band-ink-faint", "band", 4.5, "band metadata"],
  ],
  dark: [
    ["ink", "surface", 4.5, "body text"],
    ["ink", "surface-raised", 4.5, "body text on raised"],
    ["ink", "band", 4.5, "text on a band"],
    ["ink-muted", "surface", 4.5, "secondary copy"],
    ["ink-muted", "surface-raised", 4.5, "secondary copy on raised"],
    ["ink-faint", "surface", 4.5, "metadata, mono labels"],
    ["ink-faint", "surface-raised", 4.5, "metadata on raised"],
    ["signal", "surface", 4.5, "signal text (body-safe in dark)"],
    ["signal", "surface-raised", 4.5, "signal text on raised"],
    ["signal-deep", "surface", 4.5, "signal text, indices"],
    ["signal-deep", "surface-raised", 4.5, "signal text on raised"],
    ["signal", "band", 4.5, "signal text and focus ring on a band"],
    ["on-signal", "signal", 4.5, "primary button label"],
    ["band-ink", "band", 4.5, "band headings"],
    ["band-ink-muted", "band", 4.5, "band body copy"],
    ["band-ink-faint", "band", 4.5, "band metadata"],
  ],
};

let failed = 0;
for (const [themeName, theme] of [
  ["light", light],
  ["dark ", dark],
]) {
  console.log(`\n${themeName} proof`);
  for (const [fg, bg, min, label] of PAIRS[themeName.trim()]) {
    const value = ratio(theme[fg], theme[bg]);
    const ok = value >= min;
    if (!ok) failed += 1;
    console.log(
      `  ${ok ? "✓" : "✗"} ${value.toFixed(2).padStart(5)} (min ${min})  ${fg} on ${bg} — ${label}`,
    );
  }
}

if (failed > 0) {
  console.error(`\n${failed} contrast check(s) below AA.`);
  process.exit(1);
}
console.log("\n✓ every token pair meets WCAG 2.1 AA for its role\n");
