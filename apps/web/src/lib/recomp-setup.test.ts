import { describe, expect, it } from "vitest";
import type {
  InstalledGame,
  RecompBuildResult,
  RecompCandidate,
  RecompCheckResult,
  RecompEntry,
  RecompStartEvent,
} from "@/lib/types";
import {
  formatRecompArgv,
  initialRecompSetupState,
  isRecompCommandRunning,
  isRecompRunning,
  RECOMP_LOG_LINES,
  recompBuilderNames,
  recompCanSetUp,
  recompDumpExtensions,
  recompPhaseCopy,
  recompPhaseTone,
  recompSetupReducer,
  recompStepStatuses,
  type RecompSetupState,
} from "@/lib/recomp-setup";

const ENTRY_ID = "longshot-oot-switch2";

const CHECK_ARGV = ["/usr/local/bin/longshot-builder", "check", "--game", "/dumps/oot.nup"];
const BUILD_ARGV = [
  "/usr/local/bin/longshot-builder",
  "build",
  "--profile",
  "/app/recomp/longshot-oot-switch2/20",
  "--game",
  "/dumps/oot.nup",
];
const OUT_DIR = "/app/recomp/longshot-oot-switch2/20";

function entry(patch: Partial<RecompEntry> = {}): RecompEntry {
  return {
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
    ...patch,
  };
}

function candidate(patch: Partial<RecompCandidate> = {}): RecompCandidate {
  return { entry: entry(), verdict: "supported", reason: "…", ...patch };
}

function start(command: "check" | "build", argv = CHECK_ARGV, outDir?: string): RecompStartEvent {
  return { entryId: ENTRY_ID, command, argv, outDir };
}

function checkResult(patch: Partial<RecompCheckResult> = {}): RecompCheckResult {
  return { exitCode: 0, ok: true, cancelled: false, argv: CHECK_ARGV, ...patch };
}

function buildResult(patch: Partial<RecompBuildResult> = {}): RecompBuildResult {
  return { exitCode: 0, ok: true, cancelled: false, argv: BUILD_ARGV, outDir: OUT_DIR, ...patch };
}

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

/** Walk a state to `ready` without repeating the setup in every test. */
function readyState(): RecompSetupState {
  let state = initialRecompSetupState();
  state = recompSetupReducer(state, { type: "dump", dumpPath: "/dumps/oot.nup" });
  state = recompSetupReducer(state, { type: "check" });
  state = recompSetupReducer(state, { type: "start", event: start("check") });
  state = recompSetupReducer(state, { type: "checkResult", result: checkResult() });
  return state;
}

/** Walk a state to `built` with one produced executable recorded. */
function builtState(): RecompSetupState {
  let state = readyState();
  state = recompSetupReducer(state, { type: "build" });
  state = recompSetupReducer(state, { type: "start", event: start("build", BUILD_ARGV, OUT_DIR) });
  state = recompSetupReducer(state, { type: "buildResult", result: buildResult() });
  return recompSetupReducer(state, { type: "executable", value: "longshot" });
}

