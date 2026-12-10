import { t } from "@/lib/i18n";
import type { SettingsRow } from "@/components/big-picture/settings-app";
import {
  consoleAccentLabel,
  consoleCornersLabel,
  consoleDensityLabel,
  consoleMotionLabel,
  consoleRoomLabel,
  consoleWallLabel,
} from "@/components/big-picture/labels";
import { hapticsStrengthLabel } from "@/components/big-picture/controller";
import { BIG_PICTURE_LAYOUTS, type BigPictureLayout } from "@/components/big-picture/layout";
import { MOTION_MODES, type MotionMode } from "@/lib/motion-preference";
import type { ControllerProfile, DownloadPolicy, LocalSettings } from "@/lib/types";
import type { CueId } from "@/lib/ui-sound-specs";
import type { ConsoleAudioModel } from "@/components/console/shell/use-console-audio";
import { KNOB_VALUES, cycleChoice, type ConsoleRoomSettings } from "@/theme/console-room";
import type { SettingsSectionId } from "@/components/big-picture/system-zones";
import { buildSystemRows } from "./settings-model-system";
import {
  UI_SCALES,
  UNDERSCANS,
  uiScaleLabel,
  underscanLabel,
  type UiScale,
  type Underscan,
} from "@/components/console/shell/use-console-display";

/**
 * The Console Settings rows (M5.2), kept out of the hook so the controller and
 * the render share one table. Plain player words only: no "room", no "knobs",
 * no material vocabulary. Every value sits next to its label.
 */
export interface SettingsContext {
  localeLabel: string;
  deviceOnly: boolean;
  hasDeviceOverride: boolean;
  cycleLocale: (delta: -1 | 1) => void;
  setDeviceOnly: (value: boolean) => void;
  applyAccountDefault: () => void;

  uiScale: UiScale;
  underscan: Underscan;
  cycleUiScale: (delta: -1 | 1) => void;
  cycleUnderscan: (delta: -1 | 1) => void;
  motion: MotionMode;
  cycleMotion: (delta: -1 | 1) => void;
  themeLabel: string;
  cycleTheme: (delta: -1 | 1) => void;
  room: ConsoleRoomSettings;
  setRoom: (room: ConsoleRoomSettings) => void;
  resetRoom: () => void;
  artworkAccent: string | null;

  audio: ConsoleAudioModel;
  soundOn: boolean;
  soundVolume: number;
  cycleSound: (delta: -1 | 1) => void;
  stepSoundVolume: (delta: -1 | 1) => void;
  testSound: () => void;

  layout: BigPictureLayout;
  cycleLayout: (delta: -1 | 1) => void;

  hiddenCount: number;
  clearHidden: () => void;
  rescan: () => void;

  desktopAvailable: boolean;
  desktop: LocalSettings | null;
  saveDesktop: (patch: Partial<LocalSettings>) => void;

  padConnected: boolean;
  padFamilyName: string;
  activeProfile: ControllerProfile;
  hapticsActive: boolean;
  pulse: (cue: CueId) => void;
  openProfiles: () => void;
}


