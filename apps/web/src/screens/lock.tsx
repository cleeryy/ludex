import { useRef, useState, type FormEvent } from "react";
import { Fingerprint, LockKeyhole } from "lucide-react";
import {
  resetAppLock,
  sanitizePinInput,
  unlockAppBiometric,
  unlockAppPin,
  type AppLockStatus,
} from "@/lib/app-lock";
import { errorMessage } from "@/lib/http";
import { t } from "@/lib/i18n";
import { useCustomTitleBar } from "@/lib/window-chrome";
import { Wordmark } from "@/components/brand";
import { FloatingWindowControls } from "@/components/shell/window-controls";
import { Button, Field, Input } from "@/components/ui/controls";
import { Dialog } from "@/components/ui/dialog";

type BusyKind = "pin" | "biometric" | "reset" | null;

function biometricActionLabel(kind: string | null): string {
  return kind === "touchId" ? t("Unlock with Touch ID") : t("Unlock with biometrics");
}

function autoLockLine(status: AppLockStatus): string {
  if (status.idleMinutes <= 0) return t("Automatic locking is off on this device.");
  return t("Locks again after {minutes} minutes without activity.", { minutes: status.idleMinutes });
}

/**
 * Full-screen desktop lock (#393). Opaque and outside the shell: nothing from
 * the library is mounted behind it, and the only way forward is the PIN,
 * Touch ID or the "Forgot PIN?" recovery (which resets the lock and session).
 */
