import { isNative } from "@/lib/native";
import { t } from "@/lib/i18n";
import {
  SettingsGroup,
  SettingsSwitchRow,
} from "@/components/settings/settings-section";
import type { DesktopSettingsController } from "@/components/settings/use-desktop-settings";

/**
 * Startup (#393): the operating-system login entry and the tray-only start.
 *
 * Both switches apply on their own, so the group lives in Appearance next to
 * the window controls instead of behind a save bar. The desktop writes the
 * entry (LaunchAgent, XDG autostart, current-user Run key); the browser shell
 * has no OS entry to touch and renders nothing. `docs/STARTUP.md` lists what is
 * written per platform.
 */
export function StartupPanel({ desktop }: { desktop: DesktopSettingsController }) {
  const draft = desktop.draft;
  if (!isNative() || !draft) return null;
  const launchAtLogin = draft.launchAtLogin ?? false;

  return (
    <SettingsGroup
      title={t("Startup")}
      description={t("Applies to this computer. Ludex writes one entry for your user account; nothing runs before you sign in.")}
    >
      <SettingsSwitchRow
        title={t("Launch at login")}
        description={t("Start Ludex when you sign in to this computer. Off by default.")}
        checked={launchAtLogin}
        onCheckedChange={(next) => void desktop.applyLaunchAtLogin(next)}
      />
      <SettingsSwitchRow
        title={t("Start minimized to tray")}
        description={
          launchAtLogin
            ? t("A login start stays in the tray instead of opening the window. Opening Ludex yourself always shows the window.")
            : t("Turn on “Launch at login” to use this. Opening Ludex yourself always shows the window.")
        }
        checked={draft.startMinimized ?? false}
        disabled={!launchAtLogin}
        onCheckedChange={(next) => void desktop.applyStartMinimized(next)}
      />
    </SettingsGroup>
  );
}
