// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { formatDate } from "@/lib/format";
import { formatRelativeTime } from "@/lib/i18n";
import type { AppNotification, InstallJob } from "@/lib/types";
import {
  ConsoleNotificationsSheet,
  notificationTime,
} from "@/components/console/surfaces/console-notifications-sheet";
import {
  CommandMenu,
  COMMAND_ITEMS,
  DownloadBar,
  DownloadsOverlay,
  downloadGroupOf,
  downloadOverlayEntries,
  downloadRowActions,
  downloadRowPercent,
} from "./overlays";

afterEach(cleanup);

beforeAll(() => {
  // `motion` reads the reduced-motion media query during render; jsdom has no
  // implementation.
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
});

const MiB = 1024 * 1024;

const baseJob = {
  jobId: "job_1",
  gameId: 7,
  versionId: 70,
  phase: "downloading",
  bytesDone: 400,
  bytesTotal: 1_000,
  speedBps: 8 * MiB,
  message: null,
  installPath: null,
  stream: false,
  resumable: true,
  entriesDone: null,
  entriesTotal: null,
  currentEntry: null,
  resumedEntries: null,
  reconnecting: false,
  attempt: 1,
  lastError: null,
  stalledForMs: null,
  queuePosition: 0,
} as InstallJob;

function makeJob(overrides: Partial<InstallJob>): InstallJob {
  return { ...baseJob, ...overrides } as InstallJob;
}

const shell = {
  active: 0,
  onChoose: () => {},
  onHighlight: () => {},
  reduceMotion: true,
  instant: true,
  context: "downloads" as const,
  layout: "grid" as const,
  connected: false,
  family: "xbox" as const,
  onClose: () => {},
};

function renderOverlay(jobs: readonly InstallJob[], history: readonly InstallJob[] = []) {
  return render(<DownloadsOverlay {...shell} jobs={jobs} history={history} titleFor={(job) => job.jobId} />);
}

describe("download rows and groups (M5 C.1)", () => {
  it("bands jobs by phase: active, queue, then history", () => {
    for (const phase of ["downloading", "verifying", "extracting", "finalizing"] as const) {
      expect(downloadGroupOf(makeJob({ phase }))).toBe("active");
    }
    for (const phase of ["queued", "paused", "waitingForSpace"] as const) {
      expect(downloadGroupOf(makeJob({ phase }))).toBe("queue");
    }
    for (const phase of ["done", "error", "cancelled", "interrupted"] as const) {
      expect(downloadGroupOf(makeJob({ phase }))).toBe("history");
    }
  });

  it("orders entries Active, Queue, bulk actions, then History", () => {
    const running = makeJob({ jobId: "a", phase: "downloading" });
    const queued = makeJob({ jobId: "q", phase: "queued" });
    const paused = makeJob({ jobId: "p", phase: "paused" });
    const done = makeJob({ jobId: "h", phase: "done" });

    expect(
      downloadOverlayEntries([queued, running, paused], [done]).map((entry) =>
        entry.kind === "active" ? `${entry.group}:${entry.job.jobId}` : entry.kind,
      ),
    ).toEqual(["active:a", "queue:q", "queue:p", "pause-all", "clear-finished", "history"]);

    // No work left to pause: the bulk row goes away, history keeps its own.
    expect(
      downloadOverlayEntries([makeJob({ jobId: "p", phase: "paused" })], [done]).map((entry) => entry.kind),
    ).toEqual(["active", "clear-finished", "history"]);
    expect(downloadOverlayEntries([], [done]).map((entry) => entry.kind)).toEqual([
      "clear-finished",
      "history",
    ]);
  });

  it("withholds the percent from every indeterminate phase", () => {
    expect(downloadRowPercent(makeJob({ phase: "downloading" }))).toBe(40);
    expect(downloadRowPercent(makeJob({ phase: "paused" }))).toBe(40);
    for (const phase of ["queued", "waitingForSpace", "verifying", "finalizing"] as const) {
      expect(downloadRowPercent(makeJob({ phase, bytesDone: 1_000 }))).toBeNull();
    }
  });

  it("renders Active / Queue / History headings only when more than one band is present", () => {
    const running = makeJob({ jobId: "job_run", phase: "downloading" });
    const queued = makeJob({ jobId: "job_queue", phase: "queued" });
    const done = makeJob({ jobId: "job_done", phase: "done" });

    renderOverlay([running, queued, makeJob({ jobId: "job_paused", phase: "paused" })], [done]);
    expect(screen.getAllByText(/^(Active|Queue|History)$/).map((node) => node.textContent)).toEqual([
      "Active",
      "Queue",
      "History",
    ]);

    cleanup();
    renderOverlay([running]);
    expect(screen.queryByText("Active")).toBeNull();

    cleanup();
    renderOverlay([], [done]);
    expect(screen.queryByText("History")).toBeNull();
    expect(screen.getByText("Clear finished")).toBeTruthy();
  });

  it("reads the player phase words: Preparing, Downloading, Installing, Space required", () => {
    renderOverlay([
      makeJob({ jobId: "job_queue", phase: "queued" }),
      makeJob({ jobId: "job_live", phase: "downloading" }),
      makeJob({ jobId: "job_verify", phase: "verifying", bytesDone: 1_000 }),
      makeJob({ jobId: "job_space", phase: "waitingForSpace" }),
    ]);
    expect(screen.getByText("Preparing")).toBeTruthy();
    expect(screen.getByText("Downloading")).toBeTruthy();
    expect(screen.getByText("Installing", { selector: "span" })).toBeTruthy();
    expect(screen.getByText("Space required")).toBeTruthy();
  });

  it("never prints a percent for indeterminate work", () => {
    renderOverlay([
      makeJob({ jobId: "job_verify", phase: "verifying", bytesDone: 1_000, bytesTotal: 1_000 }),
      makeJob({ jobId: "job_space", phase: "waitingForSpace", bytesDone: 0, bytesTotal: 1_000 }),
      makeJob({ jobId: "job_queued", phase: "queued", bytesDone: 1_000, bytesTotal: 1_000 }),
    ]);
    expect(screen.queryByText("100%")).toBeNull();
    expect(screen.queryByText("0%")).toBeNull();
    // Header aggregate included: no row percent means no aggregate percent.
    expect(screen.queryByText(/%/)).toBeNull();
    expect(document.querySelectorAll('[data-bp-download-bar="indeterminate"]').length).toBe(4);
    expect(document.querySelector('[data-bp-download-bar] [aria-valuenow]')).toBeNull();
  });
});