export function LockScreen({
  status,
  onUnlocked,
}: {
  status: AppLockStatus;
  onUnlocked: (next?: AppLockStatus) => void;
}) {
  const customChrome = useCustomTitleBar();
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState<BusyKind>(null);
  const [error, setError] = useState<string | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const working = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const settle = (next: AppLockStatus) => {
    working.current = false;
    setBusy(null);
    onUnlocked(next);
  };

  const fail = (cause: unknown, refocus = true) => {
    working.current = false;
    setBusy(null);
    setError(errorMessage(cause));
    if (refocus) {
      setPin("");
      inputRef.current?.focus();
    }
  };

  const submitPin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (working.current || pin.length === 0) return;
    working.current = true;
    setBusy("pin");
    setError(null);
    try {
      settle(await unlockAppPin(pin));
    } catch (cause) {
      fail(cause);
    }
  };

  const runBiometric = async () => {
    if (working.current) return;
    working.current = true;
    setBusy("biometric");
    setError(null);
    try {
      settle(await unlockAppBiometric());
    } catch (cause) {
      fail(cause);
    }
  };

  const confirmReset = async () => {
    if (working.current) return;
    working.current = true;
    setBusy("reset");
    setResetError(null);
    try {
      const next = await resetAppLock();
      working.current = false;
      setBusy(null);
      setForgotOpen(false);
      onUnlocked(next);
    } catch (cause) {
      working.current = false;
      setBusy(null);
      setResetError(errorMessage(cause));
    }
  };

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-bg text-ink">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(100% 70% at 8% 0%, color-mix(in oklab, var(--signal) 7%, transparent) 0%, transparent 55%), radial-gradient(80% 60% at 100% 100%, color-mix(in oklab, var(--surface) 65%, transparent) 0%, transparent 60%)",
        }}
      />
      <div className="arc-stripe relative z-10" aria-hidden="true" />

      <header
        data-tauri-drag-region={customChrome ? "deep" : undefined}
        className="relative z-10 flex items-center justify-between gap-4 px-[var(--page-x)] pb-4 pt-6 sm:pt-8"
      >
        <Wordmark height={19} />
      </header>

      <main className="relative z-10 min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid h-full w-full max-w-[1120px] items-center gap-10 px-[var(--page-x)] py-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,404px)] lg:gap-20 lg:py-10">
          <div className="flex max-w-[520px] flex-col gap-5">
            <div className="flex items-center gap-3">
              <span className="h-px w-8 bg-signal" aria-hidden="true" />
              <span className="text-micro font-medium uppercase tracking-[0.14em] text-ink-3">{t("Locked")}</span>
            </div>
            <h1 className="text-display font-semibold leading-[1.02] tracking-[-0.03em]">{t("Ludex is locked.")}</h1>
            <p className="max-w-[44ch] text-body leading-relaxed text-ink-2">
              {t("Enter your PIN to open the library on this computer. Your games stay hidden until you unlock.")}
            </p>
            <p className="text-label leading-relaxed text-ink-3">{autoLockLine(status)}</p>
          </div>

          <section
            aria-labelledby="app-lock-unlock-title"
            className="fade-in w-full max-w-[404px] rounded-[var(--r-lg)] border border-line bg-surface p-6 shadow-panel sm:p-7 lg:justify-self-end"
          >
            <div className="mb-5 flex items-center justify-between gap-3">
              <h2 id="app-lock-unlock-title" className="text-lead font-medium text-ink">
                {t("Unlock")}
              </h2>
              <LockKeyhole className="size-4 text-ink-3" aria-hidden="true" />
            </div>

            <form onSubmit={submitPin} className="flex flex-col gap-5" noValidate>
              <Field label={t("PIN")} htmlFor="app-lock-pin" hint={t("4 to 8 digits")}>
                <Input
                  ref={inputRef}
                  id="app-lock-pin"
                  name="pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  pattern="[0-9]*"
                  maxLength={8}
                  autoFocus
                  required
                  value={pin}
                  disabled={busy !== null}
                  aria-invalid={error ? true : undefined}
                  onChange={(event) => {
                    setPin(sanitizePinInput(event.target.value));
                    if (error) setError(null);
                  }}
                  className="h-12 text-center font-mono text-title tracking-[0.4em]"
                />
              </Field>

              {error && (
                <p role="alert" className="border-s-2 border-danger ps-3 text-label leading-relaxed text-danger">
                  {error}
                </p>
              )}

              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="w-full"
                loading={busy === "pin"}
                disabled={busy !== null || pin.length === 0}
              >
                {t("Unlock")}
              </Button>

              {status.biometricAvailable && (
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="w-full"
                  icon={<Fingerprint className="size-4" aria-hidden="true" />}
                  loading={busy === "biometric"}
                  disabled={busy !== null}
                  onClick={() => void runBiometric()}
                >
                  {biometricActionLabel(status.biometricKind)}
                </Button>
              )}
            </form>

            <div className="mt-5 border-t border-line pt-4 text-center">
              <Button
                type="button"
                variant="quiet"
                size="sm"
                className="px-0 text-ink-3"
                disabled={busy !== null}
                onClick={() => {
                  setResetError(null);
                  setForgotOpen(true);
                }}
              >
                {t("Forgot PIN?")}
              </Button>
            </div>
          </section>
        </div>
      </main>

      <footer className="relative z-10 flex items-center justify-between gap-4 px-[var(--page-x)] pb-5 pt-2 text-meta text-ink-3">
        <span className="num">{`v${__APP_VERSION__}`}</span>
        <span>{t("Self-hosted")}</span>
      </footer>

      <FloatingWindowControls />

      <Dialog
        open={forgotOpen}
        onOpenChange={(open) => {
          if (busy === "reset") return;
          setForgotOpen(open);
          if (!open) setResetError(null);
        }}
        title={t("Forgot your PIN?")}
        description={t("Resetting turns off the app lock on this computer and signs you out of your Ludex account. You will need to sign in again and can set a new PIN in Settings.")}
        size="sm"
        dismissible={busy !== "reset"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setForgotOpen(false)} disabled={busy === "reset"}>
              {t("Cancel")}
            </Button>
            <Button
              variant="danger"
              onClick={() => void confirmReset()}
              loading={busy === "reset"}
              disabled={busy !== null}
              autoFocus
            >
              {t("Reset app lock")}
            </Button>
          </>
        }
      >
        {resetError ? (
          <p role="alert" className="border-s-2 border-danger ps-3 text-label leading-relaxed text-danger">
            {resetError}
          </p>
        ) : null}
      </Dialog>
    </div>
  );
}
