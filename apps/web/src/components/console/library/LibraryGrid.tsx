import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BigPictureNavigation } from "@/components/big-picture/navigation";
import type { InstallJob } from "@/lib/types";
import { Tile } from "@/components/console/stage/Tile";
import { OverlayRow } from "@/components/console/ui/Sheet";
import { useInputScope } from "@/components/console/input/input-provider";
import { t } from "@/lib/i18n";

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

/** Fixed row height: tile 2:3 + one gap + one title reserve (never reflows). */
export function libraryRowHeight(tileWidth: number, unit: number): number {
  return tileWidth * 1.5 + (GRID_GAP_U + GRID_TITLE_U) * unit;
}

export type LibrarySort = "title" | "lastPlayed" | "added" | "size";
export type LibraryFilter = "all" | "installed" | "bookmarks";
export type LibrarySheet = "filter" | "sort" | "options";

interface LibraryGridProps {
  nav: BigPictureNavigation;
  focused: boolean;
  installed: Map<number, unknown>;
  job: InstallJob | undefined;
  percent: number | null;
  sort: LibrarySort;
  onSort: (sort: LibrarySort) => void;
  filter: LibraryFilter;
  onFilter: (filter: LibraryFilter) => void;
  primaryLabel: string;
  onPrimary: () => void;
  onOpenGame: () => void;
  onOpenCollections: () => void;
  hidden: ReadonlySet<number>;
  onToggleHidden: (gameId: number) => void;
  /** The shell owns the sheet so pad X/Y can open it (M4-A-R). */
  sheet: LibrarySheet | null;
  onSheetChange: (sheet: LibrarySheet | null) => void;
}

interface Frame {
  width: number;
  height: number;
  unit: number;
}

