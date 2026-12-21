import { isNative, nativeUnavailable } from "@/lib/native";

/**
 * Desktop app lock (Tauri only): a PIN of 4 to 8 digits, optionally Touch ID on
 * macOS, asked at startup and after a period of inactivity.
 *
 * The Rust commands are part of the desktop contract (docs/CONTRACT.md). A
 * browser has no lock and never calls them; `appLockStatus` answers the
 * disabled state so callers can mount the gate unconditionally.
 */
export interface AppLockStatus {
  enabled: boolean;
  locked: boolean;
  biometricAvailable: boolean;
  biometricKind: string | null;
  idleMinutes: number;
}

/** The inactivity delays offered in Settings, in minutes. */
export const APP_LOCK_IDLE_OPTIONS = [5, 15, 30, 60] as const;
export const DEFAULT_APP_LOCK_IDLE_MINUTES = 15;

/** Status reported outside Tauri: the lock does not exist in a browser. */
export const DISABLED_APP_LOCK_STATUS: AppLockStatus = {
  enabled: false,
  locked: false,
  biometricAvailable: false,
  biometricKind: null,
  idleMinutes: DEFAULT_APP_LOCK_IDLE_MINUTES,
};

const PIN_PATTERN = /^\d{4,8}$/;

/** Whether `pin` is 4 to 8 ASCII digits, the rule the backend enforces. */
export function isValidAppLockPin(pin: string): boolean {
  return PIN_PATTERN.test(pin);
}

/** Keep only digits, capped at 8: every PIN input applies this on change. */
export function sanitizePinInput(value: string): string {
  return value.replace(/\D/g, "").slice(0, 8);
}

async function call(command: string, args?: Record<string, unknown>): Promise<AppLockStatus> {
  if (!isNative()) throw nativeUnavailable();
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<AppLockStatus>(command, args);
}

/** Current lock state; the disabled state outside Tauri. */
export async function appLockStatus(): Promise<AppLockStatus> {
  if (!isNative()) return DISABLED_APP_LOCK_STATUS;
  return call("app_lock_status");
}

/** Turn the lock on and set its PIN. */
export async function enableAppLock(pin: string, idleMinutes: number): Promise<AppLockStatus> {
  return call("enable_app_lock", { pin, idleMinutes });
}

/** Replace the PIN; the current one is required. */
export async function changeAppLockPin(currentPin: string, newPin: string): Promise<AppLockStatus> {
  return call("change_app_lock_pin", { currentPin, newPin });
}

/** Turn the lock off; the current PIN is required. */
export async function disableAppLock(currentPin: string): Promise<AppLockStatus> {
  return call("disable_app_lock", { currentPin });
}

/** Set the inactivity delay in minutes (`0` disables automatic locking). */
export async function setAppLockIdleMinutes(idleMinutes: number): Promise<AppLockStatus> {
  return call("set_app_lock_idle_minutes", { idleMinutes });
}

/** Lock now; the shell hides until a PIN or biometric check succeeds. */
export async function lockApp(): Promise<AppLockStatus> {
  return call("lock_app");
}

/** Unlock with the PIN. Rejects with a message on a wrong PIN or cooldown. */
export async function unlockAppPin(pin: string): Promise<AppLockStatus> {
  return call("unlock_app_pin", { pin });
}

/** Unlock with Touch ID. Rejects when cancelled or unavailable. */
export async function unlockAppBiometric(): Promise<AppLockStatus> {
  return call("unlock_app_biometric");
}

/**
 * Recovery for a forgotten PIN: turns the lock off. The backend also signs the
 * remote session out, so the shell boots back to the login screen.
 */
export async function resetAppLock(): Promise<AppLockStatus> {
  return call("reset_app_lock");
}
