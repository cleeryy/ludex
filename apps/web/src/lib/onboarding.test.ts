// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dismissFirstRunPrompt,
  firstRunPromptDismissed,
  nearestVisibleOnboardingStep,
  ONBOARDING_STEP_IDS,
  OPEN_ONBOARDING_EVENT,
  openOnboarding,
  visibleOnboardingSteps,
  type OnboardingSurface,
} from "@/lib/onboarding";

const nativeAdmin: OnboardingSurface = { admin: true, desktop: true, connected: true };
const nativeMember: OnboardingSurface = { admin: false, desktop: true, connected: true };
const browserAdmin: OnboardingSurface = { admin: true, desktop: false, connected: true };
const browserMember: OnboardingSurface = { admin: false, desktop: false, connected: true };

const ids = (surface: OnboardingSurface) => visibleOnboardingSteps(surface).map((index) => ONBOARDING_STEP_IDS[index]);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("onboarding step map", () => {
  it("walks the full desktop client flow for an administrator", () => {
    expect(ids(nativeAdmin)).toEqual([
      "welcome",
      "connect",
      "library",
      "install",
      "saves",
      "controller",
      "startup",
      "admin",
      "done",
    ]);
  });

  it("keeps the desktop flow but drops the admin step for a member", () => {
    expect(ids(nativeMember)).toEqual([
      "welcome",
      "connect",
      "library",
      "install",
      "saves",
      "controller",
      "startup",
      "done",
    ]);
  });

  it("skips install and startup in a browser", () => {
    expect(ids(browserAdmin)).toEqual(["welcome", "connect", "library", "saves", "controller", "admin", "done"]);
    expect(ids(browserMember)).toEqual(["welcome", "connect", "library", "saves", "controller", "done"]);
  });

  it("reduces to the recovery path without a server session", () => {
    const offline: OnboardingSurface = { admin: true, desktop: true, connected: false };
    expect(ids(offline)).toEqual(["welcome", "connect", "done"]);
  });

  it("resumes on the closest visible step, never past it", () => {
    // The stored admin step (7) becomes startup (6) for a member.
    expect(nearestVisibleOnboardingStep(7, nativeMember)).toBe(6);
    // install (3) is not in a browser; the library (2) is the closest before it.
    expect(nearestVisibleOnboardingStep(3, browserMember)).toBe(2);
    expect(nearestVisibleOnboardingStep(99, nativeAdmin)).toBe(8);
    expect(nearestVisibleOnboardingStep(-4, nativeAdmin)).toBe(0);
  });
});

describe("onboarding entry points", () => {
  it("announces a replay with a restart detail", () => {
    const listener = vi.fn();
    window.addEventListener(OPEN_ONBOARDING_EVENT, listener);
    openOnboarding({ restart: true });
    window.removeEventListener(OPEN_ONBOARDING_EVENT, listener);
    expect(listener).toHaveBeenCalledTimes(1);
    expect((listener.mock.calls[0][0] as CustomEvent).detail).toEqual({ restart: true });
  });

  it("dismisses the first-run prompt per account on this device", () => {
    expect(firstRunPromptDismissed(7)).toBe(false);
    dismissFirstRunPrompt(7);
    expect(firstRunPromptDismissed(7)).toBe(true);
    expect(firstRunPromptDismissed(8)).toBe(false);
  });
});
