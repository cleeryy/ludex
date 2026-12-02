/**
 * Native-port setup state machine (#393).
 *
 * The desktop drives the project's own check then build against a local dump.
 * This module owns the transitions and the copy so the panel can stay a view:
 * no phase is inferred from a timer, and every failure keeps the dump and the
 * log that produced it. The commands and events are typed in `lib/types.ts`.
 */
import type {
  InstalledGame,
  RecompBuildResult,
  RecompCandidate,
  RecompCheckResult,
  RecompEntry,
  RecompOutputEvent,
  RecompStartEvent,
} from "@/lib/types";
import { t } from "@/lib/i18n";

export type RecompSetupPhase =
  | "idle"
  | "checking"
  | "checkFailed"
  | "ready"
  | "building"
  | "buildFailed"
  | "built"
  | "registering"
  | "registered";

export interface RecompLogLine {
  command: "check" | "build";
  stream: "stdout" | "stderr";
  line: string;
}

export interface RecompSetupState {
  phase: RecompSetupPhase;
  /** The dump the last or current command runs against. */
  dumpPath: string;
  /** The exact argv of the current command, from `recomp://start`. */
  argv: string[] | null;
  /** Absolute build folder, from the start event or the build result. */
  outDir: string | null;
  /** A failure or cancellation sentence shown as the phase status. */
  message: string | null;
  /** True when the user stopped the last command. */
  cancelled: boolean;
  /** The command the log and argv belong to. */
  command: "check" | "build" | null;
  /** The executable field in the built state. */
  executable: string;
  /** Register refusal, shown beside the executable field. */
  registerError: string | null;
  log: RecompLogLine[];
  /** The row the desktop recorded, once registration succeeds. */
  installed: InstalledGame | null;
}

export const RECOMP_LOG_LINES = 400;

export function initialRecompSetupState(): RecompSetupState {
  return {
    phase: "idle",
    dumpPath: "",
    argv: null,
    outDir: null,
    message: null,
    cancelled: false,
    command: null,
    executable: "",
    registerError: null,
    log: [],
    installed: null,
  };
}

export type RecompSetupAction =
  | { type: "dump"; dumpPath: string }
  | { type: "check" }
  | { type: "start"; event: RecompStartEvent }
  | { type: "output"; event: RecompOutputEvent }
  | { type: "checkResult"; result: RecompCheckResult }
  | { type: "checkError"; message: string }
  | { type: "build" }
  | { type: "buildResult"; result: RecompBuildResult }
  | { type: "buildError"; message: string }
  | { type: "executable"; value: string }
  | { type: "register" }
  | { type: "registered"; installed: InstalledGame }
  | { type: "registerError"; message: string };

export const isRecompRunning = (phase: RecompSetupPhase): boolean =>
  phase === "checking" || phase === "building" || phase === "registering";

export const isRecompCommandRunning = (phase: RecompSetupPhase): boolean =>
  phase === "checking" || phase === "building";

function appendLog(log: RecompLogLine[], line: RecompLogLine): RecompLogLine[] {
  const next = [...log, line];
  return next.length > RECOMP_LOG_LINES ? next.slice(next.length - RECOMP_LOG_LINES) : next;
}

/** One clear sentence for a non-zero exit; null means a signal ended it. */
function exitSentence(what: "check" | "build", exitCode: number | null): string {
  if (exitCode === null) {
    return what === "check"
      ? t("The check failed without an exit code.")
      : t("The build failed without an exit code.");
  }
  return what === "check"
    ? t("The check failed (exit code {code}).", { code: String(exitCode) })
    : t("The build failed (exit code {code}).", { code: String(exitCode) });
}

