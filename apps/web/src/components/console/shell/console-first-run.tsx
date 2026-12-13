import { useEffect, useRef, useState } from "react";
import { t, tn } from "@/lib/i18n";
import { api } from "@/lib/api";
import { useAuth } from "@/state/auth";
import { Wordmark } from "@/components/brand";
import { Button } from "@/components/ui/controls";
import { useInputScope } from "@/components/console/input/input-provider";
import { useConsoleDisplay, UI_SCALES, UNDERSCANS, cycleValue } from "@/components/console/shell/use-console-display";
import { DisplayPreview } from "@/components/console/settings/DisplayPreview";
import type { DevicePairing } from "@/lib/types";

/**
 * First-run pairing and display step (M6-C).
 *
 * The signed-out gate defaults to pairing: a 6-char code at 56u, the server
 * address beneath it, a polling indicator and the minutes left. The pad only
 * needs one choice — continue with an account instead (the OSK form).
 * Redeeming reuses the desktop handoff exactly: poll `claim { state }`, then
 * `oidc/exchange` — the server's only token issuer.
 */

export const FIRST_RUN_KEY = "ludex.console.firstRunDone";

export function firstRunDone(): boolean {
  try {
    return localStorage.getItem(FIRST_RUN_KEY) === "1";
  } catch {
    return false;
  }
}

export function markFirstRunDone() {
  try {
    localStorage.setItem(FIRST_RUN_KEY, "1");
  } catch {
    /* a private window keeps the session-only step */
  }
}

function minutesLeft(expiresAt: string): number {
  return Math.max(0, Math.ceil((Date.parse(expiresAt) - Date.now()) / 60_000));
}

export function PairingGate({ onUseAccount, serverAddress }: { onUseAccount: () => void; serverAddress: string }) {
  const { signInWithOidc } = useAuth();
  const [pairing, setPairing] = useState<DevicePairing | null>(null);
  const [claimCode, setClaimCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(Date.now());

  useInputScope({
    id: "console-gate-pairing",
    onAction: (action) => {
      if (action === "confirm" || action === "down") onUseAccount();
    },
    onKey: (event) => {
      if (event.key === "Enter" || event.key === "ArrowDown") {
        onUseAccount();
        return true;
      }
      return false;
    },
  });

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    const start = async () => {
      try {
        const next = await api.createDevicePairing();
        if (cancelled) return;
        setPairing(next);
        setFailed(false);
      } catch {
        if (!cancelled) setFailed(true);
      }
    };
    void start();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!pairing || claimCode) return;
    const interval = Math.max(2000, pairing.intervalSeconds * 1000);
    const timer = window.setInterval(() => {
      setNow(Date.now());
      void (async () => {
        try {
          const claimed = await api.claimDesktopHandoff(pairing.state);
          setClaimCode(claimed);
        } catch {
          if (Date.now() > Date.parse(pairing.expiresAt)) {
            try {
              setPairing(await api.createDevicePairing());
            } catch {
              setFailed(true);
            }
          }
        }
      })();
    }, interval);
    const clock = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(clock);
    };
  }, [pairing, claimCode]);

  useEffect(() => {
    if (!claimCode) return;
    let cancelled = false;
    const tryExchange = async () => {
      try {
        await signInWithOidc(claimCode.code);
      } catch {
        if (!cancelled && Date.now() < Date.parse(claimCode.expiresAt)) {
          window.setTimeout(() => void tryExchange(), 2000);
        }
      }
    };
    void tryExchange();
    return () => {
      cancelled = true;
    };
  }, [claimCode, signInWithOidc]);

  const minutes = pairing ? minutesLeft(pairing.expiresAt) : 5;
  void now;

  return (
    <div className="text-center" data-bp-pairing-gate="true">
      <Wordmark height={48} cut="console" className="text-ink" />
      <h1 className="mt-6 text-bp-hero font-semibold leading-[1.02] tracking-[-0.02em]">
        {t("Sign in with this code.")}
      </h1>
      <p className="mt-3 text-bp-body leading-relaxed text-ink-2">
        {t("Open Ludex on your phone or computer, go to Pair, and enter:")}
      </p>
      <p
        className="mt-6 font-mono font-semibold tracking-[0.18em] text-ink num"
        style={{ fontSize: "calc(var(--bp-u) * 56)" }}
        data-bp-pairing-code="true"
        aria-live="polite"
      >
        {pairing?.code ?? "······"}
      </p>
      <p className="mt-4 text-bp-body text-ink-2 num" data-bp-pairing-address="true">
        {serverAddress}
      </p>
      <p className="mt-6 flex items-center justify-center gap-3 text-bp-meta text-ink-3">
        <span className="bp-dot animate-pulse" aria-hidden="true" />
        {failed
          ? t("Could not reach the server. Retrying…")
          : tn(minutes, "Code valid for 1 minute", "Code valid for {count} minutes")}
      </p>
      <div className="mt-8">
        <Button
          variant="outline"
          size="lg"
          className="bp-button"
          data-focused="true"
          onClick={onUseAccount}
        >
          {t("Or sign in with an account")}
        </Button>
      </div>
    </div>
  );
}