export function buildSettingsRows(section: SettingsSectionId, ctx: SettingsContext): SettingsRow[] {
  if (section === "general") {
    const rows: SettingsRow[] = [
      {
        id: "language",
        label: t("Language"),
        detail: t("Applies to your account on every device. A device override stays on this device."),
        value: ctx.localeLabel,
        kind: "choice",
      },
      {
        id: "device-only",
        label: t("Only this device"),
        detail: t("Changes apply immediately."),
        value: ctx.deviceOnly ? t("On") : t("Off"),
        kind: "toggle",
      },
    ];
    if (ctx.hasDeviceOverride) {
      rows.push({
        id: "account-default",
        label: t("Use account default"),
        detail: t("Applies to your account on every device. A device override stays on this device."),
        value: t("Select"),
        kind: "action",
      });
    }
    return rows;
  }

  if (section === "display") {
    const accentNote =
      ctx.room.accent === "artwork"
        ? ctx.artworkAccent
          ? t("Read from the selected cover.")
          : t("No artwork to read; the theme accent is used.")
        : t("The highlight colour for the ring and the controls.");
    return [
      {
        id: "display-scale",
        label: t("UI scale"),
        detail: t("Grows or shrinks the console on this screen."),
        value: uiScaleLabel(ctx.uiScale),
        kind: "choice",
      },
      {
        id: "display-underscan",
        label: t("Safe area"),
        detail: t("Widens the margin a TV may crop."),
        value: underscanLabel(ctx.underscan),
        kind: "choice",
      },
      {
        id: "motion",
        label: t("Motion"),
        detail: t("Full keeps every transition, Calm shortens them, Off removes them."),
        value: consoleMotionLabel(ctx.motion),
        kind: "choice",
      },
      {
        id: "theme",
        label: t("Theme"),
        detail: t("Applies to this browser; language is saved to your account."),
        value: ctx.themeLabel,
        kind: "choice",
      },
      {
        id: "look-style",
        label: t("Style"),
        detail: t("Sets the background, corners, spacing and cues together."),
        value: consoleRoomLabel(ctx.room.room),
        kind: "choice",
      },
      {
        id: "look-background",
        label: t("Background"),
        detail: t("What shows behind the console."),
        value: consoleWallLabel(ctx.room.wall),
        kind: "choice",
      },
      {
        id: "look-accent",
        label: t("Accent"),
        detail: accentNote,
        value: consoleAccentLabel(ctx.room.accent),
        kind: "choice",
      },
      {
        id: "look-corners",
        label: t("Corners"),
        detail: t("How round the corners are."),
        value: consoleCornersLabel(ctx.room.corners),
        kind: "choice",
      },
      {
        id: "look-spacing",
        label: t("Spacing"),
        detail: t("How much room each item gets."),
        value: consoleDensityLabel(ctx.room.density),
        kind: "choice",
      },
      {
        id: "look-reset",
        label: t("Reset display"),
        detail: t("Back to the style's own background, corners, spacing and cues."),
        value: t("Reset"),
        kind: "action",
      },
    ];
  }

  if (section === "audio") {
    const unsupported = t("Audio routing needs PipeWire or PulseAudio (pactl) on this Linux desktop.");
    return [
      {
        id: "audio-device",
        label: t("Output device"),
        detail: ctx.audio.supported
          ? t("Every game without its own device, and the console, play here.")
          : unsupported,
        value: ctx.audio.selectedLabel,
        kind: "choice",
        disabled: !ctx.audio.supported || ctx.audio.busy,
        reason: unsupported,
      },
      {
        id: "audio-volume",
        label: t("Volume"),
        detail: t("Steps by 5 %. The OSD shows the level the sound server reports."),
        value: ctx.audio.muted ? t("Muted") : `${ctx.audio.volume}%`,
        kind: "choice",
        disabled: !ctx.audio.supported,
        reason: unsupported,
      },
      {
        id: "audio-mute",
        label: t("Mute"),
        detail: t("Silences the selected output until you unmute it."),
        value: ctx.audio.muted ? t("On") : t("Off"),
        kind: "toggle",
        disabled: !ctx.audio.supported,
        reason: unsupported,
      },
      {
        id: "ui-sounds",
        label: t("Interface sounds"),
        detail: t("Short cues for movement, confirmations and launches. Silent while a game runs."),
        value: ctx.soundOn ? t("On") : t("Off"),
        kind: "toggle",
      },
      {
        id: "ui-volume",
        label: t("Interface volume"),
        detail: t("Applies to this device. 0 % is silent even when the cues are on."),
        value: `${Math.round(ctx.soundVolume * 100)}%`,
        kind: "choice",
      },
      {
        id: "audio-test",
        label: t("Test device"),
        detail: t("Plays a short tone on the selected output."),
        value: t("Play"),
        kind: "action",
        disabled: !ctx.audio.supported,
        reason: unsupported,
      },
    ];
  }

  if (section === "controllers") {
    return [
      {
        id: "profile",
        label: t("Controller profile"),
        detail: ctx.padConnected
          ? `${ctx.padFamilyName} · ${ctx.activeProfile.name}`
          : t("No controller detected."),
        value: ctx.activeProfile.name,
        kind: "action",
      },
      {
        id: "vibration",
        label: t("Vibration"),
        detail: t("Switch the pad setup and vibration."),
        value: ctx.room.haptics !== "off" ? t("On") : t("Off"),
        kind: "toggle",
      },
      {
        id: "haptics-strength",
        label: t("Haptics strength"),
        detail: t("Standard or strong rumble on this device. Off silences the pad."),
        value: hapticsStrengthLabel(ctx.room.haptics),
        kind: "choice",
      },
      {
        id: "haptics-test",
        label: t("Test pulse"),
        detail: t("Rumbles once on the connected controller."),
        value: t("Play"),
        kind: "action",
        disabled: !ctx.hapticsActive || !ctx.padConnected,
        reason: ctx.padConnected ? t("Haptics are off.") : t("No controller detected."),
      },
    ];
  }

  return buildSystemRows(section, ctx);
}

const POLICY_ORDER: readonly DownloadPolicy[] = ["automatic", "stream", "classic"];

export const SETTINGS_ROW_IDS = [
  "language",
  "device-only",
  "account-default",
  "display-scale",
  "display-underscan",
  "motion",
  "theme",
  "look-style",
  "look-background",
  "look-accent",
  "look-corners",
  "look-spacing",
  "look-reset",
  "audio-device",
  "audio-volume",
  "audio-mute",
  "ui-sounds",
  "ui-volume",
  "audio-test",
  "profile",
  "vibration",
  "haptics-strength",
  "haptics-test",
  "hidden-games",
  "rescan",
  "layout",
  "download-policy",
  "keep-archives",
  "download-concurrency",
  "graphics-mode",
] as const;

export { POLICY_ORDER };

export function nextLayout(layout: BigPictureLayout, delta: -1 | 1): BigPictureLayout {
  return (
    BIG_PICTURE_LAYOUTS[
      (BIG_PICTURE_LAYOUTS.indexOf(layout) + delta + BIG_PICTURE_LAYOUTS.length) %
        BIG_PICTURE_LAYOUTS.length
    ] ?? layout
  );
}

export function nextChoice<T extends string>(
  values: readonly T[],
  current: T,
  delta: -1 | 1,
): T {
  return cycleChoice(values, current, delta);
}

export { MOTION_MODES, KNOB_VALUES, UI_SCALES, UNDERSCANS };
