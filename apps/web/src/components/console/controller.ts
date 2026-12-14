import { CONTROLLER_PRESETS, presetProfile } from "@/lib/controller-profiles";
import { familyFromPadId, padFamilyLabel, type PadFamily } from "@/lib/controller-identity";
import { notifyPreferencesChanged } from "@/lib/preferences-events";
import {
  sanitizeHapticsStrength,
  type ActionSource,
  type HapticsStrength,
} from "@/lib/gamepad-core";
import { t } from "@/lib/i18n";
import {
  DEFAULT_SOUND_PREFS,
  sanitizeSoundPrefs,
  type SoundPrefs,
} from "@/lib/ui-sound-specs";
import type { ControllerAction, ControllerProfile, ControllerProfilesResponse } from "@/lib/types";
import type { BigPictureLayout } from "./layout";

/* --------------------------------------------------------------------------
   Controller-facing Big Picture logic (#138).

   Everything that can be decided without the DOM lives here: which pad family
   the hints should name, what each context advertises, the extra inputs Big
   Picture maps on top of the stored profile (#51), and the device-local
   preference that picks a profile without leaving the screen. The screen and
   the overlay components only render these decisions, so the hint strip, the
   action router and the tests share one source of truth.
   -------------------------------------------------------------------------- */

/* -------------------------------- pad family ------------------------------- */

/**
 * The family stays the type the hints and overlays speak; it now covers the
 * Switch glyph set and the `numbers` theme (#230) and lives in
 * `lib/controller-identity.ts` so the device store can share it.
 */
export type { PadFamily };
export { padFamilyLabel };

/**
 * Guesses the family from the pad id string the browser reports. A pad that
 * identifies itself generically falls back to the name of the active profile,
 * then to `generic` (whose button hints are the numbered Xbox layout most
 * third-party pads expose through the standard mapping).
 */
export function padFamily(
  id: string | null | undefined,
  profile?: Pick<ControllerProfile, "name"> | null,
): PadFamily {
  const fromId = familyFromPadId(id);
  if (fromId) return fromId;
  return familyFromPadId(profile?.name) ?? "generic";
}

/* ---------------------------------- hints ---------------------------------- */

/** Which physical input a hint advertises, before the family renames it. */
export type HintInput =
  | "confirm"
  | "back"
  | "search"
  | "downloads"
  | "shelf"
  | "page"
  | "menu"
  | "navigate"
  | "vertical"
  | "horizontal"
  | "prevTab"
  | "nextTab"
  | "filter"
  | "sort";

export type HintId =
  | "navigate"
  | "select"
  | "play"
  | "shelf"
  | "page"
  | "search"
  | "downloads"
  | "menu"
  | "filter"
  | "sort"
  | "details"
  | "exit"
  | "choose"
  | "apply"
  | "close"
  | "type"
  | "delete"
  | "space"
  | "clear"
  | "open"
  | "cancel"
  | "back"
  | "adjust"
  | "tabs";

export interface Hint {
  id: HintId;
  /** Button labels, e.g. `["A"]` on Xbox or `["Cross"]` on DualSense. */
  keys: readonly string[];
}

export type HintContext =
  | "library"
  | "home"
  | "actions"
  | "game"
  | "settings"
  | "power"
  | "menu"
  | "exit"
  | "profiles"
  | "downloads"
  | "notifications"
  | "collections"
  | "search";

export interface HintOptions {
  layout: BigPictureLayout;
  family: PadFamily;
  /** Keyboard hints when no pad is driving the screen. */
  connected: boolean;
  /** Nintendo-style A/B swap: the confirm and back labels trade places. */
  swapAB?: boolean;
}

