// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetNativePads, setNativeWindowBlurred } from "@/lib/native-pad";
import { LAUNCH_CEILING_MS, LAUNCH_FAIL_HOLD_MS } from "./launch-plate";
import {
  LAUNCH_BLUR_SETTLE_MS,
  LAUNCH_HANDOFF_CEILING_MS,
  LAUNCH_MIN_HOLD_MS,
  LAUNCH_SHOWN_HOLD_MS,
  LAUNCH_WINDOW_CEILING_MS,
  LAUNCH_WINDOW_SLOW_MS,
} from "./launch-watch";
import { useConsoleLaunch } from "./use-console-launch";

type FocusReport = { gameId: number; sessionId: string; focused: boolean; reason?: string | null };
type ExitReport = { gameId: number; sessionId: string; exitCode?: number | null; immediateExit?: boolean };

const bridge = vi.hoisted(() => ({
  nativeApp: true,
  focus: [] as Array<(report: FocusReport) => void>,
  exited: [] as Array<(report: ExitReport) => void>,
  pending: [] as Array<{ resolve: (value: { sessionId: string }) => void; reject: (cause: Error) => void }>,
  calls: 0,
}));

vi.mock("@/lib/native", () => ({
  isNative: () => bridge.nativeApp,
  native: {
    onGameFocus: (handler: (report: FocusReport) => void) => {
      bridge.focus.push(handler);
      return Promise.resolve(() => undefined);
    },
    onGameExited: (handler: (report: ExitReport) => void) => {
      bridge.exited.push(handler);
      return Promise.resolve(() => undefined);
    },
    onNativePadState: () => Promise.resolve(() => undefined),
    onWindowFocusChanged: () => Promise.resolve(() => undefined),
  },
}));

vi.mock("@/lib/hooks", () => ({
  useLaunchGame: () => ({
    mutateAsync: () => {
      bridge.calls += 1;
      return new Promise<{ sessionId: string }>((resolve, reject) => bridge.pending.push({ resolve, reject }));
    },
  }),
}));

vi.mock("@/lib/ui-sound", () => ({ uiSound: { play: () => undefined } }));

const game = { id: 7, title: "Hades", coverUrl: null, backgroundUrl: null };

async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function start(started = vi.fn()) {
  const hook = renderHook(() => useConsoleLaunch(started));
  await settle();
  act(() => hook.result.current.launch(game));
  return { hook, started };
}

/** `launch_game` answers: the process exists. */
async function spawn() {
  bridge.pending.at(-1)?.resolve({ sessionId: "s1" });
  await settle();
}

