// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { LAUNCH_CEILING_MS, LAUNCH_FAIL_HOLD_MS, LAUNCH_MIN_HOLD_MS, launchCanDismiss, launchHeadline } from "./launch-plate";

describe("launch plate", () => {
  it("cannot be dismissed while the launch is still within its ceiling", () => {
    expect(launchCanDismiss("launching")).toBe(false);
    // The process exists but the game is not on screen yet: still not B's call.
    expect(launchCanDismiss("starting")).toBe(false);
    expect(launchCanDismiss("slow")).toBe(true);
    expect(launchCanDismiss("failed")).toBe(true);
  });

  it("names the game in every state", () => {
    for (const status of ["launching", "starting", "slow", "failed"] as const) {
      expect(launchHeadline(status, "Hades")).toContain("Hades");
    }
    expect(launchHeadline("failed", "Hades")).not.toBe(launchHeadline("launching", "Hades"));
  });

  it("holds long enough to read, and gives up on a launch that never reports", () => {
    // Long enough that a game which starts at once does not blink the plate.
    expect(LAUNCH_MIN_HOLD_MS).toBeGreaterThanOrEqual(2_000);
    expect(LAUNCH_CEILING_MS).toBeGreaterThan(LAUNCH_MIN_HOLD_MS);
    expect(LAUNCH_FAIL_HOLD_MS).toBeGreaterThanOrEqual(4000);
  });
});
