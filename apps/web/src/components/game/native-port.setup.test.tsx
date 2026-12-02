// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  GameDetail,
  InstalledGame,
  RecompCandidate,
  RecompCheckResult,
  RecompOutputEvent,
  RecompStartEvent,
} from "@/lib/types";

/**
 * #393 desktop flow: the plate probes the builder, the panel drives the
 * project's check then build, and a successful registration hands the row
 * back as an install. The mock bridge stands in for Tauri; the state machine
 * itself is covered in `lib/recomp-setup.test.ts`.
 */

const mocks = vi.hoisted(() => ({
  gameRecomp: vi.fn(),
  push: vi.fn(),
  launch: vi.fn(),
  toolStatus: vi.fn(),
  pickDump: vi.fn(),
  pickBuilder: vi.fn(),
  pickBuilderFolder: vi.fn(),
  saveToolPath: vi.fn(),
  pickExecutable: vi.fn(),
  check: vi.fn(),
  build: vi.fn(),
  cancel: vi.fn(),
  register: vi.fn(),
  onStart: vi.fn(),
  onOutput: vi.fn(),
}));

let startHandler: ((event: RecompStartEvent) => void) | null = null;
let outputHandler: ((event: RecompOutputEvent) => void) | null = null;
let installedRows = new Map<number, InstalledGame>();

vi.mock("@/lib/flags", () => ({ USING_MOCKS: false }));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { ...actual.api, gameRecomp: mocks.gameRecomp } };
});

vi.mock("@/state/toasts", () => ({
  useToast: () => ({ push: mocks.push }),
}));

vi.mock("@/lib/hooks", () => ({
  useInstalledMap: () => installedRows,
  useLaunchGame: () => ({ mutate: mocks.launch, isPending: false }),
}));

vi.mock("@/lib/native", () => ({
  isNative: () => true,
  native: { openPath: vi.fn(() => Promise.resolve()) },
}));

vi.mock("@/lib/recomp-bridge", () => ({
  recompSetupAvailable: () => true,
  recompBridge: {
    toolStatus: mocks.toolStatus,
    pickDump: mocks.pickDump,
    pickBuilder: mocks.pickBuilder,
    pickBuilderFolder: mocks.pickBuilderFolder,
    saveToolPath: mocks.saveToolPath,
    pickExecutable: mocks.pickExecutable,
    check: mocks.check,
    build: mocks.build,
    cancel: mocks.cancel,
    register: mocks.register,
    onStart: mocks.onStart,
    onOutput: mocks.onOutput,
  },
}));

import { NativePortPanel } from "@/components/game/native-port";

const ENTRY_ID = "longshot-oot-switch2";
const DUMP = "/dumps/oot.nup";
const OUT_DIR = "/home/mara/.local/share/cloud.cleeryy.ludex/recomp/longshot-oot-switch2/20";
const CHECK_ARGV = ["longshot-builder", "check", "--game", DUMP];
const BUILD_ARGV = ["longshot-builder", "build", "--profile", OUT_DIR, "--game", DUMP];

const GAME = {
  id: 20,
  kind: "rom",
  title: "The Legend of Zelda: Ocarina of Time",
} as GameDetail;

const SUPPORTED: RecompCandidate = {
  entry: {
    id: ENTRY_ID,
    title: "The Legend of Zelda: Ocarina of Time (Switch 2)",
    platform: "switch2",
    automation: "cli",
    project: {
      name: "Longshot",
      host: "git.magicbean.dev",
      repo: "MagicBeanDev/Longshot",
      license: "GPL-3.0-or-later",
    },
    match: {
      buildIdPrefix: "e0f3ccfa",
      gameCode: null,
      canonicalSha256: null,
      titleId: "0400486024DEC000",
    },
    toolchain: {
      kind: "builder",
      detect: ["longshot-builder"],
      check: ["longshot-builder", "check", "--game", "{game}"],
      build: ["longshot-builder", "build", "--profile", "{profile}", "--game", "{game}"],
      requirements: ["Vulkan 1.3"],
    },
    notes: "",
  },
  verdict: "supported",
  reason: "the build id matches the supported e0f3ccfa build",
};

const GUIDE: RecompCandidate = {
  ...SUPPORTED,
  entry: {
    ...SUPPORTED.entry,
    id: "recompia-pokopia-switch2",
    automation: "guide",
    project: { name: "Recompia", host: "github.com", repo: "Dittobyte/Recompia", license: "GPL-3.0" },
    toolchain: {
      kind: "launcher",
      detect: [],
      check: [],
      build: [],
      requirements: ["Vulkan"],
    },
  },
};

