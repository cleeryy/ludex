// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LaunchLogEntry } from "@/lib/types";

/**
 * #394 render tests: the launch log card must make a game-side failure
 * readable, and must not stay silent about it.
 *
 * Empty state, a known signature with the raw log kept below it, and the
 * generic error sentence are the three states the card adds to the Launch
 * section.
 */

const mocks = vi.hoisted(() => ({
  launchLogs: vi.fn(),
  launchLogTail: vi.fn(),
  openLaunchLogFolder: vi.fn(async () => undefined),
}));

vi.mock("@/lib/native", () => ({
  isNative: () => true,
  native: {
    gameSession: async () => null,
    launchLogs: (...args: unknown[]) => mocks.launchLogs(...args),
    launchLogTail: (...args: unknown[]) => mocks.launchLogTail(...args),
    openLaunchLogFolder: mocks.openLaunchLogFolder,
  },
}));

vi.mock("@/lib/api", () => ({ api: {}, USING_MOCKS: false }));

vi.mock("@/state/toasts", () => ({
  useToast: () => ({ push: () => undefined }),
}));

import { LaunchLogPanel } from "@/components/game/launch-log";

const ENTRY: LaunchLogEntry = {
  name: "launch-14-0f8fad5b.log",
  path: "/home/mara/.local/share/ludex/logs/launch-14-0f8fad5b.log",
  size: 12_480,
  modified: "2026-12-03T18:20:00Z",
};

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <LaunchLogPanel gameId={14} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.launchLogs.mockReset();
  mocks.launchLogTail.mockReset();
});

afterEach(cleanup);

describe("LaunchLogPanel", () => {
  it("says so when the game has no launch log yet", async () => {
    mocks.launchLogs.mockResolvedValue([]);

    renderPanel();

    expect(await screen.findByText("No launch log for this game yet.")).toBeTruthy();
    expect(mocks.launchLogTail).not.toHaveBeenCalled();
  });

  it("shows the known video-memory hint and keeps the raw log below it", async () => {
    mocks.launchLogs.mockResolvedValue([ENTRY]);
    mocks.launchLogTail.mockResolvedValue(
      [
        "wrapper: umu-run",
        "Game started",
        "ERROR: Failed to allocate video memory. Total allocated: 5038.71 MB",
      ].join("\n"),
    );

    renderPanel();

    expect(
      await screen.findByText(
        "The game ran out of video memory. Lower the texture pool or resolution, disable ray tracing, and close other GPU-heavy apps before launching.",
      ),
    ).toBeTruthy();
    // The log itself is never replaced by the sentence.
    expect(screen.getByText(/Failed to allocate video memory/)).toBeTruthy();
    expect(screen.getByText(ENTRY.name)).toBeTruthy();
    // One sentence above the log: the generic line does not stack on top.
    expect(
      screen.queryByText("The game reported an error — the last lines are below."),
    ).toBeNull();
  });

  it("shows the neutral error sentence for an unknown error line", async () => {
    mocks.launchLogs.mockResolvedValue([ENTRY]);
    mocks.launchLogTail.mockResolvedValue("wrapper: start\nERROR: something odd happened");

    renderPanel();

    expect(
      await screen.findByText("The game reported an error — the last lines are below."),
    ).toBeTruthy();
    expect(screen.getByText(/something odd happened/)).toBeTruthy();
  });

  it("does not raise the sentence for a clean tail", async () => {
    mocks.launchLogs.mockResolvedValue([ENTRY]);
    mocks.launchLogTail.mockResolvedValue("wrapper: start\nfirst frame\nwrapper: exit 0");

    renderPanel();

    expect(await screen.findByText(ENTRY.name)).toBeTruthy();
    await waitFor(() => expect(screen.getByText(/first frame/)).toBeTruthy());
    expect(
      screen.queryByText("The game reported an error — the last lines are below."),
    ).toBeNull();
  });
});
