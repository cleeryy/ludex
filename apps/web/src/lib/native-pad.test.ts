import { afterEach, describe, expect, it } from "vitest";
import type { PadLike } from "@/lib/gamepad-core";
import {
  NATIVE_PAD_INDEX_BASE,
  applyNativePadFrame,
  connectedPads,
  mergePads,
  nativePadWithheld,
  nativeWindowBlurred,
  nativeWindowLabel,
  resetNativePads,
  setNativeWindowBlurred,
  type NativePad,
} from "@/lib/native-pad";

function browserPad(over: Partial<PadLike> = {}): PadLike {
  return {
    index: 0,
    id: "Browser pad (STANDARD GAMEPAD Vendor: 045e Product: 028e)",
    connected: true,
    mapping: "standard",
    timestamp: 5,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    ...over,
  };
}

function nativePad(over: Partial<NativePad> = {}): NativePad {
  return { index: 0, id: "Native pad", buttons: Array.from({ length: 17 }, () => 0), axes: [0, 0, 0, 0], ...over };
}

function pressed(values: Record<number, number>): number[] {
  const buttons = Array.from({ length: 17 }, () => 0);
  for (const [index, value] of Object.entries(values)) buttons[Number(index)] = value;
  return buttons;
}

afterEach(() => resetNativePads());

describe("mergePads", () => {
  it("is a pass-through without the desktop app", () => {
    const pads = [browserPad()];
    expect(mergePads(pads, null)).toEqual(pads);
    expect(mergePads(pads, [])).toEqual(pads);
  });

  it("adds the d-pad and the triggers a web view did not forward", () => {
    // What WebKitGTK gives for a pad it has no mapping for: A arrives, the
    // d-pad (a hat) and the analog triggers never do.
    const seen = browserPad({ buttons: browserPad().buttons.map((button, index) => (index === 0 ? { pressed: true, value: 1 } : button)) });
    const [merged] = mergePads([seen], [nativePad({ buttons: pressed({ 0: 1, 7: 0.8, 13: 1 }) })]);
    expect(merged?.buttons[0]).toEqual({ pressed: true, value: 1 });
    expect(merged?.buttons[13]).toEqual({ pressed: true, value: 1 });
    expect(merged?.buttons[7]).toEqual({ pressed: true, value: 0.8 });
    expect(merged?.buttons[12]).toEqual({ pressed: false, value: 0 });
    // Identity stays the browser's, so the stored profile and glyphs still match.
    expect(merged?.id).toBe(seen.id);
    expect(merged?.index).toBe(0);
  });

  it("keeps the larger deflection of a stick both sides report", () => {
    const [merged] = mergePads([browserPad({ axes: [0.2, -0.9, 0, 0] })], [nativePad({ axes: [0.6, -0.5, 0, 0.3] })]);
    expect(merged?.axes).toEqual([0.6, -0.9, 0, 0.3]);
  });

  it("trusts the desktop app alone for a pad the browser could not map", () => {
    // A raw layout: button 6 is Back there, not the left trigger.
    const raw = browserPad({ mapping: "", buttons: Array.from({ length: 11 }, (_, index) => ({ pressed: index === 6, value: index === 6 ? 1 : 0 })), axes: [0, 0, -1, 0, 0, -1, 0, 0] });
    const [merged] = mergePads([raw], [nativePad({ buttons: pressed({ 8: 1 }) })]);
    expect(merged?.mapping).toBe("standard");
    expect(merged?.buttons).toHaveLength(17);
    expect(merged?.buttons[6]?.pressed).toBe(false);
    expect(merged?.buttons[8]?.pressed).toBe(true);
    expect(merged?.axes).toEqual([0, 0, 0, 0]);
  });

  it("lists a pad the web view does not report at all", () => {
    const merged = mergePads([], [nativePad({ index: 2, buttons: pressed({ 15: 1 }) })], 42);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ index: NATIVE_PAD_INDEX_BASE + 2, id: "Native pad", mapping: "standard", connected: true, timestamp: 42 });
    expect(merged[0]?.buttons[15]?.pressed).toBe(true);
  });

  it("pairs pads in connection order and keeps the browser's rumble", () => {
    const actuator = { playEffect: () => Promise.resolve() };
    const first = { ...browserPad({ index: 1 }), vibrationActuator: actuator } as PadLike;
    const second = browserPad({ index: 3, id: "Second" });
    const merged = mergePads([second, first], [nativePad({ index: 0, buttons: pressed({ 1: 1 }) })]);
    expect(merged.map((pad) => pad.index)).toEqual([1, 3]);
    expect(merged[0]?.buttons[1]?.pressed).toBe(true);
    expect((merged[0] as unknown as { vibrationActuator?: unknown }).vibrationActuator).toBe(actuator);
    expect(merged[1]).toBe(second);
  });
});

describe("native pad frames", () => {
  it("names the window the page runs in", () => {
    expect(nativeWindowLabel("")).toBe("main");
    expect(nativeWindowLabel("?overlay=1")).toBe("overlay");
  });

  it("only acts on frames addressed to this window", () => {
    applyNativePadFrame({ target: "main", pads: [nativePad({ buttons: pressed({ 12: 1 }) })] }, "main");
    expect(connectedPads()[0]?.buttons[12]?.pressed).toBe(true);
    // The overlay took the pad: this window must see every button released.
    applyNativePadFrame({ target: "overlay", pads: [nativePad({ buttons: pressed({ 12: 1 }) })] }, "main");
    expect(connectedPads()).toEqual([]);
  });

  it("lets the desktop app decide who owns the pad, and falls back to the focus", () => {
    // Nothing said yet: the window's own focus decides.
    expect(nativePadWithheld()).toBe(false);
    setNativeWindowBlurred(true);
    expect(nativePadWithheld()).toBe(true);
    setNativeWindowBlurred(false);

    // The floating overlay took the pad: the main window stands down even
    // though it still looks focused.
    applyNativePadFrame({ target: "overlay", pads: [nativePad()] }, "main");
    expect(nativePadWithheld()).toBe(true);

    // Nobody named (a game is being played): back to the focus.
    applyNativePadFrame({ target: "", pads: [] }, "main");
    expect(nativePadWithheld()).toBe(false);
    setNativeWindowBlurred(true);
    expect(nativePadWithheld()).toBe(true);
  });

  it("keeps the overlay usable when the game never gives the focus away", () => {
    // The overlay window is shown over a game and is not focused.
    setNativeWindowBlurred(true);
    applyNativePadFrame({ target: "overlay", pads: [nativePad({ buttons: pressed({ 13: 1 }) })] }, "overlay");
    expect(nativePadWithheld()).toBe(false);
    expect(connectedPads()[0]?.buttons[13]?.pressed).toBe(true);
    // A late blur report does not take the pad away from it.
    setNativeWindowBlurred(false);
    setNativeWindowBlurred(true);
    expect(connectedPads()[0]?.buttons[13]?.pressed).toBe(true);

    // The overlay closed: the frames go elsewhere and the hidden window is deaf.
    applyNativePadFrame({ target: "", pads: [] }, "overlay");
    expect(nativePadWithheld()).toBe(true);
    expect(connectedPads()).toEqual([]);
  });

  it("drops the native reading when the window loses the system focus", () => {
    applyNativePadFrame({ target: "main", pads: [nativePad({ buttons: pressed({ 0: 1 }) })] }, "main");
    setNativeWindowBlurred(true);
    expect(nativeWindowBlurred()).toBe(true);
    expect(connectedPads()).toEqual([]);
    setNativeWindowBlurred(false);
    expect(nativeWindowBlurred()).toBe(false);
  });
});
