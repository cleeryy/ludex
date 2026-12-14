import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { errorMessage } from "@/lib/http";
import { t, tn } from "@/lib/i18n";
import { useAuth } from "@/state/auth";
import { useSettings } from "@/state/settings";
import { Wordmark } from "@/components/brand";
import { Button, Field, Input } from "@/components/ui/controls";
import { BUILTIN_THEMES, cssVarsFor } from "@/theme/registry";
import {
  DEFAULT_CONSOLE_ROOM,
  cabinetTokens,
  consoleRoomAttributes,
  type ConsoleRoomSettings,
} from "@/theme/console-room";
import { InputProvider, useInputScope } from "@/components/console/input/input-provider";
import { GATE_KEYS_FLAT, GateKeyGrid, gateKeyRowOf, moveGateKey } from "./gate-keyboard";
import { applySearchKey } from "@/components/console/search";
import { getApiBase } from "@/lib/api";
import { useInstalledGames } from "@/lib/hooks";
import { PairingGate } from "./console-first-run";

/**
 * Pad-driven Console gates (M6-A).
 *
 * Booting is a skeleton the shape of the stage and rail; signed out is a
 * 10-foot sign-in on the Cabinet material with the pad (fields + the shared
 * on-screen keyboard); no server, setup and offline say so and name the
 * server address and the working retry. The gates wear the Cabinet's default
 * room, because they render before the shell and before the player's own room
 * is known, and each mounts its own InputProvider scope: a console that boots
 * cold must be drivable by the pad alone.
 */

/** The Cabinet tokens a gate can render without the shell (#268). */
function useGateMaterial(settings: ConsoleRoomSettings = DEFAULT_CONSOLE_ROOM) {
  const { tokens, resolved } = useSettings();
  const lightTokens = BUILTIN_THEMES.find((theme) => theme.id === "bauhaus")?.tokens ?? tokens;
  const darkTokens = BUILTIN_THEMES.find((theme) => theme.id === "speranza")?.tokens ?? tokens;
  return {
    style: cssVarsFor(
      cabinetTokens({ settings, tokens, lightTokens, darkTokens, mode: resolved }),
    ),
    attributes: consoleRoomAttributes(settings),
  };
}

/** The console's own boot frame: stage + rail silhouette, never a spinner. */
export function ConsoleBoot() {
  const material = useGateMaterial();
  return (
    <div
      className="bp-root relative flex h-dvh flex-col overflow-hidden bg-bg text-ink"
      style={material.style}
      {...material.attributes}
      aria-busy="true"
    >
      <div className="arc-stripe relative z-20" aria-hidden="true" />
      <div
        data-bp-bleed-top="true"
        className="relative z-10 flex shrink-0 items-center justify-between border-b bp-chrome bp-pad-x"
      >
        <Wordmark height={28} cut="console" />
        <span className="bp-dot" aria-hidden="true" />
      </div>
      <div className="relative z-10 flex min-h-0 flex-1 flex-col gap-4 p-6 sm:flex-row sm:p-10">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <span className="h-[calc(var(--bp-u)*8)] w-32 rounded-full bg-line" />
          <span className="h-[calc(var(--bp-u)*96)] w-full max-w-[640px] rounded-[var(--bp-radius-object)] bg-surface-2/60" />
          <div className="mt-auto flex gap-3">
            <span className="h-[calc(var(--bp-u)*64)] w-28 rounded-[var(--bp-radius-cover)] bg-surface-2/70" />
            <span className="h-[calc(var(--bp-u)*64)] w-28 rounded-[var(--bp-radius-cover)] bg-line/70" />
          </div>
        </div>
        <div className="flex gap-[var(--bp-rail-gap)] sm:w-[42%] sm:max-w-[520px]">
          {[0, 1, 2].map((index) => (
            <span
              key={index}
              className="aspect-[2/3] flex-1 rounded-[var(--bp-radius-cover)] bg-surface-2/50"
            />
          ))}
        </div>
      </div>
      <div className="relative z-10 h-[calc(var(--bp-u)*40)] border-t bp-chrome" />
      <span className="sr-only">{t("Opening the library")}</span>
    </div>
  );
}