const PAD_LABELS: Record<PadFamily, Record<HintInput, string[]>> = {
  xbox: {
    confirm: ["A"],
    back: ["B"],
    search: ["X"],
    downloads: ["Y"],
    filter: ["X"],
    sort: ["Y"],
    shelf: ["LB", "RB"],
    page: ["LT", "RT"],
    menu: ["Menu", "Guide"],
    navigate: ["D-pad"],
    vertical: ["D-pad"],
    horizontal: ["D-pad"],
    prevTab: ["LB"],
    nextTab: ["RB"],
  },
  dualsense: {
    confirm: ["Cross"],
    back: ["Circle"],
    search: ["Square"],
    downloads: ["Triangle"],
    filter: ["Square"],
    sort: ["Triangle"],
    shelf: ["L1", "R1"],
    page: ["L2", "R2"],
    menu: ["Options", "PS"],
    navigate: ["D-pad"],
    vertical: ["D-pad"],
    horizontal: ["D-pad"],
    prevTab: ["L1"],
    nextTab: ["R1"],
  },
  steamdeck: {
    confirm: ["A"],
    back: ["B"],
    search: ["X"],
    downloads: ["Y"],
    filter: ["X"],
    sort: ["Y"],
    shelf: ["L1", "R1"],
    page: ["L2", "R2"],
    menu: ["Menu", "Steam"],
    navigate: ["D-pad"],
    vertical: ["D-pad"],
    horizontal: ["D-pad"],
    prevTab: ["L1"],
    nextTab: ["R1"],
  },
  generic: {
    confirm: ["A"],
    back: ["B"],
    search: ["X"],
    downloads: ["Y"],
    filter: ["X"],
    sort: ["Y"],
    shelf: ["L1", "R1"],
    page: ["L2", "R2"],
    menu: ["Start", "Guide"],
    navigate: ["D-pad"],
    vertical: ["D-pad"],
    horizontal: ["D-pad"],
    prevTab: ["L1"],
    nextTab: ["R1"],
  },
  // Nintendo names the right-hand face button A and the bottom one B; the
  // physical A sits on `button1` in the standard mapping, so the labels are
  // swapped here and again by the per-device A/B toggle (#230).
  switch: {
    confirm: ["B"],
    back: ["A"],
    search: ["Y"],
    downloads: ["X"],
    filter: ["Y"],
    sort: ["X"],
    shelf: ["L", "R"],
    page: ["ZL", "ZR"],
    menu: ["+", "Home"],
    navigate: ["D-pad"],
    vertical: ["D-pad"],
    horizontal: ["D-pad"],
    prevTab: ["L"],
    nextTab: ["R"],
  },
  // The last-resort theme: the physical indices, honest for any pad.
  numbers: {
    confirm: ["1"],
    back: ["2"],
    search: ["3"],
    downloads: ["4"],
    filter: ["3"],
    sort: ["4"],
    shelf: ["5", "6"],
    page: ["7", "8"],
    menu: ["9", "10"],
    navigate: ["D-pad"],
    vertical: ["D-pad"],
    horizontal: ["D-pad"],
    prevTab: ["5"],
    nextTab: ["6"],
  },
};

/** Keyboard parity (#138): every controller action keeps a key binding. */
const KEYBOARD_LABELS: Record<HintInput, string[]> = {
  confirm: ["↵"],
  back: ["esc"],
  search: ["/"],
  downloads: ["D"],
  filter: ["X"],
  sort: ["Y"],
  shelf: ["[", "]"],
  page: ["PgUp", "PgDn"],
  menu: ["M"],
  navigate: ["←", "→", "↑", "↓"],
  vertical: ["↑", "↓"],
  horizontal: ["←", "→"],
  prevTab: ["["],
  nextTab: ["]"],
};

/* The Stage rail only walks sideways; the Wall and the List add vertical
   travel, so their keyboard hint says so. */
function keyboardNavigate(layout: BigPictureLayout): string[] {
  return layout === "shelf" ? ["←", "→"] : ["←", "→", "↑", "↓"];
}

/**
 * Button hints for the active context (#138). Contexts change with the screen
 * (library, quick switcher, overlays, search) and the pad family changes the
 * labels (Xbox A/B/X/Y vs DualSense Cross/Circle/Square/Triangle). Without a
 * controller the same list is expressed in keys, so mouse/keyboard players
 * keep parity and the strip never advertises an action the screen ignores.
 */