export function recompSetupReducer(
  state: RecompSetupState,
  action: RecompSetupAction,
): RecompSetupState {
  switch (action.type) {
    case "dump": {
      if (isRecompRunning(state.phase) || state.phase === "registered") return state;
      if (action.dumpPath === state.dumpPath) return state;
      // A different file invalidates everything the previous one proved.
      return { ...initialRecompSetupState(), dumpPath: action.dumpPath, installed: state.installed };
    }

    case "check": {
      const dumpPath = state.dumpPath.trim();
      if (!dumpPath || isRecompRunning(state.phase)) return state;
      return {
        ...initialRecompSetupState(),
        phase: "checking",
        dumpPath,
        command: "check",
        installed: state.installed,
      };
    }

    case "start": {
      const expected =
        state.phase === "checking" ? "check" : state.phase === "building" ? "build" : null;
      if (!expected || action.event.command !== expected) return state;
      return {
        ...state,
        argv: action.event.argv,
        outDir: action.event.outDir ?? state.outDir,
      };
    }

    case "output": {
      if (!isRecompCommandRunning(state.phase)) return state;
      if (action.event.command !== state.command) return state;
      return {
        ...state,
        log: appendLog(state.log, {
          command: action.event.command,
          stream: action.event.stream,
          line: action.event.line,
        }),
      };
    }

    case "checkResult": {
      if (state.phase !== "checking") return state;
      const { result } = action;
      if (result.cancelled) {
        return {
          ...state,
          phase: "checkFailed",
          cancelled: true,
          message: t("The check was cancelled."),
        };
      }
      if (result.ok) {
        return { ...state, phase: "ready", cancelled: false, message: null };
      }
      return {
        ...state,
        phase: "checkFailed",
        cancelled: false,
        message: exitSentence("check", result.exitCode),
      };
    }

    case "checkError":
      if (state.phase !== "checking") return state;
      return {
        ...state,
        phase: "checkFailed",
        cancelled: false,
        message: action.message,
      };

    case "build": {
      if (state.phase !== "ready" && state.phase !== "buildFailed") return state;
      if (!state.dumpPath.trim()) return state;
      return {
        ...state,
        phase: "building",
        argv: null,
        outDir: null,
        message: null,
        cancelled: false,
        command: "build",
        executable: "",
        registerError: null,
        log: [],
      };
    }

    case "buildResult": {
      if (state.phase !== "building") return state;
      const { result } = action;
      if (result.cancelled) {
        return {
          ...state,
          phase: "ready",
          cancelled: true,
          message: t("The build was cancelled."),
          outDir: result.outDir,
        };
      }
      if (result.ok) {
        return {
          ...state,
          phase: "built",
          cancelled: false,
          message: null,
          outDir: result.outDir,
          registerError: null,
        };
      }
      return {
        ...state,
        phase: "buildFailed",
        cancelled: false,
        message: exitSentence("build", result.exitCode),
        outDir: result.outDir,
      };
    }

    case "buildError":
      if (state.phase !== "building") return state;
      return {
        ...state,
        phase: "buildFailed",
        cancelled: false,
        message: action.message,
      };

    case "executable":
      if (state.phase !== "built" && state.phase !== "registering") return state;
      return { ...state, executable: action.value, registerError: null };

    case "register": {
      if (state.phase !== "built") return state;
      if (!state.outDir || !state.executable.trim()) return state;
      return { ...state, phase: "registering", registerError: null };
    }

    case "registered":
      if (state.phase !== "registering") return state;
      return { ...state, phase: "registered", installed: action.installed, registerError: null };

    case "registerError":
      if (state.phase !== "registering") return state;
      return { ...state, phase: "built", registerError: action.message };
  }
}

/** The sentence under the setup heading; one sentence per phase. */
export function recompPhaseCopy(state: RecompSetupState): string {
  switch (state.phase) {
    case "idle":
      return t("Choose the dump this port builds from.");
    case "checking":
      return t("Checking the dump…");
    case "checkFailed":
      return state.message ?? t("The check did not pass.");
    case "ready":
      return state.message ?? t("The dump passed the check. Ready to build.");
    case "building":
      return t("Building the port…");
    case "buildFailed":
      return state.message ?? t("The build did not finish.");
    case "built":
      return t("Build finished. Register the executable it produced.");
    case "registering":
      return t("Registering the build…");
    case "registered":
      return t("Installed. The port is ready to play.");
  }
}