function ConsoleGateFrame({ children, kind }: { children: ReactNode; kind: string }) {
  const material = useGateMaterial();
  return (
    <InputProvider>
      <div
        className="bp-root relative flex min-h-dvh flex-col items-center justify-center overflow-y-auto bg-bg px-6 py-[var(--bp-safe-y)] text-ink"
        style={material.style}
        {...material.attributes}
        data-bp-gate={kind}
      >
        <div className="arc-stripe fixed inset-x-0 top-0 z-20" aria-hidden="true" />
        <div className="grain" aria-hidden="true" />
        <div className="relative z-10 w-full max-w-[640px]">{children}</div>
      </div>
    </InputProvider>
  );
}

/** One-action pad scope for the simple gates (Retry / Play offline). */
function useGateButtons(actions: Array<() => void>) {
  const [index, setIndex] = useState(0);
  const clamped = Math.min(index, Math.max(0, actions.length - 1));
  useInputScope({
    id: "console-gate",
    onAction: (action) => {
      if (action === "confirm") actions[clamped]?.();
      else if (action === "down" || action === "right")
        setIndex((current) => Math.min(actions.length - 1, current + 1));
      else if (action === "up" || action === "left") setIndex((current) => Math.max(0, current - 1));
    },
    onKey: (event) => {
      if (event.key === "Enter") {
        actions[clamped]?.();
        return true;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowRight") {
        setIndex((current) => Math.min(actions.length - 1, current + 1));
        return true;
      }
      if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
        setIndex((current) => Math.max(0, current - 1));
        return true;
      }
      return false;
    },
  });
  return { index: clamped, setIndex };
}

/** The server did not answer. The message stays selectable, like the desktop. */
export function ConsoleNoServer({ message }: { message: string }) {
  return (
    <ConsoleGateFrame kind="no-server">
      <NoServerGate message={message} />
    </ConsoleGateFrame>
  );
}

function NoServerGate({ message }: { message: string }) {
  const { retryBoot } = useAuth();
  const { index } = useGateButtons([retryBoot]);
  return (
    <>
      <Wordmark height={48} cut="console" className="text-ink" />
      <h1 className="mt-6 text-bp-hero font-semibold leading-[1.02] tracking-[-0.02em]">
        {t("The server did not answer")}
      </h1>
      <p className="mt-3 text-bp-body leading-relaxed text-ink-2">{message}</p>
      <p className="mt-2 text-bp-meta leading-relaxed text-ink-3">
        {t("Check that the Ludex server is running, then try again.")}
      </p>
      <div className="mt-6">
        <Button
          variant="primary"
          size="lg"
          className="bp-button"
          data-focused={index === 0 ? "true" : undefined}
          onClick={retryBoot}
        >
          {t("Try again")}
        </Button>
      </div>
    </>
  );
}

/** Offline: installed games stay playable when the device has any. */
export function ConsoleOffline({ onRetry }: { onRetry: () => void }) {
  return (
    <ConsoleGateFrame kind="offline">
      <OfflineGate onRetry={onRetry} />
    </ConsoleGateFrame>
  );
}

function OfflineGate({ onRetry }: { onRetry: () => void }) {
  const installed = useInstalledGames().data ?? [];
  const count = installed.length;
  const actions = count > 0 ? [onRetry, onRetry] : [onRetry];
  const { index, setIndex } = useGateButtons(actions);
  return (
    <>
      <Wordmark height={48} cut="console" className="text-ink" />
      <div className="mt-6 flex items-center gap-3">
        <span className="bp-dot" data-tone="muted" aria-hidden="true" />
        <h1 className="text-bp-hero font-semibold leading-[1.02] tracking-[-0.02em]">
          {t("This device is offline.")}
        </h1>
      </div>
      <p className="mt-3 text-bp-body leading-relaxed text-ink-2">
        {count > 0
          ? tn(count, "1 installed game still plays", "{count} installed games still play")
          : t("Check the network, then try again.")}
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          size="lg"
          className="bp-button"
          data-focused={index === 0 ? "true" : undefined}
          onClick={onRetry}
          onPointerEnter={() => setIndex(0)}
        >
          {t("Try again")}
        </Button>
        {count > 0 && (
          <Button
            variant="outline"
            size="lg"
            className="bp-button"
            data-focused={index === 1 ? "true" : undefined}
            onClick={onRetry}
            onPointerEnter={() => setIndex(1)}
          >
            {t("Play offline")}
          </Button>
        )}
      </div>
    </>
  );
}

