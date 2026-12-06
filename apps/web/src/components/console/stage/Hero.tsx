import { useEffect, useRef, useState, type ReactNode } from "react";
import { formatBytes, formatMinutes, formatRelative, formatYear } from "@/lib/format";
import { t } from "@/lib/i18n";
import type { GameSummary } from "@/lib/types";

/* --------------------------------------------------------------------------
   The hero, told truthfully (M3.3, audit finding 3).

   One title (56u, two lines), one meta line, the install state and the one
   action the install state allows. The action node is built by the shell from
   the shared install matrix, so "Continue playing" can never appear on a game
   that is not installed: the eyebrow is gone and the state is explicit.

   On a focus change the outgoing copy stays on screen while the incoming one
   fades and rises 8u in 180 ms (`--dur-2`); there is no empty frame between.
   -------------------------------------------------------------------------- */

export interface HeroProps {
  game: GameSummary;
  installed: boolean;
  primary: ReactNode;
  reduce: boolean;
  none: boolean;
}

interface Copy {
  id: number;
  game: GameSummary;
  installed: boolean;
  primary: ReactNode;
}

function facts(game: GameSummary, installed: boolean): string {
  const year = formatYear(game.releaseDate);
  const genre = game.genres[0] ?? null;
  const played = installed ? formatMinutes(game.minutesPlayed) : null;
  return [year, genre, played].filter(Boolean).join(" · ");
}

function stateLine(game: GameSummary, installed: boolean): string {
  if (installed) return t("Installed");
  return game.totalSize > 0 ? formatBytes(game.totalSize) : t("Download");
}

function CopyLayer({ copy, live }: { copy: Copy; live: boolean }) {
  const { game, installed, primary } = copy;
  const lastPlayed = game.lastPlayedAt ? formatRelative(game.lastPlayedAt) : null;
  return (
    <div
      className="bp-stage-hero-copy"
      data-bp-hero-copy={live ? "live" : "leaving"}
      aria-hidden={live ? undefined : "true"}
    >
      <h1 className="bp-stage-hero-title text-stage-ink">{game.title}</h1>
      <p className="bp-stage-hero-meta text-stage-ink-2">{facts(game, installed)}</p>
      <p className="bp-stage-hero-state">
        <span className="bp-stage-hero-state-dot" data-installed={installed ? "true" : undefined} aria-hidden="true" />
        <span>{stateLine(game, installed)}</span>
        {lastPlayed && (
          <span className="text-stage-ink-2">
            {" · "}
            {t("Last played")} · {lastPlayed}
          </span>
        )}
      </p>
      <div className="bp-stage-hero-action">
        {/* The shell's action zone addresses the buttons through this wrapper. */}
        <span data-bp-action="true">{primary}</span>
      </div>
    </div>
  );
}

export function Hero({ game, installed, primary, reduce, none }: HeroProps) {
  const [current, setCurrent] = useState<Copy>({ id: game.id, game, installed, primary });
  const [previous, setPrevious] = useState<Copy | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    setCurrent((shown) => {
      if (shown.id === game.id) {
        // Same game, new state (install finished, primary changed): update in
        // place, no crossfade.
        return { ...shown, game, installed, primary };
      }
      setPrevious(shown);
      return { id: game.id, game, installed, primary };
    });
    if (timer.current !== undefined) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setPrevious(null), none ? 0 : reduce ? 120 : 180);
    return () => {
      if (timer.current !== undefined) window.clearTimeout(timer.current);
    };
  }, [game, installed, primary, reduce, none]);

  return (
    <div className="bp-stage-hero" data-bp-stage-hero="true">
      {previous && <CopyLayer key={`out-${previous.id}`} copy={previous} live={false} />}
      <CopyLayer key={`in-${current.id}`} copy={current} live />
    </div>
  );
}
