// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  RING_ALLOWANCE,
  revealDelta,
  revealFocus,
  scrollContainersOf,
  scrollPaddingOf,
} from "@/components/console/input/focus-scroll";

/**
 * Keeping the ring on screen (console audit 2026-12, finding 1).
 *
 * The arithmetic is tested without a layout engine (jsdom reports every box as
 * 0x0); the DOM half is tested against a hand-built scroll container whose
 * geometry is stubbed. The numbers come from the 1280x720 audit: a Settings
 * row at 739..824 inside a scroller that ends at 570.
 */

const VIEWPORT = { top: 0, bottom: 720, left: 0, right: 1280 };

function visible(top: number, bottom: number, left = 100, right = 900) {
  return { top, bottom, left, right };
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("revealDelta", () => {
  it("leaves a box that is already inside alone", () => {
    expect(revealDelta(visible(200, 280), VIEWPORT)).toBeNull();
  });

  it("scrolls a box back that sits above the viewport", () => {
    expect(revealDelta(visible(-40, 40), VIEWPORT)).toEqual({ x: 0, y: -40 });
  });

  it("scrolls forward when the box hangs below the clip edge", () => {
    // The audit's Settings row: 739..824 against a footer at 720.
    expect(revealDelta(visible(739, 824), VIEWPORT)).toEqual({ x: 0, y: 104 });
  });

  it("reserves the padding on both edges", () => {
    const padding = { top: 20, bottom: 24 };
    expect(revealDelta(visible(10, 60), VIEWPORT, padding)).toEqual({ x: 0, y: -10 });
    expect(revealDelta(visible(660, 700), VIEWPORT, padding)).toEqual({ x: 0, y: 4 });
  });

  it("aligns the top of a box taller than its band", () => {
    // A row cannot be made to fit; its first line is the part that must read.
    expect(revealDelta(visible(-100, 800), VIEWPORT, { top: 36, bottom: 36 })).toEqual({
      x: 0,
      y: -136,
    });
  });

  it("moves horizontally for a rail", () => {
    expect(revealDelta(visible(100, 200, -80, 40), { ...VIEWPORT, left: 64, right: 1216 })).toEqual({
      x: -144,
      y: 0,
    });
  });

  it("ignores sub-pixel noise so a settled row is not rewritten", () => {
    expect(revealDelta(visible(0.2, 280.2), VIEWPORT)).toBeNull();
  });
});

describe("scrollPaddingOf", () => {
  it("reads the four edges and resolves auto to zero", () => {
    expect(
      scrollPaddingOf({
        scrollPaddingTop: "12px",
        scrollPaddingBottom: "auto",
        scrollPaddingLeft: "0px",
        scrollPaddingRight: "",
      }),
    ).toEqual({ top: 12, bottom: 0, left: 0, right: 0 });
  });
});

/** Give an element the layout jsdom refuses to compute. */
function layout(
  element: HTMLElement,
  rect: { top: number; bottom: number; left?: number; right?: number },
  size: { height: number; scrollHeight: number; width?: number; scrollWidth?: number },
) {
  const left = rect.left ?? 0;
  const right = rect.right ?? 1280;
  element.getBoundingClientRect = () =>
    ({
      top: rect.top,
      bottom: rect.bottom,
      left,
      right,
      width: right - left,
      height: rect.bottom - rect.top,
      x: left,
      y: rect.top,
      toJSON: () => ({}),
    }) as DOMRect;
  Object.defineProperty(element, "clientHeight", { value: size.height, configurable: true });
  Object.defineProperty(element, "scrollHeight", { value: size.scrollHeight, configurable: true });
  Object.defineProperty(element, "clientWidth", { value: size.width ?? 1280, configurable: true });
  Object.defineProperty(element, "scrollWidth", { value: size.scrollWidth ?? 1280, configurable: true });
}

function scroller(overflowY = "auto"): HTMLDivElement {
  const element = document.createElement("div");
  element.style.overflowY = overflowY;
  document.body.appendChild(element);
  return element;
}

function row(parent: HTMLElement, rect: { top: number; bottom: number }): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = "Test pulse";
  parent.appendChild(element);
  layout(
    element,
    { left: 100, right: 900, ...rect },
    { height: rect.bottom - rect.top, scrollHeight: rect.bottom - rect.top },
  );
  return element;
}

describe("scrollContainersOf", () => {
  it("lists an overflowing auto scroller and skips a hidden one", () => {
    const hidden = scroller("hidden");
    layout(hidden, { top: 0, bottom: 400 }, { height: 400, scrollHeight: 900 });
    const auto = scroller();
    layout(auto, { top: 0, bottom: 400 }, { height: 400, scrollHeight: 900 });
    hidden.appendChild(auto);
    const target = row(auto, { top: 120, bottom: 200 });

    expect(scrollContainersOf(target)).toEqual([auto]);
  });
});

describe("revealFocus", () => {
  it("scrolls the row into its container, ring allowance included", () => {
    const container = scroller();
    layout(container, { top: 206, bottom: 570 }, { height: 364, scrollHeight: 626 });
    const target = row(container, { top: 739, bottom: 824 });

    expect(revealFocus(target)).toBe(true);
    // bottom 824 against a clip edge at 570 minus the 6 px ring allowance.
    expect(container.scrollTop).toBe(824 - (570 - RING_ALLOWANCE));
  });

  it("does nothing when the row is already painted", () => {
    const container = scroller();
    layout(container, { top: 0, bottom: 400 }, { height: 400, scrollHeight: 900 });
    const target = row(container, { top: 100, bottom: 180 });
    container.scrollTop = 0;

    expect(revealFocus(target)).toBe(false);
    expect(container.scrollTop).toBe(0);
  });

  it("prefers the browser's nearest-edge scroll", () => {
    const container = scroller();
    layout(container, { top: 0, bottom: 400 }, { height: 400, scrollHeight: 900 });
    const target = row(container, { top: 100, bottom: 180 });
    const spy = vi.fn();
    target.scrollIntoView = spy;

    revealFocus(target);
    expect(spy).toHaveBeenCalledWith({ block: "nearest", inline: "nearest", behavior: "auto" });
  });

  it("refuses a detached node", () => {
    const target = document.createElement("button");
    expect(revealFocus(target)).toBe(false);
  });
});
