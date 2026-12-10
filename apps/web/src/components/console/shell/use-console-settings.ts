import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { localeMeta, selectableLocales, t } from "@/lib/i18n";
import { uiSound } from "@/lib/ui-sound";
import { clampVolume, stepVolume, type CueId } from "@/lib/ui-sound-specs";
import { useAuth } from "@/state/auth";
import { useI18n } from "@/lib/i18n";
import type { SettingsRow } from "@/components/big-picture/settings-app";
import { hapticsStrengthLabel, type BigPictureControllerPrefs } from "@/components/big-picture/controller";
import { layoutLabel } from "@/components/big-picture/labels";
import { wrapIndex, type SettingsSectionId } from "@/components/big-picture/system-zones";
import { MOTION_MODES, type MotionMode } from "@/lib/motion-preference";
import { BIG_PICTURE_LAYOUTS, type BigPictureLayout } from "@/components/big-picture/layout";
import {
  KNOB_VALUES,
  cycleChoice,
  resetConsoleRoom,
  withConsoleRoom,
  type ConsoleRoomSettings,
} from "@/theme/console-room";
import type { ControllerProfile, LocalSettings } from "@/lib/types";
import { BUILTIN_THEMES } from "@/theme/registry";
import type { BuiltinThemeId, ThemeSelection } from "@/theme/types";
import type { ConsoleAudioModel } from "@/components/console/shell/use-console-audio";
import { installBridge, installsAvailable } from "@/lib/install";
import { qk } from "@/lib/query-keys";
import { useConsoleDisplay, type UiScale, type Underscan } from "@/components/console/shell/use-console-display";
import { activateSettingsRow, adjustSettingsRow } from "@/components/console/settings/settings-actions";
import { buildSettingsRows, type SettingsContext } from "@/components/console/settings/settings-model";

/**
 * The Console settings app's model (M5.2).
 *
 * Eight sections, one row per control, no Apply: every change lands immediately
 * and is read back by the shell. The rows live in `settings/settings-model`, the
 * verbs in `settings/settings-actions`; this hook only wires state, queries and
 * the input cue.
 */
export interface ConsoleSettingsInput {
  section: SettingsSectionId;
  layout: BigPictureLayout;
  setLayout: (layout: BigPictureLayout) => void;
  markLayoutTouched: () => void;
  room: ConsoleRoomSettings;
  setRoom: (room: ConsoleRoomSettings) => void;
  /** The app-wide motion budget, shared with the desktop shell (M1.1). */
  motion: MotionMode;
  setMotion: (mode: MotionMode) => void;
  /** A validation-ready artwork accent, or null when the cover has none. */
  artworkAccent: string | null;
  theme: ThemeSelection;
  resolved: "dark" | "light";
  setTheme: (theme: ThemeSelection) => void;
  prefs: BigPictureControllerPrefs;
  updatePrefs: (patch: Partial<BigPictureControllerPrefs>) => void;
  deviceOnly: boolean;
  setDeviceOnly: (value: boolean) => void;
  padConnected: boolean;
  padFamilyName: string;
  hapticsActive: boolean;
  activeProfile: ControllerProfile;
  emit: (cue: CueId | null) => void;
  pulse: (cue: CueId) => void;
  /** Opens the controller profile sheet, owned by the shell. */
  openProfiles: () => void;
  /** Output device and volume (#289); the OSD lives in the shell. */
  audio: ConsoleAudioModel;
  hiddenCount: number;
  clearHidden: () => void;
  rescan: () => void;
  /** Display settings, applied by the shell on the console root. */
  display: ReturnType<typeof useConsoleDisplay>;
}

export interface ConsoleSettingsModel {
  rows: SettingsRow[];
  activate: (index: number) => void;
  adjust: (index: number, delta: -1 | 1) => void;
  /** The code of the account/device language, for the shell's own header. */
  localeLabel: string;
  /** Auto / Compatible, for the System About block. */
  graphicsMode: "auto" | "compatible";
  /** The saved desktop settings, for the About panel. */
  desktop: LocalSettings | null;
  desktopAvailable: boolean;
}