const INSTALLED: InstalledGame = {
  gameId: 20,
  versionId: 0,
  title: "The Legend of Zelda: Ocarina of Time (Switch 2)",
  version: null,
  installPath: OUT_DIR,
  executable: `${OUT_DIR}/longshot`,
  sizeBytes: 0,
  installedAt: "2026-12-02T10:00:00Z",
  lastLaunchedAt: null,
  source: "recomp",
};

const TOOL = { found: true, path: "/usr/local/bin/longshot-builder", version: "longshot-builder 0.4.2" };

function Wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  installedRows = new Map();
  startHandler = null;
  outputHandler = null;
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.onStart.mockImplementation(async (handler: (event: RecompStartEvent) => void) => {
    startHandler = handler;
    return () => {};
  });
  mocks.onOutput.mockImplementation(async (handler: (event: RecompOutputEvent) => void) => {
    outputHandler = handler;
    return () => {};
  });
  mocks.toolStatus.mockResolvedValue(TOOL);
  mocks.gameRecomp.mockResolvedValue({ candidates: [SUPPORTED] });
  mocks.pickDump.mockResolvedValue(DUMP);
  mocks.pickBuilder.mockResolvedValue("/opt/longshot-builder");
  mocks.saveToolPath.mockResolvedValue(undefined);
  mocks.cancel.mockResolvedValue(true);
});

afterEach(cleanup);

describe("desktop setup entry points", () => {
  it("offers Set up as the primary action when the builder is found", async () => {
    render(<NativePortPanel game={GAME} />, { wrapper: Wrapper });

    const setup = await screen.findByRole("button", { name: "Set up" });
    expect(setup.className).toContain("bg-signal");
    const guide = screen.getByRole("link", { name: /Open setup guide/ });
    expect(guide.className).not.toContain("bg-signal");

    fireEvent.click(setup);
    expect(await screen.findByText("The dump is read on this machine and never uploaded.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hide setup" }).getAttribute("aria-expanded")).toBe(
      "true",
    );
  });

  it("offers Locate builder when the tool is missing and flips to Set up after a path is saved", async () => {
    mocks.toolStatus
      .mockResolvedValueOnce({ found: false, path: null, version: null })
      .mockResolvedValue(TOOL);
    render(<NativePortPanel game={GAME} />, { wrapper: Wrapper });

    expect(await screen.findByText("The builder was not found: longshot-builder.")).toBeTruthy();
    const locate = screen.getByRole("button", { name: /Locate builder/ });
    expect(locate.className).toContain("bg-signal");
    expect(screen.getByRole("link", { name: /Open setup guide/ }).className).not.toContain(
      "bg-signal",
    );

    fireEvent.click(locate);
    await waitFor(() =>
      expect(mocks.saveToolPath).toHaveBeenCalledWith(ENTRY_ID, "/opt/longshot-builder"),
    );
    expect(await screen.findByRole("button", { name: "Set up" })).toBeTruthy();
    expect(screen.queryByText("The builder was not found: longshot-builder.")).toBeNull();
  });

  it("keeps guide-only entries out of the setup flow", async () => {
    mocks.gameRecomp.mockResolvedValue({ candidates: [GUIDE] });
    render(<NativePortPanel game={GAME} />, { wrapper: Wrapper });

    const guide = await screen.findByRole("link", { name: /Open setup guide/ });
    expect(guide.className).toContain("bg-signal");
    expect(screen.queryByRole("button", { name: "Set up" })).toBeNull();
    expect(mocks.toolStatus).not.toHaveBeenCalled();
  });

  it("shows Play on an installed recomp row and launches the produced binary", async () => {
    installedRows.set(20, INSTALLED);
    render(<NativePortPanel game={GAME} />, { wrapper: Wrapper });

    expect(await screen.findByText("Installed")).toBeTruthy();
    expect(screen.getByText("Built from your dump on this machine.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Set up" })).toBeNull();
    expect(screen.queryByText("Support check")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(mocks.launch).toHaveBeenCalledWith({
      id: 20,
      title: GAME.title,
      executable: INSTALLED.executable,
    });
  });
});

