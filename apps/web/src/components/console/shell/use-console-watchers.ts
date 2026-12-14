import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { uiSound } from "@/lib/ui-sound";
import { soundEnabled } from "@/theme/console-room";
import { soundReduced } from "@/theme/console-room";
import { isNative, native, type SleepCapability } from "@/lib/native";
import { errorMessage } from "@/lib/http";
import { t } from "@/lib/i18n";
import { qk } from "@/lib/query-keys";
import type { SoundPrefs } from "@/lib/ui-sound-specs";
import type { ConsoleSurface } from "@/components/console/routes/surface";
import type { ConsoleRoomSettings } from "@/theme/console-room";
import type { BigPictureOverlay } from "@/components/console/input";
import type { SettingsSectionId, ShellLevel } from "@/components/console/system-zones";
import type { FlipOrigin } from "@/components/console/game/game-surface-plan";
import {
  levelForSurface,
  settingsSectionFromSlug,
} from "@/components/console/shell/console-shell-helpers";

/**
 * Console shell watchers (M7): the effects that observe the route, the sound
 * engine, the install queue, the OS sleep probe and the library refresh. They
 * moved verbatim out of console-shell.tsx; behaviour is unchanged.
 */

/** Ask the server once per open; a quick round trip through the route is free. */
const REFRESH_ON_OPEN_MS = 10_000;
/** Regaining focus only refetches when the shelf has had time to age. */
const REFRESH_ON_FOCUS_MS = 30_000;
let lastRefreshAt = 0;

/** The sound engine follows the room and the global motion mode. */
export function useConsoleSoundWiring({
  prefs,
  room,
  reduceMotion,
  runningGame,
}: {
  prefs: { sound: SoundPrefs };
  room: ConsoleRoomSettings;
  reduceMotion: boolean;
  runningGame: unknown;
}) {
  useEffect(() => {
    void uiSound.preload();
    const unlock = () => uiSound.resume();
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      uiSound.stopAll();
    };
  }, []);

  // The sound knob owns enable/reduce; the volume row keeps the device volume
  // it always had. One effect, because the two settings answer one question.
  useEffect(() => {
    uiSound.setPrefs({ ...prefs.sound, enabled: soundEnabled(room) });
    uiSound.setReducedMotion(Boolean(reduceMotion) || soundReduced(room));
  }, [prefs.sound, room.sound, reduceMotion, room]);

  // No cue may play while a game is running, even if this window is visible.
  useEffect(() => {
    uiSound.setGameRunning(runningGame !== null);
  }, [runningGame]);
}

/** #267: the route owns the shell level and the route-backed overlays. */
export function useConsoleRouteSync({
  surface,
  section,
  librarySheet,
  setLibrarySheet,
  setGameOrigin,
  setOverlay,
  setSettingsSection,
  setLevelState,
}: {
  surface: ConsoleSurface;
  section: string | null;
  librarySheet: string | null;
  setLibrarySheet: Dispatch<SetStateAction<"filter" | "sort" | "options" | null>>;
  setGameOrigin: Dispatch<SetStateAction<FlipOrigin | null>>;
  setOverlay: Dispatch<SetStateAction<BigPictureOverlay | null>>;
  setSettingsSection: (value: SettingsSectionId) => void;
  setLevelState: (updater: (current: ShellLevel) => ShellLevel) => void;
}) {
  useEffect(() => {
    if (surface !== "library" && librarySheet) setLibrarySheet(null);
  }, [surface, librarySheet, setLibrarySheet]);

  useEffect(() => {
    if (surface !== "game") setGameOrigin(null);
  }, [surface, setGameOrigin]);

  const routeLevel = useMemo(() => levelForSurface(surface), [surface]);
  useEffect(() => {
    setLevelState((current) => (sameLevel(current, routeLevel) ? current : routeLevel));
    if (routeLevel.kind === "app" && routeLevel.id === "settings") {
      setSettingsSection(settingsSectionFromSlug(section));
    }
    if (surface === "downloads" || surface === "search") {
      setOverlay((current) => (current === surface ? current : surface));
    } else if (surface === "home" || surface === "library" || surface === "game") {
      setOverlay((current) => (current === "downloads" || current === "search" ? null : current));
    }
  }, [routeLevel, section, surface, setLevelState, setSettingsSection, setOverlay]);
  return routeLevel;
}

function sameLevel(left: ShellLevel, right: ShellLevel): boolean {
  if (left.kind !== right.kind) return false;
  if (left.kind === "app" && right.kind === "app") return left.id === right.id;
  return true;
}

/**
 * A job that reaches `done` while the Console is open gets the completion
 * cue; an install that fails gets the error cue. The witness is the phase
 * string from the downloads selector, not the job list (#267).
 */
