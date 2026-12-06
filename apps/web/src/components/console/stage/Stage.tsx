import type { BigPictureLayoutProps } from "@/components/big-picture/model";
import { Hero } from "./Hero";
import { Rail } from "./Rail";
import { StageTabs } from "./Tabs";

/* --------------------------------------------------------------------------
   Stage — the console home (M3).

   Backdrop: the shell's `Backdrop` paints the focused game's art behind this
   section. Hero: top-left, inside the safe band. Tabs: at the seam. Rail: one
   track of portrait tiles at the bottom, above the legend.

   The whole composition owns no navigation: `nav` is the same model the shell
   and every other layout use.
   -------------------------------------------------------------------------- */

export function StageLayout({
  nav,
  focused,
  installed,
  job,
  percent,
  primary,
  reduceMotion,
  instant,
  settled,
}: BigPictureLayoutProps) {
  const game = nav.selected;
  if (!game) return null;
  const reduce = Boolean(reduceMotion) || instant;
  return (
    <section className="bp-stage-new relative flex min-h-0 flex-1 flex-col" aria-label={game.title}>
      <Hero
        game={game}
        installed={installed.has(game.id)}
        primary={primary}
        reduce={Boolean(reduceMotion)}
        none={instant}
      />
      <div className="bp-stage-bottom mt-auto flex flex-col">
        <StageTabs nav={nav} />
        <div className="bp-stage-rail-pad bp-pad-x pb-[calc(var(--bp-u)*12)]">
          <Rail
            nav={nav}
            focused={focused}
            installed={installed}
            job={job}
            percent={percent}
            entrance={!settled}
            reduce={reduce}
          />
        </div>
      </div>
    </section>
  );
}
