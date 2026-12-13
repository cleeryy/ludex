import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Keyboard } from "lucide-react";
import { api } from "@/lib/api";
import type { NotificationPrefs } from "@/lib/types";
import { errorMessage } from "@/lib/http";
import { isNative } from "@/lib/native";
import { supportsCustomTitleBar } from "@/lib/window-chrome";
import { formatDate } from "@/lib/format";
import { openOnboarding, restoreGettingStarted } from "@/lib/onboarding";
import { openShortcutsHelp } from "@/lib/ui-events";
import { t } from "@/lib/i18n";
import { useAuth, useIsAdmin } from "@/state/auth";
import { useToast } from "@/state/toasts";
import { Button, Field, Input, Switch, Textarea } from "@/components/ui/controls";
import { AppearancePanel } from "@/components/settings/appearance-panel";
import { ControllerPanel } from "@/components/settings/controller-panel";
import { ControllerManager } from "@/components/settings/controller-manager";
import { ControllerDiagnostics } from "@/components/settings/controller-diagnostics";
import { OverlayPanel } from "@/components/settings/overlay-panel";
import { AdminDiagnosticsPanel, DiagnosticsPrivacyPanel } from "@/components/settings/diagnostics-panel";
import { RomEmulatorsPanel } from "@/components/settings/rom-emulators";
import { SettingsGroup, SettingsSwitchRow } from "@/components/settings/settings-section";
import { ConsoleShellPanel } from "@/components/settings/console-shell-panel";
import { AvatarPanel } from "@/components/settings/avatar-panel";
import { PreferencesSyncPanel } from "@/components/settings/preferences-sync";
import { SecurityBody } from "@/components/settings/security-panel";
import { StartupPanel } from "@/components/settings/startup-panel";
import type { DesktopSettingsController } from "@/components/settings/use-desktop-settings";
import { GettingStartedCard } from "@/components/onboarding/getting-started";
import { qk } from "@/lib/query-keys";

