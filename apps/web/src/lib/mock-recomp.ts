/**
 * Browser stand-in for the desktop recomp build flow (#393).
 *
 * Only loaded when the mock adapter is on: the demo build renders the probe,
 * the dump picker, the streamed check/build output and the registered row
 * without Tauri. The scenario is read from localStorage
 * (`ludex.demo.recomp`) so a screenshot run can pin one state:
 *
 *   found (default)  builder present, check and build succeed
 *   missing          builder absent until Locate builder writes a path
 *   check-fail       the project's check exits non-zero
 *   build-fail       the check passes, the build exits non-zero
 */
import { DEMO_GAMES } from "@/data/demo";
import { mockInstalls } from "@/lib/mock-install";
import { recompDumpExtensions } from "@/lib/recomp-setup";
import type {
  InstalledGame,
  RecompBuildResult,
  RecompCheckResult,
  RecompOutputEvent,
  RecompStartEvent,
  RecompToolStatus,
} from "@/lib/types";

export const RECOMP_DEMO_SCENARIO_KEY = "ludex.demo.recomp";

export type RecompDemoScenario = "found" | "missing" | "check-fail" | "build-fail";

const SCENARIOS: readonly RecompDemoScenario[] = ["found", "missing", "check-fail", "build-fail"];

export function recompDemoScenario(): RecompDemoScenario {
  try {
    const raw = window.localStorage.getItem(RECOMP_DEMO_SCENARIO_KEY);
    return SCENARIOS.includes(raw as RecompDemoScenario) ? (raw as RecompDemoScenario) : "found";
  } catch {
    return "found";
  }
}

const BUILDER = "/usr/local/bin/longshot-builder";
const BUILDER_VERSION = "longshot-builder 0.4.2";
const DEMO_DUMP = "/home/mara/Dumps/ocarina-of-time.nup";
const DEMO_OUT_DIR = "/home/mara/.local/share/cloud.cleeryy.ludex/recomp/longshot-oot-switch2/20";

const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => {
    window.setTimeout(resolve, milliseconds);
  });

const toolPaths = new Map<string, string>();
const activeRuns = new Map<string, { cancelled: boolean }>();

type StartHandler = (event: RecompStartEvent) => void;
type OutputHandler = (event: RecompOutputEvent) => void;
const startHandlers = new Set<StartHandler>();
const outputHandlers = new Set<OutputHandler>();

function emitStart(event: RecompStartEvent) {
  for (const handler of [...startHandlers]) handler(event);
}

function emitOutput(event: RecompOutputEvent) {
  for (const handler of [...outputHandlers]) handler(event);
}

function subscribe<T>(handlers: Set<(event: T) => void>, handler: (event: T) => void): () => void {
  handlers.add(handler);
  return () => {
    handlers.delete(handler);
  };
}

const CHECK_LINES = [
  "reading the container header",
  "build id e0f3ccfa9b1d4c7a2f6e8d0b3c5a7e9f",
  "matching Longshot profile e0f3ccfa",
];

const BUILD_LINES = [
  "preparing profile 20",
  "compiling 412 translation units",
  "linking the player binary",
  "writing longshot",
];

function checkArgv(dumpPath: string): string[] {
  return [BUILDER, "check", "--game", dumpPath];
}

function buildArgv(dumpPath: string, outDir: string): string[] {
  return [BUILDER, "build", "--profile", outDir, "--game", dumpPath];
}

async function stream(
  entryId: string,
  command: "check" | "build",
  lines: string[],
  run: { cancelled: boolean },
): Promise<boolean> {
  for (const line of lines) {
    await wait(480);
    if (run.cancelled) return false;
    emitOutput({ entryId, command, stream: "stdout", line });
  }
  await wait(220);
  return !run.cancelled;
}

function begin(entryId: string): { cancelled: boolean } {
  if (activeRuns.has(entryId)) {
    throw new Error("A check or build is already running for this port.");
  }
  const run = { cancelled: false };
  activeRuns.set(entryId, run);
  return run;
}

