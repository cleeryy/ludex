import { t } from "@/lib/i18n";
import { uiSound } from "@/lib/ui-sound";
import { stepVolume } from "@/lib/ui-sound-specs";
import { KNOB_VALUES, MOTION_MODES, POLICY_ORDER, nextChoice, type SettingsContext } from "./settings-model";
import { UI_SCALES, UNDERSCANS, cycleValue } from "@/components/console/shell/use-console-display";
import type { LocalSettings } from "@/lib/types";

/**
 * What a Settings row does on A and on Left/Right (M5.2). Kept out of the hook
 * so the row table and its verbs stay independent; every change lands on the
 * frame of the press, there is no Apply.
 */

function save(ctx: SettingsContext, patch: Partial<LocalSettings>) {
  if (!ctx.desktopAvailable) return;
  ctx.saveDesktop(patch);
}

export function activateSettingsRow(id: string, ctx: SettingsContext): void {
  switch (id) {
    case "language":
      ctx.cycleLocale(1);
      return;
    case "device-only":
      ctx.setDeviceOnly(!ctx.deviceOnly);
      return;
    case "account-default":
      ctx.applyAccountDefault();
      return;
    case "display-scale":
      ctx.cycleUiScale(1);
      return;
    case "display-underscan":
      ctx.cycleUnderscan(1);
      return;
    case "motion":
      ctx.cycleMotion(1);
      return;
    case "theme":
      ctx.cycleTheme(1);
      return;
    case "look-style":
      ctx.setRoom({ ...ctx.room, room: nextChoice(KNOB_VALUES.room, ctx.room.room, 1) });
      return;
    case "look-background":
      ctx.setRoom({ ...ctx.room, wall: nextChoice(KNOB_VALUES.wall, ctx.room.wall, 1) });
      return;
    case "look-accent":
      ctx.setRoom({ ...ctx.room, accent: nextChoice(KNOB_VALUES.accent, ctx.room.accent, 1) });
      return;
    case "look-corners":
      ctx.setRoom({ ...ctx.room, corners: nextChoice(KNOB_VALUES.corners, ctx.room.corners, 1) });
      return;
    case "look-spacing":
      ctx.setRoom({ ...ctx.room, density: nextChoice(KNOB_VALUES.density, ctx.room.density, 1) });
      return;
    case "look-reset":
      ctx.resetRoom();
      return;
    case "audio-device":
      ctx.audio.cycleDevice(1);
      return;
    case "audio-volume":
      ctx.audio.step(1);
      return;
    case "audio-mute":
      ctx.audio.toggleMute();
      return;
    case "ui-sounds":
      ctx.cycleSound(1);
      return;
    case "ui-volume":
      ctx.stepSoundVolume(1);
      return;
    case "audio-test":
      ctx.audio.test();
      return;
    case "profile":
      ctx.openProfiles();
      return;
    case "vibration":
      ctx.setRoom({ ...ctx.room, haptics: ctx.room.haptics === "off" ? "standard" : "off" });
      return;
    case "haptics-strength":
      ctx.setRoom({ ...ctx.room, haptics: nextChoice(KNOB_VALUES.haptics, ctx.room.haptics, 1) });
      return;
    case "haptics-test":
      ctx.pulse("confirm");
      return;
    case "hidden-games":
      ctx.clearHidden();
      return;
    case "rescan":
      ctx.rescan();
      return;
    case "layout":
      ctx.cycleLayout(1);
      return;
    case "download-policy": {
      const next = nextChoice(POLICY_ORDER, ctx.desktop?.downloadPolicy ?? "automatic", 1);
      save(ctx, { downloadPolicy: next });
      return;
    }
    case "keep-archives":
      save(ctx, { keepArchives: !ctx.desktop?.keepArchives });
      return;
    case "download-concurrency": {
      const current = ctx.desktop?.downloadConcurrency ?? 2;
      save(ctx, { downloadConcurrency: current >= 6 ? 1 : current + 1 });
      return;
    }
    case "graphics-mode": {
      const next = ctx.desktop?.graphicsMode === "compatible" ? "auto" : "compatible";
      save(ctx, { graphicsMode: next });
      return;
    }
    default:
      return;
  }
}

export function adjustSettingsRow(id: string, ctx: SettingsContext, delta: -1 | 1): void {
  switch (id) {
    case "language":
      ctx.cycleLocale(delta);
      return;
    case "display-scale":
      ctx.cycleUiScale(delta);
      return;
    case "display-underscan":
      ctx.cycleUnderscan(delta);
      return;
    case "motion":
      ctx.cycleMotion(delta);
      return;
    case "theme":
      ctx.cycleTheme(delta);
      return;
    case "look-style":
      ctx.setRoom({ ...ctx.room, room: nextChoice(KNOB_VALUES.room, ctx.room.room, delta) });
      return;
    case "look-background":
      ctx.setRoom({ ...ctx.room, wall: nextChoice(KNOB_VALUES.wall, ctx.room.wall, delta) });
      return;
    case "look-accent":
      ctx.setRoom({ ...ctx.room, accent: nextChoice(KNOB_VALUES.accent, ctx.room.accent, delta) });
      return;
    case "look-corners":
      ctx.setRoom({ ...ctx.room, corners: nextChoice(KNOB_VALUES.corners, ctx.room.corners, delta) });
      return;
    case "look-spacing":
      ctx.setRoom({ ...ctx.room, density: nextChoice(KNOB_VALUES.density, ctx.room.density, delta) });
      return;
    case "audio-device":
      ctx.audio.cycleDevice(delta);
      return;
    case "audio-volume":
      ctx.audio.step(delta);
      return;
    case "ui-volume":
      ctx.stepSoundVolume(delta);
      return;
    case "haptics-strength":
      ctx.setRoom({ ...ctx.room, haptics: nextChoice(KNOB_VALUES.haptics, ctx.room.haptics, delta) });
      return;
    case "layout":
      ctx.cycleLayout(delta);
      return;
    case "download-policy": {
      const next = nextChoice(POLICY_ORDER, ctx.desktop?.downloadPolicy ?? "automatic", delta);
      save(ctx, { downloadPolicy: next });
      return;
    }
    case "download-concurrency": {
      const current = ctx.desktop?.downloadConcurrency ?? 2;
      const next = Math.max(1, Math.min(6, current + delta));
      save(ctx, { downloadConcurrency: next });
      return;
    }
    case "graphics-mode": {
      const next = ctx.desktop?.graphicsMode === "compatible" ? "auto" : "compatible";
      save(ctx, { graphicsMode: next });
      return;
    }
    default:
      return;
  }
}

/** Sound helpers live here so the hook stays a wiring layer. */
export function cycleSound(ctx: SettingsContext, delta: -1 | 1) {
  const next = nextChoice(KNOB_VALUES.sound, ctx.room.sound, delta);
  uiSound.setPrefs({ enabled: next !== "off", volume: ctx.soundVolume });
  ctx.setRoom({ ...ctx.room, sound: next });
}

export function stepInterfaceVolume(ctx: SettingsContext, delta: -1 | 1) {
  const volume = stepVolume(ctx.soundVolume, delta);
  uiSound.setPrefs({ enabled: ctx.soundOn, volume });
  ctx.stepSoundVolume(delta);
}

export const SETTINGS_SECTION_IDS = ["general", "display", "audio", "controllers", "library", "home", "downloads", "system"] as const;

export const UI_SCALE_ORDER = UI_SCALES;
export const UNDERSCAN_ORDER = UNDERSCANS;
export const MOTION_ORDER = MOTION_MODES;
export const cycleDisplayValue = cycleValue;
export const settingsLabel = t;