describe("recomp setup machine", () => {
  it("starts idle with the dump step current and nothing to show", () => {
    const state = initialRecompSetupState();
    expect(state.phase).toBe("idle");
    expect(state.argv).toBeNull();
    expect(state.log).toEqual([]);
    expect(recompPhaseCopy(state)).toBe("Choose the dump this port builds from.");
    expect(recompStepStatuses(state)).toEqual({
      dump: "current",
      check: "todo",
      build: "todo",
      install: "todo",
    });
  });

  it("runs the check, shows the exact argv from the start event and the streamed log", () => {
    let state = initialRecompSetupState();
    state = recompSetupReducer(state, { type: "dump", dumpPath: "/dumps/oot.nup" });
    state = recompSetupReducer(state, { type: "check" });

    expect(state.phase).toBe("checking");
    expect(state.command).toBe("check");
    expect(recompPhaseCopy(state)).toBe("Checking the dump…");
    expect(isRecompCommandRunning(state.phase)).toBe(true);

    state = recompSetupReducer(state, { type: "start", event: start("check") });
    expect(state.argv).toEqual(CHECK_ARGV);

    state = recompSetupReducer(state, {
      type: "output",
      event: { entryId: ENTRY_ID, command: "check", stream: "stdout", line: "dump accepted" },
    });
    expect(state.log).toEqual([{ command: "check", stream: "stdout", line: "dump accepted" }]);

    state = recompSetupReducer(state, { type: "checkResult", result: checkResult() });
    expect(state.phase).toBe("ready");
    expect(recompPhaseCopy(state)).toBe("The dump passed the check. Ready to build.");
    expect(recompStepStatuses(state)).toEqual({
      dump: "done",
      check: "done",
      build: "current",
      install: "todo",
    });
  });

  it("keeps the dump and the log when the check fails", () => {
    let state = initialRecompSetupState();
    state = recompSetupReducer(state, { type: "dump", dumpPath: "/dumps/oot.nup" });
    state = recompSetupReducer(state, { type: "check" });
    state = recompSetupReducer(state, { type: "start", event: start("check") });
    state = recompSetupReducer(state, {
      type: "output",
      event: { entryId: ENTRY_ID, command: "check", stream: "stderr", line: "error: wrong build" },
    });
    state = recompSetupReducer(state, {
      type: "checkResult",
      result: checkResult({ exitCode: 2, ok: false }),
    });

    expect(state.phase).toBe("checkFailed");
    expect(state.dumpPath).toBe("/dumps/oot.nup");
    expect(state.argv).toEqual(CHECK_ARGV);
    expect(state.log).toHaveLength(1);
    expect(recompPhaseCopy(state)).toBe("The check failed (exit code 2).");
    expect(recompStepStatuses(state).check).toBe("failed");
    expect(recompPhaseTone(state.phase)).toBe("danger");
  });

  it("treats a cancelled check as a failure with its own sentence", () => {
    let state = initialRecompSetupState();
    state = recompSetupReducer(state, { type: "dump", dumpPath: "/dumps/oot.nup" });
    state = recompSetupReducer(state, { type: "check" });
    state = recompSetupReducer(state, {
      type: "checkResult",
      result: checkResult({ exitCode: null, ok: false, cancelled: true }),
    });
    expect(state.phase).toBe("checkFailed");
    expect(state.cancelled).toBe(true);
    expect(recompPhaseCopy(state)).toBe("The check was cancelled.");
  });

  it("uses a command rejection as the one failure sentence", () => {
    let state = initialRecompSetupState();
    state = recompSetupReducer(state, { type: "dump", dumpPath: "/dumps/missing.nup" });
    state = recompSetupReducer(state, { type: "check" });
    state = recompSetupReducer(state, {
      type: "checkError",
      message: "The dump file does not exist.",
    });
    expect(state.phase).toBe("checkFailed");
    expect(recompPhaseCopy(state)).toBe("The dump file does not exist.");
  });

  it("builds only after the check passed and records the exact folder", () => {
    let state = readyState();
    expect(state.phase).toBe("ready");

    state = recompSetupReducer(state, { type: "build" });
    expect(state.phase).toBe("building");
    expect(state.command).toBe("build");
    expect(state.log).toEqual([]);
    expect(recompPhaseCopy(state)).toBe("Building the port…");

    state = recompSetupReducer(state, { type: "start", event: start("build", BUILD_ARGV, OUT_DIR) });
    expect(state.argv).toEqual(BUILD_ARGV);
    expect(state.outDir).toBe(OUT_DIR);

    state = recompSetupReducer(state, { type: "buildResult", result: buildResult() });
    expect(state.phase).toBe("built");
    expect(state.outDir).toBe(OUT_DIR);
    expect(recompPhaseCopy(state)).toBe("Build finished. Register the executable it produced.");
  });

  it("returns to buildable when the build is cancelled", () => {
    let state = readyState();
    state = recompSetupReducer(state, { type: "build" });
    state = recompSetupReducer(state, {
      type: "buildResult",
      result: buildResult({ exitCode: null, ok: false, cancelled: true }),
    });
    expect(state.phase).toBe("ready");
    expect(state.cancelled).toBe(true);
    expect(recompPhaseCopy(state)).toBe("The build was cancelled.");
    expect(recompStepStatuses(state).build).toBe("current");
  });

  it("keeps a failed build retryable and names its exit code", () => {
    let state = readyState();
    state = recompSetupReducer(state, { type: "build" });
    state = recompSetupReducer(state, {
      type: "buildResult",
      result: buildResult({ exitCode: 1, ok: false }),
    });
    expect(state.phase).toBe("buildFailed");
    expect(recompPhaseCopy(state)).toBe("The build failed (exit code 1).");
    expect(state.outDir).toBe(OUT_DIR);

    const retry = recompSetupReducer(state, { type: "build" });
    expect(retry.phase).toBe("building");
  });

  it("registers the produced executable after a build", () => {
    let state = builtState();
    expect(state.phase).toBe("built");
    expect(state.executable).toBe("longshot");

    state = recompSetupReducer(state, { type: "register" });
    expect(state.phase).toBe("registering");
    expect(recompPhaseCopy(state)).toBe("Registering the build…");

    state = recompSetupReducer(state, { type: "registered", installed: INSTALLED });
    expect(state.phase).toBe("registered");
    expect(state.installed).toEqual(INSTALLED);
    expect(recompPhaseCopy(state)).toBe("Installed. The port is ready to play.");
    expect(recompStepStatuses(state)).toEqual({
      dump: "done",
      check: "done",
      build: "done",
      install: "done",
    });
    expect(recompPhaseTone(state.phase)).toBe("ok");
  });

  it("keeps the built state and the build log when registration is refused", () => {
    let state = builtState();
    state = recompSetupReducer(state, { type: "register" });
    state = recompSetupReducer(state, {
      type: "registerError",
      message: "The executable must be inside the build folder.",
    });
    expect(state.phase).toBe("built");
    expect(state.registerError).toBe("The executable must be inside the build folder.");
    expect(state.outDir).toBe(OUT_DIR);
    // The phase sentence stays the next-step sentence; the Field shows the error.
    expect(recompPhaseCopy(state)).toBe("Build finished. Register the executable it produced.");
  });

  it("ignores commands for the other step and late results", () => {
    let state = initialRecompSetupState();
    state = recompSetupReducer(state, { type: "dump", dumpPath: "/dumps/oot.nup" });
    state = recompSetupReducer(state, { type: "check" });
    const withBuildStart = recompSetupReducer(state, {
      type: "start",
      event: start("build", BUILD_ARGV, OUT_DIR),
    });
    expect(withBuildStart.argv).toBeNull();
    const withBuildOutput = recompSetupReducer(state, {
      type: "output",
      event: { entryId: ENTRY_ID, command: "build", stream: "stdout", line: "nope" },
    });
    expect(withBuildOutput.log).toEqual([]);
    const lateResult = recompSetupReducer(
      { ...state, phase: "ready" },
      { type: "checkResult", result: checkResult({ ok: false }) },
    );
    expect(lateResult.phase).toBe("ready");
  });

  it("a new dump invalidates the previous verdict; edits while running are ignored", () => {
    let state = readyState();
    state = recompSetupReducer(state, { type: "dump", dumpPath: "/dumps/other.nup" });
    expect(state.phase).toBe("idle");
    expect(state.argv).toBeNull();
    expect(state.log).toEqual([]);

    let running = initialRecompSetupState();
    running = recompSetupReducer(running, { type: "dump", dumpPath: "/dumps/oot.nup" });
    running = recompSetupReducer(running, { type: "check" });
    const unchanged = recompSetupReducer(running, {
      type: "dump",
      dumpPath: "/dumps/other.nup",
    });
    expect(unchanged).toBe(running);
  });

  it("ignores a registration result outside the registering phase", () => {
    const state = recompSetupReducer(initialRecompSetupState(), {
      type: "registered",
      installed: INSTALLED,
    });
    expect(state.phase).toBe("idle");
    expect(state.installed).toBeNull();
  });

  it("refuses to register without a folder or an executable", () => {
    const builtNoExecutable = builtState();
    const noExecutable = recompSetupReducer(
      { ...builtNoExecutable, executable: "  " },
      { type: "register" },
    );
    expect(noExecutable.phase).toBe("built");

    const noFolder = recompSetupReducer(
      { ...builtNoExecutable, outDir: null },
      { type: "register" },
    );
    expect(noFolder.phase).toBe("built");
  });

  it("caps the streamed log and keeps the newest lines", () => {
    let state = readyState();
    state = recompSetupReducer(state, { type: "build" });
    for (let index = 0; index < RECOMP_LOG_LINES + 5; index += 1) {
      state = recompSetupReducer(state, {
        type: "output",
        event: {
          entryId: ENTRY_ID,
          command: "build",
          stream: "stdout",
          line: `line ${index}`,
        },
      });
    }
    expect(state.log).toHaveLength(RECOMP_LOG_LINES);
    expect(state.log[0].line).toBe("line 5");
    expect(state.log[state.log.length - 1].line).toBe(`line ${RECOMP_LOG_LINES + 4}`);
  });

  it("knows which phases are busy", () => {
    expect(isRecompRunning("checking")).toBe(true);
    expect(isRecompRunning("building")).toBe(true);
    expect(isRecompRunning("registering")).toBe(true);
    expect(isRecompRunning("ready")).toBe(false);
    expect(isRecompCommandRunning("registering")).toBe(false);
  });
});

