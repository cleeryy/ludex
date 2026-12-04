import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { isNative, native, type RuntimeGraphicsInfo } from "@/lib/native";
import { scopedStorageKey } from "@/lib/server-storage";
import { CONSOLE_ROOM_KEY, readConsoleRoom } from "@/theme/console-room";

/* --------------------------------------------------------------------------
   Runtime performance overlay (`?perf=1`), global to the app.

   The Console's `?motionDebug=1` probe answers "which transition ran"; this one
   answers "can this machine show any transition at all": rAF cadence, the frame
   p95, how many animations are really running, whether the OS asks for reduced
   motion, and (desktop only) the WebKit/GTK/GPU facts the Rust process sees.

   Rules:

   - developer surface, like the gamepad and motion panels: English labels,
     monospace, never translated;
   - it reads, it never changes the rendering path;
   - `document.getAnimations()` counts finished CSS animations, so both the raw
     count and the `playState === "running"` count are shown (M0 report §3.4);
   - the flag persists in `sessionStorage`, so a reload keeps the overlay, and
     the panel closes with its own button;
   - no new dependency, no colour literal, no shadow: the panel is a token
     surface with a border, like every other console chrome.
   -------------------------------------------------------------------------- */

/** Session flag: `1` shows the overlay, `0` hides it until `?perf=1` again. */
export const PERF_OVERLAY_KEY = "ludex.perfOverlay";
/** Frame-time window for the p95. */
export const FRAME_WINDOW = 300;

export type PerfFlag = "on" | "off" | null;

/**
 * Reads `perf` from the top-level query and from the hash query
 * (`#/console?perf=1`), the two shapes a HashRouter URL can take.
 */
export function perfFlag(search?: string | null, hash?: string | null): PerfFlag {
  const sources: string[] = [];
  if (typeof search === "string") sources.push(search.replace(/^\?/, ""));
  if (typeof hash === "string") {
    const index = hash.indexOf("?");
    if (index !== -1) sources.push(hash.slice(index + 1));
  }
  for (const source of sources) {
    const value = new URLSearchParams(source).get("perf");
    if (value === null) continue;
    const normalized = value.toLowerCase();
    if (normalized === "1" || normalized === "true") return "on";
    if (normalized === "0" || normalized === "false") return "off";
  }
  return null;
}

type PerfWindow = Window & { __LUDEX_PERF__?: boolean };

/**
 * `LUDEX_PERF=1` is injected by the desktop process before (or just after) the
 * overlay mounts; the global is the value the overlay reads at first paint.
 */
export function injectedPerfFlag(): boolean {
  if (typeof window === "undefined") return false;
  return (window as PerfWindow).__LUDEX_PERF__ === true;
}

/**
 * The URL wins; then the desktop's injected flag; otherwise the session flag
 * survives a reload. An explicit `?perf=0` still closes a session that was
 * opened from the environment.
 */
export function resolvePerfOverlay(
  search: string | null | undefined,
  hash: string | null | undefined,
  stored: string | null,
  injected = false,
): boolean {
  const flag = perfFlag(search, hash);
  if (flag === "on") return true;
  if (flag === "off") return false;
  if (injected) return true;
  return stored === "1";
}

export function readPerfPreference(): string | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(PERF_OVERLAY_KEY);
  } catch {
    return null;
  }
}

export function writePerfPreference(enabled: boolean): void {
  try {
    sessionStorage.setItem(PERF_OVERLAY_KEY, enabled ? "1" : "0");
  } catch {
    /* private mode: the overlay still works for this page */
  }
}

export interface FrameStats {
  /** Frames per second over the sampled window. */
  fps: number;
  /** 95th percentile frame time, rounded, in milliseconds. */
  p95: number;
  frames: number;
}

/** Mean fps and p95 frame time (nearest-rank) for one window of deltas. */
export function frameStats(deltas: readonly number[]): FrameStats {
  if (deltas.length === 0) return { fps: 0, p95: 0, frames: 0 };
  const sum = deltas.reduce((total, delta) => total + delta, 0);
  const sorted = [...deltas].sort((left, right) => left - right);
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1));
  return {
    fps: sum > 0 ? Math.round((1000 * deltas.length) / sum) : 0,
    p95: Math.round(sorted[rank] ?? 0),
    frames: deltas.length,
  };
}

