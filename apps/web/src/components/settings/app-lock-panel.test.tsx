// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppLockStatus } from "@/lib/app-lock";

const mocks = vi.hoisted(() => ({
  native: true,
  context: {
    status: {
      enabled: false,
      locked: false,
      biometricAvailable: true,
      biometricKind: "touchId",
      idleMinutes: 15,
    } as AppLockStatus,
    lockNow: vi.fn(async () => {}),
    syncStatus: vi.fn(),
    completeUnlock: vi.fn(),
  },
  enableAppLock: vi.fn(),
  changeAppLockPin: vi.fn(),
  disableAppLock: vi.fn(),
  setAppLockIdleMinutes: vi.fn(),
  push: vi.fn(),
}));

vi.mock("@/lib/native", () => ({
  isNative: () => mocks.native,
  nativeUnavailable: () => new Error("desktop only"),
}));

vi.mock("@/lib/app-lock", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/app-lock")>();
  return {
    ...actual,
    enableAppLock: mocks.enableAppLock,
    changeAppLockPin: mocks.changeAppLockPin,
    disableAppLock: mocks.disableAppLock,
    setAppLockIdleMinutes: mocks.setAppLockIdleMinutes,
  };
});

vi.mock("@/state/app-lock", () => ({
  useAppLock: () => mocks.context,
}));

vi.mock("@/state/toasts", () => ({
  useToast: () => ({ push: mocks.push }),
}));

import { AppLockPanel } from "./app-lock-panel";

const DISABLED: AppLockStatus = {
  enabled: false,
  locked: false,
  biometricAvailable: true,
  biometricKind: "touchId",
  idleMinutes: 15,
};
const ENABLED: AppLockStatus = {
  enabled: true,
  locked: false,
  biometricAvailable: true,
  biometricKind: "touchId",
  idleMinutes: 30,
};

beforeAll(() => {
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
  mocks.native = true;
  mocks.context.status = DISABLED;
  mocks.context.lockNow.mockReset();
  mocks.context.lockNow.mockResolvedValue(undefined);
  mocks.context.syncStatus.mockReset();
  mocks.enableAppLock.mockReset();
  mocks.changeAppLockPin.mockReset();
  mocks.disableAppLock.mockReset();
  mocks.setAppLockIdleMinutes.mockReset();
  mocks.push.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("AppLockPanel", () => {
  it("renders a desktop-only note in a browser", () => {
    mocks.native = false;
    render(<AppLockPanel />);
    expect(screen.getByText("The app lock is available in the Ludex desktop app.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Turn on app lock" })).toBeNull();
  });

  it("validates the PIN and confirmation before enabling the lock", async () => {
    render(<AppLockPanel />);
    expect(screen.getByText("Set up a PIN")).toBeTruthy();
    expect(screen.getByText("Touch ID is offered on this device.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Lock after inactivity" }).textContent).toContain("15 minutes");

    const pin = screen.getByLabelText("New PIN") as HTMLInputElement;
    const confirm = screen.getByLabelText("Confirm PIN") as HTMLInputElement;

    fireEvent.change(pin, { target: { value: "12ab" } });
    fireEvent.change(confirm, { target: { value: "12ab" } });
    expect(pin.value).toBe("12");
    fireEvent.click(screen.getByRole("button", { name: "Turn on app lock" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Use 4 to 8 digits.");
    expect(mocks.enableAppLock).not.toHaveBeenCalled();

    fireEvent.change(pin, { target: { value: "1234" } });
    fireEvent.change(confirm, { target: { value: "1235" } });
    fireEvent.click(screen.getByRole("button", { name: "Turn on app lock" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The PINs do not match.");
    expect(mocks.enableAppLock).not.toHaveBeenCalled();

    const next = { ...DISABLED, enabled: true };
    mocks.enableAppLock.mockResolvedValue(next);
    fireEvent.change(confirm, { target: { value: "1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Turn on app lock" }));
    await waitFor(() => expect(mocks.enableAppLock).toHaveBeenCalledWith("1234", 15));
    expect(mocks.context.syncStatus).toHaveBeenCalledWith(next);
    expect(mocks.push).toHaveBeenCalledWith({ title: "App lock turned on", tone: "success" });
  });

  it("shows a backend error when enabling fails", async () => {
    mocks.enableAppLock.mockRejectedValue("A lock is already configured.");
    render(<AppLockPanel />);
    fireEvent.change(screen.getByLabelText("New PIN"), { target: { value: "1234" } });
    fireEvent.change(screen.getByLabelText("Confirm PIN"), { target: { value: "1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Turn on app lock" }));
    expect((await screen.findByRole("alert")).textContent).toBe("A lock is already configured.");
  });

  it("shows the enabled state and locks immediately on demand", async () => {
    mocks.context.status = ENABLED;
    render(<AppLockPanel />);
    expect(screen.getByText("PIN lock")).toBeTruthy();
    expect(screen.getByText(/after 30 minutes without activity/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Lock after inactivity" }).textContent).toContain("30 minutes");

    fireEvent.click(screen.getByRole("button", { name: "Lock now" }));
    await waitFor(() => expect(mocks.context.lockNow).toHaveBeenCalledTimes(1));
  });

  it("changes the PIN from the collapsible form", async () => {
    mocks.context.status = ENABLED;
    const next = { ...ENABLED };
    mocks.changeAppLockPin.mockResolvedValue(next);
    render(<AppLockPanel />);

    expect(screen.queryByLabelText("Current PIN")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Change PIN" }));
    expect(screen.getByRole("button", { name: "Change PIN" }).getAttribute("aria-expanded")).toBe("true");

    fireEvent.change(screen.getByLabelText("Current PIN"), { target: { value: "1234" } });
    fireEvent.change(screen.getByLabelText("New PIN"), { target: { value: "5678" } });
    fireEvent.change(screen.getByLabelText("Confirm new PIN"), { target: { value: "5678" } });
    fireEvent.click(screen.getByRole("button", { name: "Update PIN" }));

    await waitFor(() => expect(mocks.changeAppLockPin).toHaveBeenCalledWith("1234", "5678"));
    expect(mocks.context.syncStatus).toHaveBeenCalledWith(next);
    expect(mocks.push).toHaveBeenCalledWith({ title: "PIN updated", tone: "success" });
  });

  it("requires the current PIN in a dialog before disabling the lock", async () => {
    mocks.context.status = ENABLED;
    const next = { ...ENABLED, enabled: false };
    mocks.disableAppLock.mockResolvedValue(next);
    render(<AppLockPanel />);

    fireEvent.click(screen.getByRole("button", { name: "Turn off app lock" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Turn off app lock" })).toBeTruthy();

    const input = screen.getByLabelText("Current PIN") as HTMLInputElement;
    expect(input.type).toBe("password");
    fireEvent.change(input, { target: { value: "1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));

    await waitFor(() => expect(mocks.disableAppLock).toHaveBeenCalledWith("1234"));
    expect(mocks.context.syncStatus).toHaveBeenCalledWith(next);
    expect(mocks.push).toHaveBeenCalledWith({ title: "App lock turned off", tone: "success" });
  });
});