export type RecompPhaseTone = "muted" | "live" | "danger" | "ok";

export function recompPhaseTone(phase: RecompSetupPhase): RecompPhaseTone {
  if (phase === "checking" || phase === "building" || phase === "registering") return "live";
  if (phase === "checkFailed" || phase === "buildFailed") return "danger";
  if (phase === "ready" || phase === "built" || phase === "registered") return "ok";
  return "muted";
}

export const RECOMP_SETUP_STEPS = ["dump", "check", "build", "install"] as const;
export type RecompSetupStep = (typeof RECOMP_SETUP_STEPS)[number];
export type RecompStepStatus = "todo" | "current" | "done" | "failed";

/**
 * Three-step truth: done what succeeded, current what the user can act on,
 * failed the one that stopped. No percentages, because the commands publish
 * no progress.
 */
export function recompStepStatuses(
  state: RecompSetupState,
): Record<RecompSetupStep, RecompStepStatus> {
  const steps: Record<RecompSetupStep, RecompStepStatus> = {
    dump: "todo",
    check: "todo",
    build: "todo",
    install: "todo",
  };
  switch (state.phase) {
    case "idle":
      steps.dump = "current";
      break;
    case "checking":
      steps.dump = "done";
      steps.check = "current";
      break;
    case "checkFailed":
      steps.dump = "done";
      steps.check = "failed";
      break;
    case "ready":
      steps.dump = "done";
      steps.check = "done";
      steps.build = "current";
      break;
    case "building":
      steps.dump = "done";
      steps.check = "done";
      steps.build = "current";
      break;
    case "buildFailed":
      steps.dump = "done";
      steps.check = "done";
      steps.build = "failed";
      break;
    case "built":
      steps.dump = "done";
      steps.check = "done";
      steps.build = "done";
      steps.install = "current";
      break;
    case "registering":
      steps.dump = "done";
      steps.check = "done";
      steps.build = "done";
      steps.install = "current";
      break;
    case "registered":
      steps.dump = "done";
      steps.check = "done";
      steps.build = "done";
      steps.install = "done";
      break;
  }
  return steps;
}

/**
 * A setup flow only exists where the catalog publishes both commands. A
 * `differentBuild` dump keeps the guide: the project's own check would refuse
 * it, so offering Set up would be a promise Ludex cannot keep.
 */
export function recompCanSetUp(candidate: RecompCandidate): boolean {
  const { entry, verdict } = candidate;
  return (
    verdict === "supported" &&
    entry.automation === "cli" &&
    entry.toolchain.check.length > 0 &&
    entry.toolchain.build.length > 0
  );
}

/** The binaries the desktop looked for, for the not-found sentence. */
export function recompBuilderNames(entry: RecompEntry): string[] {
  const declared = (entry.toolchain.detect ?? [])
    .map((name) => name.trim())
    .filter(Boolean);
  if (declared.length > 0) return declared;
  const first = entry.toolchain.check[0]?.split(/[\\/]/).pop()?.trim();
  return first ? [first] : [];
}

/** Extensions the dump picker accepts for one catalog platform. */
export function recompDumpExtensions(platform: string): string[] {
  switch (platform.trim().toLowerCase()) {
    case "switch2":
      return ["nup"];
    case "switch":
      return ["nsp", "xci"];
    case "n64":
      return ["z64", "n64", "v64"];
    case "snes":
      return ["sfc", "smc"];
    case "gc":
      return ["iso", "gcm", "rvz"];
    default:
      return ["nup", "z64", "n64", "v64", "iso", "sfc", "smc"];
  }
}

/**
 * Display form of one argv. This is not a shell command: an element with a
 * space is wrapped so the line can be read and pasted into a report, and the
 * quotes are never passed back to the builder.
 */
export function formatRecompArgv(argv: readonly string[]): string {
  return argv
    .map((arg) => (arg === "" || /[\s"]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg))
    .join(" ");
}