/** Animations actually playing, not the finished CSS animations still listed. */
export function runningCount(animations: readonly { playState: string }[]): number {
  return animations.filter((animation) => animation.playState === "running").length;
}

export interface PerfSnapshot {
  route: string;
  fps: number;
  p95: number;
  frames: number;
  animations: number;
  running: number;
  reduced: boolean;
  ua: string;
  consoleMotion: string | null;
  native: boolean;
  runtime: RuntimeGraphicsInfo | null;
  runtimeChecked: boolean;
}

export interface PerfRow {
  label: string;
  value: string;
}

function gtkAnimations(runtime: RuntimeGraphicsInfo): string {
  const ini = runtime.gtk.animationsIni;
  const gsettings = runtime.gtk.animationsGsettings;
  if (ini === null && gsettings === null) return "unreadable";
  return [
    ini === null ? "ini ?" : `ini ${ini ? "on" : "off"}`,
    gsettings === null ? "gsettings ?" : `gsettings ${gsettings}`,
  ].join(" · ");
}

function runtimeRows(snapshot: PerfSnapshot): PerfRow[] {
  if (!snapshot.native) return [{ label: "runtime", value: "browser build" }];
  const runtime = snapshot.runtime;
  if (!runtime) {
    return [{ label: "runtime", value: snapshot.runtimeChecked ? "unavailable" : "…" }];
  }
  return [
    { label: "dmabuf", value: runtime.env.dmabufRenderer ?? "unset" },
    { label: "compositing", value: runtime.env.compositingMode ?? "unset" },
    { label: "session", value: runtime.env.sessionType ?? "unset" },
    { label: "wayland", value: runtime.env.waylandDisplay ?? "unset" },
    { label: "gtk theme", value: runtime.env.gtkTheme ?? "unset" },
    {
      label: "gpu",
      value: runtime.gpu
        ? `${runtime.gpu.vendor} ${runtime.gpu.vendorId} · ${runtime.gpu.driver}`
        : "unreadable",
    },
    {
      label: "webkit",
      value: runtime.webkit
        ? `${runtime.webkit.soname} · ${runtime.webkit.version}`
        : "unreadable",
    },
    { label: "gtk animations", value: gtkAnimations(runtime) },
  ];
}

/** Every line the panel shows, in order. Pure, so the render test reads it. */
export function overlayRows(snapshot: PerfSnapshot): PerfRow[] {
  return [
    { label: "route", value: snapshot.route },
    { label: "fps · 1 s", value: `${snapshot.fps}` },
    { label: "p95 · 300 f", value: `${snapshot.p95} ms` },
    { label: "frames", value: `${snapshot.frames}` },
    {
      label: "animations",
      value: `${snapshot.animations} · ${snapshot.running} running`,
    },
    { label: "reduce", value: snapshot.reduced ? "true" : "false" },
    { label: "console motion", value: snapshot.consoleMotion ?? "—" },
    { label: "ua", value: snapshot.ua },
    ...runtimeRows(snapshot),
  ];
}

interface Sample {
  at: number;
  delta: number;
}

/**
 * The overlay itself. It is mounted once in `app.tsx`, inside the router, so it
 * covers every route (Console included) and displays the current path.
 */