export function hintsFor(context: HintContext, { layout, family, connected, swapAB = false }: HintOptions): Hint[] {
  const pad = PAD_LABELS[family];
  const keys = (input: HintInput): string[] => {
    if (!connected) return input === "navigate" ? keyboardNavigate(layout) : KEYBOARD_LABELS[input];
    // A/B swap moves the mapping and the glyphs together, so a hint can never
    // name the button that no longer confirms (#230).
    if (swapAB && input === "confirm") return pad.back;
    if (swapAB && input === "back") return pad.confirm;
    return pad[input];
  };

  switch (context) {
    case "library":
      // The strip shows the first three; A is the primary action when there is
      // one, never a second "move" hint competing with the d-pad. On the
      // library grid X filters and Y sorts (M4-A-R), so the pad's menu and
      // downloads buttons name those verbs instead of the system menu.
      return [
        { id: "play", keys: keys("confirm") },
        { id: "filter", keys: keys("filter") },
        { id: "sort", keys: keys("sort") },
        { id: "shelf", keys: keys("shelf") },
        { id: "select", keys: keys("navigate") },
        { id: "search", keys: keys("search") },
        { id: "exit", keys: keys("back") },
      ];
    case "home":
      return [
        { id: "navigate", keys: keys("navigate") },
        { id: "select", keys: keys("confirm") },
        { id: "back", keys: keys("back") },
      ];
    case "actions":
      return [
        { id: "navigate", keys: keys("horizontal") },
        { id: "select", keys: keys("confirm") },
        { id: "back", keys: keys("back") },
      ];
    case "game":
      // The game page: one primary action, Y details, B back (M4.2).
      return [
        { id: "play", keys: keys("confirm") },
        { id: "details", keys: keys("downloads") },
        { id: "exit", keys: keys("back") },
      ];
    case "settings":
      return [
        { id: "navigate", keys: keys("vertical") },
        { id: "adjust", keys: keys("horizontal") },
        { id: "select", keys: keys("confirm") },
        { id: "tabs", keys: keys("shelf") },
        { id: "back", keys: keys("back") },
      ];
    case "power":
      return [
        { id: "navigate", keys: keys("navigate") },
        { id: "select", keys: keys("confirm") },
        { id: "back", keys: keys("back") },
      ];
    case "collections":
      return [
        { id: "choose", keys: keys("navigate") },
        { id: "open", keys: keys("confirm") },
        { id: "close", keys: keys("back") },
      ];
    case "menu":
      return [
        { id: "choose", keys: keys("navigate") },
        { id: "open", keys: keys("confirm") },
        { id: "close", keys: keys("back") },
      ];
    case "exit":
      return [
        { id: "choose", keys: keys("navigate") },
        { id: "select", keys: keys("confirm") },
        { id: "close", keys: keys("back") },
      ];
    case "profiles":
      return [
        { id: "choose", keys: keys("navigate") },
        { id: "apply", keys: keys("confirm") },
        { id: "close", keys: keys("back") },
      ];
    case "downloads":
      return [
        { id: "choose", keys: keys("navigate") },
        { id: "open", keys: keys("confirm") },
        { id: "close", keys: keys("back") },
      ];
    case "notifications":
      return [
        { id: "choose", keys: keys("navigate") },
        { id: "open", keys: keys("confirm") },
        { id: "close", keys: keys("back") },
      ];
    case "search":
      if (!connected) {
        // A physical keyboard deletes with Backspace, adds a real space and
        // opens the best match with Enter; there is no keyboard "type" or
        // "clear" hint because those are on-screen-keyboard actions.
        return [
          { id: "navigate", keys: ["←", "→", "↑", "↓"] },
          { id: "open", keys: ["↵"] },
          { id: "delete", keys: ["⌫"] },
          { id: "space", keys: ["Space"] },
          { id: "back", keys: ["esc"] },
        ];
      }
      return [
        { id: "navigate", keys: keys("navigate") },
        { id: "type", keys: keys("confirm") },
        { id: "delete", keys: keys("search") },
        { id: "space", keys: keys("downloads") },
        { id: "clear", keys: keys("prevTab") },
        { id: "open", keys: keys("nextTab") },
        { id: "back", keys: keys("back") },
      ];
  }
}

/* ----------------------------- extra mappings ------------------------------ */

/** Start/Options on every standard-mapped pad. */
export const START_BUTTON = 9;
/** Guide/Home; Chrome reports it as 16, some Steam Deck builds as 17. */
export const GUIDE_BUTTONS = [16, 17] as const;
/** Analog triggers double as page jumps when they are not remapped. */
export const TRIGGER_BUTTONS = [6, 7] as const;

