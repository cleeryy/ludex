import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, setApiBase, tokenStore, UNAUTHORIZED_EVENT } from "@/lib/api";
import { ApiError } from "@/lib/http";
import { isNative, native } from "@/lib/native";
import { qk } from "@/lib/query-keys";
import { bootstrapBrowserServer } from "@/lib/servers";
import type { AuthResult, SetupStatus, User } from "@/lib/types";
import { applyAccountLocale, applyServerDefaultLocale, chooseAccountLocale, t } from "@/lib/i18n";

interface AuthValue {
  user: User | null;
  token: string | null;
  ready: boolean;
  bootError: string | null;
  setup: SetupStatus | null;
  nativeFirstRun: boolean;
  /** Desktop: active server mode from native settings; null in the browser. */
  serverMode: "local" | "remote" | null;
  /** Desktop: active server URL from native settings; null in the browser. */
  serverUrl: string | null;
  /**
   * Keeps `/login` mounted after a successful sign-in while a desktop handoff
   * finishes (#157); the router redirects authenticated users otherwise.
   */
  holdLogin: boolean;
  setHoldLogin: (hold: boolean) => void;
  adoptSession: (args: { serverUrl: string; token: string; user?: User }) => Promise<void>;
  /**
   * Password step. Returns `{ mfaRequired: true }` without signing in when the
   * account has a second factor (#166); the caller then asks for the code.
   */
  signIn: (username: string, password: string) => Promise<AuthResult>;
  /** Second step of a 2FA login (#166). */
  completeMfaSignIn: (challengeToken: string, code: string) => Promise<void>;
  /** Redeems an invitation link and signs the new account in (#166). */
  acceptInvitation: (
    token: string,
    body: { username: string; password: string },
  ) => Promise<void>;
  signInWithOidc: (code: string) => Promise<void>;
  completeSetup: (body: { username: string; password: string; serverName?: string }) => Promise<void>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
  /**
   * Persists the wizard preference (#119). The local account is updated first
   * so the UI never blocks on the request; a failed write keeps the optimistic
   * value for this session and retries on the next explicit action.
   */
  updateOnboarding: (body: { completed?: boolean; step?: number }) => Promise<void>;
  /**
   * Persists the account interface language (#188). `null` clears it so the
   * account follows the server default again; the UI applies it immediately.
   */
  updateLocale: (locale: string | null) => Promise<void>;
  retryBoot: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(() => tokenStore.get());
  const [setup, setSetup] = useState<SetupStatus | null>(null);
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [nativeFirstRun, setNativeFirstRun] = useState(false);
  const [serverMode, setServerMode] = useState<"local" | "remote" | null>(null);
  const [serverUrl, setServerUrl] = useState<string | null>(null);
  const [holdLogin, setHoldLogin] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const queryClient = useQueryClient();

