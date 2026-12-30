import type { PadButtonLike, PadLike } from "@/lib/gamepad-core";
import { native } from "@/lib/native";

/**
 * The desktop app's own view of the controllers.
 *
 * A web view does not always hand a pad over whole. WebKitGTK only forwards
 * the buttons and axes it can name: on a pad the system has no mapping for,
 * the sticks and the face buttons arrive while the d-pad (a hat) and the
 * analog triggers never do. The floating overlay is worse off: its window may
 * never get the focus a web view needs before it reports a pad at all.
 *
 * The desktop app therefore reads the controllers itself and sends their
 * state in the standard layout. This module keeps the latest state and lays
 * it over what the browser reports. The two are levels, not events: a button
 * both sides see is still one button, so nothing is ever pressed twice.
 *
 * In a browser tab none of this exists and every function is a pass-through.
 */

/** One controller as the desktop app reports it, in the standard layout. */
export interface NativePad {
  index: number;
  id: string;
  /** 17 values in 0..1, in the W3C standard order. */
  buttons: readonly number[];
  /** Left stick X/Y, right stick X/Y, in -1..1 with up and left negative. */
  axes: readonly number[];
}

export interface NativePadFrame {
  /** The window this frame is for: only that window may act on it. */
  target: string;
  pads: readonly NativePad[];
}

/** Indices at or above this belong to pads the browser does not report. */
export const NATIVE_PAD_INDEX_BASE = 100;
const PRESS_THRESHOLD = 0.5;

function nativeButtons(pad: NativePad): PadButtonLike[] {
  return pad.buttons.map((raw) => {
    const value = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0;
    return { pressed: value >= PRESS_THRESHOLD, value };
  });
}

function syntheticPad(pad: NativePad, timestamp: number): PadLike {
  return {
    index: NATIVE_PAD_INDEX_BASE + pad.index,
    id: pad.id,
    connected: true,
    mapping: "standard",
    timestamp,
    axes: Array.from(pad.axes),
    buttons: nativeButtons(pad),
  };
}

/** The browser's pad with the desktop app's reading laid over it. */
function overlaid(browser: PadLike, pad: NativePad, timestamp: number): PadLike {
  const fromNative = nativeButtons(pad);
  // A pad the browser could not map speaks its own layout; mixing it with the
  // standard one would press the wrong buttons, so the native reading wins.
  const standard = browser.mapping === "standard";
  const buttonCount = standard ? Math.max(browser.buttons.length, fromNative.length) : fromNative.length;
  const buttons: PadButtonLike[] = [];
  for (let index = 0; index < buttonCount; index += 1) {
    const seen = standard ? browser.buttons[index] : undefined;
    const sent = fromNative[index];
    buttons.push({
      pressed: Boolean(seen?.pressed) || Boolean(sent?.pressed),
      value: Math.max(seen?.value ?? 0, sent?.value ?? 0),
    });
  }
  const axisCount = standard ? Math.max(browser.axes.length, pad.axes.length) : pad.axes.length;
  const axes: number[] = [];
  for (let index = 0; index < axisCount; index += 1) {
    const seen = standard ? (browser.axes[index] ?? 0) : 0;
    const sent = pad.axes[index] ?? 0;
    axes.push(Math.abs(sent) > Math.abs(seen) ? sent : seen);
  }
  const merged: PadLike & { vibrationActuator?: unknown } = {
    index: browser.index,
    id: browser.id,
    connected: true,
    mapping: "standard",
    timestamp: Math.max(browser.timestamp, timestamp),
    axes,
    buttons,
  };
  // Rumble still goes through the browser's pad.
  const actuator = (browser as unknown as { vibrationActuator?: unknown }).vibrationActuator;
  if (actuator) merged.vibrationActuator = actuator;
  return merged;
}

/**
 * Lays the desktop app's pads over the browser's, pairing them in connection
 * order. A pad only one side knows is kept as that side reports it.
 */