describe("the Console launch", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "Date"] });
    bridge.nativeApp = true;
    bridge.focus.length = 0;
    bridge.exited.length = 0;
    bridge.pending.length = 0;
    bridge.calls = 0;
    resetNativePads();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetNativePads();
  });

  it("keeps the plate up after the process starts, until the game is on screen", async () => {
    const { hook, started } = await start();
    expect(hook.result.current.state?.status).toBe("launching");

    await advance(300);
    await spawn();
    expect(started).toHaveBeenCalledWith({ sessionId: "s1", gameId: 7, title: "Hades" });
    expect(hook.result.current.state?.status).toBe("starting");

    // The old plate left 900 ms after the press. This one is still there.
    await advance(6_000);
    expect(hook.result.current.state?.status).toBe("starting");

    // The desktop app reports the game's window in the foreground.
    act(() => bridge.focus.forEach((handler) => handler({ gameId: 7, sessionId: "s1", focused: true })));
    await advance(LAUNCH_SHOWN_HOLD_MS - 50);
    expect(hook.result.current.state).not.toBeNull();
    await advance(100);
    expect(hook.result.current.state).toBeNull();
  });

  it("still reads for a moment when the game shows up at once", async () => {
    const { hook } = await start();
    await spawn();
    act(() => bridge.focus.forEach((handler) => handler({ gameId: 7, sessionId: "s1", focused: true })));
    await advance(LAUNCH_MIN_HOLD_MS - 100);
    expect(hook.result.current.state).not.toBeNull();
    await advance(200);
    expect(hook.result.current.state).toBeNull();
  });

  it("accepts a report that arrives before the command's own answer", async () => {
    const { hook } = await start();
    act(() => bridge.focus.forEach((handler) => handler({ gameId: 7, sessionId: "s1", focused: true })));
    await advance(LAUNCH_MIN_HOLD_MS + 500);
    // Nothing closes before the launch itself has answered.
    expect(hook.result.current.state?.status).toBe("launching");
    await spawn();
    await advance(LAUNCH_SHOWN_HOLD_MS + 50);
    expect(hook.result.current.state).toBeNull();
  });

  it("ignores reports about another game", async () => {
    const { hook } = await start();
    await spawn();
    act(() => bridge.focus.forEach((handler) => handler({ gameId: 99, sessionId: "other", focused: true })));
    await advance(LAUNCH_MIN_HOLD_MS + 1_000);
    expect(hook.result.current.state?.status).toBe("starting");
  });

  it("leaves when Ludex has lost the focus to the game for a while", async () => {
    const { hook } = await start();
    await spawn();
    await advance(4_000);

    // A flicker (a splash screen that opens and closes) is not the game.
    act(() => setNativeWindowBlurred(true));
    await advance(LAUNCH_BLUR_SETTLE_MS - 200);
    act(() => setNativeWindowBlurred(false));
    await advance(3_000);
    expect(hook.result.current.state?.status).toBe("starting");

    act(() => setNativeWindowBlurred(true));
    await advance(LAUNCH_BLUR_SETTLE_MS + LAUNCH_SHOWN_HOLD_MS + 50);
    expect(hook.result.current.state).toBeNull();
  });

  it("does not take a focus loss before the process exists for the game", async () => {
    const { hook } = await start();
    act(() => setNativeWindowBlurred(true));
    await advance(LAUNCH_BLUR_SETTLE_MS + LAUNCH_MIN_HOLD_MS + 1_000);
    expect(hook.result.current.state?.status).toBe("launching");
    act(() => setNativeWindowBlurred(false));
    await spawn();
    await advance(LAUNCH_MIN_HOLD_MS);
    expect(hook.result.current.state?.status).toBe("starting");
  });

  it("stops waiting when the desktop app found no window to show", async () => {
    const { hook } = await start();
    await spawn();
    await advance(30_000);
    expect(hook.result.current.state?.status).toBe("slow");
    act(() => bridge.focus.forEach((handler) => handler({ gameId: 7, sessionId: "s1", focused: false, reason: "noWindow" })));
    await advance(10);
    expect(hook.result.current.state).toBeNull();
  });

  it("gives a launcher that took over time to show the game, then leaves", async () => {
    const { hook } = await start();
    await spawn();
    await advance(1_000);
    act(() => bridge.exited.forEach((handler) => handler({ gameId: 7, sessionId: "s1", exitCode: 0, immediateExit: true })));
    await advance(LAUNCH_MIN_HOLD_MS + 2_000);
    expect(hook.result.current.state).not.toBeNull();
    await advance(LAUNCH_HANDOFF_CEILING_MS);
    expect(hook.result.current.state).toBeNull();
  });

  it("leaves when the game crashed at start", async () => {
    const { hook } = await start();
    await spawn();
    await advance(1_000);
    act(() => bridge.exited.forEach((handler) => handler({ gameId: 7, sessionId: "s1", exitCode: 0xc0000409, immediateExit: true })));
    await advance(LAUNCH_MIN_HOLD_MS);
    expect(hook.result.current.state).toBeNull();
  });

  it("admits a slow start, lets B dismiss it, and never waits forever", async () => {
    const { hook } = await start();
    await spawn();
    await advance(LAUNCH_WINDOW_SLOW_MS - 100);
    expect(hook.result.current.state?.status).toBe("starting");
    await advance(200);
    expect(hook.result.current.state?.status).toBe("slow");
    await advance(LAUNCH_WINDOW_CEILING_MS);
    expect(hook.result.current.state).toBeNull();

    // Dismissed by hand: a late report must not touch the next launch's plate.
    act(() => hook.result.current.launch(game));
    await spawn();
    await advance(LAUNCH_WINDOW_SLOW_MS + 100);
    act(() => hook.result.current.dismiss());
    expect(hook.result.current.state).toBeNull();
    await advance(LAUNCH_WINDOW_CEILING_MS);
    expect(hook.result.current.state).toBeNull();
  });

  it("says so when the launch command itself is slow, and when it fails", async () => {
    const { hook } = await start();
    await advance(LAUNCH_CEILING_MS + 100);
    expect(hook.result.current.state?.status).toBe("slow");
    bridge.pending.at(-1)?.reject(new Error("The executable is missing."));
    await settle();
    expect(hook.result.current.state?.status).toBe("failed");
    expect(hook.result.current.state?.detail).toContain("executable is missing");
    await advance(LAUNCH_FAIL_HOLD_MS + 100);
    expect(hook.result.current.state).toBeNull();
  });

  it("outside the desktop app, where nothing reports, leaves after the minimum hold", async () => {
    bridge.nativeApp = false;
    const { hook } = await start();
    await spawn();
    await advance(LAUNCH_MIN_HOLD_MS - 100);
    expect(hook.result.current.state).not.toBeNull();
    await advance(200);
    expect(hook.result.current.state).toBeNull();
  });
});