/**
 * The stored profile is the account/game profile (#51): Big Picture only adds
 * the inputs that profile deliberately leaves unmapped — Start and Guide open
 * the command overlay, LT/RT jump a page. A remapped input always wins, which
 * is what keeps remapping from breaking navigation: the same logical actions
 * (left/right/up/down/confirm/back/menu/downloads/prevTab/nextTab) drive the
 * screen whatever physical button produced them.
 */
export function withBigPictureDefaults(profile: ControllerProfile): ControllerProfile {
  const mappings: Record<string, ControllerAction | string> = { ...profile.mappings };
  const ensure = (input: string, action: ControllerAction) => {
    if (!mappings[input]) mappings[input] = action;
  };
  ensure(`button${START_BUTTON}`, "menu");
  for (const index of GUIDE_BUTTONS) ensure(`button${index}`, "menu");
  ensure(`button${TRIGGER_BUTTONS[0]}`, "prevTab");
  ensure(`button${TRIGGER_BUTTONS[1]}`, "nextTab");
  return { ...profile, mappings };
}

/** True when the press came from a trigger rather than a shoulder. */
export function isPageSource(source: ActionSource | null | undefined): boolean {
  if (!source) return false;
  if (source.kind === "button") return source.index === TRIGGER_BUTTONS[0] || source.index === TRIGGER_BUTTONS[1];
  return source.index === 4 || source.index === 5;
}

/** Start/Guide open the command overlay; X/Square open search. */
export function isMenuSource(source: ActionSource | null | undefined): boolean {
  if (!source || source.kind !== "button") return false;
  return source.index === START_BUTTON || GUIDE_BUTTONS.some((index) => index === source.index);
}

/* ------------------------------ profile choice ----------------------------- */

export const BIG_PICTURE_CONTROLLER_KEY = "ludex.bigPicture.controller";

export interface BigPictureControllerPrefs {
  /** `null` follows the account/game profile, exactly like the library. */
  profileId: string | null;
  /** Optional rumble on focus and confirm (#138). */
  haptics: boolean;
  /** Rumble intensity on this device (#198); `off` silences it. */
  hapticsStrength: HapticsStrength;
  /** Console cues (#198); silent while a game runs, whatever this says. */
  sound: SoundPrefs;
}

export const DEFAULT_CONTROLLER_PREFS: BigPictureControllerPrefs = {
  profileId: null,
  haptics: true,
  hapticsStrength: "standard",
  sound: { ...DEFAULT_SOUND_PREFS },
};

export type ControllerStorage = Pick<Storage, "getItem" | "setItem">;

/** A fresh copy: `sound` is an object, so a shallow spread would share it. */
export function defaultControllerPrefs(): BigPictureControllerPrefs {
  return { ...DEFAULT_CONTROLLER_PREFS, sound: { ...DEFAULT_CONTROLLER_PREFS.sound } };
}

export function sanitizeControllerPrefs(value: unknown): BigPictureControllerPrefs {
  if (!value || typeof value !== "object") return defaultControllerPrefs();
  const record = value as Record<string, unknown>;
  const profileId = typeof record.profileId === "string" && record.profileId.trim() ? record.profileId : null;
  const haptics = typeof record.haptics === "boolean" ? record.haptics : DEFAULT_CONTROLLER_PREFS.haptics;
  return {
    profileId,
    haptics,
    hapticsStrength: sanitizeHapticsStrength(record.hapticsStrength),
    sound: sanitizeSoundPrefs(record.sound),
  };
}

export function readControllerPrefs(
  storage: ControllerStorage | null | undefined,
  key: string = BIG_PICTURE_CONTROLLER_KEY,
): BigPictureControllerPrefs {
  if (!storage) return defaultControllerPrefs();
  try {
    const raw = storage.getItem(key);
    if (!raw) return defaultControllerPrefs();
    return sanitizeControllerPrefs(JSON.parse(raw));
  } catch {
    // Private mode, a blocked origin or hand-edited JSON: session defaults.
    return defaultControllerPrefs();
  }
}

