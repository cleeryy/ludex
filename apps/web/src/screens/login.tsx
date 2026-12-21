import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, KeyRound, Loader2, RotateCcw } from "lucide-react";
import { api, assetUrl, USING_MOCKS } from "@/lib/api";
import { MOCK_PASSWORD } from "@/lib/mock-credentials";
import { errorMessage } from "@/lib/http";
import { isNative, native } from "@/lib/native";
import { useBrowserHandoff } from "@/lib/browser-handoff";
import {
  createDesktopHandoff,
  forgetDesktopState,
  pendingDesktopState,
  readDesktopStateFromSearch,
  rememberDesktopState,
} from "@/lib/desktop-handoff";
import { useAuth } from "@/state/auth";
import { AuthLayout } from "@/components/auth-layout";
import { BrowserHandoffPanel } from "@/components/browser-handoff";
import { Button, Field, Input } from "@/components/ui/controls";
import { safeRedirectUrl } from "@/lib/safe-url";
import { tr, t } from "@/lib/i18n";
import { qk } from "@/lib/query-keys";

type HandoffPhase = "idle" | "sending" | "done" | "error";

export function LoginScreen() {
  const { serverMode } = useAuth();
  // A remote desktop server signs in only through its web page: the app opens
  // the server login in the system browser and waits for the handoff (#157).
  if (isNative() && serverMode === "remote") return <RemoteDesktopLogin />;
  return <InteractiveLogin />;
}

function RemoteDesktopLogin() {
  const { serverUrl } = useAuth();
  const navigate = useNavigate();
  const handoff = useBrowserHandoff({
    serverUrl,
    page: "login",
    autoStart: true,
    fallbackError: t("The browser sign-in did not finish. Try again."),
    onDone: async () => {
      navigate("/", { replace: true });
    },
  });

  return (
    <AuthLayout
      statement={t("The shelf you actually own.")}
      note={t("Ludex indexes the archives on your server and serves them to your machines. No storefront, no account anywhere else.")}
    >
      <BrowserHandoffPanel
        handoff={handoff}
        url={serverUrl ?? ""}
        title={t("Finish signing in in your browser")}
        description={t("The login page opened in your system browser. This window updates itself when you finish there.")}
        idleActionLabel={t("Try again")}
        onCancel={handoff.cancel}
        note={t("If you only have an SSO account, an administrator must create it on this server before you can sign in here.")}
      />
    </AuthLayout>
  );
}