describe("recomp setup copy", () => {
  it("has one sentence for every phase", () => {
    expect(recompPhaseCopy(initialRecompSetupState())).toBe(
      "Choose the dump this port builds from.",
    );
    expect(recompPhaseCopy({ ...initialRecompSetupState(), phase: "checking" })).toBe(
      "Checking the dump…",
    );
    expect(
      recompPhaseCopy({
        ...initialRecompSetupState(),
        phase: "checkFailed",
        message: "The check failed (exit code 1).",
      }),
    ).toBe("The check failed (exit code 1).");
    expect(recompPhaseCopy(readyState())).toBe("The dump passed the check. Ready to build.");
    expect(
      recompPhaseCopy({ ...initialRecompSetupState(), phase: "building" }),
    ).toBe("Building the port…");
    expect(
      recompPhaseCopy({
        ...initialRecompSetupState(),
        phase: "buildFailed",
        message: "The build failed without an exit code.",
      }),
    ).toBe("The build failed without an exit code.");
    expect(recompPhaseCopy(builtState())).toBe(
      "Build finished. Register the executable it produced.",
    );
    expect(
      recompPhaseCopy({ ...initialRecompSetupState(), phase: "registering" }),
    ).toBe("Registering the build…");
    expect(
      recompPhaseCopy({
        ...initialRecompSetupState(),
        phase: "registered",
        installed: INSTALLED,
      }),
    ).toBe("Installed. The port is ready to play.");
  });

  it("never falls back to a second sentence when an error message is missing", () => {
    expect(recompPhaseCopy({ ...initialRecompSetupState(), phase: "checkFailed" })).toBe(
      "The check did not pass.",
    );
    expect(recompPhaseCopy({ ...initialRecompSetupState(), phase: "buildFailed" })).toBe(
      "The build did not finish.",
    );
  });

  it("maps phases to honest tones", () => {
    expect(recompPhaseTone("idle")).toBe("muted");
    expect(recompPhaseTone("checking")).toBe("live");
    expect(recompPhaseTone("building")).toBe("live");
    expect(recompPhaseTone("registering")).toBe("live");
    expect(recompPhaseTone("checkFailed")).toBe("danger");
    expect(recompPhaseTone("buildFailed")).toBe("danger");
    expect(recompPhaseTone("ready")).toBe("ok");
    expect(recompPhaseTone("built")).toBe("ok");
    expect(recompPhaseTone("registered")).toBe("ok");
  });
});

