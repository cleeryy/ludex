import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  Cloud,
  Download,
  FolderOpen,
  Gamepad2,
  HardDrive,
  Server,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import { useInputScope } from "@/components/console/input/input-provider";
import { moveModalFocus, type ModalHost } from "@/lib/gamepad-core";
import { cn } from "@/lib/cn";
import { useMotionPreference } from "@/lib/use-motion-preference";
import { formatRelative } from "@/lib/format";
import { t, tn } from "@/lib/i18n";
import { installBridge, installsAvailable } from "@/lib/install";
import { isRunningJob } from "@/lib/install-queue";
import { isNative, native } from "@/lib/native";
import { listServers } from "@/lib/servers";
import {
  clampOnboardingStep,
  clearOnboardingSkip,
  hasSkippedOnboarding,
  markOnboardingSkipped,
  nearestVisibleOnboardingStep,
  ONBOARDING_STEP_IDS,
  OPEN_ONBOARDING_EVENT,
  setWizardActive,
  visibleOnboardingSteps,
  type OnboardingStepId,
  type OnboardingSurface,
} from "@/lib/onboarding";
import type { GlobalSave, LocalSettings, ServerProfile } from "@/lib/types";
import { useAuth, useIsAdmin } from "@/state/auth";
import { useConsoleShellFlag } from "@/lib/console-flag";
import { useConnectedPads } from "@/lib/use-controller-devices";
import { useDesktopSettings } from "@/components/settings/use-desktop-settings";
import { Badge, Button, Kbd, Led, Switch } from "@/components/ui/controls";
import { qk } from "@/lib/query-keys";

/**
 * Optional first-run tour (#119). It is mounted by the app shell, opens once
 * per account in the browser, and never gates the UI: the library stays usable
 * behind it. The desktop app opens it from a one-line home invitation instead
 * of covering the app on first boot. Every mutating action is an explicit
 * click; the only writes are the onboarding preference fields and the startup
 * switch the player flips here.
 */
