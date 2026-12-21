import { useState, type FormEvent } from "react";
import { ChevronDown, Fingerprint, LockKeyhole } from "lucide-react";
import {
  APP_LOCK_IDLE_OPTIONS,
  DEFAULT_APP_LOCK_IDLE_MINUTES,
  changeAppLockPin,
  disableAppLock,
  enableAppLock,
  isValidAppLockPin,
  sanitizePinInput,
  setAppLockIdleMinutes,
  type AppLockStatus,
} from "@/lib/app-lock";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/http";
import { t } from "@/lib/i18n";
import { isNative } from "@/lib/native";
import { useAppLock } from "@/state/app-lock";
import { useToast } from "@/state/toasts";
import { Badge, Button, Field, Input } from "@/components/ui/controls";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { DesktopOnlyNote, SettingsGroup } from "@/components/settings/settings-section";

function idleLabel(minutes: number): string {
  switch (minutes) {
    case 5:
      return t("5 minutes");
    case 15:
      return t("15 minutes");
    case 30:
      return t("30 minutes");
    case 60:
      return t("1 hour");
    default:
      return t("{minutes} minutes", { minutes });
  }
}

function idleOptions(includeNever: boolean) {
  const options: { value: number; label: string }[] = APP_LOCK_IDLE_OPTIONS.map((value) => ({
    value,
    label: idleLabel(value),
  }));
  if (includeNever) options.push({ value: 0, label: t("Never") });
  return options;
}

function manageIdleOptions(current: number) {
  const options = idleOptions(true);
  if (!options.some((option) => option.value === current)) {
    options.push({ value: current, label: idleLabel(current) });
  }
  return options;
}

function biometricHint(kind: string | null): string {
  return kind === "touchId"
    ? t("Touch ID is offered on this device.")
    : t("Biometric unlock is offered on this device.");
}

function lockSummary(status: AppLockStatus): string {
  if (status.idleMinutes > 0) {
    return t("Ludex asks for your PIN when it starts and after {delay} without activity.", {
      delay: idleLabel(status.idleMinutes),
    });
  }
  return t("Ludex asks for your PIN when it starts or when you lock it yourself.");
}

/**
 * Settings → App lock (#393): PIN setup, inactivity delay, manual lock, PIN
 * change and disabling. Desktop only; the state lives in the AppLockGate
 * context so the idle timer reacts as soon as a command returns.
 */
export function AppLockPanel() {
  const { status, lockNow, syncStatus } = useAppLock();
  if (!isNative()) {
    return (
      <div className="border-t border-line pt-5">
        <DesktopOnlyNote message={t("The app lock is available in the Ludex desktop app.")} />
      </div>
    );
  }
  return status.enabled ? (
    <EnabledPanel status={status} onStatus={syncStatus} onLock={() => void lockNow()} />
  ) : (
    <EnablePanel status={status} onStatus={syncStatus} />
  );
}