/** Account: who you are, the password, and the page other members can see. */
export function AccountBody() {
  const { user, refreshUser } = useAuth();
  const { push } = useToast();
  const queryClient = useQueryClient();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const profileQuery = useQuery({ queryKey: qk.myProfile, queryFn: () => api.myProfile() });
  const [publicProfile, setPublicProfile] = useState(false);
  const [presenceEnabled, setPresenceEnabled] = useState(false);
  const [friendsActivity, setFriendsActivity] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  const prefsQuery = useQuery({ queryKey: qk.notificationPrefs, queryFn: () => api.notificationPrefs() });
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);

  useEffect(() => {
    if (!profileQuery.data) return;
    setPublicProfile(profileQuery.data.publicProfile);
    setPresenceEnabled(profileQuery.data.presenceEnabled);
    setFriendsActivity(profileQuery.data.friendsActivity);
    setDisplayName(profileQuery.data.displayName ?? "");
    setBio(profileQuery.data.bio ?? "");
  }, [profileQuery.data]);

  useEffect(() => {
    if (prefsQuery.data) setPrefs(prefsQuery.data);
  }, [prefsQuery.data]);

  const updatePrefs = async (patch: Partial<NotificationPrefs>) => {
    if (prefs) setPrefs({ ...prefs, ...patch });
    try {
      setPrefs(await api.updateNotificationPrefs(patch));
    } catch (cause) {
      push({ title: t("Could not save notification preferences"), description: errorMessage(cause), tone: "danger" });
      await prefsQuery.refetch();
    }
  };

  const changePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (newPassword.length < 8) return setError(t("Use at least eight characters for the new password."));
    if (newPassword !== confirm) return setError(t("The two passwords do not match."));
    setBusy(true);
    try {
      await api.changePassword({ currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setConfirm("");
      push({ title: t("Password changed"), tone: "success" });
      await refreshUser();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const saveProfile = async () => {
    setSavingProfile(true);
    try {
      await api.updateProfile({
        publicProfile,
        presenceEnabled,
        friendsActivity,
        displayName: displayName.trim() || null,
        bio: bio.trim() || null,
      });
      await queryClient.invalidateQueries({ queryKey: qk.myProfile });
      await queryClient.invalidateQueries({ queryKey: qk.community.users });
      await queryClient.invalidateQueries({ queryKey: qk.community.feed });
      push({ title: t("Community profile saved"), tone: "success" });
    } catch (cause) {
      push({ title: t("Could not save the profile"), description: errorMessage(cause), tone: "danger" });
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div className="border-t border-line pt-5">
      <dl>
        {[
          [t("Username"), user?.username ?? "—"],
          [t("Email"), user?.email ?? t("Not set")],
          [t("Role"), user ? (user.role === "admin" ? t("Administrator") : user.role === "editor" ? t("Editor") : t("Member")) : "—"],
          [t("Member since"), user ? formatDate(user.createdAt) : "—"],
        ].map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-4 border-b border-line py-2.5">
            <dt className="text-label text-ink-3">{label}</dt>
            <dd className="text-body text-ink">{value}</dd>
          </div>
        ))}
      </dl>

      <PreferencesSyncPanel />

      <p className="mt-4 text-label text-ink-3">
        <Link to="/pair" className="underline-offset-4 hover:text-ink hover:underline">
          {t("Pair a console")}
        </Link>
      </p>

      <AvatarPanel displayName={profileQuery.data?.displayName ?? user?.username ?? ""} />

      <SettingsGroup title={t("Password")} description={t("Eight characters or more.")}>
        <form onSubmit={changePassword} className="flex max-w-[420px] flex-col gap-4">
          <Field label={t("Current password")} htmlFor="current-password">
            <Input
              id="current-password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              required
            />
          </Field>
          <Field label={t("New password")} htmlFor="new-password">
            <Input
              id="new-password"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              required
            />
          </Field>
          <Field label={t("Confirm new password")} htmlFor="confirm-password">
            <Input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              required
            />
          </Field>
          {error && (
            <p role="alert" className="border-l-2 border-danger pl-3 text-body text-danger">
              {error}
            </p>
          )}
          <div>
            <Button type="submit" variant="default" loading={busy}>
              {t("Change password")}
            </Button>
          </div>
        </form>
      </SettingsGroup>

      <SettingsGroup
        title={t("Community profile")}
        description={t("Opt in to a public page. Private accounts never appear in the feed or the member list.")}
        actions={
          publicProfile ? (
            <Link
              to={`/community/u/${user?.id ?? ""}`}
              className="text-label text-ink-3 underline-offset-4 hover:text-ink hover:underline"
            >
              {t("View public page")}
            </Link>
          ) : undefined
        }
      >
        {profileQuery.isPending ? (
          <p className="text-body text-ink-3">{t("Loading your profile…")}</p>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="flex flex-col gap-4">
              <div className="flex items-start justify-between gap-6 border-b border-line pb-4">
                <div>
                  <p className="text-body font-medium text-ink">{t("Public profile")}</p>
                  <p className="mt-1 max-w-[46ch] text-meta leading-relaxed text-ink-3">
                    {t("Your display name, bio, library, public collections and activity become visible to other accounts. Playtime totals and private collections stay private.")}
                  </p>
                </div>
                <Switch checked={publicProfile} onCheckedChange={setPublicProfile} label={t("Public profile")} />
              </div>
              <SettingsSwitchRow
                title={t("Share presence with friends")}
                description={t("Friends you accept can see whether you are online or in game, and when you were last seen. Rows go stale after two minutes. Nobody else sees this.")}
                checked={presenceEnabled}
                onCheckedChange={setPresenceEnabled}
              />
              <SettingsSwitchRow
                title={t("Share activity with friends")}
                description={t("Friends see your play sessions, completions and achievement unlocks in their friends feed and can get notifications. Independent from the public profile.")}
                checked={friendsActivity}
                onCheckedChange={setFriendsActivity}
              />
              <Field label={t("Display name")} htmlFor="display-name" hint={t("Shown instead of your login name. Optional.")}>
                <Input
                  id="display-name"
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  placeholder={user?.username ?? t("Mara")}
                  maxLength={64}
                />
              </Field>
            </div>
            <div className="flex flex-col gap-4">
              <Field label={t("Bio")} htmlFor="profile-bio" hint={t("A sentence or two. Optional.")}>
                <Textarea
                  id="profile-bio"
                  value={bio}
                  onChange={(event) => setBio(event.target.value)}
                  placeholder={t("Puzzle games and long nights.")}
                  rows={4}
                  maxLength={500}
                  className="min-h-[110px]"
                />
              </Field>
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="default" loading={savingProfile} onClick={() => void saveProfile()}>
                  {t("Save profile")}
                </Button>
                <span className="text-meta text-ink-3">
                  {publicProfile ? t("Your page is listed in Community.") : t("Your page is visible to you only.")}
                </span>
              </div>
            </div>
          </div>
        )}
      </SettingsGroup>

      <SettingsGroup
        title={t("Notifications")}
        description={t("In-app notifications. Each kind can be muted without losing friend requests or the friends list itself.")}
      >
        {prefs ? (
          <div>
            <SettingsSwitchRow
              title={t("Friend requests")}
              description={t("Someone sent you a friend request. The request still appears on the Friends page when this is off.")}
              checked={prefs.friendRequests}
              onCheckedChange={(checked) => void updatePrefs({ friendRequests: checked })}
            />
            <SettingsSwitchRow
              title={t("Accepted requests")}
              description={t("Someone accepted a request you sent.")}
              checked={prefs.friendAccepted}
              onCheckedChange={(checked) => void updatePrefs({ friendAccepted: checked })}
            />
            <SettingsSwitchRow
              title={t("Friends' achievements")}
              description={t("Notify me when a friend unlocks an achievement. Off by default; the friend must also share activity.")}
              checked={prefs.friendAchievements}
              onCheckedChange={(checked) => void updatePrefs({ friendAchievements: checked })}
            />
            <SettingsSwitchRow
              title={t("Collection shares")}
              description={t("Notify me when a friend publishes a collection.")}
              checked={prefs.collectionShares}
              onCheckedChange={(checked) => void updatePrefs({ collectionShares: checked })}
            />
          </div>
        ) : (
          <p className="text-body text-ink-3">{t("Loading notification preferences…")}</p>
        )}
      </SettingsGroup>

      {/* #166: second factor and session management live with the account. */}
      <SecurityBody />
    </div>
  );
}

/** Appearance: theme, accent, and the desktop window that hosts it. */
export function AppearanceBody({ desktop }: { desktop: DesktopSettingsController }) {
  const titleBar = isNative() && supportsCustomTitleBar();
  return (
    <div className="border-t border-line pt-5">
      <AppearancePanel />
      {isNative() && desktop.draft && (
        <>
          <SettingsGroup
            title={t("Window")}
            description={t("Desktop window chrome. Applies immediately, no restart.")}
          >
            {titleBar && (
              <SettingsSwitchRow
                title={t("Use the native title bar")}
                description={t("Draw the system title bar instead of Ludex's own. Applies immediately, no restart. Turn it on for Windows Snap Layouts, screen readers or remote desktop.")}
                checked={desktop.draft.nativeTitleBar}
                onCheckedChange={(next) => void desktop.applyNativeTitleBar(next)}
              />
            )}
            <SettingsSwitchRow
              title={t("Close to tray")}
              description={t("Closing the window keeps Ludex running in the system tray so downloads continue. Quit from the tray menu.")}
              checked={desktop.draft.closeToTray}
              onCheckedChange={(closeToTray) => desktop.update({ closeToTray })}
            />
          </SettingsGroup>
          {/* #393: the OS login entry and the tray-only start. */}
          <StartupPanel desktop={desktop} />
        </>
      )}
    </div>
  );
}

/** Profiles: the controller mapping and the emulators this device launches. */
export function ProfilesBody({ desktop }: { desktop: DesktopSettingsController }) {
  return (
    <div className="border-t border-line pt-6">
      <SettingsGroup
        title={t("Controllers")}
        description={t("Deadzone, sensitivity, remapping and vibration apply in the library and Console mode.")}
      >
        <ControllerManager />
        <ControllerDiagnostics />
        <ControllerPanel />
      </SettingsGroup>
      <OverlayPanel />
      {desktop.available && (
        <SettingsGroup
          title={t("Emulators")}
          description={t("Local commands used to launch ROMs. Ludex never bundles an emulator binary.")}
        >
          <RomEmulatorsPanel />
        </SettingsGroup>
      )}
    </div>
  );
}

/** Help and about: onboarding, shortcuts, privacy and the build you are running. */
export function HelpBody() {
  const { setup } = useAuth();
  const admin = useIsAdmin();
  return (
    <div className="border-t border-line pt-5">
      <SettingsGroup
        title={t("Onboarding")}
        description={t("Replay the first-run tour or finish the recommended setup steps.")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="default"
              size="sm"
              onClick={() => {
                restoreGettingStarted();
                openOnboarding({ restart: true });
              }}
            >
              {t("Replay the tour")}
            </Button>
            <Button variant="ghost" size="sm" icon={<Keyboard className="size-3.5" />} onClick={openShortcutsHelp}>
              {t("Keyboard shortcuts")}
            </Button>
          </div>
        }
      >
        <GettingStartedCard />
        <p className="mt-3 text-meta text-ink-3">
          {t("Starts again at the first step. Your settings and library are untouched.")}
        </p>
      </SettingsGroup>

      <SettingsGroup title={t("About this app")}>
        <dl>
          {[
            [t("Version"), `v${setup?.version ?? "0.1.0"}`],
            [t("Server"), setup?.serverName ?? "Ludex"],
          ].map(([label, value]) => (
            <div key={label} className="flex items-baseline justify-between gap-4 border-b border-line py-2.5">
              <dt className="text-label text-ink-3">{label}</dt>
              <dd className="num text-label text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      </SettingsGroup>

      <ConsoleShellPanel />

      <SettingsGroup
        title={t("Privacy and diagnostics")}
        description={t("Anonymous crash reports are opt-in. Nothing is uploaded without consent, and you can read the exact payload before sending.")}
      >
        <DiagnosticsPrivacyPanel />
      </SettingsGroup>

      {admin && (
        <SettingsGroup
          title={t("Sent reports on this server")}
          description={t("Administrators can review anonymous reports, see version and error distributions, and delete them.")}
        >
          <AdminDiagnosticsPanel />
        </SettingsGroup>
      )}
    </div>
  );
}
