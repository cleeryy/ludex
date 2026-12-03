// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CloudSaveStatus } from "@/lib/types";

/**
 * A rejected desktop session is one explicit state, not a generic error.
 *
 * The panel must say the server rejected the session and offer one action that
 * signs out and opens the login screen. It must not keep offering "Sync now".
 */

const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  signOut: vi.fn(async () => undefined),
}));

vi.mock("@/lib/native", () => ({
  isNative: () => true,
  native: {
    cloudSaveStatus: (...args: unknown[]) => mocks.status(...args),
    onCloudSaveSynced: async () => () => undefined,
    onCloudSavePending: async () => () => undefined,
    onCloudSaveDetected: async () => () => undefined,
    onCloudSaveAuthRequired: async () => () => undefined,
  },
}));

vi.mock("@/lib/api", () => ({
  api: { listSaves: vi.fn(async () => []) },
  USING_MOCKS: false,
}));

vi.mock("@/state/toasts", () => ({
  useToast: () => ({ push: () => undefined }),
}));

vi.mock("@/state/auth", () => ({
  useAuth: () => ({ signOut: mocks.signOut }),
}));

vi.mock("@/components/game/my-saves", () => ({
  MySavesPanel: () => <div data-testid="my-saves" />,
}));

import { CloudSavesPanel } from "@/components/game/cloud-saves";

function status(patch: Partial<CloudSaveStatus> = {}): CloudSaveStatus {
  return {
    gameId: 7,
    serverConfigured: false,
    authRequired: true,
    paths: [
      {
        path: "/home/mara/.local/share/OuterWilds",
        kind: "directory",
        primary: true,
        exists: true,
        files: 0,
        sizeBytes: 0,
        lastModified: null,
        identity: null,
        rootKind: null,
        relativePath: null,
        originPlatform: "linux",
        availability: "present",
        resolvedPath: null,
      },
    ],
    candidates: [],
    localFiles: 0,
    localBytes: 0,
    localNewestMtime: null,
    latest: null,
    lastHash: null,
    lastUploadAt: null,
    lastRestoreAt: null,
    toggle: { enabled: true, reason: "on" },
    conflict: null,
    policy: { policy: "ask", deviceId: null },
    clockOffsetSecs: 0,
    pending: {
      pending: false,
      attempts: 0,
      nextAttemptAt: null,
      error: "The server rejected the saved session. Sign in again.",
    },
    pendingMappings: [],
    deviceId: "dev-1",
    lastDetectionAt: "2026-12-03T09:00:00Z",
    message: null,
    ...patch,
  };
}

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route
            path="/"
            element={<CloudSavesPanel gameId={7} title="Outer Wilds" installed />}
          />
          <Route path="/login" element={<p>login screen</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  mocks.status.mockReset();
  mocks.signOut.mockClear();
});

describe("cloud saves auth state", () => {
  it("asks for one new sign-in and opens the login screen", async () => {
    mocks.status.mockResolvedValue(status());
    renderPanel();

    expect(await screen.findByText("The server rejected the saved session")).toBeTruthy();
    const syncNow = screen.getByRole("button", { name: "Sync now" }) as HTMLButtonElement;
    expect(syncNow.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Sign in again" }));

    await waitFor(() => expect(mocks.signOut).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("login screen")).toBeTruthy();
  });

  it("shows no auth prompt while the session is accepted", async () => {
    mocks.status.mockResolvedValue(
      status({
        authRequired: false,
        serverConfigured: true,
        pending: { pending: false, attempts: 0, nextAttemptAt: null, error: null },
      }),
    );
    renderPanel();

    await screen.findByRole("button", { name: "Sync now" });
    expect(screen.queryByText("The server rejected the saved session")).toBeNull();
    expect(screen.queryByRole("button", { name: "Sign in again" })).toBeNull();
    expect((screen.getByRole("button", { name: "Sync now" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });
});