export function useConsoleSettings(input: ConsoleSettingsInput): ConsoleSettingsModel {
  const { user, updateLocale } = useAuth();
  const { locale, deviceOverride, setLocale, clearDeviceOverride } = useI18n();
  const queryClient = useQueryClient();
  const {
    section,
    layout,
    setLayout,
    markLayoutTouched,
    room,
    setRoom,
    motion,
    setMotion,
    artworkAccent,
    theme,
    resolved,
    setTheme,
    prefs,
    updatePrefs,
    deviceOnly,
    setDeviceOnly,
    padConnected,
    padFamilyName,
    hapticsActive,
    activeProfile,
    emit,
    pulse,
    openProfiles,
    audio,
    hiddenCount,
    clearHidden,
    rescan,
    display,
  } = input;

  const desktopAvailable = installsAvailable();
  const desktopQuery = useQuery({
    queryKey: qk.desktopSettings,
    queryFn: () => installBridge.settings(),
    enabled: desktopAvailable,
    staleTime: 30_000,
  });
  const desktop = desktopQuery.data ?? null;

  const saveDesktop = (patch: Partial<LocalSettings>) => {
    if (!desktopAvailable) return;
    const next = { ...(desktop ?? ({} as LocalSettings)), ...patch };
    queryClient.setQueryData(qk.desktopSettings, next);
    void installBridge
      .saveSettings(next)
      .then((saved) => {
        if (saved) queryClient.setQueryData(qk.desktopSettings, saved);
      })
      .catch(() => {
        void queryClient.invalidateQueries({ queryKey: qk.desktopSettings });
      });
  };

  const localeChoices = useMemo(() => selectableLocales(), []);

  const cycleLocale = async (delta: -1 | 1) => {
    const current = Math.max(0, localeChoices.findIndex((entry) => entry.code === locale));
    const next = localeChoices[wrapIndex(current, delta, localeChoices.length)];
    if (!next) return;
    try {
      if (!user || deviceOnly) await setLocale(next.code);
      else await updateLocale(next.code);
    } catch {
      /* the shell keeps the current language and says nothing new */
    }
  };

  const applyAccountDefault = async () => {
    try {
      await clearDeviceOverride();
      setDeviceOnly(false);
    } catch {
      /* the device override stays; nothing else changes */
    }
  };

  const themeChoices: readonly ("system" | BuiltinThemeId)[] = [
    "system",
    ...BUILTIN_THEMES.map((entry) => entry.id),
  ];
  const currentThemeId: "system" | BuiltinThemeId =
    theme === "system"
      ? "system"
      : typeof theme === "string" && BUILTIN_THEMES.some((entry) => entry.id === theme)
        ? (theme as BuiltinThemeId)
        : resolved === "dark"
          ? "speranza"
          : "bauhaus";
  const cycleTheme = (delta: -1 | 1) => {
    const idx = Math.max(0, themeChoices.indexOf(currentThemeId));
    const next = themeChoices[wrapIndex(idx, delta, themeChoices.length)] ?? "system";
    setTheme(next);
  };
  const activeBuiltin = BUILTIN_THEMES.find((entry) => entry.id === currentThemeId);
  const themeLabel =
    currentThemeId === "system" ? t("Follow the system") : (activeBuiltin?.label ?? t("Dark"));

  const soundVolume = clampVolume(prefs.sound.volume);
  const soundOn = room.sound !== "off";
  const cycleSound = (delta: -1 | 1) => {
    const next = cycleChoice(KNOB_VALUES.sound, room.sound, delta);
    uiSound.setPrefs({ enabled: next !== "off", volume: soundVolume });
    setRoom({ ...room, sound: next });
  };
  const stepSoundVolume = (delta: -1 | 1) => {
    const next = { ...prefs.sound, volume: stepVolume(prefs.sound.volume, delta) };
    uiSound.setPrefs({ ...next, enabled: soundOn });
    updatePrefs({ sound: next });
  };

  const cycleLayout = (delta: -1 | 1) => {
    const next =
      BIG_PICTURE_LAYOUTS[
        wrapIndex(BIG_PICTURE_LAYOUTS.indexOf(layout), delta, BIG_PICTURE_LAYOUTS.length)
      ];
    if (!next || next === layout) return;
    setLayout(next);
    markLayoutTouched();
  };

  const cycleUiScale = (delta: -1 | 1) =>
    display.setUiScale(
      (["compact", "standard", "large"] as readonly UiScale[])[
        wrapIndex(
          (["compact", "standard", "large"] as readonly UiScale[]).indexOf(display.display.uiScale),
          delta,
          3,
        )
      ] ?? "standard",
    );
  const cycleUnderscan = (delta: -1 | 1) =>
    display.setUnderscan(
      (["standard", "wide", "max"] as readonly Underscan[])[
        wrapIndex(
          (["standard", "wide", "max"] as readonly Underscan[]).indexOf(display.display.underscan),
          delta,
          3,
        )
      ] ?? "standard",
    );
  const cycleMotion = (delta: -1 | 1) => setMotion(cycleChoice(MOTION_MODES, motion, delta));

  const ctx: SettingsContext = {
    localeLabel: localeMeta(locale).label,
    deviceOnly,
    hasDeviceOverride: Boolean(deviceOverride),
    cycleLocale: (delta) => void cycleLocale(delta),
    setDeviceOnly,
    applyAccountDefault: () => void applyAccountDefault(),
    uiScale: display.display.uiScale,
    underscan: display.display.underscan,
    cycleUiScale,
    cycleUnderscan,
    motion,
    cycleMotion,
    themeLabel,
    cycleTheme,
    room,
    setRoom: (next) =>
      setRoom(next.room !== room.room ? withConsoleRoom(next, next.room) : next),
    resetRoom: () => setRoom(resetConsoleRoom(room)),
    artworkAccent,
    audio,
    soundOn,
    soundVolume,
    cycleSound,
    stepSoundVolume,
    testSound: () => uiSound.play("confirm"),
    layout,
    cycleLayout,
    hiddenCount,
    clearHidden,
    rescan,
    desktopAvailable,
    desktop,
    saveDesktop,
    padConnected,
    padFamilyName,
    activeProfile,
    hapticsActive,
    pulse,
    openProfiles,
  };

  const rows = useMemo(() => buildSettingsRows(section, ctx), [section, ctx]);

  const activate = (index: number) => {
    const row = rows[index];
    if (!row) return;
    if (row.disabled) {
      // #229: a disabled row still answers the press, with the dry chrome click
      // instead of silence — dead controls are how a console feels broken.
      emit("click");
      return;
    }
    if (row.id !== "profile" && row.id !== "audio-test" && row.id !== "haptics-test") {
      emit("confirm");
    }
    activateSettingsRow(row.id, ctx);
  };

  const adjust = (index: number, delta: -1 | 1) => {
    const row = rows[index];
    if (!row) return;
    if (row.disabled) {
      emit("click");
      return;
    }
    if (row.kind === "choice") emit("move");
    adjustSettingsRow(row.id, ctx, delta);
  };

  return {
    rows,
    activate,
    adjust,
    localeLabel: localeMeta(locale).label,
    graphicsMode: desktop?.graphicsMode ?? "auto",
    desktop,
    desktopAvailable,
  };
}

/** Re-exported for the shell's About block: the labels it prints stay one source. */
export { layoutLabel, hapticsStrengthLabel, resetConsoleRoom };
export type { SettingsRow };
