import { useEffect, useId, useReducer, useRef, useState, type RefObject } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CircleCheck, Copy, FolderOpen, Hammer, RotateCcw, Square, X } from "lucide-react";
import { recompBridge } from "@/lib/recomp-bridge";
import { errorMessage } from "@/lib/http";
import { isNative, native } from "@/lib/native";
import { qk } from "@/lib/query-keys";
import { t, tn } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { useToast } from "@/state/toasts";
import { Button, Field, IconButton, Input, Led } from "@/components/ui/controls";
import type { GameDetail, RecompEntry, RecompToolStatus } from "@/lib/types";
import {
  formatRecompArgv,
  initialRecompSetupState,
  isRecompCommandRunning,
  isRecompRunning,
  RECOMP_SETUP_STEPS,
  recompPhaseCopy,
  recompPhaseTone,
  recompSetupReducer,
  recompStepStatuses,
  type RecompPhaseTone,
  type RecompSetupState,
  type RecompSetupStep,
  type RecompStepStatus,
} from "@/lib/recomp-setup";

const STEP_LABEL: Record<RecompSetupStep, () => string> = {
  dump: () => t("Dump"),
  check: () => t("Check"),
  build: () => t("Build"),
  install: () => t("Install"),
};

const STEP_STATUS_LABEL: Record<RecompStepStatus, () => string> = {
  todo: () => t("Not started"),
  current: () => t("Current"),
  done: () => t("Done"),
  failed: () => t("Failed"),
};

const STEP_LED: Record<RecompStepStatus, "muted" | "signal" | "ok" | "danger"> = {
  todo: "muted",
  current: "signal",
  done: "ok",
  failed: "danger",
};

const TONE_BORDER: Record<RecompPhaseTone, string> = {
  muted: "border-line-2",
  live: "border-signal",
  danger: "border-danger",
  ok: "border-ok",
};

/**
 * The desktop setup flow for one catalog entry (#393): pick the dump, watch
 * the project's check, build, then register the binary it produced. The panel
 * only ever shows what the desktop reported — a streamed line, an exit code
 * or a typed command rejection — never a simulated percentage.
 */
