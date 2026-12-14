import type { ReactNode } from "react";
import { motion } from "motion/react";
import { cn } from "@/lib/cn";
import { formatPercent, formatSpeed } from "@/lib/format";
import { t, tn, type MessageKey } from "@/lib/i18n";
import { jobProgressPercent } from "@/lib/install-phase";
import type { Collection, InstallJob } from "@/lib/types";
import type { QueueSummary } from "@/state/downloads";
import type { HintContext, PadFamily } from "./controller";
import type { BigPictureLayout } from "./layout";
import { MOTION_DURATION, REDUCED_FADE, exitOf, transitionOf } from "./motion";
import { Glyph } from "./glyphs";
import { systemMenuItems } from "./system-menu";
import { HintStrip } from "./parts";

/* --------------------------------------------------------------------------
   Big Picture overlays (#138).

   One shell for the command menu, the collection index, the download queue and
   the power confirmation: a
   non-modal panel (never `aria-modal`, so the gamepad keeps driving it), a
   highlighted row that is also real DOM focus, and a hint strip for the
   context. Escape/B closes; there is no focus trap because a couch player must
   always be able to back out.
   -------------------------------------------------------------------------- */

export function OverlayShell({
  title,
  subtitle,
  context,
  layout,
  connected,
  family,
  swapAB = false,
  reduceMotion,
  instant = false,
  kind = "panel",
  align = "center",
  onClose,
  wide = false,
  children,
}: {
  title: string;
  subtitle?: string;
  context: HintContext;
  layout: BigPictureLayout;
  connected: boolean;
  family: PadFamily;
  /** Nintendo-style A/B swap: hint labels follow the mapped buttons (#230). */
  swapAB?: boolean;
  reduceMotion: boolean | null;
  /** A held key opened it: land on the final frame. */
  instant?: boolean;
  /**
   * #229: the shell is a panel and springs (`.34/bounce .12`); the power
   * confirmation keeps its own tween rhythm. The open/close cue belongs to the
   * screen's `beginMotion("overlayOpen" | "overlayClose")` — one click per press.
   */
  kind?: "panel" | "powerConfirm";
  /** `start` anchors the panel to the leading edge: the system menu, not a dialog. */
  align?: "center" | "start";
  onClose: () => void;
  wide?: boolean;
  children: ReactNode;
}) {
  const enter = transitionOf(kind, { reduce: reduceMotion, instant });
  const leave = exitOf(kind, { reduce: reduceMotion, instant });
  const scrim = reduceMotion ? REDUCED_FADE : MOTION_DURATION.fast;
  return (
    <motion.div
      className={cn(
        // Every sheet lives inside the 5 % action-safe band: a TV may crop the
        // outer edge, and the side menu is anchored to the leading edge.
        "fixed inset-0 z-40 flex items-end justify-center bg-scrim/70 px-[var(--bp-safe-x)] py-3 sm:items-center sm:py-6",
        align === "start" && "sm:justify-start",
      )}
      role="presentation"
      onClick={onClose}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, pointerEvents: "none", transition: { duration: scrim } }}
      transition={{ duration: scrim }}
    >
      <motion.section
        role="group"
        aria-label={title}
        data-big-picture-overlay={context}
        onClick={(event) => event.stopPropagation()}
        className={cn(
          "bp-sheet flex max-h-[86dvh] w-full flex-col shadow-palette",
          // M2.5: the system menu is a 520u side panel; a dialog keeps 560 px.
          align === "start"
            ? "w-[calc(var(--bp-u)*520)] max-w-[calc(100vw-2*var(--bp-safe-x))]"
            : wide
              ? "max-w-[900px]"
              : "max-w-[560px]",
        )}
        {...enter}
        {...leave}
      >
        <header className="shrink-0 border-b border-line px-5 py-3">
          <h2 className="text-bp-title font-semibold leading-tight tracking-[-0.02em] text-ink">
            {title}
          </h2>
          {subtitle && <p className="mt-1 text-bp-meta leading-relaxed text-ink-3">{subtitle}</p>}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">{children}</div>
        <footer className="shrink-0 border-t border-line px-5 py-2 text-bp-meta text-ink-3">
          <HintStrip context={context} layout={layout} connected={connected} family={family} swapAB={swapAB} className="text-bp-body" />
        </footer>
      </motion.section>
    </motion.div>
  );
}

