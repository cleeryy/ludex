/**
 * The device motion preference (M1.1).
 *
 * One key for the whole app: the desktop shell, the Console and every animated
 * dialog read the same value. The OS `prefers-reduced-motion` query is reported
 * separately and never changes the mode by itself — an explicit choice wins
 * (docs/console/M0-REPORT.md §3.3).
 *
 * Pure module: `state/settings.tsx` owns the React state, the hook
 * (`use-motion-preference.tsx`) reads it, the inline boot script replays it
 * before the first paint, and the tests read these functions.
 */

export type MotionMode = "full" | "calm" | "off";

/** Device-local key. Absent or invalid means `full`. */
export const MOTION_STORAGE_KEY = "ludex.motion";

/** The `data-motion` attribute painted on `<html>`. */
export const MOTION_ATTRIBUTE = "motion";

export const MOTION_MODES: readonly MotionMode[] = ["full", "calm", "off"];

export interface MotionPreference {
  mode: MotionMode;
  /**
   * Motion is simplified: true for `calm` and `off`. Components that only have
   * a reduced path use this; the strict `none` is for call sites that can land
   * on the final frame without any fade.
   */
  reduce: boolean;
  /** Every transition lands instantly. */
  none: boolean;
  /** What the OS asks, for the Settings hint only. */
  systemReduce: boolean;
}

export function sanitizeMotionMode(value: unknown): MotionMode {
  return value === "calm" || value === "off" ? value : "full";
}

type MotionStorage = Pick<Storage, "getItem" | "setItem">;

export function readStoredMotion(storage: MotionStorage | null | undefined): MotionMode {
  if (!storage) return "full";
  try {
    return sanitizeMotionMode(storage.getItem(MOTION_STORAGE_KEY));
  } catch {
    // Private mode or a blocked origin: the session keeps the default.
    return "full";
  }
}

export function writeStoredMotion(
  storage: MotionStorage | null | undefined,
  mode: MotionMode,
): MotionMode {
  const next = sanitizeMotionMode(mode);
  try {
    storage?.setItem(MOTION_STORAGE_KEY, next);
  } catch {
    /* the choice applies for this session when storage is unavailable */
  }
  return next;
}

/**
 * The mode matrix. `systemReduce` is carried for the Settings line and never
 * flips `reduce`/`none`: a player who chose Full keeps full motion.
 */
export function motionPreference(mode: MotionMode, systemReduce: boolean): MotionPreference {
  const safe = sanitizeMotionMode(mode);
  return {
    mode: safe,
    reduce: safe !== "full",
    none: safe === "off",
    systemReduce,
  };
}

/** Reflects the mode on `<html data-motion>`; the stylesheet reads it. */
export function applyMotionAttribute(
  mode: MotionMode,
  root: HTMLElement | null = typeof document === "undefined" ? null : document.documentElement,
): void {
  if (!root) return;
  root.dataset[MOTION_ATTRIBUTE] = sanitizeMotionMode(mode);
}