export function PerfOverlay() {
  const location = useLocation();
  const [open, setOpen] = useState(() => {
    if (typeof window === "undefined") return false;
    const enabled = resolvePerfOverlay(
      window.location.search,
      window.location.hash,
      readPerfPreference(),
      injectedPerfFlag(),
    );
    if (enabled) writePerfPreference(true);
    return enabled;
  });
  const [stats, setStats] = useState<FrameStats>({ fps: 0, p95: 0, frames: 0 });
  const [animations, setAnimations] = useState({ all: 0, running: 0 });
  const [reduced, setReduced] = useState(false);
  const [consoleMotion, setConsoleMotion] = useState<string | null>(null);
  const [runtime, setRuntime] = useState<RuntimeGraphicsInfo | null>(null);
  const [runtimeChecked, setRuntimeChecked] = useState(false);
  const frames = useRef<Sample[]>([]);

  const close = useCallback(() => {
    setOpen(false);
    writePerfPreference(false);
  }, []);

  // `LUDEX_PERF=1`: Rust injects the global after the page load and announces
  // it, so an overlay that mounted too early still opens. The global covers the
  // opposite order (injected before mount).
  useEffect(() => {
    if (typeof window === "undefined") return;
    const openFromEnvironment = () => {
      setOpen(true);
      writePerfPreference(true);
    };
    window.addEventListener("ludex:perf", openFromEnvironment);
    return () => window.removeEventListener("ludex:perf", openFromEnvironment);
  }, []);

  useEffect(() => {
    if (!open) return;
    frames.current = [];
    let raf = 0;
    let last = performance.now();
    let published = last;

    const tick = (now: number) => {
      const delta = now - last;
      last = now;
      frames.current.push({ at: now, delta });
      if (frames.current.length > FRAME_WINDOW * 2) {
        frames.current.splice(0, frames.current.length - FRAME_WINDOW * 2);
      }
      if (now - published >= 500) {
        published = now;
        const oneSecond = frames.current
          .filter((sample) => sample.at >= now - 1000)
          .map((sample) => sample.delta);
        const recent = frames.current.slice(-FRAME_WINDOW).map((sample) => sample.delta);
        const secondStats = frameStats(oneSecond);
        const windowStats = frameStats(recent);
        setStats({ fps: secondStats.fps, p95: windowStats.p95, frames: windowStats.frames });
        const list =
          typeof document.getAnimations === "function" ? document.getAnimations() : [];
        setAnimations({ all: list.length, running: runningCount(list) });
        const media =
          typeof window.matchMedia === "function"
            ? window.matchMedia("(prefers-reduced-motion: reduce)")
            : null;
        setReduced(media?.matches === true);
      }
      raf = window.requestAnimationFrame(tick);
    };

    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  // The Console's motion knob lives in localStorage, scoped per server. It is
  // re-read when the route changes, so opening Settings → Appearance while the
  // overlay is up shows the new value on the next navigation.
  useEffect(() => {
    if (!open) return;
    let storage: Storage | null = null;
    try {
      storage = typeof localStorage === "undefined" ? null : localStorage;
    } catch {
      storage = null;
    }
    let key = CONSOLE_ROOM_KEY;
    try {
      key = scopedStorageKey(CONSOLE_ROOM_KEY);
    } catch {
      /* the unscoped key is still a valid fallback */
    }
    setConsoleMotion(readConsoleRoom(storage, key).motion);
  }, [open, location.pathname]);

  useEffect(() => {
    if (!open || !isNative()) {
      setRuntimeChecked(true);
      return;
    }
    let cancelled = false;
    void native.runtimeGraphicsInfo().then((info) => {
      if (cancelled) return;
      setRuntime(info);
      setRuntimeChecked(true);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  const rows = overlayRows({
    route: location.pathname,
    fps: stats.fps,
    p95: stats.p95,
    frames: stats.frames,
    animations: animations.all,
    running: animations.running,
    reduced,
    ua,
    consoleMotion,
    native: isNative(),
    runtime,
    runtimeChecked,
  });

  return (
    <aside
      aria-label="Performance diagnostics"
      className="fixed end-3 top-3 z-[130] max-h-[70dvh] w-[min(380px,calc(100vw-24px))] overflow-auto rounded-[var(--r-md)] border border-line-2 bg-bg-deep/95 p-3 font-mono text-bp-meta leading-relaxed text-ink-2"
    >
      <p className="mb-1.5 flex items-center justify-between gap-2 text-signal-text">
        <span>perf · ?perf=1</span>
        <button
          type="button"
          onClick={close}
          aria-label="Close performance diagnostics"
          className="shrink-0 rounded-[var(--r-xs)] border border-line px-1.5 text-ink-3 hover:text-ink"
        >
          ×
        </button>
      </p>
      <div className="space-y-1">
        {rows.map((row) => (
          <p key={row.label} className="flex items-baseline justify-between gap-3">
            <span className="shrink-0 text-ink-3">{row.label}</span>
            <span className="min-w-0 break-all text-end">{row.value}</span>
          </p>
        ))}
      </div>
    </aside>
  );
}
