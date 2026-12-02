import { Skeleton } from "@/components/ui/controls";
import type { BigPictureLayout } from "./layout";

/* --------------------------------------------------------------------------
   Console loading (#141, #268). Each composition gets the skeleton of its own
   shape — the stage's hero plate and the covers beside it, the library's header
   and wall, the list's header and rows — so the first paint already tells the
   player what is coming. No shimmer: a moving gradient is decoration at ten
   feet; the plate is the shape of the content and it stops moving.
   -------------------------------------------------------------------------- */

function assertNever(value: never): never {
  throw new Error(`Unhandled console layout: ${String(value)}`);
}

/** The identity line every composition opens with: monogram, shelf index. */
function Identity() {
  return (
    <div className="flex items-center gap-5 px-[var(--bp-safe-x)] py-4">
      <Skeleton className="size-[calc(var(--bp-u)*26)]" />
      {Array.from({ length: 3 }).map((_, index) => (
        <Skeleton key={index} className="h-[calc(var(--bp-u)*22)] w-[calc(var(--bp-u)*110)]" />
      ))}
    </div>
  );
}

/** The focused game's line, in the library and the list. */
function Readout() {
  return (
    <div className="flex items-end gap-6 px-[var(--bp-safe-x)] pb-5 pt-1">
      <Skeleton className="h-[calc(var(--bp-u)*34)] w-[calc(var(--bp-u)*360)]" />
      <Skeleton className="h-[calc(var(--bp-u)*24)] w-[calc(var(--bp-u)*240)]" />
      <Skeleton className="ms-auto h-[calc(var(--bp-u)*64)] w-[calc(var(--bp-u)*170)]" />
    </div>
  );
}

export function LayoutSkeleton({ layout, columns }: { layout: BigPictureLayout; columns: number }) {
  switch (layout) {
    case "shelf":
      return (
        <div className="flex min-h-0 flex-1 flex-col">
          <Identity />
          <div className="flex flex-1 items-center gap-[var(--bp-rail-gap)] px-[var(--bp-safe-x)]">
            <Skeleton className="h-[var(--bp-hero-h)] w-[var(--bp-hero-w)] shrink-0" />
            {Array.from({ length: 2 }).map((_, index) => (
              <Skeleton
                key={index}
                className="aspect-[2/3] w-[var(--bp-cover-w)] shrink-0"
              />
            ))}
          </div>
        </div>
      );

    case "grid":
      return (
        <div className="flex min-h-0 flex-1 flex-col">
          <Identity />
          <Readout />
          <div
            className="grid min-h-0 flex-1 gap-x-4 gap-y-6 overflow-hidden px-[var(--bp-safe-x)] pb-6"
            style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: columns * 2 }).map((_, index) => (
              <Skeleton key={index} className="aspect-[2/3] w-full" />
            ))}
          </div>
        </div>
      );

    case "compact":
      return (
        <div className="flex min-h-0 flex-1 flex-col">
          <Identity />
          <Readout />
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="flex items-center gap-5 px-[var(--bp-safe-x)] py-3">
              <Skeleton className="aspect-[2/3] w-[calc(var(--bp-u)*44)]" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-[calc(var(--bp-u)*28)] w-1/3" />
                <Skeleton className="h-[calc(var(--bp-u)*24)] w-1/5" />
              </div>
            </div>
          ))}
        </div>
      );

    default:
      return assertNever(layout);
  }
}