/**
 * One overlay row. The active row carries `data-overlay-active` so the screen
 * can move DOM focus onto it, and `data-focused` so the one console ring (M2.1)
 * is drawn from React state, never from a second outline.
 */
export function OverlayRow({
  active,
  onChoose,
  onHighlight,
  icon,
  label,
  detail,
  trailing,
  tone,
  labelLines = 1,
}: {
  active: boolean;
  onChoose: () => void;
  onHighlight: () => void;
  icon?: ReactNode;
  label: ReactNode;
  detail?: ReactNode;
  trailing?: ReactNode;
  tone?: "danger";
  /** M5 C.2: a notification title may take two lines; every other row is one. */
  labelLines?: 1 | 2;
}) {
  return (
    <button
      type="button"
      data-overlay-active={active ? "true" : undefined}
      data-focused={active ? "true" : undefined}
      onClick={onChoose}
      onPointerEnter={onHighlight}
      className={cn(
        "bp-row flex min-h-[calc(var(--bp-u)*72)] w-full items-center gap-3 px-3 py-2.5 text-start text-ink",
        tone === "danger" && "text-danger",
      )}
    >
      {icon && <span className={cn("shrink-0", active ? "text-signal-text" : "text-ink-3")}>{icon}</span>}
      <span className="min-w-0 flex-1">
        <span
          className={cn("text-bp-body text-ink", labelLines === 2 ? "line-clamp-2" : "block truncate")}
        >
          {label}
        </span>
        {detail && <span className="mt-0.5 block truncate text-bp-meta text-ink-3">{detail}</span>}
      </span>
      {trailing && <span className="shrink-0 text-bp-meta text-ink-3">{trailing}</span>}
    </button>
  );
}

/* ------------------------------- command menu ------------------------------ */

export { COMMAND_ITEMS, systemMenuItems } from "./system-menu";
export type { CommandDefinition, CommandId, SystemMenuItem } from "./system-menu";

export function CommandMenu({
  active,
  onChoose,
  onHighlight,
  downloads,
  runningTitle = null,
  unread = 0,
  ...shell
}: {
  active: number;
  onChoose: (index: number) => void;
  onHighlight: (index: number) => void;
  downloads: number;
  runningTitle?: string | null;
  unread?: number;
} & Omit<Parameters<typeof OverlayShell>[0], "children" | "title" | "subtitle">) {
  const items = systemMenuItems(runningTitle);
  return (
    <OverlayShell title={t("Menu")} align="start" {...shell}>
      <ul className="flex flex-col gap-0.5">
        {items.map((item, index) => {
          return (
            <li key={item.id}>
              <OverlayRow
                active={index === active}
                onChoose={() => onChoose(index)}
                onHighlight={() => onHighlight(index)}
                icon={<Glyph name={item.glyph} className="size-[calc(var(--bp-u)*26)]" />}
                label={item.label()}
                detail={item.detail?.()}
                tone={item.id === "exit" ? "danger" : undefined}
                trailing={
                  item.id === "downloads" && downloads > 0 ? (
                    downloads
                  ) : item.id === "notifications" && unread > 0 ? (
                    <span className="bp-dot" title={t("{count} unread", { count: unread })} />
                  ) : undefined
                }
              />
            </li>
          );
        })}
      </ul>
    </OverlayShell>
  );
}

/* -------------------------------- collections ------------------------------ */

/**
 * Collections without leaving the grid (#196). A read-only shelf index: A
 * opens the collection page, B returns to the console. The list is a system
 * surface, so it follows the same non-modal shell as the queue.
 */
