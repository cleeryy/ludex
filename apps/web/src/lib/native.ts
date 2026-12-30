import { t } from "@/lib/i18n";
import { ALL_LAUNCHER_IDS } from "@/lib/launchers";
import type { QueueMove } from "@/lib/install-queue";
import type { SaveCandidateGroup, SaveCandidateOverview } from "@/lib/save-discovery";
import type {
  AdapterReport,
  AdoptInstallArgs,
  AdoptPreview,
  AudioNotice,
  AudioSinks,
  AudioVolumeState,
  CloudSavePolicy,
  CloudSaveRestoreOutcome,
  CloudSaveStatus,
  CloudSaveStrategy,
  CloudSyncToggleResponse,
  SaveConflictPolicy,
  CommonFieldPreview,
  CommonFieldTarget,
  CommonFieldsReport,
  CompatRulesReport,
  CompatRulesStatus,
  CompatScan,
  ConfigBackupRecord,
  ConfigDocument,
  ConfigEditInput,
  ConfigSyncInput,
  ConfigSyncPrefs,
  ConfigWriteReport,
  ConsoleSessionEntryPlan,
  ConsoleSessionPlan,
  ConsoleSessionStatus,
  ConsoleStatus,
  ControllerInventory,
  DeleteAdoptedPreview,
  DiagnosticsPreview,
  DiagnosticsSendOutcome,
  DiagnosticsStatus,
  DiskUsage,
  FirewallPlan,
  FirewallReport,
  ForceCloseGameResult,
  GameConfigListing,
  GameControllers,
  GameExecutables,
  GameLaunchResult,
  GamePlaytime,
  GameSession,
  GameUpdate,
  GameVaultAdoptEntry,
  GameVaultAdoptReport,
  GameVaultRootProposal,
  GameVaultScan,
  HostInstallOutcome,
  HostInstallPlan,
  HostReport,
  InstallGameArgs,
  InstallHealth,
  InstallJob,
  InstallResumeMode,
  InstallSpaceTotal,
  InhibitStatus,
  InstalledGame,
  InstallerPlan,
  InstallerReport,
  LauncherId,
  LauncherImportEntry,
  LauncherImportReport,
  LauncherPreview,
  LaunchBundleInfo,
  LaunchLogEntry,
  LaunchOptions,
  LocalSaveRestoreOutcome,
  LaunchRecoveryNotice,
  LaunchPlanFailed,
  LaunchPlanProgress,
  LaunchPlanView,
  LocalSettings,
  LocationStatus,
  ManifestProgress,
  ManifestReport,
  ManifestStatus,
  ManifestUpdate,
  MoveProgress,
  PresenceStatus,
  MoonlightStatus,
  OidcLoginPage,
  OidcLoginPoll,
  OidcLoginStart,
  OverlayGameState,
  OverlayOpenResult,
  OverlaySettingsPatch,
  OverlayStatus,
  PortableBundleEstimate,
  PortableBundleInfo,
  PortableProgress,
  PrefixInfo,
  ProfileExport,
  ProfileProposal,
  ProtonDbRating,
  RecompBuildResult,
  RecompCheckResult,
  RecompOutputEvent,
  RecompStartEvent,
  RecompToolStatus,
  RemotePlayCleanup,
  RemotePlayPortPlan,
  RemotePlayReport,
  RemotePlayStatus,
  RemotePlayVerification,
  RepackRunReport,
  RepairProgress,
  RepairReport,
  ResumeGameResult,
  RomCommandValidation,
  RomEmulator,
  RomLaunchResult,
  RomSettings,
  RuntimeApplyReport,
  RuntimeCatalog,
  RuntimeDiagnosis,
  RuntimeImportReport,
  RuntimeProgress,
  RuntimeRemovalReport,
  SavePruneReport,
  SaveRestorePoint,
  SaveRestorePointsView,
  ServerList,
  ServerTest,
  ShaderPrepProgress,
  ShaderPrepView,
  SteamImportReport,
  SteamPreview,
  StorageSuggestions,
  StreamConfigApply,
  StreamConfigPlan,
  StreamConfigRevert,
  StreamHostReport,
  StreamLaunch,
  StreamPairingOutcome,
  StreamSelfTestReport,
  StreamTarget,
  SunshineGrant,
  SunshinePreview,
  SunshineReport,
  SunshineStatus,
  UpdateInstalled,
  UpdateProgress,
  UpdateStatus,
  VerifyProgress,
  VerifyReport,
  VirtualPadAvailability,
  WinetricksReport,
} from "@/lib/types";

/**
 * Native bridge. Everything is a no-op or a friendly rejection in a browser;
 * in Tauri the same functions call the Rust commands from docs/CONTRACT.md.
 */

export const isNative = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in (window as unknown as Record<string, unknown>);

export function nativeUnavailable(): Error {
  return new Error(t("That needs the Ludex desktop app. The browser build can browse and download."));
}

/**
 * The window policy resolved by Rust (#269). The web reads this instead of
 * inferring fullscreen from `console_mode` plus `isFullscreen()` (#233).
 */
export interface WindowPolicy {
  decorations: boolean;
  fullscreen: boolean;
  tray: boolean;
  closeAction: "hideToTray" | "close" | "closeOverlay";
  overlayHost: "inApp" | "window" | "disabled";
}

/**
 * Whether this machine can suspend, and why not (#269). `backend` is the OS
 * call behind the action; `reason` is the sentence the Power row shows.
 */
export interface SleepCapability {
  available: boolean;
  backend: string | null;
  reason: string | null;
}

/**
 * Runtime graphics facts, read by the desktop process itself (`?perf=1`).
 *
 * Every field is best effort: a missing file, a missing `gsettings` or an
 * unreadable `/sys` entry arrives as `null`. The web overlay never infers a
 * value it did not receive.
 */
export interface RuntimeGraphicsEnv {
  dmabufRenderer: string | null;
  compositingMode: string | null;
  sessionType: string | null;
  waylandDisplay: string | null;
  gtkTheme: string | null;
}

export interface RuntimeGraphicsGpu {
  vendorId: string;
  vendor: string;
  driver: string;
}

export interface RuntimeGraphicsWebkit {
  /** Path found in `/proc/self/maps`. */
  library: string;
  /** File name of the mapped library, e.g. `libwebkit2gtk-4.1.so.0.21.10`. */
  soname: string;
  /** ABI tail (`21.10`), not the WebKitGTK package version. */
  version: string;
}

export interface RuntimeGraphicsGtk {
  settingsIniPath: string | null;
  animationsIni: boolean | null;
  animationsGsettings: string | null;
}

export interface RuntimeGraphicsInfo {
  platform: string;
  env: RuntimeGraphicsEnv;
  gpu: RuntimeGraphicsGpu | null;
  webkit: RuntimeGraphicsWebkit | null;
  gtk: RuntimeGraphicsGtk;
}

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isNative()) throw nativeUnavailable();
  const { invoke: call } = await import("@tauri-apps/api/core");
  try {
    return await call<T>(command, args);
  } catch (error) {
    // #171: failed commands are recorded locally (redacted in Rust) so the
    // user can attach one to an opt-in report. Never uploaded here.
    if (command !== "diagnostics_record_error") {
      const summary = rejectionSummary(error);
      void call("diagnostics_record_error", {
        kind: commandKind(command),
        summary: `${command}: ${summary}`,
        command,
        stack: error instanceof Error ? error.stack ?? null : null,
      }).catch(() => {});
    }
    throw error;
  }
}

/** Message of a command rejection: string, Error or serialized error object. */
function rejectionSummary(error: unknown): string {
  if (typeof error === "string" && error.trim()) return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object") {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return "Command failed";
}

/** Classifies a failed Tauri command for the local report. */
function commandKind(command: string): string {
  if (/^(install_game|run_installer|run_repack_installer|move_install|update_game|check_game_updates)/.test(command)) return "install";
  if (/^(launch_game|launch_rom_game|stop_game)/.test(command)) return "launch";
  if (/^(check_for_updates|install_update|update_status)/.test(command)) return "update";
  return "command";
}

/**
 * One file picker through the dialog plugin the desktop already ships
 * (`tauri-plugin-dialog`, permission `dialog:default`). Calling the plugin
 * command directly keeps `@tauri-apps/plugin-dialog` out of the web bundle;
 * a cancelled or unavailable dialog resolves to null, and every caller keeps
 * a typed path as the fallback.
 */
async function pickFile(options: {
  title: string;
  filters?: { name: string; extensions: string[] }[];
  defaultPath?: string | null;
}): Promise<string | null> {
  if (!isNative()) return null;
  const { invoke: call } = await import("@tauri-apps/api/core");
  try {
    const picked = await call<string | string[] | null>("plugin:dialog|open", {
      options: {
        title: options.title,
        directory: false,
        multiple: false,
        filters: options.filters ?? [],
        defaultPath: options.defaultPath ?? null,
      },
    });
    if (typeof picked === "string") return picked;
    return Array.isArray(picked) ? (picked[0] ?? null) : null;
  } catch {
    // The caller always offers the path field; a missing dialog is not a wall.
    return null;
  }
}

