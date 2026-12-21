import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { tokenStore } from "@/lib/api";
import { appLockStatus, DISABLED_APP_LOCK_STATUS, lockApp, type AppLockStatus } from "@/lib/app-lock";
import { isNative } from "@/lib/native";
import { LockScreen } from "@/screens/lock";

export interface AppLockContextValue {
  /** Last known lock state; disabled outside Tauri. */
  status: AppLockStatus;
  /** Hide the shell now, clear cached data and ask for the PIN. */
  lockNow: () => Promise<void>;
  /** Adopt the status returned by a Settings command (enable, delay, disable). */
  syncStatus: (next: AppLockStatus) => void;
  /** Called by the lock screen once the PIN, Touch ID or a reset succeeded. */
  completeUnlock: (next?: AppLockStatus) => void;
}

const noop = () => {};

const WEB_VALUE: AppLockContextValue = {
  status: DISABLED_APP_LOCK_STATUS,
  lockNow: async () => {},
  syncStatus: noop,
  completeUnlock: noop,
};

const AppLockContext = createContext<AppLockContextValue | null>(null);

/**
 * Desktop app lock gate (#393). Sits inside the QueryClientProvider and above
 * SettingsProvider/AuthProvider so locking can unmount the whole shell and
 * clear the query cache; a browser passes straight through.
 */
export function AppLockGate({ children, fallback }: { children: ReactNode; fallback?: ReactNode }) {
  if (!isNative()) {
    return <AppLockContext.Provider value={WEB_VALUE}>{children}</AppLockContext.Provider>;
  }
  return <NativeAppLockGate fallback={fallback}>{children}</NativeAppLockGate>;
}

function NativeAppLockGate({ children, fallback }: { children: ReactNode; fallback?: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<AppLockStatus | null>(null);
  const [shellKey, setShellKey] = useState(0);
  const statusRef = useRef<AppLockStatus | null>(null);
  const wasLocked = useRef(false);
  const lastActivity = useRef(Date.now());
  statusRef.current = status;

  // First check before anything from the shell mounts: a locked start must
  // never flash the library behind the lock screen.
  useEffect(() => {
    let cancelled = false;
    appLockStatus()
      .then((next) => {
        if (!cancelled) setStatus(next);
      })
      .catch(() => {
        // An older desktop without the command behaves as if no lock exists
        // instead of blocking the app.
        if (!cancelled) setStatus(DISABLED_APP_LOCK_STATUS);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // The moment the lock engages, drop every cached server response and the
  // webview copy of the JWT so nothing sensitive survives in memory behind
  // the lock screen. Unlocking remounts AuthProvider, which restores the token
  // from the native settings once get_settings stops withholding it.
  useEffect(() => {
    const locked = Boolean(status?.locked);
    if (locked && !wasLocked.current) {
      queryClient.clear();
      tokenStore.clear();
    }
    wasLocked.current = locked;
  }, [status?.locked, queryClient]);

  const lockNow = useCallback(async () => {
    const current = statusRef.current;
    if (!current?.enabled) return;
    setStatus((value) => (value && !value.locked ? { ...value, locked: true } : value));
    try {
      const next = await lockApp();
      setStatus((value) => ({ ...(value ?? DISABLED_APP_LOCK_STATUS), ...next, locked: true }));
    } catch {
      // Keep the local lock: the content stays hidden even if the command fails.
    }
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await appLockStatus());
    } catch {
      // Keep the last known state; the next focus or timer retries.
    }
  }, []);

  const syncStatus = useCallback((next: AppLockStatus) => {
    setStatus(next);
  }, []);

  const completeUnlock = useCallback((next?: AppLockStatus) => {
    setStatus((current) => {
      const base = next ?? current ?? DISABLED_APP_LOCK_STATUS;
      return { ...base, locked: false };
    });
    lastActivity.current = Date.now();
    setShellKey((key) => key + 1);
  }, []);

  const active = Boolean(status?.enabled && !status.locked);
  const idleMinutes = status?.idleMinutes ?? 0;

  // Idle timer plus visibility/focus sync. Activity listeners exist only while
  // an inactivity delay is configured; returning from hidden or focus always
  // re-reads the backend in case it locked while the window was away.
  useEffect(() => {
    if (!active) return;
    const timeoutMs = idleMinutes > 0 ? idleMinutes * 60_000 : 0;
    let timer: number | null = null;
    let lastMove = 0;

    const arm = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
      if (timeoutMs <= 0) return;
      timer = window.setTimeout(() => {
        void lockNow();
      }, timeoutMs);
    };

    const noteActivity = () => {
      lastActivity.current = Date.now();
      arm();
    };

    const onPointerMove = () => {
      const now = Date.now();
      if (now - lastMove < 1000) return;
      lastMove = now;
      noteActivity();
    };

    const onVisibility = () => {
      if (document.hidden) return;
      if (timeoutMs > 0 && Date.now() - lastActivity.current >= timeoutMs) {
        void lockNow();
        return;
      }
      noteActivity();
      void refreshStatus();
    };

    const onFocus = () => {
      void refreshStatus();
    };

    if (timeoutMs > 0) {
      arm();
      window.addEventListener("pointerdown", noteActivity);
      window.addEventListener("keydown", noteActivity);
      window.addEventListener("mousemove", onPointerMove, { passive: true });
      window.addEventListener("wheel", noteActivity, { passive: true });
      window.addEventListener("touchstart", noteActivity, { passive: true });
    }
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);

    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener("pointerdown", noteActivity);
      window.removeEventListener("keydown", noteActivity);
      window.removeEventListener("mousemove", onPointerMove);
      window.removeEventListener("wheel", noteActivity);
      window.removeEventListener("touchstart", noteActivity);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
    };
  }, [active, idleMinutes, lockNow, refreshStatus]);

  const value = useMemo<AppLockContextValue>(
    () => ({
      status: status ?? DISABLED_APP_LOCK_STATUS,
      lockNow,
      syncStatus,
      completeUnlock,
    }),
    [status, lockNow, syncStatus, completeUnlock],
  );

  if (!status) {
    return (
      <>
        {fallback ?? <div className="fixed inset-0 bg-bg-deep" aria-hidden="true" />}
      </>
    );
  }

  if (status.locked) {
    return <LockScreen status={status} onUnlocked={completeUnlock} />;
  }

  return (
    <AppLockContext.Provider value={value}>
      <Fragment key={shellKey}>{children}</Fragment>
    </AppLockContext.Provider>
  );
}

export function useAppLock(): AppLockContextValue {
  const value = useContext(AppLockContext);
  if (!value) throw new Error("useAppLock must be used inside AppLockGate");
  return value;
}
