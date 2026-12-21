import { useEffect, useRef, useState } from "react";
import { errorMessage } from "@/lib/http";
import { t } from "@/lib/i18n";
import { native } from "@/lib/native";
import type { OidcLoginPage } from "@/lib/types";
import { useAuth } from "@/state/auth";

/**
 * Desktop browser handoff (#157), shared by the first-run wizard and the
 * desktop login screen.
 *
 * The desktop app opens the server page in the system browser with
 * `?desktop_state=…` and polls the claim endpoint. When the web page hands the
 * session back, the returned single-use code is redeemed through the exchange
 * endpoint — the only place a JWT is issued.
 */

export type BrowserHandoffPhase = "idle" | "starting" | "waiting" | "error";

/**
 * Adds `desktop_state` to the server page returned by `oidc_login_start`. The
 * plain `webLoginUrl` cannot hand a session back, so every URL reopened in the
 * browser goes through this.
 */
export function withDesktopState(webLoginUrl: string, sessionId: string): string {
  const separator = webLoginUrl.includes("?") ? "&" : "?";
  return `${webLoginUrl}${separator}desktop_state=${encodeURIComponent(sessionId)}`;
}

/** Plain server page used when `oidc_login_start` never returned a URL. */
export function fallbackWebLoginUrl(
  serverUrl: string | null | undefined,
  page: OidcLoginPage,
): string | null {
  const trimmed = serverUrl?.trim().replace(/\/$/, "");
  if (!trimmed) return null;
  return `${trimmed}/#/${page}`;
}

export interface BrowserHandoffOptions {
  /** Candidate or active server; omitted lets the desktop use its settings. */
  serverUrl?: string | null;
  /** Server page to open: the sign-in form (default) or first-run setup. */
  page?: OidcLoginPage;
  /** Start the handoff as soon as the calling component mounts. */
  autoStart?: boolean;
  /** Copy used when the poll fails without an actionable server message. */
  fallbackError: string;
  /** Runs after the exchanged session has been stored by the auth context. */
  onDone: () => void | Promise<void>;
}

export interface BrowserHandoffState {
  phase: BrowserHandoffPhase;
  message: string | null;
  /** Plain page returned by `oidc_login_start`, without the desktop state. */
  webLoginUrl: string | null;
  /** Exact page opened in the browser, including `desktop_state`. */
  handoffUrl: string | null;
  start: () => Promise<void>;
  cancel: () => void;
  fail: (detail: string) => void;
}

export function useBrowserHandoff({
  serverUrl,
  page = "login",
  autoStart = false,
  fallbackError,
  onDone,
}: BrowserHandoffOptions): BrowserHandoffState {
  const { signInWithOidc } = useAuth();
  const [phase, setPhase] = useState<BrowserHandoffPhase>(autoStart ? "starting" : "idle");
  const [message, setMessage] = useState<string | null>(null);
  const [webLoginUrl, setWebLoginUrl] = useState<string | null>(null);
  const [handoffUrl, setHandoffUrl] = useState<string | null>(null);

  const optionsRef = useRef({ serverUrl, page, fallbackError, onDone });
  optionsRef.current = { serverUrl, page, fallbackError, onDone };

  const aliveRef = useRef(true);
  const startedRef = useRef(false);
  const sessionRef = useRef<string | null>(null);
  const generationRef = useRef(0);

  const run = async () => {
    const generation = ++generationRef.current;
    setPhase("starting");
    setMessage(null);
    setWebLoginUrl(null);
    setHandoffUrl(null);
    const options = optionsRef.current;
    try {
      const start = await native.oidcLoginStart(options.serverUrl ?? undefined, options.page);
      if (!aliveRef.current || generation !== generationRef.current) {
        void native.oidcLoginCancel(start.sessionId).catch(() => {});
        return;
      }
      sessionRef.current = start.sessionId;
      setWebLoginUrl(start.webLoginUrl);
      setHandoffUrl(withDesktopState(start.webLoginUrl, start.sessionId));
      setPhase("waiting");

      const poll = await native.oidcLoginPoll(start.sessionId);
      if (!aliveRef.current || generation !== generationRef.current) return;
      sessionRef.current = null;

      if (poll.status === "claimed" && poll.code) {
        // The exchange stays the only place a token is issued (#157).
        await signInWithOidc(poll.code);
        await options.onDone();
        return;
      }
      setPhase("error");
      if (poll.status === "cancelled") {
        setMessage(t("Sign-in cancelled."));
      } else if (poll.status === "expired") {
        setMessage(poll.message ?? t("The sign-in window expired. Start again from Ludex."));
      } else {
        setMessage(poll.message ?? options.fallbackError);
      }
    } catch (cause) {
      if (!aliveRef.current || generation !== generationRef.current) return;
      sessionRef.current = null;
      setPhase("error");
      // If the browser never opened there is no claim URL; keep a plain server
      // page so the fallback action still has a target.
      setWebLoginUrl((current) => current ?? fallbackWebLoginUrl(options.serverUrl, options.page));
      const detail = errorMessage(cause);
      setMessage(detail === t("Something went wrong") ? options.fallbackError : detail);
    }
  };

  useEffect(() => {
    aliveRef.current = true;
    // React StrictMode runs the effect twice in development; the handoff must
    // open one browser page and one poll, so only the first run starts it.
    if (autoStart && !startedRef.current) {
      startedRef.current = true;
      void run();
    }
    return () => {
      aliveRef.current = false;
      // StrictMode runs setup → cleanup → setup synchronously: cancel only when
      // no later setup revived the component (real unmount or stage change).
      queueMicrotask(() => {
        if (aliveRef.current) return;
        const session = sessionRef.current;
        sessionRef.current = null;
        if (session) void native.oidcLoginCancel(session).catch(() => {});
      });
    };
    // `run` reads the latest options from optionsRef; retries call it directly.
  }, []);

  /** Stop the pending poll; the caller decides whether to stay mounted. */
  const cancel = () => {
    generationRef.current += 1;
    const session = sessionRef.current;
    sessionRef.current = null;
    if (session) void native.oidcLoginCancel(session).catch(() => {});
    setPhase("idle");
    setMessage(null);
    setWebLoginUrl(null);
    setHandoffUrl(null);
  };

  /** Surface a failure raised outside the poll (for example a refused open). */
  const fail = (detail: string) => {
    setPhase("error");
    setMessage(detail);
  };

  return { phase, message, webLoginUrl, handoffUrl, start: run, cancel, fail };
}
