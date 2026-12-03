import { describe, expect, it } from "vitest";
import {
  ERROR_WINDOW_LINES,
  LAUNCH_LOG_HINTS,
  launchLogHasError,
  launchLogHint,
} from "@/lib/launch-log";

/**
 * #394 matcher tests: every known signature, the case-insensitive match, the
 * precedence between two signatures, and the window the fatal-looking scan
 * reads. The table itself is asserted, so a pattern added to a rule is covered
 * without a new case here.
 */

describe("launchLogHint", () => {
  it("recognises every pattern of every rule", () => {
    for (const rule of LAUNCH_LOG_HINTS) {
      for (const pattern of rule.patterns) {
        expect(launchLogHint(`wrapper: start\n${pattern}\nwrapper: exit`)).toBe(rule.kind);
      }
    }
  });

  it("matches the id Tech allocation failure from the report", () => {
    expect(
      launchLogHint(
        "ERROR: Failed to allocate video memory. Total allocated: 5038.71 MB\n",
      ),
    ).toBe("video-memory");
  });

  it("ignores case", () => {
    expect(launchLogHint("FAILED TO ALLOCATE VIDEO MEMORY")).toBe("video-memory");
    expect(launchLogHint("VK_ERROR_DEVICE_LOST")).toBe("device-lost");
    expect(launchLogHint("no compatible graphics device")).toBe("no-vulkan");
    expect(launchLogHint("steam is not running")).toBe("steam-client");
  });

  it("returns null when nothing matches", () => {
    expect(launchLogHint("")).toBeNull();
    expect(launchLogHint("wrapper: start\nLoading textures\nfirst frame\n")).toBeNull();
    // A bare word is not a signature.
    expect(launchLogHint("device")).toBeNull();
  });

  it("keeps table order when two signatures share a tail", () => {
    // The allocation failure is the cause; the Vulkan device comes after it.
    expect(
      launchLogHint("Failed to initialize Vulkan\nout of video memory"),
    ).toBe("video-memory");
    expect(
      launchLogHint("No compatible graphics device\nVK_ERROR_DEVICE_LOST"),
    ).toBe("device-lost");
  });
});

describe("launchLogHasError", () => {
  it("reads only the last lines of the tail", () => {
    const clean = Array.from({ length: ERROR_WINDOW_LINES }, () => "wrapper: ok");
    expect(launchLogHasError(["Error: boom", ...clean].join("\n"))).toBe(false);
    expect(launchLogHasError([...clean.slice(1), "Error: boom"].join("\n"))).toBe(true);
  });

  it("matches error, failed and CRITICAL in any casing", () => {
    expect(launchLogHasError("error")).toBe(true);
    expect(launchLogHasError("Failed to start")).toBe(true);
    expect(launchLogHasError("CRITICAL: nope")).toBe(true);
    expect(launchLogHasError("all good")).toBe(false);
    expect(launchLogHasError("")).toBe(false);
  });
});
