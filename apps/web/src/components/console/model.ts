import type { ReactNode } from "react";
import type { GameDetail, InstallJob, InstalledGame } from "@/lib/types";
import type { BigPictureLayout } from "./layout";
import type { BigPictureNavigation } from "./navigation";

/* --------------------------------------------------------------------------
   The contract between the console screen and its compositions (#141, #268).
   Every layout receives the same object: one selection model, one set of
   actions, one install state. A view decides composition, never data.
   -------------------------------------------------------------------------- */

export interface BigPictureLayoutProps {
  nav: BigPictureNavigation;
  layout: BigPictureLayout;
  /** `gridColumns(viewport width)`: also the grid's up/down step. */
  columns: number;
  reduceMotion: boolean | null;
  /** A held or auto-repeated input: transitions land on the final frame. */
  instant: boolean;
  /** The #142 cascade already played: a layout switch mounts settled. */
  settled: boolean;
  /** The library zone owns the one focus ring (M2.2). */
  focused: boolean;
  /** Detail for the selected game only; other cards use the summary fields. */
  detail: GameDetail | undefined;
  installed: Map<number, InstalledGame>;
  /** Active install job for the selected game. */
  job: InstallJob | undefined;
  /** Progress of `job`, or null when there is none. */
  percent: number | null;
  /** Play / Install / Download / Installing, built by the screen. */
  primary: ReactNode;
  onOpenGame: (gameId: number) => void;
  /** Opens the quick menu scoped to the selected game. */
  onOpenMenu: () => void;
  /** Collections live inside Library as a chip, not as a band destination. */
  onOpenCollections: () => void;
}

/** Percent done for a job; `0` while the total size is still unknown. */
export { jobPercent } from "@/lib/install-action";