describe("recomp setup helpers", () => {
  it("only offers setup for a supported CLI that publishes both commands", () => {
    expect(recompCanSetUp(candidate())).toBe(true);
    expect(recompCanSetUp(candidate({ verdict: "differentBuild" }))).toBe(false);
    expect(
      recompCanSetUp(candidate({ entry: entry({ automation: "guide" }) })),
    ).toBe(false);
    expect(
      recompCanSetUp(
        candidate({
          entry: entry({
            toolchain: {
              kind: "builder",
              detect: ["longshot-builder"],
              check: ["longshot-builder", "check"],
              build: [],
              requirements: [],
            },
          }),
        }),
      ),
    ).toBe(false);
  });

  it("names the detected builder, then falls back to the check program", () => {
    expect(recompBuilderNames(entry())).toEqual(["longshot-builder"]);
    expect(
      recompBuilderNames(
        entry({
          toolchain: {
            kind: "builder",
            detect: [],
            check: ["/opt/longshot/bin/longshot-builder", "check"],
            build: ["longshot-builder", "build"],
            requirements: [],
          },
        }),
      ),
    ).toEqual(["longshot-builder"]);
    expect(
      recompBuilderNames(
        entry({
          toolchain: { kind: "launcher", detect: [], check: [], build: [], requirements: [] },
        }),
      ),
    ).toEqual([]);
  });

  it("accepts the dump extensions of each catalog platform", () => {
    expect(recompDumpExtensions("switch2")).toEqual(["nup"]);
    expect(recompDumpExtensions("N64")).toEqual(["z64", "n64", "v64"]);
    expect(recompDumpExtensions("snes")).toEqual(["sfc", "smc"]);
    expect(recompDumpExtensions("gc")).toEqual(["iso", "gcm", "rvz"]);
    expect(recompDumpExtensions("unknown")).toContain("nup");
  });

  it("quotes argv elements only for display", () => {
    expect(formatRecompArgv(["longshot-builder", "check", "--game", "/dumps/oot.nup"])).toBe(
      "longshot-builder check --game /dumps/oot.nup",
    );
    expect(formatRecompArgv(["builder", "--game", "/media/My Dumps/oot.nup"])).toBe(
      'builder --game "/media/My Dumps/oot.nup"',
    );
    expect(formatRecompArgv(["builder", '--name', 'say "hi"'])).toBe(
      'builder --name "say \\"hi\\""',
    );
    expect(formatRecompArgv([""])).toBe('""');
  });
});
