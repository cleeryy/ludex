import { ApiError } from "@/lib/http";
import { USING_MOCKS } from "@/lib/flags";
import { activeStorageScope, legacyTokenKey } from "@/lib/server-storage";
import { mockApi } from "@/lib/mock";
import {
  PREFERENCES_SCHEMA_VERSION,
  type AccountPreferences,
  type PreferencesResponse,
} from "@/lib/preferences";
import { t } from "@/lib/i18n";
import { toSafeUrl, originOf, type SafeUrl } from "@/lib/safe-url";
import { CONTROLLER_PRESETS, presetProfile } from "@/lib/controller-profiles";
import type {
  AchievementScanReport,
  ActivityPage,
  AdminBulkJob,
  AdminBulkRequest,
  AdminBulkResponse,
  AdminGamesQuery,
  AdminGamesResponse,
  DeleteGameResponse,
  AuthResult,
  AuthSession,
  BackupCreated,
  BackupCreateInput,
  BackupList,
  BackupRestoreInput,
  BackupRestoreResult,
  BackupVerification,
  CacheOverview,
  Collection,
  CollectionGamesResponse,
  CollectionImportInput,
  CollectionImportResult,
  CollectionInput,
  CollectionShareLink,
  CreateCollectionShareInput,
  CompleteUploadResponse,
  ControllerProfile,
  ControllerProfileEntry,
  ControllerProfilesResponse,
  DesktopDownload,
  DesktopHandoff,
  DeviceApproval,
  DevicePairing,
  DesktopPlatform,
  DiagnosticsPage,
  CreatedInvitation,
  Emulator,
  EmulatorDefault,
  EmulatorLaunch,
  ExtractStatus,
  Friend,
  FriendRequest,
  FriendRequestInput,
  FriendsPresenceResponse,
  FriendsResponse,
  GameAchievements,
  GameDetail,
  GameList,
  GameListQuery,
  GamePatch,
  GameSummary,
  GameVersionsResponse,
  DeleteVersionResponse,
  IngestJob,
  IngestStats,
  Invitation,
  InvitationPreview,
  LibraryFile,
  LibraryHealthActionInput,
  LibraryHealthActionResult,
  LibraryHealthResponse,
  LibraryHealthStartResponse,
  LibraryStats,
  Device,
  MetadataApplyInput,
  MetadataCandidates,
  MetadataProvider,
  MetadataProviderInput,
  MfaStatus,
  NewsPost,
  NotificationPage,
  NotificationPrefs,
  NotificationReadResponse,
  OidcAdminResponse,
  OidcSettingsInput,
  ObservabilitySnapshot,
  ObservabilityWindow,
  OidcTestResult,
  PresenceHeartbeat,
  PresenceStateResponse,
  ProfilePatch,
  PlatformInfo,
  ProgressState,
  ProviderTestResult,
  PublicProfile,
  PublicProfileResponse,
  RecompCandidatesResponse,
  RemoteInstall,
  RecoveryCodes,
  ResetPasswordResult,
  Role,
  SaveDeleteReport,
  SaveSnapshot,
  GlobalSavePage,
  GlobalSavesQuery,
  PromoteSaveResponse,
  ScanStatus,
  ServerAdminSettings,
  ServerConfig,
  SetupStatus,
  SuggestResponse,
  TotpActivated,
  TotpEnrollment,
  UploadPartResponse,
  UploadSession,
  RomRootOption,
  User,
  UserAchievements,
  GameVirusTotalResponse,
  VirusTotalIntegration,
  VirusTotalKeyInput,
  VirusTotalScanRequest,
  VirusTotalScanResponse,
  VirusTotalRescanInput,
  VirusTotalRescanStatus,
  VirusTotalTestResult,
  VirusTotalUploadRequest,
} from "@/lib/types";

/* --------------------------------------------------------------------------
   One API surface for both adapters. `USING_MOCKS` is true in dev unless
   VITE_USE_MOCKS=false, and false in production unless it is set to true.
   -------------------------------------------------------------------------- */

export { USING_MOCKS };

export const TOKEN_KEY = legacyTokenKey;

let baseUrl = ((import.meta.env.VITE_API_URL as string | undefined) ?? "").replace(/\/$/, "");

export function setApiBase(url: string | null | undefined) {
  baseUrl = (url ?? "").replace(/\/$/, "");
}

export function getApiBase(): string {
  return baseUrl;
}

/**
 * Media and file URLs come back from the server as origin-relative paths
 * (`/api/media/...`). In Tauri the page origin is `tauri://localhost`, so a
 * bare relative URL would resolve against the webview, not the server. Every
 * image, background, video and download link must pass through this helper.
 *
 * The result is a `SafeUrl`: it went through the scheme/relative-path boundary
 * in `lib/safe-url.ts` (#266), so a hostile value (`javascript:`, `//host`) is
 * `null` instead of something a browser would navigate to.
 */
export function assetUrl(path: string | null | undefined): SafeUrl | null {
  if (!path) return null;
  if (/^(?:https?:|data:|blob:|demo:)/i.test(path)) return toSafeUrl(path);
  const relative = `${baseUrl}${path.startsWith("/") ? "" : "/"}${path}`;
  return toSafeUrl(relative);
}

/**
 * Tokens are scoped per saved server in the browser (#24) so switching servers
 * never reuses another server's session. The desktop app keeps its token in
 * `settings.json` (0600) and the profile copies in the OS keychain, so it keeps
 * using the legacy key here.
 */
export const tokenStore = {
  get(): string | null {
    const scoped = activeStorageScope();
    if (scoped) return localStorage.getItem(scoped.tokenKey) ?? localStorage.getItem(TOKEN_KEY);
    return localStorage.getItem(TOKEN_KEY);
  },
  set(token: string) {
    const scoped = activeStorageScope();
    localStorage.setItem(scoped ? scoped.tokenKey : TOKEN_KEY, token);
  },
  clear() {
    const scoped = activeStorageScope();
    if (scoped) localStorage.removeItem(scoped.tokenKey);
    localStorage.removeItem(TOKEN_KEY);
  },
};

export const UNAUTHORIZED_EVENT = "ludex:unauthorized";

/**
 * A server that accepts the connection but never answers must not leave the
 * boot screen (or any query) pending forever (#237). Every request engine in
 * this module gives up after this delay and reports a `timeout` ApiError.
 */
export const REQUEST_TIMEOUT_MS = 30_000;

type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  /** Multipart body; the browser sets its boundary. Takes precedence over `body`. */
  form?: FormData;
  query?: Record<string, string | number | boolean | undefined | null>;
  auth?: boolean;
  /** Extra request headers, e.g. `If-Match` for the preference document. */
  headers?: Record<string, string>;
  /**
   * Public route (#9/#173): never attach the session token and never sign the
   * account out on a 401, which there only means "wrong share password".
   */
  public?: boolean;
};

const timeoutError = (): ApiError =>
  new ApiError(
    0,
    "timeout",
    t("The server did not answer. Check that it is running, then try again."),
  );