/** The server address as the player must type it on another device. */
export function serverAddressLabel(): string {
  try {
    const base = getApiBase();
    return new URL(base).host || base;
  } catch {
    return typeof window !== "undefined" ? window.location.host : "";
  }
}

/** Server not configured yet: name the address, then offer the retry. */
export function ConsoleNeedsSetup() {
  return (
    <ConsoleGateFrame kind="setup">
      <NeedsSetupGate />
    </ConsoleGateFrame>
  );
}

function NeedsSetupGate() {
  const { retryBoot } = useAuth();
  const { index } = useGateButtons([retryBoot]);
  const address = serverAddressLabel();
  return (
    <>
      <Wordmark height={48} cut="console" className="text-ink" />
      <h1 className="mt-6 text-bp-hero font-semibold leading-[1.02] tracking-[-0.02em]">
        {t("Set up Ludex on the server before using the console.")}
      </h1>
      <p className="mt-3 text-bp-body leading-relaxed text-ink-2">
        {t("Finish the setup at this address from another device.")}
      </p>
      <p className="mt-4 break-all text-bp-body font-semibold text-ink num" data-bp-server-address="true">
        {address}
      </p>
      <div className="mt-6">
        <Button
          variant="primary"
          size="lg"
          className="bp-button"
          data-focused={index === 0 ? "true" : undefined}
          onClick={retryBoot}
        >
          {t("Try again")}
        </Button>
      </div>
    </>
  );
}

type GateField = "username" | "password" | "code";

/** The console's own sign-in, pad-first: fields plus the shared OSK (M6-A.1). */
export function ConsoleSignedOut() {
  const [mode, setMode] = useState<"pair" | "form">("pair");
  return (
    <ConsoleGateFrame kind="signed-out">
      {mode === "pair" ? (
        <PairingGate serverAddress={serverAddressLabel()} onUseAccount={() => setMode("form")} />
      ) : (
        <SignedOutGate onPair={() => setMode("pair")} />
      )}
    </ConsoleGateFrame>
  );
}

