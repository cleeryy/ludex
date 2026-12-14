import { motion } from "motion/react";
import { t } from "@/lib/i18n";
import { CARD_CUE, cardDelay, reveal } from "./entrance";
import type { BigPictureLayoutProps } from "./model";
import { transitionOf } from "./motion";
import { useChangeWitness } from "./use-change-witness";
import { HeroCard, RailCard } from "./parts";

/**
 * Stage (#268, 2026-12 art direction) — the Console home.
 *
 * There is no hero block above a rail any more. The screen is **one row**: the
 * selected game is a wide key-art card carrying its title, one line of fact and
 * the only action, and the rest of the shelf continues beside it as covers. The
 * key art itself is the full-bleed room behind the row (`ConsoleBackdrop`,
 * mode `stage`), so moving the ring repaints the whole screen.
 *
 * The row is anchored at the safe margin, not centred: the hero never moves,
 * the covers travel under it, and a page of covers never shows a card hanging
 * in the overscan band.
 */
export function ShelfLayout({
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
    <section className="bp-stage flex min-h-0 flex-1 flex-col" aria-label={t("Selected game")}>
      <div className="bp-stage-row bp-pad-x">
        <motion.div
          key={nav.shelf?.id ?? "shelf"}
          className="bp-rail nav-scroll"
          aria-label={t("Games")}
          {...shelfFrame}
          initial={shelfChanged ? shelfFrame.initial : false}
        >
          {nav.games.map((entry, position) => {
            const selected = position === nav.index;
            if (selected) {
              return (
                <HeroCard
                  key={entry.id}
                  game={entry}
                  position={position}
                  nav={nav}
                  installed={installed.has(entry.id)}
                  job={job}
                  percent={percent}
                  primary={primary}
                  focused={focused}
                />
              );
            }
            return (
              <motion.div
                key={entry.id}
                className="bp-cover-slot"
                {...reveal(reduceMotion, {
                  ...CARD_CUE,
                  delay: cardDelay(position),
                  settled,
                })}
              >
                <RailCard
                  game={entry}
                  position={position}
                  selected={false}
                  installed={installed.has(entry.id)}
                  nav={nav}
                />
              </motion.div>
            );
          })}
        </motion.div>
      </div>
    </section>
  );
}
