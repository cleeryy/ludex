import type { ComponentType } from "react";
import type { ConsoleSurface } from "@/components/console/routes/surface";
import type { BigPictureLayoutProps } from "@/components/console/model";
import type { BigPictureLayout } from "@/components/console/layout";
import type { BigPictureOverlay } from "@/components/console/input";
import {
  SETTINGS_SECTIONS,
  isSettingsSection,
  type SettingsSectionId,
  type ShellLevel,
} from "@/components/console/system-zones";
import { StageLayout } from "@/components/console/stage/Stage";
import { GridLayout } from "@/components/console/layout-grid";
import { CompactLayout } from "@/components/console/layout-compact";

/**
 * Module-level helpers of the console shell (M7), kept out of the orchestrator
 * so console-shell.tsx stays a wiring + view file.
 */

/**
 * Every layout is wired here, with no fallback: adding a seventh id is a
 * compile error until its view exists (#197). The screen's body never guesses.
 */
export const LAYOUT_VIEWS: Record<BigPictureLayout, ComponentType<BigPictureLayoutProps>> = {
  shelf: StageLayout,
  grid: GridLayout,
  compact: CompactLayout,
};

/**
 * Does a key event match the console quit chord (#172)? The setting is a
 * `+`-joined combination such as `f12` or `ctrl+shift+q`.
 */
export function matchesExitShortcut(event: KeyboardEvent, shortcut: string | undefined): boolean {
  const parts = (shortcut ?? "f12")
    .toLowerCase()
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return false;
  const modifiers = new Set(parts.slice(0, -1));
  const key = parts[parts.length - 1];
  if (modifiers.has("ctrl") !== event.ctrlKey) return false;
  if (modifiers.has("alt") !== event.altKey) return false;
  if (modifiers.has("shift") !== event.shiftKey) return false;
  if (modifiers.has("meta") !== event.metaKey) return false;
  const pressed = event.key.toLowerCase();
  return pressed === key || event.code.toLowerCase() === key;
}

/** The shell level a surface renders: library for home/library/downloads/search. */
export function levelForSurface(surface: ConsoleSurface): ShellLevel {
  if (surface === "settings") return { kind: "app", id: "settings" };
  if (surface === "power") return { kind: "app", id: "power" };
  return { kind: "library" };
}

/** `/console/settings/:section`; an unknown slug keeps the last room. */
export function settingsSectionFromSlug(slug: string | null): SettingsSectionId {
  return isSettingsSection(slug) ? slug : SETTINGS_SECTIONS[0];
}

/** Downloads and search are routes, not modal overlays (#267). */
export function overlayForSurface(surface: ConsoleSurface): BigPictureOverlay | null {
  return surface === "downloads" || surface === "search" ? surface : null;
}