export function RecompSetupPanel({
  id,
  game,
  entry,
  tool,
  onClose,
  onBusyChange,
}: {
  id?: string;
  game: GameDetail;
  entry: RecompEntry;
  tool: RecompToolStatus | null;
  onClose: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [state, dispatch] = useReducer(recompSetupReducer, undefined, initialRecompSetupState);
  const [cancelling, setCancelling] = useState(false);
  const runToken = useRef(0);
  const actionBusy = useRef(false);
  const logRef = useRef<HTMLDivElement>(null);
  const headingId = useId();
  const dumpId = useId();
  const executableId = useId();

  const busy = isRecompRunning(state.phase);
  const commandRunning = isRecompCommandRunning(state.phase);
  const busyRef = useRef(busy);
  useEffect(() => {
    busyRef.current = busy;
    onBusyChange?.(busy);
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);

  // Navigating away stops a run rather than leaving an orphan process with no
  // panel to report into. Cancel is polite: the desktop kills the tree.
  useEffect(
    () => () => {
      if (busyRef.current) void recompBridge.cancel(entry.id);
    },
    [entry.id],
  );

  useEffect(() => {
    let disposed = false;
    const offs: (() => void)[] = [];
    const add = (pending: Promise<() => void>) => {
      void pending.then((off) => {
        if (disposed) off();
        else offs.push(off);
      });
    };
    add(
      recompBridge.onStart((event) => {
        if (event.entryId === entry.id) dispatch({ type: "start", event });
      }),
    );
    add(
      recompBridge.onOutput((event) => {
        if (event.entryId === entry.id) dispatch({ type: "output", event });
      }),
    );
    return () => {
      disposed = true;
      for (const off of offs) off();
    };
  }, [entry.id]);

  // Follow the tail unless the reader scrolled up to inspect an earlier line.
  useEffect(() => {
    const node = logRef.current;
    if (!node) return;
    if (node.scrollHeight - node.scrollTop - node.clientHeight < 48) {
      node.scrollTop = node.scrollHeight;
    }
  }, [state.log.length]);

  const beginCheck = async (path: string) => {
    const dumpPath = path.trim();
    if (!dumpPath || actionBusy.current || isRecompRunning(state.phase)) return;
    actionBusy.current = true;
    const token = ++runToken.current;
    setCancelling(false);
    dispatch({ type: "dump", dumpPath });
    dispatch({ type: "check" });
    try {
      const result = await recompBridge.check(entry.id, dumpPath);
      if (runToken.current === token) dispatch({ type: "checkResult", result });
    } catch (cause) {
      if (runToken.current === token) {
        dispatch({ type: "checkError", message: errorMessage(cause) });
      }
    } finally {
      actionBusy.current = false;
      if (runToken.current === token) setCancelling(false);
    }
  };

  const runBuild = async () => {
    if (
      actionBusy.current ||
      (state.phase !== "ready" && state.phase !== "buildFailed")
    ) {
      return;
    }
    actionBusy.current = true;
    const token = ++runToken.current;
    setCancelling(false);
    dispatch({ type: "build" });
    try {
      const result = await recompBridge.build(entry.id, state.dumpPath, String(game.id));
      if (runToken.current === token) dispatch({ type: "buildResult", result });
    } catch (cause) {
      if (runToken.current === token) {
        dispatch({ type: "buildError", message: errorMessage(cause) });
      }
    } finally {
      actionBusy.current = false;
      if (runToken.current === token) setCancelling(false);
    }
  };

  const cancelRun = async () => {
    setCancelling(true);
    try {
      await recompBridge.cancel(entry.id);
    } catch {
      setCancelling(false);
    }
  };

  const register = async () => {
    if (actionBusy.current || state.phase !== "built" || !state.outDir || !state.executable.trim()) {
      return;
    }
    actionBusy.current = true;
    dispatch({ type: "register" });
    try {
      const installed = await recompBridge.register(
        game.id,
        state.outDir,
        state.executable.trim(),
      );
      dispatch({ type: "registered", installed });
      await queryClient.invalidateQueries({ queryKey: qk.installed });
      push({
        title: t("Native port installed"),
        description: t("{title} is ready to play.", { title: game.title }),
        tone: "success",
      });
    } catch (cause) {
      dispatch({ type: "registerError", message: errorMessage(cause) });
    } finally {
      actionBusy.current = false;
    }
  };

  const chooseDump = async () => {
    const picked = await recompBridge.pickDump(entry.platform);
    if (picked) await beginCheck(picked);
  };

  const chooseExecutable = async () => {
    if (!state.outDir) return;
    const picked = await recompBridge.pickExecutable(state.outDir);
    if (picked) dispatch({ type: "executable", value: picked });
  };

  const openFolder = (path: string | null) => {
    if (!path) return;
    if (!isNative()) {
      push({
        title: t("Demo build"),
        description: t("Opening a folder needs the Ludex desktop app."),
      });
      return;
    }
    void native.openPath(path).catch((cause: unknown) => {
      push({ title: t("Could not open the folder"), description: errorMessage(cause), tone: "danger" });
    });
  };

  const copyCommand = async () => {
    if (!state.argv) return;
    try {
      await navigator.clipboard.writeText(formatRecompArgv(state.argv));
      push({ title: t("Command copied"), tone: "success" });
    } catch {
      push({ title: t("Could not copy the command"), tone: "danger" });
    }
  };

  const tone = recompPhaseTone(state.phase);
  const built = state.phase === "built" || state.phase === "registering";
  const registered = state.phase === "registered" && state.installed;

  const actions = (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      {state.phase === "idle" && (
        <Button
          variant="primary"
          disabled={!state.dumpPath.trim()}
          onClick={() => void beginCheck(state.dumpPath)}
        >
          {t("Check dump")}
        </Button>
      )}

      {(state.phase === "checking" || state.phase === "building") && (
        <Button
          variant="default"
          loading={cancelling}
          icon={<Square className="size-3.5" aria-hidden="true" />}
          onClick={() => void cancelRun()}
        >
          {cancelling ? t("Stopping…") : t("Cancel")}
        </Button>
      )}

      {state.phase === "checkFailed" && (
        <Button
          variant="primary"
          icon={<RotateCcw className="size-3.5" aria-hidden="true" />}
          onClick={() => void beginCheck(state.dumpPath)}
        >
          {t("Retry check")}
        </Button>
      )}

      {state.phase === "ready" && (
        <Button
          variant="primary"
          icon={<Hammer className="size-3.5" aria-hidden="true" />}
          onClick={() => void runBuild()}
        >
          {t("Build")}
        </Button>
      )}

      {state.phase === "buildFailed" && (
        <>
          <Button
            variant="primary"
            icon={<RotateCcw className="size-3.5" aria-hidden="true" />}
            onClick={() => void runBuild()}
          >
            {t("Retry build")}
          </Button>
          {state.outDir && (
            <Button
              variant="default"
              icon={<FolderOpen className="size-3.5" aria-hidden="true" />}
              onClick={() => openFolder(state.outDir)}
            >
              {t("Open build folder")}
            </Button>
          )}
        </>
      )}

      {state.phase === "built" && (
        <Button
          variant="primary"
          disabled={!state.executable.trim() || !state.outDir}
          onClick={() => void register()}
        >
          {t("Register build")}
        </Button>
      )}

      {state.phase === "registering" && (
        <Button variant="primary" loading>
          {t("Registering…")}
        </Button>
      )}

      {registered && (
        <>
          <Button variant="default" onClick={onClose}>
            {t("Done")}
          </Button>
          <Button
            variant="default"
            icon={<FolderOpen className="size-3.5" aria-hidden="true" />}
            onClick={() => openFolder(state.outDir)}
          >
            {t("Open build folder")}
          </Button>
        </>
      )}
    </div>
  );

  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn("border-t border-line bg-surface-2/40 border-l-2", TONE_BORDER[tone])}
    >
      <div className="px-4 py-4 sm:px-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h5
              id={headingId}
              className="text-micro font-medium uppercase tracking-[0.14em] text-ink-3"
            >
              {t("Set up")}
            </h5>
            <div className="mt-1 flex items-start gap-2">
              <Led
                tone={tone === "live" ? "signal" : tone === "danger" ? "danger" : tone === "ok" ? "ok" : "muted"}
                pulse={tone === "live"}
                className="mt-[5px]"
              />
              <p
                role="status"
                aria-live="polite"
                aria-atomic="true"
                className={cn(
                  "max-w-[62ch] text-label font-medium leading-relaxed",
                  tone === "danger" ? "text-danger" : "text-ink",
                  tone === "muted" && "font-normal text-ink-2",
                )}
              >
                {recompPhaseCopy(state)}
              </p>
            </div>
            {tool?.found && (
              <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5 font-mono text-micro text-ink-3">
                <span>{t("Builder")}</span>
                <span className="break-all text-ink-2" title={tool.path ?? undefined}>
                  {tool.version ?? tool.path}
                </span>
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center pt-0.5">
            {!busy && (
              <IconButton
                label={t("Close setup")}
                variant="ghost"
                size="icon"
                className="-mr-2 -mt-1 size-10"
                onClick={onClose}
              >
                <X className="size-4" aria-hidden="true" />
              </IconButton>
            )}
          </div>
        </div>

        <SetupSteps state={state} running={commandRunning} />

        {!built && !registered && (
          <div className="mt-4">
            <Field
              label={t("Dump file")}
              htmlFor={dumpId}
              hint={t("The dump is read on this machine and never uploaded.")}
            >
              <div className="flex items-stretch gap-2">
                <Input
                  id={dumpId}
                  value={state.dumpPath}
                  onChange={(event) => dispatch({ type: "dump", dumpPath: event.target.value })}
                  disabled={busy}
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="path/to/dump.nup"
                  className="h-9 min-w-0 flex-1 font-mono text-meta"
                />
                <Button
                  variant="default"
                  size="sm"
                  className="h-9 shrink-0"
                  icon={<FolderOpen className="size-3.5" aria-hidden="true" />}
                  disabled={busy}
                  onClick={() => void chooseDump()}
                >
                  {t("Choose file")}
                </Button>
              </div>
            </Field>
          </div>
        )}

        {built || registered ? (
          <>
            {built && state.outDir && (
              <div className="mt-4 flex flex-col gap-3">
                <div className="border-l-2 border-ok pl-3">
                  <p className="text-micro font-medium uppercase tracking-[0.1em] text-ink-3">
                    {t("Build folder")}
                  </p>
                  <p className="mt-0.5 break-all font-mono text-meta text-ink-2">{state.outDir}</p>
                  <Button
                    variant="quiet"
                    size="sm"
                    className="-ml-2 mt-1"
                    icon={<FolderOpen className="size-3.5" aria-hidden="true" />}
                    onClick={() => openFolder(state.outDir)}
                  >
                    {t("Open build folder")}
                  </Button>
                </div>

                <Field
                  label={t("Executable")}
                  htmlFor={executableId}
                  hint={t("The file the build produced, inside the build folder.")}
                  error={state.registerError}
                >
                  <div className="flex items-stretch gap-2">
                    <Input
                      id={executableId}
                      value={state.executable}
                      onChange={(event) =>
                        dispatch({ type: "executable", value: event.target.value })
                      }
                      disabled={busy}
                      spellCheck={false}
                      autoComplete="off"
                      placeholder="path/to/binary"
                      className="h-9 min-w-0 flex-1 font-mono text-meta"
                    />
                    <Button
                      variant="default"
                      size="sm"
                      className="h-9 shrink-0"
                      icon={<FolderOpen className="size-3.5" aria-hidden="true" />}
                      disabled={busy}
                      onClick={() => void chooseExecutable()}
                    >
                      {t("Choose file")}
                    </Button>
                  </div>
                </Field>
              </div>
            )}

            {registered && (
              <div className="mt-4 flex flex-col gap-1.5 border-l-2 border-ok pl-3">
                <p className="flex items-center gap-2 text-label font-medium text-ink">
                  <CircleCheck className="size-4 text-ok" aria-hidden="true" />
                  {t("Installed")}
                </p>
                <p className="break-all font-mono text-meta text-ink-2">
                  {state.installed?.executable}
                </p>
                <p className="text-meta text-ink-3">
                  {t("Built from your dump on this machine.")}
                </p>
              </div>
            )}

            {actions}

            {state.command && (
              <RunConsole
                state={state}
                commandRunning={commandRunning}
                logRef={logRef}
                onCopy={() => void copyCommand()}
              />
            )}
          </>
        ) : (
          <>
            {state.command && (
              <RunConsole
                state={state}
                commandRunning={commandRunning}
                logRef={logRef}
                onCopy={() => void copyCommand()}
              />
            )}
            {actions}
          </>
        )}
      </div>
    </section>
  );
}

function RunConsole({
  state,
  commandRunning,
  logRef,
  onCopy,
}: {
  state: RecompSetupState;
  commandRunning: boolean;
  logRef: RefObject<HTMLDivElement | null>;
  onCopy: () => void;
}) {
  if (!state.command) return null;
  const label = state.command === "check" ? t("Check command") : t("Build command");
  const outputLabel = state.command === "check" ? t("Check output") : t("Build output");
  return (
    <div className="mt-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-micro font-medium uppercase tracking-[0.12em] text-ink-3">{label}</p>
        {state.argv && (
          <Button
            variant="quiet"
            size="sm"
            icon={<Copy className="size-3.5" aria-hidden="true" />}
            onClick={onCopy}
          >
            {t("Copy")}
          </Button>
        )}
      </div>
      <pre
        aria-label={label}
        className="mt-1.5 whitespace-pre-wrap [overflow-wrap:anywhere] rounded-[var(--r-sm)] border border-line bg-bg-deep px-3 py-2 font-mono text-meta leading-relaxed text-ink-2"
      >
        {state.argv
          ? formatRecompArgv(state.argv)
          : commandRunning
            ? t("Waiting for the builder to start…")
            : t("The command did not start.")}
      </pre>

      <div className="mt-3 overflow-hidden rounded-[var(--r-sm)] border border-line bg-bg-deep">
        <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-1.5">
          <p className="text-micro font-medium uppercase tracking-[0.12em] text-ink-3">
            {outputLabel}
          </p>
          <span className="num text-micro text-ink-3">
            {tn(state.log.length, "1 line", "{count} lines")}
          </span>
        </div>
        <div
          ref={logRef}
          role="log"
          aria-live="off"
          aria-label={outputLabel}
          tabIndex={0}
          className="max-h-[200px] overflow-y-auto px-3 py-2 font-mono text-meta leading-relaxed"
        >
          {state.log.length === 0 ? (
            <p className="text-ink-3">
              {commandRunning
                ? t("Waiting for the first line…")
                : t("The builder did not print anything.")}
            </p>
          ) : (
            state.log.map((line, index) => (
              <p
                key={index}
                className={cn(
                  "whitespace-pre-wrap break-words",
                  line.stream === "stderr" ? "text-ink" : "text-ink-2",
                )}
              >
                {line.line}
              </p>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function SetupSteps({
  state,
  running,
}: {
  state: RecompSetupState;
  running: boolean;
}) {
  const statuses = recompStepStatuses(state);
  return (
    <ol aria-label={t("Setup steps")} className="mt-4 grid grid-cols-4 gap-2">
      {RECOMP_SETUP_STEPS.map((step, index) => {
        const status = statuses[step];
        return (
          <li
            key={step}
            aria-current={status === "current" ? "step" : undefined}
            className="min-w-0"
          >
            <div className="flex items-center gap-1.5">
              <Led tone={STEP_LED[status]} pulse={status === "current" && running} />
              <span className="num text-micro text-ink-3">
                {String(index + 1).padStart(2, "0")}
              </span>
            </div>
            <span
              className={cn(
                "mt-1 block truncate text-meta",
                status === "current"
                  ? "text-ink"
                  : status === "failed"
                    ? "text-danger"
                    : status === "done"
                      ? "text-ink-2"
                      : "text-ink-3",
              )}
            >
              {STEP_LABEL[step]()}
              <span className="sr-only"> · {STEP_STATUS_LABEL[status]()}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
