/**
 * App-facing contract types.
 *
 * The generated half lives in `types.gen.ts` (built from the server's OpenAPI
 * document by `scripts/gen-types.mjs`); the aliases below re-export the safe
 * ones and the hand-written interfaces cover the rest of docs/CONTRACT.md and
 * the local Tauri surface. Screens keep importing from this module.
 */

import type * as generated from "./types.gen";

/**
 * Generated contract types (single source: the server OpenAPI document).
 * Hand-written aliases are kept so screens keep importing from this module;
 * a few shapes are intersected where serde defaults make fields optional on
 * the wire but consumers rely on them being present.
 */
export type Role = generated.Role;
export type ProgressState = generated.ProgressState;
export type UserSource = generated.UserSource;
export type User = generated.User & {
  email: string | null;
  avatarUrl: string | null;
  oidcIssuer: string | null;
  ageLimit: number | null;
  onboardingCompletedAt: string | null;
  locale: string | null;
  mfaEnabled: boolean;
  mustChangePassword: boolean;
};
export interface GameVersionsResponse {
  gameId: number;
  /** Pinned version for downloads/updates; null = newest available. */
  defaultVersionId: number | null;
  /** Every row, newest first, including missing archives. */
  versions: GameVersionInfo[];
}
export type DeleteVersionResponse = generated.DeleteVersionResponse;
export type NewsPost = generated.NewsPost;
export type ScanStatus = generated.ScanStatus;
export type LibraryRootView = generated.LibraryRootView;
export type SetupStatus = generated.SetupStatus;
export type MfaStatus = generated.MfaStatus;
export type TotpEnrollment = generated.TotpEnrollment;
export type RecoveryCodes = generated.RecoveryCodes;
export type TotpActivated = generated.TotpActivated;
export type InvitationStatus = generated.InvitationStatus;
export type Invitation = generated.Invitation;
export type CreatedInvitation = generated.CreatedInvitation;
export type InvitationPreview = generated.InvitationPreview;
export type ResetPasswordResult = generated.ResetPasswordResult;
export type CollectionKind = generated.CollectionKind;
export type CollectionVisibility = generated.CollectionVisibility;
export type CollectionOwner = generated.CollectionOwner;
export type CollectionGamesResponse = generated.CollectionGamesResponse;
export type ActivityUser = generated.ActivityUser;
export type ActivityGame = generated.ActivityGame;
export type ActivityCollection = generated.ActivityCollection;

export interface GameSummary {
  id: number;
  title: string;
  sortTitle: string;
  releaseDate: string | null;
  coverUrl: string | null;
  backgroundUrl: string | null;
  rating: number | null;
  genres: string[];
  earlyAccess: boolean;
  /** Available archives (missing rows excluded). */
  versionCount: number;
  /** Spelled-out available count (#210). */
  availableVersionCount?: number;
  /** Versions whose archive is missing or on an offline root (#210). */
  missingVersionCount?: number;
  /** `available`, `partially_missing` or `missing` (#210). */
  status?: "available" | "partially_missing" | "missing";
  totalSize: number;
  state: ProgressState;
  minutesPlayed: number;
  bookmarked: boolean;
  lastPlayedAt: string | null;
  /** Highest supported player count, when known. */
  maxPlayers: number | null;
  /** Field that matched a search query. */
  matchedField?: "title" | "sortTitle" | "altTitle" | null;
  /** Title or alias text that matched the query. */
  matchedTitle?: string | null;
  /** Relevance score when the row came from a search. */
  matchScore?: number | null;
  /** Entry kind: `game` for an archive, `rom` for an emulator ROM (#52). */
  kind?: "game" | "rom";
  /** Platform slug for ROM entries (`snes`, `gba`, …). */
  platform?: string | null;
  /** Per-game emulator override; null uses the platform default. */
  emulatorId?: number | null;
}

export interface GameVersion {
  id: number;
  fileName: string;
  size: number;
  version: string | null;
  releaseDate: string | null;
  earlyAccess: boolean;
  /** Sampled archive fingerprint (`sha256-sample:`), null until computed. */
  archiveHash?: string | null;
  /**
   * Archive container the server detected (`zip`, `7z`, `rar`, …), null when
   * it cannot tell (#226). The install dialog uses it to state the transport
   * before the first byte.
   */
  archiveFormat?: string | null;
  /**
   * True when the server can serve this archive as a per-entry stream (#226).
   * False means the job always downloads the archive and extracts it. Absent
   * on older payloads: the transport is then checked when the download starts.
   */
  streamSupported?: boolean;
  /** Last time the version row changed. */
  updatedAt?: string | null;
  /** The archive vanished at the last scan; never auto-deleted (#210). */
  missing?: boolean;
  /** The library root holding the archive was offline (#210). */
  rootUnavailable?: boolean;
  downloadUrl: string;
}

/** One archive in the editor version manager (#168). */
export interface GameVersionInfo extends GameVersion {
  /** First scan that indexed this row. */
  indexedAt: string | null;
  /** The archive vanished from its root; the row is kept for history. */
  missing: boolean;
  /** The library root holding the archive is offline. */
  rootUnavailable: boolean;
}

export interface GameLaunchOptions {
  executable: string | null;
  parameters: string | null;
  installerExecutable: string | null;
  installerParameters: string | null;
  uninstallerExecutable: string | null;
  uninstallerParameters: string | null;
}

export interface GameVideo {
  title: string;
  url: string;
  thumbnailUrl: string | null;
  /** Provider video id (YouTube id for IGDB trailers). */
  videoId?: string | null;
  /** `youtube` or `file`. */
  provider?: string | null;
}

export interface GameDetail extends GameSummary {
  description: string | null;
  screenshots: string[];
  /** Deprecated alias of `videos`, kept for older clients. */
  trailers: GameVideo[];
  /** Trailers and other videos, with provider metadata. */
  videos: GameVideo[];
  developers: string[];
  publishers: string[];
  tags: string[];
  ageRating: number | null;
  provider: { slug: string; id: string; url: string | null } | null;
  /** Provider aliases used by fuzzy search. */
  altTitles: string[];
  versions: GameVersion[];
  /** Rows whose archive is missing or whose root is offline (#210). */
  missingVersions?: GameVersion[];
  /** Pinned version for downloads, installs and update checks (#168). */
  defaultVersionId: number | null;
  /** `.nup` identity for a Nintendo Switch 2 ROM; null for cartridges. */
  nupIdentity?: NupIdentity | null;
  launch: GameLaunchOptions;
}

export interface SaveSnapshot {
  id: number;
  gameId: number;
  versionId: number | null;
  label: string;
  fileName: string;
  size: number;
  sha256: string;
  createdAt: string;
  /** `manual` for a user upload, `auto` for a post-session sync (#108). */
  source: "manual" | "auto";
  /** Opaque device identifier that uploaded the snapshot (#108). */
  deviceId: string | null;
  /** Promoted to a restore point; retention never prunes it (#295). */
  pinned: boolean;
  /** Newest save file mtime on the uploading device (#296). */
  clientMtime?: string | null;
  /** Device clock minus server clock at upload time, in seconds (#296). */
  clockOffsetSecs?: number;
  /** The game's own save counter, when the uploading client knew it (#296). */
  saveSeq?: number | null;
  /** Losing side of a conflict: a restore point, never the latest save (#296). */
  conflictOf?: number | null;
  /** Target of the per-game `save_primary` pointer (#393). */
  isPrimary?: boolean;
}

/**
 * One row of the account-wide save list (`GET /api/saves`): the snapshot plus
 * the game title and the per-game flags, so the manager needs one request.
 */
export interface GlobalSave extends SaveSnapshot {
  gameTitle: string;
  deviceLabel: string | null;
  /** A sync would treat this snapshot as the current save of its game. */
  isLatest: boolean;
  isPrimary: boolean;
  /** Set while an open conflict names this snapshot on either side. */
  openConflictId: number | null;
}

/** One keyset page of `GET /api/saves`; `nextCursor` is opaque. */
export interface GlobalSavePage {
  items: GlobalSave[];
  nextCursor: string | null;
}

export type GlobalSaveSort = "created_desc" | "created_asc" | "size_desc";

export interface GlobalSavesQuery {
  gameId?: number | null;
  q?: string;
  source?: "manual" | "auto" | null;
  pinned?: boolean | null;
  /** Rows named by the per-game primary pointer; independent of `pinned`. */
  primary?: boolean | null;
  conflict?: "open" | "none" | null;
  sort?: GlobalSaveSort;
  cursor?: string | null;
  limit?: number;
}

/** Result of `POST /api/saves/{id}/promote`. */
export interface PromoteSaveResponse {
  gameId: number;
  snapshotId: number;
  promotedAt: string;
}

/** Per-id outcome of `POST /api/saves/delete`. */
export interface SaveDeleteReport {
  deleted: number[];
  missing: number[];
  blocked: number[];
}

/** Effective automatic cloud-save state for one game (#108). */
export type CloudSaveReason = "on" | "global_off" | "game_off";

export interface CloudSaveToggle {
  enabled: boolean;
  reason: CloudSaveReason;
}

export interface CloudSavePath {
  path: string;
  kind: "file" | "directory" | string;
  primary: boolean;
  exists: boolean;
  files: number;
  sizeBytes: number;
  lastModified: string | null;
  /**
   * Logical identity (#294): game + root kind + relative path. Never an
   * absolute host path. `null` when the folder is outside every known root.
   */
  identity: string | null;
  rootKind: string | null;
  relativePath: string | null;
  /** `windows`, `proton`, `linux`, `macos` or `unknown`. */
  originPlatform: string;
  /**
   * `present`, `translated` (found at another local root), `pending_mapping`
   * (several plausible folders, a choice is required), `other_platform` (the
   * root only exists on the other OS) or `missing`.
   */
  availability: CloudSaveAvailability;
  /** Validated local folder for `translated`; `null` otherwise. */
  resolvedPath: string | null;
}

export type CloudSaveAvailability =
  | "present"
  | "translated"
  | "pending_mapping"
  | "other_platform"
  | "missing";

/** One identity that needs an explicit choice on this machine (#294). */
export interface CloudSavePendingMapping {
  gameId: number;
  identity: string;
  rootKind: string;
  relativePath: string;
  reason: "ambiguous" | "rejected" | string;
  candidates: string[];
}

export interface CloudSavePending {
  pending: boolean;
  attempts: number;
  nextAttemptAt: string | null;
  error: string | null;
}

/** Why the save policy refused to overwrite (#296). */
export type SaveConflictReason = "both_changed" | "clock_skew" | "counter_diverged";

/**
 * Both sides of a save conflict, shown side by side (#296). The server keeps
 * both archives whatever the user chooses.
 */
export interface CloudSaveConflict {
  localNewestMtime: string | null;
  lastUploadAt: string | null;
  lastHash: string | null;
  remoteSha256: string;
  remoteCreatedAt: string;
  remoteDeviceId: string | null;
  /** This machine's device id and readable label. */
  localDeviceId: string | null;
  localDeviceLabel: string | null;
  localFiles: number;
  localBytes: number;
  remoteSize: number;
  remoteLabel: string;
  reason: SaveConflictReason;
  /** Device clock minus server clock, in seconds. */
  clockOffsetSecs: number;
  /** The clock is too far from the server to order the saves. */
  clockSkewed: boolean;
  /** Open conflict row on the server, when the server saw it first. */
  serverConflictId: number | null;
}

/** Per-game save conflict policy (#296). */
export type SaveConflictPolicy = "ask" | "prefer_device";

export interface CloudSavePolicy {
  policy: SaveConflictPolicy;
  /** Device that always wins when `policy` is `prefer_device`. */
  deviceId: string | null;
}

export type CloudSaveCandidateStatus = "saving" | "waiting" | "skipped";

/** One detected folder on the game page, with its automatic decision (#180). */
export interface CloudSaveCandidate {
  path: string;
  source: string;
  confidence: string;
  status: CloudSaveCandidateStatus;
  reason: string | null;
  primary: boolean;
  sizeBytes: number;
}

export interface CloudSaveStatus {
  gameId: number;
  serverConfigured: boolean;
  /**
   * The server rejected the saved session (or none is stored). The panel offers
   * one action — sign in again — and automatic retries are stopped.
   */
  authRequired: boolean;
  paths: CloudSavePath[];
  /** Guessed folders and the automatic decision for each (#180). */
  candidates: CloudSaveCandidate[];
  localFiles: number;
  localBytes: number;
  localNewestMtime: string | null;
  latest: SaveSnapshot | null;
  lastHash: string | null;
  lastUploadAt: string | null;
  lastRestoreAt: string | null;
  toggle: CloudSaveToggle;
  conflict: CloudSaveConflict | null;
  /** Per-game conflict policy (#296). */
  policy: CloudSavePolicy;
  /** Device clock minus server clock, in seconds (#296). */
  clockOffsetSecs: number;
  pending: CloudSavePending;
  /** Identities that need one explicit choice on this machine (#294). */
  pendingMappings: CloudSavePendingMapping[];
  deviceId: string | null;
  /** ISO timestamp of the last save detection for this game, `null` if never. */
  lastDetectionAt: string | null;
  message: string | null;
}

export interface CloudSyncToggleResponse {
  gameId: number | null;
  globalEnabled: boolean;
  effective: CloudSaveToggle;
}

export type CloudSaveStrategy = "remote" | "keep_local";

export interface CloudSaveRestoreOutcome {
  restored: boolean;
  strategy: CloudSaveStrategy;
  snapshotId: number | null;
  backupPath: string | null;
  message: string;
}

/** One local, per-session restore point (#295). */
export interface SaveRestorePoint {
  id: number;
  gameId: number;
  /** Launch session that produced the save, `null` for manual captures. */
  sessionId: string | null;
  /** `session` after an exit, `manual` from the panel, `pre_restore` before a rollback. */
  source: "session" | "manual" | "pre_restore" | string;
  label: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  deviceId: string | null;
  createdAt: string;
}

export interface SaveRestorePointsView {
  points: SaveRestorePoint[];
  /** Sessions kept per game (1–50, default 5). */
  retention: number;
  totalBytes: number;
  /** Last capture on this device, including unchanged sessions. */
  lastCaptureAt: string | null;
}

export interface LocalSaveRestoreOutcome {
  restored: boolean;
  pointId: number;
  /** Point created from the files that were replaced, when any. */
  backupPointId: number | null;
  restoredAt: string;
  message: string;
}

export interface SavePruneReport {
  removed: number;
  kept: number;
}

export type IngestStatus = "queued" | "downloading" | "verifying" | "done" | "error" | "cancelled";

