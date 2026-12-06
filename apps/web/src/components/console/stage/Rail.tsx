import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BigPictureNavigation } from "@/components/big-picture/navigation";
import type { InstallJob } from "@/lib/types";
import { TILE_U, Tile } from "./Tile";

/* --------------------------------------------------------------------------
   The one rail (M3.1).

   A single flex track moved with `translate3d`; no native scroll, no
   `scrollIntoView`, no per-tile `will-change`. The focused tile is centred
   until the track reaches an edge, then the track stops and the selection keeps
   moving inside the frame.

   Only the focused index ±14 tiles are rendered; the rest are fixed-width
   placeholders, so a 600-game library is still 29 covers in the DOM.
   -------------------------------------------------------------------------- */

export const RAIL_RADIUS = 14;

interface RailProps {
  nav: BigPictureNavigation;
  focused: boolean;
  installed: Map<number, unknown>;
  job: InstallJob | undefined;
  percent: number | null;
  entrance?: boolean;
  reduce?: boolean;
}

export function Rail({
  nav,
  focused,
  installed,
  job,
  percent,
  entrance = false,
  reduce = false,
}: RailProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState({ width: 0, unit: 1 });

  useLayoutEffect(() => {
    const element = trackRef.current?.parentElement;
    if (!element) return;
    const measure = () => {
      // `--bp-u` is declared as a clamp(), so getPropertyValue returns the raw
      // token. Measure it through a probe instead of parsing the declaration.
      const probe = document.createElement("span");
      probe.style.cssText =
        "position:absolute;visibility:hidden;pointer-events:none;width:calc(var(--bp-u) * 1000)";
      element.appendChild(probe);
      const unit = probe.getBoundingClientRect().width / 1000 || 1;
      probe.remove();
      // The transform origin is the frame's content box: the clamp must not
      // count the horizontal padding, or the last tile can end on the frame's
      // border and the 1.08 scale leaves the safe band.
      const style = getComputedStyle(element);
      const padX = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
      setFrame({ width: element.clientWidth - padX, unit });
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    // A window resize can change the centring clamp without changing the index.
    const onResize = () => {
      const element = trackRef.current?.parentElement;
      if (!element) return;
      const probe = document.createElement("span");
      probe.style.cssText =
        "position:absolute;visibility:hidden;pointer-events:none;width:calc(var(--bp-u) * 1000)";
      element.appendChild(probe);
      const unit = probe.getBoundingClientRect().width / 1000 || 1;
      probe.remove();
      // The transform origin is the frame's content box: the clamp must not
      // count the horizontal padding, or the last tile can end on the frame's
      // border and the 1.08 scale leaves the safe band.
      const style = getComputedStyle(element);
      const padX = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
      setFrame({ width: element.clientWidth - padX, unit });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // M3-R: a shelf switch replaces the whole list of tiles. Re-measure in two
  // frames — after React commits the new tiles and after the browser has laid
  // them out — so the translate is computed from the new frame, never from the
  // previous shelf's geometry.
  const shelfId = nav.shelf?.id ?? "";
  const gameCount = nav.games.length;
  useLayoutEffect(() => {
    const element = trackRef.current?.parentElement;
    if (!element) return;
    let inner = 0;
    const outer = window.requestAnimationFrame(() => {
      inner = window.requestAnimationFrame(() => {
        const probe = document.createElement("span");
        probe.style.cssText =
          "position:absolute;visibility:hidden;pointer-events:none;width:calc(var(--bp-u) * 1000)";
        element.appendChild(probe);
        const measured = probe.getBoundingClientRect().width / 1000 || 1;
        probe.remove();
        setFrame({ width: element.clientWidth, unit: measured });
      });
    });
    return () => {
      window.cancelAnimationFrame(outer);
      window.cancelAnimationFrame(inner);
    };
  }, [shelfId, gameCount, nav.index]);

  // The rail is a clipped track moved by a transform, not a scroller. A focused
  // tile that scrollIntoView() (or the browser's focus) brings into view can
  // still scroll this `overflow: hidden` frame programmatically, which offsets
  // every tile and survives the transform (M3-R root cause: box.x went negative
  // after RB + three Rights). Reset it after every commit and once more on the
  // next frame, after the browser's own scroll attempt.
  useLayoutEffect(() => {
    const frame = trackRef.current?.parentElement;
    if (!frame) return;
    const reset = () => {
      if (frame.scrollLeft !== 0) frame.scrollLeft = 0;
      if (frame.scrollTop !== 0) frame.scrollTop = 0;
    };
    reset();
    const raf = window.requestAnimationFrame(reset);
    return () => window.cancelAnimationFrame(raf);
  });

  const { width, unit } = frame;
  const tile = TILE_U.width * unit;
  const gap = TILE_U.gap * unit;
  const step = TILE_U.step * unit;
  const count = nav.games.length;
  const content = count > 0 ? count * step - gap : 0;
  const centred = (width - tile) / 2 - nav.index * step;
  // The focused tile is centred until the track reaches either edge; at the
  // first tile that means a positive translation, so the rail visibly moves
  // from the very first press (M3.1/M3.7b).
  const max = Math.max(0, (width - tile) / 2);
  // The focused tile scales 1.08 around its centre: the last one grows by half
  // that overhang past its layout box, so the clamp keeps it inside the frame.
  const overhang = tile * 0.04;
  const min = Math.min(0, width - content - overhang);
  const railX = width === 0 ? max : Math.min(max, Math.max(min, centred));

  return (
    <div className="bp-stage-rail-frame min-w-0 overflow-hidden" data-bp-stage-rail="true">
      <div
        ref={trackRef}
        className="bp-stage-rail flex"
        style={{ transform: `translate3d(${railX.toFixed(2)}px,0,0)` }}
        aria-label={nav.shelf?.label ?? undefined}
      >
        {nav.games.map((entry, position) => {
          const distance = Math.abs(position - nav.index);
          if (distance > RAIL_RADIUS) {
            return (
              <span
                key={entry.id}
                aria-hidden="true"
                className="shrink-0"
                style={{ width: `${tile}px`, marginInlineEnd: `${gap}px` }}
              />
            );
          }
          return (
            <Tile
              key={entry.id}
              game={entry}
              position={position}
              selected={position === nav.index}
              focused={focused}
              installed={installed.has(entry.id)}
              job={position === nav.index ? job : undefined}
              percent={position === nav.index ? percent : null}
              onSelect={nav.setIndex}
              cardRef={nav.cardRef}
              entrance={entrance && !reduce && position < 8}
              delay={position * 22}
            />
          );
        })}
      </div>
    </div>
  );
}
