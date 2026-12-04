// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { HashRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RuntimeGraphicsInfo } from "@/lib/native";
import {
  FRAME_WINDOW,
  PERF_OVERLAY_KEY,
  PerfOverlay,
  frameStats,
  injectedPerfFlag,
  overlayRows,
  perfFlag,
  resolvePerfOverlay,
  runningCount,
  type PerfSnapshot,
} from "./perf-overlay";

const nativeMock = vi.hoisted(() => ({
  isNative: vi.fn(() => false),
  runtimeGraphicsInfo: vi.fn<() => Promise<RuntimeGraphicsInfo | null>>(async () => null),
}));

vi.mock("@/lib/native", () => ({
  isNative: () => nativeMock.isNative(),
  native: {
    runtimeGraphicsInfo: () => nativeMock.runtimeGraphicsInfo(),
  },
}));

afterEach(cleanup);

beforeAll(() => {
  if (!window.matchMedia) {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }
  if (!window.requestAnimationFrame) {
    window.requestAnimationFrame = ((callback: FrameRequestCallback) =>
      window.setTimeout(() => callback(performance.now()), 16)) as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = ((handle: number) =>
      window.clearTimeout(handle)) as typeof window.cancelAnimationFrame;
  }
});

beforeEach(() => {
  delete (window as Window & { __LUDEX_PERF__?: boolean }).__LUDEX_PERF__;
  nativeMock.isNative.mockReturnValue(false);
  nativeMock.runtimeGraphicsInfo.mockResolvedValue(null);
  sessionStorage.clear();
  window.location.hash = "#/";
});

const runtime: RuntimeGraphicsInfo = {
  platform: "linux",
  env: {
    dmabufRenderer: "1",
    compositingMode: null,
    sessionType: "wayland",
    waylandDisplay: "wayland-0",
    gtkTheme: null,
  },
  gpu: { vendorId: "0x10de", vendor: "NVIDIA", driver: "nvidia" },
  webkit: {
    library: "/usr/lib/libwebkit2gtk-4.1.so.0.21.10",
    soname: "libwebkit2gtk-4.1.so.0.21.10",
    version: "21.10",
  },
  gtk: { settingsIniPath: null, animationsIni: false, animationsGsettings: "false" },
};

function snapshot(patch: Partial<PerfSnapshot> = {}): PerfSnapshot {
  return {
    route: "/library",
    fps: 61,
    p95: 18,
    frames: FRAME_WINDOW,
    animations: 25,
    running: 0,
    reduced: false,
    ua: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15",
    consoleMotion: "full",
    native: false,
    runtime: null,
    runtimeChecked: true,
    ...patch,
  };
}

describe("perf flag", () => {
  it("reads the top-level query and the hash query", () => {
    expect(perfFlag("?perf=1", "")).toBe("on");
    expect(perfFlag("", "#/console?perf=1")).toBe("on");
    expect(perfFlag("?foo=2", "#/console?foo=2&perf=true")).toBe("on");
    expect(perfFlag("?perf=0", "")).toBe("off");
    expect(perfFlag("", "#/console?perf=false")).toBe("off");
    expect(perfFlag("?perf=maybe", "")).toBeNull();
    expect(perfFlag("", "")).toBeNull();
  });

  it("lets the URL win over the stored flag, and falls back to it", () => {
    expect(resolvePerfOverlay("?perf=1", "", "0")).toBe(true);
    expect(resolvePerfOverlay("?perf=0", "", "1")).toBe(false);
    expect(resolvePerfOverlay("", "#/library", "1")).toBe(true);
    expect(resolvePerfOverlay("", "#/library", "0")).toBe(false);
    expect(resolvePerfOverlay("", "#/library", null)).toBe(false);
  });

  it("opens from the desktop's injected LUDEX_PERF flag, and the URL can still close it", () => {
    expect(resolvePerfOverlay("", "#/library", "0", true)).toBe(true);
    expect(resolvePerfOverlay("?perf=0", "", "1", true)).toBe(false);
    (window as Window & { __LUDEX_PERF__?: boolean }).__LUDEX_PERF__ = true;
    expect(injectedPerfFlag()).toBe(true);
  });
});

describe("frame stats", () => {
  it("returns zeros for an empty window", () => {
    expect(frameStats([])).toEqual({ fps: 0, p95: 0, frames: 0 });
  });

  it("averages fps over the window and takes the nearest-rank p95", () => {
    // Four frames of 10+20+30+40 ms: 1000 * 4 / 100 = 40 fps.
    expect(frameStats([10, 20, 30, 40])).toEqual({ fps: 40, p95: 40, frames: 4 });
    // 100 frames at 16.7 ms: the 95th rank is the 95th value.
    const steady = Array.from({ length: 100 }, () => 16.7);
    expect(frameStats(steady).p95).toBe(17);
    expect(frameStats(steady).fps).toBe(60);
  });
});

