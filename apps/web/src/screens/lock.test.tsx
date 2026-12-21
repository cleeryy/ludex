// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppLockStatus } from "@/lib/app-lock";

const mocks = vi.hoisted(() => ({
  unlockAppPin: vi.fn(),
  unlockAppBiometric: vi.fn(),
  resetAppLock: vi.fn(),
}));

vi.mock("@/lib/app-lock", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/app-lock")>();
  return {
    ...actual,
    unlockAppPin: mocks.unlockAppPin,
    unlockAppBiometric: mocks.unlockAppBiometric,
    resetAppLock: mocks.resetAppLock,
  };
});

import { LockScreen } from "./lock";

const LOCKED: AppLockStatus = {
  enabled: true,
  locked: true,
  biometricAvailable: true,
  biometricKind: "touchId",
  idleMinutes: 15,
};

beforeAll(() => {
  // `motion` reads the reduced-motion media query when a dialog opens; jsdom
  // has no implementation.
  if (!window.matchMedia) {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }
});

beforeEach(() => {
  mocks.unlockAppPin.mockReset();
  mocks.unlockAppBiometric.mockReset();
  mocks.resetAppLock.mockReset();
});

afterEach(() => {
  cleanup();
});

function renderLock(status: Partial<AppLockStatus> = {}, onUnlocked = vi.fn()) {
  render(<LockScreen status={{ ...LOCKED, ...status }} onUnlocked={onUnlocked} />);
  return { onUnlocked };
}

describe("LockScreen", () => {
  it("asks for a masked numeric PIN with focus and submits it", async () => {
    const unlocked = { ...LOCKED, locked: false };
    mocks.unlockAppPin.mockResolvedValue(unlocked);
    const { onUnlocked } = renderLock();

    const input = screen.getByLabelText("PIN") as HTMLInputElement;
    expect(input.type).toBe("password");
    expect(input.getAttribute("inputmode")).toBe("numeric");
    expect(input.getAttribute("maxlength")).toBe("8");
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: "12ab34" } });
    expect(input.value).toBe("1234");

    fireEvent.submit(input.closest("form")!);
    await waitFor(() => expect(mocks.unlockAppPin).toHaveBeenCalledWith("1234"));
    expect(onUnlocked).toHaveBeenCalledWith(unlocked);
  });

  it("shows a rejected PIN in an alert and clears the field", async () => {
    mocks.unlockAppPin.mockRejectedValue("Incorrect PIN.");
    renderLock();

    const input = screen.getByLabelText("PIN") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "0000" } });
    fireEvent.submit(input.closest("form")!);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Incorrect PIN.");
    expect(input.value).toBe("");
  });

  it("offers Touch ID when available and unlocks with it", async () => {
    const unlocked = { ...LOCKED, locked: false };
    mocks.unlockAppBiometric.mockResolvedValue(unlocked);
    const { onUnlocked } = renderLock();

    const button = screen.getByRole("button", { name: "Unlock with Touch ID" });
    fireEvent.click(button);
    await waitFor(() => expect(mocks.unlockAppBiometric).toHaveBeenCalledTimes(1));
    expect(onUnlocked).toHaveBeenCalledWith(unlocked);
  });

  it("uses a generic biometric label for other kinds and hides the button when unavailable", () => {
    const { unmount } = render(<LockScreen status={{ ...LOCKED, biometricKind: "windowsHello" }} onUnlocked={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Unlock with biometrics" })).toBeTruthy();
    unmount();

    render(<LockScreen status={{ ...LOCKED, biometricAvailable: false, biometricKind: null }} onUnlocked={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /Unlock with/i })).toBeNull();
  });

  it("reports a cancelled biometric attempt", async () => {
    mocks.unlockAppBiometric.mockRejectedValue("Touch ID was cancelled.");
    renderLock();

    fireEvent.click(screen.getByRole("button", { name: "Unlock with Touch ID" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Touch ID was cancelled.");
  });

  it("resets the lock and session from the Forgot PIN dialog", async () => {
    const disabled = { ...LOCKED, enabled: false, locked: false, biometricAvailable: false, biometricKind: null };
    mocks.resetAppLock.mockResolvedValue(disabled);
    const { onUnlocked } = renderLock();

    fireEvent.click(screen.getByRole("button", { name: "Forgot PIN?" }));
    expect(await screen.findByRole("heading", { name: "Forgot your PIN?" })).toBeTruthy();
    expect(screen.getByText(/signs you out/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Reset app lock" }));
    await waitFor(() => expect(mocks.resetAppLock).toHaveBeenCalledTimes(1));
    expect(onUnlocked).toHaveBeenCalledWith(disabled);
  });

  it("keeps the Forgot PIN dialog open with the error when reset fails", async () => {
    mocks.resetAppLock.mockRejectedValue("Could not reset the lock.");
    renderLock();

    fireEvent.click(screen.getByRole("button", { name: "Forgot PIN?" }));
    fireEvent.click(await screen.findByRole("button", { name: "Reset app lock" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Could not reset the lock.");
    expect(screen.getByRole("heading", { name: "Forgot your PIN?" })).toBeTruthy();
  });
});
