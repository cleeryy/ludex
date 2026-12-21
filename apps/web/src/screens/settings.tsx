import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { installsAvailable } from "@/lib/install";
import { isNative } from "@/lib/native";
import { t } from "@/lib/i18n";
import {
  availableSettingsSections,
  resolveSettingsSection,
  settingsSectionPath,
  type SettingsSectionId,
} from "@/lib/settings-sections";
import { setAdvancedTiersUnlocked, useAdvancedTiersUnlocked } from "@/lib/settings-tiers";
import { useAuth } from "@/state/auth";
import { PageHeader } from "@/components/page";
import { Button } from "@/components/ui/controls";
import { LanguagePanel } from "@/components/settings/language-panel";
import { SettingsNav } from "@/components/settings/settings-nav";
import { SettingsSection } from "@/components/settings/settings-section";
import {
  AccountBody,
  AppearanceBody,
  HelpBody,
  ProfilesBody,
} from "@/components/settings/sections-account";
import {
  CompatibilityBody,
  DownloadsBody,
  HostBody,
  IntegrationsBody,
  SavesBody,
  StorageBody,
  StreamingBody,
  UpdatesBody,
} from "@/components/settings/sections-device";
import { useDesktopSettings } from "@/components/settings/use-desktop-settings";
import { AppLockPanel } from "@/components/settings/app-lock-panel";
import { ConsoleSessionPanel } from "@/components/settings/console-session-panel";
import { settingsSectionDescription, settingsSectionLabel } from "@/components/settings/settings-copy";

/**
 * Settings (#174): one page, one category at a time.
 *
 * The category is a URL (`?section=`), the nav is a list of links, and the
 * heading takes focus when a link or a deep link chose the category — so
 * onboarding, dialogs and errors can point at `?section=streaming` instead of
 * dumping the user at the top of a thirteen-section scroll.
 */
export function SettingsScreen() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const desktop = useDesktopSettings();

  const native = isNative();
  const unlocked = useAdvancedTiersUnlocked();
  const sections = useMemo(
    () => availableSettingsSections({ desktop: installsAvailable(), native }),
    [native],
  );
  const requested = resolveSettingsSection(params.get("section"), location.hash);
  const section = sections.find((entry) => entry.id === requested) ?? sections[0];
  const [focusToken, setFocusToken] = useState(() =>
    params.get("section") || location.hash ? 1 : 0,
  );

  // Normalise the address bar: a legacy `#help`, an unknown category or a
  // category this surface cannot show all land on the section actually drawn.
  // The pathname guard matters while the page is exiting a route transition
  // (M1.2): the outgoing screen still subscribes to the router, and without it
  // this effect would drag the new route back to /settings.
  useEffect(() => {
    if (location.pathname !== "/settings") return;
    if (params.get("section") !== section.id) {
      navigate(settingsSectionPath(section.id), { replace: true });
    }
  }, [location.key, location.pathname, navigate, params, section.id]);

  const selectSection = useCallback(() => setFocusToken((token) => token + 1), []);

  const body = (id: SettingsSectionId) => {
    switch (id) {
      case "account":
        return <AccountBody />;
      case "app-lock":
        return <AppLockPanel />;
      case "appearance":
        return <AppearanceBody desktop={desktop} />;
      case "language":
        return (
          <div className="border-t border-line pt-5">
            <LanguagePanel />
          </div>
        );
      case "storage":
        return <StorageBody desktop={desktop} />;
      case "downloads":
        return <DownloadsBody desktop={desktop} />;
      case "saves":
        return <SavesBody desktop={desktop} />;
      case "streaming":
        return <StreamingBody desktop={desktop} />;
      case "console":
        return <ConsoleSessionPanel />;
      case "compatibility":
        return <CompatibilityBody desktop={desktop} />;
      case "host":
        return <HostBody desktop={desktop} />;
      case "integrations":
        return <IntegrationsBody desktop={desktop} />;
      case "profiles":
        return <ProfilesBody desktop={desktop} />;
      case "updates":
        return <UpdatesBody desktop={desktop} />;
      case "help":
        return <HelpBody />;
    }
  };

  return (
    <div className="page page-in">
      <PageHeader
        title={t("Settings")}
        meta={
          user ? (
            <span className="num">
              {t("Signed in as")} {user.username}
            </span>
          ) : undefined
        }
        description={t("Everything that applies to this account, this browser and this device.")}
      />

      <div className="mx-auto mt-8 flex w-full max-w-[1240px] flex-col gap-8 lg:flex-row lg:items-start lg:gap-12">
        <SettingsNav sections={sections} active={section.id} onSelect={selectSection} />
        <div className="min-w-0 flex-1">
          <SettingsSection
            id={section.id}
            title={settingsSectionLabel(section.id)}
            description={settingsSectionDescription(section.id)}
            heading={section.id === "language" || section.id === "compatibility" ? "panel" : "section"}
            focusToken={focusToken}
          >
            {section.tier === "advanced" && !unlocked && (
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-[var(--r-md)] border border-line bg-surface px-4 py-3">
                <p className="max-w-[60ch] text-label leading-relaxed text-ink-2">
                  {t("This is an advanced section. Turn on Power-user mode to keep it visible in the sidebar.")}
                </p>
                <Button variant="default" size="sm" onClick={() => setAdvancedTiersUnlocked(true)}>
                  {t("Enable power-user mode")}
                </Button>
              </div>
            )}
            {body(section.id)}
          </SettingsSection>
        </div>
      </div>
    </div>
  );
}
