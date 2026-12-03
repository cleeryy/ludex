// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FirstRunTourPrompt } from "@/components/onboarding/first-run-prompt";
import { OPEN_ONBOARDING_EVENT } from "@/lib/onboarding";

const state = vi.hoisted(() => ({
  user: {
    id: 7,
    username: "mara",
    onboardingCompletedAt: null as string | null,
  },
}));

vi.mock("@/state/auth", () => ({
  useAuth: () => ({ user: state.user }),
}));

vi.mock("@/lib/native", () => ({
  isNative: () => true,
}));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  state.user.onboardingCompletedAt = null;
});

afterEach(() => {
  cleanup();
});

describe("desktop first-run prompt", () => {
  it("is one line with a tour action and a dismiss", () => {
    render(<FirstRunTourPrompt />);
    expect(screen.getByText("New here? Take the 60-second tour")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Take the tour" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Dismiss" })).toBeTruthy();
  });

  it("opens the tour through the replay event", () => {
    render(<FirstRunTourPrompt />);
    const listener = vi.fn();
    window.addEventListener(OPEN_ONBOARDING_EVENT, listener);
    fireEvent.click(screen.getByRole("button", { name: "Take the tour" }));
    window.removeEventListener(OPEN_ONBOARDING_EVENT, listener);
    expect(listener).toHaveBeenCalledTimes(1);
    expect((listener.mock.calls[0][0] as CustomEvent).detail).toEqual({});
  });

  it("stays dismissed for this account on this device", () => {
    render(<FirstRunTourPrompt />);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("New here? Take the 60-second tour")).toBeNull();
    render(<FirstRunTourPrompt />);
    expect(screen.queryByText("New here? Take the 60-second tour")).toBeNull();
  });

  it("never shows once the account finished the tour", () => {
    state.user.onboardingCompletedAt = "2026-01-02T00:00:00Z";
    render(<FirstRunTourPrompt />);
    expect(screen.queryByText("New here? Take the 60-second tour")).toBeNull();
  });
});