export interface IngestJob {
  id: string;
  title: string;
  url: string | null;
  status: IngestStatus;
  fileName: string | null;
  downloadedBytes: number;
  totalBytes: number | null;
  speedBps: number;
  attempt: number;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

/* --------------------------- Remote installs ----------------------------- */

/** Lifecycle of an install queued from a phone (#167). */
export type RemoteInstallStatus =
  | "queued"
  | "claimed"
  | "downloading"
  | "ready"
  | "failed"
  | "cancelled";

/**
 * An install requested from the mobile companion and picked up by a desktop
 * signed into the same account. One row per account and game.
 */
export interface RemoteInstall {
  id: string;
  gameId: number;
  gameTitle: string;
  coverUrl: string | null;
  versionId: number | null;
  version: string | null;
  sizeBytes: number | null;
  /** Free-form label supplied by the phone; never used for authorization. */
  device: string | null;
  /** PC the phone targeted, or `null` for the account-wide queue (#184). */
  targetDeviceId: string | null;
  /** Display name of the target PC, resolved by the server. */
  targetDeviceName: string | null;
  /** PC that actually claimed the request, when known. */
  claimedByDeviceId: string | null;
  status: RemoteInstallStatus;
  /** 0-100. */
  progress: number;
  message: string | null;
  requestedAt: string;
  updatedAt: string;
  claimedAt: string | null;
  completedAt: string | null;
}

/* ------------------------- device registry (#184) ------------------------- */

/** Capabilities a desktop reports with its heartbeat. */
export interface DeviceCapabilities {
  installedGameIds: number[];
  installedCount: number | null;
  freeDiskBytes: number | null;
  streamingAvailable: boolean;
}

/**
 * A PC registered through `POST /api/devices/heartbeat`. The phone lists these
 * to answer "which of my PCs can install this?".
 */
export interface Device {
  id: string;
  name: string;
  platform: string | null;
  appVersion: string | null;
  /** Last heartbeat newer than 60 s. */
  online: boolean;
  lastSeenAt: string;
  installedCount: number;
  freeDiskBytes: number | null;
  streamingAvailable: boolean;
  capabilities: DeviceCapabilities;
  createdAt: string;
  revokedAt: string | null;
}

/* ------------------------- library health (#165) -------------------------- */

export type HealthSeverity = "error" | "warning" | "info";

export type HealthCategory =
  | "missing"
  | "unavailable"
  | "orphan"
  | "duplicate"
  | "metadata"
  | "integrity"
  | "counts";

export type HealthAction =
  | "rescan_root"
  | "refresh_metadata"
  | "mark_missing"
  | "remove_version"
  | "remove_orphan_game"
  | "media_gc_dry_run"
  | "media_gc_apply"
  | "review";

export interface LibraryHealthCounts {
  error: number;
  warning: number;
  info: number;
  total: number;
}

export interface LibraryHealthCategoryCount {
  category: HealthCategory;
  count: number;
}

export interface LibraryHealthReport {
  id: number;
  status: "running" | "completed" | "failed";
  trigger: "manual" | "scheduled" | "action";
  /** Progress percentage, 0–100. */
  progress: number;
  total: number;
  findingsCount: number;
  counts: LibraryHealthCounts;
  byCategory: LibraryHealthCategoryCount[];
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface LibraryHealthFinding {
  id: number;
  reportId: number;
  category: HealthCategory;
  kind: string;
  severity: HealthSeverity;
  gameId?: number;
  versionId?: number;
  rootId?: number;
  path?: string;
  title: string;
  detail: string;
  evidence: Record<string, unknown>;
  actions: HealthAction[];
  createdAt: string;
}

export interface LibraryHealthResponse {
  report: LibraryHealthReport | null;
  findings: LibraryHealthFinding[];
  findingsTotal: number;
}

export interface LibraryHealthStartResponse {
  reportId: number;
  status: string;
}

export interface LibraryHealthMediaGc {
  dryRun: boolean;
  scanned: number;
  referenced: number;
  orphanFiles: number;
  orphanBytes: number;
  deletedFiles: number;
  deletedBytes: number;
  candidates: string[];
}

export interface LibraryHealthActionResult {
  action: string;
  applied: number;
  skipped: number;
  errors: string[];
  mediaGc?: LibraryHealthMediaGc;
  reportQueued: boolean;
}

export interface LibraryHealthActionInput {
  action: HealthAction;
  findingIds?: number[];
  confirm?: boolean;
}

export interface LibraryFile {
  name: string;
  size: number;
  partial: boolean;
  modifiedAt: string;
}

export interface IngestStats {
  gamesDir: string;
  diskTotal: number;
  diskFree: number;
  libraryBytes: number;
  gameCount: number;
  activeJobs: number;
}

export interface ServerConfig {
  serverName: string;
  version: string;
  features: { igdb: boolean; steam: boolean; ingest: boolean; localMode: boolean; oidc: boolean };
  /** Label for the SSO button, e.g. "Authentik". Null hides the button. */
  oidcDisplayName: string | null;
  maxUploadBytes: number;
  /** Server default interface language (#188); empty means System/English. */
  defaultLocale: string;
}

/** `GET/PUT /api/admin/server` (#188). */
export interface ServerAdminSettings {
  serverName: string;
  /** Empty means System/English. */
  defaultLocale: string;
}

/* ---------------------------- desktop download --------------------------- */

/** Platform values accepted by `GET /api/desktop/download` (#164). */
export type DesktopPlatform = "windows" | "linux" | "macos";

export type DesktopAssetKind = "installer" | "appimage" | "deb" | "rpm" | "dmg";

/** One installer offered by the latest stable desktop release. */
export interface DesktopAsset {
  platform: DesktopPlatform;
  kind: DesktopAssetKind;
  name: string;
  url: string;
  sizeBytes: number;
  /** Lowercase hex SHA-256 when the release publishes `SHA256SUMS`. */
  sha256: string | null;
}

/** `GET /api/desktop/download` response: links only, never a proxied binary. */
export interface DesktopDownload {
  channel: "stable";
  /** `cache` means a stale answer could not be refreshed; `fallback` is the
   * releases page with no assets (offline or rate-limited upstream). */
  source: "github" | "mirror" | "cache" | "fallback";
  stale: boolean;
  version: string | null;
  tag: string | null;
  releasedAt: string | null;
  releaseUrl: string;
  notes: string | null;
  checksumsUrl: string | null;
  /** Echo of the requested platform; null when every asset was listed. */
  platform: DesktopPlatform | null;
  recommended: DesktopAsset | null;
  assets: DesktopAsset[];
}

/* ------------------------------- OIDC admin ------------------------------ */

/** Effective OIDC settings. The client secret is never included. */
export interface OidcSettings {
  enabled: boolean;
  issuer: string | null;
  clientId: string | null;
  redirectUrl: string | null;
  publicBaseUrl: string | null;
  scopes: string;
  displayName: string;
  autoCreate: boolean;
  defaultRole: Role;
  groupsClaim: string;
  adminGroups: string[];
  /** Whether a secret is stored at rest. */
  secretConfigured: boolean;
}

export interface OidcStatus {
  ok: boolean;
  issuer: string | null;
  checkedAt: string | null;
  error: string | null;
}

export interface OidcAdminResponse {
  settings: OidcSettings;
  /** camelCase field names pinned by `LUDEX_OIDC_*`. */
  envLockedFields: string[];
  status: OidcStatus;
  linkedAccounts: number;
}

/** Write payload; `replaceSecret` is write-only and never returned. */
export interface OidcSettingsInput {
  enabled?: boolean;
  issuer?: string | null;
  clientId?: string | null;
  redirectUrl?: string | null;
  publicBaseUrl?: string | null;
  scopes?: string;
  displayName?: string;
  autoCreate?: boolean;
  defaultRole?: Role;
  groupsClaim?: string;
  adminGroups?: string[];
  replaceSecret?: string | null;
  clearSecret?: boolean;
}

export interface OidcDiscoveryInfo {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  jwksUri: string;
  idTokenSigningAlgValuesSupported: string[];
  tokenEndpointAuthMethodsSupported: string[];
}

export interface OidcTestResult {
  ok: boolean;
  discovery: OidcDiscoveryInfo;
}

/* ---------------------------- metadata providers -------------------------- */

/** Canonical fields a provider mapping may target. */
export type MetadataProviderField =
  | "id"
  | "title"
  | "description"
  | "releaseDate"
  | "coverUrl"
  | "backgroundUrl"
  | "screenshots"
  | "genres"
  | "developers"
  | "publishers"
  | "tags"
  | "rating"
  | "ageRating"
  | "providerUrl";

/** A community metadata provider as returned by the admin API. */
export interface MetadataProvider {
  id: number;
  name: string;
  baseUrl: string;
  /** Whether a bearer token is stored at rest. The token itself never leaves
   * the server. */
  secretConfigured: boolean;
  /** Lower runs first; IGDB always runs before every provider. */
  priority: number;
  enabled: boolean;
  /** Canonical field -> dot path in a non-canonical response. */
  mapping: Partial<Record<MetadataProviderField, string>>;
  createdAt: string;
  updatedAt: string;
}

/** Create/update payload. `token` is write-only. */
export interface MetadataProviderInput {
  name?: string;
  baseUrl?: string;
  /** Blank or absent keeps the stored token. */
  token?: string | null;
  clearToken?: boolean;
  priority?: number;
  enabled?: boolean;
  mapping?: Partial<Record<MetadataProviderField, string>>;
}

/** One metadata candidate returned by a provider. */
export interface ProviderCandidate {
  id: string;
  title: string;
  description?: string;
  releaseDate?: string;
  coverUrl?: string;
  backgroundUrl?: string;
  screenshots?: string[];
  genres?: string[];
  developers?: string[];
  publishers?: string[];
  tags?: string[];
  rating?: number;
  ageRating?: number;
  providerUrl?: string;
}

export interface ProviderTestResult {
  ok: boolean;
  candidates: ProviderCandidate[];
  error?: string;
  statusCode?: number;
  elapsedMs: number;
}

/** One record the editor can pick in the manual match dialog (#135). */
export interface MetadataCandidate {
  provider: string;
  providerName: string;
  providerId: string;
  providerUrl: string | null;
  title: string;
  year: number | null;
  coverUrl: string | null;
  summary: string | null;
  developers: string[];
  platforms: string[];
  /** Relevance score; higher is a closer title/year match. */
  score: number;
  /** `score` normalised to 0-1. */
  confidence: number;
  /** Whether this record is the game's current match. */
  selected: boolean;
}

/** Per-provider outcome of a candidates query. */
export interface MetadataProviderStatus {
  slug: string;
  name: string;
  ok: boolean;
  error: string | null;
  candidates: number;
  elapsedMs: number;
}

export interface MetadataCandidates {
  query: string;
  gameId: number;
  /** Metadata fields edited by hand; preserved by default when applying. */
  manualFields: string[];
  candidates: MetadataCandidate[];
  providers: MetadataProviderStatus[];
}

export interface MetadataApplyInput {
  provider: string;
  providerId: string;
  replaceManual?: boolean;
}

export interface LibraryStats {
  games: number;
  versions: number;
  totalBytes: number;
  users: number;
  byState: Record<ProgressState, number>;
}

export interface AuthResult {
  /** Present once every factor is verified. */
  token?: string;
  /** Present once every factor is verified. */
  user?: User;
  /** Token expiry, when the server tracks the session. */
  expiresAt?: string;
  /** The password was accepted but a second factor is still required (#166). */
  mfaRequired?: boolean;
  /** Single-use challenge for `POST /api/auth/login/mfa`. */
  challengeToken?: string;
  /** When the challenge stops being redeemable. */
  challengeExpiresAt?: string;
}

/** `GET /api/auth/mfa` (#166). */
/** `POST /api/auth/mfa/totp/enroll` response (#166). */
/** `POST /api/auth/mfa/recovery-codes` response (#166). */
/** `POST /api/auth/mfa/totp/activate` response (#166). */
/** Invitation lifecycle state (#166). */
/** `GET /api/invitations` item (#166). Never carries the token. */
/** `POST /api/invitations` response: the only time the token is returned. */
/** `GET /api/invitations/{token}` (#166). */
/** `POST /api/users/{id}/reset-password` response (#166). */
/** `POST /api/auth/desktop-handoff` (#157). Never contains a code or a token. */
export interface DesktopHandoff {
  /** When the pending handoff stops being redeemable. */
  expiresAt: string;
}

/** Device pairing (M6-B): the short code the console shows, the opaque state
    it polls with, and how often to poll. The token still arrives only through
    the desktop-handoff claim + exchange. */
export interface DevicePairing {
  code: string;
  state: string;
  expiresAt: string;
  intervalSeconds: number;
}

export interface DeviceApproval {
  expiresAt: string;
}

/**
 * Page the browser handoff opens: the sign-in page (default) or the first-run
 * setup page of a server that still has no users.
 */
export type OidcLoginPage = "login" | "setup";

/** `oidc_login_start` (#157): opened URL and the id used to poll/cancel. */
export interface OidcLoginStart {
  sessionId: string;
  /**
   * Plain server page for this attempt, offered when the browser cannot be
   * opened: `{server}/#/login`, or `{server}/#/setup` when setup was requested.
   */
  webLoginUrl: string;
  /** When the app stops waiting for the web page. */
  expiresAt: string;
}

/** `oidc_login_poll` status (#157). */
export type OidcLoginStatus = "pending" | "claimed" | "expired" | "cancelled" | "error";

/** `oidc_login_poll` result (#157). `code` is set only for `claimed`. */
export interface OidcLoginPoll {
  status: OidcLoginStatus;
  code: string | null;
  message: string | null;
}

export interface GameListQuery {
  q?: string;
  genre?: string;
  state?: ProgressState;
  bookmarked?: boolean;
  earlyAccess?: boolean;
  /** Earliest release year (inclusive). */
  yearFrom?: number;
  /** Latest release year (inclusive). */
  yearTo?: number;
  /** Minimum supported player count. */
  players?: number;
  /** Minimum played minutes (inclusive). */
  playtimeMin?: number;
  /** Maximum played minutes (inclusive). */
  playtimeMax?: number;
  /** Minimum rating (0-100). */
  minRating?: number;
  /** Metadata provider slug (`igdb`, `steam`, `demo`). */
  provider?: string;
  /** Platform slug for ROM entries (`snes`, `gba`, …). */
  platform?: string;
  /** Entry kind (`game` or `rom`). */
  kind?: "game" | "rom";
  /**
   * Availability filter (#210). The server defaults to `available` and hides
   * games whose archives are all missing; `all` is the "show missing" view.
   */
  status?: "available" | "missing" | "partial" | "all";
  sort?: "title" | "releaseDate" | "rating" | "addedAt" | "lastPlayed" | "playtime";
  order?: "asc" | "desc";
  page?: number;
  limit?: number;
}

/** One fuzzy-search suggestion returned by `GET /api/games/suggest`. */
export interface GameSuggestion {
  id: number;
  title: string;
  year: number | null;
  coverUrl: string | null;
  matchedField: "title" | "sortTitle" | "altTitle";
  matchedTitle: string;
  score: number;
}

export interface SuggestResponse {
  query: string;
  suggestions: GameSuggestion[];
}

export interface GameList {
  items: GameSummary[];
  total: number;
  page: number;
  limit: number;
}

export interface GamePatch {
  title?: string;
  description?: string | null;
  releaseDate?: string | null;
  rating?: number | null;
  genres?: string[];
  tags?: string[];
  developers?: string[];
  publishers?: string[];
  ageRating?: number | null;
  earlyAccess?: boolean;
  altTitles?: string[];
  players?: number | null;
  launch?: Partial<GameLaunchOptions>;
}

/* ------------------------------- community ------------------------------- */

/** Who can read a collection (#173). */
export type SmartField =
  | "genre"
  | "year"
  | "players"
  | "playtime"
  | "rating"
  | "installed"
  | "provider"
  | "title";

export type SmartOperator = "is" | "contains" | "gte" | "lte" | "between";

export interface SmartRule {
  field: SmartField;
  op?: SmartOperator;
  value: string | number | boolean;
  value2?: string | number;
}

export interface SmartRules {
  match: "all" | "any";
  rules: SmartRule[];
}

export interface Collection {
  id: number;
  name: string;
  description: string | null;
  isPublic: boolean;
  visibility: CollectionVisibility;
  kind: CollectionKind;
  rules: SmartRules;
  gameCount: number;
  owner: CollectionOwner;
  owned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CollectionInput {
  name: string;
  description?: string | null;
  isPublic?: boolean;
  visibility?: CollectionVisibility;
  kind?: CollectionKind;
  rules?: SmartRules;
  gameIds?: number[];
}

/** Owners can copy a public shelf by id or an unlisted one through its token. */
export interface CollectionImportInput {
  sourceId?: number;
  token?: string;
  password?: string;
  name?: string;
}

export interface CollectionImportResult {
  collection: Collection;
  created: boolean;
  added: number;
  skipped: number;
}

export interface CollectionShareLink {
  id: number;
  token?: string;
  collectionId: number;
  collectionName: string;
  label: string | null;
  expiresAt: string | null;
  hasPassword: boolean;
  viewCount: number;
  revokedAt: string | null;
  createdAt: string;
}

export interface CreateCollectionShareInput {
  expiresInHours?: number;
  password?: string;
  label?: string;
}

/** Public collection page (#173): metadata only, no account data. */
export interface CollectionShareOwner {
  displayName: string;
}

export interface CollectionShareGame {
  id: number;
  title: string;
  coverUrl: string | null;
  releaseYear: number | null;
  genres: string[];
}

export interface CollectionShareView {
  collection: {
    name: string;
    description: string | null;
    kind: CollectionKind;
    gameCount: number;
    owner: CollectionShareOwner | null;
    updatedAt: string;
  };
  games: CollectionShareGame[];
  expiresAt: string | null;
  hasPassword: boolean;
}

export type ActivityKind =
  | "game_added"
  | "game_installed"
  | "game_played"
  | "game_completed"
  | "collection_created"
  | "achievement_unlocked";

export interface Activity {
  id: number;
  kind: ActivityKind;
  createdAt: string;
  metadata: Record<string, unknown>;
  user: ActivityUser;
  game: ActivityGame | null;
  collection: ActivityCollection | null;
}

export interface ActivityPage {
  items: Activity[];
  nextBefore: number | null;
}

export interface PublicProfile {
  id: number;
  username: string;
  displayName: string | null;
  bio: string | null;
  avatarUrl: string | null;
  publicProfile: boolean;
  /** Whether friends may see online/last-seen presence (#161). */
  presenceEnabled: boolean;
  /** Whether friends see this account in their activity feed (#161). */
  friendsActivity: boolean;
  createdAt: string;
}

export interface PublicStats {
  games: number;
  completed: number;
  minutesPlayed: number;
  bookmarked: number;
  collections: number;
}

export interface PublicProfileResponse {
  user: PublicProfile;
  stats: PublicStats;
  library: GameSummary[];
  collections: Collection[];
}

export interface ProfilePatch {
  publicProfile?: boolean;
  presenceEnabled?: boolean;
  friendsActivity?: boolean;
  displayName?: string | null;
  bio?: string | null;
}

/* ------------------------- friends and presence -------------------------- */

/** Minimal account shape used by social responses. Never carries an email. */
export interface SocialUser {
  id: number;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
}

/** Game attached to a presence row; friends only see id and title. */
export interface FriendGame {
  id: number;
  title: string;
}

/** Presence of one friend, already filtered for visibility. */
export interface FriendPresence {
  state: "online" | "in_game" | "offline";
  game: FriendGame | null;
  lastSeen: string | null;
}

export interface Friend {
  user: SocialUser;
  since: string;
  /** `null` when the friend did not opt into presence. */
  presence: FriendPresence | null;
}

export interface FriendRequest {
  id: number;
  user: SocialUser;
  createdAt: string;
}

export interface FriendsResponse {
  friends: Friend[];
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
  blocked: SocialUser[];
}

export interface FriendRequestInput {
  username?: string;
  userId?: number;
}

export interface FriendPresenceEntry {
  userId: number;
  state: "online" | "in_game" | "offline";
  game: FriendGame | null;
  lastSeen: string | null;
}

export interface FriendsPresenceResponse {
  friends: FriendPresenceEntry[];
  pollAfterSeconds: number;
}

export interface PresenceStateResponse {
  enabled: boolean;
  state: "online" | "in_game" | "offline" | null;
  game: FriendGame | null;
  lastSeen: string | null;
  staleAfterSeconds: number;
}

export interface PresenceHeartbeat {
  state?: "online" | "in_game";
  gameId?: number;
}

/* ------------------------------ notifications ---------------------------- */

export type NotificationKind =
  | "friend_request"
  | "friend_accepted"
  | "friend_achievement"
  | "collection_share";

export interface NotificationAchievement {
  id: number;
  key: string;
  name: string;
  points: number;
}

export interface AppNotification {
  id: number;
  kind: NotificationKind;
  createdAt: string;
  readAt: string | null;
  actor: SocialUser | null;
  game: FriendGame | null;
  achievement: NotificationAchievement | null;
  payload: Record<string, unknown>;
}

export interface NotificationPage {
  items: AppNotification[];
  nextBefore: number | null;
  unreadCount: number;
}

export interface NotificationPrefs {
  friendRequests: boolean;
  friendAccepted: boolean;
  friendAchievements: boolean;
  collectionShares: boolean;
}

export interface NotificationReadResponse {
  updated: number;
  unreadCount: number;
}

/* ------------------------------- desktop -------------------------------- */

/** Named install/download/temp folder (#99). */
export type LocationKind = "install" | "download" | "temp";

export interface InstallLocation {
  /** Stable id passed to `install_game`; filled by the backend. */
  id: string;
  label: string;
  path: string;
  kind: LocationKind;
  /** At most one default per kind. */
  default: boolean;
  /**
   * Free space kept free on this library, in bytes (#290). Omitted payloads
   * keep the backend default of 5 GiB; `0` disables the floor.
   */
  minFreeBytes?: number;
}

/** Live probe for a location (#99). */
export interface LocationStatus extends InstallLocation {
  exists: boolean;
  writable: boolean;
  freeBytes: number | null;
  totalBytes: number | null;
  note: string | null;
  requiredBytes?: number | null;
  freeSpaceOk?: boolean | null;
  /** Free space kept free on this library, in bytes (#290). */
  minFreeBytes?: number;
  /** Mount point serving the folder, when a mount is mounted (#290). */
  mountPoint?: string | null;
  /** Message when the folder's mount is absent: offline, not deleted (#290). */
  offline?: string | null;
}

/** Volume kind reported by `suggest_storage_locations` (#145). */
export type StorageVolumeKind = "fixed" | "removable" | "network" | "other";

/** One detected install-root candidate (#145). Never created by the probe. */
export interface StorageSuggestion {
  path: string;
  /** Short volume name: `C:`, `Home`, `games`. */
  label: string;
  volume: string;
  kind: StorageVolumeKind;
  exists: boolean;
  writable: boolean;
  freeBytes: number | null;
  totalBytes: number | null;
  recommended: boolean;
  current: boolean;
  fallback: boolean;
  nearlyFull: boolean;
  note: string | null;
}

/** Response of `suggest_storage_locations` (#145). */
export interface StorageSuggestions {
  suggestions: StorageSuggestion[];
  recommendedPath: string | null;
  currentPath: string;
  currentIsFallback: boolean;
  needsChoice: boolean;
  platform: "windows" | "macos" | "linux";
}

/**
 * How a version is transported to this device (#235). `automatic` resolves the
 * fastest available path per version; `stream` and `classic` pin one path for
 * troubleshooting.
 */
export type DownloadPolicy = "automatic" | "stream" | "classic";

export interface LocalSettings {
  mode: "local" | "remote";
  /** Opt-in anonymous diagnostics (#171). */
  diagnosticsEnabled: boolean;
  /** Random install id used only with the diagnostics opt-in. */
  diagnosticsInstallId: string | null;
  /** Stable device-registry id (#184); generated on the first heartbeat. */
  deviceId: string;
  /** Display name shown on the phone's remote-install screen; null = host name. */
  deviceName: string | null;
  serverUrl: string;
  token: string | null;
  gamesDir: string | null;
  /** Where games are installed. Mirrors the default install location (#99). */
  installDir: string;
  /**
   * True once the user confirmed an install root (#145). While false, a new
   * install preselects the detected-drive recommendation instead of the
   * app-data default.
   */
  installRootConfirmed: boolean;
  downloadDir: string;
  /** Named locations (#99); installDir/downloadDir mirror the defaults. */
  locations: InstallLocation[];
  serverPort: number;
  /** Remote ZIP installs stream a tar of the archive entries instead of storing it. */
  streamInstall: boolean;
  /**
   * How a version is transported (#235). `automatic` (the default) resolves
   * the fastest path per version: the server's extracted files when available,
   * a per-entry stream for a ZIP, the classic archive otherwise. `stream` and
   * `classic` pin one path for troubleshooting. Absent means `automatic`.
   */
  downloadPolicy: DownloadPolicy;
  /** Graphics renderer choice (M5.4): auto, or the compatible fallback that
      sets WEBKIT_DISABLE_DMABUF_RENDERER=1 before the next window is created. */
  graphicsMode: "auto" | "compatible";
  /**
   * Serve the embedded server's extracted files to installs from this device
   * (#241). On by default in local mode: the server runs on the same machine
   * and the cache is bounded by `serverFileCacheBudgetGb`. Off makes the
   * embedded server answer 409 and the automatic policy silently falls back to
   * the archive. Applies the next time the local server starts.
   */
  serverFileCache: boolean;
  /**
   * Byte budget of the embedded server's extracted cache, in GiB (#241).
   * Clamped to 1..=1000 by the desktop; never unbounded.
   */
  serverFileCacheBudgetGb: number;
  /**
   * Where the archive is staged while it downloads (#226): the configured
   * download folder, or the install drive (the default since #235) so a
   * network download folder is not read back over SMB. Absent means
   * `installVolume`.
   */
  downloadStaging?: "configured" | "installVolume";
  /**
   * True once the user picked a download policy explicitly (#235). A settings
   * file written before this flag migrated from the historical `configured`
   * default to `installVolume`; an explicit `configured` survives because it
   * sets this flag.
   */
  downloadStagingConfirmed?: boolean;
  /** Keep the downloaded archive after a successful install. */
  keepArchives: boolean;
  /** Archive passwords, tried in order. */
  archivePasswords: string[];
  /** Global download cap in KiB/s (presented in Mb/s, #199). 0 means unlimited. */
  bandwidthLimitKib: number;
  /** Seconds without data before a download reconnects with Range (#195). */
  downloadStallTimeoutSecs: number;
  /**
   * How long a failed download keeps retrying automatically (#212), in
   * seconds. Default 6 h; 0 keeps retrying while the app is open. Permanent
   * errors stop immediately either way.
   */
  downloadRetryWindowSecs: number;
  /** Re-enter interrupted downloads after an app restart (#212), default true. */
  autoResumeDownloads: boolean;
  /**
   * Keep the machine awake for this many minutes after the last install, game
   * or stream ends (#288). Default 5; 0 releases the inhibitor immediately;
   * bounded 0..=60.
   */
  keepAwakeAfterMinutes: number;
  /**
   * Parallel archive downloads (#221): 1 (default) or 2. Extraction stays
   * serialised either way.
   */
  downloadConcurrency: number;
  /**
   * Prepare shaders after an install for every game (#293). Off by default;
   * a warm start runs the game once. A per-game choice wins.
   */
  shaderPrepAfterInstall: boolean;
  /** Time budget of one warm start, in seconds (#293); 30..=900. */
  shaderPrepBudgetSecs: number;
  /** Per-game preparation records (#293), keyed by game id as a string. */
  shaderPrep: Record<string, ShaderPrepRecord>;
  /** Closing the window hides Ludex to the tray instead of quitting. */
  closeToTray: boolean;
  /** Use the OS title bar instead of Ludex's own (#111). Off by default. */
  nativeTitleBar: boolean;
  /**
   * Start Ludex when the user signs in to this computer (#393). Off by
   * default; the OS entry is written by the desktop app, never by the browser.
   */
  launchAtLogin: boolean;
  /**
   * A login start stays in the tray instead of opening the window (#393).
   * Manual launches always open the window; the pair is off unless
   * `launchAtLogin` is on.
   */
  startMinimized: boolean;
  /** Release channel followed by the app updater. */
  updateChannel: "stable" | "early";
  /** Check for app updates at startup (throttled to once per 24 h). */
  checkUpdatesOnStartup: boolean;
  /** Last update check, RFC 3339. */
  lastUpdateCheckAt: string | null;
  /** Version the user skipped (#163); only silences notifications. */
  skippedUpdateVersion?: string | null;
  /** Version an OS notification was already raised for (#213); prevents repeats. */
  notifiedUpdateVersion?: string | null;
  /** Publish the running game as Discord Rich Presence (#12). Off by default. */
  discordPresence: boolean;
  /** Discord application id used for Rich Presence (not a bot token). */
  discordClientId: string;
  /** Argument sets tried in order by the silent installer (#7). Empty = presets. */
  installerSilentArgs: string[][];
  /** Seconds one silent install attempt may run before it is killed. */
  installerTimeoutSecs: number;
  /** Steam root overriding auto-discovery (#13). Empty = detect. */
  steamRoot: string;
  /** `umu-run` override for the compatibility scan (#90). Empty = detect. */
  compatUmuPath: string;
  /** Proton folder or `proton` script override (#90). Empty = detect. */
  compatProtonPath: string;
  /** `wine` override for the compatibility scan (#90). Empty = detect. */
  compatWinePath: string;
  /** Recomp builder override per catalog entry (#393): a binary or its folder. */
  recompToolPaths?: Record<string, string>;
  /** Launch mode new games start with on Linux (#89). */
  defaultLaunchMode: LaunchMode;
  /** Global audio output override (#289); empty follows the system default. */
  audioDefaultSink?: string;
  /** Explicit Ludusavi manifest file (#107). Empty = auto-managed copy, then a detected install. */
  ludusaviManifestPath: string;
  /** `ludusavi` binary override (#107). Empty = look for it on PATH. */
  ludusaviBinary: string;
  /** Download/refresh the save database automatically (#153), at most once per 24 h. */
  ludusaviManifestAutoUpdate: boolean;
  /** Mirror or pinned URL for the manifest download (#153). Empty = the canonical upstream file. */
  ludusaviManifestUrl: string;
  /** Global default for automatic save backups after a session (#108). */
  cloudAutoSync: boolean;
  /** Stable opaque device id generated on first use (#108). */
  cloudDeviceId: string;
  /** Device name shown on snapshots (#108); null uses the host name. */
  cloudDeviceLabel: string | null;
  /** Saved Ludex servers (#24). Tokens live in the secret store, never here. */
  servers: ServerProfile[];
  /** Id of the profile backing `serverUrl`/`token`. */
  activeServerId: string;
  /** Sunshine `apps.json` override (#97). Empty = detect. */
  sunshineAppsPath: string;
  /** Sunshine `sunshine.conf` override (#97). Empty = next to apps.json. */
  sunshineConfPath: string;
  /** Moonlight binary override (#98). Empty = detect. */
  moonlightBinary: string;
  /** Moonlight config override (#98). Empty = detect. */
  moonlightConfigPath: string;
  /** Manual Moonlight host name or IP (#151) for builds Ludex cannot read. */
  moonlightHost: string;
  /**
   * Publish one `Ludex` console app to Sunshine instead of one entry per game
   * (#172). Off by default so an existing per-game setup is unchanged.
   */
  consoleMode: boolean;
  /** Sunshine name of the console app (#172); empty means `Ludex`. */
  consoleAppName: string;
  /** Start the console app fullscreen (default); off publishes `--windowed`. */
  consoleFullscreen: boolean;
  /** In-console chord that quits back to the desktop (#172), e.g. `f12`. */
  consoleExitShortcut: string;
  /**
   * Expert option: keep publishing one Sunshine app per game in addition to
   * the console app (#172). Ignored while `consoleMode` is off.
   */
  consolePerGameApps: boolean;
  /** Ordered GameVault install roots (#134). */
  gamevaultRoots: string[];
  /** Folder depth used by GameVault scans (#134), 4-8, default 6. */
  gamevaultScanDepth: number;
  /**
   * Launcher sources `launcher_scan` may read (#155), in display order. All
   * are enabled by default; an empty list means the user unchecked everything.
   * Disabling a source never removes games already imported from it.
   */
  launcherSources: LauncherId[];
  /** Ludex UI language mirrored from the web locale (#148), used by the launch-time config sync. */
  uiLanguage?: string;
  /** Ludex profile display name mirrored from the web profile (#148). */
  playerName?: string;
  /**
   * Account preference mirror (#201). The web app writes the account document
   * here so a native launch, or a webview whose profile was reset, still sees
   * the user's theme, layout and update choice. Device paths stay separate.
   */
  accountTheme?: string;
  accountBigPictureLayout?: string;
  accountLibraryView?: string;
  accountSound?: boolean;
  accountHaptics?: boolean;
  accountUpdatePrompt?: string;
  /** `app-and-os`, `app` or `off`; mirrors the account document (#213). */
  accountUpdateNotifications?: string;
  /** In-game controller overlay (#144). On by default. */
  overlayEnabled?: boolean;
  /** Gesture recognised by the native listener (#144). */
  overlayTrigger?: OverlayTrigger;
  /** Overlay panel background opacity, 0.35-1.0 (#144). */
  overlayOpacity?: number;
  /** Overlay panel scale, 0.6-1.3 (#144). */
  overlayScale?: number;
  /** Tabs shown in the overlay (#144); the game tab is always drawn. */
  overlayTabs?: OverlayTabId[];
  /** Games where the overlay stays off (#144). Local to this device. */
  overlayDisabledGames?: number[];
  /**
   * Last host preflight result (#285), persisted so a launch does not re-probe
   * the whole stack. `null`/absent means "not checked yet"; the manual
   * "Re-run checks" replaces it and a successful package install clears it.
   */
  hostPreflight?: HostReport | null;
}

/* --------------------- in-game overlay (#144) ---------------------------- */

/** Gesture that opens the overlay. */
export type OverlayTrigger = "doubleHome" | "chord" | "keyboard";

/** Content tab of the overlay, in canonical display order. */
export type OverlayTabId = "game" | "library" | "downloads" | "achievements";

/** One controller as reported by the native global listener. */
export interface OverlayController {
  /** Process-local id, stable while the pad stays connected. */
  id: string;
  name: string;
  /** True for the pad that produced input most recently. */
  active: boolean;
  battery: number | null;
  charging: boolean;
}

/** Native listener state shown in the overlay and in Settings. */
export interface OverlayListenerStatus {
  /** `gilrs`, `unsupported` or `failed`. */
  backend: string;
  /** True once `gilrs` initialised and controllers can be read. */
  available: boolean;
  /** True while the listener thread is alive (including its retry loop). */
  running: boolean;
  platform: string;
  reason: string | null;
  controllers: OverlayController[];
}

/** Static platform capabilities reported by the desktop. */
export interface OverlayCapabilities {
  platform: string;
  /** A separate always-on-top window exists on this platform. */
  floatingWindow: boolean;
  alwaysOnTop: boolean;
  globalListener: boolean;
  /** The Guide/Home/PS button reaches the process (never on Windows). */
  guideButton: boolean;
  chord: boolean;
}

/** Whether the configured trigger can actually fire on this host. */
export interface OverlayTriggerStatus {
  trigger: OverlayTrigger;
  guideEnabled: boolean;
  chordEnabled: boolean;
  /** Gesture that will fire first, or `none` when no pad gesture can. */
  effective: "guide" | "chord" | "keyboard" | "none";
  deliverable: boolean;
  /** Stable code the settings panel translates. */
  noteCode: string | null;
  /** English fallback. */
  note: string | null;
}

/** One line of the "why does it not open" checklist. */
export interface OverlayCheck {
  /** Stable code the settings panel translates. */
  id: string;
  level: "ok" | "info" | "warning" | "blocking";
  /** English fallback for an unknown id. */
  message: string;
}

/** Status decision tree result. */
export interface OverlayDiagnostics {
  canOpen: boolean;
  triggerDeliverable: boolean;
  /** A floating window can draw above the running game. */
  overGame: boolean;
  /** First blocking check id, else the first warning, else `ready`. */
  summary: string;
  checks: OverlayCheck[];
}

/**
 * Last pad button the global listener saw (#228). It separates "no pad input
 * at all" from "the gesture was not recognised".
 */
export interface OverlayLastButton {
  /** Process-local pad id, or its name when the backend reports one. */
  pad: string | null;
  /** Button name as the backend spells it, e.g. `Guide`, `LB`, `Start`. */
  button: string;
  /** RFC 3339 timestamp. */
  at: string;
}

/**
 * Facts returned by a forced test open (#228). A desktop older than that
 * reports nothing here, so every field stays optional.
 */
export interface OverlayWindowResult {
  presentation?: "closed" | "window" | "inApp";
  windowCreated?: boolean;
  windowVisible?: boolean;
  /** Plain error from the desktop when creation, show or focus failed. */
  windowError?: string | null;
  /** Monitor the window was placed on, when the desktop names it. */
  monitor?: string | null;
}

/** Foreground window the overlay would cover. */
export interface OverlayForeground {
  title: string | null;
  fullscreen: "windowed" | "fullscreen" | "unknown";
}

/** Last trigger/open/close attempt. */
export interface OverlayTriggerEvent {
  /** RFC 3339 timestamp. */
  at: string;
  source: string;
  action: string;
  outcome: "openedWindow" | "openedInApp" | "closed" | "ignored";
  detail: string | null;
}

/** The game currently running, as shown in the overlay. */
export interface OverlayGameState {
  sessionId: string;
  gameId: number;
  title: string;
  /** Root pid of the launched game (absent on an older desktop). */
  pid?: number;
  /** RFC 3339 launch time. */
  startedAt: string;
  /** Seconds since the launch. */
  elapsedSeconds: number;
  /** Finished playtime plus the current session, in seconds. */
  totalSeconds: number;
  /** True when the overlay is disabled for this game. */
  disabled: boolean;
}

/** Everything the overlay UI and the settings panel need. */
export interface OverlayStatus {
  enabled: boolean;
  open: boolean;
  trigger: OverlayTrigger;
  opacity: number;
  scale: number;
  tabs: OverlayTabId[];
  disabledGames: number[];
  game: OverlayGameState | null;
  gameDisabled: boolean;
  /** `window` = floating window over the game, `inApp` = inside the main window. */
  presentation: "closed" | "window" | "inApp";
  listener: OverlayListenerStatus;
  /** Static capabilities of this build/host. */
  capabilities: OverlayCapabilities;
  /** Whether the configured trigger can actually fire. */
  triggerStatus: OverlayTriggerStatus;
  /** "Why does it not open" checklist. */
  diagnostics: OverlayDiagnostics;
  /** Foreground window while a game is running. */
  foreground: OverlayForeground | null;
  /** Last trigger/open/close attempt. */
  lastTrigger: OverlayTriggerEvent | null;
  /**
   * Button events the global listener has seen since it started (#228).
   * `undefined` means the desktop is older and does not count them.
   */
  eventsSeen?: number;
  /** Last pad button the listener saw (#228); optional for older desktops. */
  lastButton?: OverlayLastButton | null;
  /** When the floating window was last shown (#228); optional for older desktops. */
  windowShownAt?: string | null;
  /** Platform limitation, shown verbatim in Settings. */
  platformNote: string;
  /** Shortcut that works while Ludex is focused. */
  keyboardShortcut: string;
}

/** Answer of `open_overlay`: the status plus what the window did (#228). */
export type OverlayOpenResult = OverlayStatus & OverlayWindowResult;

/** Partial update accepted by `set_overlay_settings`. */
export interface OverlaySettingsPatch {
  enabled?: boolean;
  trigger?: OverlayTrigger;
  opacity?: number;
  scale?: number;
  tabs?: OverlayTabId[];
  disabledGames?: number[];
  /** Opt-in anonymous diagnostics and crash reports (#171). Off by default. */
  diagnosticsEnabled?: boolean;
  /** Random install id generated locally when diagnostics are enabled (#171). */
  diagnosticsInstallId?: string;
}

/* ------------------ Anonymous diagnostics and crash reports (#171) ----------------- */

/** One report stored on this device by the desktop app. */
export interface DiagnosticsReportSummary {
  id: string;
  createdAt: string;
  kind: string;
  summary: string;
  sent: boolean;
}

/** Local diagnostics state returned by the desktop commands. */
export interface DiagnosticsStatus {
  enabled: boolean;
  installId: string;
  appVersion: string;
  platform: string;
  os: string;
  locale: string;
  channel: string;
  reports: DiagnosticsReportSummary[];
  unsent: number;
  /** Redacted download bundle (#212): at most 10 jobs, never a token. */
  downloads?: DownloadJobDiagnostics[];
}

/** One download job in the diagnostics bundle (#212). */
export interface DownloadJobDiagnostics {
  jobId: string;
  gameId: number;
  phase: InstallPhase;
  stream: boolean;
  /** Connection attempt when the snapshot was taken. */
  attempt: number;
  /** Bytes on disk: the offset the next request resumes from. */
  offset: number;
  bytesTotal: number | null;
  httpStatus: number | null;
  lastError: string | null;
  nextRetryAt: string | null;
  waitingForNetwork: boolean;
}

/** Exact payload a send would use, as shown in the preview. */
export interface DiagnosticsPreview {
  reportId: string;
  payload: Record<string, unknown>;
}

/** Result of an explicit send. */
export interface DiagnosticsSendOutcome {
  reportId: string;
  sent: boolean;
}

/** One report stored by the server for admin review. */
export interface ServerDiagnosticsReport {
  id: number;
  installId: string;
  appVersion: string;
  platform: string;
  os: string;
  locale: string;
  channel: string;
  errorKind: string;
  summary: string;
  detail: Record<string, unknown>;
  createdAt: string;
}

/** One aggregate count in the admin page. */
export interface DiagnosticsCount {
  value: string;
  count: number;
}

/** Admin diagnostics page with counts and recent reports. */
export interface DiagnosticsPage {
  items: ServerDiagnosticsReport[];
  nextBefore: number | null;
  total: number;
  byVersion: DiagnosticsCount[];
  byKind: DiagnosticsCount[];
  byPlatform: DiagnosticsCount[];
  retentionDays: number;
}

/* ------------------- Ludusavi save-path manifest (#153) ------------------ */

/**
 * Cached save-path manifest. Ludex downloads the official Ludusavi asset so a
 * fresh install detects saves without installing anything. Local only: the
 * manifest, its path and this status are never sent to the server.
 */
export interface ManifestStatus {
  present: boolean;
  /** Cached file path (`{appDataDir}/manifest/…`); null when absent. */
  path: string | null;
  /** `sha256:<12 hex>` of the cached file, when known. */
  version: string | null;
  /** RFC 3339 timestamp of the last successful download. */
  updatedAt: string | null;
  /** RFC 3339 timestamp of the last check, successful or not. */
  checkedAt: string | null;
  /** Effective download URL (canonical file or the user's mirror). */
  source: string;
  sizeBytes: number;
  /** False when the user turned automatic downloads off. */
  autoUpdate: boolean;
  /** Older than the 24 h refresh interval, or never checked. */
  stale: boolean;
  /** Last download error, kept so the panel can explain a no-op check. */
  error: string | null;
  message: string;
}

/** Result of a manual "Update manifest" click. */
export interface ManifestUpdate extends ManifestStatus {
  /** True when the cached file was replaced. */
  updated: boolean;
  /** True when the server answered `304 Not Modified`. */
  notModified: boolean;
}

/* --------------------------- servers and profiles (#24) ------------------ */

export interface ServerProfile {
  id: string;
  label: string;
  url: string;
  username: string | null;
  lastUsedAt: string | null;
  createdAt: string | null;
  active: boolean;
  local: boolean;
  hasToken: boolean;
}

export interface ServerList {
  servers: ServerProfile[];
  activeId: string | null;
  tokenStorage: "keychain" | "database";
  keychain: string | null;
  warning: string | null;
  message: string | null;
}

export interface ServerTest {
  ok: boolean;
  status: number | null;
  version: string | null;
  latencyMs: number;
  message: string;
}

/* --------------------- Sunshine host and Moonlight (#97, #98) ------------ */

/** Runtime console status (#172); `active` only when `ludex --console` ran. */
export interface ConsoleStatus {
  active: boolean;
  fullscreen: boolean;
  appName: string;
  exitShortcut: string;
}

export interface SunshineStatus {
  detected: boolean;
  platform: string;
  appsPath: string | null;
  confPath: string | null;
  binary: string | null;
  source: string | null;
  overridden: boolean;
  appsFound: boolean;
  entries: number;
  managedEntries: number;
  /** Windows denies writes to the detected apps.json; a one-time grant fixes it (#182). */
  needsElevation: boolean;
  warnings: string[];
  message: string;
}

/* ----------------- Streaming host prerequisites (#291) ------------------ */

export type StreamCheckStatus = "ok" | "warning" | "missing" | "broken" | "unknown";

export interface StreamCheck {
  id: string;
  label: string;
  status: StreamCheckStatus;
  detail: string;
  hint?: string;
}

export interface StreamService {
  unit: string | null;
  enabled: boolean;
  active: boolean;
  detail: string;
}

export interface StreamCapture {
  kms: boolean;
  drmNodes: number;
  session: string | null;
  sessionType: string | null;
  seat: string | null;
  sessionActive: boolean | null;
  detail: string;
}

export interface DisplayOutput {
  name: string;
  connected: boolean;
  active: boolean | null;
  width: number | null;
  height: number | null;
}

export interface NetworkMtu {
  interface: string;
  mtu: number;
  up: boolean;
  tunnel: boolean;
}

export interface MtuChoice {
  interface: string;
  mtu: number;
  packetSize: number;
  source: "override" | "tunnel" | "route" | "lowest";
  detail: string;
}

export interface StreamEncoder {
  available: boolean;
  hardware: boolean;
  names: string[];
  detail: string;
}

export interface StreamHostReport {
  supported: boolean;
  detected: boolean;
  ready: boolean;
  binary: string | null;
  version: string | null;
  configPath: string | null;
  configExists: boolean;
  configuredOutput: string | null;
  configuredAudio: string | null;
  configuredPacketSize: number | null;
  service: StreamService;
  capture: StreamCapture;
  outputs: DisplayOutput[];
  interfaces: NetworkMtu[];
  mtu: MtuChoice | null;
  encoder: StreamEncoder;
  credentialsStored: boolean;
  configRevertible: boolean;
  firewallRevertible: boolean;
  checks: StreamCheck[];
  warnings: string[];
  message: string;
  checkedAt: string;
  durationMs: number;
}

export interface StreamSelfTest {
  ready: boolean;
  findings: StreamCheck[];
  message: string;
}

export interface StreamSelfTestReport {
  host: StreamHostReport;
  selfTest: StreamSelfTest;
}

export interface StreamConfigEdit {
  key: string;
  value: string;
  previous: string | null;
}

export interface StreamPlannedFile {
  path: string;
  action: "write" | "backup" | "delete";
  bytes: number;
  mode: string;
  preview: string;
}

export interface StreamConfigPlan {
  path: string;
  exists: boolean;
  output: string;
  packetSize: number;
  interface: string;
  edits: StreamConfigEdit[];
  files: StreamPlannedFile[];
  commands: string[];
  backup: string;
  needsElevation: boolean;
  applicable: boolean;
  blocked: string | null;
  warnings: string[];
  message: string;
}

export interface StreamConfigApply {
  path: string;
  backup: string;
  written: boolean;
  sha256: string;
  edits: StreamConfigEdit[];
  restartRequired: boolean;
  message: string;
}

export interface StreamConfigRevert {
  restored: boolean;
  path: string;
  removed: boolean;
  sha256: string | null;
  message: string;
}

export interface FirewallRule {
  protocol: "tcp" | "udp";
  first: number;
  last: number;
  purpose: string;
}

export interface FirewallPlan {
  tool: "ufw" | "firewalld" | "nftables" | "none";
  label: string;
  rules: FirewallRule[];
  commands: string[];
  applied: boolean;
  needsElevation: boolean;
  supported: boolean;
  blocked: string | null;
  message: string;
}

export interface FirewallReport {
  tool: string;
  opened: string[];
  skipped: string[];
  commands: string[];
  message: string;
}

export interface StreamPairingOutcome {
  mode:
    | "paired"
    | "pin-rejected"
    | "credentials-required"
    | "unreachable"
    | "invalid-pin"
    | "browser"
    | "failed";
  url: string;
  status: number | null;
  apps: number | null;
  credentialsSaved: boolean;
  message: string;
}

export interface StreamHostError {
  code: string;
  message: string;
}


export interface SunshinePreviewEntry {
  gameId: number;
  title: string;
  name: string;
  cmd: string;
  workingDir: string;
  imagePath: string | null;
  action: "add" | "update" | "unchanged";
  needsLudexScheme: boolean;
  /** True for the single console entry, which uses `gameId: 0` (#172). */
  console?: boolean;
}

export interface SunshineRemoval {
  name: string;
  gameId: number | null;
}

export interface SunshineSkipped {
  gameId: number;
  title: string;
  reason: string;
}

export interface SunshinePreview {
  status: SunshineStatus;
  entries: SunshinePreviewEntry[];
  removals: SunshineRemoval[];
  skipped: SunshineSkipped[];
  canSync: boolean;
  message: string;
}

export interface SunshineReport {
  written: boolean;
  dryRun: boolean;
  appsPath: string | null;
  backupPath: string | null;
  added: number;
  updated: number;
  unchanged: number;
  removed: number;
  managedEntries: number;
  skipped: SunshineSkipped[];
  message: string;
}

/**
 * Rejection payload of `sunshine_sync` (#182). A plain string is still possible
 * from older desktop builds, so read `message` with `errorMessage()`.
 */
export interface SunshineError {
  code: "sunshine_error" | "sunshine_write_failed" | "sunshine_needs_elevation";
  message: string;
  needsElevation: boolean;
}

/** Result of `grant_sunshine_write_access` (#182). */
export interface SunshineGrant {
  /** `cancelled` means the user declined the one UAC prompt; nothing changed. */
  status: "granted" | "cancelled" | "failed";
  path: string | null;
  message: string;
}

export interface MoonlightHost {
  name: string;
  address: string;
  localAddress: string | null;
  remoteAddress: string | null;
  manualAddress: string | null;
  paired: boolean;
}

export interface MoonlightStatus {
  detected: boolean;
  platform: string;
  binary: string | null;
  configPath: string | null;
  /** `Moonlight.ini`, `Windows registry`, `Moonlight.conf` or `override` (#151). */
  configSource: string | null;
  configFound: boolean;
  /** Manual host fallback from Settings → Streaming (#151). */
  manualHost: string | null;
  hosts: MoonlightHost[];
  supported: boolean;
  warnings: string[];
  message: string;
}

export interface StreamLaunch {
  launched: boolean;
  host: string;
  app: string;
  command: string[];
  message: string;
}

export interface StreamTarget {
  published: boolean;
  appName: string | null;
  gameId: number;
  hosts: MoonlightHost[];
  moonlight: MoonlightStatus;
  sunshine: SunshineStatus;
  message: string;
}

export type RemotePlayProtocol = "tcp" | "udp";

/** The exact ports the remote play wizard may map (#179). */
export interface RemotePlayPortPlan {
  tcp: number[];
  udp: number[];
  leaseSecs: number;
  microphone: boolean;
  total: number;
  /** Ports Sunshine has but Ludex never forwards (TCP 47990, UDP 5353). */
  neverMapped: number[];
  warnings: string[];
}

/** Tauri rejects a remote play command with this shape (#179). */
export interface RemotePlayFailure {
  code: string;
  message: string;
}

export interface RemotePlayGateway {
  location: string;
  controlUrl: string;
  serviceType: string;
  friendlyName: string;
  model: string;
}

export interface RemotePlayActiveMapping {
  protocol: RemotePlayProtocol;
  externalPort: number;
  internalPort: number;
  internalClient: string;
  leaseSecs: number;
  description: string;
  /** Unix seconds; the router drops the mapping at or after this time. */
  expiresAt: number;
}

export interface RemotePlaySession {
  gateway: RemotePlayGateway | null;
  mappings: RemotePlayActiveMapping[];
  publicIp: string | null;
  lanIp: string | null;
  updatedAt: string | null;
}

export interface RemotePlayVpnAddress {
  address: string;
  interface: string;
  service: string;
}

export interface RemotePlayVpnStatus {
  detected: boolean;
  services: string[];
  /** Address to enter in Moonlight when the VPN is active. */
  address: string | null;
  /** Every VPN/mesh address, with its interface and service (#206). */
  addresses: RemotePlayVpnAddress[];
  /** VPN adapters with no usable address, so the wizard can explain the fallback (#206). */
  interfaces: string[];
  message: string;
}

export type RemotePlayAddressKind =
  | "vpn"
  | "lan"
  | "ipv6"
  | "cgnat"
  | "public"
  | "ula"
  | "link_local"
  | "loopback"
  | "virtual";

/** One classified local address (#206). */
export interface RemotePlayLocalAddress {
  address: string;
  interface: string;
  kind: RemotePlayAddressKind;
  /** Set for a known VPN/mesh adapter only. */
  service: string | null;
  prefix: number;
}

/** The address the wizard advertises, with the reason it was chosen (#206). */
export interface RemotePlayAdvertisedAddress {
  address: string | null;
  /** `vpn`, `lan`, `ipv6` or `none`. */
  source: "vpn" | "lan" | "ipv6" | "none";
  interface: string | null;
  service: string | null;
  reason: string;
}

export interface RemotePlaySunshineStatus {
  running: boolean;
  configPath: string | null;
  portBase: number;
  portsOpen: number[];
  upnpEnabled: boolean;
  originWebUiAllowed: string | null;
  originPinAllowed: string | null;
  wanEncryptionMode: number | null;
  blockers: string[];
  warnings: string[];
  message: string;
}

export interface RemotePlayUpnpStatus {
  available: boolean;
  friendlyName: string | null;
  model: string | null;
  message: string;
}

export interface RemotePlayDirectAssessment {
  allowed: boolean;
  /** `ok`, `cgnat`, `double_nat`, `upnp_unavailable`, `public_igd`, … */
  code: string;
  message: string;
  vpnRecommended: boolean;
}

export interface RemotePlayStatus {
  platform: string;
  lanIp: string | null;
  ipv6: string | null;
  publicIp: string | null;
  vpn: RemotePlayVpnStatus;
  /** Every local address, classified (#206). */
  addresses: RemotePlayLocalAddress[];
  /** The address the wizard shows, with the reason it was chosen (#206). */
  advertised: RemotePlayAdvertisedAddress;
  sunshine: RemotePlaySunshineStatus;
  upnp: RemotePlayUpnpStatus;
  direct: RemotePlayDirectAssessment;
  active: RemotePlaySession;
  leaseDefaultSecs: number;
  leaseMinSecs: number;
  leaseMaxSecs: number;
  warnings: string[];
  message: string;
}

export interface RemotePlayPortResult {
  protocol: RemotePlayProtocol;
  port: number;
  /** `reachable`, `mapped`, `not_mapped`, `conflict` or `unknown`. */
  status: "reachable" | "mapped" | "not_mapped" | "conflict" | "unknown";
  mapped: boolean;
  /** null for UDP: no partner node is available to probe it. */
  reachable: boolean | null;
  description: string | null;
  note: string;
}

export interface RemotePlayVerification {
  verified: boolean;
  publicIp: string | null;
  lanIp: string | null;
  reachable: boolean | null;
  ports: RemotePlayPortResult[];
  notes: string[];
  message: string;
}

export interface RemotePlayReport {
  enabled: boolean;
  publicIp: string | null;
  lanIp: string | null;
  leaseSecs: number;
  mappings: RemotePlayActiveMapping[];
  verification: RemotePlayVerification;
  message: string;
}

export interface RemotePlayCleanupPort {
  protocol: RemotePlayProtocol;
  port: number;
  status: "removed" | "absent" | "failed";
  note: string;
}

export interface RemotePlayCleanup {
  complete: boolean;
  removed: number;
  ports: RemotePlayCleanupPort[];
  message: string;
}

export interface InstalledGame {
  gameId: number;
  versionId: number;
  title: string;
  version: string | null;
  installPath: string;
  executable: string | null;
  sizeBytes: number;
  installedAt: string;
  lastLaunchedAt: string | null;
  /** Fingerprint of the archive this install came from, when known. */
  archiveHash?: string | null;
  /** `steam` entries were imported from a Steam library and launch through Steam. */
  /** `ludex` entries were installed here, `adopted` folders were linked in place (#129), `recomp` ports were built from a dump on this machine; everything else is a launcher import (#116). */
  source?: "ludex" | "adopted" | "recomp" | LauncherId;
  /** External launch URI for imported entries (`steam://rungameid/…`). */
  launchUri?: string | null;
}

/** Kind of program found in an install folder (#143). */
export type GameExecutableKind = "launch" | "installer" | "uninstaller" | "other";

/** One program inside the install folder of a game (#143). */
export interface GameExecutable {
  /** Path relative to the install folder, forward slashes, never escapes it. */
  path: string;
  name: string;
  sizeBytes: number;
  /** RFC 3339, null when the filesystem does not expose it. */
  modifiedAt: string | null;
  kind: GameExecutableKind;
  /** True for the file Ludex would launch now (`pick_executable`). */
  recommended: boolean;
}

/** Result of scanning an install folder for the Launch options pickers (#143). */
export interface GameExecutables {
  gameId: number;
  installPath: string;
  entries: GameExecutable[];
  /** Skipped links, unreadable folders, truncation. */
  notes: string[];
  scannedAt: string;
  /** True when the answer came from the short-lived desktop cache. */
  cached: boolean;
}

/** An index row that already exists for the game being adopted (#129). */
export interface AdoptExistingInstall {
  gameId: number;
  title: string;
  source: string;
  installPath: string;
}

/** Read-only preview of linking an existing folder (#129). */
export interface AdoptPreview {
  folder: string;
  executable: string | null;
  /** Ranked executables found in the folder (#134); choose one manually. */
  executableCandidates: string[];
  sizeBytes: number;
  fileCount: number;
  /** 0 means unknown; versions are never guessed from the title. */
  versionId: number;
  version: string | null;
  warnings: string[];
  existing: AdoptExistingInstall | null;
}

export interface AdoptInstallArgs {
  gameId: number;
  folder: string;
  versionId?: number | null;
  version?: string | null;
  executable?: string | null;
  /** Required to replace an existing ludex/launcher row. */
  replace?: boolean;
  title?: string | null;
}

/** Preview of deleting an adopted folder, or the result once confirmed. */
export interface DeleteAdoptedPreview {
  folder: string;
  sizeBytes: number;
  fileCount: number;
  deleted: boolean;
  /** The folder was already gone; only the index row was removed. */
  missing: boolean;
  warnings: string[];
}

export interface ManifestProgress {
  gameId: number;
  filesDone: number;
  filesTotal: number;
  bytesDone: number;
  bytesTotal: number;
  message: string;
}

export interface ManifestReport {
  gameId: number;
  files: number;
  bytes: number;
  builtAt: string;
}

/** How a GameVault folder matched the library (#129). */
export type GameVaultMatchStatus = "exact" | "containment" | "ambiguous" | "none";

export interface GameVaultCandidate {
  folder: string;
  name: string;
  /** Configured GameVault root this folder was found under (#134). */
  sourceRoot: string;
  /** Executable Ludex would launch now; null means "link anyway and choose". */
  executable: string | null;
  /** Every plausible executable found, best first (#134). */
  executableCandidates: string[];
  sizeBytes: number;
  fileCount: number;
  /** Title read from an optional `gamevault.json`, never written. */
  metadataTitle: string | null;
  matchedGameId: number | null;
  matchedTitle: string | null;
  matchStatus: GameVaultMatchStatus;
  /** `adopted`, `ludex` or a launcher id when the folder is already indexed. */
  installed: string | null;
  /** Informational diagnostics: skipped subfolders, depth, chosen candidate. */
  notes: string[];
  /** Problems that need attention: unreadable folders, broken links. */
  warnings: string[];
}

/** Status of one configured root in a multi-root scan (#134). */
export interface GameVaultRootScan {
  root: string;
  candidates: number;
  warnings: string[];
  /** Set when the root itself could not be read or prepared. */
  error: string | null;
}

/** A GameVault root proposed by the read-only auto-detection (#134). */
export interface GameVaultRootProposal {
  path: string;
  /** Why it is proposed: usual location, GameVault config file… */
  reason: string;
  exists: boolean;
  /** Already in the configured list: nothing to do. */
  configured: boolean;
  /** Immediate subfolders that look like game folders. */
  gameFolders: number;
}

export interface GameVaultScan {
  /** One status per configured root, in configured order. */
  roots: GameVaultRootScan[];
  candidates: GameVaultCandidate[];
  warnings: string[];
  /** False when the server could not be listed, so nothing was matched. */
  matched: boolean;
  /** Folder depth used for this scan (4-8). */
  maxDepth: number;
}

export interface GameVaultAdoptEntry {
  folder: string;
  gameId: number;
  versionId?: number | null;
  version?: string | null;
  /** Executable chosen among the ranked candidates; empty = detected. */
  executable?: string | null;
}

export interface GameVaultAdoptSkip {
  folder: string;
  reason: string;
}

export interface GameVaultAdoptReport {
  adopted: InstalledGame[];
  skipped: GameVaultAdoptSkip[];
}

/* --------------------------- desktop extras ------------------------------ */

export interface InstallerPlan {
  executable: string | null;
  /** Installer-looking executables found in the install folder. */
  detected: string[];
  attempts: string[][];
  timeoutSecs: number;
  interactive: boolean;
  platform: string;
  /** Linux: compatibility tool a run would go through (#93). */
  compatTool?: string | null;
  /** Wine prefix the installer would write into. */
  prefix?: string | null;
  /** Guided repack state (#214); null when no install is selected. */
  repack?: RepackState | null;
}

/** Repack payload detected after extraction (#214). */
export interface RepackState {
  /** True when the install has no executable and the folder holds a setup. */
  needed: boolean;
  /** True when an executable is already recorded: never re-offered. */
  ready: boolean;
  /** Best setup program, relative to the install folder. */
  setup: string | null;
  /** Setup programs found, best first. */
  candidates: string[];
  /** Payload markers found next to the setup program. */
  markers: string[];
  /** Game programs found by a post-install rescan (pre-existing installs). */
  executableCandidates: string[];
  message: string;
}

/** Outcome of the guided repack flow (#214). */
export interface RepackRunReport {
  gameId: number;
  /** Setup program that ran, relative to the install folder. */
  setup: string;
  success: boolean;
  cancelled: boolean;
  timedOut: boolean;
  exitCode: number | null;
  /** Set when a single game program was found and recorded. */
  recordedExecutable: string | null;
  /** Ranked programs found after the setup exited, for the picker. */
  candidates: string[];
  logTail?: string | null;
  compatTool?: string | null;
  message: string;
}

export interface InstallerAttempt {
  args: string[];
  exitCode: number | null;
  timedOut: boolean;
  cancelled: boolean;
  error: string | null;
  durationMs: number;
}

export interface InstallerReport {
  gameId: number;
  executable: string;
  success: boolean;
  cancelled: boolean;
  timedOut: boolean;
  interactive: boolean;
  exitCode: number | null;
  attempts: InstallerAttempt[];
  recordedExecutable: string | null;
  candidates: string[];
  /** Linux compatibility tool used for the run (#93). */
  compatTool?: string | null;
  /** Last lines of the installer log captured on Linux. */
  logTail?: string | null;
  message: string;
}

export interface PresenceStatus {
  enabled: boolean;
  configured: boolean;
  connected: boolean;
  lastError: string | null;
  details: string | null;
  retryInSeconds: number;
}

export interface SteamGame {
  appId: number;
  name: string;
  installDir: string;
  libraryPath: string;
  sizeBytes: number;
  lastPlayed: number | null;
  /** Server game matched by title, when unambiguous. */
  matchedGameId: number | null;
  matchedTitle: string | null;
  imported: boolean;
  /** Local id used when nothing matched (negative app id). */
  localGameId: number;
}

export interface SteamPreview {
  roots: string[];
  games: SteamGame[];
  warnings: string[];
  /** False when the server could not be listed, so nothing is pre-matched. */
  matched: boolean;
}

export interface SteamSkip {
  appId: number;
  title: string;
  reason: string;
}

export interface SteamImportReport {
  imported: InstalledGame[];
  skipped: SteamSkip[];
}

/** Launchers the desktop importer can read (#116). */
export type LauncherId =
  | "steam"
  | "epic"
  | "gog"
  | "ea"
  | "ubisoft"
  | "xbox"
  | "itch"
  | "heroic"
  | "lutris";

/** One game another launcher installed on this machine (#116). */
export interface LauncherGame {
  source: LauncherId;
  externalId: string;
  name: string;
  installDir: string | null;
  /** URI that starts the game through its launcher. */
  launchUri: string | null;
  sizeBytes: number;
  lastPlayed: number | null;
  /** Launcher-side detail (Epic namespace, GOG product id, cave id). */
  detail: string | null;
  /** Why the entry cannot be imported without a manual launch URI. */
  issue: string | null;
  /** Server game matched by title, when unambiguous. */
  matchedGameId: number | null;
  matchedTitle: string | null;
  imported: boolean;
  /** Id used when nothing matched. */
  localGameId: number;
}

export interface LauncherSource {
  id: LauncherId;
  label: string;
  found: number;
  available: boolean;
  /** True when the user turned this source off (#155): nothing was read. */
  disabled: boolean;
  detail: string;
}

export interface LauncherPreview {
  roots: string[];
  games: LauncherGame[];
  sources: LauncherSource[];
  warnings: string[];
  /** False when the server could not be listed, so nothing is pre-matched. */
  matched: boolean;
}

/** One selected launcher game sent to `launcher_import`. */
export interface LauncherImportEntry {
  source: LauncherId;
  externalId: string;
  /** Manual mapping to a Ludex game, overriding title matching. */
  gameId?: number | null;
  /** Manual launch URI for launchers without a documented deep link. */
  launchUri?: string | null;
}

export interface LauncherSkip {
  source: string;
  externalId: string;
  title: string;
  reason: string;
}

export interface LauncherImportReport {
  imported: InstalledGame[];
  skipped: LauncherSkip[];
}

/**
 * "interrupted" is a desktop-only state for jobs persisted across an app
 * restart; the server contract only defines the other seven.
 */
export type InstallPhase =
  | "queued"
  /** The head of the queue has no room on disk yet (#222). */
  | "waitingForSpace"
  | "downloading"
  /** The archive is re-read for its SHA-256: disk work, not network (#223). */
  | "verifying"
  | "extracting"
  | "finalizing"
  | "paused"
  | "done"
  | "cancelled"
  | "error"
  | "interrupted";

/**
 * Worst-case disk requirement of a job on one volume (#222). `ok` is false
 * while the job waits for the room; `availableBytes` is `freeBytes` minus what
 * the other active installs already reserved.
 */
export interface InstallSpaceStatus {
  volume: string;
  neededBytes: number;
  freeBytes: number;
  reservedBytes: number;
  availableBytes: number;
  ok: boolean;
}

/** One volume of the reservation ledger (#222), for Settings → Storage. */
export interface InstallSpaceTotal {
  volume: string;
  reservedBytes: number;
  jobs: number;
}

export interface InstallJob {
  jobId: string;
  gameId: number;
  versionId: number;
  phase: InstallPhase;
  bytesDone: number;
  bytesTotal: number | null;
  speedBps: number;
  message: string | null;
  installPath: string | null;
  /** True when the job used a stream install instead of download+extract (#114). */
  stream: boolean;
  /**
   * True when this job uses the server's file manifest (#231): the files are
   * downloaded directly and verified one by one, so no archive ever touches
   * this device. Absent on rows written before the transport existed.
   */
  fileManifest?: boolean;
  /**
   * True once a file-manifest attempt fell back to the classic archive (#231).
   * `message` carries the reason the row shows.
   */
  manifestFallback?: boolean;
  /**
   * True when a real checkpoint exists (`.part` file, completed stream entries,
   * or a paused job). The UI labels the action "Resume" only then; otherwise it
   * is an explicit "Restart" (#205/#208).
   */
  resumable: boolean;
  /** Completed / total file entries of a per-entry stream install. */
  entriesDone: number | null;
  entriesTotal: number | null;
  /** Entry currently being written, relative to the install folder. */
  currentEntry: string | null;
  /** Files already present when this attempt started (#115). */
  resumedEntries: number | null;
  /** True while the download waits to reconnect after a stall or drop (#195). */
  reconnecting: boolean;
  /** Connection attempt that produced this snapshot; the next one while reconnecting. */
  attempt: number;
  /** Last transport error, kept until the transfer completes (#195). */
  lastError: string | null;
  /** Milliseconds the connection was silent when the stall was detected. */
  stalledForMs: number | null;
  /**
   * RFC 3339 time of the next automatic retry (#212). The row shows a
   * countdown while it is set and offers "Retry now".
   */
  nextRetryAt: string | null;
  /** HTTP status of the last response (#212); null before the first one. */
  httpStatus: number | null;
  /** True while a retry is parked because the OS reports no network (#212). */
  waitingForNetwork: boolean;
  /**
   * Position in the install queue (#202): the desktop starts the lowest one
   * when a slot frees. `null` for a finished job and for a row written before
   * the queue order existed.
   */
  queuePosition: number | null;
  /**
   * True while this archive downloads ahead of its turn, i.e. another job
   * holds the extractor (#221). The row says "Downloading ahead".
   */
  prefetching: boolean;
  /** Peak disk requirement and the volume it applies to (#222). */
  space: InstallSpaceStatus | null;
  /** Verified archive SHA-256, once verification passed (#216/#223). */
  verifiedSha256: string | null;
}

/**
 * Transport of a retry (#205/#208). `null`/omitted keeps the job's own mode;
 * `download` and `stream` are the explicit "retry as download" and "restart
 * stream" actions. Every mode reuses the same job id and history row.
 */
export type InstallResumeMode = "download" | "stream";

/** A game with a newer version on the server (#30). */
export interface GameUpdate {
  gameId: number;
  title: string;
  installedVersionId: number;
  installedVersion: string | null;
  latestVersionId: number;
  latestVersionLabel: string | null;
  archiveSize: number;
  archiveHash: string | null;
  updatedAt: string | null;
  reason: "newVersion" | "replacedArchive";
}

export interface PlaySession {
  id: string;
  gameId: number;
  startedAt: string;
  endedAt: string | null;
  minutes: number;
  seconds: number;
}

export interface DayPlaytime {
  day: string;
  seconds: number;
}

export interface GamePlaytime {
  gameId: number;
  totalSeconds: number;
  sessions: number;
  firstPlayedAt: string | null;
  lastPlayedAt: string | null;
  byDay: DayPlaytime[];
  recentSessions: PlaySession[];
}

export interface UpdateInfo {
  version: string;
  currentVersion: string;
  notes: string | null;
  publishedAt: string | null;
  /** Release page for this build (#163). */
  releaseUrl: string;
  /** True for `edge` builds such as `0.3.2-edge.179`. */
  isPrerelease: boolean;
  /** CI run number of an `edge` build, when the version carries one. */
  build: number | null;
  /** Size of the release artifact in bytes, when the download could be probed (#213). */
  sizeBytes: number | null;
}

/** Install kind the desktop detected at update time (#312). */
export type UpdateInstallKind =
  | "appimage"
  | "dpkg"
  | "rpm"
  | "pacman"
  | "system"
  | "portable"
  | "bundled";

/**
 * How this desktop install is managed (#312).
 *
 * A package-managed (`dpkg`/`rpm`/`pacman`) or system-owned install cannot be
 * replaced by Ludex: the update center shows `command` instead of the one-click
 * button, so it never offers an action that would fail on a root-owned file.
 */
export interface UpdateInstall {
  kind: UpdateInstallKind;
  /** Package that owns the executable, for a package-managed install. */
  package: string | null;
  /** File an update has to replace. */
  target: string | null;
  /** `user:group (mode)` of the target, when it can be read. */
  owner: string | null;
  /** Exact package-manager command (dpkg/rpm/pacman); the UI builds the system command. */
  command: string | null;
  /** Other commands that update it (the AUR helper form of a pacman package). */
  alternateCommands: string[];
}

/** Result of an application update check (#16, #163). */
export interface UpdateStatus {
  configured: boolean;
  channel: "stable" | "early";
  currentVersion: string;
  lastCheckedAt: string | null;
  /** GitHub endpoint the check queried, shown in the update center. */
  endpoint: string;
  /** Version the user asked not to be prompted about (#163). */
  skippedVersion: string | null;
  /** False for a skipped version: no toast, no badge, no startup prompt. */
  notify: boolean;
  available: UpdateInfo | null;
  /** How this copy is installed, so the center offers an update it can do (#312). */
  install: UpdateInstall;
  message: string | null;
}

export interface UpdateProgress {
  downloaded: number;
  total: number | null;
  percent: number | null;
  /** Instantaneous download speed in bytes/s. */
  speedBps: number;
}

export interface UpdateInstalled {
  version: string;
  restarted: boolean;
}

/** One `ludex.exe` found in a known install root (#186). */
export interface InstallCandidate {
  path: string;
  root: string;
  sizeBytes: number | null;
  /** Modification time, RFC 3339. */
  modifiedAt: string | null;
  /** Build commit read from the binary; null for a build that predates the marker. */
  commit: string | null;
  /** True when this copy is not the running build. */
  differs: boolean;
}

/** An update the updater reported as installed but that is not running (#186). */
export interface InstallMismatch {
  runningVersion: string;
  expectedVersion: string;
  exe: string | null;
  detectedAt: string;
}

/** Installed-binary self-check: path, duplicates and pending update (#186). */
export interface InstallHealth {
  runningExe: string | null;
  runningVersion: string;
  buildCommit: string;
  platform: string;
  /** `{appDataDir}/logs/ludex.log`, whether or not it exists yet. */
  logPath: string | null;
  /** Windows install roots that were scanned (empty on other platforms). */
  installRoots: string[];
  duplicates: InstallCandidate[];
  /** Version the updater installed, until the next start verifies it. */
  pendingVersion: string | null;
  /** Last update that did not replace the running binary. */
  mismatch: InstallMismatch | null;
}

export interface DiskUsage {
  totalBytes: number;
  freeBytes: number;
}

export interface InstallGameArgs {
  gameId: number;
  versionId: number;
  serverUrl: string;
  token: string;
  title: string;
  version?: string | null;
  executable?: string | null;
  installDir?: string | null;
  downloadDir?: string | null;
  /** Named location for the install root (#99). */
  locationId?: string | null;
  /** Named location for the temporary archive (#99). */
  downloadLocationId?: string | null;
  /** Extracted size, used by the free-space guard (#99). */
  expectedBytes?: number | null;
  stream?: boolean;
}

export interface VerifyIssue {
  path: string;
  expectedSize: number;
  actualSize: number | null;
  expectedSha256: string;
  actualSha256: string | null;
}

export interface VerifyExtra {
  path: string;
  size: number;
}

export interface VerifyReport {
  gameId: number;
  status: "ok" | "issues" | "noManifest";
  filesChecked: number;
  bytesChecked: number;
  missing: VerifyIssue[];
  corrupt: VerifyIssue[];
  extra: VerifyExtra[];
  checkedAt: string;
  message: string | null;
}

export interface RepairReport {
  gameId: number;
  repaired: string[];
  failed: string[];
  /** Ludex could not repair in place; a full reinstall is required. */
  fallback: boolean;
  message: string;
  verify: VerifyReport;
}

export interface MoveProgress {
  gameId: number;
  bytesDone: number;
  bytesTotal: number;
  message: string;
}

export interface VerifyProgress {
  gameId: number;
  filesDone: number;
  filesTotal: number;
  bytesDone: number;
  bytesTotal: number;
  message: string;
}

export interface RepairProgress extends VerifyProgress {
  phase: "downloading" | "extracting" | "restoring" | "verifying";
}

/* ------------------- Portable Linux bundle (#332) ------------------------ */

/** What the target machine needs to start the bundle (#332). */
export type PortableRuntimeRequirement = "linux-native" | "windows-compat";

/** How the bundle starts the recorded executable. */
export type PortableLaunchMode = "native" | "windows";

/** Size and requirement of a portable bundle, before it is created (#332). */
export interface PortableBundleEstimate {
  /** False off Linux: the action is hidden, not offered and then refused. */
  supported: boolean;
  platform: string;
  gameId: number;
  /** Bytes the bundle would copy, excluding the machine-specific prefix. */
  bytes: number;
  runtimeRequirement: PortableRuntimeRequirement;
  /** The recorded executable exists inside the install folder. */
  executablePresent: boolean;
  /** Why the action cannot run, when it cannot. */
  reason: string | null;
}

/** Result of `create_portable_bundle` (#332). */
export interface PortableBundleInfo {
  path: string;
  /** Bytes of the four generated files. */
  bytes: number;
  runtimeRequired: PortableRuntimeRequirement;
  fileCount: number;
  /** Files an archive shipped that the generation replaced. */
  replaced: string[];
  /** True when the install folder was copied to `path` first. */
  copied: boolean;
}

/** Progress of an export to a destination, on `portable://progress` (#332). */
export interface PortableProgress {
  gameId: number;
  phase: "copying" | "generating" | "done" | "failed";
  bytesDone: number;
  bytesTotal: number;
  message: string;
}

/* --------------------- Linux compatibility (#89-#93) --------------------- */

export type LaunchMode = "auto" | "native" | "proton" | "umu";

/**
 * Where a Linux game is presented (#287). `desktop` launches into the running
 * session and leaves its mode untouched; `gamescope` runs a nested Gamescope
 * session sized by the profile.
 */
export type DisplayMode = "desktop" | "gamescope";

/** Per-game display profile through Gamescope (#287). */
export interface DisplayProfile {
  mode: DisplayMode;
  /** Game width in pixels; 0 until a Gamescope profile is enabled. */
  width: number;
  /** Game height in pixels. */
  height: number;
  /** Game refresh rate in Hz; 0 leaves it to Gamescope. */
  refresh: number;
  /** `linear`, `nearest`, `fsr`, `nis`, `pixel`, `sgsr` or empty. */
  filter: string;
  /**
   * Only applied when the installed Gamescope advertises `--adaptive-sync` and
   * the active output supports VRR (#292).
   */
  adaptiveSync: boolean;
  /** Only applied when the installed Gamescope advertises `--hdr-enabled`. */
  hdr: boolean;
}

/** How a game is started on Linux; stored locally per game. */
export interface LaunchOptions {
  mode: LaunchMode;
  /** Preferred `compat_scan` tool id; empty = best available. */
  toolId: string;
  /** Custom Wine prefix; empty = `{installPath}/.prefix`. */
  prefixPath: string;
  /** Extra environment variables (`DXVK_*`, `PROTON_*`, `WINEDLLOVERRIDES`…). */
  env: Record<string, string>;
  /** Winetricks verbs run on demand in the game prefix. */
  winetricksVerbs: string[];
  /** Steam app id for ProtonDB and `GAMEID`. */
  steamAppId: number | null;
  /**
   * Folder the game process starts in (#187). Empty keeps the automatic rule:
   * an adopted game runs from its executable's folder, an install from the
   * install root. Stored absolute on this machine.
   */
  workingDir: string;
  /** Per-game display profile through Gamescope (#287); desktop by default. */
  display: DisplayProfile;
  /**
   * Audio output sink for this game (#289). Empty follows the profile default:
   * the Ludex global override, then the sound server's own default. A full
   * PulseAudio/PipeWire sink name, local to this machine. Optional so older
   * payloads (and profiles written before #289) keep parsing.
   */
  audioSink?: string;
}

/** One output device discovered through `pactl` (#289). */
export interface AudioSink {
  /** PulseAudio/PipeWire sink index. */
  index: number;
  /** Full sink name used by `pactl move-sink-input`. */
  name: string;
  /** Human description; falls back to the name. */
  description: string;
  /** True for the sound server's current default. */
  isDefault: boolean;
}

/** Result of probing the host audio stack (#289). */
export interface AudioSinks {
  sinks: AudioSink[];
  /** The sound server's default sink name; empty when there is none. */
  defaultSink: string;
  /** Ludex's global override; empty follows the system default. */
  globalDefault: string;
  /** False when `pactl` is missing: routing is unavailable. */
  pactl: boolean;
  /** `pw-play` or `paplay`; null when neither is installed. */
  player: string | null;
}

/** Live volume/mute state for the console OSD (#289). */
export interface AudioVolumeState {
  sink: string;
  label: string;
  percent: number;
  muted: boolean;
  /** False when no device, no `pactl`, or a failed read. */
  available: boolean;
  pactl: boolean;
}

/** Why a launch fell back to another output (#289). */
export type AudioNoticeKind = "gameSinkMissing" | "defaultSinkMissing" | "noSink";

/** `audio://notice` payload; the desktop fallback is translated by the UI. */
export interface AudioNotice {
  gameId: number;
  kind: AudioNoticeKind;
  requested: string;
  used: string | null;
}

/** What an input device looks like to the player (#314). */
export type ControllerRole = "wheel" | "gamepad" | "joystick" | "mouse" | "keyboard" | "unknown";

/** One input device read from `/proc/bus/input/devices` (#314). */
export interface InputDevice {
  name: string;
  /** Four lowercase hex digits, when the kernel exposes them. */
  vendor: string | null;
  product: string | null;
  /** `vendor:product` (`046d:c260`); null when SDL cannot match it. */
  deviceId: string | null;
  /** `js` index, e.g. 2 for `/dev/input/js2`. */
  jsIndex: number | null;
  eventIndex: number | null;
  jsPath: string | null;
  eventPath: string | null;
  /** The kernel node still exists; an unplugged device stays listed. */
  connected: boolean;
  role: ControllerRole;
  /** SDL presents it as a joystick/game controller. */
  isJoystick: boolean;
}

/** The launch-time device order (#314). */
export interface ControllerInventory {
  available: boolean;
  source: string;
  note: string | null;
  devices: InputDevice[];
}

/** The preferred controller stored for one game (#314). */
export interface ControllerPreference {
  deviceId: string;
  name: string;
}

/** What a launch would add to the game environment (#314). */
export interface ControllerLaunch {
  env: Record<string, string>;
  summary: string | null;
  warning: string | null;
}

/** Diagnostics, preference and effective environment of one game (#314). */
export interface GameControllers {
  inventory: ControllerInventory;
  preferred: ControllerPreference | null;
  launch: ControllerLaunch;
  /** #315: host readiness and the per-game virtual gamepad opt-in. */
  virtualPad: VirtualPadView;
}

/* ----------------------- Virtual gamepad (#315) ------------------------ */

/**
 * What the host can do: `available` when `/dev/uinput` is writable,
 * `missingPermission` when it is absent or not writable, and
 * `unsupportedPlatform` off Linux.
 */
export type VirtualPadStatus = "available" | "missingPermission" | "unsupportedPlatform";

/** Host readiness for the virtual gamepad, shown in Settings → Controllers. */
export interface VirtualPadAvailability {
  status: VirtualPadStatus;
  /** `/dev/uinput` on a host where it matters. */
  path: string;
  /** One sentence naming the fix, generated by the backend. */
  detail: string;
}

/** One game's opt-in plus the pad the next launch would read. */
export interface VirtualPadView extends VirtualPadAvailability {
  enabled: boolean;
  /** Explicit `vendor:product` override; empty means automatic. */
  deviceId: string;
  /** The physical pad the bridge would read, with its node. */
  source: string | null;
  /** Why the opt-in cannot run here, when it cannot. */
  warning: string | null;
}

/* ----------------------- Shader preparation (#293) ----------------------- */

/**
 * Where a game's shader preparation stands. `never` means no cache folder yet;
 * `queued`/`running` are owned by the background queue; `done`, `failed` and
 * `cancelled` are terminal until the next run.
 */
export type ShaderPrepState = "never" | "queued" | "running" | "done" | "failed" | "cancelled";

/** Prepared-cache state of one game, as the desktop reports it. */
export interface ShaderPrepView {
  gameId: number;
  state: ShaderPrepState;
  /** "Prepare after install" for this game. */
  enabled: boolean;
  /** RFC 3339 time of the last successful preparation. */
  preparedAt: string | null;
  /** Live size of the cache folder on disk. */
  cacheBytes: number;
  durationMs: number | null;
  /** Why the last run failed, was cancelled, or how it was stopped. */
  message: string | null;
  /** Absolute folder Ludex owns for this game's caches. */
  cachePath: string;
  budgetSecs: number;
  /** False on platforms without the DXVK/VKD3D/Mesa cache concept. */
  supported: boolean;
}

/** Progress payload of `shader-prep://progress`. */
export interface ShaderPrepProgress {
  gameId: number;
  title: string;
  state: ShaderPrepState;
  cacheBytes: number;
  elapsedMs: number;
  budgetSecs: number;
  message: string | null;
}

/** Persisted per-game preparation record (`settings.json` → `shaderPrep`). */
export interface ShaderPrepRecord {
  state: ShaderPrepState;
  enabled: boolean;
  preparedAt: string | null;
  cacheBytes: number;
  durationMs: number | null;
  message: string | null;
}

/**
 * One-click launch diagnostics bundle (#298).
 *
 * `path` is the zip under `{appDataDir}/diagnostics/`; `planHash` identifies the
 * profile without naming the user's files. `reportUrl` is a prefilled GitHub
 * new-issue URL carrying only the bundle metadata.
 */
export interface LaunchBundleInfo {
  path: string;
  fileName: string;
  bytes: number;
  planHash: string;
  reportUrl: string;
}

/**
 * One retained launch log of a game (#394). `launch.rs` keeps the five newest
 * `launch-<gameId>-<sessionId>.log` files, so the list is short.
 */
export interface LaunchLogEntry {
  /** `launch-<gameId>-<sessionId>.log`. */
  name: string;
  /** Absolute path inside the app data log folder. */
  path: string;
  size: number;
  /** RFC 3339 UTC. */
  modified: string;
}

/**
 * The second consecutive failure with the same profile reverted the game
 * (#298). The options are already written back; this explains what changed.
 */
export interface LaunchRecoveryNotice {
  gameId: number;
  title: string;
  reverted: boolean;
  fromHash: string;
  toHash: string;
  message: string;
}

/** One prerequisite recipe step (#297). The verbs are internal. */
export interface LaunchPlanPrerequisite {
  /** Stable id (`vcrun`, `directx`). */
  id: string;
  /** Human label shown in the plan. */
  label: string;
  /** Internal winetricks verbs; never rendered in the primary UI. */
  verbs: string[];
}

/** Wrappers the plan asks for (#297). */
export interface LaunchPlanWrappers {
  gamescope: boolean;
  gamemode: boolean;
  mangohud: boolean;
}

/** The rules engine's decision for one game (#297). */
export interface LaunchPlan {
  version: number;
  gameId: number;
  title: string;
  /** How the game is started. */
  runtime: "umu" | "native" | "wine" | "launcher-uri";
  /**
   * False when no executable is recorded yet; the runtime is then left to the
   * auto rule at play time and the sentence says "best available runtime".
   */
  executableKnown: boolean;
  /** Proton build preference; `sentence` names it in full. */
  proton: "pinned" | "steam" | "any" | { build: string };
  /** Detected compat tool id the preference resolved to. */
  toolId: string | null;
  /** UMU GAMEID, when one is known. */
  gameIdEnv: string | null;
  env: Record<string, string>;
  prefix: "per-game";
  prerequisites: LaunchPlanPrerequisite[];
  wrappers: LaunchPlanWrappers;
  /** Display profile the plan asks for. */
  display: DisplayProfile;
  /** Seconds the game has to reach its first frame. */
  firstFrameBudgetSecs: number;
  notes: string[];
  /** Matched rule ids, in evaluation order. */
  rules: string[];
  rulesVersion: string;
  /** `auto` applies the plan; `manual` means saved options win. */
  source: "auto" | "manual";
  /** The one-sentence plan the UI shows. */
  sentence: string;
  generatedAt: string;
}

/** Why an automatic launch failed (#297 → #298). */
export interface LaunchPlanFailure {
  kind: "no-first-frame" | "fatal-exit";
  exitCode: number;
  seconds: number;
  budgetSecs: number;
  hint: string;
}

/** Prerequisite progress on `launch://plan-progress`. */
export interface LaunchPlanProgress {
  gameId: number;
  phase: "prerequisites" | "done" | "failed";
  stepId: string | null;
  index: number;
  total: number;
  percent: number | null;
  /** Human text; never a winetricks verb. */
  message: string;
}

/** Failure payload on `launch://plan-failed`. */
export interface LaunchPlanFailed {
  gameId: number;
  sessionId: string;
  planSentence: string;
  rules: string[];
  failure: LaunchPlanFailure;
}

/** The plan plus what the view needs to explain it (#297). */
export interface LaunchPlanView {
  plan: LaunchPlan;
  /** Where the stored plan JSON lives (exportable). */
  path: string;
  stored: boolean;
  /** The stored plan was built from different inputs. */
  stale: boolean;
  /** Prerequisites are being applied right now. */
  running: boolean;
  lastFailure: LaunchPlanFailure | null;
  lastFailureAt: string | null;
}

/** One warning or blocking problem from a per-game profile (#300). */
export interface ProfileWarning {
  /** Stable code (`missing-build`, `local-path-omitted`, …). */
  code: string;
  detail: string;
}

/** One changed field between the current and the incoming profile (#300). */
export interface ProfileChange {
  /** Dotted path (`launch.mode`, `launch.env.DXVK_HUD`, `display.width`). */
  field: string;
  before: string | null;
  after: string | null;
}

/** A profile export: the TOML document plus what had to stay local (#300). */
export interface ProfileExport {
  toml: string;
  warnings: ProfileWarning[];
}

/** The proposal shown before an import writes anything (#300). */
export interface ProfileProposal {
  title: string;
  schemaVersion: number;
  appVersion: string;
  rulesVersion: string;
  diff: ProfileChange[];
  warnings: ProfileWarning[];
  errors: string[];
  canApply: boolean;
}

export interface CompatTool {
  id: string;
  name: string;
  kind: "umu" | "proton" | "wine";
  version: string | null;
  /** Executable: `umu-run`, the `proton` script or the `wine` binary. */
  path: string;
  protonPath: string | null;
  /** `path`, `steam`, `compatibilitytools.d` or `override`. */
  source: string;
  steamRoot: string | null;
}

export interface CompatScan {
  platform: string;
  /** True on Linux, where the compatibility panel applies. */
  linux: boolean;
  steamRoots: string[];
  tools: CompatTool[];
  umu: string | null;
  proton: string | null;
  wine: string | null;
  winetricks: string | null;
  protonfixes: string | null;
  defaultMode: LaunchMode;
  steamClientPath: string | null;
  suggestedVerbs: string[];
  warnings: string[];
  /** Optional display wrapper (#287); null when `gamescope` is not installed. */
  gamescope: GamescopeInfo | null;
  /** Per-output VRR/HDR probe (#292); empty when no DRM connector is visible. */
  displayCapabilities: DisplayCapabilities;
}

/** One output capability verdict (#292). */
export type DisplayCapability = "supported" | "incapable" | "unknown";

/** One connected output and what the DRM sysfs probe read (#292). */
export interface DisplayOutputCaps {
  /** Connector directory name, e.g. `card0-DP-1`. */
  connector: string;
  /** Raw `status` file (`connected`). */
  status: string;
  /** `enabled` says enabled, or the only connected output. */
  active: boolean;
  /** `vrr_capable`: supported / incapable / unknown. */
  vrr: DisplayCapability;
  /** EDID HDR static metadata: supported / incapable / unknown. */
  hdr: DisplayCapability;
  /** Highest refresh the EDID describes, in Hz. */
  maxRefresh: number | null;
  /** Bits per channel from the EDID video input definition. */
  colorDepth: number | null;
}

/** What one DRM probe learned (#292). */
export interface DisplayCapabilities {
  outputs: DisplayOutputCaps[];
  active: string | null;
}

/**
 * What an installed Gamescope advertises (#287), probed from
 * `gamescope --help`. Nothing is inferred from the version number: a flag
 * absent here is treated as unsupported.
 */
export interface GamescopeInfo {
  path: string;
  version: string | null;
  /** `--hdr-enabled` is supported. */
  hdr: boolean;
  /** `--adaptive-sync` is supported (#292). */
  adaptiveSync: boolean;
  /** Filters listed for `--filter`; empty when the flag is unsupported. */
  filters: string[];
}

export interface PrefixInfo {
  gameId: number;
  path: string;
  custom: boolean;
  exists: boolean;
  sizeBytes: number;
}

/* ---------------------- Host preflight (#285) ---------------------- */

/** How one host probe ended. */
export type HostStatus = "missing" | "tooOld" | "ok" | "unknown";

/** Package manager family detected from `/etc/os-release` and PATH. */
export type PackageFamily = "pacman" | "dnf" | "apt" | "zypper" | "unknown";

export interface HostFamily {
  id: PackageFamily;
  /** Human label: `Arch Linux and derivatives (pacman)`. */
  label: string;
  /** How it was detected. */
  detail: string;
  /** False for `unknown`: the UI hides "Install missing". */
  installable: boolean;
}

export interface HostManual {
  instruction: string;
  url: string | null;
}

export interface HostCheck {
  id: string;
  label: string;
  status: HostStatus;
  /** Always present, one sentence. */
  detail: string;
  hint: string | null;
  installable: boolean;
  /** Exact package names for the detected family. */
  packages: string[];
  manual: HostManual | null;
}

/** Persisted probe result (`settings.json` → `hostPreflight`). */
export interface HostReport {
  checkedAt: string;
  supported: boolean;
  ready: boolean;
  family: HostFamily;
  findings: HostCheck[];
  warnings: string[];
  durationMs: number;
}

export interface HostPackage {
  finding: string;
  label: string;
  package: string;
}

export interface HostManualStep {
  finding: string;
  label: string;
  instruction: string;
  url: string | null;
}

export interface HostRefusal {
  finding: string;
  reason: string;
}

/** What would run, exactly; building it never executes anything. */
export interface HostInstallPlan {
  family: HostFamily;
  /** Full argv including `pkexec`; empty when nothing can be installed. */
  command: string[];
  commandLabel: string;
  packages: HostPackage[];
  manual: HostManualStep[];
  refused: HostRefusal[];
  notes: string[];
}

export interface HostInstallReport {
  success: boolean;
  cancelled: boolean;
  exitCode: number | null;
  output: string;
  command: string[];
  durationMs: number;
}

export interface HostInstallOutcome {
  plan: HostInstallPlan;
  report: HostInstallReport | null;
}

export interface WinetricksReport {
  verbs: string[];
  success: boolean;
  timedOut: boolean;
  exitCode: number | null;
  output: string;
  durationMs: number;
}

/* ------------------ Guided runtime installer (#178) ------------------ */

export type RuntimePlatform = "linux" | "windows" | "macos";
export type RuntimeProviderKind =
  | "launcher"
  | "proton"
  | "wine"
  | "redistributable"
  | "translation"
  | "wrapper";
export type RuntimeArchiveKind = "tarGz" | "tar" | "zip" | "exe" | "dmg";
export type RuntimeInstallKind = "extract" | "installer" | "directXRedist" | "import";
export type RuntimeIssueSeverity = "info" | "warning" | "blocking";
export type RuntimeStepAction = "install" | "import" | "preparePrefix" | "configure" | "manual";
export type RuntimeStepStatus =
  | "pending"
  | "blocked"
  | "running"
  | "done"
  | "failed"
  | "skipped"
  | "needsElevation";
export type RuntimeWizardPhase =
  | "idle"
  | "planned"
  | "installing"
  | "verifying"
  | "complete"
  | "failed"
  | "cancelled";

/** One verified artifact in the shipped manifest. */
export interface RuntimeDownloadArtifact {
  url: string;
  sizeBytes: number;
  sha256: string;
  archive: RuntimeArchiveKind;
  stripComponents: number;
  entryPoint: string | null;
}

export interface RuntimeInstallSpec {
  kind: RuntimeInstallKind;
  target: string;
  args: string[];
  innerArgs: string[];
}

export interface RuntimeRegistryCheck {
  key: string;
  value: string;
  expected: string | null;
  minVersion: string | null;
}

export interface RuntimeDetectionSpec {
  paths: string[];
  dirs: string[];
  appBundles: string[];
  registry: RuntimeRegistryCheck[];
  managed: boolean;
}

export interface RuntimeManualStep {
  label: string;
  detail: string;
  url: string | null;
  /** Exact command to display; never executed by Ludex. */
  command: string | null;
}

export interface RuntimeProvider {
  id: string;
  platform: RuntimePlatform;
  kind: RuntimeProviderKind;
  name: string;
  version: string;
  licence: string;
  homepage: string;
  summary: string;
  managed: boolean;
  requiresAdmin: boolean;
  requiresConsent: boolean;
  download: RuntimeDownloadArtifact | null;
  install: RuntimeInstallSpec | null;
  detection: RuntimeDetectionSpec;
  manualSteps: RuntimeManualStep[];
  notes: string[];
  arch: string | null;
}

export interface RuntimeCatalog {
  schemaVersion: number;
  manifestVersion: string;
  generatedAt: string;
  refresh: { enabled: boolean; reason: string };
  maxDownloadBytes: number;
  providers: RuntimeProvider[];
  notices: string[];
}

export interface RuntimeDetection {
  providerId: string;
  name: string;
  kind: RuntimeProviderKind;
  version: string | null;
  installed: boolean;
  applicable: boolean;
  path: string | null;
  evidence: string;
  managed: boolean;
}

export interface RuntimeIssue {
  code: string;
  severity: RuntimeIssueSeverity;
  title: string;
  detail: string;
}

export interface RuntimeStepDownload {
  url: string;
  sizeBytes: number;
  sha256: string;
  licence: string;
  host: string;
}

export interface RuntimeStep {
  id: string;
  providerId: string | null;
  action: RuntimeStepAction;
  title: string;
  detail: string;
  requiresAdmin: boolean;
  requiresConsent: boolean;
  download: RuntimeStepDownload | null;
  manual: RuntimeManualStep | null;
  status: RuntimeStepStatus;
  blockedReason: string | null;
  optional: boolean;
}

export interface ManagedRuntime {
  providerId: string;
  name: string;
  version: string;
  path: string;
  sizeBytes: number;
  present: boolean;
  imported: boolean;
}

export interface RuntimeAuditEvent {
  id: string;
  gameId: number;
  providerId: string;
  version: string;
  action: string;
  outcome: string;
  detail: string;
  createdAt: string;
}

export interface RuntimeDiagnosis {
  gameId: number;
  title: string;
  platform: RuntimePlatform;
  arch: string;
  osVersion: string | null;
  elevated: boolean;
  windowsGame: boolean;
  ready: boolean;
  running: boolean;
  summary: string;
  issues: RuntimeIssue[];
  steps: RuntimeStep[];
  detections: RuntimeDetection[];
  prerequisites: string[];
  gpu: { vulkan: boolean | null; note: string };
  cacheDir: string;
  freeBytes: number | null;
  requiredBytes: number;
  managed: ManagedRuntime[];
  audit: RuntimeAuditEvent[];
  notices: string[];
  generatedAt: string;
}

/** Where a compatibility rule came from (#301). */
export type CompatRuleOrigin = "shipped" | "cached" | "local";
export type CompatConfidence = "certain" | "likely" | "guess";
export type CompatIssueSeverity = "info" | "warning" | "blocking";

/** One plan field a rule wanted to set, and whether it was applied. */
export interface CompatRuleChange {
  /** Stable field name: `mode`, `env.PROTON_ENABLE_NVAPI`, `display.hdr`. */
  field: string;
  value: string;
  applied: boolean;
  /** `user-choice`, `rule-conflict` or `duplicate` when the field was kept. */
  skipped: string | null;
}

export interface CompatKnownIssue {
  code: string;
  severity: CompatIssueSeverity;
  detail: string;
}

/** A matched rule and what it did, as the "why" panel shows it. */
export interface CompatEvaluatedRule {
  id: string;
  origin: CompatRuleOrigin;
  /** `2026.11` for a database rule, empty for a local one. */
  rulesVersion: string;
  reason: string;
  confidence: CompatConfidence;
  source: string;
  /** True when the rule changed the plan or declared a prerequisite. */
  applied: boolean;
  changes: CompatRuleChange[];
  prerequisites: string[];
  knownIssues: CompatKnownIssue[];
}

export interface CompatReportedIssue {
  ruleId: string;
  code: string;
  severity: CompatIssueSeverity;
  detail: string;
}

/** The result of applying the matched rules to one game's stored plan. */
export interface CompatRuleEvaluation {
  /** Base options with every applied override. */
  options: LaunchOptions;
  /** Extra arguments, appended after the user's own startup command. */
  extraArgs: string[];
  rules: CompatEvaluatedRule[];
  prerequisites: string[];
  issues: CompatReportedIssue[];
}

/** Returned by `compat_rules_report`; read-only. */
export interface CompatRulesReport {
  gameId: number;
  version: string;
  origin: CompatRuleOrigin;
  localRuleCount: number;
  degraded: boolean;
  notes: string[];
  evaluation: CompatRuleEvaluation;
}

/** Returned by `compat_rules_status` / `compat_rules_update`. */
export interface CompatRulesStatus {
  schema: number;
  supportedSchema: number;
  version: string;
  origin: CompatRuleOrigin;
  ruleCount: number;
  localRuleCount: number;
  degraded: boolean;
  notes: string[];
  cachePath: string;
  localPath: string;
  signatureConfigured: boolean;
  lastCheckedAt: string | null;
  fetchedAt: string | null;
  message: string | null;
}

/** Returned by `launch_game`; `tool` names the Linux compatibility tool used. */
export interface GameLaunchResult {
  sessionId: string;
  tool: string | null;
  source: string;
}

/** The live session of one game (#191), as the game page polls it. */
export interface GameSession {
  sessionId: string;
  gameId: number;
  /** Root PID of the launched process tree. */
  pid: number;
  /** RFC 3339 launch time. */
  startedAt: string;
  /** Seconds since the launch, as of this response. */
  elapsedSeconds: number;
  /** Stored executable (relative to the install folder), when known. */
  executable: string | null;
  title: string;
}

/** Result of bringing a running game's window back (#191). */
export interface ResumeGameResult {
  /** True when the game window is in the foreground. */
  focused: boolean;
  /** Platform window handle that was focused, when any. */
  window: string | null;
  /** `noWindow` / `focusRefused` when the Alt+Tab fallback was used. */
  reason: string | null;
}

/** Result of a force close (#191). */
export interface ForceCloseGameResult {
  /** True when the game ignored the normal tree stop and was hard-killed. */
  escalated: boolean;
}

export interface RuntimeProgress {
  gameId: number;
  stepId: string;
  providerId: string | null;
  phase: "downloading" | "verifying" | "extracting" | "installing" | "done" | "failed" | "cancelled";
  bytesDone: number;
  bytesTotal: number;
  percent: number | null;
  message: string;
}

export interface RuntimeAppliedStep {
  stepId: string;
  providerId: string | null;
  status: RuntimeStepStatus;
  message: string;
  log: string | null;
}

export interface RuntimeApplyReport {
  gameId: number;
  consent: boolean;
  cancelled: boolean;
  failed: boolean;
  needsElevation: boolean;
  steps: RuntimeAppliedStep[];
  diagnosis: RuntimeDiagnosis;
  wizard: RuntimeWizardPhase;
  logPath: string;
}

export interface RuntimeRemovalReport {
  providerId: string;
  freedBytes: number;
  forgotImport: boolean;
  diagnosis: RuntimeDiagnosis;
}

export interface RuntimeImportReport {
  providerId: string;
  path: string;
  sha256: string;
  sizeBytes: number;
  diagnosis: RuntimeDiagnosis;
}

export type ProtonDbStatus = "ok" | "cached" | "stale" | "unavailable" | "notFound" | "noAppId";

/** ProtonDB summary for a Steam app id (#91). */
export interface ProtonDbRating {
  appId: number | null;
  status: ProtonDbStatus;
  tier: string | null;
  bestTier: string | null;
  trendingTier: string | null;
  confidence: string | null;
  total: number;
  score: number | null;
  url: string | null;
  fetchedAt: string | null;
  message: string | null;
}

/* ------------------------------ API security ------------------------------ */

export interface AuthSession {
  id: number;
  userAgent: string | null;
  ip: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string | null;
  /** True for the session used by the current request. */
  current: boolean;
  /** Readable device label derived from the user agent (#166). */
  device: string | null;
}

/* ------------------------------- uploads --------------------------------- */

export interface UploadSession {
  id: string;
  fileName: string;
  size: number;
  sha256: string | null;
  chunkSize: number;
  totalParts: number;
  receivedBytes: number;
  receivedParts: number[];
  /** `game` for an archive, `rom` for a bare ROM image (#393). */
  kind?: "game" | "rom" | string;
  /** Target library root for a ROM upload. */
  rootId?: number | null;
  status: "open" | "complete" | "failed" | string;
  createdAt: string;
  updatedAt: string;
  gameId: number | null;
  versionId: number | null;
  error: string | null;
}

/** One ROM root the upload screen may target (`GET /api/uploads/rom-roots`). */
export interface RomRootOption {
  id: number;
  label: string;
}

/** Header identity of an uploaded ROM (#393), mirroring `RomIdentityInfo`. */
export interface RomIdentity {
  platform: string;
  gameCode: string | null;
  headerTitle: string | null;
  region: string | null;
  revision: number | null;
  byteOrder: string | null;
  canonicalSha256: string | null;
  confidence: "guess" | "likely" | "certain" | string;
}

/** Identity of a `.nup` container, mirroring `NupIdentityInfo`. */
export interface NupIdentity {
  formatMajor: number;
  buildId: string | null;
  titles: Array<{ kind: number; id: string; version: number }>;
}

/* --------------------------- native ports (recomp) ------------------------ */

/** Upstream project behind a native port. */
export interface RecompProject {
  name: string;
  /** Git host (`git.magicbean.dev`, `github.com`). */
  host: string;
  /** `owner/repo` path on that host. */
  repo: string;
  /** SPDX license identifier as published by the project. */
  license: string;
}

/** Fingerprints one project accepts. At least one field is set. */
export interface RecompMatchRule {
  /** Accepted `.nup` build id prefix, lowercase hex. */
  buildIdPrefix: string | null;
  /** Accepted cartridge game code (`NBKE`, `NZSE`). */
  gameCode: string | null;
  /** Accepted canonical dump SHA-256, lowercase hex. */
  canonicalSha256: string | null;
  /** Accepted Switch program id, uppercase hex. */
  titleId: string | null;
}

/** How the port reaches the user. */
export interface RecompToolchain {
  kind: "builder" | "launcher" | "runtime-extract" | string;
  /** Binary names the desktop looks for, in the configured folder then on PATH. */
  detect?: string[];
  /** Support-check command; `{game}` is the dump path. Empty when undocumented. */
  check: string[];
  /** Build command; `{game}` and `{profile}` are placeholders. */
  build: string[];
  /** Human prerequisites (GPU API, RAM, disk, dump form). */
  requirements: string[];
}

/** One verified project from the vendored catalog (`GET /api/games/{id}/recomp`). */
export interface RecompEntry {
  id: string;
  title: string;
  platform: string;
  /** `cli` when the desktop may drive the project's check/build CLI, `guide`
   *  when only manual steps are documented (see `docs/RECOMP-BUILD.md`). */
  automation: "cli" | "guide" | string;
  project: RecompProject;
  match: RecompMatchRule;
  toolchain: RecompToolchain;
  notes: string;
}

/** Whether the stored dump is a build the project supports. */
export type RecompVerdict = "supported" | "differentBuild" | "unknown";

/** One catalog entry that concerns a dump, with the reason for the verdict. */
export interface RecompCandidate {
  entry: RecompEntry;
  verdict: RecompVerdict;
  reason: string;
}

export interface RecompCandidatesResponse {
  candidates: RecompCandidate[];
}

/* --------------------- recomp desktop build flow -------------------------- */

/** `recomp_tool_status(entryId)`: where the entry's builder was found. */
export interface RecompToolStatus {
  found: boolean;
  path: string | null;
  version: string | null;
}

/** Which command a run event belongs to. */
export type RecompCommand = "check" | "build";

/** `recomp://start` is emitted before the child spawns, with the exact argv. */
export interface RecompStartEvent {
  entryId: string;
  command: RecompCommand;
  argv: string[];
  outDir?: string | null;
}

/** One stdout or stderr line of a check or build. */
export interface RecompOutputEvent {
  entryId: string;
  command: RecompCommand;
  stream: "stdout" | "stderr";
  line: string;
}

/** `recomp_check(entryId, dumpPath)`. */
export interface RecompCheckResult {
  exitCode: number | null;
  ok: boolean;
  cancelled: boolean;
  argv: string[];
}

/** `recomp_build(entryId, dumpPath, outDir)`; `outDir` is the absolute folder. */
export interface RecompBuildResult {
  exitCode: number | null;
  ok: boolean;
  cancelled: boolean;
  argv: string[];
  outDir: string;
}

export interface UploadPartResponse {
  id: string;
  part: number;
  receivedBytes: number;
  receivedParts: number;
  totalParts: number;
}

export interface CompleteUploadResponse {
  id: string;
  gameId: number;
  versionId: number;
  fileName: string;
  size: number;
  sha256: string | null;
  /** Present for a `kind = "rom"` upload whose header named a platform. */
  romIdentity?: RomIdentity | null;
}

/* ------------------------------ achievements ----------------------------- */

/** One achievement definition plus the requesting account's state. */
export interface Achievement {
  id: number;
  /** Owning game; null for a global achievement. */
  gameId: number | null;
  gameTitle: string | null;
  coverUrl: string | null;
  key: string;
  /** Masked to "Hidden achievement" while secret and locked. */
  name: string;
  description: string | null;
  iconUrl: string | null;
  points: number;
  hidden: boolean;
  /** `manual`, `game_files`, `gog_galaxy_api` or `gog_galaxy_sqlite`. */
  provider: string;
  unlocked: boolean;
  unlockedAt: string | null;
  /** Completion fraction, 0..1. */
  progress: number;
  /** Share of accounts that unlocked it, 0..100. */
  unlockPercentage: number;
  /** Source of the unlock when unlocked. */
  source: string | null;
}

export interface AchievementScanSummary {
  scannedAt: string;
  providers: string[];
  found: number;
  unlocked: number;
}

export interface GameAchievements {
  gameId: number;
  total: number;
  unlocked: number;
  points: number;
  unlockedPoints: number;
  /** Completion percentage, 0..100. */
  completion: number;
  achievements: Achievement[];
  lastScan: AchievementScanSummary | null;
}

export interface AchievementUser {
  id: number;
  username: string;
  displayName: string | null;
  publicProfile: boolean;
}

export interface UserAchievements {
  user: AchievementUser;
  unlocked: number;
  unlockedPoints: number;
  games: number;
  achievements: Achievement[];
}

export interface AchievementProviderReport {
  provider: string;
  status: "ok" | "skipped" | "error";
  found: number;
  unlocked: number;
  message: string | null;
}

export interface AchievementScanReport {
  gameId: number;
  userId: number;
  scannedAt: string;
  found: number;
  unlocked: number;
  providers: AchievementProviderReport[];
  warnings: string[];
}

/* ------------------- game settings editor (#105, #106) ------------------- */

export interface ConfigFileInfo {
  /** Path relative to the install folder. */
  path: string;
  name: string;
  format: "ini" | "cfg" | "toml" | "json";
  sizeBytes: number;
  entries: number;
  editable: boolean;
  note: string | null;
}

export interface ConfigEntry {
  /** `Section/key`, `section.key` or `a.b[0]`. */
  key: string;
  value: string;
  valueType: "string" | "number" | "boolean";
  section: string | null;
  line: number;
}

export interface ConfigDocument {
  path: string;
  name: string;
  format: "ini" | "cfg" | "toml" | "json";
  sizeBytes: number;
  entries: ConfigEntry[];
  note: string | null;
}

export interface ConfigEditInput {
  key: string;
  value: string;
}

/** One backup in the per-game history; `backupPath` stays on this machine. */
export interface ConfigBackupRecord {
  id: string;
  gameId: number;
  filePath: string;
  backupPath: string;
  diff: string;
  bytes: number;
  origin: "manual" | "adapter" | "restore" | "common-field" | "sync";
  createdAt: string;
}

export interface ConfigWriteReport {
  document: ConfigDocument;
  diff: string;
  backup: ConfigBackupRecord;
}

export interface GameConfigListing {
  gameId: number;
  installPath: string;
  files: ConfigFileInfo[];
}

export interface AdapterOption {
  value: string;
  label: string;
}

export interface AdapterField {
  id: string;
  label: string;
  control: "select" | "toggle" | "number" | "text";
  value: string | null;
  options: AdapterOption[];
  file: string | null;
  key: string | null;
  valueType: "string" | "number" | "boolean";
  note: string | null;
}

export interface AdapterFile {
  path: string;
  label: string;
  exists: boolean;
}

export interface ConfigAdapter {
  id: "unreal" | "gog" | "godot" | "unity";
  label: string;
  detected: boolean;
  evidence: string | null;
  files: AdapterFile[];
  fields: AdapterField[];
  notes: string[];
}

export interface AdapterReport {
  gameId: number;
  installPath: string;
  adapters: ConfigAdapter[];
  notes: string[];
}

/* ------------------ common config fields (#148) -------------------- */

/** One key that may hold a common field. */
export interface CommonFieldCandidate {
  /** Path relative to the install folder. */
  file: string;
  key: string;
  value: string;
  valueType: "string" | "number" | "boolean";
  line: number;
  section: string | null;
  /** True when the key itself, not its section, matched the catalog. */
  exact: boolean;
}

/**
 * A detected language/player-name field. `file`, `key` and `value` are null
 * when `confidence` is `ambiguous`: Ludex lists the candidates and never picks.
 */
export interface CommonFieldMatch {
  field: "language" | "playerName";
  label: string;
  confidence: "certain" | "likely" | "ambiguous";
  source: "builtin" | "template";
  file: string | null;
  key: string | null;
  value: string | null;
  valueType: "string" | "number" | "boolean" | null;
  /** Values the file itself lists as accepted (GOG `langs[n]`), else empty. */
  allowedValues: string[];
  candidates: CommonFieldCandidate[];
  note: string | null;
}

/** Pinned file/key overriding the catalog for one game. */
export interface ConfigFieldMapping {
  gameId: number;
  field: "language" | "playerName";
  /** Relative to the install folder; serialized as `file`. */
  file: string;
  key: string;
  createdAt: string;
}

export interface CommonFieldsReport {
  gameId: number;
  installPath: string;
  /** Empty means no panel at all. */
  fields: CommonFieldMatch[];
  mappings: ConfigFieldMapping[];
  notes: string[];
}

/** What to write: the field id plus the desired language code or player name. */
export interface CommonFieldTarget {
  field: "language" | "playerName";
  value: string;
}

export interface CommonFieldPreview {
  field: "language" | "playerName";
  file: string;
  key: string;
  currentValue: string;
  nextValue: string;
  unchanged: boolean;
  diff: string;
}

/** Per-game launch-time sync state (#148). Off until the user opts in. */
export interface ConfigSyncPrefs {
  gameId: number;
  enabled: boolean;
  language: string;
  playerName: string;
  applyLanguage: boolean;
  applyPlayerName: boolean;
  lastAppliedAt: string | null;
  updatedAt: string;
}

export interface ConfigSyncInput {
  enabled: boolean;
  language?: string;
  playerName?: string;
  applyLanguage?: boolean;
  applyPlayerName?: boolean;
}

/* ---------------------------------- Controller profiles (#51) ---------------------------------- */

export type ControllerAction =
  | "left"
  | "right"
  | "up"
  | "down"
  | "confirm"
  | "back"
  | "menu"
  | "downloads"
  | "prevTab"
  | "nextTab";

/** Per-input to logical-action mapping. Keys are `buttonN`, `axisN-`, `axisN+`. */
export interface ControllerProfile {
  name: string;
  deadzone: number;
  sensitivity: number;
  curve: number;
  invertX: boolean;
  invertY: boolean;
  triggerThreshold: number;
  vibration: boolean;
  mappings: Record<string, ControllerAction | string>;
}

export interface ControllerProfileEntry {
  gameId: number | null;
  gameTitle: string | null;
  profile: ControllerProfile;
  updatedAt: string;
}

export interface ControllerPreset {
  id: string;
  label: string;
  profile: ControllerProfile;
}

export interface ControllerProfilesResponse {
  global: ControllerProfileEntry | null;
  games: ControllerProfileEntry[];
  presets: ControllerPreset[];
}

/* ---------------------------------- Emulators and ROMs (#52) ---------------------------------- */

export interface PlatformInfo {
  id: string;
  label: string;
  extensions: string[];
  retroarchCore: string | null;
  gameCount: number;
}

export interface Emulator {
  id: number;
  name: string;
  command: string;
  platforms: string[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EmulatorDefault {
  platform: string;
  emulatorId: number | null;
}

export interface EmulatorLaunch {
  gameId: number;
  platform: string;
  emulatorId: number;
  emulatorName: string;
  program: string;
  args: string[];
  romPath: string;
}

/** Desktop-local emulator registry (#52). */
export interface RomEmulator {
  id: string;
  name: string;
  command: string;
  platforms: string[];
  enabled: boolean;
  builtin: boolean;
}

export interface RomSettings {
  registry: {
    emulators: RomEmulator[];
    defaults: Record<string, string>;
  };
  platforms: { id: string; label: string }[];
}

export interface RomLaunchResult {
  sessionId: string;
  emulatorName: string;
  emulatorId: string;
}

export interface RomCommandValidation {
  valid: boolean;
  error: string | null;
  program: string | null;
  args: string[];
}

/* ------------------------------ Extracted cache (#231) ----------------------------- */

/*
 * The server's extracted-cache admin surface and its per-version extraction
 * status are already in the generated contract, so these are aliases rather
 * than a second hand-written shape that could drift.
 */
export type CacheOverview = generated.CacheOverview;
export type CacheEntryView = generated.CacheEntryView;
export type ExtractStatus = generated.ExtractStatus;
export type ExtractState = generated.ExtractState;

/* ---------------------------------- Backups (#169) ---------------------------------- */

export type BackupKind = "manual" | "pre_restore" | "other";
export type BackupVerificationState = "unverified" | "verified" | "failed";

export interface BackupVerification {
  state: BackupVerificationState;
  checkedAt: string | null;
  message: string | null;
  games: number | null;
  versions: number | null;
  users: number | null;
  saves: number | null;
  files: number | null;
  bytes: number | null;
  serverVersion: string | null;
}

export interface BackupEntry {
  name: string;
  path: string;
  size: number;
  createdAt: string;
  kind: BackupKind;
  verification: BackupVerification;
}

export interface BackupList {
  directory: string;
  backups: BackupEntry[];
}

export interface BackupCreateInput {
  dryRun?: boolean;
  includeMedia?: boolean;
  uploadS3?: boolean;
}

export interface BackupCreated {
  name: string;
  path: string;
  bytes: number;
  files: number;
  dryRun: boolean;
  uploadedKey: string | null;
  createdAt: string;
}

export interface BackupRestoreInput {
  dryRun?: boolean;
  includeMedia?: boolean;
  confirmation?: string;
}

export interface BackupRestoreResult {
  dryRun: boolean;
  overwrote: boolean;
  files: number;
  bytes: number;
  games: number;
  versions: number;
  users: number;
  createdAt: string;
  safetyBackup: string | null;
  restartRequired: boolean;
}

/* --------------------------------- Observability (#170) --------------------------------- */

/** Time window supported by the admin dashboard. */
export type ObservabilityWindow = "1h" | "24h";

export interface ObservabilityServer {
  version: string;
  commit: string;
  uptimeSeconds: number;
  startedAt: string;
}

export interface ObservabilityRequests {
  total: number;
  perSecond: number;
  success: number;
  redirects: number;
  clientErrors: number;
  serverErrors: number;
  /** Share of 4xx/5xx responses, 0..1. */
  errorRate: number;
  averageMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
}

export interface ObservabilityPoint {
  at: string;
  requests: number;
  success: number;
  redirects: number;
  clientErrors: number;
  serverErrors: number;
  averageMs: number;
}

export interface ObservabilityErrorRoute {
  method: string;
  route: string;
  status: number;
  count: number;
}

export interface ObservabilityActive {
  scans: number;
  ingestRunning: number;
  ingestQueued: number;
  downloads: number;
  integrityRunning: boolean;
}

export interface ObservabilityDatabase {
  ok: boolean;
  backend: string;
  sizeBytes: number;
  latencyMs: number;
  connections: number;
  idleConnections: number;
  maxConnections: number;
}

export interface ObservabilityDisk {
  dataFreeBytes: number;
  gamesFreeBytes: number;
  mediaFreeBytes: number;
}

export interface ObservabilityMedia {
  files: number;
  bytes: number;
}

export interface ObservabilitySaves {
  snapshots: number;
  bytes: number;
}

export interface ObservabilityBackups {
  archives: number;
  bytes: number;
  latestAt: string | null;
}

export interface ObservabilityRoot {
  label: string;
  enabled: boolean;
  available: boolean;
  versions: number;
  lastError: string | null;
}

export interface ObservabilityStorage {
  backend: string;
  disk: ObservabilityDisk;
  media: ObservabilityMedia;
  saves: ObservabilitySaves;
  backups: ObservabilityBackups;
  roots: ObservabilityRoot[];
}

export interface ObservabilityEvent {
  id: number;
  action: string;
  actorKind: "user" | "api_key" | "system" | string;
  targetType: string | null;
  targetId: string | null;
  createdAt: string | null;
}

export interface ObservabilityWebhookFailure {
  id: number;
  event: string;
  statusCode: number | null;
  attempts: number;
  lastError: string | null;
  nextAttemptAt: string | null;
}

export interface ObservabilityWebhooks {
  pending: number;
  failed: number;
  recentFailures: ObservabilityWebhookFailure[];
}

export interface ObservabilityFinding {
  kind: string;
  targetType: string;
  targetId: string | null;
  detail: string | null;
  createdAt: string | null;
}

export interface ObservabilityIntegrity {
  last: {
    id: number;
    status: string;
    findings: number;
    startedAt: string | null;
    finishedAt: string | null;
  } | null;
  recentFindings: ObservabilityFinding[];
}

export interface ObservabilityPrometheus {
  endpoint: string;
  tokenProtected: boolean;
}

export interface ObservabilitySnapshot {
  generatedAt: string;
  window: ObservabilityWindow;
  server: ObservabilityServer;
  requests: ObservabilityRequests;
  series: ObservabilityPoint[];
  topErrors: ObservabilityErrorRoute[];
  active: ObservabilityActive;
  database: ObservabilityDatabase;
  storage: ObservabilityStorage;
  recentEvents: ObservabilityEvent[];
  webhooks: ObservabilityWebhooks;
  integrity: ObservabilityIntegrity;
  prometheus: ObservabilityPrometheus;
}

/* Admin Games manager (#209) */

export type AdminGameStatus = "available" | "partially_missing" | "missing";

export interface AdminGameRow {
  id: number;
  title: string;
  releaseDate: string | null;
  kind: "game" | "rom";
  platform: string | null;
  providerSlug: string | null;
  coverUrl: string | null;
  createdAt: string;
  updatedAt: string;
  defaultVersionId: number | null;
  availableVersionCount: number;
  missingVersionCount: number;
  status: AdminGameStatus;
  totalSize: number;
  installedReports: number;
  lastInstalledAt: string | null;
}

export interface AdminGameCounts {
  available: number;
  partiallyMissing: number;
  missing: number;
  total: number;
}

export interface AdminGamesResponse {
  items: AdminGameRow[];
  total: number;
  page: number;
  limit: number;
  counts: AdminGameCounts;
}

export interface AdminGamesQuery {
  q?: string;
  status?: "available" | "missing" | "partial" | "all";
  provider?: string;
  kind?: "game" | "rom";
  sort?: "title" | "releaseDate" | "addedAt" | "updatedAt" | "size" | "versions" | "missing" | "installed";
  order?: "asc" | "desc";
  page?: number;
  limit?: number;
}

export type AdminBulkAction =
  | "remove_from_library"
  | "delete_archives"
  | "delete_missing_versions"
  | "refresh_metadata";

export interface AdminBulkRequest {
  ids: number[];
  action: AdminBulkAction;
  confirm?: boolean;
  dryRun?: boolean;
}

export interface AdminBulkPreviewItem {
  gameId: number;
  title: string;
  versions: number;
  availableVersionCount: number;
  missingVersionCount: number;
  files: number;
  bytes: number;
  paths: string[];
}

export interface AdminBulkPreview {
  items: AdminBulkPreviewItem[];
  games: number;
  files: number;
  bytes: number;
}

export interface AdminBulkItemResult {
  gameId: number;
  ok: boolean;
  code: string | null;
  message: string | null;
  deletedFiles: number;
  deletedVersions: number;
  freedBytes: number;
}

export interface AdminBulkTotals {
  games: number;
  succeeded: number;
  failed: number;
  files: number;
  bytes: number;
}

export interface AdminBulkResponse {
  action: AdminBulkAction;
  dryRun: boolean;
  preview: AdminBulkPreview | null;
  jobId: string | null;
  results: AdminBulkItemResult[];
  totals: AdminBulkTotals;
}

export interface AdminBulkJob {
  id: string;
  action: AdminBulkAction;
  status: "running" | "completed" | "failed";
  total: number;
  done: number;
  succeeded: number;
  failed: number;
  startedAt: string;
  finishedAt: string | null;
  results: AdminBulkItemResult[];
}

export interface DeleteGameResponse {
  gameId: number;
  mode: "library" | "archives";
  versions: number;
  missingVersions: number;
  deletedFiles: number;
  freedBytes: number;
  keptFiles: number;
}

/* ----------------------------- VirusTotal (#224) -------------------------- */

/**
 * Where the VirusTotal API key in force comes from. `env` wins over the admin
 * form and the web UI refuses to overwrite it; `none` disables the feature and
 * every lookup reports `disabled`, never a fake `clean`.
 */
export type VirusTotalKeySource = "env" | "database" | "none";

/**
 * Verdict the server derived from the hash lookup. `not_found` means
 * VirusTotal has never seen the file — that is *not* a clean result. `unknown`,
 * `quota_exceeded` and `error` carry a reason and must never render as safe.
 */
export type VirusTotalVerdict =
  | "clean"
  | "suspicious"
  | "malicious"
  | "not_found"
  | "unknown"
  | "disabled"
  | "quota_exceeded"
  | "error";

/** `last_analysis_stats` as returned by VirusTotal. */
export interface VirusTotalStats {
  malicious: number;
  suspicious: number;
  undetected: number;
  harmless: number;
  timeout: number;
  failure: number;
}

/** One engine result kept for the detail popover. */
export interface VirusTotalDetection {
  engine: string;
  /** VirusTotal category: `malicious`, `suspicious`, `harmless`, … */
  category: string;
  result: string | null;
  version: string | null;
}

/**
 * One archive verdict (`ScanReport` in the #224 contract). The four optional
 * fields are enrichments the server may include once it has them; the UI
 * degrades to the honest summary when they are absent.
 */
export interface ScanReport {
  versionId: number;
  sha256: string;
  verdict: VirusTotalVerdict;
  stats: VirusTotalStats;
  checkedAt: string;
  /** `cache` = served from the Ludex report cache, `api` = looked up now. */
  source: "cache" | "api";
  permalink: string | null;
  /** Name VirusTotal knows the hash by, when it has one. */
  meaningfulName?: string | null;
  /** VirusTotal's own `last_analysis_date`. */
  lastAnalysisDate?: string | null;
  /** Top engine results, already sorted by the server. */
  detections?: VirusTotalDetection[];
  /** Why the verdict is unknown/quota/error; never rendered as safe. */
  reason?: string | null;
}

/** Alias kept for call sites that read the contract name literally. */
export type VirusTotalScanReport = ScanReport;

export interface VirusTotalScanRequest {
  gameId?: number;
  versionId?: number;
  /** `hash` (default) looks up the archive SHA-256 only. */
  mode?: "hash" | "hash_and_binaries";
  /** Re-check even when the cached report is still fresh. */
  force?: boolean;
}

export interface VirusTotalScanResponse {
  scans: ScanReport[];
}

/**
 * Explicit, per-file upload (#224). Only an admin can send it, only for a file
 * within the size limit, and only after ticking the public-sharing warning.
 */
export interface VirusTotalUploadRequest {
  versionId: number;
  /** Mirrors the checkbox; the server rejects an upload without it. */
  iUnderstand: "public-sharing";
}

export interface GameVirusTotalResponse {
  gameId: number;
  versions: ScanReport[];
}

export interface VirusTotalQuota {
  dailyLimit: number;
  usedToday: number;
  remaining: number;
  /** RFC 3339 time the public counter resets. */
  resetAt: string;
}

export interface VirusTotalIntegration {
  configured: boolean;
  source: VirusTotalKeySource;
  /** Masked key, e.g. `...4f2a`; never the key itself. */
  fingerprint: string | null;
  addedAt: string | null;
  lastUsedAt: string | null;
  /** Last failure, kept until the next successful call. */
  lastError: string | null;
  quota: VirusTotalQuota;
}

export interface VirusTotalKeyInput {
  apiKey: string;
}

export interface VirusTotalTestResult {
  ok: boolean;
  message: string;
}

/* -------------------- VirusTotal periodic re-check (#239) ---------------- */

/** Intervals an administrator can choose, in hours. `0` is manual only. */
export const VIRUSTOTAL_RESCAN_INTERVALS = [0, 24, 168, 720] as const;

/**
 * Persisted policy for the server-side re-check plus what it would do now.
 * The worker runs on the server even when no browser is open; `due` is the
 * server's own clock, never the client's.
 */
export interface VirusTotalRescanStatus {
  enabled: boolean;
  /** `0` (manual only), `24`, `168` or `720`. */
  intervalHours: number;
  /** Re-check `malicious` verdicts too. Off by default. */
  includeMalicious: boolean;
  lastRunAt: string | null;
  /** `null` when disabled or manual only. */
  nextRunAt: string | null;
  /** Last SHA-256 the pass processed, as a progress marker. */
  cursor: string | null;
  /** Category-prefixed failure: `invalid_key:`/`quota_exceeded:`/`outage:`. */
  lastError: string | null;
  /** Hashes refreshed by the last pass. */
  scannedLastRun: number;
  /** Distinct stale archives the policy would select right now. */
  remaining: number;
  due: boolean;
}

export interface VirusTotalRescanInput {
  enabled: boolean;
  intervalHours: number;
  includeMalicious: boolean;
}

/* --------------------- Console session boot target (#286) ---------------- */

export type ConsoleSessionManagerId = "sddm" | "gdm" | "greetd" | "lightdm";

/** A display manager Ludex can configure, and the files it would write. */
export interface ConsoleSessionManager {
  id: ConsoleSessionManagerId;
  name: string;
  configPaths: string[];
}

/**
 * The seat as `loginctl` reports it. Sunshine's KMS capture needs
 * `Type=wayland` and `Active=yes`, so the panel warns before a black stream.
 */
export interface ConsoleSessionSeat {
  sessionType: string | null;
  active: boolean | null;
  compatible: boolean;
  note: string;
}

/** What Settings shows before the user touches the toggle. */
export interface ConsoleSessionStatus {
  platform: string;
  supported: boolean;
  manager: ConsoleSessionManager | null;
  /** Human refusal sentence when no manager was detected. */
  managerReason: string | null;
  user: string | null;
  session: string;
  entryPath: string;
  entryState: ConsoleSessionEntryState;
  entryInstalled: boolean;
  enabled: boolean;
  managedFiles: string[];
  seat: ConsoleSessionSeat;
  pkexecAvailable: boolean;
  message: string;
}

export type ConsoleSessionEntryState = "missing" | "installed" | "differs";

/** One file in the consent plan, with its exact contents. */
export interface ConsoleSessionPlannedFile {
  path: string;
  action: "write" | "remove";
  contents: string;
  existed: boolean;
  backup: string | null;
  mode: number;
  description: string;
}

/** The dry-run: files, contents and the commands the elevated script runs. */
export interface ConsoleSessionPlan {
  enable: boolean;
  manager: ConsoleSessionManager | null;
  user: string | null;
  session: string;
  files: ConsoleSessionPlannedFile[];
  stateFile: string;
  commands: string[];
  warnings: string[];
  message: string;
}

/** The standalone session entry, installable without autologin. */
export interface ConsoleSessionEntryPlan {
  state: ConsoleSessionEntryState;
  destination: string;
  contents: string;
  installCommand: string;
  uninstallCommand: string;
  message: string;
}

/* ------------------------ Suspend inhibitor (#288) ----------------------- */

/** What keeps the machine awake. Mirrors `inhibit::ReasonKind` in Rust. */
export type InhibitReasonKind = "install" | "verify" | "game" | "stream" | "prepare";

export interface InhibitReason {
  kind: InhibitReasonKind;
  /** The game title, or a generic phrase when the job has no name. */
  label: string;
}

/**
 * The live suspend-inhibitor state (#288). `supported` is false on a platform
 * without `systemd-inhibit`; `active` means Ludex has work, `holding` means the
 * inhibitor child (or the grace window) is actually keeping the machine up.
 */
export interface InhibitStatus {
  supported: boolean;
  active: boolean;
  holding: boolean;
  /** Install-ish reasons: the "<n> jobs" of the banner. */
  jobs: number;
  count: number;
  reasons: InhibitReason[];
  graceMinutes: number;
}
