import { useState, type FormEvent } from "react";
import { CheckCircle2 } from "lucide-react";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/http";
import { t } from "@/lib/i18n";
import { AuthLayout } from "@/components/auth-layout";
import { Button, Field, Input } from "@/components/ui/controls";

/**
 * Device approval (M6-B.3). Behind the existing session: the player opens
 * this page on a phone or computer, types the 6-char code the console shows,
 * and the console polls itself signed in through the desktop-handoff claim.
 * No new public page, no new auth surface.
 */
export function PairScreen() {
  const [code, setCode] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const normalized = code.trim().toUpperCase();
    if (normalized.length !== 6) {
      setError(t("Enter the 6-character code shown on the console."));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.approveDevicePairing(normalized);
      setDone(true);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      statement={t("Pair a console")}
      note={t("Enter the code shown on the console to sign it in as you.")}
    >
      {done ? (
        <p className="flex items-center gap-2 text-bp-body text-ok" role="status">
          <CheckCircle2 className="size-5 shrink-0" aria-hidden="true" />
          {t("Device paired. You can go back to the console.")}
        </p>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={submit}>
          <h1 className="text-title font-semibold text-ink">{t("Pair a console")}</h1>
          <Field label={t("Pairing code")} htmlFor="pair-code">
            <Input
              id="pair-code"
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              placeholder="ABC234"
              autoComplete="off"
              autoFocus
              maxLength={6}
              aria-invalid={error ? true : undefined}
            />
          </Field>
          {error && (
            <p role="alert" className="text-bp-meta text-danger">
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" size="lg" disabled={busy}>
            {busy ? t("Pairing…") : t("Pair device")}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
