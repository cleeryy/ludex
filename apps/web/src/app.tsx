import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { HashRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { lazy, Suspense, useEffect } from "react";
import { api } from "@/lib/api";
import { DESKTOP_STATE_PARAM, pendingDesktopState, readDesktopStateFromSearch } from "@/lib/desktop-handoff";
import { isNative, native } from "@/lib/native";
import { useAuth, useIsAdmin, useIsEditor } from "@/state/auth";
import { AppLockGate } from "@/state/app-lock";
import { SettingsProvider } from "@/state/settings";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { consoleEntryRedirect, useConsoleEntry } from "@/lib/console-entry";
import { legacyConsoleRedirect } from "@/components/console/routes/surface";
import { UpdateProvider } from "@/components/updates/update-provider";
import { UpdatesScreen } from "@/screens/updates";
import { ToastProvider } from "@/state/toasts";
import { AuthProvider } from "@/state/auth";
import { PreferencesProvider } from "@/state/preferences";
import { DownloadsProvider } from "@/state/downloads";
import { UploadProvider } from "@/state/upload";
import { VirusTotalQueueProvider } from "@/state/virustotal-queue";
import { Wordmark } from "@/components/brand";
import { Button } from "@/components/ui/controls";
import { AppShell } from "@/components/shell/app-shell";
import { FloatingWindowControls } from "@/components/shell/window-controls";
import { useCustomTitleBar } from "@/lib/window-chrome";
import { PerfOverlay } from "@/components/dev/perf-overlay";
import { InputProvider } from "@/components/console/input/input-provider";
import { isOverlayEntry, OverlayWindowApp } from "@/components/overlay/overlay-window";
import { LoginScreen } from "@/screens/login";
import { PairScreen } from "@/screens/pair";
import { SetupScreen } from "@/screens/setup";
import { HomeScreen } from "@/screens/home";
import { LibraryScreen } from "@/screens/library";
import { DownloadsScreen } from "@/screens/downloads";
import { RemoteScreen } from "@/screens/remote";
import { SavesScreen } from "@/screens/saves";
import { GameDetailRoute } from "@/screens/game-detail";
import { NewsScreen } from "@/screens/news";
import { CollectionsScreen } from "@/screens/collections";
import { CollectionScreen } from "@/screens/collection";
import { CollectionShareScreen } from "@/screens/collection-share";
import { CommunityScreen } from "@/screens/community";
import { FriendsScreen } from "@/screens/friends";
import { ProfileScreen } from "@/screens/profile";
import { SettingsScreen } from "@/screens/settings";
import { NotFoundScreen } from "@/screens/not-found";
import { ShareScreen } from "@/screens/share";
import { DownloadScreen } from "@/screens/download";
import { RegisterScreen } from "@/screens/register";
import { t } from "@/lib/i18n";
import { qk } from "@/lib/query-keys";

/**
 * Route-level splitting (#237): the console and the admin area are large and
 * rarely the first screen. They load on navigation instead of bloating the
 * entry chunk. Named exports need the `.then` adapter.
 */
const ConsoleApp = lazy(() =>
  import("@/components/console/console-app").then((module) => ({ default: module.ConsoleApp })),
);
const IngestScreen = lazy(() =>
  import("@/screens/admin/ingest").then((module) => ({ default: module.IngestScreen })),
);
const ScanScreen = lazy(() =>
  import("@/screens/admin/scan").then((module) => ({ default: module.ScanScreen })),
);
const AdminGamesScreen = lazy(() =>
  import("@/screens/admin/games").then((module) => ({ default: module.AdminGamesScreen })),
);
const UsersScreen = lazy(() =>
  import("@/screens/admin/users").then((module) => ({ default: module.UsersScreen })),
);
const AdminNewsScreen = lazy(() =>
  import("@/screens/admin/news").then((module) => ({ default: module.AdminNewsScreen })),
);
const ServerScreen = lazy(() =>
  import("@/screens/admin/server").then((module) => ({ default: module.ServerScreen })),
);
const ObservabilityScreen = lazy(() =>
  import("@/screens/admin/observability").then((module) => ({ default: module.ObservabilityScreen })),
);
const AuthenticationScreen = lazy(() =>
  import("@/screens/admin/authentication").then((module) => ({ default: module.AuthenticationScreen })),
);
const MetadataProvidersScreen = lazy(() =>
  import("@/screens/admin/metadata").then((module) => ({ default: module.MetadataProvidersScreen })),
);
const IntegrationsScreen = lazy(() =>
  import("@/screens/admin/integrations").then((module) => ({ default: module.IntegrationsScreen })),
);
const BackupsScreen = lazy(() =>
  import("@/screens/admin/backups").then((module) => ({ default: module.BackupsScreen })),
);
const ExtractedCacheScreen = lazy(() =>
  import("@/screens/admin/cache").then((module) => ({ default: module.ExtractedCacheScreen })),
);
const UploadScreen = lazy(() =>
  import("@/screens/admin/upload").then((module) => ({ default: module.UploadScreen })),
);
const LibraryHealthScreen = lazy(() =>
  import("@/screens/admin/health").then((module) => ({ default: module.LibraryHealthScreen })),
);
const InvitationsScreen = lazy(() =>
  import("@/screens/admin/invitations").then((module) => ({ default: module.InvitationsScreen })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 20_000,
      refetchOnWindowFocus: false,
    },
  },
});