export function CollectionsOverlay({
  active,
  onChoose,
  onHighlight,
  collections,
  loading,
  error,
  onRetry,
  ...shell
}: {
  active: number;
  onChoose: (index: number) => void;
  onHighlight: (index: number) => void;
  collections: readonly Collection[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
} & Omit<Parameters<typeof OverlayShell>[0], "children" | "title" | "subtitle">) {
  return (
    <OverlayShell
      title={t("Collections")}
      subtitle={t("Your manual collections")}
      {...shell}
    >
      {loading ? (
        <div className="flex flex-col gap-1" aria-busy="true" aria-label={t("Loading…")}>
          {[0, 1, 2].map((index) => (
            <span key={index} className="h-[52px] w-full animate-pulse bg-surface-2" aria-hidden="true" />
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-col gap-2 px-1 py-2">
          <p className="text-bp-meta leading-relaxed text-ink-3">{error}</p>
          <OverlayRow
            active={active === 0}
            onChoose={onRetry}
            onHighlight={() => onHighlight(0)}
            icon={<Glyph name="back" className="size-[calc(var(--bp-u)*26)]" />}
            label={t("Try again")}
            detail={t("Unavailable")}
          />
        </div>
      ) : collections.length === 0 ? (
        <p className="px-3 py-6 text-center text-bp-body text-ink-3">{t("No collections yet.")}</p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {collections.map((collection, index) => (
            <li key={collection.id}>
              <OverlayRow
                active={index === active}
                onChoose={() => onChoose(index)}
                onHighlight={() => onHighlight(index)}
                icon={<Glyph name="library" className="size-[calc(var(--bp-u)*26)]" />}
                label={collection.name}
                detail={`${tn(collection.gameCount, "1 game", "{count} games")} · ${
                  collection.isPublic ? t("Public") : t("Private")
                }`}
                trailing={collection.owned ? undefined : collection.owner.username}
              />
            </li>
          ))}
        </ul>
      )}
    </OverlayShell>
  );
}

/* ------------------------------ confirmation ------------------------------- */

/**
 * One destructive-action confirmation for the system surfaces (#196). It is
 * deliberately not a modal: the pad keeps driving the row highlight, and the
 * caller starts the highlight on Cancel (index 1) so a reflex A never quits.
 */
export function ConfirmPanel({
  title,
  detail,
  confirmLabel,
  tone,
  active,
  onChoose,
  onHighlight,
  ...shell
}: {
  title: string;
  detail: string;
  confirmLabel: string;
  tone?: "danger";
  active: number;
  onChoose: (index: number) => void;
  onHighlight: (index: number) => void;
} & Omit<Parameters<typeof OverlayShell>[0], "children" | "title" | "subtitle">) {
  return (
    <OverlayShell title={title} subtitle={detail} {...shell} kind="powerConfirm">
      <ul className="flex flex-col gap-0.5">
        <li>
          <OverlayRow
            active={active === 0}
            onChoose={() => onChoose(0)}
            onHighlight={() => onHighlight(0)}
            icon={<Glyph name="power" className="size-[calc(var(--bp-u)*26)]" />}
            label={confirmLabel}
            detail={t("Confirm")}
            tone={tone}
          />
        </li>
        <li>
          <OverlayRow
            active={active === 1}
            onChoose={() => onChoose(1)}
            onHighlight={() => onHighlight(1)}
            label={t("Cancel")}
            detail={t("Back")}
          />
        </li>
      </ul>
    </OverlayShell>
  );
}

/* -------------------------------- downloads -------------------------------- */

/**
 * Message ids M5 C.1 introduces: `Space required`, `Installing`, `Queue` and
 * the speed unit `MB/s`. `en.json` is generated by `pnpm i18n:write`, which the
 * integration step owns (this task may not touch the locale JSON), so `t` is
 * fed the id through this typed indirection and falls back to the id itself —
 * the English copy renders today. Integration: run `i18n:write`, then inline
 * these as literal `t("…")` calls so `scripts/i18n.mjs` extracts them and the
 * catalogs can supply "Mo/s".
 */
const pendingMessage = (id: string): MessageKey => id as MessageKey;

/**
 * Player phase words (M5 C.1). Four states, not eleven: a queued job is
 * *Preparing*, the verify/extract/finalize tail is one *Installing* state, and
 * a job that cannot start for want of room says *Space required*. Paused,
 * Error and Interrupted stay because they describe a real stop.
 */
const PHASE_COPY: Record<InstallJob["phase"], () => string> = {
  queued: () => t("Preparing"),
  waitingForSpace: () => t(pendingMessage("Space required")),
  downloading: () => t("Downloading"),
  verifying: () => t(pendingMessage("Installing")),
  extracting: () => t(pendingMessage("Installing")),
  finalizing: () => t(pendingMessage("Installing")),
  paused: () => t("Paused"),
  done: () => t("Done"),
  cancelled: () => t("Cancelled"),
  error: () => t("Error"),
  interrupted: () => t("Interrupted"),
};

/** The three bands of the queue, in reading order. */
export type DownloadGroupId = "active" | "queue" | "history";

/**
 * Which band a job belongs to: work that is moving, work waiting its turn, work
 * that is over. The phase decides, whatever list the store reported it in.
 */
export function downloadGroupOf(job: InstallJob): DownloadGroupId {
  switch (job.phase) {
    case "downloading":
    case "verifying":
    case "extracting":
    case "finalizing":
      return "active";
    case "queued":
    case "paused":
    case "waitingForSpace":
      return "queue";
    default:
      return "history";
  }
}

const GROUP_COPY: Record<DownloadGroupId, () => string> = {
  active: () => t("Active"),
  queue: () => t(pendingMessage("Queue")),
  history: () => t("History"),
};

/**
 * The percent a row is allowed to show; `null` means indeterminate. Verifying
 * and finalizing are local work whose bytes already total 100 %, and a queued or
 * space-starved job has no progress worth a number — "Preparing 100 %" or
 * "Space required 0 %" is the lie the old gauge told.
 */
export function downloadRowPercent(job: InstallJob): number | null {
  if (job.phase === "queued" || job.phase === "waitingForSpace") return null;
  return jobProgressPercent(job);
}

/**
 * One thin download bar (M5 C.1). Determinate: a single layer scaled with
 * `transform: scaleX(percent)` (transform-origin left), so a 1 Hz tick stays on
 * the compositor. Indeterminate (`percent === null`): the same layer breathes
 * with opacity only — no width, no transform, no 0 %/100 % label.
 */
export function DownloadBar({
  percent,
  label,
  className,
}: {
  percent: number | null;
  label: string;
  className?: string;
}) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent === null ? undefined : Math.round(percent)}
      data-bp-download-bar={percent === null ? "indeterminate" : "determinate"}
      className={cn("bp-download-bar", className)}
    >
      <span
        data-bp-download-fill
        className="bp-download-bar-fill"
        style={
          percent === null
            ? undefined
            : { transform: `scaleX(${Math.min(100, Math.max(0, percent)) / 100})` }
        }
      />
    </div>
  );
}

export type DownloadJobActionId =
  | "pause"
  | "resume"
  | "retry"
  | "cancel"
  | "open-folder"
  | "remove"
  | "back";

export interface DownloadJobAction {
  id: DownloadJobActionId;
  label: string;
  detail?: string;
  tone?: "danger";
}

const FAILED_OR_STOPPED_PHASES: ReadonlySet<InstallJob["phase"]> = new Set([
  "error",
  "cancelled",
  "interrupted",
]);

const TERMINAL_PHASES: ReadonlySet<InstallJob["phase"]> = new Set([
  "done",
  "error",
  "cancelled",
  "interrupted",
]);

/** Console-native per-job actions for the inline Downloads action sheet. */
export function downloadRowActions(job: InstallJob): DownloadJobAction[] {
  const list: DownloadJobAction[] = [];
  if (job.phase === "paused") {
    list.push({ id: "resume", label: t("Resume"), detail: t("Continue from the saved checkpoint.") });
  } else if (!TERMINAL_PHASES.has(job.phase)) {
    list.push({ id: "pause", label: t("Pause"), detail: t("Keep downloaded bytes for later.") });
  }
  if (FAILED_OR_STOPPED_PHASES.has(job.phase)) {
    list.push({ id: "retry", label: t("Retry"), detail: t("Restart this install in the queue.") });
  }
  if (!TERMINAL_PHASES.has(job.phase)) {
    list.push({
      id: "cancel",
      label: t("Cancel"),
      detail: t("Stop and remove this queued install."),
      tone: "danger",
    });
  }
  if (job.installPath) {
    list.push({ id: "open-folder", label: t("Open folder"), detail: job.installPath });
  }
  if (TERMINAL_PHASES.has(job.phase)) {
    list.push({
      id: "remove",
      label: t("Remove"),
      detail: t("Clear this entry from history. Installed files stay."),
    });
  }
  list.push({ id: "back", label: t("Back"), detail: t("Return to the download queue.") });
  return list;
}

export type DownloadOverlayEntry =
  | { kind: "active"; job: InstallJob; group: "active" | "queue" }
  | { kind: "pause-all" }
  | { kind: "clear-finished" }
  | { kind: "history"; job: InstallJob; group: "history" };

/**
 * Flat deterministic row order for pad/keyboard indexing in Console Downloads.
 * Rows read in three bands — Active, Queue, History — with each bulk action
 * right after the rows it acts on, so the ring walks the same order the eye
 * does and a heading never lands between two neighbours.
 */
export function downloadOverlayEntries(
  jobs: readonly InstallJob[],
  history: readonly InstallJob[],
): DownloadOverlayEntry[] {
  const rows = [...jobs, ...history];
  const entries: DownloadOverlayEntry[] = [];
  for (const job of rows) {
    if (downloadGroupOf(job) === "active") entries.push({ kind: "active", job, group: "active" });
  }
  for (const job of rows) {
    if (downloadGroupOf(job) === "queue") entries.push({ kind: "active", job, group: "queue" });
  }
  if (rows.some((job) => downloadGroupOf(job) !== "history" && job.phase !== "paused")) {
    entries.push({ kind: "pause-all" });
  }
  const finished = rows.filter((job) => downloadGroupOf(job) === "history");
  if (finished.length > 0) entries.push({ kind: "clear-finished" });
  for (const job of finished) entries.push({ kind: "history", job, group: "history" });
  return entries;
}

/**
 * Full Console Downloads surface (M5 C.1): one thin bar per task, grouped into
 * Active / Queue / History with per-row inline action sheets (Pause/Resume/
 * Retry/Cancel/Open folder/Remove), bulk Pause all & Clear finished, live
 * speed/ETA header, and history. A percent only ever appears next to a
 * determinate bar.
 */
export function DownloadsOverlay({
  active,
  onChoose,
  onHighlight,
  jobs,
  history = [],
  summary,
  selectedJob = null,
  titleFor,
  reduceMotion,
  instant,
  ...shell
}: {
  active: number;
  onChoose: (index: number) => void;
  onHighlight: (index: number) => void;
  jobs: readonly InstallJob[];
  history?: readonly InstallJob[];
  summary?: QueueSummary | null;
  selectedJob?: InstallJob | null;
  titleFor: (job: InstallJob) => string;
} & Omit<Parameters<typeof OverlayShell>[0], "children" | "title" | "subtitle">) {
  const entries = downloadOverlayEntries(jobs, history);
  const jobActions = selectedJob ? downloadRowActions(selectedJob) : null;
  const selectedPercent = selectedJob ? downloadRowPercent(selectedJob) : null;
  // The unit is translated once per render: `formatSpeed` stays a pure lib
  // helper, the console passes the id the catalogs can translate ("Mo/s").
  const speedUnit = t(pendingMessage("MB/s"));
  const activeSpeed = summary?.speedBps ?? jobs.reduce((sum, job) => sum + (job.phase === "downloading" ? job.speedBps : 0), 0);
  // The aggregate may only quote a percent when at least one row does: a header
  // reading "100 %" above a row reading "Installing" is the contradiction M5
  // C.1 removes. `summary.percent` counts bytes done, which is complete during
  // a verify even though the install is not.
  const anyRowPercent = jobs.some((job) => downloadRowPercent(job) !== null);
  const summaryPercent = anyRowPercent
    ? (summary?.percent ?? jobs.map(downloadRowPercent).find((value) => value !== null) ?? null)
    : null;
  // Headings only where they separate something: a single band needs no label.
  const groupsPresent = new Set(
    entries.flatMap((entry) =>
      entry.kind === "active" || entry.kind === "history" ? [entry.group] : [],
    ),
  );
  const showHeadings = groupsPresent.size > 1;
  const headingAt = new Map<number, DownloadGroupId>();
  if (showHeadings) {
    let previous: DownloadGroupId | null = null;
    entries.forEach((entry, index) => {
      if (entry.kind !== "active" && entry.kind !== "history") return;
      if (entry.group !== previous) headingAt.set(index, entry.group);
      previous = entry.group;
    });
  }

  return (
    <OverlayShell
      title={selectedJob ? titleFor(selectedJob) : t("Downloads")}
      subtitle={
        selectedJob
          ? PHASE_COPY[selectedJob.phase]()
          : t("Downloads keep running while this is open.")
      }
      reduceMotion={reduceMotion}
      instant={instant}
      wide
      {...shell}
    >
      {selectedJob && jobActions ? (
        <div className="flex flex-col gap-3 px-1 py-1">
          {!TERMINAL_PHASES.has(selectedJob.phase) && (
            <div className="rounded-[var(--bp-radius-object)] border border-line bg-surface-2 px-3 py-2.5">
              <div className="flex items-center justify-between gap-3 text-bp-meta text-ink-2">
                <span>{PHASE_COPY[selectedJob.phase]()}</span>
                <span className="flex items-center gap-3">
                  {selectedJob.phase === "downloading" && selectedJob.speedBps > 0 && (
                    <span className="num text-info">{formatSpeed(selectedJob.speedBps, speedUnit)}</span>
                  )}
                  {selectedPercent !== null && (
                    <span className="num text-ink">{formatPercent(selectedPercent)}</span>
                  )}
                </span>
              </div>
              <DownloadBar
                percent={selectedPercent}
                className="mt-2"
                label={
                  selectedPercent !== null
                    ? `${titleFor(selectedJob)} ${formatPercent(selectedPercent)}`
                    : `${titleFor(selectedJob)} ${PHASE_COPY[selectedJob.phase]()}`
                }
              />
            </div>
          )}
          <ul className="flex flex-col gap-0.5">
            {jobActions.map((action, index) => (
              <li key={action.id}>
                <OverlayRow
                  active={index === active}
                  onChoose={() => onChoose(index)}
                  onHighlight={() => onHighlight(index)}
                  label={action.label}
                  detail={action.detail}
                  tone={action.tone}
                />
              </li>
            ))}
          </ul>
        </div>
      ) : entries.length === 0 ? (
        <div className="flex flex-col gap-2 px-1 py-1">
          <p className="px-3 py-4 text-center text-bp-body text-ink-3">{t("No downloads running.")}</p>
          {/* Never zero focus: an empty queue still has one ring, on Back. */}
          <OverlayRow
            active={active === 0}
            onChoose={() => shell.onClose()}
            onHighlight={() => onHighlight(0)}
            label={t("Back")}
            detail={t("Close")}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {jobs.length > 0 && (
            <div className="mx-1 rounded-[var(--bp-radius-object)] border border-line bg-surface-2 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-bp-meta">
                <span className="text-ink-2">
                  {tn(jobs.length, "1 download", "{count} downloads")}
                </span>
                <span className="flex items-center gap-3">
                  {activeSpeed > 0 && <span className="num text-info">{formatSpeed(activeSpeed, speedUnit)}</span>}
                  {summary?.eta && <span className="num text-ink-2">{summary.eta}</span>}
                  {summaryPercent !== null && (
                    <span className="num text-ink">{formatPercent(summaryPercent)}</span>
                  )}
                </span>
              </div>
              <DownloadBar
                percent={summaryPercent}
                className="mt-2"
                label={t("Overall download progress")}
              />
            </div>
          )}

          <ul className="flex flex-col gap-1">
            {entries.map((entry, index) => {
              if (entry.kind === "active") {
                const { job } = entry;
                const percent = downloadRowPercent(job);
                const heading = headingAt.get(index);
                return (
                  <motion.li
                    key={job.jobId}
                    {...transitionOf("queueRow", { reduce: reduceMotion, instant })}
                  >
                    {heading && (
                      <p className="px-3 pb-1 pt-2 text-bp-meta text-ink-3">{GROUP_COPY[heading]()}</p>
                    )}
                    <OverlayRow
                      active={index === active}
                      onChoose={() => onChoose(index)}
                      onHighlight={() => onHighlight(index)}
                      icon={<Glyph name="downloads" className="size-[calc(var(--bp-u)*26)]" />}
                      label={titleFor(job)}
                      detail={
                        <span className="flex flex-wrap items-center gap-2">
                          <span>{PHASE_COPY[job.phase]()}</span>
                          {percent !== null && <span className="num">{formatPercent(percent)}</span>}
                          {job.phase === "downloading" && job.speedBps > 0 && (
                            <span className="num text-info">{formatSpeed(job.speedBps, speedUnit)}</span>
                          )}
                        </span>
                      }
                      trailing={t("Actions")}
                    />
                    <div className="px-3 pb-1.5 pt-0.5">
                      <DownloadBar
                        percent={percent}
                        label={
                          percent !== null
                            ? `${titleFor(job)} ${formatPercent(percent)}`
                            : `${titleFor(job)} ${PHASE_COPY[job.phase]()}`
                        }
                      />
                    </div>
                  </motion.li>
                );
              }

              if (entry.kind === "pause-all") {
                return (
                  <li key="bulk-pause-all" className="mt-1 border-t border-line pt-1">
                    <OverlayRow
                      active={index === active}
                      onChoose={() => onChoose(index)}
                      onHighlight={() => onHighlight(index)}
                      label={t("Pause all")}
                      detail={t("Pause every active download.")}
                    />
                  </li>
                );
              }

              if (entry.kind === "clear-finished") {
                return (
                  <li key="bulk-clear-finished" className={index > 0 ? "mt-1 border-t border-line pt-1" : undefined}>
                    <OverlayRow
                      active={index === active}
                      onChoose={() => onChoose(index)}
                      onHighlight={() => onHighlight(index)}
                      label={t("Clear finished")}
                      detail={t("Remove completed and failed entries from history.")}
                    />
                  </li>
                );
              }

              const { job } = entry;
              const heading = headingAt.get(index);
              return (
                <li key={job.jobId}>
                  {heading && (
                    <p className="px-3 pb-1 pt-2 text-bp-meta text-ink-3">{GROUP_COPY[heading]()}</p>
                  )}
                  <OverlayRow
                    active={index === active}
                    onChoose={() => onChoose(index)}
                    onHighlight={() => onHighlight(index)}
                    icon={
                      <Glyph
                        name={job.phase === "done" ? "check" : "downloads"}
                        className="size-[calc(var(--bp-u)*24)]"
                      />
                    }
                    label={titleFor(job)}
                    detail={job.message ? `${PHASE_COPY[job.phase]()} · ${job.message}` : PHASE_COPY[job.phase]()}
                    trailing={t("Actions")}
                  />
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </OverlayShell>
  );
}