export const mockRecomp = {
  async toolStatus(entryId: string): Promise<RecompToolStatus> {
    await wait(220);
    const configured = toolPaths.get(entryId);
    if (configured) {
      return { found: true, path: configured, version: BUILDER_VERSION };
    }
    if (recompDemoScenario() === "missing") {
      return { found: false, path: null, version: null };
    }
    return { found: true, path: BUILDER, version: BUILDER_VERSION };
  },

  async saveToolPath(entryId: string, path: string): Promise<void> {
    toolPaths.set(entryId, path);
    await wait(160);
  },

  async pickDump(platform: string): Promise<string | null> {
    await wait(240);
    const extension = recompDumpExtensions(platform)[0] ?? "nup";
    const fromName = /\.([a-z0-9]+)$/i.exec(DEMO_DUMP)?.[1];
    return fromName === extension ? DEMO_DUMP : DEMO_DUMP.replace(/\.[a-z0-9]+$/i, `.${extension}`);
  },

  async pickBuilder(): Promise<string | null> {
    await wait(240);
    return BUILDER;
  },

  async pickBuilderFolder(): Promise<string | null> {
    await wait(240);
    return "/usr/local/bin";
  },

  async pickExecutable(outDir: string): Promise<string | null> {
    await wait(240);
    return `${outDir}/longshot`;
  },

  async check(entryId: string, dumpPath: string): Promise<RecompCheckResult> {
    const argv = checkArgv(dumpPath);
    const run = begin(entryId);
    emitStart({ entryId, command: "check", argv });
    try {
      const completed = await stream(entryId, "check", CHECK_LINES, run);
      if (!completed) {
        return { exitCode: null, ok: false, cancelled: true, argv };
      }
      if (recompDemoScenario() === "check-fail") {
        emitOutput({
          entryId,
          command: "check",
          stream: "stderr",
          line: "error: the dump build does not match profile e0f3ccfa",
        });
        return { exitCode: 2, ok: false, cancelled: false, argv };
      }
      emitOutput({ entryId, command: "check", stream: "stdout", line: "dump accepted" });
      return { exitCode: 0, ok: true, cancelled: false, argv };
    } finally {
      activeRuns.delete(entryId);
    }
  },

  async build(entryId: string, dumpPath: string, outDir: string): Promise<RecompBuildResult> {
    const resolved = outDir.includes("/") ? outDir : DEMO_OUT_DIR;
    const argv = buildArgv(dumpPath, resolved);
    const run = begin(entryId);
    emitStart({ entryId, command: "build", argv, outDir: resolved });
    try {
      const completed = await stream(entryId, "build", BUILD_LINES, run);
      if (!completed) {
        return { exitCode: null, ok: false, cancelled: true, argv, outDir: resolved };
      }
      if (recompDemoScenario() === "build-fail") {
        emitOutput({
          entryId,
          command: "build",
          stream: "stderr",
          line: "error: linker exited with status 1",
        });
        return { exitCode: 1, ok: false, cancelled: false, argv, outDir: resolved };
      }
      emitOutput({ entryId, command: "build", stream: "stdout", line: "build accepted" });
      return { exitCode: 0, ok: true, cancelled: false, argv, outDir: resolved };
    } finally {
      activeRuns.delete(entryId);
    }
  },

  cancel(entryId: string): boolean {
    const run = activeRuns.get(entryId);
    if (!run) return false;
    run.cancelled = true;
    return true;
  },

  async register(gameId: number, outDir: string, executable: string): Promise<InstalledGame> {
    await wait(360);
    const trimmed = executable.trim();
    if (!trimmed) throw new Error("The produced executable is required.");
    const path = trimmed.startsWith("/") ? trimmed : `${outDir}/${trimmed}`;
    if (!path.startsWith(`${outDir}/`)) {
      throw new Error(`The executable must be inside the build folder ${outDir}.`);
    }
    const existing = (await mockInstalls.installed()).find((row) => row.gameId === gameId);
    if (existing) {
      throw new Error("This game already has an install on this machine. Remove it first.");
    }
    const title = DEMO_GAMES.find((game) => game.id === gameId)?.title ?? "Recomp build";
    const row: InstalledGame = {
      gameId,
      versionId: 0,
      title,
      version: null,
      installPath: outDir,
      executable: path,
      sizeBytes: 0,
      installedAt: new Date().toISOString(),
      lastLaunchedAt: null,
      source: "recomp",
      launchUri: path,
    };
    mockInstalls.addInstalled(row);
    return row;
  },

  onStart(handler: StartHandler): Promise<() => void> {
    return Promise.resolve(subscribe(startHandlers, handler));
  },

  onOutput(handler: OutputHandler): Promise<() => void> {
    return Promise.resolve(subscribe(outputHandlers, handler));
  },
};