export const native = {
  available: isNative,

  async getSettings(): Promise<LocalSettings | null> {
    if (!isNative()) return null;
    return invoke<LocalSettings>("get_settings");
  },

  async saveSettings(settings: LocalSettings): Promise<LocalSettings | null> {
    if (!isNative()) return null;
    return invoke<LocalSettings>("save_settings", { settings });
  },

  /**
   * Persist the current webview session on the desktop side.
   *
   * The web UI signs in through the server and keeps the JWT in its own token
   * store; the native cloud-save sync reads the profile secret instead. Every
   * sign-in or token refresh calls this so the two copies cannot drift apart
   * (a stale native token made the sync answer 401 while the page worked).
   */
  async persistSession(serverUrl: string, token: string): Promise<LocalSettings | null> {
    if (!isNative()) return null;
    return invoke<LocalSettings>("persist_session", { serverUrl, token });
  },

  /**
   * Sign out on the desktop side: drop `settings.token` and the active
   * profile's secret, keep the profile row, and clear queued automatic uploads
   * so the retry worker cannot send anything with the old session.
   */
  async clearSession(): Promise<LocalSettings | null> {
    if (!isNative()) return null;
    return invoke<LocalSettings>("clear_session");
  },

  /**
   * Persist only the launcher source selection (#155). `save_settings` merges
   * partial payloads onto the current settings, so the rest of the form is
   * untouched and no other tab's edit is dropped.
   */
  async saveLauncherSources(sources: LauncherId[]): Promise<LocalSettings | null> {
    if (!isNative()) return null;
    return invoke<LocalSettings>("save_settings", { settings: { launcherSources: sources } });
  },

  /**
   * Show the native title bar (`true`) or Ludex's own (`false`). Applies to the
   * live window and is persisted immediately (#111); a no-op on macOS, which
   * always keeps the native traffic lights.
   */
  async setNativeTitleBar(enabled: boolean): Promise<LocalSettings | null> {
    if (!isNative()) return null;
    return invoke<LocalSettings>("set_native_title_bar", { enabled });
  },

  /**
   * Write or remove the OS login entry (#393). Runs the platform call and
   * persists the flag only when it succeeded, so a refused entry (a read-only
   * XDG autostart folder, a locked registry) leaves the switch off. Desktop
   * only: a browser returns `null` and never touches the OS.
   */
  async setLaunchAtLogin(enabled: boolean): Promise<LocalSettings | null> {
    if (!isNative()) return null;
    return invoke<LocalSettings>("set_launch_at_login", { enabled });
  },

  /**
   * Persist only "start minimized to tray" (#393). The flag is read on the next
   * login start; `save_settings` merges partial payloads, so the rest of the
   * form is untouched.
   */
  async saveStartMinimized(enabled: boolean): Promise<LocalSettings | null> {
    if (!isNative()) return null;
    return invoke<LocalSettings>("save_settings", { settings: { startMinimized: enabled } });
  },

  async pickFolder(title?: string): Promise<string | null> {
    if (!isNative()) return null;
    return invoke<string | null>("pick_folder", { title });
  },

  /**
   * Cached Ludusavi save-path manifest (#153): version, dates, source and
   * whether automatic downloads are on. Local only.
   */
  async ludusaviManifestStatus(): Promise<ManifestStatus> {
    return invoke<ManifestStatus>("ludusavi_manifest_status");
  },

  /** Download or refresh the save database now, ignoring the 24 h throttle (#153). */
  async updateLudusaviManifest(): Promise<ManifestUpdate> {
    return invoke<ManifestUpdate>("update_ludusavi_manifest");
  },

  /** Delete the cached save database; detection falls back to manual paths (#153). */
  async removeLudusaviManifest(): Promise<ManifestStatus> {
    return invoke<ManifestStatus>("remove_ludusavi_manifest");
  },

  /**
   * Every persisted save-location candidate (#146). Reads the local index, so
   * opening Settings never scans the disk.
   */
  async listSaveCandidates(): Promise<SaveCandidateOverview> {
    return invoke<SaveCandidateOverview>("list_save_candidates");
  },

  /** Run the OS/engine registry for every installed game (#146). */
  async scanSaveCandidates(): Promise<SaveCandidateOverview> {
    return invoke<SaveCandidateOverview>("scan_save_candidates");
  },

  /**
   * Confirm a candidate as a save path (#146). `editedPath` corrects a wrong
   * guess before saving; the original candidate is then dismissed.
   */
  async confirmSaveCandidate(
    gameId: number,
    path: string,
    editedPath?: string | null,
  ): Promise<SaveCandidateGroup> {
    return invoke<SaveCandidateGroup>("confirm_save_candidate", {
      gameId,
      path,
      editedPath: editedPath ?? null,
    });
  },

  /** Dismiss a candidate so a later scan does not resurface it (#146). */
  async ignoreSaveCandidate(gameId: number, path: string): Promise<SaveCandidateGroup> {
    return invoke<SaveCandidateGroup>("ignore_save_candidate", { gameId, path });
  },

  async startLocalServer(): Promise<{ url: string; token: string }> {
    return invoke<{ url: string; token: string }>("local_server_start");
  },

  async stopLocalServer(): Promise<void> {
    if (!isNative()) return;
    await invoke<null>("local_server_stop");
  },

  async localServerStatus(): Promise<{ running: boolean; url: string | null }> {
    if (!isNative()) return { running: false, url: null };
    return invoke<{ running: boolean; url: string | null }>("local_server_status");
  },

  /* emulator registry (#52) */
  async getRomSettings(): Promise<RomSettings> {
    return invoke<RomSettings>("get_rom_settings");
  },

  async saveRomEmulator(emulator: RomEmulator): Promise<RomSettings["registry"]> {
    return invoke<RomSettings["registry"]>("save_rom_emulator", { emulator });
  },

  async deleteRomEmulator(id: string): Promise<RomSettings["registry"]> {
    return invoke<RomSettings["registry"]>("delete_rom_emulator", { id });
  },

  async setRomDefault(platform: string, emulatorId: string | null): Promise<RomSettings["registry"]> {
    return invoke<RomSettings["registry"]>("set_rom_default", { platform, emulatorId });
  },

  async validateRomCommand(command: string): Promise<RomCommandValidation> {
    return invoke<RomCommandValidation>("validate_rom_command", { command });
  },

  async launchRomGame(args: {
    gameId: number;
    platform: string;
    romPath: string;
    emulatorId?: string | null;
  }): Promise<RomLaunchResult> {
    return invoke<RomLaunchResult>("launch_rom_game", args);
  },

  async stopRomGame(sessionId: string): Promise<void> {
    await invoke<null>("stop_rom_game", { sessionId });
  },

  /* ------------------- native port build flow (#393) --------------------- */

  /**
   * Where the entry's builder resolves: the configured `recompToolPaths`
   * override, then the catalog's `toolchain.detect` names on PATH.
   */
  async recompToolStatus(entryId: string): Promise<RecompToolStatus> {
    return invoke<RecompToolStatus>("recomp_tool_status", { entryId });
  },

  /** Run the catalog's check command against a local dump. */
  async recompCheck(entryId: string, dumpPath: string): Promise<RecompCheckResult> {
    return invoke<RecompCheckResult>("recomp_check", { entryId, dumpPath });
  },

  /**
   * Run the catalog's build command. `outDir` may be relative to
   * `{appData}/recomp/<entry-id>/`; the result reports the absolute folder.
   */
  async recompBuild(entryId: string, dumpPath: string, outDir: string): Promise<RecompBuildResult> {
    return invoke<RecompBuildResult>("recomp_build", { entryId, dumpPath, outDir });
  },

  /** Ask a running check/build to stop. False when nothing is running. */
  async recompCancel(entryId: string): Promise<boolean> {
    if (!isNative()) return false;
    try {
      return await invoke<boolean>("recomp_cancel", { entryId });
    } catch {
      return false;
    }
  },

  /** Record the produced binary as this game's install; the desktop validates it. */
  async recompRegister(gameId: number, outDir: string, executable: string): Promise<InstalledGame> {
    return invoke<InstalledGame>("recomp_register", { gameId, outDir, executable });
  },

  /** Persist a builder binary or folder for one catalog entry. */
  async saveRecompToolPath(entryId: string, path: string): Promise<LocalSettings | null> {
    if (!isNative()) return null;
    return invoke<LocalSettings>("save_settings", {
      settings: { recompToolPaths: { [entryId]: path } },
    });
  },

  /** Pick the dump; `extensions` comes from the entry platform. */
  async pickRecompDump(extensions: string[]): Promise<string | null> {
    return pickFile({
      title: t("Choose the dump to build from"),
      filters: [{ name: t("Dump"), extensions }],
    });
  },

  /** Pick the builder executable when it is not on PATH. */
  async pickRecompBuilder(): Promise<string | null> {
    return pickFile({ title: t("Choose the builder executable") });
  },

  /** Pick the produced binary, starting in the build folder. */
  async pickRecompExecutable(outDir: string): Promise<string | null> {
    return pickFile({ title: t("Choose the produced executable"), defaultPath: outDir });
  },

  /** Follow `recomp://start`: the exact argv, before the builder spawns. */
  onRecompStart(handler: (event: RecompStartEvent) => void): Promise<() => void> {
    return listen<RecompStartEvent>("recomp://start", handler);
  },

  /** Follow `recomp://output`: one line of check/build output. */
  onRecompOutput(handler: (event: RecompOutputEvent) => void): Promise<() => void> {
    return listen<RecompOutputEvent>("recomp://output", handler);
  },

  async installGame(args: InstallGameArgs): Promise<InstallJob> {
    return invoke<InstallJob>("install_game", { ...args });
  },

  /**
   * Claim phone-queued installs and mirror their progress (#167). Safe to call
   * on a timer; returns an empty result outside Tauri or when the server is
   * unreachable.
   */
  async remoteInstallsSync(): Promise<{ claimed: string[]; skipped: number; error: string | null }> {
    if (!isNative()) return { claimed: [], skipped: 0, error: null };
    try {
      return await invoke<{ claimed: string[]; skipped: number; error: string | null }>("remote_installs_sync");
    } catch (cause) {
      return { claimed: [], skipped: 0, error: String(cause) };
    }
  },

  async listInstallJobs(): Promise<InstallJob[]> {
    if (!isNative()) return [];
    try {
      return await invoke<InstallJob[]>("list_install_jobs");
    } catch {
      return [];
    }
  },

  async cancelInstall(jobId: string): Promise<void> {
    if (!isNative()) return;
    await invoke<null>("cancel_install", { jobId });
  },

  /** Remove one terminal job from Downloads history (#100); files are kept. */
  async deleteInstallJob(jobId: string): Promise<void> {
    if (!isNative()) throw nativeUnavailable();
    await invoke<null>("delete_install_job", { jobId });
  },

  /** Remove every terminal job from Downloads history (#100); returns rows removed. */
  async clearFinishedInstallJobs(): Promise<number> {
    if (!isNative()) return 0;
    return invoke<number>("clear_finished_install_jobs");
  },

  async pauseInstall(jobId: string): Promise<InstallJob> {
    return invoke<InstallJob>("pause_install", { jobId });
  },

  /**
   * Continue a paused/failed/interrupted job, always with the same job id
   * (#205/#208). `mode` only switches the transport: `download` is the
   * explicit "retry as download", `stream` the explicit "restart stream".
   */
  async resumeInstall(jobId: string, mode?: InstallResumeMode | null): Promise<InstallJob> {
    return invoke<InstallJob>("resume_install", { jobId, mode: mode ?? null });
  },

  /** Skip the retry backoff of a waiting download (#212); same job/offset. */
  async retryInstallNow(jobId: string): Promise<InstallJob> {
    return invoke<InstallJob>("retry_install_now", { jobId });
  },

  /** Report OS reachability so download retries park while offline (#212). */
  async setDownloadNetworkState(online: boolean): Promise<void> {
    if (!isNative()) return;
    try {
      await invoke<null>("set_download_network_state", { online });
    } catch {
      /* an older desktop simply keeps retrying */
    }
  },

  /**
   * Move a waiting install in the queue (#202). `position` is the 0-based place
   * inside the waiting queue and is only used by the `position` action.
   * Resolves with the new queue order; a running or finished job is refused.
   */
  async reorderInstallJob(
    jobId: string,
    action: QueueMove,
    position?: number | null,
  ): Promise<InstallJob[]> {
    return invoke<InstallJob[]>("reorder_install_job", {
      jobId,
      action,
      position: position ?? null,
    });
  },

  async getInstallJob(jobId: string): Promise<InstallJob> {
    return invoke<InstallJob>("get_install_job", { jobId });
  },

  /**
   * Re-evaluate a job parked on `waitingForSpace` (#222). The desktop also
   * re-checks by itself when another install releases its reservation; this is
   * the explicit "Check again" action.
   */
  async checkInstallSpace(jobId: string): Promise<InstallJob> {
    return invoke<InstallJob>("check_install_space", { jobId });
  },

  /** Reserved bytes per volume by the active installs (#222). */
  async installSpaceLedger(): Promise<InstallSpaceTotal[]> {
    if (!isNative()) return [];
    try {
      return await invoke<InstallSpaceTotal[]>("install_space_ledger");
    } catch {
      return [];
    }
  },

  async listRecentGames(limit?: number): Promise<InstalledGame[]> {
    if (!isNative()) return [];
    try {
      return await invoke<InstalledGame[]>("list_recent_games", { limit });
    } catch {
      return [];
    }
  },

  async getGamePlaytime(gameId: number, days?: number, sessions?: number): Promise<GamePlaytime | null> {
    if (!isNative()) return null;
    try {
      return await invoke<GamePlaytime>("get_game_playtime", { gameId, days, sessions });
    } catch {
      return null;
    }
  },

  async checkGameUpdates(): Promise<GameUpdate[]> {
    if (!isNative()) return [];
    try {
      return await invoke<GameUpdate[]>("check_game_updates");
    } catch {
      return [];
    }
  },

  async updateGame(gameId: number): Promise<InstallJob> {
    return invoke<InstallJob>("update_game", { gameId });
  },

  async checkForUpdates(manual = true): Promise<UpdateStatus> {
    return invoke<UpdateStatus>("check_for_updates", { manual });
  },

  async installUpdate(): Promise<UpdateStatus> {
    return invoke<UpdateStatus>("install_update");
  },

  /** Current updater state without a network check (#163). */
  async updateStatus(): Promise<UpdateStatus | null> {
    if (!isNative()) return null;
    try {
      return await invoke<UpdateStatus>("update_status");
    } catch {
      return null;
    }
  },

  /**
   * Installed-binary self-check (#186): running exe/version/build commit,
   * other copies in the usual install roots, and a pending update that was
   * installed but is not running. Best effort: null in the browser or when the
   * command fails.
   */
  async installHealth(): Promise<InstallHealth | null> {
    if (!isNative()) return null;
    try {
      return await invoke<InstallHealth>("update_install_health");
    } catch {
      return null;
    }
  },

  /** Clear a stored update mismatch after the user acted on it (#186). */
  async dismissUpdateMismatch(): Promise<InstallHealth | null> {
    if (!isNative()) return null;
    try {
      return await invoke<InstallHealth>("dismiss_update_mismatch");
    } catch {
      return null;
    }
  },

  /** Persist the channel and re-check on it (#163). */
  async setUpdateChannel(channel: UpdateStatus["channel"]): Promise<UpdateStatus> {
    return invoke<UpdateStatus>("set_update_channel", { channel });
  },

  /**
   * Persist (or clear with null) the skipped version (#163).
   */
  async setUpdateSkip(version: string | null): Promise<UpdateStatus> {
    return invoke<UpdateStatus>("set_update_skip", { version });
  },

  /**
   * Ask the desktop for an OS notification about a new build (#213).
   *
   * The web app decides whether a notice is due (preference, skip, dedupe,
   * reminder window); the desktop still refuses while a game or console
   * session runs and when the window is already in front. Clicking the
   * notification focuses Ludex and opens the update center. Best effort:
   * `false` when the platform has no notification support or the permission
   * was denied.
   */
  async notifyUpdateAvailable(payload: {
    version: string;
    title: string;
    body: string;
    /** `available` (default) or `installed`; only the first is deduped. */
    kind?: "available" | "installed";
  }): Promise<boolean> {
    if (!isNative()) return false;
    try {
      return await invoke<boolean>("notify_update_available", payload);
    } catch {
      return false;
    }
  },

  async restartApp(): Promise<void> {
    if (!isNative()) return;
    await invoke<null>("restart_app");
  },

  /**
   * Quit the whole app from the console shell (#196/#269). Installs are
   * resumable, so the desktop does not block on them; the exit handler clears
   * the resume markers and stops the embedded server.
   */
  async quitApp(): Promise<void> {
    if (!isNative()) throw nativeUnavailable();
    await invoke<null>("quit_app");
  },

  /**
   * The OS sleep probe (#269). `null` when the desktop does not answer (an
   * older build without `sleep_capability`): the row stays enabled and a real
   * failure is reported on press, which is the pre-#269 behaviour.
   */
  async sleepCapability(): Promise<SleepCapability | null> {
    if (!isNative()) return null;
    try {
      return await invoke<SleepCapability>("sleep_capability");
    } catch {
      return null;
    }
  },

  /**
   * The runtime graphics probe behind `?perf=1`: the WebKit environment,
   * GPU driver, mapped WebKit library and GTK animation setting, as the
   * desktop process sees them. `null` outside the desktop build or on an
   * older binary; the overlay then shows the browser facts only.
   */
  async runtimeGraphicsInfo(): Promise<RuntimeGraphicsInfo | null> {
    if (!isNative()) return null;
    try {
      return await invoke<RuntimeGraphicsInfo>("runtime_graphics_info");
    } catch {
      return null;
    }
  },

  /**
   * The suspend inhibitor's live state (#288). `null` when the desktop does not
   * answer (an older build): the banner and the status row stay hidden.
   */
  async inhibitStatus(): Promise<InhibitStatus | null> {
    if (!isNative()) return null;
    try {
      return await invoke<InhibitStatus>("inhibit_status");
    } catch {
      return null;
    }
  },

  /** Follow `inhibit://status`: every reason change, start and release. */
  onInhibitStatus(handler: (status: InhibitStatus) => void): Promise<() => void> {
    return listen<InhibitStatus>("inhibit://status", handler);
  },

  /**
   * Suspend the PC (#196/#269). Refused with a typed error while a game runs,
   * and while installs are active unless `confirmActiveInstalls` says the
   * confirmation modal was accepted (it defaults to Cancel).
   */
  async systemSleep(args: { confirmActiveInstalls?: boolean } = {}): Promise<void> {
    if (!isNative()) throw nativeUnavailable();
    await invoke<null>("system_sleep", {
      confirmActiveInstalls: args.confirmActiveInstalls ?? false,
    });
  },

  /**
   * The window policy resolved by Rust (#269). `null` when the command is
   * absent (older desktop): callers fall back to the pre-#269 inference.
   */
  async windowState(): Promise<WindowPolicy | null> {
    if (!isNative()) return null;
    try {
      return await invoke<WindowPolicy>("window_state");
    } catch {
      return null;
    }
  },

  /**
   * The controllers as the desktop app reads them, in the standard layout.
   * A web view can miss the d-pad and the triggers of a pad it has no mapping
   * for, and a window without focus may see no pad at all; `lib/native-pad.ts`
   * lays these frames over what the browser reports.
   */
  onNativePadState(
    handler: (frame: {
      target: string;
      pads: { index: number; id: string; buttons: number[]; axes: number[] }[];
    }) => void,
  ): Promise<() => void> {
    return listen("pad://state", handler);
  },

  /** Follow the system focus of this window (true when it has it). */
  async onWindowFocusChanged(handler: (focused: boolean) => void): Promise<() => void> {
    if (!isNative()) return () => {};
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    return getCurrentWindow().onFocusChanged((event) => handler(event.payload));
  },

  /** Follow `window://state`: console promotion and settings changes (#269). */
  onWindowState(handler: (policy: WindowPolicy) => void): Promise<() => void> {
    return listen<WindowPolicy>("window://state", handler);
  },

  /* ------------------- Console session boot target (#286) ---------------- */

  /**
   * The detected display manager, the shipped Wayland entry and the current
   * seat. Rejects only for an unreadable state file; "no display manager" is a
   * successful status with a human `managerReason`.
   */
  async consoleSessionStatus(): Promise<ConsoleSessionStatus> {
    if (!isNative()) throw nativeUnavailable();
    return invoke<ConsoleSessionStatus>("console_session_status");
  },

  /**
   * Dry-run for the toggle: the exact files, contents and commands, without
   * changing anything. Rejects with `noSessionManager` when Ludex cannot find
   * a display manager, with the sentence to show.
   */
  async consoleSessionPlan(args: { enable: boolean }): Promise<ConsoleSessionPlan> {
    if (!isNative()) throw nativeUnavailable();
    return invoke<ConsoleSessionPlan>("console_session_plan", { enable: args.enable });
  },

  /** Apply a re-computed plan through one polkit prompt. */
  async consoleSessionApply(args: {
    enable: boolean;
    confirm: boolean;
  }): Promise<ConsoleSessionStatus> {
    if (!isNative()) throw nativeUnavailable();
    return invoke<ConsoleSessionStatus>("console_session_apply", {
      enable: args.enable,
      confirm: args.confirm,
    });
  },

  /** The shipped entry and the exact `pkexec install`/`rm` commands. */
  async consoleSessionEntryPlan(): Promise<ConsoleSessionEntryPlan> {
    if (!isNative()) throw nativeUnavailable();
    return invoke<ConsoleSessionEntryPlan>("console_session_entry_plan");
  },

  async consoleSessionInstallEntry(args: { confirm: boolean }): Promise<ConsoleSessionEntryPlan> {
    if (!isNative()) throw nativeUnavailable();
    return invoke<ConsoleSessionEntryPlan>("console_session_install_entry", {
      confirm: args.confirm,
    });
  },

  async consoleSessionUninstallEntry(args: { confirm: boolean }): Promise<ConsoleSessionEntryPlan> {
    if (!isNative()) throw nativeUnavailable();
    return invoke<ConsoleSessionEntryPlan>("console_session_uninstall_entry", {
      confirm: args.confirm,
    });
  },

  async listInstalled(): Promise<InstalledGame[]> {
    if (!isNative()) return [];
    try {
      return await invoke<InstalledGame[]>("list_installed");
    } catch {
      return [];
    }
  },

  async launchGame(args: { gameId: number; executable?: string | null; args?: string | null }): Promise<GameLaunchResult> {
    return invoke<GameLaunchResult>("launch_game", args);
  },

  async stopGame(sessionId: string): Promise<void> {
    if (!isNative()) return;
    await invoke<null>("stop_game", { sessionId });
  },

  /** The live session of one game, or null when it is not running (#191). */
  async gameSession(gameId: number): Promise<GameSession | null> {
    if (!isNative()) return null;
    try {
      return await invoke<GameSession | null>("game_session", { gameId });
    } catch {
      // A page must never crash because the session poll failed; the next
      // poll retries and `game://exited` clears it.
      return null;
    }
  },

  /** Bring a running game's window back; never launches a second instance. */
  async resumeGame(gameId: number): Promise<ResumeGameResult> {
    return invoke<ResumeGameResult>("resume_game", { gameId });
  },

  /** Stop the whole process tree, escalating to a hard kill (#191). */
  async forceCloseGame(sessionId: string): Promise<ForceCloseGameResult> {
    return invoke<ForceCloseGameResult>("force_close_game", { sessionId });
  },

  async uninstallGame(gameId: number): Promise<void> {
    if (!isNative()) throw nativeUnavailable();
    await invoke<null>("uninstall_game", { gameId });
  },

  async moveInstall(gameId: number, targetDir: string): Promise<InstalledGame> {
    return invoke<InstalledGame>("move_install", { gameId, targetDir });
  },

  /* --------------------- portable Linux bundle (#332) ------------------- */

  /**
   * #332: size and runtime requirement of a portable bundle for this install.
   * `supported` is false off Linux, where the action is hidden.
   */
  async portableBundleEstimate(gameId: number): Promise<PortableBundleEstimate> {
    return invoke<PortableBundleEstimate>("portable_bundle_estimate", { gameId });
  },

  /**
   * #332: write `run.sh`, `install.sh`, `ludex-game.json` and
   * `support/README.txt` in the install folder, or copy the folder to
   * `destination` first. Progress arrives on `portable://progress`.
   */
  async createPortableBundle(gameId: number, destination?: string | null, args?: string | null): Promise<PortableBundleInfo> {
    return invoke<PortableBundleInfo>("create_portable_bundle", {
      gameId,
      destination: destination ?? null,
      args: args ?? null,
    });
  },

  async verifyInstall(gameId: number): Promise<VerifyReport> {
    return invoke<VerifyReport>("verify_install", { gameId });
  },

  async repairInstall(gameId: number): Promise<RepairReport> {
    return invoke<RepairReport>("repair_install", { gameId });
  },

  async openPath(path: string): Promise<void> {
    if (!isNative()) throw nativeUnavailable();
    await invoke<null>("open_path", { path });
  },

  /* --------------------------- launch log (#394) -------------------------- */

  /** The game's retained launch logs, newest first; empty when none exist. */
  async launchLogs(gameId: number): Promise<LaunchLogEntry[]> {
    if (!isNative()) return [];
    try {
      return await invoke<LaunchLogEntry[]>("launch_logs", { gameId });
    } catch {
      // A missing log folder is an empty list, not a broken page.
      return [];
    }
  },

  /** The last lines of one launch log (the desktop caps the request at 2000). */
  async launchLogTail(path: string, lines = 400): Promise<string> {
    return invoke<string>("launch_log_tail", { path, lines });
  },

  /** Reveal the launch log folder in the file manager. */
  async openLaunchLogFolder(gameId: number): Promise<void> {
    if (!isNative()) throw nativeUnavailable();
    await invoke<null>("open_launch_log_folder", { gameId });
  },

  async getDiskUsage(path: string): Promise<DiskUsage> {
    return invoke<DiskUsage>("get_disk_usage", { path });
  },

  /* ------------------------------ installers (#7) ------------------------ */

  async installerPlan(gameId?: number | null, executable?: string | null): Promise<InstallerPlan> {
    return invoke<InstallerPlan>("installer_plan", { gameId, executable });
  },

  async runInstaller(args: {
    gameId: number;
    executable?: string | null;
    interactive?: boolean;
    args?: string[] | null;
  }): Promise<InstallerReport> {
    return invoke<InstallerReport>("run_installer", { ...args });
  },

  /**
   * Guided repack flow (#214): run the detected setup interactively, then
   * rescan the install folder. Never silent, never elevated.
   */
  async runRepackInstaller(args: { gameId: number; setup?: string | null }): Promise<RepackRunReport> {
    return invoke<RepackRunReport>("run_repack_installer", { ...args });
  },

  async cancelInstaller(gameId: number): Promise<void> {
    if (!isNative()) return;
    await invoke<null>("cancel_installer", { gameId });
  },

  async setExecutable(gameId: number, executable: string): Promise<InstalledGame> {
    return invoke<InstalledGame>("set_executable", { gameId, executable });
  },

  async chooseExecutable(gameId: number): Promise<InstalledGame | null> {
    return invoke<InstalledGame | null>("choose_executable", { gameId });
  },

  /* --------------------- executable picker (#143) ------------------------ */

  /** Programs found in the install folder; `refresh` bypasses the 5 s cache. */
  async listGameExecutables(gameId: number, refresh = false): Promise<GameExecutables> {
    return invoke<GameExecutables>("list_game_executables", { gameId, refresh });
  },

  /** Normalise a chosen executable path; refuses anything outside the folder. */
  async checkGameExecutable(gameId: number, path: string): Promise<string> {
    return invoke<string>("check_game_executable", { gameId, path });
  },

  /* ---------------------------- presence (#12) --------------------------- */

  async presenceStatus(): Promise<PresenceStatus> {
    if (!isNative()) {
      return {
        enabled: false,
        configured: false,
        connected: false,
        lastError: null,
        details: null,
        retryInSeconds: 0,
      };
    }
    try {
      return await invoke<PresenceStatus>("presence_status");
    } catch {
      return {
        enabled: false,
        configured: false,
        connected: false,
        lastError: null,
        details: null,
        retryInSeconds: 0,
      };
    }
  },

  /* ------------------------------ steam (#13) ---------------------------- */

  async steamScan(): Promise<SteamPreview> {
    return invoke<SteamPreview>("steam_scan");
  },

  async steamImport(appIds: number[]): Promise<SteamImportReport> {
    return invoke<SteamImportReport>("steam_import", { appIds });
  },

  /* ------------------- launcher discovery (#116) ------------------------- */

  /**
   * Scan the enabled sources (#155). `sources` is the set the user ticked in
   * Settings → Integrations; omitting it lets the persisted setting decide.
   */
  async launcherScan(sources?: LauncherId[]): Promise<LauncherPreview> {
    return invoke<LauncherPreview>("launcher_scan", { sources: sources ?? null });
  },

  async launcherImport(
    entries: LauncherImportEntry[],
    sources?: LauncherId[],
  ): Promise<LauncherImportReport> {
    return invoke<LauncherImportReport>("launcher_import", {
      entries,
      sources: sources ?? null,
    });
  },

  /* ---------------- adopting an existing install (#129) ------------------ */

  /** Inspect a folder: executable, size, file count, version. Writes nothing. */
  async adoptInstallation(args: {
    gameId: number;
    folder: string;
    versionId?: number | null;
    version?: string | null;
    /** Manual executable ("link anyway"), relative to the folder or absolute. */
    executable?: string | null;
    title?: string | null;
  }): Promise<AdoptPreview> {
    return invoke<AdoptPreview>("adopt_installation", args);
  },

  /** Record the adopted folder. Nothing is copied or moved. */
  async confirmAdoptInstallation(args: AdoptInstallArgs): Promise<InstalledGame> {
    return invoke<InstalledGame>("confirm_adopt_installation", { ...args });
  },

  /** Hash the adopted folder into a manifest so Verify/Repair work. */
  async buildInstallManifest(gameId: number): Promise<ManifestReport> {
    return invoke<ManifestReport>("build_install_manifest", { gameId });
  },

  /** Remove the index row and manifest; the files stay on disk. */
  async unlinkInstallation(gameId: number): Promise<void> {
    if (!isNative()) throw nativeUnavailable();
    await invoke<null>("unlink_installation", { gameId });
  },

  /**
   * Preview (`confirmPath` omitted) or delete the adopted folder. The delete
   * only runs when `confirmPath` is exactly the canonical folder.
   */
  async deleteAdoptedInstallation(gameId: number, confirmPath?: string | null): Promise<DeleteAdoptedPreview> {
    return invoke<DeleteAdoptedPreview>("delete_adopted_installation", { gameId, confirmPath: confirmPath ?? null });
  },

  /** Scan every configured GameVault root in one pass (#134). */
  async scanGameVaultFolders(roots?: string[]): Promise<GameVaultScan> {
    return invoke<GameVaultScan>("scan_gamevault_folders", { roots: roots ?? null });
  },

  /** Adopt selected GameVault candidates after the user confirmed the matches. */
  async adoptGameVaultInstallations(roots: string[], entries: GameVaultAdoptEntry[]): Promise<GameVaultAdoptReport> {
    return invoke<GameVaultAdoptReport>("adopt_gamevault_installations", { roots, entries });
  },

  /** Add one root to the ordered list, persisted in local settings (#134). */
  async addGameVaultRoot(path: string): Promise<LocalSettings> {
    return invoke<LocalSettings>("add_gamevault_root", { path });
  },

  /** Remove one root from the ordered list (#134). */
  async removeGameVaultRoot(path: string): Promise<LocalSettings> {
    return invoke<LocalSettings>("remove_gamevault_root", { path });
  },

  /** Persist a new root order (#134). */
  async reorderGameVaultRoots(roots: string[]): Promise<LocalSettings> {
    return invoke<LocalSettings>("reorder_gamevault_roots", { roots });
  },

  /** Propose GameVault roots found on this machine, read-only (#134). */
  async detectGameVaultRoots(): Promise<GameVaultRootProposal[]> {
    return invoke<GameVaultRootProposal[]>("detect_gamevault_roots");
  },

  async onManifestProgress(handler: (progress: ManifestProgress) => void): Promise<() => void> {
    return listen<ManifestProgress>("install://manifest-progress", handler);
  },

  /* -------------------- Linux compatibility (#89-#93) -------------------- */

  async compatScan(): Promise<CompatScan> {
    return invoke<CompatScan>("compat_scan");
  },

  /**
   * Host preflight (#285). Returns the persisted report; `refresh` is the
   * manual "Re-run checks" and probes again. Never installs anything.
   */
  async hostPreflightReport(refresh = false): Promise<HostReport> {
    return invoke<HostReport>("host_preflight_report", { refresh });
  },

  /** Dry run: the exact command the consent screen lists, nothing runs. */
  async hostPreflightPlan(findings: string[]): Promise<HostInstallPlan> {
    return invoke<HostInstallPlan>("host_preflight_plan", { findings });
  },

  /**
   * Install the selected packages via `pkexec` after consent (#285). `dryRun`
   * returns the plan without executing; `consent` must be true otherwise.
   * GPU drivers are refused by the backend, not merely hidden in the UI.
   */
  async hostPreflightInstall(
    findings: string[],
    dryRun: boolean,
    consent: boolean,
  ): Promise<HostInstallOutcome> {
    return invoke<HostInstallOutcome>("host_preflight_install", { findings, dryRun, consent });
  },

  /** The active rules database and its update state (#301). */
  async compatRulesStatus(): Promise<CompatRulesStatus> {
    return invoke<CompatRulesStatus>("compat_rules_status");
  },

  /** Matched rules for one installed game, with reasons. Read-only. */
  async compatRulesReport(gameId: number): Promise<CompatRulesReport> {
    return invoke<CompatRulesReport>("compat_rules_report", { gameId });
  },

  /** Fetch the signed rules now; a failure is reported in `message`. */
  async compatRulesUpdate(force = true): Promise<CompatRulesStatus> {
    return invoke<CompatRulesStatus>("compat_rules_update", { force });
  },

  async getLaunchOptions(gameId: number): Promise<LaunchOptions> {
    return invoke<LaunchOptions>("get_launch_options", { gameId });
  },

  /* ------------------- Shader preparation (#293) ------------------- */

  /** Prepared-cache state and size of one game. */
  async shaderPrepStats(gameId: number): Promise<ShaderPrepView> {
    return invoke<ShaderPrepView>("shader_prep_stats", { gameId });
  },

  /** Every game with a preparation record, for the Downloads section. */
  async listShaderPrep(): Promise<ShaderPrepView[]> {
    if (!isNative()) return [];
    return invoke<ShaderPrepView[]>("list_shader_prep");
  },

  /** "Prepare after install" for one game. */
  async setShaderPrepEnabled(gameId: number, enabled: boolean): Promise<ShaderPrepView> {
    return invoke<ShaderPrepView>("set_shader_prep_enabled", { gameId, enabled });
  },

  /** Time budget of one warm start, in seconds; the backend clamps it. */
  async setShaderPrepBudget(seconds: number): Promise<number> {
    return invoke<number>("set_shader_prep_budget", { seconds });
  },

  /** Queue a warm start. Never blocks the first launch. */
  async prepareGameShaders(gameId: number): Promise<ShaderPrepView> {
    return invoke<ShaderPrepView>("prepare_game_shaders", { gameId });
  },

  async cancelShaderPrep(gameId: number): Promise<ShaderPrepView> {
    return invoke<ShaderPrepView>("cancel_shader_prep", { gameId });
  },

  /** Delete the prepared caches of one game. Refused while it runs. */
  async clearShaderCache(gameId: number): Promise<ShaderPrepView> {
    return invoke<ShaderPrepView>("clear_shader_cache", { gameId });
  },

  /** Follow one warm start: state changes and cache-size samples. */
  onShaderPrepProgress(handler: (progress: ShaderPrepProgress) => void): Promise<() => void> {
    return listen<ShaderPrepProgress>("shader-prep://progress", handler);
  },

  /** Fired once when a run ends so the panel can refetch the stored view. */
  onShaderPrepChanged(handler: () => void): Promise<() => void> {
    return listen<null>("shader-prep://changed", () => handler());
  },

  async setLaunchOptions(gameId: number, options: LaunchOptions): Promise<LaunchOptions> {
    return invoke<LaunchOptions>("set_launch_options", { gameId, options });
  },

  /* ---------------------- audio output routing (#289) ------------------- */

  /** Output devices, the OS default and Ludex's global override. */
  async audioSinks(): Promise<AudioSinks> {
    return invoke<AudioSinks>("audio_sinks");
  },

  /** Play a short tone on one device; returns the player that handled it. */
  async audioTestSink(sink: string): Promise<string> {
    return invoke<string>("audio_test_sink", { sink });
  },

  /** Live volume/mute state for `sink`, or the resolved default when omitted. */
  async audioVolumeState(sink?: string | null): Promise<AudioVolumeState> {
    return invoke<AudioVolumeState>("audio_volume_state", { sink: sink ?? null });
  },

  /** Step one sink's volume or mute; the new state drives the console OSD. */
  async audioVolumeStep(
    direction: "up" | "down" | "toggleMute",
    sink?: string | null,
  ): Promise<AudioVolumeState> {
    return invoke<AudioVolumeState>("audio_volume_step", { direction, sink: sink ?? null });
  },

  /** Store (or clear, with an empty string) the global output override. */
  async setAudioDefaultSink(sink: string): Promise<void> {
    await invoke<null>("set_audio_default_sink", { sink });
  },

  /** The auto-configuration plan for one game (#297). */
  async launchPlanGet(gameId: number): Promise<LaunchPlanView> {
    return invoke<LaunchPlanView>("launch_plan_get", { gameId });
  },

  /** Re-evaluate and store the plan; the next launch reuses it. */
  async launchPlanRefresh(gameId: number): Promise<LaunchPlanView> {
    return invoke<LaunchPlanView>("launch_plan_refresh", { gameId });
  },

  /** Portable JSON export of the plan. */
  async launchPlanExport(gameId: number): Promise<string> {
    return invoke<string>("launch_plan_export", { gameId });
  },

  /** Cancel the prerequisite recipe currently applied to this game. */
  async launchPlanCancel(gameId: number): Promise<boolean> {
    return invoke<boolean>("launch_plan_cancel", { gameId });
  },

  /** Export one game as a shareable TOML profile (#300). */
  async exportGameProfile(gameId: number): Promise<ProfileExport> {
    return invoke<ProfileExport>("export_game_profile", { gameId });
  },

  /**
   * Diff an incoming profile against the current one (#300). Read only: the
   * returned proposal must be confirmed before `applyGameProfileImport` runs.
   */
  async previewGameProfileImport(gameId: number, text: string): Promise<ProfileProposal> {
    return invoke<ProfileProposal>("preview_game_profile_import", { gameId, text });
  },

  /** Write a reviewed profile. The Wine prefix is never touched (#300). */
  async applyGameProfileImport(gameId: number, text: string): Promise<LaunchOptions> {
    return invoke<LaunchOptions>("apply_game_profile_import", { gameId, text });
  },

  async winePrefixInfo(gameId: number): Promise<PrefixInfo> {
    return invoke<PrefixInfo>("wine_prefix_info", { gameId });
  },

  /**
   * #298: write a redacted launch diagnostics bundle for this game and return
   * where it is plus a prefilled report URL. Never includes game files, saves,
   * tokens or passwords; the home path is shortened to `~`.
   */
  async launchDiagnosticsBundle(gameId: number): Promise<LaunchBundleInfo> {
    return invoke<LaunchBundleInfo>("launch_diagnostics_bundle", { gameId });
  },

  async resetWinePrefix(gameId: number): Promise<void> {
    if (!isNative()) throw nativeUnavailable();
    await invoke<null>("reset_wine_prefix", { gameId });
  },

  async runWinetricks(gameId: number, verbs?: string[]): Promise<WinetricksReport> {
    return invoke<WinetricksReport>("run_winetricks", { gameId, verbs: verbs ?? null });
  },

  /* -------------------- launch-time controllers (#314) ------------------- */

  /** Input devices the game will see. Read-only and Linux-only. */
  async controllerInventory(): Promise<ControllerInventory> {
    return invoke<ControllerInventory>("controller_inventory");
  },

  /** Device list, stored preference and the environment the next launch adds. */
  async gameControllers(gameId: number): Promise<GameControllers> {
    return invoke<GameControllers>("game_controllers", { gameId });
  },

  /** Store (`046d:c260`) or clear (`null`) the preferred controller of a game. */
  async setGameController(gameId: number, deviceId: string | null): Promise<GameControllers> {
    return invoke<GameControllers>("set_game_controller", { gameId, deviceId });
  },

  /* --------------------- virtual gamepad (#315) -------------------------- */

  /** Host readiness: available, missing permission, or unsupported platform. */
  async virtualPadStatus(): Promise<VirtualPadAvailability> {
    return invoke<VirtualPadAvailability>("virtual_pad_status");
  },

  /** Turn the virtual gamepad on or off for one game. */
  async setGameVirtualPad(gameId: number, enabled: boolean): Promise<GameControllers> {
    return invoke<GameControllers>("set_game_virtual_pad", { gameId, enabled });
  },

  async protondbRating(
    gameId: number,
    appId?: number | null,
    refresh = false,
    title?: string | null,
  ): Promise<ProtonDbRating> {
    return invoke<ProtonDbRating>("protondb_rating", {
      gameId,
      appId: appId ?? null,
      refresh,
      title: title ?? null,
    });
  },

  /* ------------------ Guided runtime installer (#178) ------------------ */

  /** The shipped, version-pinned runtime manifest. */
  async runtimeCatalog(): Promise<RuntimeCatalog> {
    return invoke<RuntimeCatalog>("runtime_catalog");
  },

  /** Diagnose why a game may not start; downloads nothing. */
  async makeItRunDiagnose(gameId: number): Promise<RuntimeDiagnosis> {
    return invoke<RuntimeDiagnosis>("make_it_run_diagnose", { gameId });
  },

  /** Apply selected steps after the consent click. URLs never leave the backend. */
  async makeItRunApply(gameId: number, stepIds: string[], consent: boolean): Promise<RuntimeApplyReport> {
    return invoke<RuntimeApplyReport>("make_it_run_apply", { gameId, stepIds, consent });
  },

  /** Ask the running apply to stop at the next chunk. */
  async makeItRunCancel(gameId: number): Promise<boolean> {
    return invoke<boolean>("make_it_run_cancel", { gameId });
  },

  /** Verify a user-supplied GPTK DMG and record it without copying it. */
  async makeItRunImport(gameId: number, providerId: string, path: string): Promise<RuntimeImportReport> {
    return invoke<RuntimeImportReport>("make_it_run_import", { gameId, providerId, path });
  },

  /** Native .dmg picker for the GPTK import. */
  async makeItRunPickImport(gameId: number): Promise<string | null> {
    return invoke<string | null>("make_it_run_pick_import", { gameId });
  },

  /** Delete a runtime Ludex installed; an imported DMG is only forgotten. */
  async makeItRunRemove(gameId: number, providerId: string): Promise<RuntimeRemovalReport> {
    return invoke<RuntimeRemovalReport>("make_it_run_remove", { gameId, providerId });
  },

  /** Persist a wrapper the user installed outside Ludex (macOS). */
  async makeItRunSelect(gameId: number, providerId: string): Promise<RuntimeDiagnosis> {
    return invoke<RuntimeDiagnosis>("make_it_run_select", { gameId, providerId });
  },

  /** Record the prerequisites a game declares. */
  async setRuntimePrerequisites(gameId: number, prerequisites: string[]): Promise<RuntimeDiagnosis> {
    return invoke<RuntimeDiagnosis>("set_runtime_prerequisites", { gameId, prerequisites });
  },

  async onRuntimeProgress(handler: (progress: RuntimeProgress) => void): Promise<() => void> {
    return listen<RuntimeProgress>("runtime://progress", handler);
  },

  /** Prerequisite recipe progress of an automatic launch (#297). */
  async onLaunchPlanProgress(handler: (progress: LaunchPlanProgress) => void): Promise<() => void> {
    return listen<LaunchPlanProgress>("launch://plan-progress", handler);
  },

  /** An automatic launch failed; the auto-revert path consumes it (#298). */
  async onLaunchPlanFailed(handler: (payload: LaunchPlanFailed) => void): Promise<() => void> {
    return listen<LaunchPlanFailed>("launch://plan-failed", handler);
  },

  /** An automatic or manual save-database update finished (#153). */
  async onSaveManifestUpdated(handler: (update: ManifestUpdate) => void): Promise<() => void> {
    return listen<ManifestUpdate>("save-manifest://updated", handler);
  },

  async onInstallProgress(handler: (job: InstallJob) => void): Promise<() => void> {
    return listen<InstallJob>("install://progress", handler);
  },

  async onInstallDone(handler: (job: InstallJob) => void): Promise<() => void> {
    return listen<InstallJob>("install://done", handler);
  },

  async onInstallError(handler: (payload: { jobId: string; message: string }) => void): Promise<() => void> {
    return listen<{ jobId: string; message: string }>("install://error", handler);
  },

  /** The desktop may broadcast the whole job list; harmless if the event is absent. */
  async onInstallJobs(handler: (jobs: InstallJob[]) => void): Promise<() => void> {
    return listen<InstallJob[]>("install://jobs", handler);
  },

  async onMoveProgress(handler: (progress: MoveProgress) => void): Promise<() => void> {
    return listen<MoveProgress>("install://move-progress", handler);
  },

  /** #332: bytes copied while a portable bundle is exported to a folder. */
  async onPortableProgress(handler: (progress: PortableProgress) => void): Promise<() => void> {
    return listen<PortableProgress>("portable://progress", handler);
  },

  async onVerifyProgress(handler: (progress: VerifyProgress) => void): Promise<() => void> {
    return listen<VerifyProgress>("install://verify-progress", handler);
  },

  async onRepairProgress(handler: (progress: RepairProgress) => void): Promise<() => void> {
    return listen<RepairProgress>("install://repair-progress", handler);
  },

  async onGameExited(
    handler: (payload: {
      sessionId: string;
      gameId: number;
      minutesPlayed: number;
      secondsPlayed: number;
      source?: string;
      /** Root process exit code (`0xC0000409` keeps its bits); null on a signal kill. */
      exitCode?: number | null;
      /** True when the process tree ended within 5 s (#187). */
      immediateExit?: boolean;
    }) => void,
  ): Promise<() => void> {
    return listen<{
      sessionId: string;
      gameId: number;
      minutesPlayed: number;
      secondsPlayed: number;
      source?: string;
      exitCode?: number | null;
      immediateExit?: boolean;
    }>("game://exited", handler);
  },

  /**
   * #219: the launch focus attempt ended.
   *
   * `focused: false` means the game runs but its window was not brought forward
   * (no window found, or the window manager refused); the game page's Resume and
   * Force close actions are the recovery. Emitted once per launch, never for a
   * game that exited before its window appeared.
   */
  async onGameFocus(
    handler: (payload: {
      gameId: number;
      sessionId: string;
      focused: boolean;
      window?: string | null;
      /** `noWindow` / `focusRefused` when the window could not be focused. */
      reason?: string | null;
    }) => void,
  ): Promise<() => void> {
    return listen<{
      gameId: number;
      sessionId: string;
      focused: boolean;
      window?: string | null;
      reason?: string | null;
    }>("game://focus", handler);
  },

  /**
   * #298: the second consecutive failure with the same profile reverted the
   * game to the last plan that worked. The options are already saved; the
   * shell shows `message` once.
   */
  async onGameRecovery(handler: (payload: LaunchRecoveryNotice) => void): Promise<() => void> {
    return listen<LaunchRecoveryNotice>("game://recovery", handler);
  },

  /** Tray navigation: the menu asked the UI to open a route. */
  async onNavigate(handler: (path: string) => void): Promise<() => void> {
    return listen<string>("ui://navigate", handler);
  },

  /**
   * #289: a launch could not use the saved sink and fell back to the profile
   * default. Emitted at most once per reason per launch.
   */
  async onAudioNotice(handler: (notice: AudioNotice) => void): Promise<() => void> {
    return listen<AudioNotice>("audio://notice", handler);
  },

  /** Tray "Recent games": launch this game immediately. */
  async onLaunchGame(handler: (gameId: number) => void): Promise<() => void> {
    return listen<number>("ui://launch", handler);
  },

  async onUpdateAvailable(handler: (status: UpdateStatus) => void): Promise<() => void> {
    return listen<UpdateStatus>("update://available", handler);
  },

  async onUpdateProgress(handler: (progress: UpdateProgress) => void): Promise<() => void> {
    return listen<UpdateProgress>("update://progress", handler);
  },

  async onUpdateInstalled(handler: (payload: UpdateInstalled) => void): Promise<() => void> {
    return listen<UpdateInstalled>("update://installed", handler);
  },

  async onLocalServerStatus(handler: (payload: { running: boolean; url: string | null }) => void): Promise<() => void> {
    return listen<{ running: boolean; url: string | null }>("local-server://status", handler);
  },

  async onInstallerDone(
    handler: (payload: { gameId: number; success: boolean; exitCode: number | null }) => void,
  ): Promise<() => void> {
    return listen<{ gameId: number; success: boolean; exitCode: number | null }>(
      "installer://done",
      handler,
    );
  },

  /* ------------------------------ cloud saves ------------------------------ */

  async cloudSaveStatus(gameId: number): Promise<CloudSaveStatus> {
    return invoke<CloudSaveStatus>("cloud_save_status", { gameId });
  },

  /** `gameId: null` changes the global default; a number changes one game. */
  async setCloudSaveSync(gameId: number | null, enabled: boolean): Promise<CloudSyncToggleResponse> {
    return invoke<CloudSyncToggleResponse>("set_cloud_save_sync", { gameId, enabled });
  },

  /** Per-game conflict policy (#296); omit `deviceId` to prefer this machine. */
  async setCloudSavePolicy(
    gameId: number,
    policy: SaveConflictPolicy,
    deviceId?: string | null,
  ): Promise<CloudSavePolicy> {
    return invoke<CloudSavePolicy>("set_cloud_save_policy", { gameId, policy, deviceId });
  },

  async syncCloudSaveNow(gameId: number): Promise<CloudSaveStatus> {
    return invoke<CloudSaveStatus>("sync_cloud_save_now", { gameId });
  },

  async restoreCloudSave(gameId: number, strategy: CloudSaveStrategy): Promise<CloudSaveRestoreOutcome> {
    return invoke<CloudSaveRestoreOutcome>("restore_cloud_save", { gameId, strategy });
  },

  async resolveCloudSaveConflict(
    gameId: number,
    strategy: CloudSaveStrategy,
  ): Promise<CloudSaveRestoreOutcome> {
    return invoke<CloudSaveRestoreOutcome>("resolve_cloud_save_conflict", { gameId, strategy });
  },

  /**
   * Record the folder chosen for an ambiguous cross-platform save identity
   * (#294). The folder must classify to the same root kind and relative path.
   */
  async resolveSaveIdentity(
    gameId: number,
    identity: string,
    path: string,
  ): Promise<CloudSaveStatus> {
    return invoke<CloudSaveStatus>("resolve_save_identity", { gameId, identity, path });
  },

  async onCloudSaveSynced(handler: (gameId: number) => void): Promise<() => void> {
    return listen<number>("cloud-save://synced", handler);
  },

  async onCloudSavePending(handler: (gameId: number) => void): Promise<() => void> {
    return listen<number>("cloud-save://pending", handler);
  },

  /** Save detection ran again (first page open or after a game exit, #158). */
  async onCloudSaveDetected(handler: (gameId: number) => void): Promise<() => void> {
    return listen<number>("cloud-save://detected", handler);
  },

  /** The server rejected the saved session: the panel asks for a sign-in. */
  async onCloudSaveAuthRequired(handler: (gameId: number) => void): Promise<() => void> {
    return listen<number>("cloud-save://auth-required", handler);
  },

  /* ---------------------------- save manager (#295) ------------------------ */

  async listSaveRestorePoints(gameId: number): Promise<SaveRestorePointsView> {
    return invoke<SaveRestorePointsView>("list_save_restore_points", { gameId });
  },

  /** `null` when the save files already match the newest restore point. */
  async captureSaveRestorePoint(
    gameId: number,
    label?: string,
  ): Promise<SaveRestorePoint | null> {
    return invoke<SaveRestorePoint | null>("capture_save_restore_point", { gameId, label });
  },

  async restoreSavePoint(gameId: number, pointId: number): Promise<LocalSaveRestoreOutcome> {
    return invoke<LocalSaveRestoreOutcome>("restore_save_point", { gameId, pointId });
  },

  async pruneSaveRestorePoints(gameId: number, keep?: number): Promise<SavePruneReport> {
    return invoke<SavePruneReport>("prune_save_restore_points", { gameId, keep });
  },

  async setSaveRestoreRetention(sessions: number): Promise<number> {
    return invoke<number>("set_save_restore_retention", { sessions });
  },

  /**
   * Re-run save detection for one game (#158). Reads the Ludusavi manifest, the
   * OS registry and the manual paths; the resulting paths stay on this machine.
   */
  async detectSavePaths(gameId: number): Promise<void> {
    await invoke("redetect_save_paths", { gameId });
  },

  /* ----------------------- locations (#99) ----------------------------- */

  async listLocations(): Promise<LocationStatus[]> {
    if (!isNative()) return [];
    try {
      return await invoke<LocationStatus[]>("list_locations");
    } catch {
      return [];
    }
  },

  async checkLocation(args: { id?: string; path?: string; requiredBytes?: number }): Promise<LocationStatus> {
    return invoke<LocationStatus>("check_location", args);
  },

  /**
   * Detected install roots (#145). Null outside the desktop app or when the
   * probe fails: the quick-add section is simply hidden.
   */
  async suggestStorageLocations(): Promise<StorageSuggestions | null> {
    if (!isNative()) return null;
    try {
      return await invoke<StorageSuggestions>("suggest_storage_locations");
    } catch {
      return null;
    }
  },

  /* --------------------- window chrome (#111) --------------------------- */

  /* ------------------- game settings editor (#105) ---------------------- */

  async listGameConfigs(gameId: number): Promise<GameConfigListing> {
    return invoke<GameConfigListing>("list_game_configs", { gameId });
  },

  async readGameConfig(gameId: number, path: string): Promise<ConfigDocument> {
    return invoke<ConfigDocument>("read_game_config", { gameId, path });
  },

  async writeGameConfig(
    gameId: number,
    path: string,
    edits: ConfigEditInput[],
    origin?: "manual" | "adapter",
  ): Promise<ConfigWriteReport> {
    return invoke<ConfigWriteReport>("write_game_config", { gameId, path, edits, origin });
  },

  async restoreGameConfig(gameId: number, backupId: string): Promise<ConfigWriteReport> {
    return invoke<ConfigWriteReport>("restore_game_config", { gameId, backupId });
  },

  async listConfigBackups(gameId: number): Promise<ConfigBackupRecord[]> {
    if (!isNative()) return [];
    try {
      return await invoke<ConfigBackupRecord[]>("list_game_config_backups", { gameId });
    } catch {
      return [];
    }
  },

  async configAdapters(gameId: number): Promise<AdapterReport> {
    return invoke<AdapterReport>("game_config_adapters", { gameId });
  },

  /* ---------------- common config fields (#148) ------------------------- */

  /** Read-only detection of language/player-name keys; writes nothing. */
  async commonConfigFields(gameId: number): Promise<CommonFieldsReport> {
    return invoke<CommonFieldsReport>("game_config_common_fields", { gameId });
  },

  async previewCommonField(
    gameId: number,
    file: string,
    key: string,
    target: CommonFieldTarget,
  ): Promise<CommonFieldPreview> {
    return invoke<CommonFieldPreview>("preview_game_config_common_field", {
      gameId,
      file,
      key,
      target,
    });
  },

  async applyCommonField(
    gameId: number,
    file: string,
    key: string,
    target: CommonFieldTarget,
  ): Promise<ConfigWriteReport> {
    return invoke<ConfigWriteReport>("apply_game_config_common_field", {
      gameId,
      file,
      key,
      target,
    });
  },

  async saveConfigFieldMapping(
    gameId: number,
    field: CommonFieldTarget["field"],
    file: string,
    key: string,
  ): Promise<CommonFieldsReport> {
    return invoke<CommonFieldsReport>("save_game_config_field_mapping", {
      gameId,
      field,
      file,
      key,
    });
  },

  async deleteConfigFieldMapping(
    gameId: number,
    field: CommonFieldTarget["field"],
  ): Promise<CommonFieldsReport> {
    return invoke<CommonFieldsReport>("delete_game_config_field_mapping", { gameId, field });
  },

  /** JSON template of the pinned keys; shown so the user can save it. */
  async exportConfigMappings(gameId: number): Promise<string> {
    return invoke<string>("export_game_config_mappings", { gameId });
  },

  async configSyncPrefs(gameId: number): Promise<ConfigSyncPrefs> {
    return invoke<ConfigSyncPrefs>("game_config_sync_prefs", { gameId });
  },

  async setConfigSyncPrefs(gameId: number, prefs: ConfigSyncInput): Promise<ConfigSyncPrefs> {
    return invoke<ConfigSyncPrefs>("set_game_config_sync_prefs", { gameId, prefs });
  },

  /**
   * Mirror the account preference document into `settings.json` (#201). Only
   * the account-owned fields are written; device paths, bandwidth, overlay
   * settings and server profiles are untouched.
   */
  async applyAccountPreferences(document: unknown): Promise<LocalSettings | null> {
    if (!isNative()) return null;
    return invoke<LocalSettings>("apply_account_preferences", { document });
  },

  /** Mirror the app locale/profile name for launch-time sync (#148). */
  async setConfigSyncDefaults(
    language: string,
    playerName: string,
  ): Promise<LocalSettings | null> {
    if (!isNative()) return null;
    return invoke<LocalSettings>("set_config_sync_defaults", { language, playerName });
  },

  /* ---------------------- Sunshine host (#97) ---------------------------- */

  /** Runtime console status (#172). In a browser the console is never active. */
  async consoleMode(): Promise<ConsoleStatus> {
    if (!isNative()) {
      return { active: false, fullscreen: false, appName: "Ludex", exitShortcut: "f12" };
    }
    return invoke<ConsoleStatus>("console_mode");
  },

  /** Quit a console session back to the desktop (#172). No-op in a browser. */
  async exitConsole(): Promise<void> {
    if (!isNative()) return;
    await invoke<null>("exit_console");
  },

  async sunshineStatus(): Promise<SunshineStatus> {
    return invoke<SunshineStatus>("sunshine_status");
  },

  async sunshinePreview(): Promise<SunshinePreview> {
    return invoke<SunshinePreview>("sunshine_preview");
  },

  async sunshineSync(args: { dryRun?: boolean; removeMissing?: boolean; downloadCovers?: boolean } = {}): Promise<SunshineReport> {
    return invoke<SunshineReport>("sunshine_sync", {
      dryRun: args.dryRun ?? false,
      removeMissing: args.removeMissing ?? true,
      downloadCovers: args.downloadCovers ?? true,
    });
  },

  async sunshineRemoveManaged(): Promise<SunshineReport> {
    return invoke<SunshineReport>("sunshine_remove_managed");
  },

  /** One-time UAC grant for a Sunshine install under Program Files (#182). */
  async grantSunshineWriteAccess(): Promise<SunshineGrant> {
    return invoke<SunshineGrant>("grant_sunshine_write_access");
  },

  /* --------------- Streaming host prerequisites (#291) ------------------ */

  /** Detect Sunshine, its service, the capture path, outputs, MTU, encoder. */
  async streamHostStatus(): Promise<StreamHostReport> {
    return invoke<StreamHostReport>("stream_host_status");
  },

  /** Re-probe and return the distinct self-test findings. */
  async streamHostSelfTest(): Promise<StreamSelfTestReport> {
    return invoke<StreamSelfTestReport>("stream_host_self_test");
  },

  /** Dry-run: the exact sunshine.conf edits, files and commands. */
  async streamHostConfigPlan(
    output: string | null,
    interfaceName: string | null,
  ): Promise<StreamConfigPlan> {
    return invoke<StreamConfigPlan>("stream_host_config_plan", { output, interface: interfaceName });
  },

  /** Write the plan after consent; a backup is always taken first. */
  async streamHostConfigApply(args: {
    output: string | null;
    interfaceName: string | null;
    consent: boolean;
  }): Promise<StreamConfigApply> {
    return invoke<StreamConfigApply>("stream_host_config_apply", {
      output: args.output,
      interface: args.interfaceName,
      consent: args.consent,
    });
  },

  async streamHostConfigRevert(): Promise<StreamConfigRevert> {
    return invoke<StreamConfigRevert>("stream_host_config_revert");
  },

  async streamHostFirewallPlan(): Promise<FirewallPlan> {
    return invoke<FirewallPlan>("stream_host_firewall_plan");
  },

  async streamHostFirewallApply(consent: boolean): Promise<FirewallReport> {
    return invoke<FirewallReport>("stream_host_firewall_apply", { consent });
  },

  async streamHostFirewallRevert(): Promise<FirewallReport> {
    return invoke<FirewallReport>("stream_host_firewall_revert");
  },

  /** Enter the PIN Moonlight shows; uses Sunshine's local API when possible. */
  async streamHostPair(args: {
    pin: string;
    username?: string | null;
    password?: string | null;
    remember?: boolean;
  }): Promise<StreamPairingOutcome> {
    return invoke<StreamPairingOutcome>("stream_host_pair", {
      pin: args.pin,
      username: args.username ?? null,
      password: args.password ?? null,
      remember: args.remember ?? false,
    });
  },

  /** Open Sunshine's own page in a Ludex window (fallback for pairing). */
  async streamHostPairingPage(): Promise<StreamPairingOutcome> {
    return invoke<StreamPairingOutcome>("stream_host_pairing_page");
  },

  /* --------------------- Moonlight client (#98) -------------------------- */

  async moonlightStatus(): Promise<MoonlightStatus> {
    return invoke<MoonlightStatus>("moonlight_status");
  },

  async streamTarget(gameId: number): Promise<StreamTarget> {
    return invoke<StreamTarget>("stream_target", { gameId });
  },

  async streamGame(gameId: number, host?: string | null): Promise<StreamLaunch> {
    return invoke<StreamLaunch>("stream_game", { gameId, host: host ?? null });
  },

  async moonlightStream(host: string, appName: string): Promise<StreamLaunch> {
    return invoke<StreamLaunch>("moonlight_stream", { host, appName });
  },

  /**
   * Remote play wizard (#179): detected LAN/IPv6 addresses, VPN services,
   * Sunshine state, UPnP gateway and whether direct mode can work. The public
   * IP comparison contacts a public address service; only the wizard runs it.
   */
  async remotePlayStatus(options: { probePublic?: boolean } = {}): Promise<RemotePlayStatus> {
    return invoke<RemotePlayStatus>("remote_play_status", {
      probePublic: options.probePublic ?? false,
    });
  },

  /** The exact ports, protocol and lease shown on the consent screen. */
  async remotePlayPlan(args: { microphone?: boolean; leaseSecs?: number } = {}): Promise<RemotePlayPortPlan> {
    return invoke<RemotePlayPortPlan>("remote_play_plan", {
      microphone: args.microphone ?? null,
      leaseSecs: args.leaseSecs ?? null,
    });
  },

  /**
   * Map the ports. `confirm` is the explicit consent the wizard collected; a
   * false value is refused by the backend.
   */
  async remotePlayEnable(args: {
    microphone?: boolean;
    leaseSecs?: number;
    confirm: boolean;
  }): Promise<RemotePlayReport> {
    return invoke<RemotePlayReport>("remote_play_enable", {
      microphone: args.microphone ?? null,
      leaseSecs: args.leaseSecs ?? null,
      confirm: args.confirm,
    });
  },

  async remotePlayVerify(): Promise<RemotePlayVerification> {
    return invoke<RemotePlayVerification>("remote_play_verify");
  },

  /** Re-add mappings whose lease is close to expiry. */
  async remotePlayRefresh(): Promise<RemotePlayReport> {
    return invoke<RemotePlayReport>("remote_play_refresh");
  },

  /** Remove every Ludex mapping and verify the deletion. */
  async remotePlayDisable(): Promise<RemotePlayCleanup> {
    return invoke<RemotePlayCleanup>("remote_play_disable");
  },

  /* ------------------ multiple servers and accounts (#24) ---------------- */

  async listServers(): Promise<ServerList> {
    return invoke<ServerList>("list_servers");
  },

  async saveServer(args: {
    id?: string | null;
    label: string;
    url: string;
    username?: string | null;
    token?: string | null;
  }): Promise<ServerList> {
    return invoke<ServerList>("save_server", {
      id: args.id ?? null,
      label: args.label,
      url: args.url,
      username: args.username ?? null,
      token: args.token ?? null,
    });
  },

  async removeServer(id: string): Promise<ServerList> {
    return invoke<ServerList>("remove_server", { id });
  },

  async switchServer(id: string): Promise<ServerList> {
    return invoke<ServerList>("switch_server", { id });
  },

  async testServer(url: string, token?: string | null): Promise<ServerTest> {
    return invoke<ServerTest>("test_server", { url, token: token ?? null });
  },

  /* --------------------- desktop SSO handoff (#157) ---------------------- */

  /**
   * Opens `{server}/#/login?desktop_state=…` (or `/#/setup` when `page` is
   * `"setup"`) in the system browser. No local port is opened; the app then
   * polls the claim endpoint.
   *
   * `serverUrl` signs in to a candidate server the first-run wizard has not
   * saved yet (#175); without it the active settings URL is used.
   */
  async oidcLoginStart(serverUrl?: string, page?: OidcLoginPage): Promise<OidcLoginStart> {
    if (!isNative()) throw nativeUnavailable();
    const args: Record<string, unknown> = {};
    if (serverUrl) args.serverUrl = serverUrl;
    if (page) args.page = page;
    return invoke<OidcLoginStart>("oidc_login_start", args);
  },

  /** Waits for the web page to hand the session back (up to ~5 minutes). */
  async oidcLoginPoll(sessionId: string): Promise<OidcLoginPoll> {
    if (!isNative()) throw nativeUnavailable();
    return invoke<OidcLoginPoll>("oidc_login_poll", { sessionId });
  },

  /** Stops an in-flight poll; the attempt resolves as `cancelled`. */
  async oidcLoginCancel(sessionId: string): Promise<void> {
    if (!isNative()) return;
    await invoke<null>("oidc_login_cancel", { sessionId });
  },

  /**
   * Opens an http(s) address in the system browser. The webview cannot open a
   * second window itself, and `openPath` only accepts files.
   */
  async openExternalUrl(url: string): Promise<void> {
    if (!isNative()) throw nativeUnavailable();
    await invoke<null>("open_external_url", { url });
  },

  /* -------------------------- in-game overlay (#144) ----------------------- */

  /** Current overlay settings, running game and native listener status. */
  async overlayStatus(): Promise<OverlayStatus | null> {
    if (!isNative()) return null;
    try {
      return await invoke<OverlayStatus>("overlay_status");
    } catch {
      return null;
    }
  },

  /**
   * Persist a partial overlay change and apply it live (no restart). Only the
   * named fields are touched, so two panels cannot overwrite each other.
   */
  async setOverlaySettings(patch: OverlaySettingsPatch): Promise<OverlayStatus> {
    return invoke<OverlayStatus>("set_overlay_settings", { settings: patch });
  },

  /**
   * Open the overlay. `forceWindow` (desktop #228) skips the "main window is
   * focused, draw in-app" shortcut and returns the floating-window facts, so
   * Settings can prove the window works instead of trusting a toast. Older
   * desktops ignore the argument and only return the status.
   */
  async openOverlay(options?: { forceWindow?: boolean }): Promise<OverlayOpenResult> {
    if (!options?.forceWindow) return invoke<OverlayOpenResult>("open_overlay");
    return invoke<OverlayOpenResult>("open_overlay", { forceWindow: true });
  },

  /** Close the overlay and hand focus back to the game/main window. */
  async closeOverlay(): Promise<OverlayStatus> {
    return invoke<OverlayStatus>("close_overlay");
  },

  /** The game currently running, or null. */
  async overlayGameState(): Promise<OverlayGameState | null> {
    if (!isNative()) return null;
    try {
      return await invoke<OverlayGameState | null>("overlay_game_state");
    } catch {
      return null;
    }
  },

  /** Turn the overlay off (or back on) for one game. */
  async setOverlayGameDisabled(gameId: number, disabled: boolean): Promise<OverlayStatus> {
    return invoke<OverlayStatus>("set_overlay_game_disabled", { gameId, disabled });
  },

  /** Bring the main window forward on Big Picture and close the overlay. */
  async overlayShowBigPicture(): Promise<void> {
    if (!isNative()) return;
    await invoke<null>("overlay_show_big_picture");
  },

  /** The desktop asked the main window to show the in-app overlay. */
  async onOverlayOpen(handler: () => void): Promise<() => void> {
    return listen<null>("overlay://open", () => handler());
  },

  async onOverlayClose(handler: () => void): Promise<() => void> {
    return listen<null>("overlay://close", () => handler());
  },

  /** Live settings/status update after `set_overlay_settings`. */
  async onOverlaySettings(handler: (status: OverlayStatus) => void): Promise<() => void> {
    return listen<OverlayStatus>("overlay://settings", handler);
  },

  /** "Open Big Picture" from the overlay: the path the main window must open. */
  async onOverlayNavigate(handler: (path: string) => void): Promise<() => void> {
    return listen<string>("overlay://navigate", handler);
  },

  /* ------------- opt-in diagnostics and crash reports (#171) ------------- */

  /** Local consent, install id and stored (already redacted) reports. */
  async diagnosticsStatus(): Promise<DiagnosticsStatus> {
    if (!isNative()) throw nativeUnavailable();
    return invoke<DiagnosticsStatus>("diagnostics_status");
  },

  /** Toggle the opt-in. Turning it off clears local reports and the id. */
  async setDiagnosticsEnabled(enabled: boolean): Promise<DiagnosticsStatus> {
    if (!isNative()) throw nativeUnavailable();
    return invoke<DiagnosticsStatus>("set_diagnostics_enabled", { enabled });
  },

  /** Exact payload a send would use, for the "what will be sent" view. */
  async diagnosticsPreview(reportId?: string): Promise<DiagnosticsPreview> {
    if (!isNative()) throw nativeUnavailable();
    return invoke<DiagnosticsPreview>("diagnostics_preview", { reportId: reportId ?? null });
  },

  /** Explicitly send one report. Refused while the toggle is off. */
  async diagnosticsSend(reportId: string): Promise<DiagnosticsSendOutcome> {
    if (!isNative()) throw nativeUnavailable();
    return invoke<DiagnosticsSendOutcome>("diagnostics_send", { reportId });
  },

  /** Delete every report stored on this device. */
  async diagnosticsDeleteReports(): Promise<void> {
    if (!isNative()) return;
    await invoke<null>("diagnostics_delete_reports");
  },

  /** Record a web-view error locally; never uploads. */
  async diagnosticsRecordError(kind: string, summary: string, stack?: string | null): Promise<void> {
    if (!isNative()) return;
    await invoke<null>("diagnostics_record_error", { kind, summary, command: null, stack: stack ?? null });
  },
};

