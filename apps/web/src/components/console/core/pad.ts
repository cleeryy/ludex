import type { ActionSource, GamepadAction } from "@/lib/gamepad";
import type { PadFamily } from "@/lib/controller-identity";
import { isMenuSource, isPageSource } from "@/lib/console/controller";
import type { Direction } from "./spatial";

/**
 * One vocabulary for every input device.
 *
 * The stored controller profile speaks ten logical actions; the Console needs
 * to tell a bumper from a trigger and X from Start, so the physical source
 * refines the action into a `PadKey`. The keyboard produces the same keys,
 * which is what keeps the two input paths a mirror of each other.
 */
export type PadKey = "a" | "b" | "x" | "y" | "lb" | "rb" | "lt" | "rt" | "start";
export type ConsoleInput = { kind: "move"; direction: Direction } | { kind: "key"; key: PadKey };

export function inputForAction(action: GamepadAction, source: ActionSource | null): ConsoleInput {
  switch (action) {
    case "left":
    case "right":
    case "up":
    case "down":
      return { kind: "move", direction: action };
    case "confirm":
      return { kind: "key", key: "a" };
    case "back":
      return { kind: "key", key: "b" };
    case "menu":
      return { kind: "key", key: isMenuSource(source) ? "start" : "x" };
    case "downloads":
      return { kind: "key", key: "y" };
    case "prevTab":
      return { kind: "key", key: isPageSource(source) ? "lt" : "lb" };
    case "nextTab":
      return { kind: "key", key: isPageSource(source) ? "rt" : "rb" };
  }
}

/**
 * The key a press stands for on a given surface.
 *
 * The triggers page a list where there is one (the Library grid, a queue). A
 * surface that says nothing about them would leave both triggers dead, which
 * reads as a broken pad: there they act as the bumpers next to them. A surface
 * that names either trigger, even to switch it off for the focused row, keeps
 * them for itself.
 */
export function keyOnSurface(key: PadKey, shortcuts: Partial<Record<PadKey, unknown>> | null | undefined): PadKey {
  if (key !== "lt" && key !== "rt") return key;
  if (shortcuts && ("lt" in shortcuts || "rt" in shortcuts)) return key;
  return key === "lt" ? "lb" : "rb";
}

const KEYBOARD: Record<string, ConsoleInput> = {
  ArrowLeft: { kind: "move", direction: "left" },
  ArrowRight: { kind: "move", direction: "right" },
  ArrowUp: { kind: "move", direction: "up" },
  ArrowDown: { kind: "move", direction: "down" },
  Enter: { kind: "key", key: "a" },
  " ": { kind: "key", key: "a" },
  Escape: { kind: "key", key: "b" },
  Backspace: { kind: "key", key: "b" },
  x: { kind: "key", key: "x" },
  y: { kind: "key", key: "y" },
  q: { kind: "key", key: "lb" },
  e: { kind: "key", key: "rb" },
  PageUp: { kind: "key", key: "lt" },
  PageDown: { kind: "key", key: "rt" },
  Tab: { kind: "key", key: "start" },
  F1: { kind: "key", key: "start" },
};

/** Keys that still drive the Console while a text field has DOM focus. */
const KEYS_IN_TEXT = new Set(["ArrowUp", "ArrowDown", "Enter", "Escape", "Tab", "PageUp", "PageDown", "F1"]);

export function isTextTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) {
    return !["button", "checkbox", "radio", "range", "submit"].includes(target.type);
  }
  return false;
}

/** The Console input a key press means, or `null` when the key is not ours. */
export function inputForKey(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "target">): ConsoleInput | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (isTextTarget(event.target) && !KEYS_IN_TEXT.has(key)) return null;
  return KEYBOARD[key] ?? null;
}

type LabelSet = Record<PadKey, string>;

const XBOX: LabelSet = { a: "A", b: "B", x: "X", y: "Y", lb: "LB", rb: "RB", lt: "LT", rt: "RT", start: "☰" };
const LABELS: Record<PadFamily, LabelSet> = {
  xbox: XBOX,
  generic: XBOX,
  steamdeck: { ...XBOX, lb: "L1", rb: "R1", lt: "L2", rt: "R2" },
  dualsense: { a: "✕", b: "○", x: "□", y: "△", lb: "L1", rb: "R1", lt: "L2", rt: "R2", start: "☰" },
  switch: { a: "A", b: "B", x: "Y", y: "X", lb: "L", rb: "R", lt: "ZL", rt: "ZR", start: "+" },
  numbers: { a: "1", b: "2", x: "3", y: "4", lb: "5", rb: "6", lt: "7", rt: "8", start: "10" },
};
const KEYBOARD_LABELS: LabelSet = {
  a: "Enter",
  b: "Esc",
  x: "X",
  y: "Y",
  lb: "Q",
  rb: "E",
  lt: "PgUp",
  rt: "PgDn",
  start: "Tab",
};

/** The text drawn inside a button glyph for this device. */
export function padKeyLabel(key: PadKey, family: PadFamily | "keyboard"): string {
  return family === "keyboard" ? KEYBOARD_LABELS[key] : LABELS[family][key];
}

/** Face buttons are drawn round, everything else as a capsule. */
export function padKeyShape(key: PadKey, family: PadFamily | "keyboard"): "round" | "pill" {
  if (family === "keyboard") return "pill";
  return key === "a" || key === "b" || key === "x" || key === "y" ? "round" : "pill";
}
