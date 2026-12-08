import type { GamepadAction } from "@/lib/gamepad";
import type { ConsoleSurface } from "@/components/console/routes/surface";
import type { FocusZone, ShellLevel } from "@/components/big-picture/system-zones";

/**
 * Contextual pad X/Y on the console (M4-A-R).
 *
 * The controller profile maps pad X to `menu` and pad Y to `downloads`; those
 * actions still open the system menu and the queue everywhere else. The scope
 * on top consumes them first: on the library grid they open the Filter and
 * Sort sheets. No new action and no change to `lib/gamepad*` — only the console
 * routing decides what an action means here.
 */
export interface LibraryPadContext {
  surface: ConsoleSurface;
  zone: FocusZone;
  level: ShellLevel;
  overlay: boolean;
}

export function libraryPadIntent(
  action: GamepadAction,
  context: LibraryPadContext,
): "filter" | "sort" | null {
  if (context.surface !== "library") return null;
  if (context.level.kind !== "library") return null;
  if (context.zone !== "library") return null;
  if (context.overlay) return null;
  if (action === "menu") return "filter";
  if (action === "downloads") return "sort";
  return null;
}
