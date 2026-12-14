import { motion } from "motion/react";
import { t } from "@/lib/i18n";
import { CARD_CUE, COPY_CUE, cardDelay, reveal } from "./entrance";
import type { BigPictureLayoutProps } from "./model";
import { transitionOf } from "./motion";
import { useChangeWitness } from "./use-change-witness";
import { GridCard, ProgressLine, factLine } from "./parts";

/**
 * Wall (#268, 2026-12 art direction) — the Library.
 *
 * The library is a wall of plates, not a page: the shelf names are a quiet text
 * index at the top, the focused game is stated in one line with its one action,
 * and everything else is art. The selected game's key art is the room behind
 * the wall (`ConsoleBackdrop`, mode `browse`), so browsing repaints the screen
 * instead of scrolling a header away.
 *
 * The grid keeps the plate count from `gridColumns(width)` — the keyboard's own
 * row step — and the header stays a header, not a hero: no card, no border, no
 * chip row.
 */
export function GridLayout({
  nav,
  columns,
  reduceMotion,
  instant,
  settled,
  installed,
  job,
  percent,
  primary,
  focused,
}: BigPictureLayoutProps) {
  const shelfChanged = useChangeWitness(nav.shelf?.id);
  const game = nav.selected;
  if (!game) return null;

  const shelfFrame = transitionOf("shelf", {
    reduce: reduceMotion,
    instant,
    direction: nav.shelfDirection,
  });

  return (
    <section className="bp-library flex min-h-0 flex-1 flex-col" aria-label={t("Library")}>
      <motion.header
        className="bp-library-head bp-pad-x"
        {...reveal(reduceMotion, COPY_CUE)}
      >
        <h1 className="min-w-0 max-w-[26ch] truncate text-bp-title font-semibold leading-none tracking-[-0.02em] text-stage-ink">
          {game.title}
        </h1>
        {job ? (
          <ProgressLine job={job} percent={percent} className="shrink-0" />
        ) : (
          <span className="hidden min-w-0 items-baseline gap-3 text-bp-meta text-stage-ink-2 sm:flex">
            <span className="truncate">{factLine(game, installed.has(game.id))}</span>
          </span>
        )}
        <span className="shrink-0" data-bp-action="true">
          {primary}
        </span>
      </motion.header>

      <motion.div
        className="bp-grid min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4 bp-pad-x"
        aria-label={t("Games")}
        {...reveal(reduceMotion, { y: 8, delay: 0.04, duration: 0.28 })}
      >
        <motion.div
          key={nav.shelf?.id ?? "shelf"}
          className="grid gap-x-4 gap-y-6"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          {...shelfFrame}
          initial={shelfChanged ? shelfFrame.initial : false}
        >
          {nav.games.map((entry, position) => (
            <motion.div
              key={entry.id}
              className="min-w-0"
              {...reveal(reduceMotion, {
                ...CARD_CUE,
                delay: cardDelay(position),
                settled,
              })}
            >
              <GridCard game={entry} position={position} selected={position === nav.index} nav={nav} focused={focused} />
            </motion.div>
          ))}
        </motion.div>
      </motion.div>
    </section>
  );
}
