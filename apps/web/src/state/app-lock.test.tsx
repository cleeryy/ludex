// @vitest-environment jsdom
import { useEffect, type ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppLockStatus } from "@/lib/app-lock";

const mocks = vi.hoisted(() => ({
  native: true,
  status: vi.fn(),
  lockApp: vi.fn(),
}));

vi.mock("@/lib/native", () => ({
  isNative: () => mocks.native,
  nativeUnavailable: () => new Error("desktop only"),
}));

vi.mock("@/lib/app-lock", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/app-lock")>();
  return {
    ...actual,
    appLockStatus: mocks.status,
    lockApp: mocks.lockApp,
  };
});

vi.mock("@/screens/lock", () => ({
  LockScreen: ({
    status,
    onUnlocked,
  }: {
    status: AppLockStatus;
    onUnlocked: (next?: AppLockStatus) => void;
  }) => (
    <div data-testid="lock-screen">
      <span>{status.locked ? "locked" : "open"}</span>
      <button type="button" onClick={() => onUnlocked({ ...status, locked: false })}>
        fake unlock
      </button>
    </div>
  ),
}));

import { AppLockGate, useAppLock } from "./app-lock";

const UNLOCKED: AppLockStatus = {
  enabled: true,
  locked: false,
  biometricAvailable: false,
  biometricKind: null,
  idleMinutes: 5,
};
const LOCKED: AppLockStatus = { ...UNLOCKED, locked: true };

function Probe() {
  const { status, lockNow } = useAppLock();
  return (
    <div>
      <span data-testid="probe">{status.locked ? "locked" : "open"}</span>
      <button type="button" onClick={() => void lockNow()}>
        manual lock
      </button>
    </div>
  );
}

function MountProbe({ counter }: { counter: { current: number } }) {
  const { status, lockNow } = useAppLock();
  useEffect(() => {
    counter.current += 1;
  }, [counter]);
  return (
    <div>
      <span data-testid="probe">{status.locked ? "locked" : "open"}</span>
      <button type="button" onClick={() => void lockNow()}>
        manual lock
      </button>
    </div>
  );
}

function renderGate(client = new QueryClient(), child: ReactNode = <Probe />) {
  render(
    <QueryClientProvider client={client}>
      <AppLockGate fallback={<div data-testid="fallback">checking</div>}>{child}</AppLockGate>
    </QueryClientProvider>,
  );
  return client;
}

beforeEach(() => {
  mocks.native = true;
  mocks.status.mockReset();
  mocks.lockApp.mockReset();
  mocks.status.mockResolvedValue(UNLOCKED);
  mocks.lockApp.mockResolvedValue(LOCKED);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("AppLockGate", () => {
  it("renders the app directly in a browser and never calls the native lock", () => {
    mocks.native = false;
    renderGate();
    expect(screen.getByTestId("probe").textContent).toBe("open");
    expect(screen.queryByTestId("lock-screen")).toBeNull();
    expect(mocks.status).not.toHaveBeenCalled();
  });

  it("shows the fallback during the first check and keeps the shell unmounted when locked", async () => {
    let resolveStatus!: (value: AppLockStatus) => void;
    mocks.status.mockReturnValue(
      new Promise<AppLockStatus>((resolve) => {
        resolveStatus = resolve;
      }),
    );
    renderGate();
    expect(screen.getByTestId("fallback")).toBeTruthy();
    expect(screen.queryByTestId("probe")).toBeNull();

    await act(async () => {
      resolveStatus(LOCKED);
    });
    expect(screen.getByTestId("lock-screen")).toBeTruthy();
    expect(screen.queryByTestId("probe")).toBeNull();
  });

  it("falls back to an unlocked app when the status command is unavailable", async () => {
    mocks.status.mockRejectedValue(new Error("unknown command"));
    renderGate();
    await screen.findByTestId("probe");
    expect(screen.queryByTestId("lock-screen")).toBeNull();
  });

  it("remounts the shell with a fresh key after unlocking", async () => {
    mocks.status.mockResolvedValueOnce(LOCKED).mockResolvedValue(UNLOCKED);
    const counter = { current: 0 };
    renderGate(new QueryClient(), <MountProbe counter={counter} />);

    await screen.findByTestId("lock-screen");
    expect(counter.current).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: "fake unlock" }));
    await waitFor(() => expect(screen.getByTestId("probe")).toBeTruthy());
    expect(counter.current).toBe(1);
    expect(screen.queryByTestId("lock-screen")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "manual lock" }));
    await screen.findByTestId("lock-screen");
    expect(screen.queryByTestId("probe")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "fake unlock" }));
    await waitFor(() => expect(screen.getByTestId("probe")).toBeTruthy());
    expect(counter.current).toBe(2);
  });

  it("locks on demand through useAppLock().lockNow and clears the query cache", async () => {
    const client = new QueryClient();
    client.setQueryData(["secret"], "library");
    renderGate(client);

    await screen.findByTestId("probe");
    expect(client.getQueryCache().getAll()).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "manual lock" }));
    await screen.findByTestId("lock-screen");
    expect(mocks.lockApp).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("probe")).toBeNull();
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });

  it("locks after the configured idle delay and clears the query cache", async () => {
    vi.useFakeTimers();
    const client = new QueryClient();
    client.setQueryData(["secret"], "library");
    mocks.status.mockResolvedValue({ ...UNLOCKED, idleMinutes: 5 });
    renderGate(client);
    await act(async () => {});

    expect(screen.getByTestId("probe")).toBeTruthy();
    expect(client.getQueryCache().getAll()).toHaveLength(1);

    await act(async () => {
      vi.advanceTimersByTime(5 * 60_000);
      await Promise.resolve();
    });
    expect(mocks.lockApp).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("lock-screen")).toBeTruthy();
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });

  it("resets the idle timer on activity", async () => {
    vi.useFakeTimers();
    mocks.status.mockResolvedValue({ ...UNLOCKED, idleMinutes: 5 });
    renderGate();
    await act(async () => {});

    await act(async () => {
      vi.advanceTimersByTime(4 * 60_000);
    });
    fireEvent.pointerDown(window);
    await act(async () => {
      vi.advanceTimersByTime(4 * 60_000);
    });
    expect(mocks.lockApp).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(60_000);
      await Promise.resolve();
    });
    expect(mocks.lockApp).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("lock-screen")).toBeTruthy();
  });

  it("does not arm an idle timer when the delay is zero", async () => {
    vi.useFakeTimers();
    mocks.status.mockResolvedValue({ ...UNLOCKED, idleMinutes: 0 });
    renderGate();
    await act(async () => {});
    await act(async () => {
      vi.advanceTimersByTime(24 * 60 * 60_000);
      await Promise.resolve();
    });
    expect(mocks.lockApp).not.toHaveBeenCalled();
    expect(screen.getByTestId("probe")).toBeTruthy();
  });

  it("re-reads the backend on window focus and locks when it reports locked", async () => {
    mocks.status.mockResolvedValueOnce(UNLOCKED).mockResolvedValue(LOCKED);
    renderGate();
    await screen.findByTestId("probe");

    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      await Promise.resolve();
    });
    expect(screen.getByTestId("lock-screen")).toBeTruthy();
    expect(screen.queryByTestId("probe")).toBeNull();
  });
});
