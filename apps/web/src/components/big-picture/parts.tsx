import { memo, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/cn";
import {
  formatBytes,
  formatMinutes,
  formatPercent,
  formatRating,
  formatRelative,
  formatSpeed,
  formatYear,
  stateLabel,
} from "@/lib/format";
import { t } from "@/lib/i18n";
import type { GameSummary, InstallJob } from "@/lib/types";
import { GameCover } from "@/components/art/cover";
import { Kbd } from "@/components/ui/controls";
import { hintsFor, type HintContext, type HintId, type PadFamily } from "./controller";
import { reveal } from "./entrance";
import type { BigPictureLayout } from "./layout";
import { BOOT_DELAY, BOOT_DURATION } from "./motion";
import type { BigPictureNavigation } from "./navigation";

/* --------------------------------------------------------------------------
   Pieces every console composition shares (#141, #268, 2026-12 redesign): the
   stage copy, the card shapes, the one focus ring and the bottom legend.

   Cabinet rules applied here once, so six components cannot drift:
   - words are sentence case in the UI face; mono is only numerals and units;
   - one ring per selected object, drawn inside its own bounds. No outside bar,
     no second outline, no glow;
   - the caption sits under the selected cover only;
   - `text-bp-meta` (24u) is the floor.
   -------------------------------------------------------------------------- */

export function SelectedEyebrow({ game, className }: { game: GameSummary; className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5 text-bp-meta text-ink-2", className)}>
      <span className="bp-dot" aria-hidden="true" />
      {game.lastPlayedAt ? t("Continue playing") : t("From the library")}
    </span>
  );
}

export function MetaLine({
  game,
  installed,
  className,
}: {
  game: GameSummary;
  installed: boolean;
  className?: string;
}) {
  const minutes = formatMinutes(game.minutesPlayed);
  const rating = formatRating(game.rating);
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-2 text-bp-meta text-stage-ink-2",
        className,
      )}
    >
      {installed && (
        <span className="inline-flex items-center gap-2 rounded-[var(--bp-radius-cover)] border border-sheen/15 bg-stage/75 px-3 py-0.5 text-stage-ok">
          <span className="bp-dot" data-tone="ok" aria-hidden="true" />
          <span>{t("Installed")}</span>
        </span>
      )}
      {rating && (
        <span className="rounded-[var(--bp-radius-cover)] border border-sheen/15 bg-stage/75 px-3 py-0.5 text-stage-ink">
          <span className="num">{rating}</span> / <span className="num">100</span>
        </span>
      )}
      <span className="num">{formatYear(game.releaseDate)}</span>
      <span>{stateLabel(game.state)}</span>
      {minutes && (
        <span>
          <span className="num">{minutes}</span> {t("played")}
        </span>
      )}
      {game.lastPlayedAt && (
        <span>
          {t("Last played")} <span className="num">{formatRelative(game.lastPlayedAt)}</span>
        </span>
      )}
    </div>
  );
}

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

export function ActionRow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-wrap items-center gap-3", className)}>{children}</div>;
}

/* --------------------------------- tabs ---------------------------------- */

/**
 * Library shelves as a tab strip (Recent, All games, Collections). Home does
 * not draw them: the Stage rail is the home surface and the shoulders switch
 * it, so the chips were a second filter header under the hero. Wall and List
 * keep them until Wave 2 replaces this strip with the X filter / Y sort model.
 *
 * They are not in the gamepad target list — the library's focus model is one
 * ring on one game — but they are real buttons for a mouse and a keyboard.
 */
