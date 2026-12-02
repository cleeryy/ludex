/**
 * Screenshot registry — the only place the site points at product captures.
 *
 * All files are copied from `docs/assets/screenshots/` by
 * `scripts/sync-docs.mjs` (see EXTRA_ASSETS there). To refresh a capture,
 * replace the file in `docs/assets/screenshots/` and update its entry here;
 * nothing in the page components hardcodes an image path.
 *
 * Console captures are being redesigned in parallel: `consoleWall` is the
 * designated swap slot for the new shell.
 */
export type Shot = {
  src: string;
  alt: string;
  width: number;
  height: number;
  /** Shown in the plate's metadata bar. */
  meta: string;
};

export const SHOTS = {
  /** Landing hero — library grid, Speranza (dark). */
  libraryDark: {
    src: "/images/screenshots/design-333/library-speranza-desktop.png",
    alt: "The Ludex library in the dark Speranza theme: 20 games with generated portrait covers, state filters and the install queue in the sidebar",
    width: 1600,
    height: 900,
    meta: "1600 × 900",
  },
  /** Landing hero on phones — library grid at 390 px. Stale: v0.4 mobile shell. */
  libraryPhone: {
    src: "/images/screenshots/mobile/library.jpg",
    alt: "The same library on a 390 px phone: two-column cover grid, filters and the bottom tab bar",
    width: 780,
    height: 1688,
    meta: "390 × 844",
  },
  /** Browser surface — home, Speranza (dark). */
  homeDark: {
    src: "/images/screenshots/design-333/home-speranza-desktop.png",
    alt: "Ludex Home: a continue-playing hero for HITMAN 3, games installed on this device and a recently played shelf",
    width: 1600,
    height: 900,
    meta: "1600 × 900",
  },
  /** Browser surface companion — home at 390 px. Stale: v0.4 mobile shell. */
  homePhone: {
    src: "/images/screenshots/mobile/home.jpg",
    alt: "Ludex Home on a phone: continue playing, installed games and the bottom tab bar",
    width: 780,
    height: 1688,
    meta: "390 × 844",
  },
  /** Desktop surface — the install queue. */
  downloads: {
    src: "/images/screenshots/design-333/downloads-speranza-desktop.png",
    alt: "The Ludex install queue: one active download with speed and ETA, queued jobs with positions and a history",
    width: 1600,
    height: 900,
    meta: "1600 × 900",
  },
  /** TV surface — Console 2.0 wall. Swap slot for the console redesign. */
  consoleWall: {
    src: "/images/screenshots/console/wall-1080.png",
    alt: "Console 2.0 on a 1080p TV: the full cover wall under shelf chips, with the gamepad legend along the bottom",
    width: 1920,
    height: 1080,
    meta: "1920 × 1080",
  },
} satisfies Record<string, Shot>;
