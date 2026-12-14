import { t } from "@/lib/i18n";
import type { GlyphName } from "./glyphs";

/* --------------------------------------------------------------------------
   The system menu (2026-12 redesign) — the console's only global navigation.

   Big Picture puts every destination in a side menu opened by one button and
   leaves the screen to its content. This table is that menu: order, glyphs and
   labels as data, so the shell, the panel and the tests cannot drift.

   No entry repeats an action already on the focused game (Play lives on the
   hero), and no label explains the input model.
   -------------------------------------------------------------------------- */

export type CommandId =
  | "home"
  | "library"
  | "search"
  | "downloads"
  | "notifications"
  | "collections"
  | "settings"
  | "diagnostics"
  | "exit";

export interface CommandDefinition {
  id: CommandId;
  glyph: GlyphName;
  label: () => string;
  detail?: () => string;
}

/**
 * Couch order (M5.1, decided): usage frequency — Home, Library, Settings. The
 * library is where a session starts, so it sits second and Settings third;
 * both are at most three presses away (Menu, Down, A for Library; one more for
 * Settings, budgeted at four). Search and the queue follow, then the entries
 * nobody should hit by accident. Power stays last and is never the first row,
 * so Start-then-A can never quit the app.
 *
 * Diagnostics keeps its row because #298 made it pad-reachable; a later wave
 * moves it into Settings → System and this list shrinks to eight.
 */
export const COMMAND_ITEMS: readonly CommandDefinition[] = [
  { id: "home", glyph: "home", label: () => t("Home") },
  { id: "library", glyph: "library", label: () => t("Library") },
  { id: "settings", glyph: "settings", label: () => t("Settings") },
  { id: "search", glyph: "search", label: () => t("Search") },
  { id: "downloads", glyph: "downloads", label: () => t("Downloads") },
  { id: "notifications", glyph: "bell", label: () => t("Notifications") },
  { id: "collections", glyph: "collections", label: () => t("Collections") },
  { id: "diagnostics", glyph: "bundle", label: () => t("Diagnostics") },
  { id: "exit", glyph: "power", label: () => t("Power") },
];

/**
 * A running game is injected at the top of the menu as a live entry, exactly
 * like Big Picture's "running app" section. It disappears when the game exits
 * and is never one of the permanent destinations.
 */
export interface SystemMenuItem {
  id: CommandId | "running";
  glyph: GlyphName;
  label: () => string;
  detail?: () => string;
}

export function systemMenuItems(runningTitle: string | null): readonly SystemMenuItem[] {
  if (!runningTitle) return COMMAND_ITEMS;
  return [
    {
      id: "running",
      glyph: "play",
      label: () => runningTitle,
      detail: () => t("Playing now"),
    },
    ...COMMAND_ITEMS,
  ];
}