export function OnboardingWizard() {
  const { user, setup, updateOnboarding } = useAuth();
  const isAdmin = useIsAdmin();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef<HTMLElement | null>(null);
  const autoOpenedFor = useRef<number | null>(null);
  const userRef = useRef(user);
  useEffect(() => {
    userRef.current = user;
  }, [user]);
  const titleId = useId();
  const motionPref = useMotionPreference();

  const desktopCapable = installsAvailable();
  const nativeShell = isNative();
  const surface = useMemo<OnboardingSurface>(
    () => ({ admin: isAdmin, desktop: desktopCapable, connected: Boolean(user) }),
    [desktopCapable, isAdmin, user],
  );
  const visible = visibleOnboardingSteps(surface);
  // A step persisted on another surface (or before a role change) may not be
  // visible here; draw the closest visible step instead of an empty panel.
  const current = visible.includes(step) ? step : nearestVisibleOnboardingStep(step, surface);
  const position = Math.max(0, visible.indexOf(current));
  const last = position >= visible.length - 1;
  const stepId = ONBOARDING_STEP_IDS[current];

  const folders = useQuery({ queryKey: qk.folders, queryFn: () => api.folders(), enabled: open, staleTime: 60_000 });
  const stats = useQuery({ queryKey: qk.stats, queryFn: () => api.stats(), enabled: open, staleTime: 30_000 });
  const scan = useQuery({
    queryKey: qk.scan,
    queryFn: () => api.scanStatus(),
    enabled: open,
    refetchInterval: (query) => (query.state.data?.running ? 4_000 : false),
  });
  const servers = useQuery({ queryKey: qk.servers, queryFn: listServers, enabled: open, staleTime: 15_000 });
  const localServer = useQuery({
    queryKey: ["local-server-status"] as const,
    queryFn: async () => {
      try {
        return await native.localServerStatus();
      } catch {
        return { running: false, url: null };
      }
    },
    enabled: open && nativeShell,
    staleTime: 15_000,
  });
  const desktop = useQuery({
    queryKey: qk.desktopSettings,
    queryFn: () => installBridge.settings(),
    enabled: open && desktopCapable,
  });
  const installed = useQuery({
    queryKey: qk.installed,
    queryFn: () => installBridge.installed(),
    enabled: open && desktopCapable,
    staleTime: 30_000,
  });
  const jobs = useQuery({
    queryKey: qk.installJobs,
    queryFn: () => installBridge.list(),
    enabled: open && desktopCapable,
    refetchInterval: (query) => (query.state.data?.some(isRunningJob) ? 4_000 : false),
  });
  const latestSave = useQuery({
    queryKey: qk.saves.global({ limit: 1, scope: "onboarding" }),
    queryFn: () => api.listGlobalSaves({ limit: 1 }),
    enabled: open && stepId === "saves",
    staleTime: 30_000,
  });

  const skip = useCallback(() => {
    const current = userRef.current;
    if (current) markOnboardingSkipped(current.id);
    setOpen(false);
  }, []);

  const goTo = useCallback(
    (next: number) => {
      const clamped = clampOnboardingStep(next);
      setStep(clamped);
      // Optimistic: the panel never waits on the network to advance.
      void updateOnboarding({ step: clamped });
    },
    [updateOnboarding],
  );

  const complete = useCallback(() => {
    void updateOnboarding({ completed: true, step: current });
    setOpen(false);
  }, [current, updateOnboarding]);

  const goNext = useCallback(() => {
    if (last) complete();
    else goTo(visible[position + 1]);
  }, [complete, goTo, last, position, visible]);

  const goBack = useCallback(() => {
    if (position > 0) goTo(visible[position - 1]);
  }, [goTo, position, visible]);

  // Browser first run: open once per account after the first successful
  // login/setup. The desktop home shows the one-line invitation instead, so
  // the tour never covers the app before the player asked for it.
  useEffect(() => {
    if (open || !user || isNative()) return;
    if (user.onboardingCompletedAt) return;
    if (hasSkippedOnboarding(user.id)) return;
    if (autoOpenedFor.current === user.id) return;
    autoOpenedFor.current = user.id;
    setStep(nearestVisibleOnboardingStep(user.onboardingStep, surface));
    setOpen(true);
  }, [open, surface, user]);

  // Focus management, Escape and the first pad stop. The panel is non-modal,
  // so Tab can leave it into the app; only the step content itself is
  // announced. Focus starts on Next, which makes A/Enter advance on arrival
  // without hiding the inline step actions from the d-pad ring.
  useEffect(() => {
    if (!open) return;
    restoreFocus.current = document.activeElement as HTMLElement | null;
    setWizardActive(true);
    const frame = requestAnimationFrame(() => {
      const next = panelRef.current?.querySelector<HTMLElement>("[data-onboarding-next]");
      (next ?? panelRef.current)?.focus({ preventScroll: true });
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      skip();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
      setWizardActive(false);
      restoreFocus.current?.focus?.({ preventScroll: true });
    };
  }, [open, skip]);

  // A new step starts at the top of its own content, never at the scroll
  // offset a longer previous step left behind.
  useEffect(() => {
    if (!open) return;
    if (contentRef.current) contentRef.current.scrollTop = 0;
  }, [open, stepId]);

  // Settings → Help and the first-run prompt ask the shell to reopen it.
  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ restart?: boolean }>).detail;
      clearOnboardingSkip();
      autoOpenedFor.current = user?.id ?? null;
      if (detail?.restart) {
        setStep(0);
        void updateOnboarding({ completed: false, step: 0 });
      } else {
        setStep(nearestVisibleOnboardingStep(user?.onboardingStep ?? 0, surface));
      }
      setOpen(true);
    };
    window.addEventListener(OPEN_ONBOARDING_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_ONBOARDING_EVENT, onOpen);
  }, [surface, updateOnboarding, user?.id, user?.onboardingStep]);

  // #237: a controller-only player must be able to read the tour, walk it and
  // leave it. The panel declares itself a pad layer (`data-pad-layer`), so the
  // screen behind it stops taking input. A advances, B steps back (and closes
  // on the first step), Escape closes. A focused step control is activated
  // first so the inline actions stay reachable with the d-pad.
  useInputScope({
    id: "onboarding",
    enabled: open,
    padLayer: true,
    onAction: (action) => {
      const panel = panelRef.current;
      if (!panel) return;
      if (action === "back") {
        if (position > 0) goBack();
        else skip();
        return;
      }
      if (action === "confirm") {
        const focused = document.activeElement as HTMLElement | null;
        if (focused && focused !== panel && panel.contains(focused) && !focused.hasAttribute("data-onboarding-next")) {
          focused.click();
          return;
        }
        goNext();
        return;
      }
      const delta = action === "up" || action === "left" ? -1 : action === "down" || action === "right" ? 1 : 0;
      if (delta) moveModalFocus(panel as unknown as ModalHost, document.activeElement, delta);
    },
  });

  if (!open) return null;

  const settings: LocalSettings | null = desktop.data ?? null;
  const activeServer: ServerProfile | null =
    servers.data?.servers.find((server) => server.active) ?? servers.data?.servers[0] ?? null;
  const runningJobs = (jobs.data ?? []).filter(isRunningJob).length;

  const openLibrary = () => {
    complete();
    navigate("/library");
  };

  let content: ReactNode;
  switch (stepId) {
    case "welcome":
      content = (
        <WelcomeStep
          libraryPath={folders.data?.gamesDir ?? null}
          libraryLoading={folders.isPending}
          serverName={setup?.serverName ?? "Ludex"}
          local={nativeShell && settings?.mode === "local"}
        />
      );
      break;
    case "connect":
      content = (
        <ConnectStep
          desktop={desktopCapable}
          embedded={nativeShell && settings?.mode === "local"}
          embeddedRunning={localServer.data?.running ?? null}
          embeddedUrl={localServer.data?.url ?? settings?.serverUrl ?? null}
          activeServer={activeServer}
          saved={servers.data?.servers.length ?? null}
          serverName={setup?.serverName ?? "Ludex"}
          loading={servers.isPending || (desktopCapable && desktop.isPending)}
        />
      );
      break;
    case "library":
      content = (
        <LibraryStep
          games={stats.data?.games ?? null}
          finishedAt={scan.data?.finishedAt ?? null}
          scanLoading={scan.isPending}
          scanning={scan.data?.running ?? false}
          gamesDir={folders.data?.gamesDir ?? null}
          foldersLoading={folders.isPending}
          canManage={isAdmin || user?.role === "editor"}
          desktop={desktopCapable}
          loading={stats.isPending}
          unavailable={stats.isError}
        />
      );
      break;
    case "install":
      content = (
        <InstallStep
          settings={settings}
          installed={installed.data?.length ?? null}
          runningJobs={runningJobs}
          loading={installed.isPending || jobs.isPending}
          unavailable={installed.isError || jobs.isError}
        />
      );
      break;
    case "saves":
      content = (
        <SavesStep
          desktop={desktopCapable}
          settings={settings}
          settingsUnavailable={desktopCapable && desktop.isError}
          latest={latestSave.data?.items[0] ?? null}
          loading={latestSave.isPending}
          unavailable={latestSave.isError}
        />
      );
      break;
    case "controller":
      content = <ControllerStep desktop={desktopCapable} settings={settings} />;
      break;
    case "startup":
      content = <StartupStep />;
      break;
    case "admin":
      content = <AdminStep />;
      break;
    default:
      content = <FinishStep onOpenLibrary={openLibrary} />;
      break;
  }

  return (
    <motion.div
      data-pad-layer="true"
      initial={
        motionPref.none ? false : motionPref.reduce ? { opacity: 0 } : { opacity: 0, y: 12 }
      }
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: motionPref.none ? 0 : motionPref.reduce ? 0.12 : 0.18,
        ease: [0.16, 1, 0.3, 1],
      }}
      className={cn(
        "fixed inset-x-3 bottom-[calc(56px+env(safe-area-inset-bottom)+10px)] z-[70] flex max-h-[min(78vh,640px)] flex-col overflow-hidden border border-line-2 bg-surface text-ink shadow-panel",
        "lg:inset-x-auto lg:bottom-5 lg:end-5 lg:w-[430px]",
      )}
    >
      <div className="h-[2px] w-full shrink-0 bg-line" aria-hidden="true">
        <span
          className="block h-full bg-signal"
          style={{ width: `${((position + 1) / visible.length) * 100}%` }}
        />
      </div>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={(event) => {
          // Enter on the panel itself (not on a control) advances, mirroring A.
          if (event.key !== "Enter" || event.target !== event.currentTarget) return;
          event.preventDefault();
          goNext();
        }}
        className="flex min-h-0 flex-1 flex-col outline-none"
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 pb-3.5 pt-3.5">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-micro uppercase tracking-[0.14em] text-ink-3">
              <Sparkles className="size-3 shrink-0 text-signal-text" aria-hidden="true" />
              <span className="truncate">{t("Getting started")}</span>
              <span className="num shrink-0 text-ink-3/80">
                {String(position + 1).padStart(2, "0")} / {String(visible.length).padStart(2, "0")}
              </span>
            </p>
            <h2 id={titleId} className="mt-1.5 text-title font-semibold leading-tight tracking-[-0.02em]">
              {stepTitle(stepId)}
            </h2>
          </div>
          <button
            type="button"
            data-gamepad-target="true"
            onClick={skip}
            aria-label={t("Close onboarding")}
            className="grid size-8 shrink-0 place-items-center text-ink-3 transition-colors hover:text-ink"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div ref={contentRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-4" aria-live="polite">
          {content}
        </div>

        <div className="border-t border-line px-5 py-3">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              data-gamepad-target="true"
              onClick={skip}
              className="text-meta text-ink-3 transition-colors hover:text-ink"
            >
              {t("Skip for now")}
            </button>
            <button
              type="button"
              data-gamepad-target="true"
              onClick={complete}
              className="text-meta text-ink-3 transition-colors hover:text-ink"
            >
              {t("Don’t show again")}
            </button>
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-3">
            <p className="hidden text-micro leading-tight text-ink-3 sm:block">
              {t("A next · B back · Esc closes")}
            </p>
            <div className="ms-auto flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                data-gamepad-target="true"
                onClick={goBack}
                disabled={position === 0}
                icon={<ArrowLeft className="rtl:-scale-x-100 size-3.5" />}
              >
                {t("Back")}
              </Button>
              <Button
                variant="primary"
                size="sm"
                data-gamepad-target="true"
                data-onboarding-next="true"
                onClick={goNext}
                iconRight={<ArrowRight className="rtl:-scale-x-100 size-3.5" />}
              >
                {last ? t("Finish") : t("Next")}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

function stepTitle(id: OnboardingStepId): string {
  switch (id) {
    case "welcome":
      return t("Welcome to Ludex");
    case "connect":
      return t("Connect your server");
    case "library":
      return t("Your library");
    case "install":
      return t("Install and launch");
    case "saves":
      return t("Saves and cloud");
    case "controller":
      return t("Controller and console");
    case "startup":
      return t("Startup");
    case "admin":
      return t("Server administration");
    default:
      return t("You’re set");
  }
}

/* --------------------------------- pieces -------------------------------- */

function StatusLine({ tone, children }: { tone: "ok" | "muted" | "warn"; children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-meta leading-snug text-ink-2">
      <Led tone={tone} />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

function Fact({ label, value, mono }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line py-2 last:border-0">
      <dt className="shrink-0 text-label text-ink-3">{label}</dt>
      <dd
        title={typeof value === "string" ? value : undefined}
        className={cn("min-w-0 truncate text-right text-label text-ink", mono && "font-mono text-meta")}
      >
        {value}
      </dd>
    </div>
  );
}

function DesktopOnly() {
  return <Badge tone="outline">{t("Desktop only")}</Badge>;
}

/**
 * The one action a step recommends. Kept as a router link so it can be opened
 * in a new tab, and visually distinct from the quieter secondary rows.
 */
function StepAction({ to, icon, children }: { to: string; icon: ReactNode; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="flex min-h-11 items-center gap-3 border border-line-2 bg-surface px-3 text-body text-ink transition-colors duration-150 hover:border-signal/60 hover:bg-surface-2"
    >
      <span className="shrink-0 text-signal-text">{icon}</span>
      <span className="min-w-0 flex-1">{children}</span>
      <ArrowRight className="rtl:-scale-x-100 size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
    </Link>
  );
}

function StepLink({ to, children, badge }: { to: string; children: ReactNode; badge?: boolean }) {
  return (
    <Link
      to={to}
      className="flex min-h-9 items-center justify-between gap-3 border-b border-line py-2 text-label text-ink-2 transition-colors last:border-0 hover:text-ink"
    >
      <span className="flex min-w-0 items-center gap-2">
        <ArrowRight className="rtl:-scale-x-100 size-3 shrink-0 text-ink-3" aria-hidden="true" />
        <span className="min-w-0 truncate">{children}</span>
      </span>
      {badge && <DesktopOnly />}
    </Link>
  );
}

/* --------------------------------- steps --------------------------------- */

function WelcomeStep({
  libraryPath,
  libraryLoading,
  serverName,
  local,
}: {
  libraryPath: string | null;
  libraryLoading: boolean;
  serverName: string;
  local: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-body leading-relaxed text-ink-2">
        {t("Ludex indexes the archives on your disk and keeps progress, collections and saves per account. It never uploads your games to a third party.")}
      </p>
      <dl className="border-t border-line">
        <Fact label={t("Library location")} value={local ? t("On this computer") : t("On the server")} />
        <Fact label={t("Server")} value={serverName} />
        <Fact
          label={t("Games folder")}
          value={libraryLoading ? "—" : (libraryPath ?? t("Not configured"))}
          mono={Boolean(libraryPath)}
        />
      </dl>
      <p className="border-l-2 border-line-2 pl-3 text-meta leading-relaxed text-ink-3">
        {t("About a minute. This tour changes nothing unless you flip a switch yourself, and you can leave at any step.")}
      </p>
    </div>
  );
}

function ConnectStep({
  desktop,
  embedded,
  embeddedRunning,
  embeddedUrl,
  activeServer,
  saved,
  serverName,
  loading,
}: {
  desktop: boolean;
  embedded: boolean;
  embeddedRunning: boolean | null;
  embeddedUrl: string | null;
  activeServer: ServerProfile | null;
  saved: number | null;
  serverName: string;
  loading: boolean;
}) {
  const label = activeServer?.label ?? serverName;
  const address = activeServer?.url ?? null;

  return (
    <div className="flex flex-col gap-4">
      {loading ? (
        <StatusLine tone="muted">{t("Reading the server profile…")}</StatusLine>
      ) : embedded ? (
        <StatusLine tone={embeddedRunning ? "ok" : "warn"}>
          {embeddedRunning
            ? t("The embedded server is running on this computer.")
            : t("The embedded server is not answering right now.")}
        </StatusLine>
      ) : (
        <StatusLine tone="ok">{t("Connected to {server}.", { server: label })}</StatusLine>
      )}

      <p className="text-body leading-relaxed text-ink-2">
        {desktop
          ? t("A Ludex server holds the library, the accounts and the saves. It can run inside this app or on another machine; each server keeps its own accounts.")
          : t("This page is served by a Ludex server. Saved servers and their tokens stay in this browser.")}
      </p>

      <dl className="border-t border-line">
        <Fact
          label={t("Connection")}
          value={embedded ? t("Embedded server") : t("Remote server")}
        />
        <Fact label={t("Server")} value={label} />
        {embedded ? (
          <Fact label={t("Address")} value={embeddedUrl ?? t("Not running")} mono />
        ) : (
          address && <Fact label={t("Address")} value={address} mono />
        )}
        <Fact
          label={t("Saved servers")}
          value={saved === null ? "—" : tn(saved, "1 server", "{count} servers")}
        />
      </dl>

      <StepAction to="/settings?section=integrations" icon={<Server className="size-4" />}>
        {t("Manage servers")}
      </StepAction>
      <p className="text-meta leading-relaxed text-ink-3">
        {desktop
          ? t("Switching server signs this app in to the other machine. Each server keeps its own accounts and library.")
          : t("Adding a server makes it the one this browser talks to after the next sign-in.")}
      </p>
    </div>
  );
}

function LibraryStep({
  games,
  finishedAt,
  scanLoading,
  scanning,
  gamesDir,
  foldersLoading,
  canManage,
  desktop,
  loading,
  unavailable,
}: {
  games: number | null;
  finishedAt: string | null;
  scanLoading: boolean;
  scanning: boolean;
  gamesDir: string | null;
  foldersLoading: boolean;
  canManage: boolean;
  desktop: boolean;
  loading: boolean;
  unavailable: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      {loading ? (
        <StatusLine tone="muted">{t("Reading the library…")}</StatusLine>
      ) : unavailable ? (
        <StatusLine tone="warn">{t("The server did not answer the library request.")}</StatusLine>
      ) : scanning ? (
        <StatusLine tone="ok">{t("A scan is running now.")}</StatusLine>
      ) : games !== null && games > 0 ? (
        <StatusLine tone="ok">{tn(games, "1 game indexed.", "{count} games indexed.")}</StatusLine>
      ) : (
        <StatusLine tone="muted">{t("Nothing is indexed yet.")}</StatusLine>
      )}

      <p className="text-body leading-relaxed text-ink-2">
        {t("Ludex walks the games folder three levels deep and indexes archives and portable executables. Counts come from the server, not from this screen.")}
      </p>

      <dl className="border-t border-line">
        <Fact label={t("Games indexed")} value={games === null ? "—" : tn(games, "1 game", "{count} games")} />
        <Fact
          label={t("Last scan")}
          value={scanLoading ? t("Checking…") : finishedAt ? formatRelative(finishedAt) : t("Never")}
        />
        <Fact
          label={t("Games folder")}
          value={foldersLoading ? "—" : (gamesDir ?? t("Not configured"))}
          mono={Boolean(gamesDir)}
        />
      </dl>

      <StepAction
        to={canManage ? "/admin/scan" : "/library"}
        icon={canManage ? <HardDrive className="size-4" /> : <FolderOpen className="size-4" />}
      >
        {canManage ? t("Scan the library") : t("Browse the library")}
      </StepAction>
      {canManage ? (
        <div>
          <StepLink to="/admin/ingest">{t("Add games")}</StepLink>
          {desktop && <StepLink to="/settings?section=storage">{t("Add install folders")}</StepLink>}
          <StepLink to="/settings?section=integrations" badge={!desktop}>
            {t("Import a launcher library")}
          </StepLink>
        </div>
      ) : (
        <p className="border-l-2 border-line-2 pl-3 text-meta leading-relaxed text-ink-3">
          {t("An administrator adds games and starts scans. Your library updates on its own.")}
        </p>
      )}
    </div>
  );
}

function InstallStep({
  settings,
  installed,
  runningJobs,
  loading,
  unavailable,
}: {
  settings: LocalSettings | null;
  installed: number | null;
  runningJobs: number;
  loading: boolean;
  unavailable: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      {loading ? (
        <StatusLine tone="muted">{t("Reading the install index…")}</StatusLine>
      ) : unavailable ? (
        <StatusLine tone="warn">{t("Could not read the install index.")}</StatusLine>
      ) : installed !== null && installed > 0 ? (
        <StatusLine tone="ok">{tn(installed, "1 game installed on this computer.", "{count} games installed on this computer.")}</StatusLine>
      ) : installed === 0 ? (
        <StatusLine tone="muted">{t("Nothing is installed on this computer yet.")}</StatusLine>
      ) : (
        <StatusLine tone="muted">—</StatusLine>
      )}

      <p className="text-body leading-relaxed text-ink-2">
        {t("The desktop app downloads a game from your server, extracts it into the install folder, launches it and records playtime. A browser can only download the archive.")}
      </p>

      {settings ? (
        <dl className="border-t border-line">
          <Fact label={t("Install folder")} value={settings.installDir} mono />
          <Fact label={t("Download folder")} value={settings.downloadDir} mono />
          <Fact
            label={t("Running now")}
            value={runningJobs === 0 ? t("Nothing") : tn(runningJobs, "1 install", "{count} installs")}
          />
          <Fact label={t("Keep archives")} value={settings.keepArchives ? t("On") : t("Off")} />
        </dl>
      ) : (
        <StatusLine tone="muted">{t("Reading the install settings…")}</StatusLine>
      )}

      <StepAction to="/library" icon={<Download className="size-4" />}>
        {t("Pick a game to install")}
      </StepAction>
      <div>
        <StepLink to="/downloads">{t("Open downloads")}</StepLink>
        <StepLink to="/settings?section=downloads">{t("Download settings")}</StepLink>
      </div>
    </div>
  );
}

function SavesStep({
  desktop,
  settings,
  settingsUnavailable,
  latest,
  loading,
  unavailable,
}: {
  desktop: boolean;
  settings: LocalSettings | null;
  settingsUnavailable: boolean;
  latest: GlobalSave | null;
  loading: boolean;
  unavailable: boolean;
}) {
  const ready = !desktop || settings !== null;
  const auto = desktop && settings ? settings.cloudAutoSync : false;
  return (
    <div className="flex flex-col gap-4">
      {!desktop ? (
        <StatusLine tone="muted">{t("Automatic backups need the desktop app.")}</StatusLine>
      ) : settingsUnavailable ? (
        <StatusLine tone="warn">{t("Could not read the save settings.")}</StatusLine>
      ) : !ready ? (
        <StatusLine tone="muted">{t("Reading the save settings…")}</StatusLine>
      ) : auto ? (
        <StatusLine tone="ok">{t("Automatic cloud saves are on for this computer.")}</StatusLine>
      ) : (
        <StatusLine tone="muted">{t("Automatic cloud saves are off.")}</StatusLine>
      )}

      <p className="text-body leading-relaxed text-ink-2">
        {t("After each session the desktop archives the detected save folder and uploads it to your server. The saves manager keeps the history, marks the primary snapshot and flags conflicts.")}
      </p>

      <dl className="border-t border-line">
        <Fact
          label={t("Automatic cloud saves")}
          value={!desktop ? <DesktopOnly /> : settingsUnavailable ? "—" : ready ? (auto ? t("On") : t("Off")) : "—"}
        />
        <Fact
          label={t("This device")}
          value={!desktop ? <DesktopOnly /> : settingsUnavailable ? "—" : settings ? settings.cloudDeviceLabel?.trim() || t("Computer name") : "—"}
        />
        <Fact
          label={t("Latest snapshot")}
          value={
            loading
              ? t("Checking…")
              : unavailable
                ? "—"
                : latest
                  ? formatRelative(latest.createdAt)
                  : t("No snapshots yet")
          }
        />
      </dl>

      <StepAction to="/saves" icon={<Cloud className="size-4" />}>
        {t("Open the saves manager")}
      </StepAction>
      <div>
        <StepLink to="/settings?section=saves" badge={!desktop}>
          {t("Open saves settings")}
        </StepLink>
      </div>
      <p className="text-meta leading-relaxed text-ink-3">
        {desktop
          ? t("Detection can be reviewed per game. Manual snapshots work even with automatic backup off.")
          : t("Manual snapshots still upload and download here; the automatic scan only runs inside the desktop app.")}
      </p>
    </div>
  );
}

function ControllerStep({ desktop, settings }: { desktop: boolean; settings: LocalSettings | null }) {
  const pads = useConnectedPads();
  const consoleShell = useConsoleShellFlag();
  return (
    <div className="flex flex-col gap-4">
      {pads.length > 0 ? (
        <StatusLine tone="ok">{tn(pads.length, "1 controller connected.", "{count} controllers connected.")}</StatusLine>
      ) : (
        <StatusLine tone="muted">{t("No controller detected.")}</StatusLine>
      )}

      <p className="text-body leading-relaxed text-ink-2">
        {t("A controller drives the library and this tour: the d-pad moves, A confirms and B goes back. Console mode turns the app into a 10-foot screen for the television.")}
      </p>

      <dl className="border-t border-line">
        <Fact label={t("Controllers")} value={pads.length === 0 ? t("None") : String(pads.length)} />
        <Fact label={t("Console shell on this device")} value={consoleShell ? t("On") : t("Off")} />
        {desktop && (
          <Fact
            label={t("Console mode")}
            value={settings ? (settings.consoleMode ? t("On") : t("Off")) : "—"}
          />
        )}
      </dl>

      <StepAction to="/settings?section=profiles" icon={<Gamepad2 className="size-4" />}>
        {t("Open controller settings")}
      </StepAction>
      <div>
        <StepLink to="/console">{t("Try console mode")}</StepLink>
        <StepLink to="/settings?section=console" badge={!desktop}>
          {t("Stream the console to a TV")}
        </StepLink>
      </div>
      <p className="text-meta leading-relaxed text-ink-3">
        {desktop
          ? t("Deadzone, remapping and vibration are per controller. The console shell is a device choice, not an account preference.")
          : t("The console opens in this tab. Connecting it to a TV and the optional gamepad remapping live in the desktop app.")}
      </p>
    </div>
  );
}

function StartupStep() {
  const desktop = useDesktopSettings();
  const [pending, setPending] = useState<null | "login" | "minimized">(null);
  const draft = desktop.draft;
  if (!draft) {
    return <StatusLine tone="muted">{t("Reading the startup settings…")}</StatusLine>;
  }
  const launchAtLogin = draft.launchAtLogin ?? false;
  const toggleLogin = async (next: boolean) => {
    setPending("login");
    await desktop.applyLaunchAtLogin(next);
    setPending(null);
  };
  const toggleMinimized = async (next: boolean) => {
    setPending("minimized");
    await desktop.applyStartMinimized(next);
    setPending(null);
  };
  return (
    <div className="flex flex-col gap-4">
      <StatusLine tone={launchAtLogin ? "ok" : "muted"}>
        {launchAtLogin ? t("Ludex starts when you sign in.") : t("Ludex starts only when you open it.")}
      </StatusLine>

      <p className="text-body leading-relaxed text-ink-2">
        {t("Start Ludex with the computer and keep it in the tray. A download or a game session keeps running without a window in the way.")}
      </p>

      <div className="border-y border-line">
        <div className="flex items-start justify-between gap-4 py-3">
          <div className="min-w-0">
            <p className="text-label text-ink">{t("Launch at login")}</p>
            <p className="mt-1 text-meta leading-relaxed text-ink-3">
              {t("One entry for your user account. Nothing runs before you sign in.")}
            </p>
          </div>
          <Switch
            checked={launchAtLogin}
            disabled={pending === "login"}
            onCheckedChange={(next) => void toggleLogin(next)}
            label={t("Launch at login")}
          />
        </div>
        <div className="flex items-start justify-between gap-4 border-t border-line py-3">
          <div className="min-w-0">
            <p className="text-label text-ink">{t("Start minimized to tray")}</p>
            <p className="mt-1 text-meta leading-relaxed text-ink-3">
              {launchAtLogin
                ? t("A login start stays in the tray. Opening Ludex yourself always shows the window.")
                : t("Turn on “Launch at login” to use this.")}
            </p>
          </div>
          <Switch
            checked={draft.startMinimized ?? false}
            disabled={!launchAtLogin || pending === "minimized"}
            onCheckedChange={(next) => void toggleMinimized(next)}
            label={t("Start minimized to tray")}
          />
        </div>
      </div>

      <StepLink to="/settings?section=appearance">{t("Open startup settings")}</StepLink>
      <p className="text-meta leading-relaxed text-ink-3">
        {t("Only this computer changes. Turning the login switch off also clears the tray-only start.")}
      </p>
    </div>
  );
}

function AdminStep() {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-body leading-relaxed text-ink-2">
        {t("Optional administrator setup. The library works without any of it.")}
      </p>
      <div className="flex flex-col gap-2">
        <AdminLink to="/admin/authentication" icon={<ShieldCheck className="size-4" />} title={t("Single sign-on (OIDC)")} />
        <AdminLink to="/admin/users" icon={<Server className="size-4" />} title={t("Accounts and roles")} />
        <AdminLink to="/admin/server" icon={<HardDrive className="size-4" />} title={t("Server and storage")} />
      </div>
      <p className="text-meta leading-relaxed text-ink-3">
        {t("Normal accounts skip this step. Open any page from the Admin section of the sidebar.")}
      </p>
    </div>
  );
}

function AdminLink({ to, icon, title }: { to: string; icon: ReactNode; title: string }) {
  return (
    <Link
      to={to}
      className="flex items-center gap-3 border border-line px-3 py-2.5 text-body text-ink-2 transition-colors hover:border-line-2 hover:text-ink"
    >
      <span className="text-ink-3">{icon}</span>
      <span className="flex-1">{title}</span>
      <ArrowRight className="rtl:-scale-x-100 size-3.5 text-ink-3" aria-hidden="true" />
    </Link>
  );
}

function FinishStep({ onOpenLibrary }: { onOpenLibrary: () => void }) {
  const shortcuts: { keys: ReactNode; label: string }[] = [
    { keys: <Kbd>⌘K</Kbd>, label: t("Search anything") },
    { keys: <span className="font-mono text-meta">g h</span>, label: t("Home") },
    { keys: <span className="font-mono text-meta">g l</span>, label: t("Library") },
    { keys: <span className="font-mono text-meta">g d</span>, label: t("Downloads") },
  ];
  return (
    <div className="flex flex-col gap-4">
      <p className="text-body leading-relaxed text-ink-2">
        {t("The library is ready. These shortcuts work anywhere in the app.")}
      </p>
      <dl className="border-t border-line">
        {shortcuts.map((shortcut, index) => (
          <div key={index} className="flex items-center justify-between gap-4 border-b border-line py-2 last:border-0">
            <dt className="text-label text-ink-2">{shortcut.label}</dt>
            <dd>{shortcut.keys}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={onOpenLibrary} icon={<FolderOpen className="size-4" />}>
          {t("Open the library")}
        </Button>
        <Link to="/settings" className="inline-flex h-8 items-center gap-1.5 px-2 text-label text-ink-3 hover:text-ink">
          <Download className="size-3.5" aria-hidden="true" />
          {t("Open settings")}
        </Link>
      </div>
      <p className="text-meta leading-relaxed text-ink-3">
        {t("Replay the tour any time from Settings → Help.")}
      </p>
    </div>
  );
}
