import { useCallback, useEffect, useRef, useState } from "react";
import { useLaunchGame } from "@/lib/hooks";
import { errorMessage } from "@/lib/http";
import { isNative, native } from "@/lib/native";
import { nativeWindowBlurred, startNativePads, subscribeNativePads } from "@/lib/native-pad";
import { uiSound } from "@/lib/ui-sound";
import type { LaunchTarget } from "../core/context";
import { LAUNCH_CEILING_MS, LAUNCH_FAIL_HOLD_MS, type LaunchState } from "./launch-plate";
import {
  LAUNCH_BLUR_SETTLE_MS,
  LAUNCH_WINDOW_SLOW_MS,
  exitSignal,
  focusSignal,
  nextLaunchDeadline,
  type LaunchSignal,
} from "./launch-watch";

interface Watch {
  gameId: number;
  openedAt: number;
  /** Null until `launch_game` answers. */
  spawnedAt: number | null;
  /** When the plate leaves; null until the process has started. */
  deadline: number | null;
  /** A report that arrived before `launch_game` answered. */
  early: LaunchSignal | null;
  close: number | null;
  slow: number | null;
  blur: number | null;
}

const clear = (timer: number | null) => {
  if (timer !== null) window.clearTimeout(timer);
};

export interface ConsoleLaunch {
  state: LaunchState | null;
  launch: (game: LaunchTarget, executable?: string | null) => void;
  dismiss: () => void;
}

/**
 * Starts a game and keeps the launch plate up until the game is really on
 * screen: its window was put in the foreground, or Ludex lost the focus to it.
 * See `launch-watch.ts` for the rules.
 */
export function useConsoleLaunch(onStarted: (session: { sessionId: string; gameId: number; title: string }) => void): ConsoleLaunch {
  const launchGame = useLaunchGame({ silent: true }).mutateAsync;
  const [state, setState] = useState<LaunchState | null>(null);
  const watchRef = useRef<Watch | null>(null);
  const onStartedRef = useRef(onStarted);
  onStartedRef.current = onStarted;

  const stopWatch = useCallback(() => {
    const watch = watchRef.current;
    if (!watch) return;
    clear(watch.close);
    clear(watch.slow);
    clear(watch.blur);
    watchRef.current = null;
  }, []);

  const closeFor = useCallback(
    (gameId: number) => {
      if (watchRef.current?.gameId === gameId) stopWatch();
      setState((current) => (current && current.game.id === gameId ? null : current));
    },
    [stopWatch],
  );

  /** Admits the wait is long, which also lets B dismiss the plate. */
  const slowAfter = useCallback((watch: Watch, delay: number) => {
    clear(watch.slow);
    watch.slow = window.setTimeout(() => {
      watch.slow = null;
      setState((current) =>
        current && current.game.id === watch.gameId && (current.status === "launching" || current.status === "starting")
          ? { ...current, status: "slow" }
          : current,
      );
    }, delay);
  }, []);

  const note = useCallback(
    (gameId: number, signal: LaunchSignal) => {
      const watch = watchRef.current;
      if (!watch || watch.gameId !== gameId) return;
      if (watch.spawnedAt === null) {
        // The report beat the command's own answer: keep it for then.
        watch.early = signal;
        return;
      }
      const now = performance.now();
      watch.deadline = nextLaunchDeadline(watch.deadline, now, signal, {
        sinceOpen: now - watch.openedAt,
        sinceSpawn: now - watch.spawnedAt,
      });
      clear(watch.close);
      watch.close = window.setTimeout(() => closeFor(gameId), Math.max(0, watch.deadline - now));
    },
    [closeFor],
  );

  /** Ludex out of focus for a while after the game started: the game covers it. */
  const followFocus = useCallback(() => {
    const watch = watchRef.current;
    if (!watch || watch.spawnedAt === null) return;
    if (!nativeWindowBlurred()) {
      clear(watch.blur);
      watch.blur = null;
      return;
    }
    if (watch.blur !== null) return;
    watch.blur = window.setTimeout(() => {
      watch.blur = null;
      if (watchRef.current === watch && nativeWindowBlurred()) note(watch.gameId, "covered");
    }, LAUNCH_BLUR_SETTLE_MS);
  }, [note]);

  useEffect(() => {
    if (!isNative()) return;
    startNativePads();
    let cancelled = false;
    const offs: Array<() => void> = [subscribeNativePads(followFocus)];
    const add = (pending: Promise<() => void>) => {
      void pending
        .then((off) => {
          if (cancelled) off();
          else offs.push(off);
        })
        .catch(() => undefined);
    };
    add(native.onGameFocus((report) => note(report.gameId, focusSignal(report))));
    add(native.onGameExited((report) => note(report.gameId, exitSignal(report))));
    return () => {
      cancelled = true;
      for (const off of offs) off();
    };
  }, [followFocus, note]);

  useEffect(() => stopWatch, [stopWatch]);

  const launch = useCallback(
    (game: LaunchTarget, executable?: string | null) => {
      stopWatch();
      const watch: Watch = {
        gameId: game.id,
        openedAt: performance.now(),
        spawnedAt: null,
        deadline: null,
        early: null,
        close: null,
        slow: null,
        blur: null,
      };
      watchRef.current = watch;
      setState({ game, status: "launching", detail: null });
      slowAfter(watch, LAUNCH_CEILING_MS);
      uiSound.play("launch");
      void launchGame({ id: game.id, title: game.title, executable: executable ?? null })
        .then((result) => {
          onStartedRef.current({ sessionId: result.sessionId, gameId: game.id, title: game.title });
          if (watchRef.current !== watch) return;
          watch.spawnedAt = performance.now();
          // The process exists; the plate now waits for the game to show.
          setState((current) =>
            current && current.game.id === game.id && current.status === "launching" ? { ...current, status: "starting" } : current,
          );
          slowAfter(watch, LAUNCH_WINDOW_SLOW_MS);
          note(game.id, isNative() ? "pending" : "untracked");
          if (watch.early) note(game.id, watch.early);
          followFocus();
        })
        .catch((cause: unknown) => {
          if (watchRef.current === watch) stopWatch();
          uiSound.play("error");
          setState((current) =>
            current && current.game.id === game.id ? { ...current, status: "failed", detail: errorMessage(cause) } : current,
          );
          window.setTimeout(() => {
            setState((current) => (current && current.game.id === game.id && current.status === "failed" ? null : current));
          }, LAUNCH_FAIL_HOLD_MS);
        });
    },
    [followFocus, launchGame, note, slowAfter, stopWatch],
  );

  const dismiss = useCallback(() => {
    stopWatch();
    setState(null);
  }, [stopWatch]);

  return { state, launch, dismiss };
}