describe("one thin bar per task (M5 C.1)", () => {
  it("fills a determinate bar with transform: scaleX(percent)", () => {
    const { container } = renderOverlay([makeJob({ phase: "downloading", bytesDone: 400, bytesTotal: 1_000 })]);
    const rowBar = screen.getByRole("progressbar", { name: "job_1 40%" });
    const fill = rowBar.querySelector("[data-bp-download-fill]");
    expect(rowBar.getAttribute("data-bp-download-bar")).toBe("determinate");
    expect(rowBar.getAttribute("aria-valuenow")).toBe("40");
    expect((fill as HTMLElement).style.transform).toBe("scaleX(0.4)");
    // Exactly one bar per task plus the header aggregate, never a segmented gauge.
    expect(container.querySelectorAll(".bp-download-bar").length).toBe(2);
    expect(container.querySelector(".bp-download-bar[role='progressbar']")).toBeTruthy();
  });

  it("breathes with opacity only when the percent is unknown", () => {
    const { container } = render(<DownloadBar percent={null} label="Verifying" />);
    const barNode = screen.getByRole("progressbar", { name: "Verifying" });
    expect(barNode.getAttribute("data-bp-download-bar")).toBe("indeterminate");
    expect(barNode.hasAttribute("aria-valuenow")).toBe(false);
    // No transform on the fill: the indeterminate state must not move.
    expect(container.querySelector<HTMLElement>("[data-bp-download-fill]")?.style.transform).toBe("");
  });

  it("prints speed as megabytes per second with a space", () => {
    renderOverlay([makeJob({ phase: "downloading", speedBps: 38 * MiB })]);
    expect(screen.getAllByText("38 MB/s").length).toBeGreaterThan(0);
  });
});

describe("console downloads overlay (issue 237 / B3)", () => {
  it("renders active queue rows with the bulk Pause all action", () => {
    renderOverlay([makeJob({})]);
    expect(screen.getByText("job_1")).toBeTruthy();
    expect(screen.getAllByText("40%").length).toBeGreaterThan(0);
    expect(screen.getByText("Pause all")).toBeTruthy();
    expect(screen.getAllByRole("progressbar").length).toBeGreaterThanOrEqual(2);
  });

  it("renders inline row action sheet with Pause/Cancel/Resume/Retry/Open folder/Remove", () => {
    const job = makeJob({});
    expect(downloadRowActions(job).map((a) => a.id)).toEqual(["pause", "cancel", "back"]);
    const failedWithFolder: InstallJob = {
      ...job,
      phase: "error",
      installPath: "/games/chrono",
    };
    expect(downloadRowActions(failedWithFolder).map((a) => a.id)).toEqual([
      "retry",
      "open-folder",
      "remove",
      "back",
    ]);
    const paused: InstallJob = { ...job, phase: "paused" };
    expect(downloadRowActions(paused).map((a) => a.id)).toEqual(["resume", "cancel", "back"]);

    render(
      <DownloadsOverlay
        {...shell}
        jobs={[job]}
        selectedJob={job}
        titleFor={() => "Chrono Trigger"}
      />,
    );
    expect(screen.getByText("Pause")).toBeTruthy();
    expect(screen.getByText("Cancel")).toBeTruthy();
    expect(screen.getByText("Back")).toBeTruthy();
  });

  it("keeps the empty state when no install is active", () => {
    renderOverlay([]);
    expect(screen.getByText("No downloads running.")).toBeTruthy();
  });
});

