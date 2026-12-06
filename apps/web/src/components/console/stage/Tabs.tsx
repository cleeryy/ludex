import { cn } from "@/lib/cn";
import type { BigPictureNavigation } from "@/components/big-picture/navigation";

/* --------------------------------------------------------------------------
   Tabs at the seam (M3.4).

   Recently played · Installed · Bookmarks · All games, at the boundary between
   the hero and the rail. LB/RB move them (the shell routes prevTab/nextTab),
   a pointer can click them, and the active underline slides with a transform
   (no width animation). The strip is sticky above the rail.
   -------------------------------------------------------------------------- */

export function StageTabs({
  nav,
  onSelect,
}: {
  nav: BigPictureNavigation;
  onSelect?: (index: number) => void;
}) {
  const shelves = nav.shelves;
  if (shelves.length === 0) return null;
  const active = Math.min(nav.shelfIndex, shelves.length - 1);
  // M3-R: the strip is always drawn, even for a single shelf: the home must not
  // change shape with the library's content. A one-tab strip is inert.

  return (
    <div className="bp-stage-tabs bp-pad-x" role="tablist" aria-label={nav.shelf?.label ?? undefined}>
      <div className="relative flex w-full max-w-[calc(var(--bp-u)*980)]">
        {shelves.map((shelf, index) => {
          const current = index === active;
          return (
            <button
              key={shelf.id}
              type="button"
              role="tab"
              aria-selected={current}
              tabIndex={-1}
              data-bp-stage-tab={shelf.id}
              onClick={() => (onSelect ? onSelect(index) : nav.selectShelf(index))}
              className={cn(
                "flex-1 truncate py-3 text-center text-bp-body transition-colors",
                current ? "text-ink" : "text-ink-3 hover:text-ink-2",
              )}
            >
              {shelf.label}
            </button>
          );
        })}
        <span
          aria-hidden="true"
          className="bp-stage-tabs-underline"
          style={{
            width: `${100 / shelves.length}%`,
            transform: `translateX(${active * 100}%)`,
          }}
        />
      </div>
    </div>
  );
}