export function ShelfChips({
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
      className={cn("nav-scroll flex shrink-0 items-center gap-2 overflow-x-auto", className)}
    >
      {nav.shelves.map((shelf, position) => {
        const active = position === nav.shelfIndex;
        return (
          <button
            key={shelf.id}
            type="button"
            aria-pressed={active}
            data-bp-tab-active={active ? "true" : undefined}
            onClick={() => nav.selectShelf(position)}
            className={cn(
              "bp-chip inline-flex shrink-0 items-center gap-2",
              active
                ? "border-line-2 bg-surface-2 text-ink"
                : "border-transparent text-ink-3 hover:text-ink-2",
            )}
          >
            <span className="truncate">{shelf.label}</span>
            <span className={cn("num", active ? "text-signal-text" : "text-ink-3")}>
              {shelf.games.length}
            </span>
          </button>
        );
      })}
      {onOpenCollections && (
        <button
          type="button"
          onClick={onOpenCollections}
          className="bp-chip inline-flex shrink-0 items-center gap-2 border-transparent text-ink-3 hover:text-ink-2"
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

/** Rail card: full-bleed cover, subtle installed indicator, caption under active/hovered cover. */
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
        "group relative shrink-0 text-start bp-focus-move bp-rail-card",
        selected ? "opacity-100" : "opacity-85 hover:opacity-100",
        className,
      )}
    >
      <div className="relative block">
        <GameCover title={game.title} coverUrl={game.coverUrl} index={game.id} showType={false} />
        {installed && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute start-2 top-2 z-[4] flex size-[calc(var(--bp-u)*18)] items-center justify-center rounded-full border border-sheen/20 bg-stage/85"
          >
            <span className="bp-dot" data-tone="ok" />
          </span>
        )}
        {selected && <FocusRing />}
      </div>
      <span
        aria-hidden={!selected}
        className={cn(
          "mt-2 block truncate text-bp-meta leading-snug transition-opacity duration-[120ms]",
          selected ? "font-medium text-ink opacity-100" : "text-ink-2 opacity-0 group-hover:opacity-100",
        )}
      >
        {game.title}
      </span>
    </button>
  );
}

/**
 * Memoised (#237): the screen re-renders on every download sample while an
 * install runs. A card whose game/selection state did not change keeps its DOM
 * and its inline SVG cover.
 */
export const RailCard = memo(RailCardBase);

/** Wall card: the caption sits under the plate, the bracket hugs the plate. */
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
      className="group relative flex w-full min-w-0 flex-col gap-1.5 text-start"
    >
      <div className="relative block" data-bp-zone-item="true" data-bp-zone-active={selected ? "true" : undefined}>
        <GameCover title={game.title} coverUrl={game.coverUrl} index={game.id} showType={false} />
        {selected && <FocusRing />}
      </div>
      <span
        className={cn(
          "line-clamp-2 min-h-[2.5em] text-bp-meta leading-snug",
          selected ? "text-ink" : "text-ink-2",
        )}
      >
        {game.title}
      </span>
      <span className="num block truncate text-bp-meta text-ink-3">
        {formatYear(game.releaseDate)}
        {selected ? ` · ${stateLabel(game.state)}` : ""}
      </span>
    </button>
  );
}

export const GridCard = memo(GridCardBase);

/** One list row: plate, title, state, live progress. No index, no second ring. */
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
  const minutes = formatMinutes(game.minutesPlayed);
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
      className={cn(
        "group relative flex w-full items-center gap-4 px-4 py-2.5 text-start",
        selected ? "bg-surface-2" : "hover:bg-surface/70",
      )}
    >
      <div className="relative block h-[calc(var(--bp-u)*52)] w-[calc(var(--bp-u)*39)] shrink-0">
        <GameCover title={game.title} coverUrl={game.coverUrl} index={game.id} showType={false} />
      </div>
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate text-bp-body leading-tight", selected ? "text-ink" : "text-ink-2")}>
          {game.title}
        </span>
        <span className="mt-1 block truncate text-bp-meta text-ink-3">
          <span className="num">{formatYear(game.releaseDate)}</span> · {stateLabel(game.state)}
          {minutes ? (
            <>
              {" · "}
              <span className="num">{minutes}</span> {t("played")}
            </>
          ) : null}
        </span>
      </span>
      {job && (
        <span className="num shrink-0 text-bp-meta text-signal-text">
          {percent !== null ? formatPercent(percent) : t("Preparing")}
        </span>
      )}
      {selected && <FocusRing />}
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
 * moves, and it keeps its content inside the safe band. The pad family and the
 * profile name are gone: a legend states actions, it does not print plumbing.
 *
 * When a sheet is open the screen hides this footer, so a surface can never show
 * two strips.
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
  const reduceMotion = useReducedMotion();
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
        "relative z-10 flex min-h-10 shrink-0 flex-wrap items-center gap-x-6 gap-y-1 border-t pt-2 text-bp-meta text-ink-3 bp-chrome bp-pad-x",
        className,
      )}
      {...reveal(reduceMotion, { y: 6, delay: BOOT_DELAY.footer, duration: BOOT_DURATION })}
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
