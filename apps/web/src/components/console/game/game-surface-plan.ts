/**
 * Game page plan (M4.2), pure so the surface and the tests share one truth.
 *
 * The console game page has two tabs below the fold (Overview · Your data), two
 * round secondaries (controller, details) and no Back button — B is the back.
 * The entrance is a FLIP from the tile the player pressed: the page starts at
 * the tile's centre and scale, then settles on the gameDetail spring.
 */

export type GameTab = "overview" | "data";

export const GAME_TABS: readonly GameTab[] = ["overview", "data"];

export type GameSecondary = "controller" | "details";

/** Round secondaries, in order: pad profile, details sheet. Never "back". */
export const GAME_SECONDARIES: readonly GameSecondary[] = ["controller", "details"];

export interface FlipOrigin {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface FlipFrame {
  scale: number;
  x: number;
  y: number;
}

/**
 * The FLIP start frame from a tile rect: the page is centred on the tile and
 * scaled to its width, so the first frame reads as the tile growing into the
 * page. `null` for a deep link with no tile (the shell falls back to the
 * gameDetail fade).
 */
export function flipFromRect(
  origin: FlipOrigin | null | undefined,
  viewport: { width: number; height: number },
): FlipFrame | null {
  if (!origin || origin.width <= 0 || origin.height <= 0) return null;
  if (viewport.width <= 0 || viewport.height <= 0) return null;
  const scale = Math.min(1, Math.max(0.05, origin.width / viewport.width));
  return {
    scale,
    x: origin.left + origin.width / 2 - viewport.width / 2,
    y: origin.top + origin.height / 2 - viewport.height / 2,
  };
}
