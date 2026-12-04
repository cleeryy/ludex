import { memo, type ReactNode } from "react";
import { motion } from "motion/react";
import { cn } from "@/lib/cn";
import { useMotionPreference } from "@/lib/use-motion-preference";
import {
  formatBytes,
  formatMinutes,
  formatPercent,
  formatSpeed,
  formatYear,
  stateLabel,
} from "@/lib/format";
import { t } from "@/lib/i18n";
import type { GameSummary, InstallJob } from "@/lib/types";
import { GameCover } from "@/components/art/cover";
import { HeroPlate } from "@/components/art/stage-art";
import { Kbd } from "@/components/ui/controls";
import { hintsFor, type HintContext, type HintId, type PadFamily } from "./controller";
import { reveal } from "./entrance";
import type { BigPictureLayout } from "./layout";
import { BOOT_DELAY, BOOT_DURATION } from "./motion";
import type { BigPictureNavigation } from "./navigation";

/* --------------------------------------------------------------------------
   Pieces the console compositions share (2026-12 art direction).

   The screen is one object at a time: a plate of key art, the title on it, one
   line of fact, one action. Everything else is a cover and nothing else.
   Cabinet rules applied here once, so the compositions cannot drift:

   - no captions in a row: the cover carries its own title;
   - one metadata line, derived from install state, never a chip soup;
   - one ring per selected object, drawn inside its own bounds;
   - the legend states actions; it never prints plumbing.
   -------------------------------------------------------------------------- */

/**
 * The one line of fact under a title. It answers "what happens if I press the
 * button", so the state comes first and the shelf trivia last:
 *
 *   installing   ->  handled by `ProgressLine`, not here
 *   installed    ->  Installed · 10h 20m played
 *   not installed->  2023 · Action · 86.3 GB
 *
 * Never more than two separators: a chip row is a menu, not a fact.
 */
export function factLine(game: GameSummary, installed: boolean): string {
  const year = formatYear(game.releaseDate);
  const genre = game.genres[0] ?? null;
  const size = game.totalSize > 0 ? formatBytes(game.totalSize) : null;
  if (installed) {
    const played = formatMinutes(game.minutesPlayed);
    return played
      ? `${t("Installed")} · ${played} ${t("played")}`
      : `${t("Installed")} · ${size ?? stateLabel(game.state)}`;
  }
  return [year, genre, size].filter(Boolean).join(" · ");
}

/** The install line, when a job is running: the press now means "Downloads". */
export function ProgressLine({
  job,
  percent,
  className,
}: {
  job: InstallJob;
  percent: number | null;
  className?: string;
}) {
  return (
    <p className={cn("flex flex-wrap items-baseline gap-x-3 text-bp-meta text-stage-ink-2", className)}>
      <span className="num text-signal-text">
        {percent !== null ? formatPercent(percent) : t("Preparing")}
      </span>
      {job.bytesTotal && (
        <span>
          <span className="num">{formatBytes(job.bytesDone)}</span> {t("of")}{" "}
          <span className="num">{formatBytes(job.bytesTotal)}</span>
        </span>
      )}
      {job.speedBps > 0 && <span className="num">{formatSpeed(job.speedBps)}</span>}
    </p>
  );
}

/* --------------------------------- shelves -------------------------------- */

/**
 * Shelves as a text index, not a tab bar: the names a ten-foot screen can show
 * are three, and a pill for each one was a second header under the art. The
 * active name is inked and keeps a signal rule; the rest are quiet until they
 * are pointed at. Shoulders switch them without touching this row.
 */
export function ShelfTabs({
  nav,
  onOpenCollections,
  className,
}: {
  nav: BigPictureNavigation;
  onOpenCollections?: () => void;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={t("Shelves")}
      className={cn("nav-scroll flex shrink-0 items-center gap-5 overflow-x-auto", className)}
    >
      {nav.shelves.map((shelf, position) => {
        const active = position === nav.shelfIndex;
        return (
          <button
            key={shelf.id}
            type="button"
            aria-pressed={active}
            tabIndex={-1}
            onClick={() => nav.selectShelf(position)}
            className={cn(
              "bp-shelf-tab inline-flex shrink-0 items-baseline gap-2",
              active ? "text-ink" : "text-ink-3 hover:text-ink-2",
            )}
          >
            <span className="truncate">{shelf.label}</span>
            <span className={cn("num text-bp-meta", active ? "text-signal-text" : "text-ink-3")}>
              {shelf.games.length}
            </span>
          </button>
        );
      })}
      {onOpenCollections && (
        <button
          type="button"
          tabIndex={-1}
          onClick={onOpenCollections}
          className="bp-shelf-tab inline-flex shrink-0 items-center text-ink-3 hover:text-ink-2"
        >
          {t("Collections")}
        </button>
      )}
    </div>
  );
}

/* --------------------------------- cards --------------------------------- */

/**
 * The one focus ring (#268, 2026-12 redesign).
 *
 * An inset rim drawn inside the object's own bounds: a dark gap at the edge,
 * then a light line. Nothing is painted outside the card, so a scroller cannot
 * clip it and a 5 % overscan crop cannot remove it. The selected object is the
 * only thing that draws it, so a pad move can never paint a second outline.
 */