function BootScreen() {
  const customChrome = useCustomTitleBar();
  return (
    <div
      data-tauri-drag-region={customChrome ? "deep" : undefined}
      className="grid min-h-dvh place-items-center bg-bg"
    >
      <div className="flex flex-col items-center gap-5">
        <Wordmark height={22} />
        <div className="h-px w-44 overflow-hidden bg-line">
          <div className="h-full w-1/3 animate-[slide_1.4s_ease-in-out_infinite] bg-signal" />
        </div>
        <p className="text-meta text-ink-3">{t("Opening the library")}</p>
      </div>
      <FloatingWindowControls />
    </div>
  );
}

function BootError({ message }: { message: string }) {
  const { retryBoot } = useAuth();
  const customChrome = useCustomTitleBar();
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      {/* The wordmark row doubles as the drag strip: the message below stays
          selectable, which matters when it has to be copied. */}
      <div data-tauri-drag-region={customChrome ? "deep" : undefined} className="px-6 pt-6 pb-2">
        <Wordmark height={18} />
      </div>
      <div className="flex flex-1 items-center px-6">
        <div className="w-full max-w-[480px]">
          <h1 className="text-display font-semibold leading-tight tracking-[-0.03em]">{t("The server did not answer")}</h1>
          <p className="mt-3 text-body leading-relaxed text-ink-2">{message}</p>
          <p className="mt-2 text-label leading-relaxed text-ink-3">
            {t("Check that the Ludex server is running, then try again. In the desktop app you can also reset the connection and point it at another address.")}
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button variant="primary" onClick={retryBoot}>
              {t("Try again")}
            </Button>
            {isNative() && (
              <Button
                variant="outline"
                onClick={async () => {
                  const current = await native.getSettings();
                  if (current) await native.saveSettings({ ...current, serverUrl: "", token: null });
                  window.location.reload();
                }}
              >
                {t("Reset connection")}
              </Button>
            )}
          </div>
        </div>
      </div>
      <div className="px-6 pb-6 font-mono text-meta text-ink-3">{api ? "api: configured" : null}</div>
      <FloatingWindowControls />
    </div>
  );
}

/**
 * The auth/entry gate around the desktop routes. Exported for the console-flag
 * regression test (#304): the flag must not mount a second library shell, and
 * that is a property of this component plus the router, not of a screen.
 */
export function Gate({ children }: { children: React.ReactNode }) {
  const { ready, bootError, user, setup, holdLogin } = useAuth();
  const location = useLocation();
  const consoleEntry = useConsoleEntry();
  const at = location.pathname;

  // #267: a device that opens on the Console (flag or `ludex --console`) never
  // paints the desktop login. The Console has its own signed-out screen.
  const consoleTarget = holdLogin ? null : consoleEntryRedirect(at, consoleEntry);
  if (consoleTarget) return <Navigate to={consoleTarget} replace />;
  if (consoleEntry.pending && at === "/") return <BootScreen />;

  if (!ready) return <BootScreen />;
  if (bootError) return <BootError message={bootError} />;

  const needsSetup = setup?.needsSetup ?? false;
  // #157: a desktop handoff opens /login in the user's browser. It must stay
  // reachable both before signing in and when that browser already has a
  // session (the page then hands the session back immediately).
  const desktopState = readDesktopStateFromSearch(location.search);
  const desktopHandoff = desktopState !== null || pendingDesktopState() !== null;

  if (needsSetup && at !== "/setup") {
    // #175: a first-run server reroutes the handoff page to /setup. The state
    // must travel with it, or the browser cannot send the session back.
    const search = desktopState
      ? `?${new URLSearchParams({ [DESKTOP_STATE_PARAM]: desktopState }).toString()}`
      : "";
    return <Navigate to={`/setup${search}`} replace />;
  }
  if (!needsSetup && at === "/setup") {
    // A finished setup with a pending handoff goes through /login, which binds
    // the new session to the desktop app.
    return <Navigate to={desktopHandoff || !user ? "/login" : "/"} replace />;
  }
  if (!needsSetup && !user && at !== "/login") return <Navigate to="/login" replace />;
  // #157: a desktop handoff keeps the login page mounted just long enough to
  // show "Return to Ludex", even though the account is already signed in.
  if (user && at === "/login" && !holdLogin && !desktopHandoff) return <Navigate to="/" replace />;

  return <>{children}</>;
}

