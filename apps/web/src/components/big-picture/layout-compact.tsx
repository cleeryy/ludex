import { type ComponentProps } from "react";
import { motion } from "motion/react";
import { t } from "@/lib/i18n";
import { useJob } from "@/state/downloads";
import { CARD_CUE, COPY_CUE, cardDelay, reveal } from "./entrance";
import { jobPercent, type BigPictureLayoutProps } from "./model";
import { transitionOf } from "./motion";
import { useChangeWitness } from "./use-change-witness";
import { ListRow, ProgressLine, factLine } from "./parts";

/**
 * One live row (#267): the row subscribes to its own job, so a progress tick
 * never repaints the shell or the rest of the list.
 */
function LiveListRow({ ...props }: Omit<ComponentProps<typeof ListRow>, "job" | "percent">) {
  const job = useJob(props.game.id);
  return <ListRow {...props} job={job} percent={jobPercent(job)} />;
}

/**
 * List (#268) — the third composition, and the accessible one.
 *
 * Dense rows, one fact line, no index column: the selected row is a surface
 * step plus the one ring. It answers "show me the whole shelf as text" without
 * becoming a desktop table. The header states the focused game once, with the
 * one action, and never draws a card.
 */
export function CompactLayout({
  nav,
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
      <motion.header className="bp-library-head bp-pad-x" {...reveal(reduceMotion, COPY_CUE)}>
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
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4 bp-pad-x"
        aria-label={t("Games")}
        {...reveal(reduceMotion, { y: 8, delay: 0.04, duration: 0.28 })}
      >
        <motion.div
          key={nav.shelf?.id ?? "shelf"}
          className="flex max-w-[calc(var(--bp-u)*1560)] flex-col"
          {...shelfFrame}
          initial={shelfChanged ? shelfFrame.initial : false}
        >
          {nav.games.map((entry, position) => (
            <motion.div
              key={entry.id}
              {...reveal(reduceMotion, {
                ...CARD_CUE,
                delay: cardDelay(position),
                settled,
              })}
            >
              <LiveListRow
                game={entry}
                position={position}
                selected={position === nav.index}
                nav={nav}
                focused={focused}
              />
            </motion.div>
          ))}
        </motion.div>
      </motion.div>
    </section>
  );
}