describe("notifications sheet (M5 C.2)", () => {
  const DAY_MS = 24 * 60 * 60 * 1000;

  function notification(
    overrides: Partial<AppNotification> & { id: number; createdAt: string },
  ): AppNotification {
    return {
      kind: "friend_request",
      readAt: null,
      actor: { username: "ada" } as AppNotification["actor"],
      game: null,
      achievement: null,
      payload: {},
      ...overrides,
    };
  }

  function renderSheet(notifications: AppNotification[]) {
    return render(
      <ConsoleNotificationsSheet
        active={0}
        onChoose={() => {}}
        onHighlight={() => {}}
        online
        notifications={notifications}
        unreadCount={notifications.filter((item) => item.readAt === null).length}
        loading={false}
        error={null}
        onRetry={() => {}}
        context="notifications"
        layout="grid"
        connected
        family="xbox"
        reduceMotion
        instant
        onClose={() => {}}
      />,
    );
  }

  it("lists every notification: no cap, no showing-x-of-y copy", () => {
    const now = Date.now();
    const items = Array.from({ length: 6 }, (_, index) =>
      notification({
        id: index + 1,
        createdAt: new Date(now - (index + 1) * 60 * 60 * 1000).toISOString(),
        actor: { username: `player${index}` } as AppNotification["actor"],
      }),
    );
    renderSheet(items);
    expect(screen.getAllByRole("listitem").length).toBe(6);
    expect(screen.queryByText(/Showing \d+ of \d+/)).toBeNull();
    expect(screen.getByText("Mark all as read")).toBeTruthy();
    expect(screen.queryByText("No notifications yet.")).toBeNull();
  });

  it("lets a title take two lines while details stay one line", () => {
    renderSheet([notification({ id: 1, createdAt: new Date().toISOString() })]);
    const title = screen.getByText("ada sent you a friend request");
    expect(title.className).toContain("line-clamp-2");
    expect(title.className).not.toContain("truncate");
    // The detail under the title stays a single truncated line.
    expect(screen.getByText("Friend request").className).toContain("truncate");
  });

  it("reads relative time under a week and an absolute date beyond", () => {
    const now = Date.UTC(2026, 11, 10, 12, 0, 0);
    const sixDays = new Date(now - 6 * DAY_MS).toISOString();
    const tenDays = new Date(now - 10 * DAY_MS).toISOString();
    expect(notificationTime(sixDays, now)).toMatch(/ago/);
    expect(notificationTime(sixDays, now)).not.toBe(formatDate(sixDays));
    expect(notificationTime(tenDays, now)).toBe(formatDate(tenDays));
    // Exactly a week old already reads as a date.
    expect(notificationTime(new Date(now - 7 * DAY_MS).toISOString(), now)).toBe(
      formatDate(new Date(now - 7 * DAY_MS).toISOString()),
    );
    expect(notificationTime("not-a-date", now)).toBe("—");
  });

  it("falls back to the relative formatter inside the week", () => {
    const now = Date.UTC(2026, 11, 10, 12, 0, 0);
    const twoHours = new Date(now - 2 * 60 * 60 * 1000).toISOString();
    expect(notificationTime(twoHours, now)).toBe(
      formatRelativeTime(twoHours, now),
    );
  });
});

describe("system menu (issue 298 / 2026-12 redesign)", () => {
  it("keeps the diagnostics bundle reachable with the pad only", () => {
    expect(COMMAND_ITEMS.some((item) => item.id === "diagnostics")).toBe(true);
    render(
      <CommandMenu
        active={0}
        onChoose={() => {}}
        onHighlight={() => {}}
        downloads={0}
        reduceMotion
        instant
        context="menu"
        layout="grid"
        connected
        family="xbox"
        onClose={() => {}}
      />,
    );
    // Every row is a focusable button driven by the same ring as the library.
    expect(screen.getByRole("button", { name: /Diagnostics/ })).toBeTruthy();
    // The menu is the console's only map: Home first, Power last, no subtitle
    // teaching the input model.
    const labels = screen.getAllByRole("listitem").map((item) => item.textContent?.trim());
    expect(labels[0]).toContain("Home");
    expect(labels[labels.length - 1]).toContain("Power");
    expect(screen.queryByText(/B closes this menu/)).toBeNull();
  });
});