/** The one first-launch step (M6-C.2): Display, then Home. B skips it. */
export function ConsoleFirstRun({ onDone }: { onDone: () => void }) {
  const display = useConsoleDisplay();
  const [stop, setStop] = useState(0);
  const finished = useRef(false);

  const finish = () => {
    if (finished.current) return;
    finished.current = true;
    markFirstRunDone();
    onDone();
  };

  useInputScope({
    id: "console-first-run",
    onAction: (action) => {
      if (action === "back") return finish();
      if (action === "up") setStop((c) => Math.max(0, c - 1));
      else if (action === "down") setStop((c) => Math.min(2, c + 1));
      else if (action === "left" || action === "right") {
        const delta = action === "right" ? 1 : -1;
        if (stop === 0) display.setUiScale(cycleValue(UI_SCALES, display.display.uiScale, delta));
        else if (stop === 1)
          display.setUnderscan(cycleValue(UNDERSCANS, display.display.underscan, delta));
      } else if (action === "confirm" && stop === 2) finish();
    },
    onKey: (event) => {
      if (event.key === "Escape") {
        finish();
        return true;
      }
      if (event.key === "ArrowDown") { setStop((c) => Math.min(2, c + 1)); return true; }
      if (event.key === "ArrowUp") { setStop((c) => Math.max(0, c - 1)); return true; }
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        const delta = event.key === "ArrowRight" ? 1 : -1;
        if (stop === 0) display.setUiScale(cycleValue(UI_SCALES, display.display.uiScale, delta));
        else if (stop === 1) display.setUnderscan(cycleValue(UNDERSCANS, display.display.underscan, delta));
        return true;
      }
      if (event.key === "Enter" && stop === 2) {
        finish();
        return true;
      }
      return false;
    },
  });

  const row = (index: number, label: string, value: string) => (
    <div
      data-focused={stop === index ? "true" : undefined}
      className="bp-row flex items-center justify-between gap-4 px-4 py-3"
    >
      <span className="text-bp-body font-medium text-ink">{label}</span>
      <span className="bp-panel px-3 py-1 text-bp-meta text-ink-2">
        <span className="text-ink-3" aria-hidden="true">‹ </span>
        {value}
        <span className="text-ink-3" aria-hidden="true"> ›</span>
      </span>
    </div>
  );

  return (
    <div
      className="bp-root relative grid min-h-dvh place-items-center overflow-hidden bg-bg px-6 text-ink"
      style={display.style}
    >
      <div className="arc-stripe fixed inset-x-0 top-0 z-20" aria-hidden="true" />
      <div className="grain" aria-hidden="true" />
      <div className="relative z-10 w-full max-w-[640px]" data-bp-first-run="true">
        <Wordmark height={48} cut="console" className="text-ink" />
        <h1 className="mt-6 text-bp-hero font-semibold leading-[1.02] tracking-[-0.02em]">
          {t("Make yourself at home.")}
        </h1>
        <p className="mt-2 text-bp-body leading-relaxed text-ink-2">
          {t("Set the size and the safe area for this screen. You can change them later in Settings.")}
        </p>
        <div className="mt-6 flex justify-center">
          <DisplayPreview uiScale={display.display.uiScale} underscan={display.display.underscan} />
        </div>
        <div className="mt-6 flex flex-col gap-2">
          {row(0, t("UI scale"), `${Math.round(display.display.uiScale === "compact" ? 90 : display.display.uiScale === "large" ? 110 : 100)}%`)}
          {row(1, t("Safe area"), display.display.underscan === "wide" ? "7%" : display.display.underscan === "max" ? "9%" : "5%")}
          <Button
            variant="primary"
            size="lg"
            className="bp-button mt-2"
            data-focused={stop === 2 ? "true" : undefined}
            onClick={finish}
          >
            {t("Continue")}
          </Button>
        </div>
      </div>
    </div>
  );
}
