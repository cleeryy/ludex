// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { inputForAction, inputForKey, keyOnSurface, padKeyLabel, padKeyShape } from "./pad";

const button = (index: number) => ({ kind: "button" as const, index });

describe("pad vocabulary", () => {
  it("maps the ten logical actions onto console inputs", () => {
    expect(inputForAction("left", null)).toEqual({ kind: "move", direction: "left" });
    expect(inputForAction("confirm", button(0))).toEqual({ kind: "key", key: "a" });
    expect(inputForAction("back", button(1))).toEqual({ kind: "key", key: "b" });
    expect(inputForAction("downloads", button(3))).toEqual({ kind: "key", key: "y" });
  });

  it("tells X from Start and a bumper from a trigger by the physical source", () => {
    expect(inputForAction("menu", button(2))).toEqual({ kind: "key", key: "x" });
    expect(inputForAction("menu", button(9))).toEqual({ kind: "key", key: "start" });
    expect(inputForAction("menu", button(16))).toEqual({ kind: "key", key: "start" });
    expect(inputForAction("prevTab", button(4))).toEqual({ kind: "key", key: "lb" });
    expect(inputForAction("prevTab", button(6))).toEqual({ kind: "key", key: "lt" });
    expect(inputForAction("nextTab", button(5))).toEqual({ kind: "key", key: "rb" });
    expect(inputForAction("nextTab", button(7))).toEqual({ kind: "key", key: "rt" });
  });

  it("never leaves the triggers dead: they page a list, or act as the bumpers", () => {
    // A surface that says nothing about the triggers (Home, a game page).
    expect(keyOnSurface("lt", undefined)).toBe("lb");
    expect(keyOnSurface("rt", {})).toBe("rb");
    expect(keyOnSurface("rt", { x: { run: () => undefined } })).toBe("rb");
    // A surface that pages with them keeps them.
    expect(keyOnSurface("rt", { lt: { run: () => undefined }, rt: { run: () => undefined } })).toBe("rt");
    // So does one that switched them off for the focused row: a queue whose
    // first job cannot move up must not change tab on LT.
    expect(keyOnSurface("lt", { lt: null, rt: { run: () => undefined } })).toBe("lt");
    // Every other key is itself.
    for (const key of ["a", "b", "x", "y", "lb", "rb", "start"] as const) expect(keyOnSurface(key, undefined)).toBe(key);
  });

  it("mirrors the pad on the keyboard", () => {
    const key = (value: string, target: EventTarget | null = null) =>
      inputForKey({ key: value, ctrlKey: false, metaKey: false, altKey: false, target });
    expect(key("ArrowDown")).toEqual({ kind: "move", direction: "down" });
    expect(key("Enter")).toEqual({ kind: "key", key: "a" });
    expect(key("Escape")).toEqual({ kind: "key", key: "b" });
    expect(key("Q")).toEqual({ kind: "key", key: "lb" });
    expect(key("e")).toEqual({ kind: "key", key: "rb" });
    expect(key("PageDown")).toEqual({ kind: "key", key: "rt" });
    expect(key("Tab")).toEqual({ kind: "key", key: "start" });
    expect(key("k")).toBeNull();
  });

  it("leaves shortcuts alone", () => {
    expect(inputForKey({ key: "x", ctrlKey: true, metaKey: false, altKey: false, target: null })).toBeNull();
  });

  it("names the buttons of the pad in the player's hands", () => {
    expect(padKeyLabel("a", "xbox")).toBe("A");
    expect(padKeyLabel("a", "dualsense")).toBe("✕");
    expect(padKeyLabel("rb", "dualsense")).toBe("R1");
    expect(padKeyLabel("lt", "switch")).toBe("ZL");
    expect(padKeyLabel("b", "keyboard")).toBe("Esc");
    expect(padKeyShape("a", "xbox")).toBe("round");
    expect(padKeyShape("lb", "xbox")).toBe("pill");
    expect(padKeyShape("a", "keyboard")).toBe("pill");
  });
});