export function LibraryGrid({
  nav,
  focused,
  installed,
  job,
  percent,
  sort,
  onSort,
  filter,
  onFilter,
  primaryLabel,
  onPrimary,
  onOpenGame,
  onOpenCollections,
  hidden,
  onToggleHidden,
  sheet,
  onSheetChange,
}: LibraryGridProps) {
  const [sheetIndex, setSheetIndex] = useState(0);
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

  // The frame is clipped, not a scroller, but DOM focus still scrolls it
  // programmatically (the same trap as the Stage rail). Reset after every
  // commit and once on the next frame.
  useLayoutEffect(() => {
    const element = frameRef.current;
    if (!element) return;
    const reset = () => {
      if (element.scrollLeft !== 0) element.scrollLeft = 0;
      if (element.scrollTop !== 0) element.scrollTop = 0;
    };
    reset();
    const raf = window.requestAnimationFrame(reset);
    return () => window.cancelAnimationFrame(raf);
  });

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
  const rowH = libraryRowHeight(tileW, unit);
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

  const sheetRows: Array<{ id: string; label: string; detail?: string }> = (() => {
    if (sheet === "filter") {
      return [
        { id: "all", label: t("All games"), detail: filter === "all" ? t("On") : undefined },
        { id: "installed", label: t("Installed"), detail: filter === "installed" ? t("On") : undefined },
        { id: "bookmarks", label: t("Bookmarks"), detail: filter === "bookmarks" ? t("On") : undefined },
      ];
    }
    if (sheet === "sort") {
      return [
        { id: "title", label: t("Title"), detail: sort === "title" ? t("On") : undefined },
        { id: "lastPlayed", label: t("Last played"), detail: sort === "lastPlayed" ? t("On") : undefined },
        { id: "added", label: t("Added"), detail: sort === "added" ? t("On") : undefined },
        { id: "size", label: t("Size"), detail: sort === "size" ? t("On") : undefined },
      ];
    }
    if (sheet === "options") {
      const game = nav.selected;
      return [
        { id: "primary", label: primaryLabel },
        { id: "details", label: t("Details") },
        { id: "collections", label: t("Collections") },
        {
          id: "hide",
          label: game && hidden.has(game.id) ? t("Show") : t("Hide"),
        },
      ];
    }
    return [];
  })();

  const closeSheet = () => {
    onSheetChange(null);
    setSheetIndex(0);
  };

  const activateRow = (index: number) => {
    const row = sheetRows[index];
    if (!row || !sheet) return;
    if (sheet === "filter") {
      onFilter(row.id as LibraryFilter);
      closeSheet();
      return;
    }
    if (sheet === "sort") {
      onSort(row.id as LibrarySort);
      closeSheet();
      return;
    }
    switch (row.id) {
      case "primary":
        closeSheet();
        onPrimary();
        return;
      case "details":
        closeSheet();
        onOpenGame();
        return;
      case "collections":
        closeSheet();
        onOpenCollections();
        return;
      case "hide": {
        const game = nav.selected;
        if (game) onToggleHidden(game.id);
        closeSheet();
        return;
      }
    }
  };

  useInputScope({
    id: "console-library-sheet",
    enabled: sheet !== null,
    onAction: (action) => {
      if (!sheet) return;
      if (action === "back" || action === "menu") {
        closeSheet();
        return;
      }
      if (action === "confirm") {
        activateRow(sheetIndex);
        return;
      }
      if (action === "down" || action === "right") {
        setSheetIndex((current) => Math.min(sheetRows.length - 1, current + 1));
      } else if (action === "up" || action === "left") {
        setSheetIndex((current) => Math.max(0, current - 1));
      }
    },
    onKey: (event) => {
      if (!sheet) return false;
      if (event.key === "Escape" || event.key === "Backspace") {
        event.preventDefault();
        closeSheet();
        return true;
      }
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        activateRow(sheetIndex);
        return true;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowRight") {
        event.preventDefault();
        setSheetIndex((current) => Math.min(sheetRows.length - 1, current + 1));
        return true;
      }
      if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
        event.preventDefault();
        setSheetIndex((current) => Math.max(0, current - 1));
        return true;
      }
      return false;
    },
  });

  // Keyboard X/Y/C open filter/sort/options. The pad's X/Y route here through
  // `libraryPadIntent` (M4-A-R), which maps the menu/downloads actions to the
  // filter/sort sheets on this surface only; `lib/gamepad*` is untouched.
  useEffect(() => {
    if (sheet) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      const key = event.key.toLowerCase();
      if (key === "x") {
        event.preventDefault();
        onSheetChange("filter");
        setSheetIndex(0);
      } else if (key === "y") {
        event.preventDefault();
        onSheetChange("sort");
        setSheetIndex(0);
      } else if (key === "c") {
        event.preventDefault();
        onSheetChange("options");
        setSheetIndex(0);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheet, onSheetChange]);

  const sheetTitle = sheet === "filter" ? t("Filters") : sheet === "sort" ? t("Sort by") : nav.selected?.title ?? t("View");

  return (
    <div
      ref={frameRef}
      className="bp-library-grid-frame min-h-0 flex-1 overflow-hidden"
      data-bp-library-grid="true"
      // Any programmatic scroll (focus, scrollIntoView) would offset the track;
      // the frame is a clip, never a scroller.
      onScroll={(event) => {
        event.currentTarget.scrollLeft = 0;
        event.currentTarget.scrollTop = 0;
      }}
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
                      focused={focused && sheet === null}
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
      {sheet && (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center bg-scrim/70 px-[var(--bp-safe-x)] py-4 sm:items-center"
          role="presentation"
          onClick={closeSheet}
        >
          <section
            className="bp-sheet flex max-h-[70dvh] w-full max-w-[520px] flex-col"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="shrink-0 border-b border-line px-5 py-3">
              <h2 className="text-bp-title font-semibold text-ink">{sheetTitle}</h2>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto p-2" data-bp-scroll-body="true">
              <ul className="flex flex-col gap-0.5">
                {sheetRows.map((row, index) => (
                  <li key={row.id}>
                    <OverlayRow
                      active={index === sheetIndex}
                      onChoose={() => activateRow(index)}
                      onHighlight={() => setSheetIndex(index)}
                      label={row.label}
                      detail={row.detail}
                    />
                  </li>
                ))}
              </ul>
            </div>
            <footer className="shrink-0 border-t border-line px-5 py-2 text-bp-meta text-ink-3">
              {t("Apply")} · {t("Back")}
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