function SignedOutGate({ onPair }: { onPair: () => void }) {
  const { signIn, completeMfaSignIn, setup } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zone, setZone] = useState<"form" | "keys">("form");
  const [formIndex, setFormIndex] = useState(0);
  const [keyIndex, setKeyIndex] = useState(0);
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  const fields: GateField[] = challenge ? ["code"] : ["username", "password"];
  const stops = [...fields, "submit" as const];
  const activeStop = stops[Math.min(formIndex, stops.length - 1)] ?? "username";
  const activeField: GateField = activeStop === "submit" ? (fields.at(-1) ?? "username") : activeStop;

  const read = (field: GateField) =>
    field === "username" ? username : field === "password" ? password : code;
  const write = (field: GateField, value: string) => {
    if (field === "username") setUsername(value);
    else if (field === "password") setPassword(value);
    else setCode(value);
  };

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (challenge) {
        await completeMfaSignIn(challenge, code.trim());
      } else {
        const result = await signIn(username.trim(), password);
        if (result.mfaRequired && result.challengeToken) {
          setChallenge(result.challengeToken);
          setFormIndex(0);
          setZone("form");
        }
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submit();
  };

  const pressKey = (key: string) => {
    write(activeField, applySearchKey(read(activeField), key));
  };

  // DOM focus follows the form zone; the keyboard zone owns its own ring, so
  // only one input model is ever visible.
  useEffect(() => {
    if (zone !== "form") return;
    const target =
      activeStop === "username"
        ? usernameRef.current
        : activeStop === "password"
          ? passwordRef.current
          : activeStop === "code"
            ? codeRef.current
            : null;
    target?.focus({ preventScroll: true });
  }, [zone, activeStop]);

  const move = (direction: "left" | "right" | "up" | "down") => {
    if (zone === "keys") {
      if (direction === "up" && gateKeyRowOf(keyIndex) === 0) {
        setZone("form");
        setFormIndex(stops.length - 1);
        return;
      }
      setKeyIndex((current) => moveGateKey(current, direction));
      return;
    }
    if (direction === "down") {
      if (formIndex >= stops.length - 1) setZone("keys");
      else setFormIndex((current) => current + 1);
    } else if (direction === "up") {
      setFormIndex((current) => Math.max(0, current - 1));
    }
  };

  const confirm = () => {
    if (zone === "keys") {
      const key = GATE_KEYS_FLAT[keyIndex];
      if (key) pressKey(key);
      return;
    }
    if (activeStop === "submit") void submit();
    else setZone("keys");
  };

  useInputScope({
    id: "console-gate-signin",
    onAction: (action) => {
      if (action === "down" || action === "up" || action === "left" || action === "right")
        move(action);
      else if (action === "confirm") confirm();
      else if (action === "back") {
        if (zone === "keys") setZone("form");
        else if (formIndex === 0) onPair();
      }
    },
    onKey: (event) => {
      if (event.key === "ArrowDown") { move("down"); return true; }
      if (event.key === "ArrowUp") { move("up"); return true; }
      if (event.key === "ArrowLeft") { move("left"); return true; }
      if (event.key === "ArrowRight") { move("right"); return true; }
      if (event.key === "Enter") {
        event.preventDefault();
        confirm();
        return true;
      }
      if (event.key === "Escape" && zone === "keys") {
        setZone("form");
        return true;
      }
      // A real physical keystroke takes the visible input model back: the
      // keyboard ring hides and the DOM field receives the character.
      if (zone === "keys" && event.key.length === 1) {
        setZone("form");
        setFormIndex(stops.indexOf(activeField) === -1 ? 0 : stops.indexOf(activeField));
      }
      return false;
    },
  });

  return (
    <div className="bp-gate-form">
        <Wordmark height={48} cut="console" className="text-ink" />
        <h1 className="mt-6 text-bp-hero font-semibold leading-[1.02] tracking-[-0.02em]">
          {t("You are signed out.")}
        </h1>
        <p className="mt-2 text-bp-body leading-relaxed text-ink-2">
          {t("Sign in on this device to use the console.")}
        </p>
        <form className="mt-6 flex flex-col gap-4" onSubmit={onSubmit}>
          {challenge ? (
            <Field label={t("Verification code")}>
              <Input
                ref={codeRef}
                value={code}
                onChange={(event) => setCode(event.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                data-focused={zone === "form" && activeStop === "code" ? "true" : undefined}
              />
            </Field>
          ) : (
            <>
              <Field label={t("Username")}>
                <Input
                  ref={usernameRef}
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username"
                  data-focused={zone === "form" && activeStop === "username" ? "true" : undefined}
                />
              </Field>
              <Field label={t("Password")}>
                <Input
                  ref={passwordRef}
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  data-focused={zone === "form" && activeStop === "password" ? "true" : undefined}
                />
              </Field>
            </>
          )}
          {error && (
            <p role="alert" className="flex items-start gap-2 text-bp-meta leading-relaxed text-danger">
              <span className="bp-dot mt-2 shrink-0" aria-hidden="true" />
              {error}
            </p>
          )}
          <div className="flex items-center gap-3">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="bp-button"
              disabled={busy}
              data-focused={zone === "form" && activeStop === "submit" ? "true" : undefined}
            >
              {busy ? t("Signing in…") : t("Sign in")}
            </Button>
            <span className="text-bp-meta text-ink-3">{setup?.serverName ?? "Ludex"}</span>
          </div>
        </form>
        <p className="mt-4">
          <button type="button" className="text-bp-meta text-ink-3 underline-offset-4 hover:text-ink hover:underline" onClick={onPair}>
            {t("Pair with a code instead")}
          </button>
        </p>
        <div className="mt-6">
          <GateKeyGrid
            active={keyIndex}
            visible={zone === "keys"}
            onHighlight={(index) => {
              setKeyIndex(index);
              setZone("keys");
            }}
            onPress={(key) => {
              setZone("keys");
              pressKey(key);
            }}
          />
        </div>
    </div>
  );
}