function InteractiveLogin() {
  const { user, signIn, completeMfaSignIn, signInWithOidc, setup, setHoldLogin, serverUrl } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [oidcBusy, setOidcBusy] = useState(false);
  const [oidcError, setOidcError] = useState<string | null>(null);
  // #166: the password step returns a challenge instead of a session when the
  // account has a second factor.
  const [challenge, setChallenge] = useState<{ token: string; expiresAt?: string } | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [mfaError, setMfaError] = useState<string | null>(null);
  const exchanged = useRef<string | null>(null);
  const handoffStarted = useRef(false);

  // #157: the desktop app opened this page with `?desktop_state=…`. The state
  // must survive the OIDC redirect (the callback only carries `oidc_code`), so
  // it is remembered for this tab and read back after the provider returns.
  const [desktopState] = useState<string | null>(() => {
    const fromUrl = readDesktopStateFromSearch(params);
    return fromUrl ?? pendingDesktopState();
  });
  const [handoffPhase, setHandoffPhase] = useState<HandoffPhase>("idle");
  const [handoffError, setHandoffError] = useState<string | null>(null);

  const config = useQuery({
    queryKey: qk.config,
    queryFn: () => api.config(),
    staleTime: 60_000,
    retry: 0,
  });

  const oidcEnabled = Boolean(config.data?.features.oidc);
  const displayName = config.data?.oidcDisplayName?.trim() || "SSO";
  const code = params.get("oidc_code");

  useEffect(() => {
    if (!desktopState) return;
    rememberDesktopState(desktopState);
    setHoldLogin(true);
    return () => setHoldLogin(false);
  }, [desktopState, setHoldLogin]);

  /**
   * After a successful sign-in, hand the session to the desktop app when this
   * page was opened for it. Without a state, the normal navigation applies and
   * no handoff endpoint is called.
   */
  const finishSignIn = async (force = false) => {
    if (!desktopState) {
      navigate("/", { replace: true });
      return;
    }
    // The password submit, the OIDC code effect and the "already signed in"
    // effect can all reach this point: bind the state exactly once.
    if (handoffStarted.current && !force) return;
    handoffStarted.current = true;
    setHandoffPhase("sending");
    setHandoffError(null);
    try {
      await createDesktopHandoff(desktopState);
      forgetDesktopState();
      setHandoffPhase("done");
    } catch (cause) {
      setHandoffPhase("error");
      setHandoffError(errorMessage(cause));
    }
  };

  /** Desktop (local mode): browser handoff through the embedded server. */
  const desktopHandoff = useBrowserHandoff({
    serverUrl: serverUrl ?? undefined,
    page: "login",
    autoStart: false,
    fallbackError: t("The browser sign-in did not finish. Try again or use your server password."),
    onDone: async () => {
      await finishSignIn();
    },
  });
  const desktopBusy = desktopHandoff.phase === "starting" || desktopHandoff.phase === "waiting";
  const desktopError = desktopHandoff.phase === "error" ? desktopHandoff.message : null;

  // Already signed in in this browser: hand the session back immediately
  // instead of asking the user to sign in again (#157).
  useEffect(() => {
    if (code || !user || !desktopState || handoffPhase !== "idle") return;
    void finishSignIn();
  }, [code, user, desktopState, handoffPhase]);

  // The server redirects back to /#/login?oidc_code=... after the provider.
  useEffect(() => {
    if (!code || exchanged.current === code) return;
    exchanged.current = code;
    let cancelled = false;
    setOidcBusy(true);
    setOidcError(null);

    void signInWithOidc(code)
      .then(() => {
        if (!cancelled) return finishSignIn();
      })
      .catch((cause) => {
        if (cancelled) return;
        setOidcError(errorMessage(cause));
        navigate("/login", { replace: true });
      })
      .finally(() => {
        if (!cancelled) setOidcBusy(false);
      });

    return () => {
      cancelled = true;
    };
    // `finishSignIn` is recreated every render; the code is the only trigger.
  }, [code, signInWithOidc, navigate]);

  const startOidc = () => {
    setOidcError(null);
    if (isNative()) {
      void desktopHandoff.start();
      return;
    }
    if (USING_MOCKS) {
      navigate("/login?oidc_code=demo-sso", { replace: true });
      return;
    }
    const url = api.oidcStartUrl();
    if (url) window.location.assign(url);
  };

  /** "Open web login" fallback: the same page, without the handoff. */
  const openWebLogin = () => {
    // `webLoginUrl` comes back from the server, so it is a redirect target
    // with an origin allow list: the server it belongs to, or this page. A
    // value pointing anywhere else falls back to the local login page instead
    // of turning the sign-in screen into an open redirect (#266).
    const serverOrigin = api.serverOrigin(window.location.href);
    const url =
      safeRedirectUrl(desktopHandoff.webLoginUrl, [serverOrigin, window.location.origin], window.location.href) ??
      assetUrl("/#/login");
    if (!url) return;
    if (isNative()) {
      void native.openExternalUrl(url).catch((cause) => desktopHandoff.fail(errorMessage(cause)));
    } else {
      window.location.assign(url);
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || handoffPhase === "sending") return;
    setBusy(true);
    setError(null);
    try {
      const result = await signIn(username, password);
      if (result.mfaRequired && result.challengeToken) {
        setChallenge({ token: result.challengeToken, expiresAt: result.challengeExpiresAt });
        setMfaCode("");
        setMfaError(null);
        return;
      }
      await finishSignIn();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!challenge || busy) return;
    setBusy(true);
    setMfaError(null);
    try {
      await completeMfaSignIn(challenge.token, mfaCode.trim());
      await finishSignIn();
    } catch (cause) {
      setMfaError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  if (challenge) {
    return (
      <AuthLayout
        statement={t("The shelf you actually own.")}
        note={t("Ludex indexes the archives on your server and serves them to your machines. No storefront, no account anywhere else.")}
      >
        <form onSubmit={submitCode} className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 className="text-display font-semibold leading-none tracking-[-0.03em]">
              {t("Two-factor authentication")}
            </h1>
            <p className="text-body leading-relaxed text-ink-3">
              {tr("Enter the six-digit code from your authenticator app for {user}. A recovery code also works.", {
                user: <span className="font-mono text-ink-2">{username}</span>,
              })}
            </p>
          </div>
          <Field label={t("Authentication code")} htmlFor="login-mfa-code">
            <Input
              id="login-mfa-code"
              name="code"
              autoComplete="one-time-code"
              inputMode="numeric"
              autoFocus
              required
              value={mfaCode}
              onChange={(event) => setMfaCode(event.target.value)}
              placeholder="123456"
            />
          </Field>
          {mfaError && (
            <p role="alert" className="border-l-2 border-danger pl-3 text-body text-danger">
              {mfaError}
            </p>
          )}
          <Button type="submit" variant="primary" size="lg" loading={busy}>
            {t("Verify and sign in")}
          </Button>
          <Button
            type="button"
            variant="quiet"
            size="sm"
            className="self-start px-0 text-ink-2"
            onClick={() => {
              setChallenge(null);
              setMfaCode("");
              setMfaError(null);
            }}
          >
            {t("Use another account")}
          </Button>
        </form>
      </AuthLayout>
    );
  }

  if (handoffPhase === "done") {
    return (
      <AuthLayout
        statement={t("The shelf you actually own.")}
        note={t("Ludex indexes the archives on your server and serves them to your machines. No storefront, no account anywhere else.")}
      >
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-3">
            <CheckCircle2 className="size-6 text-signal" aria-hidden="true" />
            <h1 className="text-display font-semibold leading-none tracking-[-0.03em]">
              {t("Return to Ludex; you can close this tab.")}
            </h1>
            <p className="text-body leading-relaxed text-ink-2">
              {t("Ludex has your session. Switch back to the app to continue.")}
            </p>
            <p className="text-label leading-relaxed text-ink-3">
              {t("If the app is still waiting, start the sign-in again from Ludex.")}
            </p>
          </div>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      statement={t("The shelf you actually own.")}
      note={t("Ludex indexes the archives on your server and serves them to your machines. No storefront, no account anywhere else.")}
    >
      <form onSubmit={submit} className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h1 className="text-display font-semibold leading-none tracking-[-0.03em]">{t("Sign in")}</h1>
          <p className="flex items-center gap-2 text-body text-ink-3">
            <span>{setup?.serverName ?? "Ludex"}</span>
            <span className="h-3 w-px bg-line-2" aria-hidden="true" />
            <span className="num">{`v${setup?.version ?? "0.1.0"}`}</span>
          </p>
        </div>

        {(isNative() ? desktopBusy : oidcBusy) && (
          <p className="flex items-center gap-2 text-label text-ink-2" role="status">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            {isNative() ? t("Waiting for your browser") : t("Completing sign-in…")}
          </p>
        )}

        {(oidcError || desktopError) && (
          <div className="flex flex-col gap-2 border-l-2 border-danger pl-3">
            <p role="alert" className="text-body text-danger">
              {desktopError ?? oidcError}
            </p>
            {isNative() && (
              <div className="flex flex-wrap gap-2">
                <Button variant="quiet" size="sm" className="px-0 text-ink-2" onClick={openWebLogin}>
                  {t("Open web login")}
                </Button>
                <Button
                  variant="quiet"
                  size="sm"
                  className="px-0 text-ink-2"
                  icon={<RotateCcw className="size-3.5" />}
                  onClick={startOidc}
                >
                  {t("Try again")}
                </Button>
              </div>
            )}
          </div>
        )}

        {oidcEnabled && (
          <div className="flex flex-col gap-4">
            <Button
              variant="default"
              size="lg"
              className="w-full"
              icon={<KeyRound className="size-4" />}
              loading={isNative() ? desktopBusy : oidcBusy}
              onClick={startOidc}
            >
              {t("Sign in with")} {displayName}
            </Button>
            {isNative() && desktopBusy && (
              <div className="flex flex-col gap-2">
                <p className="text-label leading-relaxed text-ink-3">
                  {t("Finish the sign-in in your browser, then come back here. This window waits up to five minutes.")}
                </p>
                <Button variant="quiet" size="sm" className="self-start px-0 text-ink-2" onClick={desktopHandoff.cancel}>
                  {t("Cancel sign-in")}
                </Button>
              </div>
            )}
            {isNative() && !desktopBusy && !desktopError && !oidcError && (
              <p className="text-label leading-relaxed text-ink-3">
                {t("Single sign-on opens your browser. Password sign-in still works here.")}
              </p>
            )}
            <div className="flex items-center gap-3 text-meta text-ink-3" aria-hidden="true">
              <span className="h-px flex-1 bg-line" />
              <span>{t("or use a password")}</span>
              <span className="h-px flex-1 bg-line" />
            </div>
          </div>
        )}

        <div className="flex flex-col gap-4">
          <Field label={t("Username")} htmlFor="login-username">
            <Input
              id="login-username"
              name="username"
              autoComplete="username"
              autoFocus
              required
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder={t("Your username")}
            />
          </Field>
          <Field label={t("Password")} htmlFor="login-password">
            <Input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={t("Your password")}
            />
          </Field>
        </div>

        {error && (
          <p role="alert" className="border-l-2 border-danger pl-3 text-body text-danger">
            {error}
          </p>
        )}

        {handoffPhase === "sending" && (
          <p className="flex items-center gap-2 text-label text-ink-2" role="status">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            {t("Sending the session to Ludex…")}
          </p>
        )}

        {handoffPhase === "error" && handoffError && (
          <div className="flex flex-col gap-2 border-l-2 border-danger pl-3">
            <p role="alert" className="text-body text-danger">
              {handoffError}
            </p>
            <p className="text-label leading-relaxed text-ink-3">
              {t("You are signed in here, but Ludex did not receive the session. Try again, or close this tab and sign in from the app.")}
            </p>
            <Button
              variant="quiet"
              size="sm"
              className="self-start px-0 text-ink-2"
              onClick={() => {
                handoffStarted.current = false;
                void finishSignIn();
              }}
            >
              {t("Send the session again")}
            </Button>
          </div>
        )}

        <Button
          type="submit"
          variant="primary"
          size="lg"
          loading={busy || handoffPhase === "sending"}
          iconRight={<ArrowRight className="rtl:-scale-x-100 size-4" />}
        >
          {t("Sign in")}
        </Button>

        {!isNative() && (
          <p className="text-label leading-relaxed text-ink-3">
            <Link
              to="/download"
              className="text-ink-2 underline decoration-line-2 underline-offset-4 hover:text-ink"
            >
              {t("Get the desktop app")}
            </Link>{" "}
            {t("for installs, cloud saves and controllers.")}
          </p>
        )}

        {USING_MOCKS && (
          <div className="border-t border-line pt-4">
            <p className="text-label leading-relaxed text-ink-3">
              {tr("Demo data is on. Sign in as {user} with the password {password}, or use the single sign-on button.", {
                user: <span className="font-mono text-ink-2">mara</span>,
                password: <span className="font-mono text-ink-2">{MOCK_PASSWORD}</span>,
              })}
            </p>
            <Button
              variant="quiet"
              size="sm"
              className="mt-2 px-0 text-ink-2"
              onClick={() => {
                setUsername("mara");
                setPassword(MOCK_PASSWORD);
                setError(null);
              }}
            >
              {t("Fill demo credentials")}
            </Button>
          </div>
        )}
      </form>
    </AuthLayout>
  );
}
