import type { BigPictureLayout, MoveDirection } from "./layout";

/* --------------------------------------------------------------------------
   The console shell's navigation model (#196, #268, 2026-12 redesign).

   Console is one axis with two zones: the **stage actions** on top, then the
   games. There is no bottom band any more — global destinations live in the
   system menu (Big Picture has no permanent navigation), so Down at the end of
   the games is a dead end instead of a destination row. Settings and Power
   replace the games but keep the status strip and the legend.

   This module is the pure part: which zone owns a direction, how the level
   stack opens and closes, and which settings section a shoulder lands on. The
   screen only applies these decisions, so the keyboard and the pad cannot
   drift apart.
   -------------------------------------------------------------------------- */

/** The focus graph: stage actions, the games. */
export type FocusZone = "actions" | "library";

/** Console surfaces that replace the games but keep the shell. */
export type SystemAppId = "settings" | "power";

export type ShellLevel =
  | { kind: "library" }
  | { kind: "app"; id: SystemAppId };

export const LIBRARY_LEVEL: ShellLevel = { kind: "library" };

export function wrapIndex(index: number, delta: number, count: number): number {
  if (!Number.isFinite(index) || count <= 0) return 0;
  const current = Math.trunc(index);
  const step = Number.isFinite(delta) ? Math.trunc(delta) : 0;
  return (((current + step) % count) + count) % count;
}

export interface ZoneMoveOptions {
  /** The layout whose zone graph applies. */
  layout: BigPictureLayout;
  /** True when Up would otherwise run out of game rows. */
  atLibraryTop?: boolean;
}

/**
 * Up from the first game row reaches the stage actions. Down never leaves the
 * games: without a band there is nothing under them, so the edge is honest and
 * the ring stays where the player left it. Inside the row every direction stays
 * where it started, so the ring never jumps zones sideways.
 */
export function zoneAfterMove(
  zone: FocusZone,
  direction: MoveDirection,
  { layout, atLibraryTop }: ZoneMoveOptions,
): FocusZone {
  if (zone === "library") {
    if (direction === "up") {
      return layout === "shelf" || atLibraryTop === true ? "actions" : "library";
    }
    return "library";
  }
  return direction === "down" ? "library" : "actions";
}

/** Every composition draws the same two zones, top to bottom. */
export function zonesForLayout(layout: BigPictureLayout): readonly FocusZone[] {
  void layout;
  return ["actions", "library"];
}

/** The direction that leaves the actions and lands back on the games. */
export function zoneExit(_layout: BigPictureLayout, zone: Exclude<FocusZone, "library">): MoveDirection {
  void zone;
  return "down";
}

/** After a layout switch the zone graph is identical; the ring keeps its zone. */
export function restoreZone(layout: BigPictureLayout, zone: FocusZone): FocusZone {
  return zonesForLayout(layout).includes(zone) ? zone : "library";
}

/**
 * Global destinations are not here any more (2026-12 redesign): Home, Library,
 * Search, Downloads, Notifications, Collections, Settings, Diagnostics and
 * Power live in the system menu, opened by one button, not in a bottom band.
 * Collections remains a shelf inside Library.
 */

/**
 * The Settings rail order (M5.2). General first, then the surfaces a player
 * tunes most, and System last because it holds the About facts and the one
 * restart-class switch (graphics rendering).
 */
export const SETTINGS_SECTIONS = [
  "general",
  "display",
  "audio",
  "controllers",
  "library",
  "home",
  "downloads",
  "system",
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number];

export function isSettingsSection(value: unknown): value is SettingsSectionId {
  return typeof value === "string" && (SETTINGS_SECTIONS as readonly string[]).includes(value);
}

/** LB/RB move one category and wrap, so the last tab is not a dead end. */
export function stepSettingsSection(section: SettingsSectionId, delta: number): SettingsSectionId {
  const index = SETTINGS_SECTIONS.indexOf(section);
  return SETTINGS_SECTIONS[wrapIndex(index, delta, SETTINGS_SECTIONS.length)] as SettingsSectionId;
}

export function isSystemApp(value: unknown): value is SystemAppId {
  return value === "settings" || value === "power";
}

export function openSystemApp(id: SystemAppId): ShellLevel {
  return { kind: "app", id };
}

/** B always lands on the games, never on another app and never outside Console. */
export function closeSystemApp(): ShellLevel {
  return { kind: "library" };
}

export function sameLevel(a: ShellLevel, b: ShellLevel): boolean {
  if (a.kind !== b.kind) return false;
  return a.kind === "library" || a.id === (b as { id: SystemAppId }).id;
}

/* ------------------------------ URL state -------------------------------- */

/**
 * The shell level is URL state (`?app=settings&section=language`): changing the
 * language remounts the provider tree, and the app has to come back where it
 * was. It also makes a console surface deep-linkable.
 */
export function levelFromSearch(search: string): ShellLevel {
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  const app = params.get("app");
  return isSystemApp(app) ? { kind: "app", id: app } : LIBRARY_LEVEL;
}

export function settingsSectionFromSearch(search: string): SettingsSectionId {
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  const section = params.get("section");
  return isSettingsSection(section) ? section : SETTINGS_SECTIONS[0];
}

/* ---------------------------- library geometry --------------------------- */

export interface LibraryEdgeInput {
  layout: BigPictureLayout;
  index: number;
  columns: number;
}

/** Whether Up at this slot leaves the games. The Stage rail is one row. */
export function atLibraryTop({ layout, index, columns }: LibraryEdgeInput): boolean {
  switch (layout) {
    case "shelf":
      return true;
    case "grid":
      return index < Math.max(1, columns);
    case "compact":
      return index === 0;
  }
}