async function listen<T>(event: string, handler: (payload: T) => void): Promise<() => void> {
  if (!isNative()) return () => {};
  const { listen: on } = await import("@tauri-apps/api/event");
  const unlisten = await on<T>(event, (e) => handler(e.payload));
  return unlisten;
}

export const DEFAULT_LOCAL_SETTINGS: LocalSettings = {
  mode: "local",
  serverUrl: "",
  token: null,
  gamesDir: null,
  installDir: "",
  installRootConfirmed: false,
  downloadDir: "",
  locations: [],
  serverPort: 0,
  streamInstall: true,
  downloadPolicy: "automatic",
  graphicsMode: "auto",
  serverFileCache: true,
  serverFileCacheBudgetGb: 50,
  downloadStaging: "installVolume",
  downloadStagingConfirmed: true,
  keepArchives: false,
  archivePasswords: [],
  bandwidthLimitKib: 0,
  downloadStallTimeoutSecs: 30,
  downloadRetryWindowSecs: 21600,
  autoResumeDownloads: true,
  keepAwakeAfterMinutes: 5,
  downloadConcurrency: 1,
  shaderPrepAfterInstall: false,
  shaderPrepBudgetSecs: 180,
  shaderPrep: {},
  closeToTray: true,
  nativeTitleBar: false,
  launchAtLogin: false,
  startMinimized: false,
  updateChannel: "stable",
  checkUpdatesOnStartup: true,
  lastUpdateCheckAt: null,
  skippedUpdateVersion: null,
  notifiedUpdateVersion: null,
  discordPresence: false,
  discordClientId: "",
  installerSilentArgs: [],
  installerTimeoutSecs: 600,
  steamRoot: "",
  compatUmuPath: "",
  compatProtonPath: "",
  compatWinePath: "",
  defaultLaunchMode: "auto",
  ludusaviManifestPath: "",
  ludusaviBinary: "",
  ludusaviManifestAutoUpdate: true,
  ludusaviManifestUrl: "",
  cloudAutoSync: true,
  cloudDeviceId: "",
  cloudDeviceLabel: null,
  deviceId: "",
  deviceName: null,
  servers: [],
  activeServerId: "",
  sunshineAppsPath: "",
  sunshineConfPath: "",
  moonlightBinary: "",
  moonlightConfigPath: "",
  moonlightHost: "",
  consoleMode: false,
  consoleAppName: "Ludex",
  consoleFullscreen: true,
  consoleExitShortcut: "f12",
  consolePerGameApps: false,
  gamevaultRoots: [],
  gamevaultScanDepth: 6,
  launcherSources: ALL_LAUNCHER_IDS,
  overlayEnabled: true,
  overlayTrigger: "doubleHome",
  overlayOpacity: 0.92,
  overlayScale: 1,
  overlayTabs: ["game", "library", "downloads", "achievements"],
  overlayDisabledGames: [],
  diagnosticsEnabled: false,
  diagnosticsInstallId: "",
};
