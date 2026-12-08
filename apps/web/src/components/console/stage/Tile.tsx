import { memo } from "react";
import { cn } from "@/lib/cn";
import { GameCover } from "@/components/art/cover";
import type { GameSummary, InstallJob } from "@/lib/types";

/* --------------------------------------------------------------------------
   One tile, one instance (M3.1).

   The old Stage swapped a wide HeroCard for a cover at the focused slot, so
   every D-pad step unmounted and remounted the selected card: no scale could
   ever continue. This tile is the same component for every position and stays
   mounted while the focus moves; only `data-focused` changes.

   The ring comes from the M2.1 geometry (`[data-focused]::after`); this file
   adds the 1.08 scale, the 6 % light veil and the title, all transform/opacity.
   -------------------------------------------------------------------------- */

export const TILE_U = { width: 224, height: 336, gap: 24, step: 248 } as const;

export interface TileProps {
  game: GameSummary;
  position: number;
  selected: boolean;
  focused: boolean;
  installed: boolean;
  job: InstallJob | undefined;
  percent: number | null;
  onSelect: (position: number) => void;
  cardRef: (position: number) => (element: HTMLElement | null) => void;
  /** Boot cascade: the first eight tiles rise in, 22 ms apart (M3.5). */
  entrance?: boolean;
  delay?: number;
  /** Grid mode: a computed size that fits the safe width (M4.1). */
  width?: number;
  height?: number;
}

function TileBase({
  game,
  position,
  selected,
  focused,
  installed,
  job,
  percent,
  onSelect,
  cardRef,
  entrance = false,
  delay = 0,
  width,
  height,
}: TileProps) {
  const ring = selected && focused;
  return (
    <button
      type="button"
      ref={cardRef(position)}
      data-bp-card="true"
      data-gamepad-target="true"
      data-bp-stage-tile="true"
      data-entrance={entrance ? "true" : undefined}
      data-focused={ring ? "true" : undefined}
      style={{
        ...(entrance ? { animationDelay: `${delay}ms` } : {}),
        ...(width ? { width: `${width}px`, height: `${height ?? width * 1.5}px` } : {}),
      }}
      aria-current={selected ? "true" : undefined}
      aria-label={game.title}
      onClick={() => onSelect(position)}
      className="bp-stage-tile group relative shrink-0 text-start"
    >
      <span
        className="bp-stage-tile-media relative block h-full w-full overflow-hidden"
        data-bp-stage-media="true"
      >
        <GameCover title={game.title} coverUrl={game.coverUrl} index={game.id} showType={false} />
        <span className="bp-stage-tile-veil" aria-hidden="true" />
        {installed && <span className="bp-cover-flag" aria-hidden="true" />}
        {job && (
          <span className="bp-stage-tile-progress" aria-hidden="true">
            <span style={{ transform: `scaleX(${Math.max(0, Math.min(1, (percent ?? 0) / 100))})` }} />
          </span>
        )}
      </span>
      {/*
        M3-R: the ring is a child span, not `[data-focused]::after`. Chromium
        clips the pseudo of a transformed flex button to its right edge once the
        cover fills it; the span keeps the exact M2.1 geometry (inset 2u, 3u
        border, same tokens) and paints reliably.
      */}
      {ring && <span className="bp-stage-ring" aria-hidden="true" />}
      <span
        className={cn("bp-stage-tile-title", ring && "is-on")}
        aria-hidden={ring ? undefined : "true"}
      >
        {game.title}
      </span>
    </button>
  );
}

export const Tile = memo(TileBase);