  const retryBoot = useCallback(() => {
    setBootError(null);
    setUser(null);
    setToken(tokenStore.get());
    setServerMode(null);
    setServerUrl(null);
    setReady(false);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function boot() {
      try {
        // #24: a browser can follow several saved servers; point the client at
        // the active one before the first request.
        if (!isNative()) bootstrapBrowserServer();
        if (isNative()) {
          const settings = await native.getSettings();
          setServerMode(settings?.mode ?? null);
          setServerUrl(settings?.serverUrl ?? null);
          if (settings?.serverUrl) setApiBase(settings.serverUrl);
          if (settings?.token) tokenStore.set(settings.token);
          else if (settings?.mode === "remote") tokenStore.clear();

          // First run in the desktop app: no embedded server yet, so there is
          // nothing to call. The setup wizard starts it (or connects to one).
          if (!settings?.serverUrl) {
            if (!cancelled) {
              setNativeFirstRun(true);
              setSetup({ needsSetup: true, serverName: "Ludex", version: "0.2.0" });
              setReady(true);
            }
            return;
          }
        }
        const status = await api.setupStatus();
        if (cancelled) return;
        setSetup(status);

        // #188: the public config carries the server default language, which
        // the login/setup screens use before any account exists. The cache is
        // written first so a reload bootstraps without a flash.
        try {
          const config = await api.config();
          if (!cancelled) await applyServerDefaultLocale(config.defaultLocale);
        } catch {
          /* older server or offline: keep the cached/browser locale */
        }

        const current = tokenStore.get();
        if (current) {
          try {
            const me = await api.me();
            if (cancelled) return;
            setUser(me);
            setToken(current);
            await applyAccountLocale(me.locale);
          } catch (cause) {
            tokenStore.clear();
            if (!cancelled) {
              setToken(null);
              setUser(null);
            }
            // Keep the cached account language when the server is merely
            // unreachable (the desktop must still boot in the last language);
            // drop it when the session is actually rejected.
            const rejected = cause instanceof ApiError && cause.status === 401;
            if (rejected) await applyAccountLocale(null);
          }
        } else {
          await applyAccountLocale(null);
        }
        if (!cancelled) setReady(true);
      } catch (error) {
        if (cancelled) return;
        setBootError(error instanceof Error ? error.message : t("Cannot reach the server"));
        setReady(true);
      }
    }

    void boot();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  useEffect(() => {
    const onUnauthorized = () => {
      setUser(null);
      setToken(null);
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  /** Stores a completed sign-in in the token store and in memory. */
  const adoptAuthResult = useCallback((result: AuthResult) => {
    const { token: nextToken, user: nextUser } = result;
    if (!nextToken || !nextUser) return false;
    tokenStore.set(nextToken);
    setToken(nextToken);
    setUser(nextUser);
    setSetup((current) => (current ? { ...current, needsSetup: false } : current));
    // #188: cache and apply the account language as soon as login answers.
    void applyAccountLocale(nextUser.locale);
    return true;
  }, []);

  /**
   * Desktop: mirror a completed sign-in into the native session.
   *
   * The webview keeps its own token store for API requests, but the native
   * cloud-save sync reads the active profile secret. Without this call a
   * re-login left the desktop copy on the old JWT and automatic backup answered
   * 401 while the page still worked.
   */
  const persistNativeSession = useCallback(async (serverUrl: string, nextToken: string) => {
    if (!isNative() || !serverUrl) return;
    try {
      await native.persistSession(serverUrl, nextToken);
    } catch {
      // The webview session still works; the cloud saves panel asks for a new
      // sign-in instead of retrying with the stale desktop copy.
    }
  }, []);

  /** Desktop: persist a fresh token against the server the shell is on. */
  const persistNativeToken = useCallback(async (nextToken: string) => {
    if (!isNative()) return;
    try {
      const current = await native.getSettings();
      if (current?.serverUrl) await native.persistSession(current.serverUrl, nextToken);
    } catch {
      // Same as above: the page keeps working for this run.
    }
  }, []);

  const signIn = useCallback(
    async (username: string, password: string) => {
      const result = await api.login({ username, password });
      adoptAuthResult(result);
      if (result.token) await persistNativeToken(result.token);
      return result;
    },
    [adoptAuthResult, persistNativeToken],
  );

  const completeMfaSignIn = useCallback(
    async (challengeToken: string, code: string) => {
      const result = await api.loginMfa({ challengeToken, code });
      if (!adoptAuthResult(result)) {
        throw new Error(t("The sign-in challenge was not accepted. Start again."));
      }
      if (result.token) await persistNativeToken(result.token);
    },
    [adoptAuthResult, persistNativeToken],
  );

  const acceptInvitation = useCallback(
    async (inviteToken: string, body: { username: string; password: string }) => {
      const result = await api.acceptInvitation(inviteToken, body);
      if (!adoptAuthResult(result)) {
        throw new Error(t("The invitation was not accepted."));
      }
      if (result.token) await persistNativeToken(result.token);
    },
    [adoptAuthResult, persistNativeToken],
  );

  const signInWithOidc = useCallback(
    async (code: string) => {
      const result = await api.oidcExchange(code);
      if (!adoptAuthResult(result)) {
        throw new Error(t("The server did not return a session."));
      }
      // Desktop SSO (#157): the exchanged session must reach the active server
      // profile (its token goes to the OS keychain or the local secret store), so
      // signing in on the login screen survives a restart.
      if (result.token) await persistNativeToken(result.token);
    },
    [adoptAuthResult, persistNativeToken],
  );

  const completeSetup = useCallback(
    async (body: { username: string; password: string; serverName?: string }) => {
      const result = await api.setup(body);
      if (!adoptAuthResult(result)) {
        throw new Error(t("The server did not return a session."));
      }
      setSetup((current) =>
        current
          ? { ...current, needsSetup: false, serverName: body.serverName || current.serverName }
          : current,
      );
    },
    [adoptAuthResult],
  );

  const signOut = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      /* the token is discarded either way */
    }
    tokenStore.clear();
    setToken(null);
    setUser(null);
    // Desktop: the native session is a second copy of the same token. Leaving
    // it behind kept automatic backup uploading after sign-out. The profile row
    // (URL, label, username) survives, so the next sign-in targets the same
    // server, and the queued uploads are cleared with it.
    if (isNative()) {
      try {
        await native.clearSession();
      } catch {
        // The local sign-out still proceeds; the sync will report the stale
        // session instead of uploading silently.
      }
      // A signed-out desktop must not render the previous account's save state
      // from the query cache before it refetches.
      queryClient.removeQueries({ queryKey: qk.cloudSaveStatus.root });
      queryClient.removeQueries({ queryKey: qk.saves.root });
      queryClient.removeQueries({ queryKey: qk.saveRestorePoints.root });
    }
    // #188: the next visitor on this device must not inherit the account
    // language; the server/browser default applies again.
    await applyAccountLocale(null);
  }, [queryClient]);

  /**
   * Desktop: re-read the active server mode and URL after settings changed
   * (the first-run wizard saves the remote server before adopting its session).
   */
  const refreshNativeServer = useCallback(async (fallbackUrl?: string) => {
    if (!isNative()) return;
    try {
      const settings = await native.getSettings();
      if (settings) {
        setServerMode(settings.mode ?? null);
        setServerUrl(settings.serverUrl || fallbackUrl || null);
      } else if (fallbackUrl) {
        setServerUrl(fallbackUrl);
      }
    } catch {
      if (fallbackUrl) setServerUrl(fallbackUrl);
    }
  }, []);

  const adoptSession = useCallback(async ({ serverUrl, token: nextToken, user: nextUser }: { serverUrl: string; token: string; user?: User }) => {
    setApiBase(serverUrl);
    tokenStore.set(nextToken);
    setToken(nextToken);
    // Desktop: the native sync engine reads its own copy of the session; a
    // sign-in that only reached the webview store left it on the old token.
    await persistNativeSession(serverUrl, nextToken);
    // A remote server is saved before its session is adopted; refresh the
    // active mode/URL so the login screen knows which handoff to run next.
    await refreshNativeServer(serverUrl);
    if (nextUser) {
      setUser(nextUser);
      await applyAccountLocale(nextUser.locale);
    } else {
      const me = await api.me();
      setUser(me);
      await applyAccountLocale(me.locale);
    }
    setNativeFirstRun(false);
    setSetup((current) => ({ needsSetup: false, serverName: current?.serverName ?? "Ludex", version: current?.version ?? "0.2.0" }));
    setReady(true);
  }, [persistNativeSession, refreshNativeServer]);

  const refreshUser = useCallback(async () => {
    const me = await api.me();
    setUser(me);
    await applyAccountLocale(me.locale);
  }, []);

  const updateLocale = useCallback(async (locale: string | null) => {
    const next = await api.updateAccountProfile({ locale });
    setUser(next);
    // An explicit account choice also drops a per-device override, so the
    // picker never leaves the UI on a language the user just moved away from.
    await chooseAccountLocale(next.locale);
  }, []);

  const updateOnboarding = useCallback(async (body: { completed?: boolean; step?: number }) => {
    setUser((current) => {
      if (!current) return current;
      return {
        ...current,
        onboardingStep: body.step ?? current.onboardingStep,
        onboardingCompletedAt:
          body.completed === undefined
            ? current.onboardingCompletedAt
            : body.completed
              ? new Date().toISOString()
              : null,
      };
    });
    try {
      const next = await api.updateOnboarding(body);
      setUser(next);
    } catch {
      // Offline or old server: the optimistic value stands for this session.
    }
  }, []);

  const value = useMemo(
    () => ({ user, token, ready, bootError, setup, nativeFirstRun, serverMode, serverUrl, holdLogin, setHoldLogin, adoptSession, signIn, completeMfaSignIn, acceptInvitation, signInWithOidc, completeSetup, signOut, refreshUser, updateOnboarding, updateLocale, retryBoot }),
    [user, token, ready, bootError, setup, nativeFirstRun, serverMode, serverUrl, holdLogin, adoptSession, signIn, completeMfaSignIn, acceptInvitation, signInWithOidc, completeSetup, signOut, refreshUser, updateOnboarding, updateLocale, retryBoot],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}

export function useIsEditor(): boolean {
  const { user } = useAuth();
  return user?.role === "admin" || user?.role === "editor";
}

export function useIsAdmin(): boolean {
  const { user } = useAuth();
  return user?.role === "admin";
}
