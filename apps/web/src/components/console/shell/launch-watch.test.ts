import { describe, expect, it } from "vitest";
import {
  LAUNCH_HANDOFF_CEILING_MS,
  LAUNCH_MIN_HOLD_MS,
  LAUNCH_SHOWN_HOLD_MS,
  LAUNCH_WINDOW_CEILING_MS,
  LAUNCH_WINDOW_SLOW_MS,
  exitSignal,
  focusSignal,
  launchCloseDelay,
  nextLaunchDeadline,
} from "./launch-watch";

describe("when the launch plate leaves", () => {
  it("waits for the game instead of leaving when the process starts", () => {
    // The process exists; nothing is drawn yet.
    expect(launchCloseDelay("pending", { sinceOpen: 300, sinceSpawn: 0 })).toBe(LAUNCH_WINDOW_CEILING_MS);
    expect(launchCloseDelay("pending", { sinceOpen: 10_300, sinceSpawn: 10_000 })).toBe(LAUNCH_WINDOW_CEILING_MS - 10_000);
  });

  it("leaves shortly after the game is on screen, never before the minimum hold", () => {
    // A game that shows up at once: the plate still reads.
    expect(launchCloseDelay("shown", { sinceOpen: 400, sinceSpawn: 100 })).toBe(LAUNCH_MIN_HOLD_MS - 400);
    // A game that took its time: a short linger behind its window.
    expect(launchCloseDelay("shown", { sinceOpen: 9_000, sinceSpawn: 8_000 })).toBe(LAUNCH_SHOWN_HOLD_MS);
    expect(launchCloseDelay("covered", { sinceOpen: 9_000, sinceSpawn: 8_000 })).toBe(LAUNCH_SHOWN_HOLD_MS);
  });

  it("stops waiting when nothing more can be learned", () => {
    for (const signal of ["unconfirmed", "exited", "untracked"] as const) {
      expect(launchCloseDelay(signal, { sinceOpen: 30_000, sinceSpawn: 29_000 })).toBe(0);
      expect(launchCloseDelay(signal, { sinceOpen: 500, sinceSpawn: 100 })).toBe(LAUNCH_MIN_HOLD_MS - 500);
    }
  });

  it("gives a launcher that took over time to show the game", () => {
    expect(launchCloseDelay("handedOff", { sinceOpen: 1_500, sinceSpawn: 1_000 })).toBe(LAUNCH_HANDOFF_CEILING_MS - 1_000);
    expect(launchCloseDelay("handedOff", { sinceOpen: 60_000, sinceSpawn: 59_000 })).toBe(0);
  });

  it("never waits forever", () => {
    expect(launchCloseDelay("pending", { sinceOpen: 90_000, sinceSpawn: 89_000 })).toBe(0);
    expect(LAUNCH_WINDOW_SLOW_MS).toBeLessThan(LAUNCH_HANDOFF_CEILING_MS);
    expect(LAUNCH_HANDOFF_CEILING_MS).toBeLessThan(LAUNCH_WINDOW_CEILING_MS);
    expect(LAUNCH_MIN_HOLD_MS).toBeGreaterThanOrEqual(2_000);
  });

  it("only ever brings the deadline forward", () => {
    const clock = { sinceOpen: 5_000, sinceSpawn: 4_000 };
    const pending = nextLaunchDeadline(null, 1_000, "pending", clock);
    expect(pending).toBe(1_000 + LAUNCH_WINDOW_CEILING_MS - 4_000);
    const shown = nextLaunchDeadline(pending, 1_000, "shown", clock);
    expect(shown).toBe(1_000 + LAUNCH_SHOWN_HOLD_MS);
    // A late "the launcher exited" must not push the plate back out.
    expect(nextLaunchDeadline(shown, 1_200, "handedOff", clock)).toBe(shown);
  });

  it("reads the desktop app's reports", () => {
    expect(focusSignal({ focused: true })).toBe("shown");
    expect(focusSignal({ focused: false })).toBe("unconfirmed");
    // Steam, a store client: the wrapper ends cleanly and the game follows.
    expect(exitSignal({ immediateExit: true, exitCode: 0 })).toBe("handedOff");
    // A crash at start, or a game that was played and closed.
    expect(exitSignal({ immediateExit: true, exitCode: 0xc0000409 })).toBe("exited");
    expect(exitSignal({ immediateExit: false, exitCode: 0 })).toBe("exited");
    expect(exitSignal({})).toBe("exited");
  });
});
