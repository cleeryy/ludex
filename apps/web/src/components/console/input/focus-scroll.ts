/**
 * Keeping the focus ring on screen (console audit 2026-12, finding 1).
 *
 * The audit (`docs/console/AUDIT-2026-12.md`) measured the ring leaving the
 * screen at 1280x720: the Quick actions sheet clipped its last row, Settings
 * put "Test pulse" under its footer, and the Game page never scrolled at all.
 * DOM focus moved with `preventScroll`, and nothing ever asked the scroller to
 * follow the ring.
 *
 * This module owns that one question — "is the focused box inside the box that
 * paints it?" — for every console surface. It is deliberately DOM-only and
 * geometry-only: no React, no surface knowledge, no animation. `revealDelta`
 * is pure arithmetic so the numbers can be tested without a layout engine;
 * `revealFocus` applies them to the real scroll containers.
 *
 * The browser's own `scrollIntoView({ block: "nearest" })` is tried first: it
 * honours CSS `scroll-padding` and never moves a box that is already visible.
 * The corrective pass repeats the same arithmetic by hand, because jsdom has no
 * `scrollIntoView`, and because a browser can decline to scroll a container
 * whose padding box has no room left.
 */

/** A rect in viewport coordinates (the shape `getBoundingClientRect` returns). */
export interface FocusBox {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** Space reserved inside a scroll container, in px. */
export interface ScrollPadding {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}

export interface ScrollDelta {
  /** Horizontal scroll to apply, in px. Negative moves content left. */
  x: number;
  /** Vertical scroll to apply, in px. Negative moves content up. */
  y: number;
}

/**
 * The gamepad ring is drawn outside the row (2 px outline + 2 px offset), so a
 * row aligned exactly on the clip edge would have its ring cut. Reserve a few
 * pixels on every edge; the number is a ring allowance, not a layout value.
 */
export const RING_ALLOWANCE = 6;

/** Overflow values that the browser actually scrolls under the player's press. */
const SCROLLABLE_OVERFLOW = new Set(["auto", "scroll", "overlay"]);

function px(value: string | undefined | null): number {
  if (!value) return 0;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * How far `box` must travel to sit inside `viewport`, after reserving `padding`
 * on each edge. `null` means it is already visible and nothing may move.
 *
 * A box taller than the band cannot fit; it is aligned on its top edge so the
 * first line stays readable, which is what a row larger than its scroller
 * (a 4K row on a 720p window) needs.
 */
export function revealDelta(
  box: FocusBox,
  viewport: FocusBox,
  padding: ScrollPadding = {},
): ScrollDelta | null {
  const top = viewport.top + (padding.top ?? 0);
  const bottom = viewport.bottom - (padding.bottom ?? 0);
  const left = viewport.left + (padding.left ?? 0);
  const right = viewport.right - (padding.right ?? 0);

  let y = 0;
  const height = box.bottom - box.top;
  if (height >= bottom - top) {
    y = box.top - top;
  } else if (box.top < top) {
    y = box.top - top;
  } else if (box.bottom > bottom) {
    y = box.bottom - bottom;
  }

  let x = 0;
  const width = box.right - box.left;
  if (width >= right - left) {
    x = box.left - left;
  } else if (box.left < left) {
    x = box.left - left;
  } else if (box.right > right) {
    x = box.right - right;
  }

  // A sub-pixel delta would settle on the same frame after a repaint; treat it
  // as "already inside" so a settled row is never rewritten every press.
  if (Math.abs(y) < 0.5) y = 0;
  if (Math.abs(x) < 0.5) x = 0;
  if (x === 0 && y === 0) return null;
  return { x, y };
}

/** Read the container's four `scroll-padding` edges, resolving `auto` to 0. */
export function scrollPaddingOf(
  style: Pick<
    CSSStyleDeclaration,
    "scrollPaddingTop" | "scrollPaddingBottom" | "scrollPaddingLeft" | "scrollPaddingRight"
  >,
): ScrollPadding {
  return {
    top: px(style.scrollPaddingTop),
    bottom: px(style.scrollPaddingBottom),
    left: px(style.scrollPaddingLeft),
    right: px(style.scrollPaddingRight),
  };
}

function rectOf(element: Element): FocusBox {
  const rect = element.getBoundingClientRect();
  return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
}

/**
 * Every ancestor that can scroll the element in at least one axis, innermost
 * first. `overflow: hidden` is excluded on purpose: it clips, so it can hide a
 * row, but it is also how the shell pins itself to the viewport and a
 * `scrollIntoView` on it would shift the whole console.
 */
export function scrollContainersOf(element: HTMLElement): HTMLElement[] {
  const doc = element.ownerDocument;
  const view = doc.defaultView;
  const containers: HTMLElement[] = [];
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const style = view?.getComputedStyle(parent);
    if (!style) continue;
    const scrollY = SCROLLABLE_OVERFLOW.has(style.overflowY) && parent.scrollHeight > parent.clientHeight + 1;
    const scrollX = SCROLLABLE_OVERFLOW.has(style.overflowX) && parent.scrollWidth > parent.clientWidth + 1;
    if (scrollY || scrollX) containers.push(parent);
  }
  return containers;
}

export interface RevealOptions {
  /** The document to measure in; defaults to the target's own. */
  doc?: Document | null;
  /** Extra ring allowance added to every scroll container's padding. */
  padding?: number;
}

/**
 * Bring `target` fully inside every scroller that paints it. Returns `true`
 * when a scroll container was actually moved.
 *
 * `preventScroll` is what the focus store uses to avoid the browser's own
 * guess; this is the deliberate replacement.
 */
export function revealFocus(target: HTMLElement | null, options: RevealOptions = {}): boolean {
  if (!target || !target.isConnected) return false;
  const doc = options.doc ?? target.ownerDocument;
  if (!doc) return false;
  const allowance = options.padding ?? RING_ALLOWANCE;

  // Fast path: the spec's nearest-edge scroll, which already honours
  // `scroll-padding` and leaves a visible row untouched.
  target.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "auto" });

  // Correction pass. Each container is measured after the previous one moved,
  // so nested scrollers (a row inside a sheet inside the shell) settle in one
  // pass, innermost first.
  let moved = false;
  for (const container of scrollContainersOf(target)) {
    const style = doc.defaultView?.getComputedStyle(container);
    const padding = style ? scrollPaddingOf(style) : {};
    const clip = container.getBoundingClientRect();
    const viewport: FocusBox = {
      top: clip.top + container.clientTop,
      left: clip.left + container.clientLeft,
      bottom: clip.top + container.clientTop + container.clientHeight,
      right: clip.left + container.clientLeft + container.clientWidth,
    };
    const delta = revealDelta(rectOf(target), viewport, {
      top: (padding.top ?? 0) + allowance,
      bottom: (padding.bottom ?? 0) + allowance,
      left: (padding.left ?? 0) + allowance,
      right: (padding.right ?? 0) + allowance,
    });
    if (!delta) continue;
    container.scrollTop += delta.y;
    container.scrollLeft += delta.x;
    moved = true;
  }
  return moved;
}