function buildUrl(path: string, query?: RequestOptions["query"]): string {
  const url = `${baseUrl}/api${path}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

/** One JSON request for both adapters; exported for the thin domain clients (#237). */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json", ...options.headers };
  const token = tokenStore.get();
  if (!options.public && options.auth !== false && token) headers.Authorization = `Bearer ${token}`;
  if (options.body !== undefined && !options.form) headers["Content-Type"] = "application/json";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(buildUrl(path, options.query), {
      method: options.method ?? "GET",
      headers,
      body: options.form ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
      signal: controller.signal,
    });
  } catch {
    // An abort here is always our own deadline: there is no caller-supplied
    // signal yet, so a rejected fetch after the timer fired is a timeout.
    if (controller.signal.aborted) throw timeoutError();
    throw new ApiError(0, "network_error", t("Cannot reach the server. Check that it is running and the address is correct."));
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 401 && !options.public) {
    tokenStore.clear();
    window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const envelope = payload as { error?: { code?: string; message?: string } } | null;
    throw new ApiError(
      response.status,
      envelope?.error?.code ?? "request_failed",
      envelope?.error?.message ?? `Request failed with status ${response.status}`,
    );
  }

  return payload as T;
}

/**
 * Public fetch for the share routes (#9/#173): the same decoding and error
 * envelope, without the bearer token and without the global sign-out on a 401.
 */
export function publicRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return request<T>(path, { ...options, public: true });
}

/** Multipart upload through the one request engine (timeout and 401 policy shared). */
export function formRequest<T>(path: string, form: FormData, method: "POST" | "PUT" | "PATCH" = "POST"): Promise<T> {
  return request<T>(path, { method, form });
}

/** Result of probing a candidate server before it is saved (#24). */
export interface HealthProbe {
  /** The server answered HTTP, whatever the status. */
  reachable: boolean;
  status: number | null;
  version: string | null;
  latencyMs: number;
}

/**
 * `GET {base}/api/health` against a candidate server. The probe targets a URL
 * that is not the active API base yet, so it cannot go through `request`; the
 * fetch still lives here so screens never build an endpoint.
 */
export async function probeHealth(
  base: string,
  token: string | null,
  timeoutMs = 8_000,
): Promise<HealthProbe> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${base}/api/health`, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      signal: controller.signal,
    });
    const latencyMs = Date.now() - started;
    const payload = (await response.json().catch(() => null)) as { version?: string } | null;
    return { reachable: true, status: response.status, version: payload?.version ?? null, latencyMs };
  } catch {
    return { reachable: false, status: null, version: null, latencyMs: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Authenticated file download (#169, #26): fetch, the shared 401 policy and a
 * browser save. No request timeout: a backup or a save archive can legitimately
 * take minutes, and aborting it would truncate the file.
 */
async function downloadFile(
  path: string,
  fallbackName: string,
  init?: { method?: "GET" | "POST"; body?: unknown },
): Promise<void> {
  const token = tokenStore.get();
  let response: Response;
  try {
    response = await fetch(buildUrl(path), {
      method: init?.method ?? "GET",
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError(0, "network_error", t("Cannot reach the server. Check that it is running."));
  }
  if (response.status === 401) {
    tokenStore.clear();
    window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
  }
  if (!response.ok) {
    throw new ApiError(response.status, "download_failed", saveErrorMessage(response.status));
  }
  const blob = await response.blob();
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const filename = filenameFromDisposition(disposition) ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

const query = (q: GameListQuery): Record<string, string | number | boolean | undefined> => ({
  q: q.q,
  genre: q.genre,
  state: q.state,
  bookmarked: q.bookmarked,
  earlyAccess: q.earlyAccess,
  yearFrom: q.yearFrom,
  yearTo: q.yearTo,
  players: q.players,
  playtimeMin: q.playtimeMin,
  playtimeMax: q.playtimeMax,
  minRating: q.minRating,
  provider: q.provider,
  platform: q.platform,
  kind: q.kind,
  sort: q.sort,
  order: q.order,
  page: q.page,
  limit: q.limit,
});

export const api = {
  setupStatus(): Promise<SetupStatus> {
    return USING_MOCKS ? mockApi.setupStatus() : request<SetupStatus>("/setup/status", { auth: false });
  },
  setup(body: { username: string; password: string; serverName?: string }): Promise<AuthResult> {
    return USING_MOCKS ? mockApi.setup(body) : request<AuthResult>("/setup", { method: "POST", body, auth: false });
  },
  health(): Promise<{ status: string; version: string; uptimeSeconds: number }> {
    return USING_MOCKS ? mockApi.health() : request<{ status: string; version: string; uptimeSeconds: number }>("/health", { auth: false });
  },
  config(): Promise<ServerConfig> {
    return USING_MOCKS ? mockApi.config() : request<ServerConfig>("/config", { auth: false });
  },
  /**
   * Where the browser sends the user to start OIDC (#175). The URL goes through
   * `assetUrl` so a hostile base cannot redirect off-origin (#266).
   */
  oidcStartUrl(): SafeUrl | null {
    return assetUrl("/api/auth/oidc/start");
  },
  /** Origin that owns the desktop handoff redirect; the local page as fallback. */
  serverOrigin(fallback: string): string | null {
    return originOf(baseUrl, fallback);
  },
  /** Prometheus endpoint shown on the admin observability page (#266 sink). */
  metricsUrl(): SafeUrl | null {
    return toSafeUrl(`${baseUrl}/metrics`);
  },
  /**
   * Public desktop download metadata (#164): installer links for the requested
   * platform (or every asset), the release page and checksums. Never carries a
   * token so the page works logged out.
   */
  desktopDownload(platform?: DesktopPlatform): Promise<DesktopDownload> {
    return USING_MOCKS
      ? mockApi.desktopDownload(platform)
      : request<DesktopDownload>("/desktop/download", { auth: false, query: { platform } });
  },

  /* admin diagnostics (#171) */
  listDiagnostics(limit = 50, before?: number): Promise<DiagnosticsPage> {
    if (USING_MOCKS) {
      return Promise.resolve({
        items: [],
        nextBefore: null,
        total: 0,
        byVersion: [],
        byKind: [],
        byPlatform: [],
        retentionDays: 90,
      });
    }
    return request<DiagnosticsPage>("/diagnostics", { query: { limit, before } });
  },
  deleteDiagnosticsReport(id: number): Promise<void> {
    if (USING_MOCKS) return Promise.resolve();
    return request<void>(`/diagnostics/${id}`, { method: "DELETE" });
  },

  /* auth */
  login(body: { username: string; password: string }): Promise<AuthResult> {
    return USING_MOCKS ? mockApi.login(body) : request<AuthResult>("/auth/login", { method: "POST", body, auth: false });
  },
  me(): Promise<User> {
    if (USING_MOCKS) return mockApi.me(tokenStore.get());
    return request<{ user: User }>("/auth/me").then((r) => r.user);
  },
  logout(): Promise<void> {
    if (USING_MOCKS) return Promise.resolve();
    return request("/auth/logout", { method: "POST" });
  },
  oidcExchange(code: string): Promise<AuthResult> {
    return USING_MOCKS
      ? mockApi.oidcExchange(code)
      : request<AuthResult>("/auth/oidc/exchange", { method: "POST", body: { code }, auth: false });
  },
  /**
   * Desktop handoff (#157): binds the current web session to the state the
   * desktop app generated. Returns only the expiry; the desktop claims the
   * one-time code itself.
   */
  createDesktopHandoff(state: string): Promise<DesktopHandoff> {
    return USING_MOCKS
      ? mockApi.createDesktopHandoff(tokenStore.get(), state)
      : request<DesktopHandoff>("/auth/desktop-handoff", { method: "POST", body: { state } });
  },
  /** Claim the one-time code for an approved handoff state (M6-B poll path). */
  claimDesktopHandoff(state: string): Promise<{ code: string; expiresAt: string }> {
    return USING_MOCKS
      ? mockApi.claimDesktopHandoff(state)
      : request<{ code: string; expiresAt: string }>("/auth/desktop-handoff/claim", {
          method: "POST",
          body: { state },
          auth: false,
        });
  },
  /** Start device pairing (M6-B): public, mints the 6-char code + poll state. */
  createDevicePairing(): Promise<DevicePairing> {
    return USING_MOCKS
      ? mockApi.createDevicePairing()
      : request<DevicePairing>("/auth/device", { method: "POST", body: {}, auth: false });
  },
  /** Approve a pairing code with the current session (M6-B). */
  approveDevicePairing(code: string): Promise<DeviceApproval> {
    return USING_MOCKS
      ? mockApi.approveDevicePairing(tokenStore.get(), code)
      : request<DeviceApproval>("/auth/device/approve", { method: "POST", body: { code } });
  },
  changePassword(body: { currentPassword: string; newPassword: string }): Promise<void> {
    return USING_MOCKS
      ? mockApi.changePassword(tokenStore.get(), body)
      : request("/auth/change-password", { method: "POST", body });
  },
  /** Self-service wizard preference (#119); returns the refreshed account. */
  updateOnboarding(body: { completed?: boolean; step?: number }): Promise<User> {
    return USING_MOCKS
      ? mockApi.updateOnboarding(tokenStore.get(), body)
      : request<{ user: User }>("/auth/onboarding", { method: "PUT", body }).then((r) => r.user);
  },
  /** Account interface language (#188). `null` inherits the server/browser. */
  updateAccountProfile(body: { locale: string | null }): Promise<User> {
    return USING_MOCKS
      ? mockApi.updateAccountProfile(tokenStore.get(), body)
      : request<User>("/account/profile", { method: "PATCH", body });
  },

  /* admin server (#188) */
  adminServer(): Promise<ServerAdminSettings> {
    return USING_MOCKS ? mockApi.adminServer(tokenStore.get()) : request<ServerAdminSettings>("/admin/server");
  },
  saveAdminServer(body: { defaultLocale: string }): Promise<ServerAdminSettings> {
    return USING_MOCKS
      ? mockApi.saveAdminServer(tokenStore.get(), body)
      : request<ServerAdminSettings>("/admin/server", { method: "PUT", body });
  },

  /* admin OIDC (#103) */
  adminOidc(): Promise<OidcAdminResponse> {
    return USING_MOCKS ? mockApi.adminOidc(tokenStore.get()) : request<OidcAdminResponse>("/admin/oidc");
  },
  saveOidcSettings(body: OidcSettingsInput): Promise<OidcAdminResponse> {
    return USING_MOCKS
      ? mockApi.saveOidcSettings(tokenStore.get(), body)
      : request<OidcAdminResponse>("/admin/oidc", { method: "PUT", body });
  },
  testOidcSettings(body: OidcSettingsInput): Promise<OidcTestResult> {
    return USING_MOCKS
      ? mockApi.testOidcSettings(tokenStore.get(), body)
      : request<OidcTestResult>("/admin/oidc/test", { method: "POST", body });
  },
  resetOidcSettings(): Promise<OidcAdminResponse> {
    return USING_MOCKS
      ? mockApi.resetOidcSettings(tokenStore.get())
      : request<OidcAdminResponse>("/admin/oidc/reset", { method: "POST" });
  },

  /* admin observability (#170) */
  adminObservability(window: ObservabilityWindow): Promise<ObservabilitySnapshot> {
    return USING_MOCKS
      ? mockApi.adminObservability(tokenStore.get(), window)
      : request<ObservabilitySnapshot>("/admin/observability", { query: { window } });
  },

  /* admin metadata providers (#28) */
  adminMetadataProviders(): Promise<MetadataProvider[]> {
    return USING_MOCKS
      ? mockApi.adminMetadataProviders(tokenStore.get())
      : request<MetadataProvider[]>("/admin/metadata-providers");
  },
  createMetadataProvider(body: MetadataProviderInput): Promise<MetadataProvider> {
    return USING_MOCKS
      ? mockApi.createMetadataProvider(tokenStore.get(), body)
      : request<MetadataProvider>("/admin/metadata-providers", { method: "POST", body });
  },
  updateMetadataProvider(id: number, body: MetadataProviderInput): Promise<MetadataProvider> {
    return USING_MOCKS
      ? mockApi.updateMetadataProvider(tokenStore.get(), id, body)
      : request<MetadataProvider>(`/admin/metadata-providers/${id}`, { method: "PUT", body });
  },
  deleteMetadataProvider(id: number): Promise<void> {
    return USING_MOCKS
      ? mockApi.deleteMetadataProvider(tokenStore.get(), id)
      : request(`/admin/metadata-providers/${id}`, { method: "DELETE" });
  },
  reorderMetadataProviders(ids: number[]): Promise<MetadataProvider[]> {
    return USING_MOCKS
      ? mockApi.reorderMetadataProviders(tokenStore.get(), ids)
      : request<MetadataProvider[]>("/admin/metadata-providers/reorder", { method: "POST", body: { ids } });
  },
  testMetadataProvider(id: number, body: { title: string; year?: number }): Promise<ProviderTestResult> {
    return USING_MOCKS
      ? mockApi.testMetadataProvider(tokenStore.get(), id, body)
      : request<ProviderTestResult>(`/admin/metadata-providers/${id}/test`, { method: "POST", body });
  },

  /* admin VirusTotal (#224) */
  adminVirusTotal(): Promise<VirusTotalIntegration> {
    return USING_MOCKS
      ? mockApi.adminVirusTotal(tokenStore.get())
      : request<VirusTotalIntegration>("/admin/integrations/virustotal");
  },
  saveVirusTotalKey(body: VirusTotalKeyInput): Promise<VirusTotalIntegration> {
    return USING_MOCKS
      ? mockApi.saveVirusTotalKey(tokenStore.get(), body)
      : request<VirusTotalIntegration>("/admin/integrations/virustotal", { method: "PUT", body });
  },
  deleteVirusTotalKey(): Promise<VirusTotalIntegration> {
    return USING_MOCKS
      ? mockApi.deleteVirusTotalKey(tokenStore.get())
      : request<VirusTotalIntegration>("/admin/integrations/virustotal", { method: "DELETE" });
  },
  /**
   * Checks the key. `apiKey` is only sent for an unsaved key: the form tests
   * what is typed before replacing a working key.
   */
  adminVirusTotalRescan(): Promise<VirusTotalRescanStatus> {
    return USING_MOCKS
      ? mockApi.adminVirusTotalRescan(tokenStore.get())
      : request<VirusTotalRescanStatus>("/admin/integrations/virustotal/rescan");
  },
  saveVirusTotalRescan(body: VirusTotalRescanInput): Promise<VirusTotalRescanStatus> {
    return USING_MOCKS
      ? mockApi.saveVirusTotalRescan(tokenStore.get(), body)
      : request<VirusTotalRescanStatus>("/admin/integrations/virustotal/rescan", {
          method: "PUT",
          body,
        });
  },
  /** Runs one pass now on the server; never uploads and honours the quota. */
  runVirusTotalRescan(): Promise<VirusTotalRescanStatus> {
    return USING_MOCKS
      ? mockApi.runVirusTotalRescan(tokenStore.get())
      : request<VirusTotalRescanStatus>("/admin/integrations/virustotal/rescan/run", {
          method: "POST",
        });
  },
  testVirusTotalKey(apiKey?: string): Promise<VirusTotalTestResult> {
    const body = apiKey?.trim() ? { apiKey: apiKey.trim() } : undefined;
    return USING_MOCKS
      ? mockApi.testVirusTotalKey(tokenStore.get(), body)
      : request<VirusTotalTestResult>("/admin/integrations/virustotal/test", { method: "POST", body });
  },
  scanVirusTotal(body: VirusTotalScanRequest): Promise<VirusTotalScanResponse> {
    return USING_MOCKS
      ? mockApi.scanVirusTotal(tokenStore.get(), body)
      : request<VirusTotalScanResponse>("/admin/virustotal/scan", { method: "POST", body });
  },
  /**
   * Public-sharing upload of one archive (#224). Gated in the UI by consent and
   * the size limit; the request repeats the consent so the server can refuse
   * a call that was not made from the warning dialog.
   */
  uploadVirusTotalVersion(body: VirusTotalUploadRequest): Promise<VirusTotalScanResponse> {
    const payload = {
      versionId: body.versionId,
      mode: "upload" as const,
      confirmUpload: true,
      iUnderstand: body.iUnderstand,
    };
    return USING_MOCKS
      ? mockApi.uploadVirusTotalVersion(tokenStore.get(), body)
      : request<VirusTotalScanResponse>("/admin/virustotal/scan", { method: "POST", body: payload });
  },
  gameVirusTotal(gameId: number): Promise<GameVirusTotalResponse> {
    return USING_MOCKS
      ? mockApi.gameVirusTotal(tokenStore.get(), gameId)
      : request<GameVirusTotalResponse>(`/games/${gameId}/virustotal`);
  },

  /* admin backups (#169) */
  adminBackups(): Promise<BackupList> {
    return USING_MOCKS ? mockApi.adminBackups(tokenStore.get()) : request<BackupList>("/admin/backups");
  },
  createAdminBackup(body: BackupCreateInput): Promise<BackupCreated> {
    return USING_MOCKS
      ? mockApi.createAdminBackup(tokenStore.get(), body)
      : request<BackupCreated>("/admin/backups", { method: "POST", body });
  },
  verifyAdminBackup(name: string): Promise<BackupVerification> {
    return USING_MOCKS
      ? mockApi.verifyAdminBackup(tokenStore.get(), name)
      : request<BackupVerification>(`/admin/backups/${encodeURIComponent(name)}/verify`, { method: "POST" });
  },
  restoreAdminBackup(name: string, body: BackupRestoreInput): Promise<BackupRestoreResult> {
    return USING_MOCKS
      ? mockApi.restoreAdminBackup(tokenStore.get(), name, body)
      : request<BackupRestoreResult>(`/admin/backups/${encodeURIComponent(name)}/restore`, { method: "POST", body });
  },
  deleteAdminBackup(name: string, confirm: string): Promise<void> {
    return USING_MOCKS
      ? mockApi.deleteAdminBackup(tokenStore.get(), name, confirm)
      : request(`/admin/backups/${encodeURIComponent(name)}`, { method: "DELETE", query: { confirm } });
  },
  /** Streams the archive through an authenticated fetch, then saves it. */
  async downloadAdminBackup(name: string): Promise<void> {
    if (USING_MOCKS) {
      await mockApi.downloadAdminBackup(tokenStore.get(), name);
      return;
    }
    await downloadFile(`/admin/backups/${encodeURIComponent(name)}/download`, name);
  },

  /* extracted cache (#231) */
  /**
   * Budget, usage and ready entries of the server's extracted cache. The
   * overview is honest when the feature is off: `enabled: false`, no entries.
   */
  extractedCache(): Promise<CacheOverview> {
    return USING_MOCKS
      ? mockApi.extractedCache(tokenStore.get())
      : request<CacheOverview>("/admin/extracted-cache");
  },
  /**
   * Starts (or joins) the extraction of one version's archive. Calling it
   * again is the status poll: the server dedupes a concurrent request, so the
   * same route reports `queued`/`extracting`/`ready`/`failed`.
   */
  extractVersion(versionId: number): Promise<ExtractStatus> {
    return USING_MOCKS
      ? mockApi.extractVersion(tokenStore.get(), versionId)
      : request<ExtractStatus>(`/admin/versions/${versionId}/extract`, { method: "POST" });
  },
  /** Drops one cache entry. `409 cache_entry_in_use` when it is being served. */
  evictExtractedCache(sha256: string): Promise<void> {
    return USING_MOCKS
      ? mockApi.evictExtractedCache(tokenStore.get(), sha256)
      : request(`/admin/extracted-cache/${encodeURIComponent(sha256)}`, { method: "DELETE" });
  },

  /* games */
  listGames(q: GameListQuery = {}): Promise<GameList> {
    return USING_MOCKS ? mockApi.listGames(q) : request<GameList>("/games", { query: query(q) });
  },
  suggestGames(q: string, limit = 8): Promise<SuggestResponse> {
    return USING_MOCKS
      ? mockApi.suggestGames(q, limit)
      : request<SuggestResponse>("/games/suggest", { query: { q, limit } });
  },
  getGame(id: number): Promise<GameDetail> {
    return USING_MOCKS ? mockApi.getGame(id) : request<GameDetail>(`/games/${id}`);
  },
  /** Native ports that target this dump, supported builds first. */
  gameRecomp(id: number): Promise<RecompCandidatesResponse> {
    return USING_MOCKS
      ? mockApi.gameRecomp(id)
      : request<RecompCandidatesResponse>(`/games/${id}/recomp`);
  },
  randomGame(q: GameListQuery = {}): Promise<GameSummary> {
    return USING_MOCKS ? mockApi.randomGame(q) : request<GameSummary>("/games/random", { query: query(q) });
  },
  patchGame(id: number, patch: GamePatch): Promise<GameDetail> {
    return USING_MOCKS
      ? mockApi.patchGame(tokenStore.get(), id, patch)
      : request<GameDetail>(`/games/${id}`, { method: "PATCH", body: patch });
  },
  refreshMetadata(id: number): Promise<{ queued: boolean }> {
    return USING_MOCKS
      ? mockApi.refreshMetadata(tokenStore.get(), id)
      : request<{ queued: boolean }>(`/games/${id}/refresh-metadata`, { method: "POST" });
  },
  /** Every version of a game, including missing rows (editor, #168). */
  gameVersions(id: number): Promise<GameVersionsResponse> {
    return USING_MOCKS
      ? mockApi.gameVersions(tokenStore.get(), id)
      : request<GameVersionsResponse>(`/games/${id}/versions`);
  },
  /** Pins the version used by downloads, installs and update checks (#168). */
  setDefaultGameVersion(id: number, versionId: number): Promise<GameVersionsResponse> {
    return USING_MOCKS
      ? mockApi.setDefaultGameVersion(tokenStore.get(), id, versionId)
      : request<GameVersionsResponse>(`/games/${id}/versions/default`, {
          method: "PUT",
          body: { versionId },
        });
  },
  /** Deletes one archive (not the game) after explicit confirmation (#168). */
  deleteGameVersion(id: number, versionId: number): Promise<DeleteVersionResponse> {
    return USING_MOCKS
      ? mockApi.deleteGameVersion(tokenStore.get(), id, versionId)
      : request<DeleteVersionResponse>(`/games/${id}/versions/${versionId}`, {
          method: "DELETE",
          query: { confirm: true },
        });
  },
  /**
   * Removes one game from the library (#209, #210).
   *
   * `library` deletes the rows and keeps the files (editor); `archives`
   * deletes the files below the library root first (administrator). Both are
   * explicit and audited.
   */
  deleteGame(id: number, mode: "library" | "archives"): Promise<DeleteGameResponse> {
    return USING_MOCKS
      ? mockApi.deleteGame(tokenStore.get(), id, mode)
      : request<DeleteGameResponse>(`/games/${id}`, {
          method: "DELETE",
          query: { mode, confirm: true },
        });
  },
  /** Paginated admin table (#209); filters and sorting run on the server. */
  adminGames(q: AdminGamesQuery = {}): Promise<AdminGamesResponse> {
    return USING_MOCKS
      ? mockApi.adminGames(tokenStore.get(), q)
      : request<AdminGamesResponse>("/admin/games", {
          query: {
            q: q.q,
            status: q.status,
            provider: q.provider,
            kind: q.kind,
            sort: q.sort,
            order: q.order,
            page: q.page,
            limit: q.limit,
          },
        });
  },
  /** Dry-run preview or execution of a bulk admin action (#209). */
  bulkAdminGames(body: AdminBulkRequest): Promise<AdminBulkResponse> {
    return USING_MOCKS
      ? mockApi.bulkAdminGames(tokenStore.get(), body)
      : request<AdminBulkResponse>("/admin/games/bulk", { method: "POST", body });
  },
  /** Progress of a background bulk archive deletion (#209). */
  adminGamesJob(id: string): Promise<AdminBulkJob> {
    return USING_MOCKS
      ? mockApi.adminGamesJob(tokenStore.get(), id)
      : request<AdminBulkJob>(`/admin/games/jobs/${encodeURIComponent(id)}`);
  },
  /**
   * Manual metadata match (#135): searches the configured providers. Runs
   * only when the editor opens the dialog, never on page load.
   */
  metadataCandidates(
    id: number,
    params: { q?: string; provider?: string; year?: number } = {},
  ): Promise<MetadataCandidates> {
    return USING_MOCKS
      ? mockApi.metadataCandidates(tokenStore.get(), id, params)
      : request<MetadataCandidates>(`/games/${id}/metadata/candidates`, {
          query: { q: params.q, provider: params.provider, year: params.year },
        });
  },
  /** Applies one provider record; returns the updated game detail. */
  applyMetadata(id: number, body: MetadataApplyInput): Promise<GameDetail> {
    return USING_MOCKS
      ? mockApi.applyMetadata(tokenStore.get(), id, body)
      : request<GameDetail>(`/games/${id}/metadata/apply`, { method: "POST", body });
  },
  downloadTicket(id: number, versionId?: number): Promise<{ url: string; expiresAt: string }> {
    if (USING_MOCKS) return Promise.resolve({ url: "", expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() });
    return request<{ url: string; expiresAt: string }>(`/games/${id}/download-ticket`, { method: "POST", body: { versionId } });
  },
  setProgress(id: number, state: ProgressState): Promise<{ state: ProgressState; minutesPlayed: number; lastPlayedAt: string | null }> {
    return USING_MOCKS
      ? mockApi.setProgress(tokenStore.get(), id, state)
      : request<{ state: ProgressState; minutesPlayed: number; lastPlayedAt: string | null }>(`/games/${id}/progress`, { method: "PUT", body: { state } });
  },
  addPlaytime(id: number, minutes: number): Promise<{ state: ProgressState; minutesPlayed: number; lastPlayedAt: string | null }> {
    return USING_MOCKS
      ? mockApi.addPlaytime(tokenStore.get(), id, minutes)
      : request<{ state: ProgressState; minutesPlayed: number; lastPlayedAt: string | null }>(`/games/${id}/playtime`, { method: "POST", body: { minutes } });
  },
  setBookmark(id: number, bookmarked: boolean): Promise<{ bookmarked: boolean }> {
    return USING_MOCKS
      ? mockApi.setBookmark(tokenStore.get(), id, bookmarked)
      : request<{ bookmarked: boolean }>(`/games/${id}/bookmark`, { method: "PUT", body: { bookmarked } });
  },
  stats(): Promise<LibraryStats> {
    return USING_MOCKS ? mockApi.stats(tokenStore.get()) : request<LibraryStats>("/stats");
  },

  /* users */
  listUsers(): Promise<User[]> {
    return USING_MOCKS ? mockApi.listUsers(tokenStore.get()) : request<User[]>("/users");
  },
  createUser(body: { username: string; password: string; email?: string | null; role: Role }): Promise<User> {
    return USING_MOCKS
      ? mockApi.createUser(tokenStore.get(), body)
      : request<User>("/users", { method: "POST", body });
  },
  updateUser(
    id: number,
    patch: {
      username?: string;
      email?: string | null;
      password?: string;
      role?: Role;
      activated?: boolean;
      ageLimit?: number | null;
    },
  ): Promise<User> {
    return USING_MOCKS
      ? mockApi.updateUser(tokenStore.get(), id, patch)
      : request<User>(`/users/${id}`, { method: "PATCH", body: patch });
  },
  deleteUser(id: number): Promise<void> {
    return USING_MOCKS ? mockApi.deleteUser(tokenStore.get(), id) : request(`/users/${id}`, { method: "DELETE" });
  },

  /* library */
  scanStatus(): Promise<ScanStatus> {
    return USING_MOCKS ? mockApi.scanStatus(tokenStore.get()) : request<ScanStatus>("/library/scan");
  },
  startScan(): Promise<{ started: boolean }> {
    return USING_MOCKS ? mockApi.startScan(tokenStore.get()) : request<{ started: boolean }>("/library/scan", { method: "POST" });
  },
  folders(): Promise<{ gamesDir: string; mediaDir: string; dataDir: string }> {
    return USING_MOCKS ? mockApi.folders(tokenStore.get()) : request<{ gamesDir: string; mediaDir: string; dataDir: string }>("/library/folders");
  },

  /* library health (#165) */
  libraryHealth(params?: {
    severity?: string;
    category?: string;
    limit?: number;
    offset?: number;
  }): Promise<LibraryHealthResponse> {
    if (USING_MOCKS) return mockApi.libraryHealth(tokenStore.get(), params);
    const query = new URLSearchParams();
    if (params?.severity) query.set("severity", params.severity);
    if (params?.category) query.set("category", params.category);
    if (params?.limit !== undefined) query.set("limit", String(params.limit));
    if (params?.offset !== undefined) query.set("offset", String(params.offset));
    const suffix = query.toString();
    return request<LibraryHealthResponse>(`/admin/health/library${suffix ? `?${suffix}` : ""}`);
  },
  startLibraryHealth(): Promise<LibraryHealthStartResponse> {
    return USING_MOCKS
      ? mockApi.startLibraryHealth(tokenStore.get())
      : request<LibraryHealthStartResponse>("/admin/health/library/scan", { method: "POST" });
  },
  libraryHealthAction(body: LibraryHealthActionInput): Promise<LibraryHealthActionResult> {
    return USING_MOCKS
      ? mockApi.libraryHealthAction(tokenStore.get(), body)
      : request<LibraryHealthActionResult>("/admin/health/library/actions", { method: "POST", body });
  },

  /* controller profiles (#51) */
  controllerProfiles(): Promise<ControllerProfilesResponse> {
    return USING_MOCKS
      ? Promise.resolve({
          global: null,
          games: [],
          presets: CONTROLLER_PRESETS.map((id) => ({ id, label: presetProfile(id).name, profile: presetProfile(id) })),
        })
      : request<ControllerProfilesResponse>("/controller-profiles");
  },
  saveControllerProfile(gameId: number | null, profile: ControllerProfile): Promise<ControllerProfileEntry> {
    return USING_MOCKS
      ? Promise.resolve({ gameId, gameTitle: null, profile, updatedAt: new Date().toISOString() })
      : request<ControllerProfileEntry>("/controller-profiles", { method: "PUT", body: { gameId, profile } });
  },
  deleteControllerProfile(gameId: number): Promise<void> {
    return USING_MOCKS
      ? Promise.resolve()
      : request<void>(`/controller-profiles/${gameId}`, { method: "DELETE" });
  },

  /* emulators and ROMs (#52) */
  listPlatforms(): Promise<PlatformInfo[]> {
    return USING_MOCKS
      ? Promise.resolve([
          {
            id: "snes",
            label: "Super Nintendo",
            extensions: ["sfc", "smc"],
            retroarchCore: "snes9x",
            gameCount: 1,
          },
        ])
      : request<PlatformInfo[]>("/platforms");
  },
  listEmulators(): Promise<Emulator[]> {
    return USING_MOCKS ? Promise.resolve([]) : request<Emulator[]>("/emulators");
  },
  createEmulator(body: { name: string; command: string; platforms: string[]; enabled?: boolean }): Promise<Emulator> {
    return USING_MOCKS
      ? Promise.resolve({ id: 1, name: body.name, command: body.command, platforms: body.platforms, enabled: true, createdAt: "", updatedAt: "" })
      : request<Emulator>("/emulators", { method: "POST", body });
  },
  updateEmulator(id: number, patch: { name?: string; command?: string; platforms?: string[]; enabled?: boolean }): Promise<Emulator> {
    return USING_MOCKS
      ? Promise.resolve({ id, name: "", command: "", platforms: [], enabled: true, createdAt: "", updatedAt: "" })
      : request<Emulator>(`/emulators/${id}`, { method: "PATCH", body: patch });
  },
  deleteEmulator(id: number): Promise<void> {
    return USING_MOCKS ? Promise.resolve() : request<void>(`/emulators/${id}`, { method: "DELETE" });
  },
  validateEmulatorCommand(command: string): Promise<{ valid: boolean; error: string | null; program: string | null; args: string[] }> {
    return USING_MOCKS
      ? Promise.resolve({ valid: command.includes("%ROM%"), error: command.includes("%ROM%") ? null : "Missing %ROM%", program: null, args: [] })
      : request("/emulators/validate", { method: "POST", body: { command } });
  },
  emulatorDefaults(): Promise<EmulatorDefault[]> {
    return USING_MOCKS ? Promise.resolve([]) : request<EmulatorDefault[]>("/emulators/defaults");
  },
  setEmulatorDefaults(defaults: EmulatorDefault[]): Promise<EmulatorDefault[]> {
    return USING_MOCKS ? Promise.resolve(defaults) : request<EmulatorDefault[]>("/emulators/defaults", { method: "PUT", body: { defaults } });
  },
  setGameEmulator(id: number, emulatorId: number | null): Promise<void> {
    return USING_MOCKS
      ? Promise.resolve()
      : request<void>(`/games/${id}/emulator`, { method: "PUT", body: { emulatorId } });
  },
  launchCommand(id: number): Promise<EmulatorLaunch> {
    return USING_MOCKS
      ? Promise.reject(new Error("not available in demo mode"))
      : request<EmulatorLaunch>(`/games/${id}/launch-command`, { method: "POST" });
  },

  /* remote installs (#167) */
  listRemoteInstalls(options: { status?: string; limit?: number } = {}): Promise<RemoteInstall[]> {
    if (USING_MOCKS) return mockApi.listRemoteInstalls(tokenStore.get(), options);
    return request<RemoteInstall[]>("/remote-installs", { query: options });
  },
  createRemoteInstall(body: {
    gameId: number;
    versionId?: number | null;
    device?: string | null;
    targetDeviceId?: string | null;
  }): Promise<RemoteInstall> {
    return USING_MOCKS
      ? mockApi.createRemoteInstall(tokenStore.get(), body)
      : request<RemoteInstall>("/remote-installs", { method: "POST", body });
  },
  cancelRemoteInstall(id: string): Promise<void> {
    return USING_MOCKS
      ? mockApi.cancelRemoteInstall(tokenStore.get(), id)
      : request<void>(`/remote-installs/${id}`, { method: "DELETE" });
  },

  /* device registry (#184) */
  listDevices(): Promise<Device[]> {
    return USING_MOCKS ? mockApi.listDevices(tokenStore.get()) : request<Device[]>("/devices");
  },
  revokeDevice(id: string): Promise<void> {
    return USING_MOCKS
      ? mockApi.revokeDevice(tokenStore.get(), id)
      : request<void>(`/devices/${id}`, { method: "DELETE" });
  },

  /* ingest */
  listJobs(): Promise<IngestJob[]> {
    return USING_MOCKS ? mockApi.listJobs(tokenStore.get()) : request<IngestJob[]>("/ingest/downloads");
  },
  createJob(body: { url: string; title?: string }): Promise<IngestJob> {
    return USING_MOCKS
      ? mockApi.createJob(tokenStore.get(), body)
      : request<IngestJob>("/ingest/downloads", { method: "POST", body });
  },
  getJob(id: string): Promise<IngestJob> {
    return USING_MOCKS ? mockApi.getJob(tokenStore.get(), id) : request<IngestJob>(`/ingest/downloads/${id}`);
  },
  cancelJob(id: string): Promise<void> {
    return USING_MOCKS
      ? mockApi.cancelJob(tokenStore.get(), id)
      : request(`/ingest/downloads/${id}`, { method: "DELETE" });
  },
  retryJob(id: string): Promise<IngestJob> {
    return USING_MOCKS
      ? mockApi.retryJob(tokenStore.get(), id)
      : request<IngestJob>(`/ingest/downloads/${id}/retry`, { method: "POST" });
  },
  replaceJobUrl(id: string, url: string): Promise<IngestJob> {
    return USING_MOCKS
      ? mockApi.replaceJobUrl(tokenStore.get(), id, url)
      : request<IngestJob>(`/ingest/downloads/${id}`, { method: "PUT", body: { url } });
  },
  listFiles(): Promise<LibraryFile[]> {
    return USING_MOCKS ? mockApi.listFiles(tokenStore.get()) : request<LibraryFile[]>("/ingest/files");
  },
  deleteFile(name: string): Promise<void> {
    return USING_MOCKS
      ? mockApi.deleteFile(tokenStore.get(), name)
      : request(`/ingest/files/${encodeURIComponent(name)}`, { method: "DELETE" });
  },
  verifyFile(name: string): Promise<{ ok: boolean; log: string }> {
    return USING_MOCKS
      ? mockApi.verifyFile(tokenStore.get(), name)
      : request<{ ok: boolean; log: string }>(`/ingest/files/${encodeURIComponent(name)}/verify`, { method: "POST" });
  },
  ingestStats(): Promise<IngestStats> {
    return USING_MOCKS ? mockApi.ingestStats(tokenStore.get()) : request<IngestStats>("/ingest/stats");
  },

  /* cloud saves */
  listSaves(gameId: number): Promise<SaveSnapshot[]> {
    return USING_MOCKS
      ? mockApi.listSaves(tokenStore.get(), gameId)
      : request(`/games/${gameId}/saves`);
  },

  uploadSave(gameId: number, file: File, label?: string, onProgress?: (loaded: number, total: number) => void): Promise<SaveSnapshot> {
    if (USING_MOCKS) return mockApi.uploadSave(tokenStore.get(), gameId, file, label);
    return uploadWithProgress<SaveSnapshot>(`/games/${gameId}/saves`, file, label, onProgress);
  },

  deleteSave(id: number): Promise<void> {
    return USING_MOCKS
      ? mockApi.deleteSave(tokenStore.get(), id)
      : request(`/saves/${id}`, { method: "DELETE" });
  },

  async downloadSave(id: number): Promise<void> {
    if (USING_MOCKS) {
      await mockApi.downloadSave(tokenStore.get(), id);
      return;
    }
    await downloadFile(`/saves/${id}/download`, `ludex-save-${id}.zip`);
  },

  /**
   * Account-wide save list (#393). Keyset pagination on `nextCursor`: the
   * caller never derives a page number or a total from it.
   */
  listGlobalSaves(query: GlobalSavesQuery = {}): Promise<GlobalSavePage> {
    if (USING_MOCKS) return mockApi.listGlobalSaves(tokenStore.get(), query);
    return request<GlobalSavePage>("/saves", {
      query: {
        gameId: query.gameId ?? undefined,
        q: query.q?.trim() || undefined,
        source: query.source ?? undefined,
        pinned: query.pinned === null || query.pinned === undefined ? undefined : String(query.pinned),
        primary: query.primary === null || query.primary === undefined ? undefined : String(query.primary),
        conflict: query.conflict ?? undefined,
        sort: query.sort,
        cursor: query.cursor ?? undefined,
        limit: query.limit,
      },
    });
  },

  promoteSave(id: number, deviceId?: string | null): Promise<PromoteSaveResponse> {
    if (USING_MOCKS) return mockApi.promoteSave(tokenStore.get(), id, deviceId);
    return request<PromoteSaveResponse>(`/saves/${id}/promote`, {
      method: "POST",
      body: deviceId ? { deviceId } : {},
    });
  },

  unpromoteSave(id: number): Promise<void> {
    if (USING_MOCKS) return mockApi.unpromoteSave(tokenStore.get(), id);
    return request<void>(`/saves/${id}/promote`, { method: "DELETE" });
  },

  deleteSaves(ids: number[]): Promise<SaveDeleteReport> {
    if (USING_MOCKS) return mockApi.deleteSaves(tokenStore.get(), ids);
    return request<SaveDeleteReport>("/saves/delete", { method: "POST", body: { ids } });
  },

  /** Batch archive: streams a zip of up to 50 snapshots. */
  async archiveSaves(ids: number[]): Promise<void> {
    if (USING_MOCKS) {
      await mockApi.archiveSaves(tokenStore.get(), ids);
      return;
    }
    await downloadFile("/saves/archive", "ludex-saves.zip", { method: "POST", body: { ids } });
  },

  /* collections */
  listCollections(): Promise<Collection[]> {
    return USING_MOCKS ? mockApi.listCollections(tokenStore.get()) : request<Collection[]>("/collections");
  },
  getCollection(id: number): Promise<Collection> {
    return USING_MOCKS ? mockApi.getCollection(tokenStore.get(), id) : request<Collection>(`/collections/${id}`);
  },
  createCollection(body: CollectionInput): Promise<Collection> {
    return USING_MOCKS
      ? mockApi.createCollection(tokenStore.get(), body)
      : request<Collection>("/collections", { method: "POST", body });
  },
  updateCollection(id: number, body: Partial<CollectionInput>): Promise<Collection> {
    return USING_MOCKS
      ? mockApi.updateCollection(tokenStore.get(), id, body)
      : request<Collection>(`/collections/${id}`, { method: "PATCH", body });
  },
  deleteCollection(id: number): Promise<void> {
    return USING_MOCKS
      ? mockApi.deleteCollection(tokenStore.get(), id)
      : request(`/collections/${id}`, { method: "DELETE" });
  },
  collectionGames(id: number, page = 1, limit = 96): Promise<GameList> {
    return USING_MOCKS
      ? mockApi.collectionGames(tokenStore.get(), id, page, limit)
      : request<GameList>(`/collections/${id}/games`, { query: { page, limit } });
  },
  addCollectionGames(id: number, gameIds: number[]): Promise<CollectionGamesResponse> {
    return USING_MOCKS
      ? mockApi.addCollectionGames(tokenStore.get(), id, gameIds)
      : request<CollectionGamesResponse>(`/collections/${id}/games`, { method: "POST", body: { gameIds } });
  },
  removeCollectionGame(id: number, gameId: number): Promise<void> {
    return USING_MOCKS
      ? mockApi.removeCollectionGame(tokenStore.get(), id, gameId)
      : request(`/collections/${id}/games/${gameId}`, { method: "DELETE" });
  },

  importCollection(body: CollectionImportInput): Promise<CollectionImportResult> {
    return USING_MOCKS
      ? mockApi.importCollection(tokenStore.get(), body)
      : request<CollectionImportResult>("/collections/import", { method: "POST", body });
  },

  collectionShares(id: number): Promise<CollectionShareLink[]> {
    return USING_MOCKS
      ? mockApi.collectionShares(tokenStore.get(), id)
      : request<CollectionShareLink[]>(`/collections/${id}/shares`);
  },

  createCollectionShare(id: number, body: CreateCollectionShareInput): Promise<CollectionShareLink> {
    return USING_MOCKS
      ? mockApi.createCollectionShare(tokenStore.get(), id, body)
      : request<CollectionShareLink>(`/collections/${id}/share`, { method: "POST", body });
  },

  revokeCollectionShare(id: number, shareId: number): Promise<void> {
    return USING_MOCKS
      ? mockApi.revokeCollectionShare(tokenStore.get(), id, shareId)
      : request(`/collections/${id}/shares/${shareId}`, { method: "DELETE" });
  },

  /* account preferences (#201) */
  accountPreferences(): Promise<PreferencesResponse> {
    return USING_MOCKS
      ? mockApi.accountPreferences(tokenStore.get())
      : request<PreferencesResponse>("/account/preferences");
  },
  putAccountPreferences(
    document: AccountPreferences,
    revision: number | "*",
  ): Promise<PreferencesResponse> {
    const ifMatch = revision === "*" ? "*" : `"${revision}"`;
    return USING_MOCKS
      ? mockApi.putAccountPreferences(tokenStore.get(), document, revision)
      : request<PreferencesResponse>("/account/preferences", {
          method: "PUT",
          body: { document, schemaVersion: PREFERENCES_SCHEMA_VERSION },
          headers: { "If-Match": ifMatch },
        });
  },
  resetAccountPreferences(): Promise<PreferencesResponse> {
    return USING_MOCKS
      ? mockApi.resetAccountPreferences(tokenStore.get())
      : request<PreferencesResponse>("/account/preferences", { method: "DELETE" });
  },

  /* community */
  myProfile(): Promise<PublicProfile> {
    return USING_MOCKS ? mockApi.myProfile(tokenStore.get()) : request<PublicProfile>("/me/profile");
  },
  updateProfile(patch: ProfilePatch): Promise<PublicProfile> {
    return USING_MOCKS
      ? mockApi.updateProfile(tokenStore.get(), patch)
      : request<PublicProfile>("/me/profile", { method: "PATCH", body: patch });
  },
  communityFeed(limit = 20, before?: number): Promise<ActivityPage> {
    return USING_MOCKS
      ? mockApi.communityFeed(tokenStore.get(), limit, before)
      : request<ActivityPage>("/community/feed", { query: { limit, before } });
  },
  communityUsers(): Promise<PublicProfile[]> {
    return USING_MOCKS ? mockApi.communityUsers(tokenStore.get()) : request<PublicProfile[]>("/community/users");
  },
  communityUser(id: number): Promise<PublicProfileResponse> {
    return USING_MOCKS
      ? mockApi.communityUser(tokenStore.get(), id)
      : request<PublicProfileResponse>(`/community/users/${id}`);
  },
  communityUserActivity(id: number, limit = 20, before?: number): Promise<ActivityPage> {
    return USING_MOCKS
      ? mockApi.communityUserActivity(tokenStore.get(), id, limit, before)
      : request<ActivityPage>(`/community/users/${id}/activity`, { query: { limit, before } });
  },
  reportInstalled(id: number): Promise<{ recorded: boolean }> {
    return USING_MOCKS
      ? mockApi.reportInstalled(tokenStore.get(), id)
      : request<{ recorded: boolean }>(`/games/${id}/installed`, { method: "POST" });
  },

  /* friends, presence and notifications (#161) */
  friends(): Promise<FriendsResponse> {
    return USING_MOCKS ? mockApi.friends(tokenStore.get()) : request<FriendsResponse>("/friends");
  },
  sendFriendRequest(body: FriendRequestInput): Promise<FriendRequest> {
    return USING_MOCKS
      ? mockApi.sendFriendRequest(tokenStore.get(), body)
      : request<FriendRequest>("/friends/requests", { method: "POST", body });
  },
  acceptFriendRequest(id: number): Promise<Friend> {
    return USING_MOCKS
      ? mockApi.acceptFriendRequest(tokenStore.get(), id)
      : request<Friend>(`/friends/requests/${id}/accept`, { method: "POST" });
  },
  declineFriendRequest(id: number): Promise<void> {
    return USING_MOCKS
      ? mockApi.declineFriendRequest(tokenStore.get(), id)
      : request<void>(`/friends/requests/${id}/decline`, { method: "POST" });
  },
  cancelFriendRequest(id: number): Promise<void> {
    return USING_MOCKS
      ? mockApi.cancelFriendRequest(tokenStore.get(), id)
      : request<void>(`/friends/requests/${id}`, { method: "DELETE" });
  },
  removeFriend(id: number): Promise<void> {
    return USING_MOCKS
      ? mockApi.removeFriend(tokenStore.get(), id)
      : request<void>(`/friends/${id}`, { method: "DELETE" });
  },
  blockUser(id: number): Promise<void> {
    return USING_MOCKS
      ? mockApi.blockUser(tokenStore.get(), id)
      : request<void>(`/blocks/${id}`, { method: "POST" });
  },
  unblockUser(id: number): Promise<void> {
    return USING_MOCKS
      ? mockApi.unblockUser(tokenStore.get(), id)
      : request<void>(`/blocks/${id}`, { method: "DELETE" });
  },
  friendsActivity(limit = 20, before?: number): Promise<ActivityPage> {
    return USING_MOCKS
      ? mockApi.friendsActivity(tokenStore.get(), limit, before)
      : request<ActivityPage>("/friends/activity", { query: { limit, before } });
  },
  friendsPresence(): Promise<FriendsPresenceResponse> {
    return USING_MOCKS
      ? mockApi.friendsPresence(tokenStore.get())
      : request<FriendsPresenceResponse>("/presence/friends");
  },
  presence(): Promise<PresenceStateResponse> {
    return USING_MOCKS ? mockApi.presence(tokenStore.get()) : request<PresenceStateResponse>("/presence");
  },
  sendPresence(heartbeat: PresenceHeartbeat): Promise<PresenceStateResponse> {
    return USING_MOCKS
      ? mockApi.sendPresence(tokenStore.get(), heartbeat)
      : request<PresenceStateResponse>("/presence", { method: "POST", body: heartbeat });
  },
  notifications(limit = 20, before?: number): Promise<NotificationPage> {
    return USING_MOCKS
      ? mockApi.notifications(tokenStore.get(), limit, before)
      : request<NotificationPage>("/notifications", { query: { limit, before } });
  },
  readNotification(id: number): Promise<NotificationReadResponse> {
    return USING_MOCKS
      ? mockApi.readNotification(tokenStore.get(), id)
      : request<NotificationReadResponse>(`/notifications/${id}/read`, { method: "POST" });
  },
  readAllNotifications(): Promise<NotificationReadResponse> {
    return USING_MOCKS
      ? mockApi.readAllNotifications(tokenStore.get())
      : request<NotificationReadResponse>("/notifications/read-all", { method: "POST" });
  },
  notificationPrefs(): Promise<NotificationPrefs> {
    return USING_MOCKS
      ? mockApi.notificationPrefs(tokenStore.get())
      : request<NotificationPrefs>("/me/notification-prefs");
  },
  updateNotificationPrefs(patch: Partial<NotificationPrefs>): Promise<NotificationPrefs> {
    return USING_MOCKS
      ? mockApi.updateNotificationPrefs(tokenStore.get(), patch)
      : request<NotificationPrefs>("/me/notification-prefs", { method: "PATCH", body: patch });
  },

  /* achievements */
  gameAchievements(id: number): Promise<GameAchievements> {
    return USING_MOCKS
      ? mockApi.gameAchievements(tokenStore.get(), id)
      : request<GameAchievements>(`/games/${id}/achievements`);
  },
  scanAchievements(
    id: number,
    body: { installPath?: string | null; appId?: string | null; providers?: string[] } = {},
  ): Promise<AchievementScanReport> {
    return USING_MOCKS
      ? mockApi.scanAchievements(tokenStore.get(), id, body)
      : request<AchievementScanReport>(`/games/${id}/achievements/scan`, { method: "POST", body });
  },
  meAchievements(): Promise<UserAchievements> {
    return USING_MOCKS ? mockApi.meAchievements(tokenStore.get()) : request<UserAchievements>("/me/achievements");
  },
  userAchievements(id: number): Promise<UserAchievements> {
    return USING_MOCKS
      ? mockApi.userAchievements(tokenStore.get(), id)
      : request<UserAchievements>(`/users/${id}/achievements`);
  },


  /* sessions */
  listSessions(): Promise<AuthSession[]> {
    return USING_MOCKS ? mockApi.listSessions(tokenStore.get()) : request<AuthSession[]>("/auth/sessions");
  },
  revokeSession(id: number): Promise<void> {
    return USING_MOCKS
      ? mockApi.revokeSession(tokenStore.get(), id)
      : request(`/auth/sessions/${id}`, { method: "DELETE" });
  },
  /** Signs out every other device of the current account (#166). */
  revokeOtherSessions(): Promise<{ revoked: number }> {
    return USING_MOCKS
      ? mockApi.revokeOtherSessions(tokenStore.get())
      : request<{ revoked: number }>("/auth/sessions", { method: "DELETE" });
  },

  /* second factor (#166) */
  loginMfa(body: { challengeToken: string; code: string }): Promise<AuthResult> {
    return USING_MOCKS
      ? mockApi.oidcExchange("demo-mfa")
      : request<AuthResult>("/auth/login/mfa", { method: "POST", body, auth: false });
  },
  mfaStatus(): Promise<MfaStatus> {
    return USING_MOCKS ? mockApi.mfaStatus(tokenStore.get()) : request<MfaStatus>("/auth/mfa");
  },
  startTotpEnrollment(): Promise<TotpEnrollment> {
    return USING_MOCKS
      ? mockApi.startTotpEnrollment(tokenStore.get())
      : request<TotpEnrollment>("/auth/mfa/totp/enroll", { method: "POST" });
  },
  activateTotp(code: string): Promise<TotpActivated> {
    return USING_MOCKS
      ? mockApi.activateTotp(tokenStore.get(), code)
      : request<TotpActivated>("/auth/mfa/totp/activate", { method: "POST", body: { code } });
  },
  disableMfa(password: string): Promise<MfaStatus> {
    return USING_MOCKS
      ? mockApi.disableMfa(tokenStore.get())
      : request<MfaStatus>("/auth/mfa/disable", { method: "POST", body: { password } });
  },
  regenerateRecoveryCodes(password: string): Promise<RecoveryCodes> {
    return USING_MOCKS
      ? mockApi.regenerateRecoveryCodes(tokenStore.get())
      : request<RecoveryCodes>("/auth/mfa/recovery-codes", { method: "POST", body: { password } });
  },

  /* invitations (#166). Preview and accept are public: the invitee has no account. */
  invitationPreview(token: string): Promise<InvitationPreview> {
    return USING_MOCKS
      ? mockApi.previewInvitation(token)
      : request<InvitationPreview>(`/invitations/${encodeURIComponent(token)}`, { auth: false });
  },
  acceptInvitation(token: string, body: { username: string; password: string }): Promise<AuthResult> {
    return USING_MOCKS
      ? mockApi.acceptInvitation(token, body)
      : request<AuthResult>(`/invitations/${encodeURIComponent(token)}/accept`, {
          method: "POST",
          body,
          auth: false,
        });
  },
  listInvitations(): Promise<Invitation[]> {
    return USING_MOCKS ? mockApi.listInvitations(tokenStore.get()) : request<Invitation[]>("/invitations");
  },
  createInvitation(body: {
    role?: Role;
    email?: string | null;
    note?: string | null;
    expiresInDays?: number;
    maxUses?: number;
  }): Promise<CreatedInvitation> {
    return USING_MOCKS
      ? mockApi.createInvitation(tokenStore.get(), body)
      : request<CreatedInvitation>("/invitations", { method: "POST", body });
  },
  revokeInvitation(id: number): Promise<void> {
    return USING_MOCKS
      ? mockApi.revokeInvitation(tokenStore.get())
      : request(`/invitations/${id}`, { method: "DELETE" });
  },
  resetUserPassword(
    id: number,
    body: { password?: string; requireChange?: boolean } = {},
  ): Promise<ResetPasswordResult> {
    return USING_MOCKS
      ? mockApi.resetUserPassword(tokenStore.get())
      : request<ResetPasswordResult>(`/users/${id}/reset-password`, { method: "POST", body });
  },

  /* resumable uploads */
  /** ROM roots an editor may upload into (empty means no ROM mode). */
  listRomRoots(): Promise<RomRootOption[]> {
    return USING_MOCKS
      ? mockApi.listRomRoots(tokenStore.get())
      : request<RomRootOption[]>("/uploads/rom-roots");
  },
  initUpload(body: {
    fileName: string;
    size: number;
    sha256?: string | null;
    /** `game` (default) for an archive, `rom` for a bare ROM image (#393). */
    kind?: "game" | "rom";
    /** Target `library_roots` row, required for `kind: "rom"`. */
    rootId?: number | null;
  }): Promise<UploadSession> {
    return USING_MOCKS
      ? mockApi.initUpload(tokenStore.get(), body)
      : request<UploadSession>("/uploads", { method: "POST", body });
  },
  getUpload(id: string): Promise<UploadSession> {
    return USING_MOCKS
      ? mockApi.getUpload(tokenStore.get(), id)
      : request<UploadSession>(`/uploads/${encodeURIComponent(id)}`);
  },
  uploadPart(
    id: string,
    part: number,
    chunk: Blob,
    onProgress?: (loaded: number) => void,
  ): Promise<UploadPartResponse> {
    if (USING_MOCKS) return mockApi.uploadPart(tokenStore.get(), id, part, chunk, onProgress);
    return putChunk<UploadPartResponse>(`/uploads/${encodeURIComponent(id)}/parts/${part}`, chunk, onProgress);
  },
  completeUpload(id: string): Promise<CompleteUploadResponse> {
    return USING_MOCKS
      ? mockApi.completeUpload(tokenStore.get(), id)
      : request<CompleteUploadResponse>(`/uploads/${encodeURIComponent(id)}/complete`, { method: "POST" });
  },
  cancelUpload(id: string): Promise<void> {
    return USING_MOCKS
      ? mockApi.cancelUpload(tokenStore.get(), id)
      : request(`/uploads/${encodeURIComponent(id)}`, { method: "DELETE" });
  },

  /* news */
  listNews(): Promise<NewsPost[]> {
    return USING_MOCKS ? mockApi.listNews() : request<NewsPost[]>("/news");
  },
  createNews(body: { title: string; body: string }): Promise<NewsPost> {
    return USING_MOCKS
      ? mockApi.createNews(tokenStore.get(), body)
      : request<NewsPost>("/news", { method: "POST", body });
  },
  updateNews(id: number, body: { title?: string; body?: string }): Promise<NewsPost> {
    return USING_MOCKS
      ? mockApi.updateNews(tokenStore.get(), id, body)
      : request<NewsPost>(`/news/${id}`, { method: "PATCH", body });
  },
  deleteNews(id: number): Promise<void> {
    return USING_MOCKS ? mockApi.deleteNews(tokenStore.get(), id) : request(`/news/${id}`, { method: "DELETE" });
  },

};

export { ApiError };

/* ------------------------------ cloud saves ------------------------------ */

function saveErrorMessage(status: number): string {
  if (status === 401) return t("Your session expired. Sign in again.");
  if (status === 404) return t("That save no longer exists.");
  if (status === 413) return t("That save is larger than the server allows (2 GiB).");
  return t("The server refused the request ({status}).", { status });
}

function filenameFromDisposition(disposition: string): string | null {
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (utf8?.[1]) {
    try {
      return decodeURIComponent(utf8[1]);
    } catch {
      return utf8[1];
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(disposition);
  return plain?.[1] ?? null;
}


/**
 * XHR only exposes a total-duration timeout. A fixed budget would kill a
 * legitimate multi-minute save upload, so reset the deadline on every progress
 * signal instead: only a connection that stops moving times out (#237).
 */
function armIdleTimeout(xhr: XMLHttpRequest): { reset: () => void; clear: () => void; expired: () => boolean } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let fired = false;
  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const reset = () => {
    clear();
    timer = setTimeout(() => {
      fired = true;
      xhr.abort();
    }, REQUEST_TIMEOUT_MS);
  };
  reset();
  return { reset, clear, expired: () => fired };
}

/**
 * Raw binary chunk upload. Uses XHR for progress and to keep the body
 * untouched (a fetch Blob body would otherwise be copied for large chunks).
 */
function putChunk<T>(
  path: string,
  chunk: Blob,
  onProgress?: (loaded: number) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", buildUrl(path));
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    const token = tokenStore.get();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    const idle = armIdleTimeout(xhr);
    xhr.upload.onprogress = (event) => {
      idle.reset();
      if (event.lengthComputable) onProgress?.(event.loaded);
    };
    xhr.onreadystatechange = () => {
      if (!idle.expired()) idle.reset();
    };
    xhr.onerror = () => {
      idle.clear();
      if (idle.expired()) reject(timeoutError());
      else reject(new ApiError(0, "network_error", t("Cannot reach the server. Check that it is running.")));
    };
    xhr.onload = () => {
      idle.clear();
      let payload: unknown = null;
      if (xhr.responseText) {
        try {
          payload = JSON.parse(xhr.responseText);
        } catch {
          payload = null;
        }
      }
      if (xhr.status === 401) {
        tokenStore.clear();
        window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(payload as T);
        return;
      }
      const envelope = payload as { error?: { code?: string; message?: string } } | null;
      reject(
        new ApiError(
          xhr.status,
          envelope?.error?.code ?? "upload_failed",
          envelope?.error?.message ?? `The server refused the chunk (${xhr.status}).`,
        ),
      );
    };
    xhr.send(chunk);
  });
}

/**
 * XHR instead of fetch: upload progress is only reliably available through
 * `xhr.upload.onprogress`, and saves can be large. Bearer auth is set by hand
 * because FormData must not set Content-Type.
 */
function uploadWithProgress<T>(
  path: string,
  file: File,
  label: string | undefined,
  onProgress?: (loaded: number, total: number) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", buildUrl(path));
    const token = tokenStore.get();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);

    const idle = armIdleTimeout(xhr);
    xhr.upload.onprogress = (event) => {
      idle.reset();
      if (event.lengthComputable) onProgress?.(event.loaded, event.total);
    };
    xhr.onreadystatechange = () => {
      if (!idle.expired()) idle.reset();
    };

    xhr.onerror = () => {
      idle.clear();
      if (idle.expired()) reject(timeoutError());
      else reject(new ApiError(0, "network_error", t("Cannot reach the server. Check that it is running.")));
    };
    xhr.onload = () => {
      idle.clear();
      let payload: unknown = null;
      if (xhr.responseText) {
        try {
          payload = JSON.parse(xhr.responseText);
        } catch {
          payload = null;
        }
      }

      if (xhr.status === 401) {
        tokenStore.clear();
        window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(payload as T);
        return;
      }

      const envelope = payload as { error?: { code?: string; message?: string } } | null;
      reject(
        new ApiError(
          xhr.status,
          envelope?.error?.code ?? "upload_failed",
          envelope?.error?.message ?? saveErrorMessage(xhr.status),
        ),
      );
    };

    const form = new FormData();
    form.append("file", file);
    if (label?.trim()) form.append("label", label.trim());
    xhr.send(form);
  });
}
