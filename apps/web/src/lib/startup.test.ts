import { describe, expect, it } from "vitest";
import { DEFAULT_LOCAL_SETTINGS, isNative, native } from "@/lib/native";

/* --------------------------------------------------------------------------
   #393: the OS login entry is written by the desktop app only. These tests pin
   the browser side of that contract: the bridge calls are no-ops without the
   Tauri shell, and both switches default to off so an older settings file
   never starts Ludex behind the user's back.
   -------------------------------------------------------------------------- */

describe("launch at login and start minimized (#393)", () => {
  it("defaults both switches off", () => {
    expect(DEFAULT_LOCAL_SETTINGS.launchAtLogin).toBe(false);
    expect(DEFAULT_LOCAL_SETTINGS.startMinimized).toBe(false);
  });

  it("never touches the OS outside the desktop app", async () => {
    // A browser tab or a test runner has no `__TAURI_INTERNALS__`, so every
    // call is refused locally and nothing is written to the machine.
    expect(isNative()).toBe(false);
    await expect(native.setLaunchAtLogin(true)).resolves.toBeNull();
    await expect(native.saveStartMinimized(true)).resolves.toBeNull();
  });
});