describe("animation counting", () => {
  it("separates running animations from the finished CSS ones", () => {
    const list = [
      { playState: "running" },
      { playState: "finished" },
      { playState: "running" },
      { playState: "idle" },
    ];
    expect(runningCount(list)).toBe(2);
    expect(runningCount([])).toBe(0);
  });
});

describe("overlay rows", () => {
  it("shows both animation counts, the reduced flag and the console motion", () => {
    const rows = overlayRows(snapshot());
    const byLabel = new Map(rows.map((row) => [row.label, row.value]));
    expect(byLabel.get("route")).toBe("/library");
    expect(byLabel.get("animations")).toBe("25 · 0 running");
    expect(byLabel.get("reduce")).toBe("false");
    expect(byLabel.get("console motion")).toBe("full");
    expect(byLabel.get("runtime")).toBe("browser build");
  });

  it("adds the Rust facts in the desktop build and says when they are missing", () => {
    const rows = overlayRows(snapshot({ native: true, runtime }));
    const byLabel = new Map(rows.map((row) => [row.label, row.value]));
    expect(byLabel.get("dmabuf")).toBe("1");
    expect(byLabel.get("compositing")).toBe("unset");
    expect(byLabel.get("session")).toBe("wayland");
    expect(byLabel.get("gpu")).toBe("NVIDIA 0x10de · nvidia");
    expect(byLabel.get("webkit")).toBe("libwebkit2gtk-4.1.so.0.21.10 · 21.10");
    expect(byLabel.get("gtk animations")).toBe("ini off · gsettings false");

    const missing = new Map(
      overlayRows(snapshot({ native: true, runtime: null, runtimeChecked: true })).map((row) => [
        row.label,
        row.value,
      ]),
    );
    expect(missing.get("runtime")).toBe("unavailable");
  });
});

describe("PerfOverlay", () => {
  it("stays hidden without the flag", () => {
    render(
      <HashRouter>
        <PerfOverlay />
      </HashRouter>,
    );
    expect(screen.queryByLabelText("Performance diagnostics")).toBeNull();
  });

  it("opens from the hash flag, persists it, and closes from its button", () => {
    window.location.hash = "#/library?perf=1";
    render(
      <HashRouter>
        <PerfOverlay />
      </HashRouter>,
    );
    const panel = screen.getByLabelText("Performance diagnostics");
    expect(panel).toBeTruthy();
    expect(screen.getByText("/library")).toBeTruthy();
    expect(screen.getByText("0 · 0 running")).toBeTruthy();
    expect(sessionStorage.getItem(PERF_OVERLAY_KEY)).toBe("1");

    fireEvent.click(screen.getByRole("button", { name: "Close performance diagnostics" }));
    expect(screen.queryByLabelText("Performance diagnostics")).toBeNull();
    expect(sessionStorage.getItem(PERF_OVERLAY_KEY)).toBe("0");
  });

  it("opens from the injected global without any URL flag", () => {
    (window as Window & { __LUDEX_PERF__?: boolean }).__LUDEX_PERF__ = true;
    render(
      <HashRouter>
        <PerfOverlay />
      </HashRouter>,
    );
    expect(screen.getByLabelText("Performance diagnostics")).toBeTruthy();
    expect(sessionStorage.getItem(PERF_OVERLAY_KEY)).toBe("1");
  });

  it("opens when the desktop announces the environment flag after mount", () => {
    render(
      <HashRouter>
        <PerfOverlay />
      </HashRouter>,
    );
    expect(screen.queryByLabelText("Performance diagnostics")).toBeNull();
    act(() => {
      window.dispatchEvent(new Event("ludex:perf"));
    });
    expect(screen.getByLabelText("Performance diagnostics")).toBeTruthy();
  });

  it("shows the Rust runtime block when the desktop answers", async () => {
    nativeMock.isNative.mockReturnValue(true);
    nativeMock.runtimeGraphicsInfo.mockResolvedValue(runtime);
    window.location.hash = "#/settings?perf=1";
    render(
      <HashRouter>
        <PerfOverlay />
      </HashRouter>,
    );
    expect(await screen.findByText("NVIDIA 0x10de · nvidia")).toBeTruthy();
    expect(screen.getByText("wayland-0")).toBeTruthy();
    expect(screen.getByText("libwebkit2gtk-4.1.so.0.21.10 · 21.10")).toBeTruthy();
  });
});