export function usePhaseWitness({
  jobPhases,
  emit,
}: {
  jobPhases: string | undefined;
  emit: (cue: "installComplete" | "error") => void;
}) {
  const phaseWitness = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    const list = jobPhases
      ? jobPhases.split("|").map((entry) => {
          const at = entry.lastIndexOf(":");
          return { jobId: entry.slice(0, at), phase: entry.slice(at + 1) };
        })
      : [];
    if (phaseWitness.current === null) {
      if (list.length === 0) return;
      phaseWitness.current = new Map(list.map((job) => [job.jobId, job.phase]));
      return;
    }
    const previous = phaseWitness.current;
    const next = new Map<string, string>();
    for (const job of list) {
      next.set(job.jobId, job.phase);
      const before = previous.get(job.jobId);
      if (job.phase === before) continue;
      if (job.phase === "done") emit("installComplete");
      else if (job.phase === "error" && before !== undefined) emit("error");
    }
    phaseWitness.current = next;
  }, [jobPhases, emit]);
}

/** #269: the OS sleep probe, so the Power row is disabled with a real reason. */
export function useSleepCapability(): SleepCapability | null {
  const [sleep, setSleep] = useState<SleepCapability | null>(null);
  useEffect(() => {
    if (!isNative()) return;
    let cancelled = false;
    void native
      .sleepCapability()
      .then((capability) => {
        if (!cancelled) setSleep(capability);
      })
      .catch(() => {
        /* keep the row enabled and report the real error on press */
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return sleep;
}

/** Never leave an overlay's ring on a row that no longer exists. */
export function useOverlayClamp({
  overlay,
  overlayCount,
  setOverlayIndex,
}: {
  overlay: BigPictureOverlay | null;
  overlayCount: number;
  setOverlayIndex: (updater: (current: number) => number) => void;
}) {
  useEffect(() => {
    if (!overlay || overlay === "search") return;
    setOverlayIndex((current) => Math.max(0, Math.min(current, Math.max(1, overlayCount) - 1)));
  }, [overlay, overlayCount, setOverlayIndex]);
}

/** Debounce the search query while the search overlay is open (#138). */
export function useSearchDebounce({
  overlay,
  query,
  debouncedQuery,
  setDebouncedQuery,
  delayMs,
}: {
  overlay: BigPictureOverlay | null;
  query: string;
  debouncedQuery: string;
  setDebouncedQuery: (value: string) => void;
  delayMs: number;
}) {
  useEffect(() => {
    if (overlay !== "search") return;
    if (debouncedQuery === query) return;
    const timer = window.setTimeout(() => setDebouncedQuery(query), delayMs);
    return () => window.clearTimeout(timer);
  }, [query, debouncedQuery, overlay, delayMs, setDebouncedQuery]);
}

/** The entrance cascade only for the first paint that actually shows a game. */
export function useEntranceSettled(ready: boolean, durationMs: number): boolean {
  const [entranceDone, setEntranceDone] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => setEntranceDone(true), durationMs);
    return () => window.clearTimeout(timer);
  }, [ready, durationMs]);
  return entranceDone;
}

/** #142: opening Big Picture refreshes the library in the background. */
export function useLibraryRefresh({
  push,
}: {
  push: (notice: { title: string; description: string; tone: "danger" }) => void;
}): { refreshLibrary: () => Promise<void> } {
  const queryClient = useQueryClient();
  const refreshing = useRef(false);
  const refreshLibrary = useCallback(async () => {
    if (refreshing.current) return;
    refreshing.current = true;
    lastRefreshAt = Date.now();
    const results = await Promise.allSettled(
      [qk.games.root, qk.installed, qk.gameUpdates].map((queryKey) =>
        // cancelRefetch: false joins an in-flight mount fetch instead of
        // starting a second request for the same data.
        queryClient.refetchQueries(
          { queryKey, type: "active" },
          { throwOnError: true, cancelRefetch: false },
        ),
      ),
    );
    refreshing.current = false;
    const failure = results.find((result) => result.status === "rejected");
    if (failure?.status === "rejected") {
      // A failed refresh never replaces the cached shelf: report it and keep
      // playing. The next open or focus retries.
      push({
        title: t("Could not refresh the library"),
        description: errorMessage(failure.reason),
        tone: "danger",
      });
    }
  }, [push, queryClient]);

  const refreshRef = useRef(refreshLibrary);
  refreshRef.current = refreshLibrary;

  useEffect(() => {
    // One refresh per open, then on focus only when the data has aged and no
    // dialog, hidden tab or offline session is in the way.
    if (Date.now() - lastRefreshAt >= REFRESH_ON_OPEN_MS) void refreshRef.current();

    const onFocus = () => {
      if (document.visibilityState !== "visible") return;
      if (!navigator.onLine) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (Date.now() - lastRefreshAt < REFRESH_ON_FOCUS_MS) return;
      void refreshRef.current();
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, []);

  return { refreshLibrary };
}