describe("desktop setup panel", () => {
  it("streams the check, keeps a failure retryable, builds, then registers", async () => {
    let resolveCheck!: (result: RecompCheckResult) => void;
    mocks.check.mockReturnValue(
      new Promise<RecompCheckResult>((resolve) => {
        resolveCheck = resolve;
      }),
    );

    render(<NativePortPanel game={GAME} />, { wrapper: Wrapper });
    fireEvent.click(await screen.findByRole("button", { name: "Set up" }));
    await waitFor(() => expect(mocks.onStart).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: /Choose file/ }));
    await waitFor(() => expect(mocks.check).toHaveBeenCalledWith(ENTRY_ID, DUMP));
    expect(await screen.findByText("Checking the dump…")).toBeTruthy();

    act(() => {
      startHandler?.({ entryId: ENTRY_ID, command: "check", argv: CHECK_ARGV });
      outputHandler?.({
        entryId: ENTRY_ID,
        command: "check",
        stream: "stdout",
        line: "dump accepted",
      });
    });
    expect(await screen.findByText("longshot-builder check --game /dumps/oot.nup")).toBeTruthy();
    expect(screen.getByText("dump accepted")).toBeTruthy();

    act(() => resolveCheck({ exitCode: 2, ok: false, cancelled: false, argv: CHECK_ARGV }));
    expect(await screen.findByText("The check failed (exit code 2).")).toBeTruthy();
    expect(screen.getByText("dump accepted")).toBeTruthy();

    mocks.check.mockResolvedValue({ exitCode: 0, ok: true, cancelled: false, argv: CHECK_ARGV });
    fireEvent.click(screen.getByRole("button", { name: /Retry check/ }));
    expect(
      await screen.findByText("The dump passed the check. Ready to build."),
    ).toBeTruthy();

    let resolveBuild!: (result: {
      exitCode: number | null;
      ok: boolean;
      cancelled: boolean;
      argv: string[];
      outDir: string;
    }) => void;
    mocks.build.mockReturnValue(
      new Promise((resolve) => {
        resolveBuild = resolve;
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Build" }));
    await waitFor(() => expect(mocks.build).toHaveBeenCalledWith(ENTRY_ID, DUMP, "20"));
    expect(await screen.findByText("Building the port…")).toBeTruthy();

    act(() => {
      startHandler?.({ entryId: ENTRY_ID, command: "build", argv: BUILD_ARGV, outDir: OUT_DIR });
      outputHandler?.({
        entryId: ENTRY_ID,
        command: "build",
        stream: "stdout",
        line: "build accepted",
      });
    });
    act(() =>
      resolveBuild({
        exitCode: 0,
        ok: true,
        cancelled: false,
        argv: BUILD_ARGV,
        outDir: OUT_DIR,
      }),
    );

    expect(
      await screen.findByText("Build finished. Register the executable it produced."),
    ).toBeTruthy();
    expect(screen.getByText(OUT_DIR)).toBeTruthy();

    mocks.register.mockResolvedValue(INSTALLED);
    fireEvent.change(screen.getByLabelText("Executable"), { target: { value: "longshot" } });
    fireEvent.click(screen.getByRole("button", { name: "Register build" }));
    await waitFor(() => expect(mocks.register).toHaveBeenCalledWith(20, OUT_DIR, "longshot"));
    expect(await screen.findByText("Installed. The port is ready to play.")).toBeTruthy();
    expect(mocks.push).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Native port installed", tone: "success" }),
    );
  });

  it("cancels a running check and shows the typed sentence", async () => {
    let resolveCheck!: (result: RecompCheckResult) => void;
    mocks.check.mockReturnValue(
      new Promise<RecompCheckResult>((resolve) => {
        resolveCheck = resolve;
      }),
    );

    render(<NativePortPanel game={GAME} />, { wrapper: Wrapper });
    fireEvent.click(await screen.findByRole("button", { name: "Set up" }));
    await waitFor(() => expect(mocks.onStart).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: /Choose file/ }));
    await screen.findByText("Checking the dump…");
    // The row cannot hide the panel out from under a running command.
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Hide setup" })).toBeNull(),
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mocks.cancel).toHaveBeenCalledWith(ENTRY_ID);

    act(() => resolveCheck({ exitCode: null, ok: false, cancelled: true, argv: CHECK_ARGV }));
    expect(await screen.findByText("The check was cancelled.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Retry check/ })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Hide setup" })).toBeTruthy();
  });
});
