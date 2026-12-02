import { useId, useState } from "react";
import { artFromUrl, hashString, mulberry32, PALETTES, type ArtSpec } from "@/lib/art";
import { mixHex } from "@/theme/contrast";
import { cn } from "@/lib/cn";
import { resolveArtCandidates } from "./cover";

/* --------------------------------------------------------------------------
   Stage art: the console's key art (2026-12 art direction).

   A game without a cached backdrop must not look like a missing asset. What
   ships is a deliberate 16:9 composition in the same series as the covers:
   one huge arc sweeping out of frame, a horizon, a ruler of hairlines and the
   title's initial at poster scale — drawn in the game's own palette, then
   grained and vignetted by the room. It reads as key art at 1080p, which is the
   only test that matters for the demo build.

   Two layers share the drawing on purpose: the full-bleed plate behind the
   screen and the plate inside the focused card are the same art at two crops,
   which is what makes the card read as a window cut in the room.
   -------------------------------------------------------------------------- */

/** Placement jitter: enough to make two titles differ, never enough to break. */
function layoutFor(seed: number) {
  const rand = mulberry32(seed);
  return {
    // The light mass lives top-trailing and the type sits bottom-leading: the
    // same rule as a poster, and the rule the hero card's copy depends on.
    arcX: 0.46 + rand() * 0.12,
    arcY: 0.18 + rand() * 0.08,
    tilt: (rand() - 0.5) * 6,
    horizon: 0.71 + rand() * 0.05,
    letterX: 0.5 + rand() * 0.12,
    ring: 620 + Math.round(rand() * 160),
  };
}

/**
 * The fallback plate. A 1920x1080 drawing scaled by `preserveAspectRatio="slice"`,
 * so the same file works as a full-bleed wall and as a 16:9 card.
 */