export function FocusRing() {
  return <span aria-hidden="true" data-bp-ring="true" />;
}

/**
 * The hero card: the selected game, its key art, its title, one line and one
 * action. This is the whole composition of Home — there is no text block above
 * the row any more, because the row's selected object is the block.
 *
 * The art inside is the same plate as the wall behind it at a second crop: the
 * card reads as a window cut in the room. `GameCover` is inset as the box shot
 * (and is the rect the launch plate flies from, #229).
 */
export function HeroCard({
  game,
  position,
  nav,
  installed,
  job,
  percent,
  primary,
}: {
  game: GameSummary;
  position: number;
  nav: BigPictureNavigation;
  installed: boolean;
  job: InstallJob | undefined;
  percent: number | null;
  primary: ReactNode;
}) {
  return (
    <article
      ref={nav.cardRef(position)}
      data-bp-card="true"
      data-bp-hero="true"
      aria-current="true"
      aria-label={game.title}
      className="bp-hero-card"
    >
      <div className="bp-hero-art">
        {/* The card has its own plate (a printed card): the room behind it
            stays a room, and the card carries the title's ink band. */}
        <HeroPlate title={game.title} className="h-full w-full" />
      </div>
      <div className="bp-hero-scrim" aria-hidden="true" />

      <div className="bp-hero-body">
        <div className="bp-hero-copy">
          <h1 className="bp-hero-title text-stage-ink">{game.title}</h1>
          {job ? (
            <ProgressLine job={job} percent={percent} className="mt-3" />
          ) : (
            <p className="bp-hero-fact mt-3 text-stage-ink-2">{factLine(game, installed)}</p>
          )}
        </div>
        <div className="bp-hero-action">
          <span data-bp-action="true">{primary}</span>
        </div>
      </div>
      <FocusRing />
    </article>
  );
}

/**
 * A cover in the row. No caption: the plate carries its own title, and the
 * selected one is the hero on the left. Founded on the cover ring only.
 */
function RailCardBase({
  game,
  position,
  selected,
  installed = false,
  nav,
  className,
}: {
  game: GameSummary;
  position: number;
  selected: boolean;
  installed?: boolean;
  nav: BigPictureNavigation;
  className?: string;
}) {
  return (
    <button
      type="button"
      ref={nav.cardRef(position)}
      data-bp-card="true"
      data-gamepad-target="true"
      onClick={() => nav.setIndex(position)}
      aria-current={selected ? "true" : undefined}
      aria-label={game.title}
      className={cn(
        "group relative shrink-0 text-start bp-focus-move bp-cover-card",
        selected ? "opacity-100" : "opacity-90 hover:opacity-100",
        className,
      )}
    >
      <div className="relative block">
        <GameCover
          title={game.title}
          coverUrl={game.coverUrl}
          index={game.id}
          showType={false}
        />
        {installed && <span className="bp-cover-flag" aria-hidden="true" />}
        {selected && <FocusRing />}
      </div>
    </button>
  );
}

export const RailCard = memo(RailCardBase);

/**
 * Wall plate: the same cover, bigger, and only the selected one lifts. The
 * title lives in the plate, so a wall of twenty is a wall of art, not a table
 * with captions.
 */
function GridCardBase({
  game,
  position,
  selected,
  nav,
}: {
  game: GameSummary;
  position: number;
  selected: boolean;
  nav: BigPictureNavigation;
}) {
  return (
    <button
      type="button"
      ref={nav.cardRef(position)}
      data-bp-card="true"
      data-gamepad-target="true"
      onClick={() => nav.setIndex(position)}
      aria-current={selected ? "true" : undefined}
      aria-label={game.title}
      className={cn(
        "group relative flex w-full min-w-0 flex-col gap-2 text-start bp-focus-move",
        selected ? "bp-plate-selected" : "bp-plate",
      )}
    >
      <div className="relative block" data-bp-zone-item="true" data-bp-zone-active={selected ? "true" : undefined}>
        <GameCover title={game.title} coverUrl={game.coverUrl} index={game.id} showType={false} />
        {selected && <FocusRing />}
      </div>
    </button>
  );
}

export const GridCard = memo(GridCardBase);

/**
 * One list row: plate, title, one fact, live progress. The selected row is an
 * index entry, not a highlighted table cell: the plate wears the ring, a signal
 * bar marks the leading edge, and the row itself stays flat.
 */