function EnablePanel({
  status,
  onStatus,
}: {
  status: AppLockStatus;
  onStatus: (next: AppLockStatus) => void;
}) {
  const { push } = useToast();
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [idleMinutes, setIdleMinutes] = useState<number>(() =>
    (APP_LOCK_IDLE_OPTIONS as readonly number[]).includes(status.idleMinutes)
      ? status.idleMinutes
      : DEFAULT_APP_LOCK_IDLE_MINUTES,
  );
  const [pinError, setPinError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const nextPinError = isValidAppLockPin(pin) ? null : t("Use 4 to 8 digits.");
    const nextConfirmError = confirmPin === pin ? null : t("The PINs do not match.");
    setPinError(nextPinError);
    setConfirmError(nextConfirmError);
    setFormError(null);
    if (nextPinError || nextConfirmError) return;
    setBusy(true);
    try {
      const next = await enableAppLock(pin, idleMinutes);
      setPin("");
      setConfirmPin("");
      onStatus(next);
      push({ title: t("App lock turned on"), tone: "success" });
    } catch (cause) {
      setFormError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <SettingsGroup
        title={t("Set up a PIN")}
        description={t("Ludex asks for this PIN when it opens and after a period without activity. Choose 4 to 8 digits.")}
      >
        <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
          <div className="grid max-w-[560px] gap-4 sm:grid-cols-2">
            <Field label={t("New PIN")} htmlFor="app-lock-new-pin" error={pinError} hint={t("4 to 8 digits")}>
              <Input
                id="app-lock-new-pin"
                name="new-pin"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={8}
                value={pin}
                disabled={busy}
                onChange={(event) => {
                  setPin(sanitizePinInput(event.target.value));
                  if (pinError) setPinError(null);
                }}
              />
            </Field>
            <Field label={t("Confirm PIN")} htmlFor="app-lock-confirm-pin" error={confirmError}>
              <Input
                id="app-lock-confirm-pin"
                name="confirm-pin"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={8}
                value={confirmPin}
                disabled={busy}
                onChange={(event) => {
                  setConfirmPin(sanitizePinInput(event.target.value));
                  if (confirmError) setConfirmError(null);
                }}
              />
            </Field>
          </div>

          <label className="flex max-w-[260px] flex-col gap-1.5">
            <span className="text-label font-medium text-ink">{t("Lock after inactivity")}</span>
            <Select
              id="app-lock-idle"
              label={t("Lock after inactivity")}
              value={idleMinutes}
              onChange={setIdleMinutes}
              options={idleOptions(false)}
              disabled={busy}
            />
          </label>

          {formError && (
            <p role="alert" className="max-w-[560px] border-s-2 border-danger ps-3 text-label leading-relaxed text-danger">
              {formError}
            </p>
          )}

          <div>
            <Button type="submit" variant="primary" loading={busy}>
              {t("Turn on app lock")}
            </Button>
          </div>
        </form>
      </SettingsGroup>

      {status.biometricAvailable && (
        <p className="mt-5 flex items-center gap-2 text-label text-ink-3">
          <Fingerprint className="size-3.5 shrink-0" aria-hidden="true" />
          {biometricHint(status.biometricKind)}
        </p>
      )}
    </div>
  );
}

function EnabledPanel({
  status,
  onStatus,
  onLock,
}: {
  status: AppLockStatus;
  onStatus: (next: AppLockStatus) => void;
  onLock: () => void;
}) {
  const { push } = useToast();
  const [idleBusy, setIdleBusy] = useState(false);
  const [idleError, setIdleError] = useState<string | null>(null);
  const [changeOpen, setChangeOpen] = useState(false);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [currentError, setCurrentError] = useState<string | null>(null);
  const [newError, setNewError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [changeFormError, setChangeFormError] = useState<string | null>(null);
  const [changeBusy, setChangeBusy] = useState(false);
  const [disableOpen, setDisableOpen] = useState(false);
  const [disablePin, setDisablePin] = useState("");
  const [disableError, setDisableError] = useState<string | null>(null);
  const [disableBusy, setDisableBusy] = useState(false);

  const changeIdle = async (value: number) => {
    if (idleBusy || value === status.idleMinutes) return;
    setIdleBusy(true);
    setIdleError(null);
    try {
      const next = await setAppLockIdleMinutes(value);
      onStatus(next);
    } catch (cause) {
      setIdleError(errorMessage(cause));
    } finally {
      setIdleBusy(false);
    }
  };

  const submitChangePin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (changeBusy) return;
    const nextCurrentError = currentPin.length === 0 ? t("Enter your current PIN.") : null;
    const nextNewError = isValidAppLockPin(newPin) ? null : t("Use 4 to 8 digits.");
    const nextConfirmError = confirmPin === newPin ? null : t("The PINs do not match.");
    setCurrentError(nextCurrentError);
    setNewError(nextNewError);
    setConfirmError(nextConfirmError);
    setChangeFormError(null);
    if (nextCurrentError || nextNewError || nextConfirmError) return;
    setChangeBusy(true);
    try {
      const next = await changeAppLockPin(currentPin, newPin);
      setCurrentPin("");
      setNewPin("");
      setConfirmPin("");
      setChangeOpen(false);
      onStatus(next);
      push({ title: t("PIN updated"), tone: "success" });
    } catch (cause) {
      setChangeFormError(errorMessage(cause));
    } finally {
      setChangeBusy(false);
    }
  };

  const submitDisable = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (disableBusy) return;
    if (!isValidAppLockPin(disablePin)) {
      setDisableError(t("Use 4 to 8 digits."));
      return;
    }
    setDisableBusy(true);
    setDisableError(null);
    try {
      const next = await disableAppLock(disablePin);
      setDisablePin("");
      setDisableOpen(false);
      onStatus(next);
      push({ title: t("App lock turned off"), tone: "success" });
    } catch (cause) {
      setDisableError(errorMessage(cause));
    } finally {
      setDisableBusy(false);
    }
  };

  return (
    <div>
      <SettingsGroup
        title={t("PIN lock")}
        description={lockSummary(status)}
        actions={
          <Badge tone="ok" led>
            {t("On")}
          </Badge>
        }
      >
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex w-full max-w-[260px] flex-col gap-1.5">
            <span className="text-label font-medium text-ink">{t("Lock after inactivity")}</span>
            <Select
              id="app-lock-idle"
              label={t("Lock after inactivity")}
              value={status.idleMinutes}
              onChange={(value) => void changeIdle(value)}
              options={manageIdleOptions(status.idleMinutes)}
              disabled={idleBusy}
            />
          </label>
          <Button
            variant="default"
            icon={<LockKeyhole className="size-3.5" aria-hidden="true" />}
            onClick={onLock}
          >
            {t("Lock now")}
          </Button>
        </div>

        {idleError && (
          <p role="alert" className="mt-3 border-s-2 border-danger ps-3 text-label leading-relaxed text-danger">
            {idleError}
          </p>
        )}

        {status.biometricAvailable && (
          <p className="mt-4 flex items-center gap-2 text-label text-ink-3">
            <Fingerprint className="size-3.5 shrink-0" aria-hidden="true" />
            {biometricHint(status.biometricKind)}
          </p>
        )}
      </SettingsGroup>

      <div className="mt-8 border-t border-line pt-5">
        <Button
          variant="quiet"
          size="sm"
          className="px-0 text-ink-2"
          aria-expanded={changeOpen}
          aria-controls="app-lock-change-pin"
          icon={
            <ChevronDown
              className={cn("size-3.5 transition-transform duration-150", changeOpen && "rotate-180")}
              aria-hidden="true"
            />
          }
          onClick={() => setChangeOpen((open) => !open)}
        >
          {t("Change PIN")}
        </Button>

        {changeOpen && (
          <form id="app-lock-change-pin" onSubmit={submitChangePin} className="mt-4 flex flex-col gap-4" noValidate>
            <div className="grid max-w-[760px] gap-4 sm:grid-cols-3">
              <Field label={t("Current PIN")} htmlFor="app-lock-current-pin" error={currentError}>
                <Input
                  id="app-lock-current-pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="current-password"
                  maxLength={8}
                  value={currentPin}
                  disabled={changeBusy}
                  onChange={(event) => {
                    setCurrentPin(sanitizePinInput(event.target.value));
                    if (currentError) setCurrentError(null);
                  }}
                />
              </Field>
              <Field label={t("New PIN")} htmlFor="app-lock-change-new-pin" error={newError} hint={t("4 to 8 digits")}>
                <Input
                  id="app-lock-change-new-pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={8}
                  value={newPin}
                  disabled={changeBusy}
                  onChange={(event) => {
                    setNewPin(sanitizePinInput(event.target.value));
                    if (newError) setNewError(null);
                  }}
                />
              </Field>
              <Field label={t("Confirm new PIN")} htmlFor="app-lock-change-confirm-pin" error={confirmError}>
                <Input
                  id="app-lock-change-confirm-pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={8}
                  value={confirmPin}
                  disabled={changeBusy}
                  onChange={(event) => {
                    setConfirmPin(sanitizePinInput(event.target.value));
                    if (confirmError) setConfirmError(null);
                  }}
                />
              </Field>
            </div>

            {changeFormError && (
              <p role="alert" className="border-s-2 border-danger ps-3 text-label leading-relaxed text-danger">
                {changeFormError}
              </p>
            )}

            <div>
              <Button type="submit" variant="primary" loading={changeBusy}>
                {t("Update PIN")}
              </Button>
            </div>
          </form>
        )}
      </div>

      <div className="mt-8 border-t border-line pt-5">
        <h3 className="text-body font-medium text-ink">{t("Turn off app lock")}</h3>
        <p className="mt-1 max-w-[62ch] text-meta leading-relaxed text-ink-3">
          {t("Ludex will open without asking for a PIN on this computer. Your current PIN is required.")}
        </p>
        <div className="mt-4">
          <Button
            variant="danger"
            onClick={() => {
              setDisableError(null);
              setDisablePin("");
              setDisableOpen(true);
            }}
          >
            {t("Turn off app lock")}
          </Button>
        </div>
      </div>

      <Dialog
        open={disableOpen}
        onOpenChange={(open) => {
          if (disableBusy) return;
          setDisableOpen(open);
          if (!open) {
            setDisablePin("");
            setDisableError(null);
          }
        }}
        title={t("Turn off app lock")}
        description={t("Enter your current PIN to confirm. Ludex will stop asking for a PIN on this computer.")}
        size="sm"
        dismissible={!disableBusy}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDisableOpen(false)} disabled={disableBusy}>
              {t("Cancel")}
            </Button>
            <Button variant="danger" onClick={() => void submitDisable()} loading={disableBusy} disabled={disableBusy}>
              {t("Turn off")}
            </Button>
          </>
        }
      >
        <form onSubmit={submitDisable} className="flex flex-col gap-4" noValidate>
          <Field label={t("Current PIN")} htmlFor="app-lock-disable-pin" error={disableError}>
            <Input
              id="app-lock-disable-pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              autoFocus
              value={disablePin}
              disabled={disableBusy}
              onChange={(event) => {
                setDisablePin(sanitizePinInput(event.target.value));
                if (disableError) setDisableError(null);
              }}
            />
          </Field>
        </form>
      </Dialog>
    </div>
  );
}