export function mergePads(
  browser: readonly PadLike[],
  nativePads: readonly NativePad[] | null | undefined,
  timestamp = 0,
): PadLike[] {
  if (!nativePads || nativePads.length === 0) return [...browser];
  const seen = [...browser].sort((left, right) => left.index - right.index);
  const sent = [...nativePads].sort((left, right) => left.index - right.index);
  const merged: PadLike[] = [];
  const count = Math.max(seen.length, sent.length);
  for (let position = 0; position < count; position += 1) {
    const browserPad = seen[position];
    const nativePad = sent[position];
    if (browserPad && nativePad) merged.push(overlaid(browserPad, nativePad, timestamp));
    else if (browserPad) merged.push(browserPad);
    else if (nativePad) merged.push(syntheticPad(nativePad, timestamp));
  }
  return merged;
}

/* ---------------------------------- state --------------------------------- */

let latest: readonly NativePad[] | null = null;
let latestAt = 0;
/** The window the desktop app last addressed; null until it says anything. */
let feedTarget: string | null = null;
let windowLabel: string | null = null;
let windowBlurred = false;
let started = false;
const listeners = new Set<() => void>();

/** The label of the window this page runs in, as the desktop app names it. */
export function nativeWindowLabel(search?: string): "main" | "overlay" {
  const query = search ?? (typeof window === "undefined" ? "" : window.location.search);
  return new URLSearchParams(query).get("overlay") === "1" ? "overlay" : "main";
}

/** Applies one frame from the desktop app. Exported for tests. */
export function applyNativePadFrame(frame: NativePadFrame, label = nativeWindowLabel()): void {
  feedTarget = frame.target;
  windowLabel = label;
  // A frame for another window means this one lost the pad: release everything.
  latest = frame.target === label && frame.pads.length > 0 ? frame.pads : null;
  latestAt = typeof performance === "undefined" ? 0 : performance.now();
  for (const listener of listeners) listener();
}

/** Records that this window lost or regained the system focus. Exported for tests. */
export function setNativeWindowBlurred(blurred: boolean): void {
  if (windowBlurred === blurred) return;
  windowBlurred = blurred;
  // What was read while focused is no longer ours. The exception is the
  // floating overlay while the desktop app addresses it: it is drawn over a
  // game and may never be focused at all.
  const addressedOverlay = windowLabel === "overlay" && feedTarget === "overlay";
  if (blurred && !addressedOverlay) latest = null;
  for (const listener of listeners) listener();
}

/**
 * True while another window (a game, the floating overlay) has the system
 * focus. Always false in a browser tab.
 */
export function nativeWindowBlurred(): boolean {
  return windowBlurred;
}

/**
 * True while the pad belongs to another window, so this one must not navigate.
 *
 * The desktop app names the one window that may act on the pad. When it names
 * this window, the pad is ours whatever the focus says: the floating overlay
 * is drawn over a game that may never give the focus away. When it names
 * another window, the pad is not ours even if this one still looks focused.
 * When it names nobody, or has not spoken at all, the window's own focus
 * decides, so a missed report can never leave the pad dead.
 *
 * Always false in a browser tab, where the browser already withholds the pad.
 */
export function nativePadWithheld(): boolean {
  if (feedTarget !== null && feedTarget !== "") return feedTarget !== windowLabel;
  return windowBlurred;
}

/** Calls `listener` whenever the native pads or the window focus change. */
export function subscribeNativePads(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Starts following the desktop app. Idempotent; a no-op in a browser. */
export function startNativePads(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  void native.onNativePadState((frame) => applyNativePadFrame(frame)).catch(() => undefined);
  void native
    .onWindowFocusChanged((focused) => setNativeWindowBlurred(!focused))
    .catch(() => undefined);
  // A focus report that never comes back must not leave the pad dead: any
  // real interaction with this window proves it has the focus again.
  const regained = () => setNativeWindowBlurred(false);
  window.addEventListener("focus", regained);
  window.addEventListener("pointerdown", regained);
  window.addEventListener("keydown", regained);
}

function browserPads(): PadLike[] {
  if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return [];
  try {
    return Array.from(navigator.getGamepads() ?? []).filter((pad): pad is Gamepad => Boolean(pad && pad.connected));
  } catch {
    // Some web views throw in an insecure context; that is "no pad".
    return [];
  }
}

/** Every connected pad, with the desktop app's reading laid over the browser's. */
export function connectedPads(): PadLike[] {
  return mergePads(browserPads(), latest, latestAt);
}

/** Test hook: forget everything the desktop app said. */
export function resetNativePads(): void {
  latest = null;
  feedTarget = null;
  windowLabel = null;
  latestAt = 0;
  windowBlurred = false;
}
