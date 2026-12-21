import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  native: false,
  invoke: vi.fn(),
}));

vi.mock("@/lib/native", () => ({
  isNative: () => mocks.native,
  nativeUnavailable: () => new Error("desktop only"),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: mocks.invoke,
}));

import {
  APP_LOCK_IDLE_OPTIONS,
  appLockStatus,
  changeAppLockPin,
  DEFAULT_APP_LOCK_IDLE_MINUTES,
  disableAppLock,
  DISABLED_APP_LOCK_STATUS,
  enableAppLock,
  isValidAppLockPin,
  lockApp,
  resetAppLock,
  sanitizePinInput,
  setAppLockIdleMinutes,
  unlockAppBiometric,
  unlockAppPin,
} from "./app-lock";

const STATUS = {
  enabled: true,
  locked: true,
  biometricAvailable: true,
  biometricKind: "touchId",
  idleMinutes: 15,
};

beforeEach(() => {
  mocks.native = false;
  mocks.invoke.mockReset();
});

describe("app lock PIN helpers", () => {
  it("accepts 4 to 8 digits only", () => {
    expect(isValidAppLockPin("1234")).toBe(true);
    expect(isValidAppLockPin("12345678")).toBe(true);
    expect(isValidAppLockPin("123")).toBe(false);
    expect(isValidAppLockPin("123456789")).toBe(false);
    expect(isValidAppLockPin("12ab")).toBe(false);
    expect(isValidAppLockPin("")).toBe(false);
  });

  it("keeps digits only and caps the length at 8", () => {
    expect(sanitizePinInput("12a3-4567890")).toBe("12345678");
    expect(sanitizePinInput("abc")).toBe("");
  });

  it("offers the documented inactivity delays with a 15 minute default", () => {
    expect(APP_LOCK_IDLE_OPTIONS).toEqual([5, 15, 30, 60]);
    expect(DEFAULT_APP_LOCK_IDLE_MINUTES).toBe(15);
  });
});

describe("app lock outside Tauri", () => {
  it("reports the lock disabled without calling Tauri", async () => {
    await expect(appLockStatus()).resolves.toEqual(DISABLED_APP_LOCK_STATUS);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("rejects every command with the desktop-only error", async () => {
    await expect(enableAppLock("1234", 15)).rejects.toThrow("desktop only");
    await expect(changeAppLockPin("1234", "5678")).rejects.toThrow("desktop only");
    await expect(disableAppLock("1234")).rejects.toThrow("desktop only");
    await expect(setAppLockIdleMinutes(30)).rejects.toThrow("desktop only");
    await expect(lockApp()).rejects.toThrow("desktop only");
    await expect(unlockAppPin("1234")).rejects.toThrow("desktop only");
    await expect(unlockAppBiometric()).rejects.toThrow("desktop only");
    await expect(resetAppLock()).rejects.toThrow("desktop only");
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});

describe("app lock in Tauri", () => {
  beforeEach(() => {
    mocks.native = true;
    mocks.invoke.mockResolvedValue(STATUS);
  });

  it("maps every command to the contract name and camelCase arguments", async () => {
    await expect(appLockStatus()).resolves.toEqual(STATUS);
    await enableAppLock("1234", 15);
    await changeAppLockPin("1234", "5678");
    await disableAppLock("1234");
    await setAppLockIdleMinutes(30);
    await lockApp();
    await unlockAppPin("1234");
    await unlockAppBiometric();
    await resetAppLock();

    expect(mocks.invoke.mock.calls).toEqual([
      ["app_lock_status", undefined],
      ["enable_app_lock", { pin: "1234", idleMinutes: 15 }],
      ["change_app_lock_pin", { currentPin: "1234", newPin: "5678" }],
      ["disable_app_lock", { currentPin: "1234" }],
      ["set_app_lock_idle_minutes", { idleMinutes: 30 }],
      ["lock_app", undefined],
      ["unlock_app_pin", { pin: "1234" }],
      ["unlock_app_biometric", undefined],
      ["reset_app_lock", undefined],
    ]);
  });

  it("propagates a command rejection message", async () => {
    mocks.invoke.mockRejectedValueOnce("Wrong PIN. Try again.");
    await expect(unlockAppPin("0000")).rejects.toBe("Wrong PIN. Try again.");
  });
});