/** Stores the sanitized value and returns it, so callers keep one source. */
export function writeControllerPrefs(
  storage: ControllerStorage | null | undefined,
  prefs: BigPictureControllerPrefs,
  key: string = BIG_PICTURE_CONTROLLER_KEY,
): BigPictureControllerPrefs {
  const next = sanitizeControllerPrefs(prefs);
  try {
    storage?.setItem(key, JSON.stringify(next));
    notifyPreferencesChanged();
  } catch {
    /* the preference is session-only when storage is unavailable */
  }
  return next;
}

export const AUTO_PROFILE_ID = "auto";

/* --------------------------- sound and haptics (#198) ---------------------- */

/** Haptics only when the toggle, the strength and the profile all allow it. */
export function hapticsActive(
  prefs: Pick<BigPictureControllerPrefs, "haptics" | "hapticsStrength">,
  profile: Pick<ControllerProfile, "vibration"> | null | undefined,
): boolean {
  return prefs.haptics && prefs.hapticsStrength !== "off" && profile?.vibration !== false;
}

/** Off / Standard / Strong, translated. */
export function hapticsStrengthLabel(strength: HapticsStrength): string {
  switch (strength) {
    case "off":
      return t("Off");
    case "strong":
      return t("Strong");
    case "standard":
      return t("Standard");
  }
}

/** Cycles Off → Standard → Strong. Choosing a level turns the toggle on. */
export function cycleHapticsStrength(current: HapticsStrength, delta: 1 | -1): HapticsStrength {
  const order: readonly HapticsStrength[] = ["off", "standard", "strong"];
  const index = order.indexOf(current);
  const next = ((index + delta) % order.length + order.length) % order.length;
  return order[next] ?? "standard";
}

export interface ProfileOption {
  id: string;
  label: string;
  /** Secondary line: the profile's own name. */
  detail: string;
  kind: "auto" | "account" | "game" | "preset";
  profile: ControllerProfile;
}

/**
 * The profiles a player can switch to without leaving Big Picture: the
 * automatic resolution (account, then per-game override), the saved account
 * profile, every saved per-game override, and the four built-in presets. The
 * presets are listed even before the query lands, so the overlay is usable
 * offline and on a cold start.
 */
export function profileOptions(
  data: ControllerProfilesResponse | undefined,
  fallback: ControllerProfile,
): ProfileOption[] {
  const options: ProfileOption[] = [
    { id: AUTO_PROFILE_ID, label: t("Automatic"), detail: fallback.name, kind: "auto", profile: fallback },
  ];
  if (data?.global) {
    options.push({
      id: "account",
      label: t("Account"),
      detail: data.global.profile.name,
      kind: "account",
      profile: data.global.profile,
    });
  }
  for (const entry of data?.games ?? []) {
    options.push({
      id: `game:${entry.gameId}`,
      label: entry.gameTitle ?? t("This game"),
      detail: entry.profile.name,
      kind: "game",
      profile: entry.profile,
    });
  }
  const presets = data?.presets?.length
    ? data.presets
    : CONTROLLER_PRESETS.map((id) => ({ id, label: presetProfile(id).name, profile: presetProfile(id) }));
  for (const preset of presets) {
    options.push({
      id: `preset:${preset.id}`,
      label: preset.label,
      detail: t("Preset"),
      kind: "preset",
      profile: preset.profile,
    });
  }
  return options;
}

/** The selected option, or the automatic one when the stored id is gone. */
export function resolveProfileChoice(
  options: readonly ProfileOption[],
  profileId: string | null,
  fallback: ControllerProfile,
): ProfileOption {
  return (
    options.find((option) => option.id === profileId) ?? {
      id: AUTO_PROFILE_ID,
      label: t("Automatic"),
      detail: fallback.name,
      kind: "auto",
      profile: fallback,
    }
  );
}

/** One technical line for the profile list: deadzone, curve, triggers, invert. */
export function profileSummary(profile: ControllerProfile): string {
  const parts = [
    `${t("Deadzone")} ${profile.deadzone.toFixed(2)}`,
    `${t("Curve")} ${profile.curve.toFixed(2)}`,
    `${t("Triggers")} ${profile.triggerThreshold.toFixed(2)}`,
  ];
  if (profile.invertX) parts.push(t("Invert X"));
  if (profile.invertY) parts.push(t("Invert Y"));
  return parts.join(" · ");
}
