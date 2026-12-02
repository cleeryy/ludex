import type { Shot } from "@/lib/media";
import { cn } from "@/lib/cn";
import { withBase } from "@/lib/site";

type PlateProps = {
  shot: Shot;
  /** Two-digit plate number, e.g. "01". */
  index: string;
  /** Context shown next to the index, e.g. "LIBRARY / DARK". */
  context: string;
  className?: string;
  /** Narrow plates drop the right-hand metadata. */
  compact?: boolean;
  priority?: boolean;
  /** CSS aspect ratio for plates that need cropping, e.g. "5 / 6". */
  aspect?: string;
  objectPosition?: string;
};

/**
 * A screenshot as a specimen plate: hairline frame, metadata bar, full-size
 * link. The metadata bar is the hover target — no image zoom, no shadow.
 */
export function Plate({
  shot,
  index,
  context,
  className,
  compact = false,
  priority = false,
  aspect,
  objectPosition = "top",
}: PlateProps) {
  const label = `${context.toLowerCase()}: ${shot.alt}. Open the full-size screenshot.`;

  return (
    <a
      href={withBase(shot.src)}
      target="_blank"
      rel="noreferrer"
      aria-label={label}
      className={cn("plate group cursor-zoom-in", className)}
    >
      <span className="plate__bar">
        <span className="truncate">
          <span className="plate__dot" aria-hidden="true" />
          {index} / {context}
        </span>
        {compact ? null : (
          <span>
            {shot.meta} <span aria-hidden="true">↗</span>
          </span>
        )}
      </span>
      <span className="plate__body" style={aspect ? { aspectRatio: aspect } : undefined}>
        <img
          src={withBase(shot.src)}
          alt={shot.alt}
          width={shot.width}
          height={shot.height}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          decoding="async"
          style={
            aspect
              ? { height: "100%", width: "100%", objectFit: "cover", objectPosition }
              : undefined
          }
        />
      </span>
    </a>
  );
}