/** `/bigpicture` -> `/console` for one release (#267). */
function LegacyConsoleRedirect() {
  const { pathname } = useLocation();
  return <Navigate to={legacyConsoleRedirect(pathname) ?? "/console"} replace />;
}

function RequireEditor({ children }: { children: React.ReactNode }) {
  const isEditor = useIsEditor();
  if (!isEditor) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function RequireAdmin({ children }: { children: React.ReactNode }) {
  const isAdmin = useIsAdmin();
  if (!isAdmin) return <Navigate to="/" replace />;
  return <>{children}</>;
}

/**
 * Mirror the app locale and profile display name into the desktop settings
 * (#148), so a game that opted into "keep in sync" gets the current values on
 * its next launch even when its settings page is never opened.
 */
let lastSyncedDefaults = "";

function ConfigSyncDefaults() {
  const { locale, accountLocale } = useI18n();
  const { user } = useAuth();
  const profile = useQuery({
    queryKey: qk.myProfile,
    queryFn: () => api.myProfile(),
    enabled: isNative() && Boolean(user),
    staleTime: 60_000,
    retry: false,
  });
  const name = profile.data?.displayName?.trim() || user?.username || "";
  // #188: the desktop mirrors the account language so game config sync never
  // disagrees with what the user sees on their other devices. A per-device
  // override is a browser choice, not the account preference; signed out (or
  // before /api/me answers) the effective locale is the best available value.
  const language = (user ? accountLocale : null) ?? locale;

  useEffect(() => {
    if (!isNative()) return;
    const key = `${language}\u0000${name}`;
    if (key === lastSyncedDefaults) return;
    void native
      .setConfigSyncDefaults(language, name)
      .then(() => {
        lastSyncedDefaults = key;
      })
      .catch(() => {
        /* the mirror is best effort; the game settings page still works */
      });
  }, [language, name]);

  return null;
}

export function App() {
  // The floating overlay window (#144) loads this same bundle with `?overlay=1`:
  // it gets a tiny provider tree instead of the full app shell and auth gate.
  if (isOverlayEntry()) return <OverlayWindowApp />;

  return (
    <QueryClientProvider client={queryClient}>
      <AppLockGate fallback={<BootScreen />}>
      <SettingsProvider>
        <ToastProvider>
          <AuthProvider>
            <PreferencesProvider>
            <DownloadsProvider>
            <UploadProvider>
            <VirusTotalQueueProvider>
            <I18nProvider>
            <UpdateProvider>
            <ConfigSyncDefaults />
            {/* #267: one pad polling loop and one scope stack for the whole
                app. Console, Library, overlay and onboarding register scopes. */}
            <InputProvider>
            <HashRouter>
              {/* Lazy routes share one boundary: the fallback is a blank page
                  shell for the few milliseconds a chunk needs, never a copy. */}
              <Suspense fallback={<div className="page" aria-busy="true" />}>
              <Routes>
                {/* Public and account-free: must stay outside the Gate (#9). */}
                <Route path="/share/:token" element={<ShareScreen />} />
                {/* Public collection page (#173): account-free, outside the Gate. */}
                <Route path="/collection-share/:token" element={<CollectionShareScreen />} />
                {/* Public download page (#164): reachable logged out, never gated. */}
                <Route path="/download" element={<DownloadScreen />} />
                {/* Invitation landing page (#166): the invitee has no account yet. */}
                <Route path="/register" element={<RegisterScreen />} />
                {/* #267: the Console is its own shell with its own gates. It is
                    mounted outside `Gate`, so a signed-out or offline player
                    never lands on the desktop login. */}
                <Route path="/console/*" element={<ConsoleApp />} />
                {/* One release of compatibility: old links and the desktop
                    shortcut keep working, then this route disappears. */}
                <Route path="/bigpicture" element={<LegacyConsoleRedirect />} />
                <Route
                  path="/setup"
                  element={
                    <Gate>
                      <SetupScreen />
                    </Gate>
                  }
                />
                <Route
                  path="/login"
                  element={
                    <Gate>
                      <LoginScreen />
                    </Gate>
                  }
                />
                {/* M6-B.3: device approval behind the existing session. */}
                <Route
                  path="/pair"
                  element={
                    <Gate>
                      <PairScreen />
                    </Gate>
                  }
                />
                <Route
                  element={
                    <Gate>
                      <AppShell />
                    </Gate>
                  }
                >
                  <Route index element={<HomeScreen />} />
                  <Route path="library" element={<LibraryScreen mode="library" />} />
                  <Route path="saves" element={<SavesScreen />} />
                  <Route path="downloads" element={<DownloadsScreen />} />
                  <Route path="remote" element={<RemoteScreen />} />
                  <Route path="recent" element={<LibraryScreen mode="recent" />} />
                  <Route path="bookmarks" element={<LibraryScreen mode="bookmarks" />} />
                  <Route path="all" element={<LibraryScreen mode="index" />} />
                  <Route path="game/:id" element={<GameDetailRoute />} />
                  <Route path="collections" element={<CollectionsScreen />} />
                  <Route path="collections/:id" element={<CollectionScreen />} />
                  <Route path="community" element={<CommunityScreen />} />
                  <Route path="community/friends" element={<FriendsScreen />} />
                  <Route path="community/u/:id" element={<ProfileScreen />} />
                  <Route path="news" element={<NewsScreen />} />
                  <Route path="settings" element={<SettingsScreen />} />
                  <Route path="updates" element={<UpdatesScreen />} />
                  <Route
                    path="admin/ingest"
                    element={
                      <RequireEditor>
                        <IngestScreen />
                      </RequireEditor>
                    }
                  />
                  <Route
                    path="admin/upload"
                    element={
                      <RequireEditor>
                        <UploadScreen />
                      </RequireEditor>
                    }
                  />
                  <Route
                    path="admin/scan"
                    element={
                      <RequireEditor>
                        <ScanScreen />
                      </RequireEditor>
                    }
                  />
                  <Route
                    path="admin/games"
                    element={
                      <RequireAdmin>
                        <AdminGamesScreen />
                      </RequireAdmin>
                    }
                  />
                  <Route
                    path="admin/health"
                    element={
                      <RequireEditor>
                        <LibraryHealthScreen />
                      </RequireEditor>
                    }
                  />
                  <Route
                    path="admin/users"
                    element={
                      <RequireAdmin>
                        <UsersScreen />
                      </RequireAdmin>
                    }
                  />
                  <Route
                    path="admin/invitations"
                    element={
                      <RequireAdmin>
                        <InvitationsScreen />
                      </RequireAdmin>
                    }
                  />
                  <Route
                    path="admin/news"
                    element={
                      <RequireAdmin>
                        <AdminNewsScreen />
                      </RequireAdmin>
                    }
                  />
                  <Route
                    path="admin/server"
                    element={
                      <RequireAdmin>
                        <ServerScreen />
                      </RequireAdmin>
                    }
                  />
                  <Route
                    path="admin/backups"
                    element={
                      <RequireAdmin>
                        <BackupsScreen />
                      </RequireAdmin>
                    }
                  />
                  <Route
                    path="admin/integrations"
                    element={
                      <RequireAdmin>
                        <IntegrationsScreen />
                      </RequireAdmin>
                    }
                  />
                  <Route
                    path="admin/authentication"
                    element={
                      <RequireAdmin>
                        <AuthenticationScreen />
                      </RequireAdmin>
                    }
                  />
                  <Route
                    path="admin/metadata"
                    element={
                      <RequireAdmin>
                        <MetadataProvidersScreen />
                      </RequireAdmin>
                    }
                  />
                  <Route
                    path="admin/observability"
                    element={
                      <RequireAdmin>
                        <ObservabilityScreen />
                      </RequireAdmin>
                    }
                  />
                  <Route
                    path="admin/cache"
                    element={
                      <RequireAdmin>
                        <ExtractedCacheScreen />
                      </RequireAdmin>
                    }
                  />
                  <Route path="*" element={<NotFoundScreen />} />
                </Route>
              </Routes>
              </Suspense>
              {/* `?perf=1`: the global runtime probe (rAF, animations, WebKit facts). */}
              <PerfOverlay />
            </HashRouter>
            </InputProvider>
            </UpdateProvider>
            </I18nProvider>
            </VirusTotalQueueProvider>
            </UploadProvider>
            </DownloadsProvider>
            </PreferencesProvider>
          </AuthProvider>
        </ToastProvider>
      </SettingsProvider>
      </AppLockGate>
    </QueryClientProvider>
  );
}
