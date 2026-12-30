/**
 * When the launch plate may leave the screen.
 *
 * `launch_game` answers as soon as the process exists, which is long before
 * the game has drawn anything: a plate that left then would show the Console
 * again for several seconds, as if nothing had happened. The plate therefore
 * stays until something says the game is really on screen, and gives up after
 * a ceiling so a game that never reports cannot hold the Console hostage.
 *
 * Everything here is pure: the shell feeds it what the desktop app reports.
 */

/** A launch that resolves instantly must not blink the plate away. */
export const LAUNCH_MIN_HOLD_MS = 2_500;
/** Once the game is on screen the plate lingers this long behind it. */
export const LAUNCH_SHOWN_HOLD_MS = 700;
/** Ludex must stay out of focus this long before that counts as "the game took the screen". */
export const LAUNCH_BLUR_SETTLE_MS = 1_200;
/** After the process starts, how long before the plate admits the game is slow to appear. */
export const LAUNCH_WINDOW_SLOW_MS = 15_000;
/** A launcher that handed the game over gets this long to show something. */
export const LAUNCH_HANDOFF_CEILING_MS = 20_000;
/** Nothing was ever reported: the plate leaves by itself. */
export const LAUNCH_WINDOW_CEILING_MS = 45_000;

/** What is known about a launch whose process has started. */
export type LaunchSignal =
  /** Nothing yet: the game is still opening. */
  | "pending"
  /** The desktop app put the game's window in the foreground. */
  | "shown"
  /** Ludex lost the system focus and did not get it back: something covers it. */
  | "covered"
  /** The desktop app stopped waiting: no window, or one that refused the focus. */
  | "unconfirmed"
  /** The process ended cleanly at once: a launcher (Steam, a store client) took over. */
  | "handedOff"
  /** The game is gone (it crashed, or it was played and closed). */
  | "exited"
  /** No desktop app to ask (a browser): nothing more will ever be reported. */
  | "untracked";

export interface LaunchClock {
  /** Milliseconds since the plate opened. */
  sinceOpen: number;
  /** Milliseconds since the process started. */
  sinceSpawn: number;
}

/** How long from now the plate should stay, given the newest signal. */
export function launchCloseDelay(signal: LaunchSignal, clock: LaunchClock): number {
  const minimum = Math.max(0, LAUNCH_MIN_HOLD_MS - clock.sinceOpen);
  switch (signal) {
    case "shown":
    case "covered":
      // The game is in front. Stay a moment longer behind it, so a window that
      // flickers while it switches to fullscreen never reveals the Console.
      return Math.max(minimum, LAUNCH_SHOWN_HOLD_MS);
    case "unconfirmed":
    case "exited":
    case "untracked":
      return minimum;
    case "handedOff":
      return Math.max(minimum, LAUNCH_HANDOFF_CEILING_MS - clock.sinceSpawn);
    case "pending":
      return Math.max(minimum, LAUNCH_WINDOW_CEILING_MS - clock.sinceSpawn);
  }
}

/**
 * The moment the plate leaves, as signals arrive. A later signal can only
 * bring that moment forward: once the game is known to be on screen, a late
 * "still waiting" must not keep the plate up.
 */
export function nextLaunchDeadline(current: number | null, now: number, signal: LaunchSignal, clock: LaunchClock): number {
  const candidate = now + launchCloseDelay(signal, clock);
  return current === null ? candidate : Math.min(current, candidate);
}

/** What a `game://exited` report means for a launch that is still on the plate. */
export function exitSignal(report: { exitCode?: number | null; immediateExit?: boolean }): LaunchSignal {
  // A wrapper that ends at once with a clean status started something else
  // (`steam://`, a store client, `open` on macOS): the game is still coming.
  if (report.immediateExit && (report.exitCode ?? 0) === 0) return "handedOff";
  return "exited";
}

/** What a `game://focus` report means. */
export function focusSignal(report: { focused: boolean }): LaunchSignal {
  return report.focused ? "shown" : "unconfirmed";
}