function ListRowBase({
  game,
  position,
  selected,
  nav,
  job,
  percent,
}: {
  game: GameSummary;
  position: number;
  selected: boolean;
  nav: BigPictureNavigation;
  job: InstallJob | undefined;
  percent: number | null;
}) {
  return (
    <button
      type="button"
      ref={nav.cardRef(position)}
      data-bp-card="true"
      data-gamepad-target="true"
      onClick={() => nav.setIndex(position)}
      aria-current={selected ? "true" : undefined}
      aria-label={game.title}
      data-bp-row="true"
      className="group relative flex w-full items-center gap-6 border-b border-line/60 px-4 py-3 text-start last:border-0"
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute inset-y-3 start-0 w-[calc(var(--bp-u)*4)] transition-opacity duration-100",
          selected ? "bg-signal opacity-100" : "opacity-0",
        )}
      />
      <span className="relative block h-[calc(var(--bp-u)*102)] w-[calc(var(--bp-u)*68)] shrink-0">
        <GameCover title={game.title} coverUrl={game.coverUrl} index={game.id} showType={false} />
        {selected && <FocusRing />}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block truncate text-bp-body leading-tight",
            selected ? "text-ink" : "text-ink-2",
          )}
        >
          {game.title}
        </span>
        <span className="num mt-1 block truncate text-bp-meta text-ink-3">
          {formatYear(game.releaseDate)} · {stateLabel(game.state)}
        </span>
      </span>
      {job && (
        <span className="num shrink-0 pe-2 text-bp-meta text-signal-text">
          {percent !== null ? formatPercent(percent) : t("Preparing")}
        </span>
      )}
    </button>
  );
}

export const ListRow = memo(ListRowBase);

/* --------------------------------- footer --------------------------------- */

function Hint({ keys, children }: { keys: ReactNode; children: ReactNode }) {
  return (
    <span className="flex items-center gap-2 text-bp-meta">
      {keys}
      {children}
    </span>
  );
}

const HINT_COPY: Record<HintId, () => string> = {
  navigate: () => t("navigate"),
  select: () => t("select"),
  play: () => t("play or install"),
  shelf: () => t("shelf"),
  page: () => t("page"),
  search: () => t("search"),
  downloads: () => t("downloads"),
  menu: () => t("menu"),
  exit: () => t("exit"),
  choose: () => t("choose"),
  apply: () => t("apply"),
  close: () => t("close"),
  type: () => t("type"),
  delete: () => t("delete"),
  space: () => t("space"),
  clear: () => t("clear"),
  open: () => t("open"),
  cancel: () => t("cancel"),
  back: () => t("back"),
  adjust: () => t("Change"),
  tabs: () => t("Tabs"),
};

/** One hint strip, max three hints, ordered by frequency (A first). */
export function HintStrip({
  context,
  layout,
  connected,
  family,
  swapAB = false,
  className,
}: {
  context: HintContext;
  layout: BigPictureLayout;
  connected: boolean;
  family: PadFamily;
  swapAB?: boolean;
  className?: string;
}) {
  const hints = hintsFor(context, { layout, family, connected, swapAB }).slice(0, 3);
  return (
    <div className={cn("flex flex-wrap items-center gap-x-5 gap-y-1", className)}>
      {hints.map((hint) => (
        <Hint key={hint.id} keys={hint.keys.map((key) => <Kbd key={key}>{key}</Kbd>)}>
          {HINT_COPY[hint.id]()}
        </Hint>
      ))}
    </div>
  );
}

/**
 * The bottom legend: the system-menu key on the left, up to three context verbs
 * on the right. It is the only place button semantics are taught, it never
 * moves, and it keeps its content inside the safe band.
 *
 * It floats: a scrim, a line of words, no bar. The art runs under it.
 */
export function BigPictureFooter({
  layout,
  connected,
  family,
  swapAB = false,
  context,
  className,
}: {
  layout: BigPictureLayout;
  connected: boolean;
  family: PadFamily;
  swapAB?: boolean;
  context: HintContext;
  className?: string;
}) {
  const motionPref = useMotionPreference();
  const hints = hintsFor(context, { layout, family, connected, swapAB });
  const menu = hints.find((hint) => hint.id === "menu");
  // Big Picture's legend always ends on the back verb; ours is either `back`
  // (a sheet/app) or `exit` (B opens Power from the library).
  const rest = hints.filter((hint) => hint.id !== "menu");
  const terminal = rest.find((hint) => hint.id === "back" || hint.id === "exit");
  const verbs = [
    ...rest.filter((hint) => hint !== terminal).slice(0, 2),
    ...(terminal ? [terminal] : []),
  ].slice(0, 3);
  return (
    <motion.footer
      data-bp-footer="true"
      data-bp-bleed-bottom="true"
      className={cn(
        "relative z-10 flex min-h-10 shrink-0 flex-wrap items-center gap-x-6 gap-y-1 pt-2 text-bp-meta text-ink-3 bp-pad-x",
        className,
      )}
      {...reveal(motionPref.reduce, { y: 6, delay: BOOT_DELAY.footer, duration: BOOT_DURATION, settled: motionPref.none })}
    >
      {menu && (
        <Hint keys={menu.keys.map((key) => <Kbd key={key}>{key}</Kbd>)}>
          {HINT_COPY[menu.id]()}
        </Hint>
      )}
      <div className="ms-auto flex flex-wrap items-center gap-x-5 gap-y-1">
        {verbs.map((hint) => (
          <Hint key={hint.id} keys={hint.keys.map((key) => <Kbd key={key}>{key}</Kbd>)}>
            {HINT_COPY[hint.id]()}
          </Hint>
        ))}
      </div>
    </motion.footer>
  );
}
