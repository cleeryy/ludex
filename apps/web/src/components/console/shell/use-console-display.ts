import { useCallback, useMemo, useState } from "react";

/**
 * Display settings for the console surface (M5.2): UI scale and the safe area.
 *
 * Both are device-local and immediate — they change the `--bp-*` variables the
 * whole console is drawn with, and they survive a reload. Defaults are the
 * shipped ones (100 %, the 5 % TV band), so every safe-area gate keeps reading
 * the same numbers until a player changes them.
 */

export const UI_SCALES = ["compact", "standard", "large"] as const;
export type UiScale = (typeof UI_SCALES)[number];

export const UNDERSCANS = ["standard", "wide", "max"] as const;
export type Underscan = (typeof UNDERSCANS)[number];

export const DEFAULT_DISPLAY: ConsoleDisplay = { uiScale: "standard", underscan: "standard" };

export interface ConsoleDisplay {
  uiScale: UiScale;
  underscan: Underscan;
}

const STORAGE_KEY = "ludex.console.display";

/** `--bp-u` multiplier. 1 is the shipped type scale. */
export const UI_SCALE_VALUE: Record<UiScale, number> = {
  compact: 0.9,
  standard: 1,
  large: 1.1,
};

/** The TV band, in viewport percent. 5 % is the shipped default. */
export const UNDERSCAN_VALUE: Record<Underscan, number> = {
  standard: 5,
  wide: 7,
  max: 9,
};

export function uiScaleLabel(scale: UiScale): string {
  const percent = Math.round(UI_SCALE_VALUE[scale] * 100);
  return `${percent}%`;
}

export function underscanLabel(underscan: Underscan): string {
  return `${UNDERSCAN_VALUE[underscan]}%`;
}

export function cycleValue<T extends string>(
  values: readonly T[],
  current: T,
  delta: -1 | 1,
): T {
  const index = Math.max(0, values.indexOf(current));
  const next = (index + delta + values.length) % values.length;
  return values[next] ?? current;
}

function read(): ConsoleDisplay {
  if (typeof localStorage === "undefined") return DEFAULT_DISPLAY;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_DISPLAY;
    const parsed = JSON.parse(raw) as Partial<ConsoleDisplay>;
    return {
      uiScale: UI_SCALES.includes(parsed.uiScale as UiScale)
        ? (parsed.uiScale as UiScale)
        : DEFAULT_DISPLAY.uiScale,
      underscan: UNDERSCANS.includes(parsed.underscan as Underscan)
        ? (parsed.underscan as Underscan)
        : DEFAULT_DISPLAY.underscan,
    };
  } catch {
    return DEFAULT_DISPLAY;
  }
}

function write(value: ConsoleDisplay) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    /* a private window without storage keeps the session value */
  }
}

export function useConsoleDisplay(): {
  display: ConsoleDisplay;
  setUiScale: (scale: UiScale) => void;
  setUnderscan: (underscan: Underscan) => void;
  /** CSS variables for the console root; defaults resolve to the shipped look. */
  style: Record<string, string>;
} {
  const [display, setDisplay] = useState<ConsoleDisplay>(read);

  const update = useCallback((next: ConsoleDisplay) => {
    setDisplay(next);
    write(next);
  }, []);

  return useMemo(
    () => ({
      display,
      setUiScale: (uiScale) => update({ ...display, uiScale }),
      setUnderscan: (underscan) => update({ ...display, underscan }),
      style: {
        "--bp-ui-scale": String(UI_SCALE_VALUE[display.uiScale]),
        "--bp-overscan": `${UNDERSCAN_VALUE[display.underscan]}vw`,
        "--bp-overscan-y": `${UNDERSCAN_VALUE[display.underscan]}vh`,
      },
    }),
    [display, update],
  );
}
