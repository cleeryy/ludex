import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BigPictureNavigation } from "@/components/big-picture/navigation";
import type { InstallJob } from "@/lib/types";
import { Tile } from "@/components/console/stage/Tile";

/* --------------------------------------------------------------------------
   Console library grid (M4.1).

   The same Tile as the Stage, laid out 7 columns at 1080p and 5 at 720p inside
   the safe width. One vertical track moved with `translate3d(0, --grid-y, 0)`;
   no native scroll. The focused row is kept above the legend by clamping the
   track to the frame, and the frame's programmatic scroll is reset after every
   commit (the same trap the Stage rail hit: DOM focus scrolls a clipped frame).

   Only the focused row ±2 is rendered; the rest is a spacer with the exact
   height, so a 600-game library stays small.
   -------------------------------------------------------------------------- */

export const GRID_GAP_U = 24;
export const GRID_TITLE_U = 36;

/** Design column count from the frame width: 7 above 1600 px, else 5 (M4.1). */
export function libraryColumns(width: number): number {
  return width >= 1600 ? 7 : 5;
}

interface LibraryGridProps {
  nav: BigPictureNavigation;
  focused: boolean;
  installed: Map<number, unknown>;
  job: InstallJob | undefined;
  percent: number | null;
}

interface Frame {
  width: number;
  height: number;
  unit: number;
}

export function LibraryGrid({ nav, focused, installed, job, percent }: LibraryGridProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<Frame>({ width: 0, height: 0, unit: 1 });

  const measure = () => {
    const element = frameRef.current;
    if (!element) return;
    const probe = document.createElement("span");
    probe.style.cssText =
      "position:absolute;visibility:hidden;pointer-events:none;width:calc(var(--bp-u) * 1000)";
    element.appendChild(probe);
    const unit = probe.getBoundingClientRect().width / 1000 || 1;
    probe.remove();
    const style = getComputedStyle(element);
    const padX = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
    const padY = (Number.parseFloat(style.paddingTop) || 0) + (Number.parseFloat(style.paddingBottom) || 0);
    setFrame({
      width: element.clientWidth - padX,
      height: element.clientHeight - padY,
      unit,
    });
  };

  useLayoutEffect(() => {
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    if (frameRef.current) observer.observe(frameRef.current);
    return () => observer.disconnect();
  }, []);

  // Re-measure after a shelf/index change, in two frames (M3-R rule), and reset
  // the frame's programmatic scroll (M3-R root cause).
  const shelfId = nav.shelf?.id ?? "";
  useLayoutEffect(() => {
    const element = frameRef.current;
    if (!element) return;
    const reset = () => {
      if (element.scrollLeft !== 0) element.scrollLeft = 0;
      if (element.scrollTop !== 0) element.scrollTop = 0;
    };
    reset();
    const outer = window.requestAnimationFrame(() => {
      reset();
      measure();
    });
    return () => window.cancelAnimationFrame(outer);
  }, [shelfId, nav.index, nav.games.length]);

  const { width, height, unit } = frame;
  const columns = libraryColumns(width || window.innerWidth);
  const gap = GRID_GAP_U * unit;
  const tileW = width > 0 ? (width - gap * (columns - 1)) / columns : 0;
  const tileH = tileW * 1.5;
  // Fixed row height: the title is absolute, so the focus never reflows a row.
  const rowGap = gap + GRID_TITLE_U * unit;
  const rowH = tileH + rowGap;
  const row = Math.floor(nav.index / columns);
  const rows = Math.ceil(nav.games.length / columns);
  const content = rows * rowH - rowGap;
  const centred = (height - tileH) / 2 - row * rowH;
  const max = Math.max(0, (height - tileH) / 2);
  const min = Math.min(0, height - content);
  const gridY = height === 0 ? 0 : Math.min(max, Math.max(min, centred));

  const firstRow = Math.max(0, row - 2);
  const lastRow = Math.min(rows - 1, row + 2);
  const visible = nav.games.slice(firstRow * columns, (lastRow + 1) * columns);

  useEffect(() => {
    const onResize = () => measure();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return (
    <div
      ref={frameRef}
      className="bp-library-grid-frame min-h-0 flex-1 overflow-hidden"
      data-bp-library-grid="true"
    >
      <div
        ref={trackRef}
        className="bp-library-grid-track"
        style={{ transform: `translate3d(0, ${gridY.toFixed(2)}px, 0)` }}
      >
        <div style={{ height: `${firstRow * rowH}px` }} aria-hidden="true" />
        <div className="flex flex-col" style={{ gap: `${rowGap}px` }}>
          {Array.from({ length: lastRow - firstRow + 1 }, (_, offset) => {
            const rowIndex = firstRow + offset;
            const start = rowIndex * columns;
            const entries = visible.slice(start - firstRow * columns, start - firstRow * columns + columns);
            return (
              <div key={rowIndex} className="flex" style={{ gap: `${gap}px` }}>
                {entries.map((entry, column) => {
                  const position = start + column;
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
                      width={tileW}
                      height={tileH}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