export function StageArtFallback({
  spec,
  seed,
  className,
}: {
  spec: ArtSpec;
  seed: number;
  className?: string;
}) {
  const raw = useId();
  const id = raw.replace(/[:]/g, "");
  const p = PALETTES[spec.palette];
  const l = layoutFor(seed);
  const discX = Math.round(l.arcX * 1920);
  const discY = Math.round(l.arcY * 1080);
  const discR = Math.round(l.ring * 0.3);
  const horizonY = Math.round(l.horizon * 1080);

  return (
    <svg
      className={cn("h-full w-full", className)}
      viewBox="0 0 1920 1080"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      data-bp-stage-art="fallback"
    >
      <defs>
        <radialGradient
          id={`glow-${id}`}
          gradientUnits="userSpaceOnUse"
          cx={discX}
          cy={discY}
          r={1400}
        >
          <stop offset="0" stopColor={mixHex(p.field, p.paper, 0.34)} stopOpacity="0.7" />
          <stop offset="0.45" stopColor={p.field} stopOpacity="0.28" />
          <stop offset="1" stopColor={p.field} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`floor-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={p.base} stopOpacity="0.05" />
          <stop offset="0.5" stopColor={p.base} stopOpacity="0.95" />
          <stop offset="1" stopColor={p.base} stopOpacity="1" />
        </linearGradient>
      </defs>

      {/* Ink, atmosphere, then one graphic event. */}
      <rect width="1920" height="1080" fill={p.base} />
      <rect width="1920" height="1080" fill={`url(#glow-${id})`} />

      {/* The moon: a flat disc in the palette's field, ringed in bone. It is
          the plate's light source and the one shape a thumbnail can hold. */}
      <circle cx={discX} cy={discY} r={discR} fill={p.field} />
      <circle
        cx={discX}
        cy={discY}
        r={discR * 0.76}
        fill="none"
        stroke={p.paper}
        strokeWidth="1.6"
        opacity="0.28"
      />
      <circle
        cx={discX}
        cy={discY}
        r={discR + 28}
        fill="none"
        stroke={p.paper}
        strokeWidth="2"
        opacity="0.36"
      />
      <circle
        cx={discX}
        cy={discY}
        r={discR + 170}
        fill="none"
        stroke={p.accent}
        strokeWidth="3"
        opacity="0.5"
      />
      {/* A satellite, so the sky has a second scale. */}
      <circle cx={discX - discR * 1.5} cy={discY + discR * 0.5} r={discR * 0.1} fill={p.paper} opacity="0.75" />

      {/* The floor: black, one bone hairline, a ruler in the leading corner. */}
      <rect y={horizonY} width="1920" height={1080 - horizonY} fill={`url(#floor-${id})`} />
      <line x1="0" y1={horizonY} x2="1920" y2={horizonY} stroke={p.paper} strokeWidth="1.6" opacity="0.3" />
      <g stroke={p.paper} strokeWidth="1.4" opacity="0.26">
        {Array.from({ length: 18 }, (_, index) => {
          const x = 96 + index * 17;
          const tall = index % 6 === 0;
          return <line key={x} x1={x} y1={horizonY - (tall ? 40 : 18)} x2={x} y2={horizonY} />;
        })}
      </g>
      <rect x="104" y={horizonY - 9} width="176" height="9" fill={p.accent} opacity="0.95" />

      {/* Three blind rules on the leading edge: the grid the art is drawn on. */}
      <g stroke={p.paper} strokeWidth="1" opacity="0.1">
        {[0.22, 0.3, 0.38].map((ratio) => (
          <line key={ratio} x1="0" y1={Math.round(ratio * 1080)} x2="1920" y2={Math.round(ratio * 1080)} />
        ))}
      </g>
    </svg>
  );
}

/**
 * The hero plate: the selected game as a printed card, not a crop.
 *
 * The card is the one object the eye lands on, so it gets its own drawing
 * rather than a window on the wall: a flat field, one bone disc, and an ink
 * band along the bottom where the title and the action live. That band is why
 * the composition holds at ten feet — the type is never asked to clear art.
 */
export function HeroPlate({
  title,
  className,
}: {
  title: string;
  className?: string;
}) {
  const raw = useId();
  const id = raw.replace(/[:]/g, "");
  const spec = artFromUrl(null, title);
  const p = PALETTES[spec.palette];
  const rand = mulberry32(hashString(title));
  const discX = Math.round((0.58 + rand() * 0.22) * 1000);
  const discY = Math.round((0.06 + rand() * 0.1) * 563);
  const discR = Math.round(150 + rand() * 90);
  const bandY = 292;
  return (
    <svg
      className={cn("h-full w-full", className)}
      viewBox="0 0 1000 563"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      data-bp-hero-plate="true"
    >
      <defs>
        <linearGradient id={`field-${id}`} x1="0" y1="0" x2="0.5" y2="1">
          <stop offset="0" stopColor={mixHex(p.field, p.paper, 0.14)} />
          <stop offset="1" stopColor={p.field} />
        </linearGradient>
      </defs>
      <rect width="1000" height="563" fill={`url(#field-${id})`} />

      {/* The disc: one flat shape, cropped by the card's own edge. */}
      <circle cx={discX} cy={discY} r={discR} fill={p.paper} />
      <circle cx={discX} cy={discY} r={discR + 18} fill="none" stroke={p.base} strokeWidth="1.6" opacity="0.4" />
      <circle
        cx={discX - discR * 1.9}
        cy={discY + discR * 0.95}
        r={Math.round(discR * 0.32)}
        fill={p.base}
        opacity="0.55"
      />

      {/* The card's grid: three hairlines, one accent tick. */}
      <g stroke={p.paper} strokeWidth="1" opacity="0.18">
        {[0.3, 0.44, 0.56].map((ratio) => (
          <line key={ratio} x1="0" y1={Math.round(ratio * 563 * 0.9)} x2="1000" y2={Math.round(ratio * 563 * 0.9)} />
        ))}
      </g>
      <g stroke={p.paper} strokeWidth="1" opacity="0.14">
        {Array.from({ length: 9 }, (_, index) => (
          <line key={index} x1={Math.round(64 + index * 112)} y1="0" x2={Math.round(64 + index * 112)} y2={bandY} />
        ))}
      </g>
      <rect x="64" y={bandY - 22} width="96" height="8" fill={p.accent} />

      {/* The ink band: the title lives here, so no scrim has to be guessed. */}
      <rect y={bandY} width="1000" height={563 - bandY} fill={p.base} />
      <line x1="0" y1={bandY} x2="1000" y2={bandY} stroke={p.paper} strokeWidth="1.4" opacity="0.24" />
    </svg>
  );
}

/**
 * The console's key art for one game: cached backdrop when the library has one,
 * the composed plate otherwise. No copy is baked in — the screen overlays the
 * title itself, so the plate can be reused at any size.
 */
export function StageArt({
  title,
  artUrl,
  fallbackUrls,
  className,
}: {
  title: string;
  artUrl: string | null;
  fallbackUrls?: readonly (string | null | undefined)[];
  className?: string;
}) {
  const spec = artFromUrl(artUrl, title);
  const seed = hashString(artUrl ?? title);
  const candidates = resolveArtCandidates(artUrl, fallbackUrls);
  const key = candidates.join("|");
  const [cursor, setCursor] = useState<{ key: string; index: number }>({ key, index: 0 });
  const index = cursor.key === key ? cursor.index : 0;
  const src = index < candidates.length ? candidates[index] : null;

  return (
    <div
      className={cn("relative h-full w-full overflow-hidden", className)}
      style={{ "--c-base": PALETTES[spec.palette].base } as React.CSSProperties}
      data-bp-stage-art="true"
      aria-hidden="true"
    >
      {src ? (
        <img
          src={src}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
          loading="eager"
          decoding="async"
          onError={() => setCursor({ key, index: index + 1 })}
        />
      ) : (
        <StageArtFallback spec={spec} seed={seed} className="absolute inset-0" />
      )}
      {/* Grain and vignette: the print pass, applied once per plate. */}
      <div className="bp-stage-grain" />
      <div className="bp-stage-vignette" />
    </div>
  );
}

