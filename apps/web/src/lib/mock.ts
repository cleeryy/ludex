import {
  DEMO_ACTIVITIES,
  DEMO_COLLECTION_GAMES,
  DEMO_COLLECTIONS,
  DEMO_GAMES,
  DEMO_NEWS,
  DEMO_PASSWORD,
  DEMO_PROFILES,
  DEMO_SERVER_NAME,
  DEMO_USERS,
} from "@/data/demo";
import { hashString } from "@/lib/art";
import { ApiError, sleep } from "@/lib/http";
import { normalizeSearch, scoreSearch } from "@/lib/search";
import {
  PREFERENCES_SCHEMA_VERSION,
  type AccountPreferences,
  type PreferencesResponse,
} from "@/lib/preferences";
import type {
  Achievement,
  AchievementScanReport,
  Activity,
  AdminBulkJob,
  AdminBulkRequest,
  AdminBulkResponse,
  AdminGameRow,
  AdminGamesQuery,
  AdminGamesResponse,
  DeleteGameResponse,
  ActivityKind,
  ActivityPage,
  AppNotification,
  AuthResult,
  AuthSession,
  BackupCreated,
  BackupCreateInput,
  BackupEntry,
  BackupList,
  BackupRestoreInput,
  BackupRestoreResult,
  BackupVerification,
  CacheEntryView,
  CacheOverview,
  Collection,
  CollectionGamesResponse,
  CollectionImportInput,
  CollectionImportResult,
  CollectionInput,
  CollectionShareLink,
  CollectionShareView,
  CreateCollectionShareInput,
  CollectionVisibility,
  CompleteUploadResponse,
  RomRootOption,
  DesktopDownload,
  DesktopHandoff,
  DeviceApproval,
  DevicePairing,
  DesktopPlatform,
  ExtractStatus,
  Friend,
  FriendPresence,
  FriendRequest,
  FriendRequestInput,
  FriendsPresenceResponse,
  FriendsResponse,
  GameAchievements,
  GameDetail,
  GameList,
  GameListQuery,
  GamePatch,
  GameSuggestion,
  GameSummary,
  GameVersionsResponse,
  DeleteVersionResponse,
  IngestJob,
  IngestStats,
  InstalledGame,
  LibraryFile,
  LibraryHealthActionInput,
  LibraryHealthActionResult,
  LibraryHealthFinding,
  LibraryHealthReport,
  LibraryHealthResponse,
  LibraryHealthStartResponse,
  LibraryStats,
  MetadataApplyInput,
  MetadataCandidate,
  MetadataCandidates,
  MetadataProvider,
  CreatedInvitation,
  Invitation,
  InvitationPreview,
  MfaStatus,
  MetadataProviderInput,
  NewsPost,
  NotificationAchievement,
  NotificationKind,
  NotificationPage,
  NotificationPrefs,
  NotificationReadResponse,
  OidcAdminResponse,
  OidcSettings,
  OidcSettingsInput,
  OidcTestResult,
  ObservabilitySnapshot,
  ObservabilityWindow,
  ProfilePatch,
  ProgressState,
  ProviderCandidate,
  ProviderTestResult,
  PublicProfile,
  PublicProfileResponse,
  PresenceHeartbeat,
  PresenceStateResponse,
  Device,
  RecompCandidate,
  RecompCandidatesResponse,
  RemoteInstall,
  RecoveryCodes,
  ResetPasswordResult,
  Role,
  SaveSnapshot,
  GlobalSave,
  GlobalSavePage,
  GlobalSavesQuery,
  PromoteSaveResponse,
  SaveDeleteReport,
  ScanStatus,
  ScanReport,
  VirusTotalDetection,
  VirusTotalIntegration,
  VirusTotalKeyInput,
  VirusTotalScanRequest,
  VirusTotalRescanInput,
  VirusTotalRescanStatus,
  VirusTotalScanResponse,
  VirusTotalStats,
  VirusTotalTestResult,
  VirusTotalUploadRequest,
  GameVersion,
  GameVirusTotalResponse,
  ServerAdminSettings,
  ServerConfig,
  SocialUser,
  SetupStatus,
  SmartRules,
  SuggestResponse,
  TotpActivated,
  TotpEnrollment,
  UploadPartResponse,
  UploadSession,
  User,
  UserAchievements,
} from "@/lib/types";
import { evaluateRules } from "@/lib/collections";

/**
 * Mock adapter. Behaves like the real API: latency, error envelopes, filters,
 * pagination, job progress that advances, and a scanner that finishes.
 *
 * Two demo switches live in localStorage so screens can be reviewed in states
 * that are otherwise hard to reach:
 *   ludex.demo.needsSetup = "1"  -> first-run server with no users
 *   ludex.demo.empty      = "1"  -> empty library
 */

const STORAGE_SETUP = "ludex.demo.needsSetup";
const STORAGE_EMPTY = "ludex.demo.empty";
const STORAGE_USERS = "ludex.demo.users";

const GB = 1024 ** 3;
const MB = 1024 ** 2;

const latency = () => sleep(80 + Math.random() * 170);

function fail(status: number, code: string, message: string): never {
  throw new ApiError(status, code, message);
}

function nowIso() {
  return new Date().toISOString();
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/* --------------------------------- state --------------------------------- */

let games: GameDetail[] = clone(DEMO_GAMES);
/** Fields edited by hand in the demo, mirroring `games.manual_fields_json` (#135). */
const manualFields = new Map<number, Set<string>>();
let users: User[] = loadUsers();
const passwords = new Map<number, string>();
let news: NewsPost[] = clone(DEMO_NEWS);
let jobs: IngestJob[] = [
  {
    id: "job_a1f9",
    title: "Forza Horizon 6 (2026) v1.0.118",
    url: "https://files.example.net/Forza%20Horizon%206%20(2026)%20v1.0.118.zip",
    status: "downloading",
    fileName: "Forza Horizon 6 (2026) v1.0.118.zip",
    downloadedBytes: 9.2 * GB,
    totalBytes: 18.4 * GB,
    speedBps: 58 * MB,
    attempt: 1,
    error: null,
    createdAt: new Date(Date.now() - 1000 * 60 * 14).toISOString(),
    updatedAt: nowIso(),
  },
  {
    id: "job_b7c2",
    title: "Outer Wilds (2019) v1.1.15",
    url: "https://files.example.net/Outer%20Wilds%20(2019)%20v1.1.15.zip",
    status: "done",
    fileName: "Outer Wilds (2019) v1.1.15.zip",
    downloadedBytes: 8.7 * GB,
    totalBytes: 8.7 * GB,
    speedBps: 0,
    attempt: 1,
    error: null,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 5).toISOString(),
    updatedAt: new Date(Date.now() - 1000 * 60 * 52).toISOString(),
  },
  {
    id: "job_c3d8",
    title: "Little Nightmares III (2025) v1.0.3",
    url: "https://files.example.net/Little%20Nightmares%20III%20(2025)%20v1.0.3.zip",
    status: "error",
    fileName: "Little Nightmares III (2025) v1.0.3.zip",
    downloadedBytes: 0,
    totalBytes: 18.5 * GB,
    speedBps: 0,
    attempt: 2,
    error: "The host closed the connection with HTTP 403",
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 26).toISOString(),
    updatedAt: new Date(Date.now() - 1000 * 60 * 60 * 25).toISOString(),
  },
];

const demoHash = (seed: string): string =>
  Array.from({ length: 8 }, (_, index) => hashString(`${seed}:${index}`).toString(16).padStart(8, "0")).join("");

/**
 * Demo save shelf (#393): seven games, manual and automatic snapshots, one
 * promoted save per game, a pinned restore point without a pointer, and one
 * open conflict pair. Device labels mirror the demo devices so the global
 * manager never renders a bare opaque id.
 */
const DEMO_DEVICE_LABELS: Record<string, string> = {
  "demo-device-01": "Living room PC",
  "demo-device-02": "Steam Deck",
};

/** Snapshot id → open conflict id, for the demo conflict pair (game 8). */
let demoOpenConflicts: Record<number, number> = { 8: 1, 9: 1 };

/** Game id → promoted snapshot id. The demo pointer, one per game. */
let demoPrimary: Record<number, number> = { 15: 1, 7: 4, 8: 7, 2: 10, 11: 13 };

let saves: SaveSnapshot[] = [
  {
    id: 1,
    gameId: 15,
    versionId: null,
    label: "Before the Ash Twin Project",
    fileName: "outer-wilds-ash-twin.zip",
    size: Math.round(8.9 * MB),
    sha256: demoHash("outer-wilds-ash-twin"),
    createdAt: "2026-11-24T21:10:00Z",
    source: "manual",
    deviceId: "demo-device-01",
    pinned: true,
  },
  {
    id: 2,
    gameId: 15,
    versionId: null,
    label: "auto · Living room PC",
    fileName: "outer-wilds-loop-214.zip",
    size: Math.round(4.2 * MB),
    sha256: demoHash("outer-wilds-loop-214"),
    createdAt: "2026-11-23T22:14:00Z",
    source: "auto",
    deviceId: "demo-device-01",
    pinned: false,
  },
  {
    id: 3,
    gameId: 15,
    versionId: null,
    label: "Quantum moon, first visit",
    fileName: "outer-wilds-quantum-moon.zip",
    size: Math.round(4.4 * MB),
    sha256: demoHash("outer-wilds-quantum-moon"),
    createdAt: "2026-11-20T19:48:00Z",
    source: "manual",
    deviceId: null,
    pinned: true,
  },
  {
    id: 4,
    gameId: 7,
    versionId: null,
    label: "auto · Steam Deck",
    fileName: "hitman-3-dubai-12.zip",
    size: Math.round(11.6 * MB),
    sha256: demoHash("hitman-3-dubai-12"),
    createdAt: "2026-11-25T07:41:00Z",
    source: "auto",
    deviceId: "demo-device-02",
    pinned: true,
  },
  {
    id: 5,
    gameId: 7,
    versionId: null,
    label: "Sapienza, silent assassin",
    fileName: "hitman-3-sapienza.zip",
    size: Math.round(12.3 * MB),
    sha256: demoHash("hitman-3-sapienza"),
    createdAt: "2026-11-18T20:02:00Z",
    source: "manual",
    deviceId: null,
    pinned: false,
  },
  {
    id: 6,
    gameId: 7,
    versionId: null,
    label: "auto · Living room PC",
    fileName: "hitman-3-mendoza-4.zip",
    size: Math.round(11.1 * MB),
    sha256: demoHash("hitman-3-mendoza-4"),
    createdAt: "2026-11-14T18:36:00Z",
    source: "auto",
    deviceId: "demo-device-01",
    pinned: false,
  },
  {
    id: 7,
    gameId: 8,
    versionId: null,
    label: "Chapter 4, before the clock",
    fileName: "it-takes-two-chapter-4.zip",
    size: Math.round(12.1 * MB),
    sha256: demoHash("it-takes-two-chapter-4"),
    createdAt: "2026-11-22T20:41:00Z",
    source: "manual",
    deviceId: "demo-device-01",
    pinned: true,
  },
  {
    id: 8,
    gameId: 8,
    versionId: null,
    label: "save (conflict Steam Deck 19 Nov)",
    fileName: "it-takes-two-chapter-4-steam-deck.zip",
    size: Math.round(12.0 * MB),
    sha256: demoHash("it-takes-two-chapter-4-steam-deck"),
    createdAt: "2026-11-19T21:03:00Z",
    source: "auto",
    deviceId: "demo-device-02",
    pinned: false,
    conflictOf: 9,
  },
  {
    id: 9,
    gameId: 8,
    versionId: null,
    label: "auto · Steam Deck",
    fileName: "it-takes-two-chapter-4.zip",
    size: Math.round(11.8 * MB),
    sha256: demoHash("it-takes-two-chapter-4-deck"),
    createdAt: "2026-11-19T20:58:00Z",
    source: "auto",
    deviceId: "demo-device-02",
    pinned: false,
  },
  {
    id: 10,
    gameId: 2,
    versionId: null,
    label: "Day 8, the vault",
    fileName: "blue-prince-vault.zip",
    size: Math.round(2.1 * MB),
    sha256: demoHash("blue-prince-vault"),
    createdAt: "2026-11-17T22:30:00Z",
    source: "manual",
    deviceId: null,
    pinned: true,
  },
  {
    id: 11,
    gameId: 4,
    versionId: null,
    label: "auto · Steam Deck",
    fileName: "bo3-zombies-round-30.zip",
    size: Math.round(6.7 * MB),
    sha256: demoHash("bo3-zombies-round-30"),
    createdAt: "2026-11-12T23:12:00Z",
    source: "auto",
    deviceId: "demo-device-02",
    pinned: false,
  },
  {
    id: 12,
    gameId: 6,
    versionId: null,
    label: "Horizon Open · season 2",
    fileName: "forza-s2-rank.zip",
    size: Math.round(3.4 * MB),
    sha256: demoHash("forza-s2-rank"),
    createdAt: "2026-11-09T18:20:00Z",
    source: "manual",
    deviceId: null,
    pinned: false,
  },
  {
    id: 13,
    gameId: 11,
    versionId: null,
    label: "auto · Living room PC",
    fileName: "little-nightmares-3-ch2.zip",
    size: Math.round(5.2 * MB),
    sha256: demoHash("little-nightmares-3-ch2"),
    createdAt: "2026-11-07T21:05:00Z",
    source: "auto",
    deviceId: "demo-device-01",
    pinned: true,
  },
];
let nextSaveId = 14;

function saveGameTitle(gameId: number): string {
  return games.find((game) => game.id === gameId)?.title ?? "Unknown game";
}

/** Attach the listing flags the global route derives per game (#393). */
function globalSaveRows(rows: SaveSnapshot[]): GlobalSave[] {
  const latest = new Map<number, number>();
  for (const row of rows) {
    if (row.conflictOf !== null && row.conflictOf !== undefined) continue;
    if (demoOpenConflicts[row.id] !== undefined) continue;
    const current = latest.get(row.gameId);
    const currentRow = current === undefined ? undefined : rows.find((entry) => entry.id === current);
    if (
      !currentRow ||
      Date.parse(row.createdAt) > Date.parse(currentRow.createdAt) ||
      (Date.parse(row.createdAt) === Date.parse(currentRow.createdAt) && row.id > currentRow.id)
    ) {
      latest.set(row.gameId, row.id);
    }
  }
  for (const [gameId, id] of Object.entries(demoPrimary)) latest.set(Number(gameId), id);
  return rows.map((row) => ({
    ...row,
    gameTitle: saveGameTitle(row.gameId),
    deviceLabel: row.deviceId ? DEMO_DEVICE_LABELS[row.deviceId] ?? row.deviceId : null,
    isLatest: latest.get(row.gameId) === row.id,
    isPrimary: demoPrimary[row.gameId] === row.id,
    openConflictId: demoOpenConflicts[row.id] ?? null,
  }));
}

/* --------------------------- remote installs ----------------------------- */

// Demo registry: one online PC so the phone UI can be reviewed without a
// paired desktop.
const demoDevices: Device[] = [
  {
    id: "dev_demo_pc",
    name: "Demo gaming PC",
    platform: "linux",
    appVersion: "0.4.0",
    online: true,
    lastSeenAt: new Date(Date.now() - 1000 * 20).toISOString(),
    installedCount: 12,
    freeDiskBytes: 412 * 1024 * 1024 * 1024,
    streamingAvailable: true,
    capabilities: {
      installedGameIds: [],
      installedCount: 12,
      freeDiskBytes: 412 * 1024 * 1024 * 1024,
      streamingAvailable: true,
    },
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 6).toISOString(),
    revokedAt: null,
  },
];

const demoRemoteQueued = DEMO_GAMES[0];
const demoRemoteReady = DEMO_GAMES[1];
let remoteInstalls: RemoteInstall[] = [
  ...(demoRemoteQueued
    ? [
        {
          id: "ri_demo_queued",
          gameId: demoRemoteQueued.id,
          gameTitle: demoRemoteQueued.title,
          coverUrl: demoRemoteQueued.coverUrl,
          versionId: demoRemoteQueued.versions[0]?.id ?? null,
          version: demoRemoteQueued.versions[0]?.version ?? null,
          sizeBytes: demoRemoteQueued.versions[0]?.size ?? null,
          device: "Pixel 8",
          targetDeviceId: null,
          targetDeviceName: null,
          claimedByDeviceId: null,
          status: "queued" as const,
          progress: 0,
          message: null,
          requestedAt: new Date(Date.now() - 1000 * 60 * 3).toISOString(),
          updatedAt: new Date(Date.now() - 1000 * 60 * 3).toISOString(),
          claimedAt: null,
          completedAt: null,
        },
      ]
    : []),
  ...(demoRemoteReady
    ? [
        {
          id: "ri_demo_ready",
          gameId: demoRemoteReady.id,
          gameTitle: demoRemoteReady.title,
          coverUrl: demoRemoteReady.coverUrl,
          versionId: demoRemoteReady.versions[0]?.id ?? null,
          version: demoRemoteReady.versions[0]?.version ?? null,
          sizeBytes: demoRemoteReady.versions[0]?.size ?? null,
          device: "Pixel 8",
          targetDeviceId: null,
          targetDeviceName: null,
          claimedByDeviceId: null,
          status: "ready" as const,
          progress: 100,
          message: null,
          requestedAt: new Date(Date.now() - 1000 * 60 * 60 * 5).toISOString(),
          updatedAt: new Date(Date.now() - 1000 * 60 * 48).toISOString(),
          claimedAt: new Date(Date.now() - 1000 * 60 * 60 * 5 + 40_000).toISOString(),
          completedAt: new Date(Date.now() - 1000 * 60 * 48).toISOString(),
        },
      ]
    : []),
];


/* ------------------------------ collections ------------------------------ */

let collections: Collection[] = clone(DEMO_COLLECTIONS);
const collectionMembers: Record<number, number[]> = clone(DEMO_COLLECTION_GAMES);
let profiles: PublicProfile[] = clone(DEMO_PROFILES);
let activities: Activity[] = clone(DEMO_ACTIVITIES);
let nextCollectionId = Math.max(0, ...collections.map((collection) => collection.id)) + 1;
let nextActivityId = Math.max(0, ...activities.map((activity) => activity.id)) + 1;

/** Share links created in demo mode (#173), keyed by their token. */
interface MockCollectionShare extends CollectionShareLink {
  password: string | null;
}

let collectionShares: MockCollectionShare[] = [];
let nextCollectionShareId = 1;
/** Demo collections remember where they were copied from, like the server. */
const copiedFrom = new Map<number, number>();

function isListed(collection: Collection): boolean {
  return collection.visibility === "public";
}

/** Strips the mock-only password field and keeps the API shape. */
function publicShareLink(share: MockCollectionShare): CollectionShareLink {
  return {
    id: share.id,
    collectionId: share.collectionId,
    collectionName: share.collectionName,
    label: share.label,
    expiresAt: share.expiresAt,
    hasPassword: share.hasPassword,
    viewCount: share.viewCount,
    revokedAt: share.revokedAt,
    createdAt: share.createdAt,
  };
}

/* ------------------------- friends and notifications --------------------- */

type MockFriendship = {
  id: number;
  requesterId: number;
  addresseeId: number;
  status: "pending" | "accepted";
  createdAt: string;
};

type MockPresence = {
  userId: number;
  state: "online" | "in_game";
  gameId: number | null;
  updatedAt: string;
};

let friendships: MockFriendship[] = [
  { id: 1, requesterId: 1, addresseeId: 2, status: "accepted", createdAt: "2026-09-02T18:00:00Z" },
  { id: 2, requesterId: 2, addresseeId: 3, status: "accepted", createdAt: "2026-09-14T19:30:00Z" },
  { id: 3, requesterId: 4, addresseeId: 1, status: "pending", createdAt: "2026-10-28T20:05:00Z" },
  { id: 4, requesterId: 1, addresseeId: 3, status: "pending", createdAt: "2026-10-30T09:12:00Z" },
];
let nextFriendshipId = 5;
let blockedPairs: { blockerId: number; blockedId: number }[] = [];
let presenceRows: MockPresence[] = [
  { userId: 1, state: "online", gameId: null, updatedAt: nowIso() },
  { userId: 2, state: "in_game", gameId: 14, updatedAt: nowIso() },
  { userId: 3, state: "online", gameId: null, updatedAt: nowIso() },
];

type MockNotification = { userId: number; item: AppNotification };

let notifications: MockNotification[] = [
  {
    userId: 1,
    item: {
      id: 1,
      kind: "friend_request",
      createdAt: "2026-10-28T20:05:00Z",
      readAt: null,
      actor: { id: 4, username: "sam", displayName: null, avatarUrl: null },
      game: null,
      achievement: null,
      payload: {},
    },
  },
  {
    userId: 1,
    item: {
      id: 2,
      kind: "friend_achievement",
      createdAt: "2026-11-06T21:44:00Z",
      readAt: null,
      actor: { id: 2, username: "jonas", displayName: "Jonas", avatarUrl: null },
      game: { id: 14, title: "Outer Wilds" },
      achievement: { id: 1, key: "first_steps", name: "First Steps", points: 10 },
      payload: { achievementKey: "first_steps", achievementName: "First Steps", points: 10 },
    },
  },
  {
    userId: 1,
    item: {
      id: 3,
      kind: "collection_share",
      createdAt: "2026-11-04T18:20:00Z",
      readAt: "2026-11-04T19:00:00Z",
      actor: { id: 2, username: "jonas", displayName: "Jonas", avatarUrl: null },
      game: null,
      achievement: null,
      payload: { collectionId: 2, collectionName: "Recent and well rated" },
    },
  },
  {
    userId: 2,
    item: {
      id: 4,
      kind: "friend_accepted",
      createdAt: "2026-09-02T18:01:00Z",
      readAt: "2026-09-02T18:05:00Z",
      actor: { id: 1, username: "mara", displayName: "Mara", avatarUrl: null },
      game: null,
      achievement: null,
      payload: {},
    },
  },
];
let nextNotificationId = 5;
let notificationPreferences: Record<number, NotificationPrefs> = {};

/** Account preference documents (#201), per account. */
let preferenceDocuments: Record<number, { document: AccountPreferences; revision: number; updatedAt: string }> = {};

const PRESENCE_TTL_MS = 120_000;
const PRESENCE_POLL_SECONDS = 30;

function socialUser(id: number): SocialUser {
  const profile = profiles.find((entry) => entry.id === id);
  return {
    id,
    username: profile?.username ?? `user${id}`,
    displayName: profile?.displayName ?? null,
    avatarUrl: profile?.avatarUrl ?? null,
  };
}

function friendIdsOf(userId: number): number[] {
  return friendships
    .filter((entry) => entry.status === "accepted" && (entry.requesterId === userId || entry.addresseeId === userId))
    .map((entry) => (entry.requesterId === userId ? entry.addresseeId : entry.requesterId));
}

function isBlockedPair(blockerId: number, blockedId: number): boolean {
  return blockedPairs.some((entry) => entry.blockerId === blockerId && entry.blockedId === blockedId);
}

function presenceFor(userId: number): FriendPresence | null {
  const profile = profiles.find((entry) => entry.id === userId);
  if (!profile?.presenceEnabled) return null;
  const row = presenceRows.find((entry) => entry.userId === userId);
  if (!row) return { state: "offline", game: null, lastSeen: null };
  const online = Date.now() - Date.parse(row.updatedAt) <= PRESENCE_TTL_MS;
  if (!online) return { state: "offline", game: null, lastSeen: row.updatedAt };
  const game = row.gameId === null ? null : visibleGames().find((entry) => entry.id === row.gameId) ?? null;
  return {
    state: row.state,
    game: game ? { id: game.id, title: game.title } : null,
    lastSeen: row.updatedAt,
  };
}

function defaultNotificationPrefs(): NotificationPrefs {
  return {
    friendRequests: true,
    friendAccepted: true,
    friendAchievements: false,
    collectionShares: true,
  };
}

function pushNotification(
  recipientId: number,
  kind: NotificationKind,
  actorId: number,
  payload: Record<string, unknown> = {},
  gameId: number | null = null,
  achievement: NotificationAchievement | null = null,
): void {
  if (recipientId === actorId) return;
  const prefs = notificationPreferences[recipientId] ?? defaultNotificationPrefs();
  const allowed =
    (kind === "friend_request" && prefs.friendRequests) ||
    (kind === "friend_accepted" && prefs.friendAccepted) ||
    (kind === "friend_achievement" && prefs.friendAchievements) ||
    (kind === "collection_share" && prefs.collectionShares);
  if (!allowed) return;
  const game = gameId === null ? null : visibleGames().find((entry) => entry.id === gameId);
  notifications = [
    ...notifications,
    {
      userId: recipientId,
      item: {
        id: nextNotificationId++,
        kind,
        createdAt: nowIso(),
        readAt: null,
        actor: socialUser(actorId),
        game: game ? { id: game.id, title: game.title } : null,
        achievement,
        payload,
      },
    },
  ];
  // Mirror the server cap: the newest 200 rows per account.
  const mine = notifications.filter((entry) => entry.userId === recipientId);
  if (mine.length > 200) {
    const keep = new Set(mine.slice(-200).map((entry) => entry.item.id));
    notifications = notifications.filter((entry) => entry.userId !== recipientId || keep.has(entry.item.id));
  }
}

function notifyFriends(actorId: number, kind: NotificationKind, payload: Record<string, unknown> = {}): void {
  for (const friendId of friendIdsOf(actorId)) {
    pushNotification(friendId, kind, actorId, payload);
  }
}

function notificationPage(userId: number, limit: number, before?: number | null): NotificationPage {
  const mine = notifications
    .filter((entry) => entry.userId === userId)
    .map((entry) => entry.item)
    .filter((item) => (before ? item.id < before : true))
    .sort((left, right) => right.id - left.id);
  const page = mine.slice(0, limit);
  return {
    items: clone(page),
    nextBefore: mine.length > limit ? page[page.length - 1]?.id ?? null : null,
    unreadCount: notifications.filter((entry) => entry.userId === userId && entry.item.readAt === null).length,
  };
}

function collectionGameIds(collection: Collection): number[] {
  if (collection.kind === "manual") return collectionMembers[collection.id] ?? [];
  return visibleGames()
    .filter((game) => evaluateRules(collection.rules, game))
    .map((game) => game.id);
}

function visibleCollections(viewer: User): Collection[] {
  return collections
    .filter((collection) => collection.owner.id === viewer.id || isListed(collection))
    .map((collection) => decorateCollection(collection, viewer))
    .sort((a, b) => Number(b.owned) - Number(a.owned) || a.name.localeCompare(b.name));
}

function decorateCollection(collection: Collection, viewer: User): Collection {
  return {
    ...collection,
    gameCount: collectionGameIds(collection).length,
    owned: collection.owner.id === viewer.id,
  };
}

function findCollection(id: number, viewer: User): Collection {
  const collection = collections.find((entry) => entry.id === id);
  if (!collection) fail(404, "collection_not_found", "Collection not found");
  if (collection.owner.id !== viewer.id && !isListed(collection)) {
    fail(404, "collection_not_found", "Collection not found");
  }
  return collection;
}

function ownedCollection(id: number, viewer: User): Collection {
  const collection = collections.find((entry) => entry.id === id);
  if (!collection || collection.owner.id !== viewer.id) {
    fail(404, "collection_not_found", "Collection not found");
  }
  return collection;
}

const SMART_FIELDS = ["genre", "year", "players", "playtime", "rating", "installed", "provider", "title"];

function validateRules(rules: SmartRules): void {
  if (rules.match !== "all" && rules.match !== "any") fail(400, "invalid_rules", "match must be all or any");
  for (const rule of rules.rules) {
    if (!SMART_FIELDS.includes(rule.field)) fail(400, "invalid_rules", `Unknown rule field: ${rule.field}`);
    if (rule.field === "installed" && typeof rule.value !== "boolean") {
      fail(400, "invalid_rules", "installed expects true or false");
    }
  }
}

/* ------------------------------- community ------------------------------- */

function profileFor(user: User): PublicProfile {
  let profile = profiles.find((entry) => entry.id === user.id);
  if (!profile) {
    profile = {
      id: user.id,
      username: user.username,
      displayName: null,
      bio: null,
      avatarUrl: user.avatarUrl,
      publicProfile: false,
      presenceEnabled: false,
      friendsActivity: false,
      createdAt: user.createdAt,
    };
    profiles = [...profiles, profile];
  }
  return profile;
}

function activityUser(user: User) {
  const profile = profileFor(user);
  return {
    id: user.id,
    username: user.username,
    displayName: profile.displayName,
    avatarUrl: profile.avatarUrl,
  };
}

function recordActivity(
  user: User,
  kind: ActivityKind,
  options: { gameId?: number | null; collectionId?: number | null; metadata?: Record<string, unknown>; dedupeMinutes?: number } = {},
): void {
  const { gameId = null, collectionId = null, metadata = {}, dedupeMinutes = 0 } = options;
  if (dedupeMinutes > 0) {
    const since = Date.now() - dedupeMinutes * 60_000;
    const duplicate = activities.some(
      (activity) =>
        activity.user.id === user.id &&
        activity.kind === kind &&
        (activity.game?.id ?? null) === gameId &&
        Date.parse(activity.createdAt) >= since,
    );
    if (duplicate) return;
  }
  const game = gameId === null ? null : visibleGames().find((entry) => entry.id === gameId) ?? null;
  const collection = collectionId === null ? null : collections.find((entry) => entry.id === collectionId) ?? null;
  activities = [
    ...activities,
    {
      id: nextActivityId++,
      kind,
      createdAt: nowIso(),
      metadata,
      user: activityUser(user),
      game: game
        ? { id: game.id, title: game.title, coverUrl: game.coverUrl, releaseYear: game.releaseDate ? Number(game.releaseDate.slice(0, 4)) : null }
        : null,
      collection: collection ? { id: collection.id, name: collection.name } : null,
    },
  ];
}

function activityPage(list: Activity[], limit: number, before?: number | null): ActivityPage {
  const sorted = [...list].sort((a, b) => b.id - a.id);
  const filtered = before ? sorted.filter((activity) => activity.id < before) : sorted;
  const items = filtered.slice(0, limit);
  const nextBefore = filtered.length > limit ? items[items.length - 1]?.id ?? null : null;
  return { items, nextBefore };
}

function profileStats(userId: number): PublicProfileResponse["stats"] {
  const profile = profiles.find((entry) => entry.id === userId);
  if (!profile) return { games: 0, completed: 0, minutesPlayed: 0, bookmarked: 0, collections: 0 };
  const shelf = visibleGames().filter((game) => game.state !== "unplayed" || game.minutesPlayed > 0 || game.bookmarked);
  return {
    games: shelf.length,
    completed: shelf.filter((game) => game.state === "completed").length,
    minutesPlayed: shelf.reduce((total, game) => total + game.minutesPlayed, 0),
    bookmarked: shelf.filter((game) => game.bookmarked).length,
    collections: collections.filter((collection) => collection.owner.id === userId && isListed(collection)).length,
  };
}

let scan: ScanStatus = {
  running: false,
  startedAt: new Date(Date.now() - 1000 * 60 * 60 * 6).toISOString(),
  finishedAt: new Date(Date.now() - 1000 * 60 * 60 * 6 + 1000 * 42).toISOString(),
  scanned: 18,
  added: 0,
  updated: 0,
  removed: 0,
  metadataPending: 0,
  errors: [],
};

let libraryHealthReport: LibraryHealthReport | null = null;

function demoHealthFindings(): LibraryHealthFinding[] {
  const createdAt = new Date(Date.now() - 1000 * 60 * 12).toISOString();
  return [
    {
      id: 1,
      reportId: libraryHealthReport?.id ?? 1,
      category: "missing",
      kind: "missing_archive",
      severity: "error",
      gameId: DEMO_GAMES[0]?.id ?? 1,
      versionId: 9001,
      path: "/srv/ludex/games/Hades (2020).zip",
      title: "Hades has a missing archive",
      detail: "The indexed file no longer exists. The database row and any save data were kept.",
      evidence: { filePath: "Hades (2020).zip", size: 8_734_003_200 },
      actions: ["rescan_root", "mark_missing", "remove_version"],
      createdAt,
    },
    {
      id: 2,
      reportId: libraryHealthReport?.id ?? 1,
      category: "orphan",
      kind: "media_orphan",
      severity: "info",
      path: "/srv/ludex/media/legacy-cover.jpg",
      title: "An unreferenced artwork file can be cleaned up",
      detail: "legacy-cover.jpg is not referenced by any game or account and is 184320 bytes.",
      evidence: { name: "legacy-cover.jpg", size: 184_320 },
      actions: ["media_gc_dry_run", "media_gc_apply"],
      createdAt,
    },
    {
      id: 3,
      reportId: libraryHealthReport?.id ?? 1,
      category: "metadata",
      kind: "metadata_gap",
      severity: "info",
      gameId: DEMO_GAMES[1]?.id ?? 2,
      title: "Celeste has incomplete metadata",
      detail: "Missing: description, provider.",
      evidence: { missingFields: ["description", "provider"] },
      actions: ["refresh_metadata", "review"],
      createdAt,
    },
  ];
}

function buildDemoHealthReport(): LibraryHealthReport {
  const findings = demoHealthFindings();
  return {
    id: Date.now(),
    status: "completed",
    trigger: "manual",
    progress: 100,
    total: 18,
    findingsCount: findings.length,
    counts: { error: 1, warning: 0, info: 2, total: findings.length },
    byCategory: [
      { category: "missing", count: 1 },
      { category: "orphan", count: 1 },
      { category: "metadata", count: 1 },
    ],
    error: null,
    startedAt: new Date(Date.now() - 1000 * 60 * 13).toISOString(),
    finishedAt: new Date(Date.now() - 1000 * 60 * 12).toISOString(),
  };
}

let verify: { name: string; ok: boolean; log: string } | null = null;

function loadUsers(): User[] {
  const raw = localStorage.getItem(STORAGE_USERS);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as User[];
      if (Array.isArray(parsed)) {
        // Rows persisted before account sources existed are local accounts.
        return parsed.map((user) => ({
          ...user,
          source: user.source === "oidc" ? "oidc" : "local",
          oidcIssuer: user.oidcIssuer ?? null,
          onboardingCompletedAt: user.onboardingCompletedAt ?? null,
          onboardingStep: typeof user.onboardingStep === "number" ? user.onboardingStep : 0,
        }));
      }
    } catch {
      /* ignore corrupt demo state */
    }
  }
  if (localStorage.getItem(STORAGE_SETUP) === "1") return [];
  return clone(DEMO_USERS);
}

function passwordFor(user: User): string {
  return passwords.get(user.id) ?? DEMO_PASSWORD;
}

function persistUsers() {
  localStorage.setItem(STORAGE_USERS, JSON.stringify(users));
}

function emptyLibrary(): boolean {
  return localStorage.getItem(STORAGE_EMPTY) === "1";
}

function visibleGames(): GameDetail[] {
  return emptyLibrary() ? [] : games;
}

function currentUser(token: string | null): User {
  if (!token) fail(401, "unauthenticated", "Sign in to continue");
  const match = /^mock\.(\d+)\./.exec(token);
  if (!match) fail(401, "unauthenticated", "Your session expired");
  const id = Number(match[1]);
  const user = users.find((u) => u.id === id);
  if (!user) fail(401, "unauthenticated", "Your session expired");
  if (!user.activated) fail(403, "account_disabled", "This account is not activated");
  return user;
}

function summary(game: GameDetail): GameSummary {
  const {
    id,
    title,
    sortTitle,
    releaseDate,
    coverUrl,
    backgroundUrl,
    rating,
    genres,
    earlyAccess,
    versionCount,
    totalSize,
    state,
    minutesPlayed,
    bookmarked,
    lastPlayedAt,
    maxPlayers,
    kind,
    platform,
    emulatorId,
  } = game;
  return {
    id,
    title,
    sortTitle,
    releaseDate,
    coverUrl,
    backgroundUrl,
    rating,
    genres,
    earlyAccess,
    versionCount,
    totalSize,
    state,
    minutesPlayed,
    bookmarked,
    lastPlayedAt,
    maxPlayers,
    kind,
    platform,
    emulatorId,
  };
}

function filterGames(query: GameListQuery): GameSummary[] {
  const q = query.q?.trim();
  let items = visibleGames().filter((g) => {
    if (q) {
      const score = Math.max(scoreSearch(q, g.title, g.altTitles), scoreSearch(q, g.sortTitle, g.altTitles));
      if (score <= 0) return false;
    }
    if (query.genre && !g.genres.includes(query.genre)) return false;
    if (query.state && g.state !== query.state) return false;
    if (query.bookmarked && !g.bookmarked) return false;
    if (typeof query.earlyAccess === "boolean" && g.earlyAccess !== query.earlyAccess) return false;
    if (query.yearFrom && Number(g.releaseDate?.slice(0, 4) ?? 0) < query.yearFrom) return false;
    if (query.yearTo && Number(g.releaseDate?.slice(0, 4) ?? 0) > query.yearTo) return false;
    if (query.players && (g.maxPlayers ?? 0) < query.players) return false;
    if (query.playtimeMin !== undefined && g.minutesPlayed < query.playtimeMin) return false;
    if (query.playtimeMax !== undefined && g.minutesPlayed > query.playtimeMax) return false;
    if (query.minRating !== undefined && (g.rating ?? 0) < query.minRating) return false;
    if (query.provider && g.provider?.slug !== query.provider) return false;
    if (query.platform && g.platform !== query.platform) return false;
    if (query.kind && (g.kind ?? "game") !== query.kind) return false;
    return true;
  });

  if (q) {
    const normalized = normalizeSearch(q);
    const relevance = (g: GameDetail) => scoreNormalizedFor(normalized, g);
    items = items.sort((a, b) => relevance(b) - relevance(a) || a.sortTitle.localeCompare(b.sortTitle));
    return items.map((game) => {
      const found = bestMatch(q, game);
      return {
        ...summary(game),
        matchedField: found?.field,
        matchedTitle: found?.text,
        matchScore: found?.score,
      };
    });
  }

  const sort = query.sort ?? "title";
  const dir = (query.order ?? (sort === "title" ? "asc" : "desc")) === "asc" ? 1 : -1;
  const value = (g: GameDetail): string | number => {
    switch (sort) {
      case "releaseDate":
        return g.releaseDate ? Date.parse(g.releaseDate) : 0;
      case "rating":
        return g.rating ?? 0;
      case "addedAt":
        return g.id;
      case "lastPlayed":
        return g.lastPlayedAt ? Date.parse(g.lastPlayedAt) : 0;
      case "playtime":
        return g.minutesPlayed;
      default:
        return g.sortTitle;
    }
  };

  items = items.sort((a, b) => {
    const av = value(a);
    const bv = value(b);
    if (typeof av === "string" && typeof bv === "string") return av.localeCompare(bv) * dir;
    return ((av as number) - (bv as number)) * dir;
  });

  return items.map(summary);
}

function scoreNormalizedFor(normalized: string, game: GameDetail): number {
  return Math.max(
    scoreSearch(normalized, game.title, game.altTitles),
    scoreSearch(normalized, game.sortTitle, game.altTitles),
  );
}

function bestMatch(query: string, game: GameDetail): { field: "title" | "sortTitle" | "altTitle"; text: string; score: number } | null {
  const candidates: { field: "title" | "sortTitle" | "altTitle"; text: string }[] = [
    { field: "title", text: game.title },
    ...(game.sortTitle !== game.title ? [{ field: "sortTitle" as const, text: game.sortTitle }] : []),
    ...game.altTitles.map((alias) => ({ field: "altTitle" as const, text: alias })),
  ];
  let best: { field: "title" | "sortTitle" | "altTitle"; text: string; score: number } | null = null;
  for (const candidate of candidates) {
    const score = scoreSearch(query, candidate.text);
    if (score > 0 && (!best || score > best.score + 0.5)) best = { ...candidate, score };
  }
  return best;
}

/* --------------------------------- ticking -------------------------------- */

let started = false;

function startTicker() {
  if (started) return;
  started = true;
  setInterval(() => {
    for (const job of jobs) {
      if (job.status === "downloading" && job.totalBytes) {
        job.downloadedBytes = Math.min(job.totalBytes, job.downloadedBytes + job.speedBps);
        job.updatedAt = nowIso();
        if (job.downloadedBytes >= job.totalBytes) {
          job.status = "verifying";
          job.speedBps = 0;
          job.updatedAt = nowIso();
          setTimeout(() => {
            job.status = "done";
            job.error = null;
            job.updatedAt = nowIso();
          }, 3200);
        }
      }
    }

    if (scan.running) {
      scan.scanned = Math.min(scan.scanned + 9, 18);
      scan.updated = Math.min(scan.updated + 2, 4);
      if (scan.scanned >= 18) {
        scan.running = false;
        scan.finishedAt = nowIso();
        scan.metadataPending = 1;
      }
    }
  }, 1000);
}

startTicker();

/* ------------------------------ demo state ------------------------------- */

const demoUploads = new Map<string, UploadSession>();

/** Demo OIDC settings: enabled so the login page still shows the SSO button. */
const demoOidc: OidcSettings = {
  enabled: true,
  issuer: "https://auth.demo.example/application/o/ludex/",
  clientId: "ludex-demo",
  redirectUrl: null,
  publicBaseUrl: "https://ludex.demo.example",
  scopes: "openid profile email",
  displayName: "Authentik",
  autoCreate: true,
  defaultRole: "user",
  groupsClaim: "groups",
  adminGroups: ["ludex-admins"],
  secretConfigured: true,
};

function demoOidcResponse(settings: OidcSettings): OidcAdminResponse {
  return {
    settings: clone(settings),
    envLockedFields: [],
    status: {
      ok: true,
      issuer: settings.issuer,
      checkedAt: new Date().toISOString(),
      error: null,
    },
    linkedAccounts: users.filter((user) => user.oidcIssuer).length,
  };
}

function demoOidcDiscovery(issuer: string): OidcTestResult {
  const base = issuer.replace(/\/$/, "");
  return {
    ok: true,
    discovery: {
      issuer: base,
      authorizationEndpoint: `${base}/authorize`,
      tokenEndpoint: `${base}/token`,
      jwksUri: `${base}/jwks`,
      idTokenSigningAlgValuesSupported: ["RS256"],
      tokenEndpointAuthMethodsSupported: ["client_secret_basic", "client_secret_post"],
    },
  };
}

/** Demo metadata providers (#28). Tokens are never modelled in the mock. */
let demoProviders: MetadataProvider[] = [
  {
    id: 1,
    name: "ScreenScraper",
    baseUrl: "https://api.screenscraper.example/v1",
    secretConfigured: true,
    priority: 10,
    enabled: true,
    mapping: {},
    createdAt: "2026-10-02T09:12:00Z",
    updatedAt: "2026-10-02T09:12:00Z",
  },
  {
    id: 2,
    name: "GiantBomb",
    baseUrl: "https://www.giantbomb.example/api",
    secretConfigured: false,
    priority: 20,
    enabled: false,
    mapping: { title: "data.name", coverUrl: "data.image.medium_url" },
    createdAt: "2026-10-11T16:40:00Z",
    updatedAt: "2026-10-11T16:40:00Z",
  },
];

/* ------------------------- VirusTotal demo (#224) ------------------------ */

/**
 * Demo switch, like the other `ludex.demo.*` keys. Unset means "mixed": the
 * verdict is derived from the version id, so one library shows every badge.
 */
const STORAGE_VT = "ludex.demo.virustotal";

const DEMO_VT_SCENARIOS = [
  "clean",
  "suspicious",
  "malicious",
  "not_found",
  "unknown",
  "disabled",
  "quota_exceeded",
  "error",
] as const;

type DemoVtScenario = (typeof DEMO_VT_SCENARIOS)[number];

function demoVtScenario(): DemoVtScenario | "mixed" {
  try {
    const value = localStorage.getItem(STORAGE_VT);
    return value && (DEMO_VT_SCENARIOS as readonly string[]).includes(value)
      ? (value as DemoVtScenario)
      : "mixed";
  } catch {
    return "mixed";
  }
}

/** Same engine total VirusTotal reports for a typical archive. */
const DEMO_VT_ENGINES_TOTAL = 72;

const DEMO_VT_ENGINES = [
  "Kaspersky",
  "Microsoft",
  "ESET-NOD32",
  "CrowdStrike Falcon",
  "Google",
  "Fortinet",
  "BitDefenderTheta",
];

const DEMO_VT_RESULTS = [
  "Trojan.Win32.Agent",
  "Wacatac.B!ml",
  "PUA:Win32/Packunwan",
  "Gen:Variant.Tedy",
  "Win32:Evo-gen",
];

/** Demo key state; `null` key = feature disabled, as with no server key. */
let demoVtKey: {
  apiKey: string;
  fingerprint: string;
  addedAt: string;
  lastUsedAt: string | null;
  lastError: string | null;
} | null = {
  apiKey: "demo-virustotal-key-4f2a",
  fingerprint: "...4f2a",
  addedAt: "2026-11-02T08:14:00Z",
  lastUsedAt: null,
  lastError: null,
};

/**
 * Reports produced by "Scan now" / bulk scan; keyed by version id. The scenario
 * is kept with the report so flipping the demo switch shows the new state
 * instead of a stale cached verdict.
 */
const demoVtReports = new Map<number, { scenario: DemoVtScenario; report: ScanReport }>();

function demoSha256(seed: string): string {
  let hash = hashString(seed);
  let out = "";
  for (let index = 0; index < 8; index += 1) {
    hash = (hash * 1103515245 + 12345 + index * 7919) >>> 0;
    out += hash.toString(16).padStart(8, "0");
  }
  return out.slice(0, 64);
}

function demoVtPermalink(sha256: string): string {
  return `https://www.virustotal.com/gui/file/${sha256}`;
}

/** Scenario each version gets: the switch wins, otherwise a stable mix. */
function demoVtScenarioFor(versionId: number): DemoVtScenario {
  const scenario = demoVtScenario();
  if (scenario !== "mixed") return scenario;
  const pick = hashString(`vt-${versionId}`) % 8;
  // One `unknown` in eight keeps the "we could not check" state visible without
  // making a third of the demo library look permanently unscanned.
  return (["clean", "clean", "not_found", "malicious", "suspicious", "clean", "unknown", "not_found"] as const)[pick];
}

function demoVtStats(verdict: DemoVtScenario): VirusTotalStats {
  const empty: VirusTotalStats = { malicious: 0, suspicious: 0, undetected: 0, harmless: 0, timeout: 0, failure: 0 };
  switch (verdict) {
    case "clean":
      return { ...empty, undetected: 5, harmless: DEMO_VT_ENGINES_TOTAL - 5 };
    case "suspicious":
      return { malicious: 0, suspicious: 3, undetected: 9, harmless: 60, timeout: 0, failure: 0 };
    case "malicious":
      return { malicious: 7, suspicious: 2, undetected: 12, harmless: 51, timeout: 0, failure: 0 };
    default:
      return empty;
  }
}

function demoVtReason(verdict: DemoVtScenario): string | null {
  switch (verdict) {
    case "not_found":
      return "VirusTotal has never seen this hash";
    case "unknown":
      return "VirusTotal returned 503 while looking this hash up";
    case "disabled":
      return "No VirusTotal API key is configured";
    case "quota_exceeded":
      return "429 QuotaExceededError: the daily limit is used up";
    case "error":
      return "The lookup timed out after 10 s";
    default:
      return null;
  }
}

function demoVtDetections(verdict: DemoVtScenario): VirusTotalDetection[] {
  const count = verdict === "malicious" ? 7 : verdict === "suspicious" ? 3 : 0;
  return DEMO_VT_ENGINES.slice(0, count).map((engine, index) => ({
    engine,
    category: verdict === "suspicious" ? "suspicious" : "malicious",
    result: DEMO_VT_RESULTS[index % DEMO_VT_RESULTS.length],
    version: "24.1.2",
  }));
}

function demoVtReport(gameId: number, version: GameVersion, fresh = false): ScanReport {
  const scenario = demoVtScenarioFor(version.id);
  const cached = demoVtReports.get(version.id);
  if (cached && cached.scenario === scenario && !fresh) return clone(cached.report);
  const sha256 = demoSha256(version.fileName);
  const checkedAt = fresh
    ? nowIso()
    : new Date(Date.now() - 1000 * 60 * 60 * 26 - (gameId % 7) * 3_600_000).toISOString();
  const known = scenario === "clean" || scenario === "suspicious" || scenario === "malicious";
  const report: ScanReport = {
    versionId: version.id,
    sha256,
    verdict: scenario,
    stats: demoVtStats(scenario),
    checkedAt,
    source: fresh ? "api" : "cache",
    permalink: known ? demoVtPermalink(sha256) : null,
    meaningfulName: known ? version.fileName : null,
    lastAnalysisDate: known ? checkedAt : null,
    detections: demoVtDetections(scenario),
    reason: demoVtReason(scenario),
  };
  demoVtReports.set(version.id, { scenario, report });
  if (fresh && demoVtKey) demoVtKey.lastUsedAt = checkedAt;
  return clone(report);
}

function demoVtIntegration(): VirusTotalIntegration {
  const scenario = demoVtScenario();
  const configured = scenario !== "disabled" && demoVtKey !== null;
  const usedToday = scenario === "quota_exceeded" ? 500 : configured ? 137 : 0;
  return {
    configured,
    source: configured ? "database" : "none",
    fingerprint: configured ? demoVtKey?.fingerprint ?? null : null,
    addedAt: configured ? demoVtKey?.addedAt ?? null : null,
    lastUsedAt: configured ? demoVtKey?.lastUsedAt ?? null : null,
    lastError:
      scenario === "quota_exceeded"
        ? "429 QuotaExceededError: the public API allows 500 lookups per day"
        : scenario === "error"
          ? "503 Service Unavailable from www.virustotal.com"
          : scenario === "unknown"
            ? "401 Wrong API key: check the key in VirusTotal → API key"
            : configured
              ? demoVtKey?.lastError ?? null
              : null,
    quota: {
      dailyLimit: 500,
      usedToday,
      remaining: Math.max(0, 500 - usedToday),
      resetAt: new Date(new Date().setUTCHours(24, 0, 0, 0)).toISOString(),
    },
  };
}

/**
 * Demo policy for the server-side re-check (#239). Kept in memory: the mock
 * has no worker, so `run` simply reports what a pass would have done.
 */
let demoVtRescan: {
  enabled: boolean;
  intervalHours: number;
  includeMalicious: boolean;
  lastRunAt: string | null;
  lastError: string | null;
  scannedLastRun: number;
} = {
  enabled: false,
  intervalHours: 168,
  includeMalicious: false,
  lastRunAt: null,
  lastError: null,
  scannedLastRun: 0,
};

function demoVtRescanStatus(): VirusTotalRescanStatus {
  const remaining = games.reduce((count, game) => count + game.versions.length, 0);
  const nextRunAt =
    demoVtRescan.enabled && demoVtRescan.intervalHours > 0
      ? new Date(Date.now() + demoVtRescan.intervalHours * 3_600_000).toISOString()
      : null;
  return {
    enabled: demoVtRescan.enabled,
    intervalHours: demoVtRescan.intervalHours,
    includeMalicious: demoVtRescan.includeMalicious,
    lastRunAt: demoVtRescan.lastRunAt,
    nextRunAt,
    cursor: null,
    lastError: demoVtRescan.lastError,
    scannedLastRun: demoVtRescan.scannedLastRun,
    remaining,
    due: false,
  };
}

function demoGameForVersion(versionId: number): { game: GameDetail; version: GameVersion } | null {
  for (const game of games) {
    const version = game.versions.find((entry) => entry.id === versionId);
    if (version) return { game, version };
  }
  return null;
}

function demoProviderCandidates(title: string): ProviderCandidate[] {
  return [
    {
      id: "demo-1",
      title,
      description: `Demo metadata for ${title}.`,
      releaseDate: "2020-09-17",
      genres: ["Action"],
      developers: ["Demo Studio"],
      rating: 88,
    },
  ];
}

function requireDemoAdmin(token: string | null): User {
  const user = currentUser(token);
  if (user.role !== "admin") fail(403, "forbidden", "Administrator role required");
  return user;
}

/** Extracted-cache entries published during the demo session (#231). */
let demoCacheEntries: CacheEntryView[] = [];
/** Poll count per version, so the demo extraction walks queued → extracting → ready. */
const demoExtractPolls = new Map<number, number>();

/** Stable 64-character digest for a demo version, shaped like a real SHA-256. */
function demoCacheKey(versionId: number): string {
  return String(versionId).padStart(4, "0").repeat(16).slice(0, 64);
}

/** Demo backup archives (#169); verification state survives a session. */
let demoBackups: BackupEntry[] = [
  {
    name: "ludex-backup-20261111-020000.tar.gz",
    path: "/srv/ludex/data/backups/ludex-backup-20261111-020000.tar.gz",
    size: 184_320_512,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 30).toISOString(),
    kind: "manual",
    verification: {
      state: "verified",
      checkedAt: new Date(Date.now() - 1000 * 60 * 60 * 29).toISOString(),
      message: null,
      games: DEMO_GAMES.length,
      versions: DEMO_GAMES.length,
      users: DEMO_USERS.length,
      saves: 12,
      files: 412,
      bytes: 184_320_512,
      serverVersion: "0.3.2",
    },
  },
];

/* ---------------------------------- api ---------------------------------- */


/* ------------------------------ achievements ----------------------------- */

const ACHIEVEMENT_SEEDS: { key: string; name: string; description: string; points: number; hidden: boolean }[] = [
  { key: "first_steps", name: "First Steps", description: "Finish the opening chapter.", points: 10, hidden: false },
  { key: "steady_hands", name: "Steady Hands", description: "Clear a section without taking damage.", points: 20, hidden: false },
  { key: "archivist", name: "Archivist", description: "Find every collectible in one area.", points: 30, hidden: false },
  { key: "against_the_clock", name: "Against the Clock", description: "Beat the par time for a full run.", points: 40, hidden: false },
  { key: "the_long_way", name: "The Long Way", description: "Take the route nobody recommends.", points: 50, hidden: true },
];

function demoAchievements(game: GameDetail, userId: number): Achievement[] {
  const owned =
    game.state === "completed" ? 4 : game.state === "playing" ? 2 : game.state === "abandoned" ? 1 : 0;
  // Other profiles get a stable but different spread so the showcase is not
  // a copy of the signed-in account.
  const unlockedCount =
    userId === 1 ? owned : Math.min(ACHIEVEMENT_SEEDS.length, (hashString(game.title) + userId) % 6);
  return ACHIEVEMENT_SEEDS.map((seed, index) => {
    const unlocked = index < unlockedCount;
    const secret = seed.hidden && !unlocked;
    return {
      id: game.id * 100 + index + 1,
      gameId: game.id,
      gameTitle: game.title,
      coverUrl: game.coverUrl,
      key: `${seed.key}_${game.id}`,
      name: secret ? "Hidden achievement" : seed.name,
      description: secret ? null : seed.description,
      iconUrl: null,
      points: seed.points,
      hidden: seed.hidden,
      provider: index % 2 === 0 ? "game_files" : "manual",
      unlocked,
      unlockedAt: unlocked
        ? new Date(Date.UTC(2026, index % 10, 3 + index + (game.id % 7), 18, 30)).toISOString()
        : null,
      progress: unlocked ? 1 : 0,
      unlockPercentage: Math.round(((hashString(`${game.title}:${seed.key}`) % 640) / 10) * 10) / 10,
      source: unlocked ? "game_files" : null,
    } satisfies Achievement;
  });
}

function demoUserAchievements(
  userId: number,
  profile: { id: number; username: string; displayName?: string | null; publicProfile?: boolean },
): UserAchievements {
  const achievements = DEMO_GAMES.flatMap((game) => demoAchievements(game, userId))
    .filter((entry) => entry.unlocked)
    .sort((left, right) => (right.unlockedAt ?? "").localeCompare(left.unlockedAt ?? ""));
  return {
    user: {
      id: profile.id,
      username: profile.username,
      displayName: profile.displayName ?? null,
      publicProfile: profile.publicProfile ?? true,
    },
    unlocked: achievements.length,
    unlockedPoints: achievements.reduce((sum, entry) => sum + entry.points, 0),
    games: new Set(achievements.map((entry) => entry.gameId)).size,
    achievements,
  };
}

/**
 * Demo candidates for the manual match dialog (#135): the current record plus
 * an IGDB and a Steam alternative, so the dialog can be reviewed in the demo.
 */
function demoCandidates(game: GameDetail): MetadataCandidate[] {
  const year = game.releaseDate ? Number(game.releaseDate.slice(0, 4)) : null;
  const currentSlug = game.provider?.slug ?? "demo";
  return [
    {
      provider: currentSlug,
      providerName: currentSlug === "demo" ? "Ludex demo" : currentSlug.toUpperCase(),
      providerId: game.provider?.id ?? `demo-${game.id}`,
      providerUrl: game.provider?.url ?? null,
      title: game.title,
      year,
      coverUrl: game.coverUrl,
      summary: game.description,
      developers: game.developers,
      platforms: ["Windows"],
      score: 1000,
      confidence: 1,
      selected: true,
    },
    {
      provider: "igdb",
      providerName: "IGDB",
      providerId: `igdb-${game.id}`,
      providerUrl: `https://www.igdb.com/games/${game.id}`,
      title: game.title,
      year: year ? year - 7 : null,
      coverUrl: game.coverUrl,
      summary: `${game.title} — demo IGDB record used by the web demo build.`,
      developers: game.developers,
      platforms: ["PC (Microsoft Windows)", "PlayStation 5"],
      score: 940,
      confidence: 0.81,
      selected: currentSlug === "igdb" && game.provider?.id === `igdb-${game.id}`,
    },
    {
      provider: "steam",
      providerName: "Steam",
      providerId: String(100_000 + game.id),
      providerUrl: `https://store.steampowered.com/app/${100_000 + game.id}`,
      title: `${game.title} Demo`,
      year,
      coverUrl: game.coverUrl,
      summary: "Steam demo record used by the web demo build.",
      developers: game.developers,
      platforms: ["Windows", "Linux"],
      score: 700,
      confidence: 0.6,
      selected: currentSlug === "steam" && game.provider?.id === String(100_000 + game.id),
    },
  ];
}

let mockServerLocale = "";

/* --------------------------- native port (recomp) ------------------------ */

/**
 * Native-port fixtures for the demo library (#393). The facts mirror the
 * vendored catalog in `crates/ludex-core/data/recomp-catalog.json`; the demo
 * dump of Ocarina of Time carries the build Longshot publishes, the Pokopia
 * dump is one build later than the one Recompia targets.
 *
 * Keyed by title so appending a demo seed cannot point a fixture at the wrong
 * game. Every other demo title answers with an empty list, like the server
 * does for a ROM nobody has catalogued.
 */
const DEMO_RECOMP: Record<string, RecompCandidate[]> = {
  // The empty case: an identified SNES dump with no catalogued port.
  "Chrono Trigger": [],
  "The Legend of Zelda: Ocarina of Time": [
    {
      entry: {
        id: "longshot-oot-switch2",
        title: "The Legend of Zelda: Ocarina of Time (Switch 2)",
        platform: "switch2",
        automation: "cli",
        project: {
          name: "Longshot",
          host: "git.magicbean.dev",
          repo: "MagicBeanDev/Longshot",
          license: "GPL-3.0-or-later",
        },
        match: {
          buildIdPrefix: "e0f3ccfa",
          gameCode: null,
          canonicalSha256: null,
          titleId: "0400486024DEC000",
        },
        toolchain: {
          kind: "builder",
          detect: ["longshot-builder"],
          check: ["longshot-builder", "check", "--game", "{game}"],
          build: ["longshot-builder", "build", "--profile", "{profile}", "--game", "{game}"],
          requirements: ["Vulkan 1.3", "16 GB RAM", "~5 GB free disk", "x86-64-v3 CPU"],
        },
        notes:
          "Static recompilation of the Switch 2 remake, pinned to update v131072 and build id e0f3ccfa; other builds are refused.",
      },
      verdict: "supported",
      reason: "the build id matches the supported e0f3ccfa build",
    },
  ],
  "Pokémon Pokopia": [
    {
      entry: {
        id: "recompia-pokopia-switch2",
        title: "Pokémon Pokopia (Switch 2)",
        platform: "switch2",
        automation: "guide",
        project: {
          name: "Recompia",
          host: "github.com",
          repo: "Dittobyte/Recompia",
          license: "GPL-3.0",
        },
        match: {
          buildIdPrefix: "76a489f3bd3642fa5e18bd83d32c98bacc5f7d0e",
          gameCode: null,
          canonicalSha256: null,
          titleId: "0400A3A01EE4C000",
        },
        toolchain: {
          kind: "launcher",
          detect: [],
          check: [],
          build: [],
          requirements: ["Vulkan", "local build from your own dump", "launcher only (no CLI)"],
        },
        notes:
          "Per-game static recompilation pinned to version 2.0.1a (update 655360). The launcher checks the main NSO build id, the five ExeFS SHA-256 values and the romfs file count/size.",
      },
      verdict: "differentBuild",
      reason:
        "build id 4d1c0a73e5b9f2a6c8d0e2f4a6b8c0d2e4f6a8b0c2d4e6f8a0b2c4d6e8f0a2 does not start with 76a489f3bd3642fa5e18bd83d32c98bacc5f7d0e",
    },
  ],
};

export const mockApi = {
  async setupStatus(): Promise<SetupStatus> {
    await latency();
    return { needsSetup: users.length === 0, serverName: DEMO_SERVER_NAME, version: "0.1.0" };
  },

  async setup(body: { username: string; password: string; serverName?: string }): Promise<AuthResult> {
    await latency();
    if (users.length > 0) fail(409, "setup_complete", "This server already has an administrator");
    if (body.username.trim().length < 3) fail(400, "invalid_username", "Use at least three characters");
    if (body.password.length < 8) fail(400, "weak_password", "Use at least eight characters");
    const user: User = {
      id: 1,
      username: body.username.trim(),
      email: null,
      role: "admin",
      activated: true,
      avatarUrl: null,
      createdAt: nowIso(),
      ageLimit: null,
      source: "local",
      oidcIssuer: null,
      onboardingCompletedAt: null,
      onboardingStep: 0,
      mfaEnabled: false,
      mustChangePassword: false,
      locale: null,
    };
    users = [user];
    persistUsers();
    localStorage.removeItem(STORAGE_SETUP);
    return { token: `mock.${user.id}.${Date.now()}`, user };
  },

  async login(body: { username: string; password: string }): Promise<AuthResult> {
    await latency();
    const user = users.find((u) => u.username.toLowerCase() === body.username.trim().toLowerCase());
    if (!user || body.password !== passwordFor(user)) fail(401, "invalid_credentials", "Invalid username or password");
    if (!user.activated) fail(403, "account_disabled", "This account is not activated");
    return { token: `mock.${user.id}.${Date.now()}`, user };
  },

  async me(token: string | null): Promise<User> {
    await latency();
    return currentUser(token);
  },

  async oidcExchange(code: string): Promise<AuthResult> {
    await latency();
    if (!code) fail(400, "invalid_code", "Missing sign-in code");
    const user = users[0];
    if (!user) fail(409, "setup_required", "This server has no accounts yet");
    if (!user.activated) fail(403, "account_disabled", "This account is not activated");
    return { token: `mock.${user.id}.${Date.now()}`, user };
  },

  /** Desktop handoff (#157): the demo build accepts any well-formed state. */
  async createDesktopHandoff(token: string | null, state: string): Promise<DesktopHandoff> {
    await latency();
    currentUser(token);
    if (!state) fail(400, "invalid_handoff_state", "Missing handoff state");
    return { expiresAt: new Date(Date.now() + 120_000).toISOString() };
  },

  /** Device pairing (M6-B, demo): any well-formed code approves; the claim
      then hands back the demo exchange code. */
  async claimDesktopHandoff(state: string): Promise<{ code: string; expiresAt: string }> {
    await latency();
    if (!state) fail(410, "handoff_unavailable", "This pairing has expired");
    return { code: "mock-device-code", expiresAt: new Date(Date.now() + 60_000).toISOString() };
  },

  async createDevicePairing(): Promise<DevicePairing> {
    await latency();
    return {
      code: "DEMO42",
      state: "mock-device-state-01234567890123456789012",
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
      intervalSeconds: 5,
    };
  },

  async approveDevicePairing(token: string | null, code: string): Promise<DeviceApproval> {
    await latency();
    currentUser(token);
    const normalized = code.trim().toUpperCase();
    if (normalized.length !== 6) fail(410, "device_unavailable", "This code is not valid");
    return { expiresAt: new Date(Date.now() + 300_000).toISOString() };
  },

  async changePassword(token: string | null, body: { currentPassword: string; newPassword: string }): Promise<void> {
    await latency();
    const user = currentUser(token);
    if (body.currentPassword !== passwordFor(user)) fail(400, "invalid_password", "Current password is incorrect");
    if (body.newPassword.length < 8) fail(400, "weak_password", "Use at least eight characters");
    passwords.set(user.id, body.newPassword);
  },

  async updateAccountProfile(token: string | null, body: { locale: string | null }): Promise<User> {
    await latency();
    const user = currentUser(token);
    user.locale = body.locale;
    persistUsers();
    return clone(user);
  },

  async adminServer(token: string | null): Promise<ServerAdminSettings> {
    await latency();
    const user = currentUser(token);
    if (user.role !== "admin") fail(403, "forbidden", "Administrator role required");
    return { serverName: DEMO_SERVER_NAME, defaultLocale: mockServerLocale };
  },

  async saveAdminServer(
    token: string | null,
    body: { defaultLocale: string },
  ): Promise<ServerAdminSettings> {
    await latency();
    const user = currentUser(token);
    if (user.role !== "admin") fail(403, "forbidden", "Administrator role required");
    mockServerLocale = body.defaultLocale;
    return { serverName: DEMO_SERVER_NAME, defaultLocale: mockServerLocale };
  },

  async updateOnboarding(token: string | null, body: { completed?: boolean; step?: number }): Promise<User> {
    await latency();
    const user = currentUser(token);
    if (body.step !== undefined) {
      if (!Number.isInteger(body.step) || body.step < 0 || body.step > 20)
        fail(400, "invalid_onboarding_step", "Onboarding step must be between 0 and 20");
      user.onboardingStep = body.step;
    }
    if (body.completed !== undefined) {
      user.onboardingCompletedAt = body.completed ? nowIso() : null;
    }
    persistUsers();
    return clone(user);
  },

  async listGames(query: GameListQuery): Promise<GameList> {
    await latency();
    const items = filterGames(query);
    const page = query.page ?? 1;
    const limit = query.limit ?? 48;
    const start = (page - 1) * limit;
    return { items: items.slice(start, start + limit), total: items.length, page, limit };
  },

  async suggestGames(query: string, limit = 8): Promise<SuggestResponse> {
    await latency();
    const q = query.trim();
    if (!q) return { query: "", suggestions: [] };
    const scored = visibleGames()
      .map((game) => ({ game, match: bestMatch(q, game) }))
      .filter((entry) => entry.match !== null)
      .sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0) || a.game.sortTitle.localeCompare(b.game.sortTitle))
      .slice(0, limit);
    const suggestions: GameSuggestion[] = scored.map(({ game, match }) => ({
      id: game.id,
      title: game.title,
      year: game.releaseDate ? Number(game.releaseDate.slice(0, 4)) : null,
      coverUrl: game.coverUrl,
      matchedField: match?.field ?? "title",
      matchedTitle: match?.text ?? game.title,
      score: match?.score ?? 0,
    }));
    return { query: q, suggestions };
  },

  async getGame(id: number): Promise<GameDetail> {
    await latency();
    const game = visibleGames().find((g) => g.id === id);
    if (!game) fail(404, "game_not_found", "That game is not in the library");
    return clone(game);
  },

  async gameRecomp(id: number): Promise<RecompCandidatesResponse> {
    await latency();
    const game = games.find((g) => g.id === id);
    if (!game) fail(404, "game_not_found", "That game is not in the library");
    // Mirrors the server: a non-ROM game never answers with candidates.
    const candidates = game.kind === "rom" ? DEMO_RECOMP[game.title] ?? [] : [];
    return clone({ candidates });
  },

  async randomGame(query: GameListQuery): Promise<GameSummary> {
    await latency();
    const items = filterGames(query);
    if (!items.length) fail(404, "library_empty", "No games match those filters");
    return items[Math.floor(Math.random() * items.length)];
  },

  async patchGame(token: string | null, id: number, patch: GamePatch): Promise<GameDetail> {
    await latency();
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    const game = games.find((g) => g.id === id);
    if (!game) fail(404, "game_not_found", "That game is not in the library");
    const { players, launch, ...rest } = patch;
    Object.assign(game, rest);
    if (players !== undefined) game.maxPlayers = players;
    if (launch) game.launch = { ...game.launch, ...launch };
    if (patch.title) game.sortTitle = patch.title.toLowerCase();
    // #135: remember hand edits so a later provider match can preserve them.
    const marked = manualFields.get(id) ?? new Set<string>();
    const tracked: Array<[keyof GamePatch, string]> = [
      ["title", "title"],
      ["releaseDate", "releaseDate"],
      ["description", "description"],
      ["genres", "genres"],
      ["developers", "developers"],
      ["publishers", "publishers"],
      ["rating", "rating"],
      ["ageRating", "ageRating"],
      ["altTitles", "altTitles"],
      ["players", "players"],
    ];
    for (const [key, field] of tracked) {
      if (patch[key] !== undefined) marked.add(field);
    }
    if (marked.size) manualFields.set(id, marked);
    return clone(game);
  },

  async refreshMetadata(token: string | null, id: number): Promise<{ queued: true }> {
    await latency();
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    if (!games.some((g) => g.id === id)) fail(404, "game_not_found", "That game is not in the library");
    return { queued: true };
  },

  /** Every version, including missing rows (demo rows never go missing). */
  async gameVersions(token: string | null, id: number): Promise<GameVersionsResponse> {
    await latency();
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    const game = games.find((g) => g.id === id);
    if (!game) fail(404, "game_not_found", "That game is not in the library");
    return {
      gameId: id,
      defaultVersionId: game.defaultVersionId ?? game.versions[0]?.id ?? null,
      versions: game.versions.map((version) => ({
        ...clone(version),
        indexedAt: version.updatedAt ?? version.releaseDate,
        missing: false,
        rootUnavailable: false,
      })),
    };
  },

  async setDefaultGameVersion(
    token: string | null,
    id: number,
    versionId: number,
  ): Promise<GameVersionsResponse> {
    await latency();
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    const game = games.find((g) => g.id === id);
    if (!game) fail(404, "game_not_found", "That game is not in the library");
    if (!game.versions.some((version) => version.id === versionId)) {
      fail(404, "version_not_found", "Game version not found");
    }
    game.defaultVersionId = versionId;
    return this.gameVersions(token, id);
  },

  async deleteGame(
    token: string | null,
    id: number,
    mode: "library" | "archives",
  ): Promise<DeleteGameResponse> {
    await latency();
    const user = currentUser(token);
    if (mode === "archives" && user.role !== "admin") fail(403, "forbidden", "Administrator role required");
    if (mode === "library" && user.role === "user") fail(403, "forbidden", "Editor role required");
    const game = games.find((g) => g.id === id);
    if (!game) fail(404, "game_not_found", "That game is not in the library");
    const versions = game.versions.length + (game.missingVersions?.length ?? 0);
    games = games.filter((g) => g.id !== id);
    return {
      gameId: id,
      mode,
      versions,
      missingVersions: game.missingVersions?.length ?? 0,
      deletedFiles: mode === "archives" ? versions : 0,
      freedBytes: mode === "archives" ? game.totalSize : 0,
      keptFiles: mode === "library" ? versions : 0,
    };
  },

  async adminGames(token: string | null, query: AdminGamesQuery = {}): Promise<AdminGamesResponse> {
    await latency();
    const user = currentUser(token);
    if (user.role !== "admin") fail(403, "forbidden", "Administrator role required");
    const q = query.q?.trim().toLowerCase() ?? "";
    const rows = games
      .filter((game) => !q || game.title.toLowerCase().includes(q))
      .map<AdminGameRow>((game) => ({
        id: game.id,
        title: game.title,
        releaseDate: game.releaseDate,
        kind: game.kind === "rom" ? "rom" : "game",
        platform: game.platform ?? null,
        providerSlug: game.provider?.slug ?? null,
        coverUrl: game.coverUrl,
        createdAt: game.releaseDate ?? new Date().toISOString(),
        updatedAt: game.releaseDate ?? new Date().toISOString(),
        defaultVersionId: game.defaultVersionId,
        availableVersionCount: game.versions.length,
        missingVersionCount: game.missingVersions?.length ?? 0,
        status: game.versions.length > 0 ? "available" : "missing",
        totalSize: game.totalSize,
        installedReports: 0,
        lastInstalledAt: null,
      }));
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const start = (page - 1) * limit;
    return {
      items: rows.slice(start, start + limit),
      total: rows.length,
      page,
      limit,
      counts: {
        available: rows.filter((row) => row.status === "available").length,
        partiallyMissing: rows.filter((row) => row.status === "partially_missing").length,
        missing: rows.filter((row) => row.status === "missing").length,
        total: rows.length,
      },
    };
  },

  async bulkAdminGames(token: string | null, body: AdminBulkRequest): Promise<AdminBulkResponse> {
    await latency();
    const user = currentUser(token);
    if (user.role !== "admin") fail(403, "forbidden", "Administrator role required");
    const selected = games.filter((game) => body.ids.includes(game.id));
    if (body.dryRun) {
      const items = selected.map((game) => ({
        gameId: game.id,
        title: game.title,
        versions: game.versions.length,
        availableVersionCount: game.versions.length,
        missingVersionCount: 0,
        files: game.versions.length,
        bytes: game.totalSize,
        paths: game.versions.map((version) => version.fileName),
      }));
      return {
        action: body.action,
        dryRun: true,
        preview: {
          items,
          games: items.length,
          files: items.reduce((sum, item) => sum + item.files, 0),
          bytes: items.reduce((sum, item) => sum + item.bytes, 0),
        },
        jobId: null,
        results: [],
        totals: { games: items.length, succeeded: 0, failed: 0, files: 0, bytes: 0 },
      };
    }
    const results = selected.map((game) => ({
      gameId: game.id,
      ok: true,
      code: null,
      message: null,
      deletedFiles: body.action === "delete_archives" ? game.versions.length : 0,
      deletedVersions: game.versions.length,
      freedBytes: body.action === "delete_archives" ? game.totalSize : 0,
    }));
    if (body.action !== "refresh_metadata") {
      games = games.filter((game) => !body.ids.includes(game.id));
    }
    return {
      action: body.action,
      dryRun: false,
      preview: null,
      jobId: null,
      results,
      totals: {
        games: results.length,
        succeeded: results.length,
        failed: 0,
        files: results.reduce((sum, item) => sum + item.deletedFiles, 0),
        bytes: results.reduce((sum, item) => sum + item.freedBytes, 0),
      },
    };
  },

  async adminGamesJob(token: string | null, id: string): Promise<AdminBulkJob> {
    await latency();
    const user = currentUser(token);
    if (user.role !== "admin") fail(403, "forbidden", "Administrator role required");
    return {
      id,
      action: "delete_archives",
      status: "completed",
      total: 0,
      done: 0,
      succeeded: 0,
      failed: 0,
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      results: [],
    };
  },

  async deleteGameVersion(
    token: string | null,
    id: number,
    versionId: number,
  ): Promise<DeleteVersionResponse> {
    await latency();
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    const game = games.find((g) => g.id === id);
    if (!game) fail(404, "game_not_found", "That game is not in the library");
    const version = game.versions.find((entry) => entry.id === versionId);
    if (!version) fail(404, "version_not_found", "Game version not found");
    if (game.versions.length <= 1) fail(409, "last_version", "This is the last available version; Ludex never deletes it");
    game.versions = game.versions.filter((entry) => entry.id !== versionId);
    game.versionCount = game.versions.length;
    game.totalSize = game.versions.reduce((sum, entry) => sum + entry.size, 0);
    if (game.defaultVersionId === versionId) {
      game.defaultVersionId = game.versions[0]?.id ?? null;
    }
    return { versionId, freedBytes: version.size, defaultVersionId: game.defaultVersionId };
  },

  /** Manual metadata match (#135): demo candidates derived from the game. */
  async metadataCandidates(
    token: string | null,
    id: number,
    params: { q?: string; provider?: string; year?: number },
  ): Promise<MetadataCandidates> {
    await latency();
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    const game = visibleGames().find((g) => g.id === id);
    if (!game) fail(404, "game_not_found", "That game is not in the library");
    const query = (params.q ?? game.title).trim();
    if (!query) fail(400, "invalid_query", "The search query is required");
    const all = demoCandidates(game);
    const candidates = all
      .filter((candidate) => !params.provider || candidate.provider === params.provider)
      .sort((a, b) => b.score - a.score);
    const providers = [...new Set(all.map((candidate) => candidate.provider))].map((slug) => ({
      slug,
      name: all.find((candidate) => candidate.provider === slug)?.providerName ?? slug,
      ok: true,
      error: null,
      candidates: all.filter((candidate) => candidate.provider === slug).length,
      elapsedMs: 42,
    }));
    return {
      query,
      gameId: id,
      manualFields: [...(manualFields.get(id) ?? [])],
      candidates,
      providers,
    };
  },

  async applyMetadata(token: string | null, id: number, body: MetadataApplyInput): Promise<GameDetail> {
    await latency();
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    const game = games.find((g) => g.id === id);
    if (!game) fail(404, "game_not_found", "That game is not in the library");
    const candidate = demoCandidates(game).find(
      (entry) => entry.provider === body.provider && entry.providerId === body.providerId,
    );
    if (!candidate) fail(404, "metadata_candidate_not_found", "The provider no longer returns this record");
    const marked = manualFields.get(id);
    const keep = (field: string) => !body.replaceManual && (marked?.has(field) ?? false);
    if (!keep("title")) {
      game.title = candidate.title;
      game.sortTitle = candidate.title.toLowerCase();
    }
    if (!keep("releaseDate") && candidate.year) game.releaseDate = `${candidate.year}-01-01T00:00:00Z`;
    if (!keep("description")) game.description = candidate.summary;
    if (!keep("developers")) game.developers = candidate.developers;
    game.coverUrl = candidate.coverUrl ?? game.coverUrl;
    game.provider = { slug: candidate.provider, id: candidate.providerId, url: candidate.providerUrl };
    if (body.replaceManual) manualFields.delete(id);
    return clone(game);
  },

  async setProgress(token: string | null, id: number, state: ProgressState) {
    await latency();
    const user = currentUser(token);
    const game = games.find((g) => g.id === id);
    if (!game) fail(404, "game_not_found", "That game is not in the library");
    const existed = game.state !== "unplayed" || game.minutesPlayed > 0 || Boolean(game.lastPlayedAt);
    game.state = state;
    if (state === "playing" && !game.lastPlayedAt) game.lastPlayedAt = nowIso();
    if (!existed) recordActivity(user, "game_added", { gameId: id });
    if (state === "playing") recordActivity(user, "game_played", { gameId: id, dedupeMinutes: 30 });
    if (state === "completed") recordActivity(user, "game_completed", { gameId: id, dedupeMinutes: 60 });
    return { state: game.state, minutesPlayed: game.minutesPlayed, lastPlayedAt: game.lastPlayedAt };
  },

  async addPlaytime(token: string | null, id: number, minutes: number) {
    await latency();
    const user = currentUser(token);
    const game = games.find((g) => g.id === id);
    if (!game) fail(404, "game_not_found", "That game is not in the library");
    const existed = game.state !== "unplayed" || game.minutesPlayed > 0 || Boolean(game.lastPlayedAt);
    game.minutesPlayed += Math.max(0, Math.round(minutes));
    game.lastPlayedAt = nowIso();
    if (game.state === "unplayed" || game.state === "planToPlay") game.state = "playing";
    if (!existed) recordActivity(user, "game_added", { gameId: id });
    recordActivity(user, "game_played", { gameId: id, metadata: { minutes }, dedupeMinutes: 30 });
    return { state: game.state, minutesPlayed: game.minutesPlayed, lastPlayedAt: game.lastPlayedAt };
  },

  async setBookmark(token: string | null, id: number, bookmarked: boolean) {
    await latency();
    currentUser(token);
    const game = games.find((g) => g.id === id);
    if (!game) fail(404, "game_not_found", "That game is not in the library");
    game.bookmarked = bookmarked;
    return { bookmarked };
  },

  async stats(token: string | null): Promise<LibraryStats> {
    await latency();
    currentUser(token);
    const list = visibleGames();
    const byState: Record<ProgressState, number> = {
      unplayed: 0,
      playing: 0,
      completed: 0,
      abandoned: 0,
      onHold: 0,
      planToPlay: 0,
    };
    for (const g of list) byState[g.state] += 1;
    return {
      games: list.length,
      versions: list.reduce((n, g) => n + g.versions.length, 0),
      totalBytes: list.reduce((n, g) => n + g.totalSize, 0),
      users: users.length,
      byState,
    };
  },

  async listUsers(token: string | null): Promise<User[]> {
    await latency();
    const user = currentUser(token);
    if (user.role !== "admin") fail(403, "forbidden", "Admin role required");
    return clone(users);
  },

  async createUser(
    token: string | null,
    body: { username: string; password: string; email?: string | null; role: Role },
  ): Promise<User> {
    await latency();
    const me = currentUser(token);
    if (me.role !== "admin") fail(403, "forbidden", "Admin role required");
    if (users.some((u) => u.username.toLowerCase() === body.username.toLowerCase()))
      fail(409, "username_taken", "That username is already in use");
    if (body.password.length < 8) fail(400, "weak_password", "Use at least eight characters");
    const user: User = {
      id: Math.max(0, ...users.map((u) => u.id)) + 1,
      username: body.username.trim(),
      email: body.email?.trim() || null,
      role: body.role,
      activated: true,
      avatarUrl: null,
      createdAt: nowIso(),
      ageLimit: null,
      source: "local",
      oidcIssuer: null,
      onboardingCompletedAt: null,
      onboardingStep: 0,
      mfaEnabled: false,
      mustChangePassword: false,
      locale: null,
    };
    users = [...users, user];
    persistUsers();
    return clone(user);
  },

  async updateUser(
    token: string | null,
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
    await latency();
    const me = currentUser(token);
    if (me.role !== "admin") fail(403, "forbidden", "Admin role required");
    const user = users.find((u) => u.id === id);
    if (!user) fail(404, "user_not_found", "That user does not exist");

    const nextUsername = patch.username?.trim();
    const usernameChanged = nextUsername !== undefined && nextUsername !== user.username;
    const nextEmail = patch.email === undefined ? undefined : patch.email?.trim() || null;
    const emailChanged = nextEmail !== undefined && nextEmail !== user.email;
    if (user.source === "oidc" && (usernameChanged || emailChanged || patch.password !== undefined))
      fail(
        409,
        "managed_by_idp",
        `This account is managed by ${user.oidcIssuer ?? "your identity provider"}; edit it in the identity provider`,
      );
    if (patch.username !== undefined) {
      if (!nextUsername || nextUsername.length < 3) fail(400, "invalid_username", "Use at least three characters");
      if (users.some((u) => u.id !== id && u.username.toLowerCase() === nextUsername.toLowerCase()))
        fail(409, "username_taken", "That username is already in use");
    }
    if (patch.password !== undefined && patch.password.length < 8)
      fail(400, "invalid_password", "Use at least eight characters");
    if (patch.role && patch.role !== "admin" && user.role === "admin" && users.filter((u) => u.role === "admin").length === 1)
      fail(409, "last_admin", "Keep at least one administrator");
    if (patch.activated === false && user.id === me.id) fail(409, "self_deactivate", "You cannot deactivate yourself");

    if (nextUsername !== undefined) user.username = nextUsername;
    if (nextEmail !== undefined) user.email = nextEmail;
    if (patch.password !== undefined) passwords.set(user.id, patch.password);
    if (patch.role) user.role = patch.role;
    if (patch.activated !== undefined) user.activated = patch.activated;
    if (patch.ageLimit !== undefined && patch.ageLimit !== null) {
      if (!Number.isInteger(patch.ageLimit) || patch.ageLimit < 0 || patch.ageLimit > 21)
        fail(400, "invalid_age_limit", "The age limit must be between 0 and 21");
    }
    if (patch.ageLimit !== undefined) user.ageLimit = patch.ageLimit;
    persistUsers();
    return clone(user);
  },

  async deleteUser(token: string | null, id: number): Promise<void> {
    await latency();
    const me = currentUser(token);
    if (me.role !== "admin") fail(403, "forbidden", "Admin role required");
    if (id === me.id) fail(409, "self_delete", "You cannot delete your own account");
    const target = users.find((u) => u.id === id);
    if (!target) fail(404, "user_not_found", "That user does not exist");
    if (target.role === "admin" && users.filter((u) => u.role === "admin").length === 1)
      fail(409, "last_admin", "Keep at least one administrator");
    users = users.filter((u) => u.id !== id);
    persistUsers();
  },

  async scanStatus(token: string | null): Promise<ScanStatus> {
    await latency();
    currentUser(token);
    return { ...scan, errors: [...scan.errors] };
  },

  async startScan(token: string | null): Promise<{ started: boolean }> {
    await latency();
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    if (!scan.running) {
      scan = {
        running: true,
        startedAt: nowIso(),
        finishedAt: null,
        scanned: 0,
        added: 0,
        updated: 0,
        removed: 0,
        metadataPending: 0,
        errors: [],
      };
    }
    return { started: true };
  },

  async libraryHealth(
    token: string | null,
    params?: { severity?: string; category?: string; limit?: number; offset?: number },
  ): Promise<LibraryHealthResponse> {
    await latency();
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    const all = demoHealthFindings();
    const filtered = all.filter(
      (finding) =>
        (!params?.severity || finding.severity === params.severity) &&
        (!params?.category || finding.category === params.category),
    );
    const offset = params?.offset ?? 0;
    const limit = params?.limit ?? 200;
    return {
      report: libraryHealthReport,
      findings: filtered.slice(offset, offset + limit),
      findingsTotal: filtered.length,
    };
  },

  async startLibraryHealth(token: string | null): Promise<LibraryHealthStartResponse> {
    await latency();
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    libraryHealthReport = buildDemoHealthReport();
    return { reportId: libraryHealthReport.id, status: "completed" };
  },

  async libraryHealthAction(token: string | null, body: LibraryHealthActionInput): Promise<LibraryHealthActionResult> {
    await latency();
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    const destructive = ["remove_version", "remove_orphan_game", "media_gc_apply"].includes(body.action);
    if (destructive && user.role !== "admin") fail(403, "forbidden", "Administrator role required");
    if (destructive && !body.confirm) fail(400, "confirmation_required", "This action needs an explicit confirmation");
    if (body.action === "media_gc_dry_run" || body.action === "media_gc_apply") {
      return {
        action: body.action,
        applied: 1,
        skipped: 0,
        errors: [],
        mediaGc: {
          dryRun: body.action === "media_gc_dry_run",
          scanned: 12,
          referenced: 10,
          orphanFiles: 1,
          orphanBytes: 184_320,
          deletedFiles: body.action === "media_gc_apply" ? 1 : 0,
          deletedBytes: body.action === "media_gc_apply" ? 184_320 : 0,
          candidates: ["legacy-cover.jpg"],
        },
        reportQueued: body.action === "media_gc_apply",
      };
    }
    return {
      action: body.action,
      applied: body.findingIds?.length ?? 1,
      skipped: 0,
      errors: [],
      reportQueued: true,
    };
  },

  async folders(token: string | null) {
    await latency();
    const user = currentUser(token);
    if (user.role !== "admin") fail(403, "forbidden", "Admin role required");
    return { gamesDir: "/srv/ludex/games", mediaDir: "/srv/ludex/media", dataDir: "/srv/ludex/data" };
  },

  /* Remote installs (#167). The demo seeds two rows so the mobile screen can
     be reviewed without a paired desktop; a real desktop claims and reports
     them through the server. */
  async listRemoteInstalls(
    token: string | null,
    options: { status?: string; limit?: number } = {},
  ): Promise<RemoteInstall[]> {
    await latency();
    currentUser(token);
    const statuses = (options.status ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    const rows = remoteInstalls.filter(
      (row) => statuses.length === 0 || statuses.includes(row.status),
    );
    return clone(rows.slice(0, options.limit ?? 100));
  },

  async createRemoteInstall(
    token: string | null,
    body: {
      gameId: number;
      versionId?: number | null;
      device?: string | null;
      targetDeviceId?: string | null;
    },
  ): Promise<RemoteInstall> {
    await latency();
    const user = currentUser(token);
    const game = games.find((entry) => entry.id === body.gameId);
    if (!game) fail(404, "game_not_found", "Game not found");
    const target = body.targetDeviceId
      ? demoDevices.find((entry) => entry.id === body.targetDeviceId && entry.revokedAt === null)
      : undefined;
    if (body.targetDeviceId && !target) fail(404, "device_not_found", "Device not found");
    const existing = remoteInstalls.find((row) => row.gameId === body.gameId);
    if (existing && existing.status !== "failed" && existing.status !== "cancelled") {
      return clone(existing);
    }
    const version = game.versions.find((entry) => entry.id === body.versionId) ?? game.versions[0];
    const now = nowIso();
    const row: RemoteInstall = {
      id: existing?.id ?? `ri_${Math.random().toString(16).slice(2, 10)}`,
      gameId: body.gameId,
      gameTitle: game.title,
      coverUrl: game.coverUrl,
      versionId: version?.id ?? null,
      version: version?.version ?? null,
      sizeBytes: version?.size ?? null,
      device: body.device?.trim() || `${user.username}'s phone`,
      targetDeviceId: target?.id ?? null,
      targetDeviceName: target?.name ?? null,
      claimedByDeviceId: null,
      status: "queued",
      progress: 0,
      message: null,
      requestedAt: now,
      updatedAt: now,
      claimedAt: null,
      completedAt: null,
    };
    remoteInstalls = [row, ...remoteInstalls.filter((entry) => entry.gameId !== body.gameId)];
    return clone(row);
  },

  async cancelRemoteInstall(token: string | null, id: string): Promise<void> {
    await latency();
    currentUser(token);
    const row = remoteInstalls.find((entry) => entry.id === id);
    if (!row) fail(404, "remote_install_not_found", "Remote install not found");
    if (row.status === "queued" || row.status === "claimed" || row.status === "downloading") {
      row.status = "cancelled";
      row.progress = 0;
      row.updatedAt = nowIso();
      row.completedAt = nowIso();
    } else {
      remoteInstalls = remoteInstalls.filter((entry) => entry.id !== id);
    }
  },

  /* Device registry (#184). Demo mode exposes one synthetic PC. */
  async listDevices(token: string | null): Promise<Device[]> {
    await latency();
    currentUser(token);
    return clone(demoDevices.filter((device) => device.revokedAt === null));
  },

  async revokeDevice(token: string | null, id: string): Promise<void> {
    await latency();
    currentUser(token);
    const device = demoDevices.find((entry) => entry.id === id);
    if (!device) fail(404, "device_not_found", "Device not found");
    device.revokedAt = nowIso();
    device.online = false;
  },

  async listJobs(token: string | null): Promise<IngestJob[]> {
    await latency();
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    return clone(jobs).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  },

  async createJob(token: string | null, body: { url: string; title?: string }): Promise<IngestJob> {
    await latency();
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    if (!/^https?:\/\//i.test(body.url)) fail(400, "invalid_url", "Use an http or https URL");
    const fileName = decodeURIComponent(body.url.split("/").pop() ?? "archive.zip").replace(/[?&].*$/, "");
    const total = Math.round((6 + Math.random() * 40) * GB);
    const job: IngestJob = {
      id: `job_${Math.random().toString(16).slice(2, 8)}`,
      title: body.title?.trim() || fileName.replace(/\.(zip|rar|7z|exe)$/i, ""),
      url: body.url,
      status: "downloading",
      fileName,
      downloadedBytes: 0,
      totalBytes: total,
      speedBps: Math.round((38 + Math.random() * 40) * MB),
      attempt: 1,
      error: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    jobs = [job, ...jobs];
    return clone(job);
  },

  async getJob(token: string | null, id: string): Promise<IngestJob> {
    await latency();
    currentUser(token);
    const job = jobs.find((j) => j.id === id);
    if (!job) fail(404, "job_not_found", "That download no longer exists");
    return clone(job);
  },

  async cancelJob(token: string | null, id: string): Promise<void> {
    await latency();
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    const job = jobs.find((j) => j.id === id);
    if (!job) fail(404, "job_not_found", "That download no longer exists");
    if (job.status === "done") fail(409, "job_finished", "This download already finished");
    job.status = "cancelled";
    job.speedBps = 0;
    job.updatedAt = nowIso();
  },

  async retryJob(token: string | null, id: string): Promise<IngestJob> {
    await latency();
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    const job = jobs.find((j) => j.id === id);
    if (!job) fail(404, "job_not_found", "That download no longer exists");
    if (job.status === "done" || job.status === "downloading")
      fail(409, "job_running", "This download is already running");
    job.status = "downloading";
    job.attempt += 1;
    job.error = null;
    job.speedBps = Math.round((42 + Math.random() * 30) * MB);
    job.updatedAt = nowIso();
    return clone(job);
  },

  async replaceJobUrl(token: string | null, id: string, url: string): Promise<IngestJob> {
    await latency();
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    if (!/^https?:\/\//i.test(url)) fail(400, "invalid_url", "Use an http or https URL");
    const job = jobs.find((j) => j.id === id);
    if (!job) fail(404, "job_not_found", "That download no longer exists");
    job.url = url;
    if (job.status === "error" || job.status === "cancelled") {
      job.status = "downloading";
      job.attempt += 1;
      job.error = null;
      job.speedBps = 46 * MB;
    }
    job.updatedAt = nowIso();
    return clone(job);
  },

  async listFiles(token: string | null): Promise<LibraryFile[]> {
    await latency();
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    const files: LibraryFile[] = visibleGames()
      .flatMap((g) => g.versions)
      .map((v, i) => ({
        name: v.fileName,
        size: v.size,
        partial: false,
        modifiedAt: new Date(Date.now() - (i + 1) * 1000 * 60 * 60 * 19).toISOString(),
      }));
    const active = jobs.find((j) => j.status === "downloading");
    if (active?.fileName) {
      files.unshift({
        name: `${active.fileName}.part`,
        size: active.downloadedBytes,
        partial: true,
        modifiedAt: active.updatedAt,
      });
    }
    return files;
  },

  async deleteFile(token: string | null, name: string): Promise<void> {
    await latency();
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    if (!name) fail(400, "invalid_name", "Missing file name");
  },

  async verifyFile(token: string | null, name: string): Promise<{ ok: boolean; log: string }> {
    await sleep(700);
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    verify = {
      name,
      ok: true,
      log: `Testing ${name}\nHeader OK (zip, 1 volume)\nCentral directory OK\nCRC check OK — 0 errors\nArchive is intact.`,
    };
    return { ok: verify.ok, log: verify.log };
  },

  async ingestStats(token: string | null): Promise<IngestStats> {
    await latency();
    currentUser(token);
    const libraryBytes = visibleGames().reduce((n, g) => n + g.totalSize, 0);
    return {
      gamesDir: "/srv/ludex/games",
      diskTotal: 4 * 1024 * GB,
      diskFree: 1.62 * 1024 * GB,
      libraryBytes,
      gameCount: visibleGames().length,
      activeJobs: jobs.filter((j) => j.status === "downloading" || j.status === "queued").length,
    };
  },

  async listSaves(token: string | null, gameId: number): Promise<SaveSnapshot[]> {
    await latency();
    currentUser(token);
    return clone(
      globalSaveRows(saves)
        .filter((save) => save.gameId === gameId)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id),
    );
  },

  async uploadSave(token: string | null, gameId: number, file: File, label?: string): Promise<SaveSnapshot> {
    await latency();
    currentUser(token);
    if (!file) fail(400, "missing_file", "Choose a save archive first");
    if (file.size > 2 * 1024 ** 3) fail(413, "file_too_large", "Saves are limited to 2 GiB");
    const snapshot: SaveSnapshot = {
      id: nextSaveId++,
      gameId,
      versionId: null,
      label: label?.trim() || file.name.replace(/\.zip$/i, ""),
      fileName: file.name,
      size: file.size,
      sha256: demoHash(`${file.name}:${file.size}`),
      createdAt: nowIso(),
      source: "manual",
      deviceId: null,
      pinned: false,
    };
    saves = [snapshot, ...saves];
    return clone(snapshot);
  },

  async deleteSave(token: string | null, id: number): Promise<void> {
    await latency();
    currentUser(token);
    saves = saves.filter((save) => save.id !== id);
  },

  async downloadSave(token: string | null, id: number): Promise<void> {
    await latency();
    currentUser(token);
    if (!saves.some((save) => save.id === id)) fail(404, "save_not_found", "That save no longer exists");
  },

  async listGlobalSaves(token: string | null, query: GlobalSavesQuery = {}): Promise<GlobalSavePage> {
    await latency();
    currentUser(token);
    const needle = query.q?.trim().toLowerCase() ?? "";
    const rows = globalSaveRows(saves).filter((row) => {
      if (query.gameId !== null && query.gameId !== undefined && row.gameId !== query.gameId) return false;
      if (needle && !`${row.gameTitle} ${row.label} ${row.fileName}`.toLowerCase().includes(needle)) {
        return false;
      }
      if (query.source && row.source !== query.source) return false;
      if (query.pinned !== null && query.pinned !== undefined && row.pinned !== query.pinned) return false;
      if (query.primary !== null && query.primary !== undefined && row.isPrimary !== query.primary) return false;
      if (query.conflict === "open" && row.openConflictId === null) return false;
      if (query.conflict === "none" && row.openConflictId !== null) return false;
      return true;
    });
    const sort = query.sort ?? "created_desc";
    rows.sort((a, b) => {
      if (sort === "size_desc") return b.size - a.size || b.id - a.id;
      if (sort === "created_asc") return Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id - b.id;
      return Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id;
    });
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 100);
    const parsed = query.cursor ? Number(query.cursor) : 0;
    const start = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
    const items = rows.slice(start, start + limit);
    const nextCursor = start + limit < rows.length ? String(start + limit) : null;
    return clone({ items, nextCursor });
  },

  async promoteSave(token: string | null, id: number, deviceId?: string | null): Promise<PromoteSaveResponse> {
    await latency();
    currentUser(token);
    const save = saves.find((row) => row.id === id);
    if (!save) fail(404, "save_not_found", "That save no longer exists");
    if (deviceId && deviceId.length > 100) fail(400, "invalid_device_id", "That device id is too long");
    demoPrimary = { ...demoPrimary, [save.gameId]: save.id };
    saves = saves.map((row) => (row.id === id ? { ...row, pinned: true } : row));
    return clone({ gameId: save.gameId, snapshotId: save.id, promotedAt: nowIso() });
  },

  async unpromoteSave(token: string | null, id: number): Promise<void> {
    await latency();
    currentUser(token);
    const save = saves.find((row) => row.id === id);
    if (!save) fail(404, "save_not_found", "That save no longer exists");
    const next = { ...demoPrimary };
    delete next[save.gameId];
    demoPrimary = next;
  },

  async deleteSaves(token: string | null, ids: number[]): Promise<SaveDeleteReport> {
    await latency();
    currentUser(token);
    if (ids.length > 100) fail(400, "too_many_ids", "At most 100 snapshots can be deleted at once");
    const deleted: number[] = [];
    const missing: number[] = [];
    const blocked: number[] = [];
    for (const id of [...new Set(ids)]) {
      const save = saves.find((row) => row.id === id);
      if (!save) {
        missing.push(id);
        continue;
      }
      if (demoOpenConflicts[id] !== undefined) {
        blocked.push(id);
        continue;
      }
      saves = saves.filter((row) => row.id !== id);
      if (demoPrimary[save.gameId] === id) {
        const next = { ...demoPrimary };
        delete next[save.gameId];
        demoPrimary = next;
      }
      const conflicts = { ...demoOpenConflicts };
      delete conflicts[id];
      demoOpenConflicts = conflicts;
      deleted.push(id);
    }
    return clone({ deleted, missing, blocked });
  },

  async archiveSaves(token: string | null, ids: number[]): Promise<void> {
    await latency();
    currentUser(token);
    if (ids.length === 0) fail(400, "missing_ids", "Choose at least one save");
    if (ids.length > 50) fail(400, "too_many_ids", "At most 50 snapshots per archive");
    for (const id of ids) {
      if (!saves.some((row) => row.id === id)) fail(404, "save_not_found", "That save no longer exists");
    }
  },

  async listNews(): Promise<NewsPost[]> {
    await latency();
    return clone(news).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  },

  async createNews(token: string | null, body: { title: string; body: string }): Promise<NewsPost> {
    await latency();
    const user = currentUser(token);
    if (user.role !== "admin") fail(403, "forbidden", "Admin role required");
    if (!body.title.trim()) fail(400, "invalid_title", "Give the post a title");
    const post: NewsPost = {
      id: Math.max(0, ...news.map((n) => n.id)) + 1,
      title: body.title.trim(),
      body: body.body,
      author: user.username,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    news = [post, ...news];
    return clone(post);
  },

  async updateNews(token: string | null, id: number, body: { title?: string; body?: string }): Promise<NewsPost> {
    await latency();
    const user = currentUser(token);
    if (user.role !== "admin") fail(403, "forbidden", "Admin role required");
    const post = news.find((n) => n.id === id);
    if (!post) fail(404, "post_not_found", "That post no longer exists");
    if (body.title !== undefined) post.title = body.title.trim();
    if (body.body !== undefined) post.body = body.body;
    post.updatedAt = nowIso();
    return clone(post);
  },

  async deleteNews(token: string | null, id: number): Promise<void> {
    await latency();
    const user = currentUser(token);
    if (user.role !== "admin") fail(403, "forbidden", "Admin role required");
    news = news.filter((n) => n.id !== id);
  },

  /* collections */
  async listCollections(token: string | null): Promise<Collection[]> {
    await latency();
    const user = currentUser(token);
    return clone(visibleCollections(user));
  },

  async getCollection(token: string | null, id: number): Promise<Collection> {
    await latency();
    const user = currentUser(token);
    return clone(decorateCollection(findCollection(id, user), user));
  },

  async createCollection(token: string | null, body: CollectionInput): Promise<Collection> {
    await latency();
    const user = currentUser(token);
    const name = body.name.trim();
    if (!name) fail(400, "invalid_name", "Give the collection a name");
    if (collections.some((entry) => entry.owner.id === user.id && entry.name.toLowerCase() === name.toLowerCase())) {
      fail(409, "collection_exists", "You already have a collection with that name");
    }
    const kind = body.kind ?? "manual";
    const rules = body.rules ?? { match: "all", rules: [] };
    if (kind === "smart") validateRules(rules);
    const visibility: CollectionVisibility =
      body.visibility ?? (body.isPublic ? "public" : "private");
    const id = nextCollectionId++;
    const now = nowIso();
    const collection: Collection = {
      id,
      name,
      description: body.description?.trim() || null,
      isPublic: visibility === "public",
      visibility,
      kind,
      rules,
      gameCount: 0,
      owner: { id: user.id, username: user.username, displayName: profileFor(user).displayName },
      owned: true,
      createdAt: now,
      updatedAt: now,
    };
    collections = [...collections, collection];
    if (kind === "manual" && body.gameIds?.length) {
      const valid = body.gameIds.filter((gameId) => visibleGames().some((game) => game.id === gameId));
      collectionMembers[id] = [...new Set(valid)];
    } else {
      collectionMembers[id] = [];
    }
    if (visibility === "public") {
      recordActivity(user, "collection_created", { collectionId: id, metadata: { name, kind, gameCount: collectionMembers[id]?.length ?? 0 } });
      notifyFriends(user.id, "collection_share", { collectionId: id, collectionName: name });
    }
    return clone(decorateCollection(collection, user));
  },

  async updateCollection(token: string | null, id: number, body: Partial<CollectionInput>): Promise<Collection> {
    await latency();
    const user = currentUser(token);
    const collection = ownedCollection(id, user);
    if (body.name !== undefined) {
      const name = body.name.trim();
      if (!name) fail(400, "invalid_name", "Give the collection a name");
      if (collections.some((entry) => entry.id !== id && entry.owner.id === user.id && entry.name.toLowerCase() === name.toLowerCase())) {
        fail(409, "collection_exists", "You already have a collection with that name");
      }
      collection.name = name;
    }
    if (body.description !== undefined) collection.description = body.description?.trim() || null;
    const beforeVisibility = collection.visibility;
    if (body.visibility !== undefined) {
      collection.visibility = body.visibility;
      collection.isPublic = body.visibility === "public";
    } else if (body.isPublic !== undefined) {
      collection.isPublic = body.isPublic;
      collection.visibility = body.isPublic ? "public" : "private";
    }
    if (collection.visibility === "public" && beforeVisibility !== "public") {
      recordActivity(user, "collection_created", {
        collectionId: id,
        metadata: { name: collection.name, kind: collection.kind, gameCount: collectionGameIds(collection).length, published: true },
      });
    }
    if (body.rules !== undefined) {
      if (collection.kind === "smart") validateRules(body.rules);
      collection.rules = body.rules;
    }
    if (body.kind !== undefined && body.kind !== collection.kind) {
      collection.kind = body.kind;
      if (body.kind === "smart") {
        if (body.rules) validateRules(body.rules);
        else validateRules(collection.rules);
        collectionMembers[id] = [];
      }
    }
    collection.updatedAt = nowIso();
    collections = collections.map((entry) => (entry.id === id ? collection : entry));
    return clone(decorateCollection(collection, user));
  },

  async deleteCollection(token: string | null, id: number): Promise<void> {
    await latency();
    const user = currentUser(token);
    ownedCollection(id, user);
    collections = collections.filter((entry) => entry.id !== id);
    delete collectionMembers[id];
    collectionShares = collectionShares.filter((entry) => entry.collectionId !== id);
    activities = activities.map((activity) =>
      activity.collection?.id === id ? { ...activity, collection: null } : activity,
    );
  },

  async collectionGames(token: string | null, id: number, page = 1, limit = 96): Promise<GameList> {
    await latency();
    const user = currentUser(token);
    const collection = findCollection(id, user);
    const ids = collectionGameIds(collection);
    const items = visibleGames()
      .filter((game) => ids.includes(game.id))
      .sort((a, b) => b.id - a.id);
    const start = (page - 1) * limit;
    return { items: items.slice(start, start + limit).map(summary), total: items.length, page, limit };
  },

  async addCollectionGames(token: string | null, id: number, gameIds: number[]): Promise<CollectionGamesResponse> {
    await latency();
    const user = currentUser(token);
    const collection = ownedCollection(id, user);
    if (collection.kind === "smart") fail(409, "smart_collection", "Smart collections are built from rules");
    if (gameIds.some((gameId) => !visibleGames().some((game) => game.id === gameId))) {
      fail(404, "game_not_found", "One of those games is not in the library");
    }
    const current = collectionMembers[id] ?? [];
    const next = [...current];
    let added = 0;
    for (const gameId of gameIds) {
      if (!next.includes(gameId)) {
        next.push(gameId);
        added += 1;
      }
    }
    collectionMembers[id] = next;
    collection.updatedAt = nowIso();
    return { added, total: next.length };
  },

  async removeCollectionGame(token: string | null, id: number, gameId: number): Promise<void> {
    await latency();
    const user = currentUser(token);
    const collection = ownedCollection(id, user);
    if (collection.kind === "smart") fail(409, "smart_collection", "Smart collections are built from rules");
    collectionMembers[id] = (collectionMembers[id] ?? []).filter((entry) => entry !== gameId);
    collection.updatedAt = nowIso();
  },

  async importCollection(token: string | null, body: CollectionImportInput): Promise<CollectionImportResult> {
    await latency();
    const user = currentUser(token);
    const hasSource = body.sourceId !== undefined;
    const hasToken = Boolean(body.token?.trim());
    if (hasSource === hasToken) fail(400, "invalid_source", "Provide exactly one of sourceId and token");

    let source: Collection | null;
    let share: MockCollectionShare | null = null;
    if (body.sourceId !== undefined) {
      source = collections.find((entry) => entry.id === body.sourceId) ?? null;
      if (!source || source.visibility !== "public") fail(404, "collection_not_found", "Collection not found");
    } else {
      share = collectionShares.find((entry) => entry.token === body.token!.trim() && !entry.revokedAt) ?? null;
      if (!share) fail(404, "share_not_found", "This share link is invalid, revoked or expired");
      if (share.expiresAt && Date.parse(share.expiresAt) <= Date.now()) {
        fail(410, "share_expired", "This share link has expired");
      }
      source = collections.find((entry) => entry.id === share!.collectionId) ?? null;
      if (!source || source.visibility === "private") fail(404, "collection_not_found", "Collection not found");
      if (share.password && share.password !== body.password) {
        fail(401, "invalid_share_password", "This share link requires a password");
      }
    }
    if (!source) fail(404, "collection_not_found", "Collection not found");

    const name = (body.name ?? source.name).trim();
    if (!name) fail(400, "invalid_name", "Give the collection a name");
    const existing = collections.find(
      (entry) => entry.owner.id === user.id && entry.name.toLowerCase() === name.toLowerCase(),
    );
    if (existing && copiedFrom.get(existing.id) !== source.id) {
      fail(409, "collection_exists", "You already have a collection with that name");
    }

    const targetKind = source.kind === "smart" && source.rules.rules.length > 0 ? "smart" : "manual";
    let target = existing;
    let created = false;
    if (!target) {
      const id = nextCollectionId++;
      const now = nowIso();
      target = {
        id,
        name,
        description: source.description,
        isPublic: false,
        visibility: "private",
        kind: targetKind,
        rules: targetKind === "smart" ? source.rules : { match: "all", rules: [] },
        gameCount: 0,
        owner: { id: user.id, username: user.username, displayName: profileFor(user).displayName },
        owned: true,
        createdAt: now,
        updatedAt: now,
      };
      collections = [...collections, target];
      collectionMembers[id] = [];
      copiedFrom.set(id, source.id);
      created = true;
    }

    let added = 0;
    let skipped = 0;
    if (targetKind === "manual") {
      const current = collectionMembers[target.id] ?? [];
      const next = [...current];
      for (const gameId of source.kind === "manual" ? collectionGameIds(source) : []) {
        if (!visibleGames().some((game) => game.id === gameId) || next.includes(gameId)) {
          skipped += 1;
        } else {
          next.push(gameId);
          added += 1;
        }
      }
      collectionMembers[target.id] = next;
    }
    target.updatedAt = nowIso();
    collections = collections.map((entry) => (entry.id === target!.id ? target! : entry));
    return clone({
      collection: decorateCollection(target, user),
      created,
      added,
      skipped,
    });
  },

  async collectionShares(token: string | null, id: number): Promise<CollectionShareLink[]> {
    await latency();
    const user = currentUser(token);
    ownedCollection(id, user);
    return clone(
      collectionShares
        .filter((entry) => entry.collectionId === id)
        .map(publicShareLink),
    );
  },

  async createCollectionShare(
    token: string | null,
    id: number,
    body: CreateCollectionShareInput,
  ): Promise<CollectionShareLink> {
    await latency();
    const user = currentUser(token);
    const collection = ownedCollection(id, user);
    if (collection.visibility === "private") {
      fail(409, "collection_private", "Make the collection unlisted or public before sharing it");
    }
    const password = body.password?.trim() ? body.password : null;
    if (password && password.length < 4) {
      fail(400, "invalid_password", "Share passwords must be at least 4 characters");
    }
    const shareId = nextCollectionShareId++;
    const tokenValue = `lsc_demo_${shareId}_${Math.random().toString(36).slice(2, 10)}`;
    const now = nowIso();
    const share: MockCollectionShare = {
      id: shareId,
      token: tokenValue,
      collectionId: id,
      collectionName: collection.name,
      label: body.label?.trim() || null,
      expiresAt: body.expiresInHours ? new Date(Date.now() + body.expiresInHours * 3_600_000).toISOString() : null,
      hasPassword: Boolean(password),
      password,
      viewCount: 0,
      revokedAt: null,
      createdAt: now,
    };
    collectionShares = [...collectionShares, share];
    return clone({ ...publicShareLink(share), token: tokenValue });
  },

  async revokeCollectionShare(token: string | null, id: number, shareId: number): Promise<void> {
    await latency();
    const user = currentUser(token);
    ownedCollection(id, user);
    const share = collectionShares.find((entry) => entry.id === shareId && entry.collectionId === id);
    if (!share) fail(404, "collection_share_not_found", "Share link not found");
    if (!share!.revokedAt) share!.revokedAt = nowIso();
  },

  async getCollectionShare(token: string, password?: string): Promise<CollectionShareView> {
    await latency();
    const share = collectionShares.find((entry) => entry.token === token);
    if (!share) fail(404, "share_not_found", "This share link is invalid, revoked or expired");
    if (share!.revokedAt) fail(404, "share_not_found", "This share link is invalid, revoked or expired");
    if (share!.expiresAt && Date.parse(share!.expiresAt) <= Date.now()) {
      fail(404, "share_not_found", "This share link is invalid, revoked or expired");
    }
    const collection = collections.find((entry) => entry.id === share!.collectionId);
    if (!collection || collection.visibility === "private") {
      fail(404, "share_not_found", "This share link is invalid, revoked or expired");
    }
    const unlocked = !share!.password || share!.password === password;
    if (share!.password && password !== undefined && !unlocked) {
      fail(401, "invalid_share_password", "This share link requires a password");
    }
    const ids = collectionGameIds(collection);
    share!.viewCount += 1;
    const ownerProfile = profiles.find((entry) => entry.id === collection.owner.id);
    return clone({
      collection: {
        name: collection.name,
        description: collection.description,
        kind: collection.kind,
        gameCount: collection.kind === "smart" ? ids.length : collectionMembers[collection.id]?.length ?? 0,
        owner:
          ownerProfile?.publicProfile
            ? { displayName: ownerProfile.displayName ?? ownerProfile.username }
            : null,
        updatedAt: collection.updatedAt,
      },
      games: unlocked
        ? visibleGames()
            .filter((game) => ids.includes(game.id))
            .map((game) => ({
              id: game.id,
              title: game.title,
              coverUrl: game.coverUrl,
              releaseYear: game.releaseDate ? Number(game.releaseDate.slice(0, 4)) : null,
              genres: game.genres,
            }))
        : [],
      expiresAt: share!.expiresAt,
      hasPassword: Boolean(share!.password),
    });
  },

  /* community */
  async myProfile(token: string | null): Promise<PublicProfile> {
    await latency();
    return clone(profileFor(currentUser(token)));
  },

  async updateProfile(token: string | null, patch: ProfilePatch): Promise<PublicProfile> {
    await latency();
    const user = currentUser(token);
    const profile = profileFor(user);
    if (patch.publicProfile !== undefined) profile.publicProfile = patch.publicProfile;
    if (patch.presenceEnabled !== undefined) profile.presenceEnabled = patch.presenceEnabled;
    if (patch.friendsActivity !== undefined) profile.friendsActivity = patch.friendsActivity;
    if (patch.displayName !== undefined) profile.displayName = patch.displayName?.trim() || null;
    if (patch.bio !== undefined) profile.bio = patch.bio?.trim() || null;
    if (patch.displayName && patch.displayName.length > 64) fail(400, "invalid_display_name", "Display names are limited to 64 characters");
    if (patch.bio && patch.bio.length > 500) fail(400, "invalid_bio", "Bios are limited to 500 characters");
    profiles = profiles.map((entry) => (entry.id === profile.id ? profile : entry));
    return clone(profile);
  },

  async communityFeed(token: string | null, limit = 20, before?: number | null): Promise<ActivityPage> {
    await latency();
    currentUser(token);
    const publicIds = new Set(profiles.filter((profile) => profile.publicProfile).map((profile) => profile.id));
    return clone(activityPage(activities.filter((activity) => publicIds.has(activity.user.id)), limit, before));
  },

  async communityUsers(token: string | null): Promise<PublicProfile[]> {
    await latency();
    currentUser(token);
    return clone(profiles.filter((profile) => profile.publicProfile));
  },

  async communityUser(token: string | null, id: number): Promise<PublicProfileResponse> {
    await latency();
    const viewer = currentUser(token);
    const profile = profiles.find((entry) => entry.id === id);
    if (!profile || (!profile.publicProfile && viewer.id !== id)) fail(404, "profile_not_found", "Profile not found");
    const shelf = visibleGames()
      .filter((game) => game.state !== "unplayed" || game.minutesPlayed > 0 || game.bookmarked)
      .sort((a, b) => Date.parse(b.lastPlayedAt ?? "") - Date.parse(a.lastPlayedAt ?? ""));
    return clone({
      user: profile,
      stats: profileStats(id),
      library: shelf.slice(0, 60).map(summary),
      collections: collections
        .filter((collection) => collection.owner.id === id && isListed(collection))
        .map((collection) => decorateCollection(collection, viewer)),
    });
  },

  async communityUserActivity(token: string | null, id: number, limit = 20, before?: number | null): Promise<ActivityPage> {
    await latency();
    const viewer = currentUser(token);
    const profile = profiles.find((entry) => entry.id === id);
    if (!profile || (!profile.publicProfile && viewer.id !== id)) fail(404, "profile_not_found", "Profile not found");
    return clone(activityPage(activities.filter((activity) => activity.user.id === id), limit, before));
  },

  async reportInstalled(token: string | null, id: number): Promise<{ recorded: boolean }> {
    await latency();
    const user = currentUser(token);
    if (!visibleGames().some((game) => game.id === id)) fail(404, "game_not_found", "That game is not in the library");
    const before = activities.length;
    recordActivity(user, "game_installed", { gameId: id, metadata: { source: "desktop" }, dedupeMinutes: 60 });
    return { recorded: activities.length > before };
  },

  /* friends, presence and notifications (#161) */
  async friends(token: string | null): Promise<FriendsResponse> {
    await latency();
    const viewer = currentUser(token);
    const friends: Friend[] = friendIdsOf(viewer.id)
      .map((friendId) => {
        const friendship = friendships.find(
          (entry) =>
            entry.status === "accepted" &&
            ((entry.requesterId === viewer.id && entry.addresseeId === friendId) ||
              (entry.requesterId === friendId && entry.addresseeId === viewer.id)),
        );
        return {
          user: socialUser(friendId),
          since: friendship?.createdAt ?? nowIso(),
          presence: presenceFor(friendId),
        };
      })
      .sort((left, right) => left.user.username.localeCompare(right.user.username));
    const toRequest = (entry: MockFriendship, otherId: number): FriendRequest => ({
      id: entry.id,
      user: socialUser(otherId),
      createdAt: entry.createdAt,
    });
    const incoming = friendships
      .filter((entry) => entry.status === "pending" && entry.addresseeId === viewer.id)
      .map((entry) => toRequest(entry, entry.requesterId))
      .sort((left, right) => right.id - left.id);
    const outgoing = friendships
      .filter((entry) => entry.status === "pending" && entry.requesterId === viewer.id)
      .map((entry) => toRequest(entry, entry.addresseeId))
      .sort((left, right) => right.id - left.id);
    const blocked = blockedPairs.filter((entry) => entry.blockerId === viewer.id).map((entry) => socialUser(entry.blockedId));
    return clone({ friends, incoming, outgoing, blocked });
  },

  async sendFriendRequest(token: string | null, body: FriendRequestInput): Promise<FriendRequest> {
    await latency();
    const viewer = currentUser(token);
    const target = body.userId !== undefined
      ? profiles.find((entry) => entry.id === body.userId)
      : profiles.find((entry) => entry.username.toLowerCase() === (body.username ?? "").trim().toLowerCase());
    if (body.userId === undefined && !(body.username ?? "").trim()) {
      fail(400, "invalid_friend_request", "Provide an exact username or a user id");
    }
    if (!target) fail(404, "user_not_found", "No account with that exact username exists");
    if (target.id === viewer.id) fail(400, "invalid_friend_request", "You cannot send a friend request to yourself");
    if (isBlockedPair(target.id, viewer.id)) fail(404, "user_not_found", "User not found");
    if (isBlockedPair(viewer.id, target.id)) fail(403, "friendship_blocked", "Unblock this account before sending a friend request");
    if (friendships.some((entry) => (entry.requesterId === viewer.id && entry.addresseeId === target.id) || (entry.requesterId === target.id && entry.addresseeId === viewer.id))) {
      fail(409, "friend_request_exists", "A friendship or pending request already exists with this account");
    }
    const request: MockFriendship = {
      id: nextFriendshipId++,
      requesterId: viewer.id,
      addresseeId: target.id,
      status: "pending",
      createdAt: nowIso(),
    };
    friendships = [...friendships, request];
    pushNotification(target.id, "friend_request", viewer.id);
    return { id: request.id, user: socialUser(target.id), createdAt: request.createdAt };
  },

  async acceptFriendRequest(token: string | null, id: number): Promise<Friend> {
    await latency();
    const viewer = currentUser(token);
    const request = friendships.find((entry) => entry.id === id && entry.addresseeId === viewer.id && entry.status === "pending");
    if (!request) fail(404, "friend_request_not_found", "Friend request not found");
    request.status = "accepted";
    request.createdAt = nowIso();
    pushNotification(request.requesterId, "friend_accepted", viewer.id);
    return clone({ user: socialUser(request.requesterId), since: request.createdAt, presence: presenceFor(request.requesterId) });
  },

  async declineFriendRequest(token: string | null, id: number): Promise<void> {
    await latency();
    const viewer = currentUser(token);
    const request = friendships.find((entry) => entry.id === id && entry.addresseeId === viewer.id && entry.status === "pending");
    if (!request) fail(404, "friend_request_not_found", "Friend request not found");
    friendships = friendships.filter((entry) => entry.id !== id);
    notifications = notifications.filter((entry) => !(entry.userId === request.requesterId && entry.item.kind === "friend_request" && entry.item.actor?.id === viewer.id && entry.item.readAt === null));
  },

  async cancelFriendRequest(token: string | null, id: number): Promise<void> {
    await latency();
    const viewer = currentUser(token);
    const request = friendships.find((entry) => entry.id === id && entry.requesterId === viewer.id && entry.status === "pending");
    if (!request) fail(404, "friend_request_not_found", "Friend request not found");
    friendships = friendships.filter((entry) => entry.id !== id);
    notifications = notifications.filter((entry) => !(entry.userId === request.addresseeId && entry.item.kind === "friend_request" && entry.item.actor?.id === viewer.id && entry.item.readAt === null));
  },

  async removeFriend(token: string | null, id: number): Promise<void> {
    await latency();
    const viewer = currentUser(token);
    const before = friendships.length;
    friendships = friendships.filter(
      (entry) =>
        entry.status !== "accepted" ||
        !((entry.requesterId === viewer.id && entry.addresseeId === id) || (entry.requesterId === id && entry.addresseeId === viewer.id)),
    );
    if (friendships.length === before) fail(404, "friend_not_found", "Friend not found");
  },

  async blockUser(token: string | null, id: number): Promise<void> {
    await latency();
    const viewer = currentUser(token);
    if (viewer.id === id) fail(400, "invalid_block", "You cannot block yourself");
    if (!profiles.some((entry) => entry.id === id)) fail(404, "user_not_found", "User not found");
    if (!isBlockedPair(viewer.id, id)) blockedPairs = [...blockedPairs, { blockerId: viewer.id, blockedId: id }];
    friendships = friendships.filter(
      (entry) => !((entry.requesterId === viewer.id && entry.addresseeId === id) || (entry.requesterId === id && entry.addresseeId === viewer.id)),
    );
    notifications = notifications.filter((entry) => !(entry.userId === viewer.id && entry.item.actor?.id === id));
  },

  async unblockUser(token: string | null, id: number): Promise<void> {
    await latency();
    const viewer = currentUser(token);
    blockedPairs = blockedPairs.filter((entry) => !(entry.blockerId === viewer.id && entry.blockedId === id));
  },

  async friendsActivity(token: string | null, limit = 20, before?: number | null): Promise<ActivityPage> {
    await latency();
    const viewer = currentUser(token);
    const visible = new Set(friendIdsOf(viewer.id).filter((id) => profiles.find((entry) => entry.id === id)?.friendsActivity));
    return clone(activityPage(activities.filter((activity) => visible.has(activity.user.id)), limit, before));
  },

  async friendsPresence(token: string | null): Promise<FriendsPresenceResponse> {
    await latency();
    const viewer = currentUser(token);
    const friends = friendIdsOf(viewer.id)
      .map((id) => ({ id, presence: presenceFor(id) }))
      .filter((entry): entry is { id: number; presence: FriendPresence } => entry.presence !== null)
      .map((entry) => ({
        userId: entry.id,
        state: entry.presence.state,
        game: entry.presence.game,
        lastSeen: entry.presence.lastSeen,
      }));
    return clone({ friends, pollAfterSeconds: PRESENCE_POLL_SECONDS });
  },

  async presence(token: string | null): Promise<PresenceStateResponse> {
    await latency();
    const viewer = currentUser(token);
    const profile = profileFor(viewer);
    if (!profile.presenceEnabled) {
      return { enabled: false, state: null, game: null, lastSeen: null, staleAfterSeconds: 120 };
    }
    const presence = presenceFor(viewer.id);
    return {
      enabled: true,
      state: presence?.state ?? null,
      game: presence?.game ?? null,
      lastSeen: presence?.lastSeen ?? null,
      staleAfterSeconds: 120,
    };
  },

  async sendPresence(token: string | null, heartbeat: PresenceHeartbeat): Promise<PresenceStateResponse> {
    await latency();
    const viewer = currentUser(token);
    const profile = profileFor(viewer);
    if (!profile.presenceEnabled) {
      return { enabled: false, state: null, game: null, lastSeen: null, staleAfterSeconds: 120 };
    }
    const state = heartbeat.state ?? "online";
    if (state !== "online" && state !== "in_game") fail(400, "invalid_presence", "Presence state must be 'online' or 'in_game'");
    if (state === "in_game" && heartbeat.gameId === undefined) fail(400, "invalid_presence", "in_game requires a gameId");
    if (state === "in_game" && !visibleGames().some((game) => game.id === heartbeat.gameId)) {
      fail(404, "game_not_found", "Game not found");
    }
    const updatedAt = nowIso();
    presenceRows = [
      ...presenceRows.filter((entry) => entry.userId !== viewer.id),
      { userId: viewer.id, state, gameId: state === "in_game" ? heartbeat.gameId ?? null : null, updatedAt },
    ];
    const game = state === "in_game" ? visibleGames().find((entry) => entry.id === heartbeat.gameId) : undefined;
    return {
      enabled: true,
      state,
      game: game ? { id: game.id, title: game.title } : null,
      lastSeen: updatedAt,
      staleAfterSeconds: 120,
    };
  },

  async notifications(token: string | null, limit = 20, before?: number | null): Promise<NotificationPage> {
    await latency();
    const viewer = currentUser(token);
    return clone(notificationPage(viewer.id, limit, before));
  },

  async readNotification(token: string | null, id: number): Promise<NotificationReadResponse> {
    await latency();
    const viewer = currentUser(token);
    const entry = notifications.find((row) => row.userId === viewer.id && row.item.id === id);
    if (!entry) fail(404, "notification_not_found", "Notification not found");
    let updated = 0;
    if (entry.item.readAt === null) {
      entry.item.readAt = nowIso();
      updated = 1;
    }
    return {
      updated,
      unreadCount: notifications.filter((row) => row.userId === viewer.id && row.item.readAt === null).length,
    };
  },

  async readAllNotifications(token: string | null): Promise<NotificationReadResponse> {
    await latency();
    const viewer = currentUser(token);
    let updated = 0;
    for (const entry of notifications) {
      if (entry.userId !== viewer.id || entry.item.readAt !== null) continue;
      entry.item.readAt = nowIso();
      updated += 1;
    }
    return { updated, unreadCount: 0 };
  },

  async notificationPrefs(token: string | null): Promise<NotificationPrefs> {
    await latency();
    const viewer = currentUser(token);
    return clone(notificationPreferences[viewer.id] ?? defaultNotificationPrefs());
  },

  async updateNotificationPrefs(token: string | null, patch: Partial<NotificationPrefs>): Promise<NotificationPrefs> {
    await latency();
    const viewer = currentUser(token);
    const next = { ...(notificationPreferences[viewer.id] ?? defaultNotificationPrefs()), ...patch };
    notificationPreferences = { ...notificationPreferences, [viewer.id]: next };
    return clone(next);
  },

  async accountPreferences(token: string | null): Promise<PreferencesResponse> {
    await latency();
    const viewer = currentUser(token);
    const stored = preferenceDocuments[viewer.id];
    return clone(
      stored
        ? {
            document: stored.document,
            revision: stored.revision,
            schemaVersion: PREFERENCES_SCHEMA_VERSION,
            updatedAt: stored.updatedAt,
          }
        : {
            document: null,
            revision: 0,
            schemaVersion: PREFERENCES_SCHEMA_VERSION,
            updatedAt: null,
          },
    );
  },

  async putAccountPreferences(
    token: string | null,
    document: AccountPreferences,
    revision: number | "*",
  ): Promise<PreferencesResponse> {
    await latency();
    const viewer = currentUser(token);
    const stored = preferenceDocuments[viewer.id];
    const currentRevision = stored?.revision ?? 0;
    if (revision !== "*" && revision !== currentRevision) {
      throw new ApiError(409, "revision_conflict", "The preference document changed on another device");
    }
    const next = {
      document: clone(document),
      revision: currentRevision + 1,
      updatedAt: nowIso(),
    };
    preferenceDocuments = { ...preferenceDocuments, [viewer.id]: next };
    return clone({ ...next, schemaVersion: PREFERENCES_SCHEMA_VERSION });
  },

  async resetAccountPreferences(token: string | null): Promise<PreferencesResponse> {
    await latency();
    const viewer = currentUser(token);
    const rest = { ...preferenceDocuments };
    delete rest[viewer.id];
    preferenceDocuments = rest;
    return {
      document: null,
      revision: 0,
      schemaVersion: PREFERENCES_SCHEMA_VERSION,
      updatedAt: null,
    };
  },

  /* achievements */
  async gameAchievements(token: string | null, id: number): Promise<GameAchievements> {
    await latency();
    const user = currentUser(token);
    const game = visibleGames().find((entry) => entry.id === id);
    if (!game) fail(404, "game_not_found", "That game is not in the library");
    const achievements = demoAchievements(game, user.id);
    const unlocked = achievements.filter((entry) => entry.unlocked).length;
    const points = achievements.reduce((sum, entry) => sum + entry.points, 0);
    const unlockedPoints = achievements
      .filter((entry) => entry.unlocked)
      .reduce((sum, entry) => sum + entry.points, 0);
    return {
      gameId: id,
      total: achievements.length,
      unlocked,
      points,
      unlockedPoints,
      completion: achievements.length ? Math.round((unlocked / achievements.length) * 1000) / 10 : 0,
      achievements,
      lastScan: {
        scannedAt: "2026-11-08T21:10:00Z",
        providers: ["game_files"],
        found: achievements.length,
        unlocked: 0,
      },
    };
  },

  async scanAchievements(
    token: string | null,
    id: number,
    body: { installPath?: string | null } = {},
  ): Promise<AchievementScanReport> {
    await latency();
    const user = currentUser(token);
    if (!visibleGames().some((game) => game.id === id)) fail(404, "game_not_found", "That game is not in the library");
    const found = demoAchievements(visibleGames().find((game) => game.id === id)!, user.id);
    return {
      gameId: id,
      userId: user.id,
      scannedAt: nowIso(),
      found: found.length,
      unlocked: found.filter((entry) => entry.unlocked).length,
      providers: [
        {
          provider: "game_files",
          status: "ok",
          found: found.length,
          unlocked: found.filter((entry) => entry.unlocked).length,
          message: body.installPath ? null : "demo install path",
        },
      ],
      warnings: [],
    };
  },

  async meAchievements(token: string | null): Promise<UserAchievements> {
    await latency();
    const user = currentUser(token);
    return demoUserAchievements(user.id, user);
  },

  async userAchievements(token: string | null, id: number): Promise<UserAchievements> {
    await latency();
    currentUser(token);
    const profile = DEMO_PROFILES.find((entry) => entry.id === id);
    if (!profile) fail(404, "profile_not_found", "Profile not found");
    return demoUserAchievements(id, profile);
  },

  async desktopDownload(platform?: DesktopPlatform): Promise<DesktopDownload> {
    await latency();
    const base = "https://github.com/cleeryy/ludex/releases/download/v0.3.2";
    const assets = [
      { platform: "windows" as const, kind: "installer" as const, name: "Ludex_0.3.2_x64-setup.exe", url: `${base}/Ludex_0.3.2_x64-setup.exe`, sizeBytes: 18_400_000, sha256: "5c1f0f9a2ab0b0d1d4b8f7b3f0d6df5e1f7a9c0b9d8e7f6a5b4c3d2e1f0a9b8c" },
      { platform: "linux" as const, kind: "appimage" as const, name: "ludex_0.3.2_amd64.AppImage", url: `${base}/ludex_0.3.2_amd64.AppImage`, sizeBytes: 72_100_000, sha256: null },
      { platform: "linux" as const, kind: "deb" as const, name: "ludex_0.3.2_amd64.deb", url: `${base}/ludex_0.3.2_amd64.deb`, sizeBytes: 21_700_000, sha256: null },
      { platform: "macos" as const, kind: "dmg" as const, name: "Ludex_0.3.2_universal.dmg", url: `${base}/Ludex_0.3.2_universal.dmg`, sizeBytes: 24_900_000, sha256: null },
    ];
    const recommended =
      platform === undefined
        ? null
        : (assets.find((asset) => asset.platform === platform) ?? null);
    return {
      channel: "stable",
      source: "github",
      stale: false,
      version: "0.3.2",
      tag: "v0.3.2",
      releasedAt: "2026-11-10T09:30:00Z",
      releaseUrl: "https://github.com/cleeryy/ludex/releases/tag/v0.3.2",
      notes: "Cloud saves, controller profiles and a faster library scan.",
      checksumsUrl: null,
      platform: platform ?? null,
      recommended,
      assets,
    };
  },

  async config(): Promise<ServerConfig> {
    await latency();
    return {
      serverName: DEMO_SERVER_NAME,
      version: "0.1.0",
      features: { igdb: false, steam: true, ingest: true, localMode: false, oidc: demoOidc.enabled },
      oidcDisplayName: demoOidc.enabled ? demoOidc.displayName : null,
      maxUploadBytes: 32 * 1024 * GB,
      defaultLocale: mockServerLocale,
    };
  },

  /* admin OIDC */
  async adminOidc(token: string | null): Promise<OidcAdminResponse> {
    await latency();
    requireDemoAdmin(token);
    return demoOidcResponse(demoOidc);
  },

  async saveOidcSettings(token: string | null, body: OidcSettingsInput): Promise<OidcAdminResponse> {
    await latency();
    requireDemoAdmin(token);
    const issuer = body.issuer === undefined ? demoOidc.issuer : body.issuer?.trim() || null;
    if (body.enabled && !issuer) fail(400, "invalid_oidc_issuer", "An issuer URL is required");
    if (issuer && !/^https?:\/\//i.test(issuer)) {
      fail(400, "invalid_oidc_issuer", "The issuer must be an absolute http(s) URL");
    }
    if (body.replaceSecret?.trim()) demoOidc.secretConfigured = true;
    if (body.clearSecret) demoOidc.secretConfigured = false;
    Object.assign(demoOidc, {
      enabled: body.enabled ?? demoOidc.enabled,
      issuer,
      clientId: body.clientId === undefined ? demoOidc.clientId : body.clientId?.trim() || null,
      redirectUrl: body.redirectUrl?.trim() || null,
      publicBaseUrl: body.publicBaseUrl?.trim() || null,
      scopes: body.scopes?.trim() || demoOidc.scopes,
      displayName: body.displayName?.trim() || "SSO",
      autoCreate: body.autoCreate ?? demoOidc.autoCreate,
      defaultRole: body.defaultRole ?? demoOidc.defaultRole,
      groupsClaim: body.groupsClaim?.trim() || "groups",
      adminGroups: (body.adminGroups ?? demoOidc.adminGroups)
        .map((group) => group.trim())
        .filter((group, index, all) => group && all.findIndex((entry) => entry.toLowerCase() === group.toLowerCase()) === index),
    });
    return demoOidcResponse(demoOidc);
  },

  async testOidcSettings(token: string | null, body: OidcSettingsInput): Promise<OidcTestResult> {
    await latency();
    requireDemoAdmin(token);
    const issuer = body.issuer?.trim() || demoOidc.issuer;
    if (!issuer || !/^https?:\/\//i.test(issuer)) {
      fail(400, "invalid_oidc_issuer", "The issuer must be an absolute http(s) URL");
    }
    return demoOidcDiscovery(issuer);
  },

  async resetOidcSettings(token: string | null): Promise<OidcAdminResponse> {
    await latency();
    requireDemoAdmin(token);
    demoOidc.enabled = false;
    demoOidc.secretConfigured = false;
    demoOidc.issuer = null;
    demoOidc.clientId = null;
    return demoOidcResponse(demoOidc);
  },

  /* admin metadata providers (#28) */
  async adminMetadataProviders(token: string | null): Promise<MetadataProvider[]> {
    await latency();
    requireDemoAdmin(token);
    return clone(demoProviders).sort((left, right) => left.priority - right.priority || left.id - right.id);
  },

  async createMetadataProvider(token: string | null, body: MetadataProviderInput): Promise<MetadataProvider> {
    await latency();
    requireDemoAdmin(token);
    const name = body.name?.trim();
    if (!name) fail(400, "invalid_provider_name", "Provider name is required");
    if (!body.baseUrl?.trim()) fail(400, "invalid_provider_url", "Base URL is required");
    if (demoProviders.some((provider) => provider.name.toLowerCase() === name.toLowerCase())) {
      fail(400, "provider_name_taken", "A provider with this name already exists");
    }
    const stamp = nowIso();
    const provider: MetadataProvider = {
      id: Math.max(0, ...demoProviders.map((entry) => entry.id)) + 1,
      name,
      baseUrl: body.baseUrl.trim(),
      secretConfigured: Boolean(body.token?.trim()),
      priority: body.priority ?? 100,
      enabled: body.enabled ?? false,
      mapping: body.mapping ?? {},
      createdAt: stamp,
      updatedAt: stamp,
    };
    demoProviders.push(provider);
    return clone(provider);
  },

  async updateMetadataProvider(token: string | null, id: number, body: MetadataProviderInput): Promise<MetadataProvider> {
    await latency();
    requireDemoAdmin(token);
    const provider = demoProviders.find((entry) => entry.id === id);
    if (!provider) fail(404, "metadata_provider_not_found", "Metadata provider not found");
    if (body.name !== undefined) {
      const name = body.name.trim();
      if (!name) fail(400, "invalid_provider_name", "Provider name is required");
      if (demoProviders.some((entry) => entry.id !== id && entry.name.toLowerCase() === name.toLowerCase())) {
        fail(400, "provider_name_taken", "A provider with this name already exists");
      }
      provider.name = name;
    }
    if (body.baseUrl !== undefined) {
      if (!body.baseUrl.trim()) fail(400, "invalid_provider_url", "Base URL is required");
      provider.baseUrl = body.baseUrl.trim();
    }
    if (body.token?.trim()) provider.secretConfigured = true;
    if (body.clearToken) provider.secretConfigured = false;
    if (body.priority !== undefined) provider.priority = body.priority;
    if (body.enabled !== undefined) provider.enabled = body.enabled;
    if (body.mapping !== undefined) provider.mapping = body.mapping;
    provider.updatedAt = nowIso();
    return clone(provider);
  },

  async deleteMetadataProvider(token: string | null, id: number): Promise<void> {
    await latency();
    requireDemoAdmin(token);
    demoProviders = demoProviders.filter((entry) => entry.id !== id);
  },

  async reorderMetadataProviders(token: string | null, ids: number[]): Promise<MetadataProvider[]> {
    await latency();
    requireDemoAdmin(token);
    ids.forEach((id, index) => {
      const provider = demoProviders.find((entry) => entry.id === id);
      if (!provider) fail(400, "invalid_provider_order", "Unknown provider id in the requested order");
      provider.priority = (index + 1) * 10;
      provider.updatedAt = nowIso();
    });
    return clone(demoProviders).sort((left, right) => left.priority - right.priority || left.id - right.id);
  },

  async testMetadataProvider(
    token: string | null,
    id: number,
    body: { title: string; year?: number },
  ): Promise<ProviderTestResult> {
    await latency();
    requireDemoAdmin(token);
    const provider = demoProviders.find((entry) => entry.id === id);
    if (!provider) fail(404, "metadata_provider_not_found", "Metadata provider not found");
    const title = body.title.trim();
    if (!title) return { ok: false, candidates: [], error: "A title is required to test a provider", elapsedMs: 0 };
    if (!provider.enabled) {
      return { ok: false, candidates: [], error: "The demo provider is disabled; enable it to test it.", elapsedMs: 42 };
    }
    return { ok: true, candidates: demoProviderCandidates(title), statusCode: 200, elapsedMs: 128 };
  },

  /* admin VirusTotal (#224) */
  async adminVirusTotal(token: string | null): Promise<VirusTotalIntegration> {
    await latency();
    requireDemoAdmin(token);
    return demoVtIntegration();
  },

  async saveVirusTotalKey(token: string | null, body: VirusTotalKeyInput): Promise<VirusTotalIntegration> {
    await latency();
    requireDemoAdmin(token);
    const apiKey = body.apiKey.trim();
    if (apiKey.length < 20) fail(400, "invalid_virustotal_key", "A VirusTotal API key is 64 hexadecimal characters");
    if (apiKey.toLowerCase().includes("invalid")) {
      fail(400, "invalid_virustotal_key", "VirusTotal rejected this key (401)");
    }
    demoVtKey = {
      apiKey,
      fingerprint: `...${apiKey.slice(-4)}`,
      addedAt: nowIso(),
      lastUsedAt: null,
      lastError: null,
    };
    return demoVtIntegration();
  },

  async deleteVirusTotalKey(token: string | null): Promise<VirusTotalIntegration> {
    await latency();
    requireDemoAdmin(token);
    demoVtKey = null;
    demoVtReports.clear();
    return demoVtIntegration();
  },

  async testVirusTotalKey(
    token: string | null,
    body?: { apiKey?: string },
  ): Promise<VirusTotalTestResult> {
    await latency();
    requireDemoAdmin(token);
    const apiKey = body?.apiKey?.trim() || demoVtKey?.apiKey;
    if (!apiKey) return { ok: false, message: "No key stored yet: paste a key first" };
    if (apiKey.toLowerCase().includes("invalid")) {
      return { ok: false, message: "401 Wrong API key: VirusTotal rejected this key" };
    }
    return { ok: true, message: "Key accepted · 500 lookups per day, 4 per minute" };
  },

  async scanVirusTotal(token: string | null, body: VirusTotalScanRequest): Promise<VirusTotalScanResponse> {
    await latency();
    requireDemoAdmin(token);
    const scenario = demoVtScenario();
    if (!demoVtKey || scenario === "disabled") {
      fail(409, "virustotal_disabled", "No VirusTotal API key is configured");
    }
    const targets: { game: GameDetail; version: GameVersion }[] = [];
    if (body.versionId != null) {
      const found = demoGameForVersion(body.versionId);
      if (!found) fail(404, "version_not_found", "Unknown version");
      targets.push(found);
    } else if (body.gameId != null) {
      const game = games.find((entry) => entry.id === body.gameId);
      if (!game) fail(404, "game_not_found", "Unknown game");
      targets.push(...game.versions.map((version) => ({ game, version })));
    } else {
      fail(400, "scan_target_required", "Provide a gameId or a versionId");
    }
    const reports = targets.map(({ game, version }) => {
      // A quota-exhausted or failing API still returns a report per version:
      // the UI shows the reason, never a green badge.
      return demoVtReport(game.id, version, true);
    });
    return { scans: reports };
  },

  async uploadVirusTotalVersion(
    token: string | null,
    body: VirusTotalUploadRequest,
  ): Promise<VirusTotalScanResponse> {
    await latency();
    requireDemoAdmin(token);
    if (body.iUnderstand !== "public-sharing") {
      fail(422, "upload_consent_required", "Uploading needs the public-sharing confirmation");
    }
    if (!demoVtKey) fail(409, "virustotal_disabled", "No VirusTotal API key is configured");
    const found = demoGameForVersion(body.versionId);
    if (!found) fail(404, "version_not_found", "Unknown version");
    if (found.version.size > 650 * MB) {
      fail(
        413,
        "upload_too_large",
        "This archive is larger than the 650 MB upload limit; only the hash lookup is available",
      );
    }
    return { scans: [demoVtReport(found.game.id, found.version, true)] };
  },

  async adminVirusTotalRescan(token: string | null): Promise<VirusTotalRescanStatus> {
    await latency();
    requireDemoAdmin(token);
    return demoVtRescanStatus();
  },

  async saveVirusTotalRescan(
    token: string | null,
    body: VirusTotalRescanInput,
  ): Promise<VirusTotalRescanStatus> {
    await latency();
    requireDemoAdmin(token);
    if (![0, 24, 168, 720].includes(body.intervalHours)) {
      fail(
        400,
        "invalid_interval",
        "intervalHours must be 0 (manual only), 24 (daily), 168 (weekly) or 720 (monthly)",
      );
    }
    demoVtRescan = {
      ...demoVtRescan,
      enabled: body.enabled,
      intervalHours: body.intervalHours,
      includeMalicious: body.includeMalicious,
    };
    return demoVtRescanStatus();
  },

  async runVirusTotalRescan(token: string | null): Promise<VirusTotalRescanStatus> {
    await latency();
    requireDemoAdmin(token);
    if (!demoVtRescan.enabled) {
      fail(409, "rescan_disabled", "Enable periodic re-checks before running a pass");
    }
    if (!demoVtKey) {
      fail(409, "rescan_disabled", "No VirusTotal API key is configured");
    }
    const remaining = games.reduce((count, game) => count + game.versions.length, 0);
    demoVtRescan = {
      ...demoVtRescan,
      lastRunAt: nowIso(),
      lastError: null,
      scannedLastRun: remaining,
    };
    return { ...demoVtRescanStatus(), remaining: 0 };
  },

  async gameVirusTotal(token: string | null, gameId: number): Promise<GameVirusTotalResponse> {
    await latency();
    currentUser(token);
    const game = games.find((entry) => entry.id === gameId);
    if (!game) fail(404, "game_not_found", "Unknown game");
    return {
      gameId,
      versions: game.versions.map((version) => demoVtReport(game.id, version)),
    };
  },

  /* admin backups (#169) */
  async adminBackups(token: string | null): Promise<BackupList> {
    await latency();
    requireDemoAdmin(token);
    return { directory: "/srv/ludex/data/backups", backups: clone(demoBackups) };
  },

  async createAdminBackup(token: string | null, body: BackupCreateInput): Promise<BackupCreated> {
    await sleep(900);
    requireDemoAdmin(token);
    const createdAt = nowIso();
    const stamp = createdAt.replace(/\D/g, "").slice(0, 14);
    const name = `ludex-backup-${stamp.slice(0, 8)}-${stamp.slice(8, 14)}.tar.gz`;
    const created: BackupCreated = {
      name,
      path: `/srv/ludex/data/backups/${name}`,
      bytes: body.dryRun ? 184_320_512 : 184_336_128,
      files: 412,
      dryRun: Boolean(body.dryRun),
      uploadedKey: body.uploadS3 && !body.dryRun ? `backups/${name}` : null,
      createdAt,
    };
    if (!body.dryRun) {
      demoBackups = [
        {
          name,
          path: created.path,
          size: created.bytes,
          createdAt,
          kind: "manual",
          verification: {
            state: "unverified",
            checkedAt: null,
            message: null,
            games: null,
            versions: null,
            users: null,
            saves: null,
            files: null,
            bytes: null,
            serverVersion: null,
          },
        },
        ...demoBackups,
      ];
    }
    return created;
  },

  async verifyAdminBackup(token: string | null, name: string): Promise<BackupVerification> {
    await sleep(700);
    requireDemoAdmin(token);
    const entry = demoBackups.find((backup) => backup.name === name);
    if (!entry) fail(404, "backup_not_found", "Backup archive not found");
    const verification: BackupVerification = {
      state: "verified",
      checkedAt: nowIso(),
      message: null,
      games: DEMO_GAMES.length,
      versions: DEMO_GAMES.length,
      users: DEMO_USERS.length,
      saves: 12,
      files: 412,
      bytes: entry.size,
      serverVersion: "0.3.2",
    };
    entry.verification = verification;
    return clone(verification);
  },

  async restoreAdminBackup(
    token: string | null,
    name: string,
    body: BackupRestoreInput,
  ): Promise<BackupRestoreResult> {
    await sleep(1200);
    requireDemoAdmin(token);
    const entry = demoBackups.find((backup) => backup.name === name);
    if (!entry) fail(404, "backup_not_found", "Backup archive not found");
    if (!body.dryRun && body.confirmation !== name) {
      fail(400, "confirmation_required", "Type the archive file name to confirm a destructive restore");
    }
    const stamp = nowIso().replace(/\D/g, "").slice(0, 14);
    return {
      dryRun: Boolean(body.dryRun),
      overwrote: true,
      files: 412,
      bytes: entry.size,
      games: DEMO_GAMES.length,
      versions: DEMO_GAMES.length,
      users: DEMO_USERS.length,
      createdAt: entry.createdAt,
      safetyBackup: body.dryRun ? null : `ludex-pre-restore-${stamp}.tar.gz`,
      restartRequired: !body.dryRun,
    };
  },

  async deleteAdminBackup(token: string | null, name: string, confirm: string): Promise<void> {
    await latency();
    requireDemoAdmin(token);
    if (confirm !== name) fail(400, "confirmation_required", "Pass ?confirm=<file name> to delete a backup archive");
    if (!demoBackups.some((backup) => backup.name === name)) {
      fail(404, "backup_not_found", "Backup archive not found");
    }
    demoBackups = demoBackups.filter((backup) => backup.name !== name);
  },

  async downloadAdminBackup(token: string | null, name: string): Promise<void> {
    await sleep(300);
    requireDemoAdmin(token);
    if (!demoBackups.some((backup) => backup.name === name)) {
      fail(404, "backup_not_found", "Backup archive not found");
    }
  },

  /* extracted cache (#231) */
  async extractedCache(token: string | null): Promise<CacheOverview> {
    await latency();
    requireDemoAdmin(token);
    return {
      enabled: true,
      root: "/srv/ludex/data/extracted-cache",
      budgetBytes: 50 * 1024 ** 3,
      usedBytes: demoCacheEntries.reduce((sum, entry) => sum + entry.bytes, 0),
      entries: clone(demoCacheEntries),
    };
  },

  async extractVersion(token: string | null, versionId: number): Promise<ExtractStatus> {
    await sleep(250);
    requireDemoAdmin(token);
    const archiveSha256 = demoCacheKey(versionId);
    const ready = demoCacheEntries.find((entry) => entry.sha256 === archiveSha256);
    if (ready) {
      return {
        versionId,
        archiveSha256,
        status: "ready",
        files: ready.files,
        bytes: ready.bytes,
        error: null,
      };
    }
    // A few polls of visible progress, then the entry is published. The demo
    // has no archive to unpack, so the numbers are the honest shape of a job
    // rather than a measurement.
    const poll = (demoExtractPolls.get(versionId) ?? 0) + 1;
    demoExtractPolls.set(versionId, poll);
    const totalFiles = 1_240;
    const totalBytes = 4_509_715_660;
    if (poll >= 4) {
      demoCacheEntries = [
        ...demoCacheEntries,
        {
          sha256: archiveSha256,
          versionId,
          bytes: totalBytes,
          files: totalFiles,
          createdAt: nowIso(),
          lastUsedAt: nowIso(),
        },
      ];
      demoExtractPolls.delete(versionId);
      return {
        versionId,
        archiveSha256,
        status: "ready",
        files: totalFiles,
        bytes: totalBytes,
        error: null,
      };
    }
    const done = poll / 4;
    return {
      versionId,
      archiveSha256,
      status: poll === 1 ? "queued" : "extracting",
      files: Math.round(totalFiles * done),
      bytes: Math.round(totalBytes * done),
      error: null,
    };
  },

  async evictExtractedCache(token: string | null, sha256: string): Promise<void> {
    await latency();
    requireDemoAdmin(token);
    if (!demoCacheEntries.some((entry) => entry.sha256 === sha256)) {
      fail(404, "cache_entry_not_found", "No extracted cache entry has this digest");
    }
    demoCacheEntries = demoCacheEntries.filter((entry) => entry.sha256 !== sha256);
  },

  async health() {
    await latency();
    return { status: "ok", version: "0.1.0", uptimeSeconds: 412_800 };
  },

  async adminObservability(
    token: string | null,
    window: ObservabilityWindow,
  ): Promise<ObservabilitySnapshot> {
    await latency();
    requireDemoAdmin(token);
    const points = window === "24h" ? 24 : 12;
    const stepMs = window === "24h" ? 3_600_000 : 300_000;
    const startedAt = Date.now();
    const series = Array.from({ length: points }, (_, index) => {
      const wave = 40 + Math.round(24 * Math.sin(index / 2.2) + 14 * Math.sin(index / 5));
      const failed = index % 7 === 3 ? 6 : index % 5 === 2 ? 2 : 0;
      return {
        at: new Date(startedAt - (points - 1 - index) * stepMs).toISOString(),
        requests: wave,
        success: wave - failed,
        redirects: 0,
        clientErrors: failed,
        serverErrors: index % 11 === 6 ? 1 : 0,
        averageMs: 24 + Math.round(10 * Math.sin(index / 3)),
      };
    });
    const total = series.reduce((sum, point) => sum + point.requests, 0);
    const clientErrors = series.reduce((sum, point) => sum + point.clientErrors, 0);
    const serverErrors = series.reduce((sum, point) => sum + point.serverErrors, 0);
    const success = series.reduce((sum, point) => sum + point.success, 0);
    const seconds = window === "24h" ? 86_400 : 3_600;
    const libraryEmpty = emptyLibrary();
    const now = nowIso();
    return {
      generatedAt: now,
      window,
      server: {
        version: "0.3.2",
        commit: "demo",
        uptimeSeconds: 412_800,
        startedAt: new Date(Date.now() - 412_800_000).toISOString(),
      },
      requests: {
        total,
        perSecond: total / seconds,
        success,
        redirects: 0,
        clientErrors,
        serverErrors,
        errorRate: total === 0 ? 0 : (clientErrors + serverErrors) / total,
        averageMs: 31.4,
        p50Ms: 18,
        p95Ms: 90,
        p99Ms: 250,
      },
      series,
      topErrors: libraryEmpty
        ? []
        : [
            { method: "GET", route: "/api/games/{id}", status: 404, count: 6 },
            { method: "POST", route: "/api/webhooks/{id}/test", status: 502, count: 2 },
          ],
      active: {
        scans: 0,
        ingestRunning: libraryEmpty ? 0 : 1,
        ingestQueued: libraryEmpty ? 0 : 2,
        downloads: libraryEmpty ? 0 : 1,
        integrityRunning: false,
      },
      database: {
        ok: true,
        backend: "sqlite",
        sizeBytes: 284 * MB,
        latencyMs: 1.2,
        connections: 4,
        idleConnections: 3,
        maxConnections: 5,
      },
      storage: {
        backend: "local",
        disk: {
          dataFreeBytes: 84 * GB,
          gamesFreeBytes: 512 * GB,
          mediaFreeBytes: 84 * GB,
        },
        media: { files: libraryEmpty ? 0 : 1284, bytes: libraryEmpty ? 0 : 3 * GB },
        saves: { snapshots: libraryEmpty ? 0 : 42, bytes: libraryEmpty ? 0 : 640 * MB },
        backups: {
          archives: 3,
          bytes: 12 * GB,
          latestAt: new Date(Date.now() - 86_400_000).toISOString(),
        },
        roots: libraryEmpty
          ? []
          : [
              { label: "Library", enabled: true, available: true, versions: 128, lastError: null },
              { label: "ROMs", enabled: true, available: true, versions: 24, lastError: null },
            ],
      },
      recentEvents: libraryEmpty
        ? []
        : [
            {
              id: 9,
              action: "game.ingested",
              actorKind: "user",
              targetType: "game",
              targetId: "41",
              createdAt: now,
            },
            {
              id: 8,
              action: "library.scan_completed",
              actorKind: "system",
              targetType: "library",
              targetId: null,
              createdAt: new Date(Date.now() - 3_600_000).toISOString(),
            },
            {
              id: 7,
              action: "user.login",
              actorKind: "user",
              targetType: "user",
              targetId: "1",
              createdAt: new Date(Date.now() - 7_200_000).toISOString(),
            },
          ],
      webhooks: {
        pending: libraryEmpty ? 0 : 1,
        failed: libraryEmpty ? 0 : 1,
        recentFailures: libraryEmpty
          ? []
          : [
              {
                id: 3,
                event: "game.ingested",
                statusCode: 502,
                attempts: 3,
                lastError: "The endpoint answered 502 Bad Gateway",
                nextAttemptAt: new Date(Date.now() + 600_000).toISOString(),
              },
            ],
      },
      integrity: {
        last: libraryEmpty
          ? null
          : {
              id: 2,
              status: "completed",
              findings: 1,
              startedAt: new Date(Date.now() - 43_200_000).toISOString(),
              finishedAt: new Date(Date.now() - 43_100_000).toISOString(),
            },
        recentFindings: libraryEmpty
          ? []
          : [
              {
                kind: "missing",
                targetType: "archive",
                targetId: "41",
                detail: "The archive for this version is gone from the library root",
                createdAt: new Date(Date.now() - 43_100_000).toISOString(),
              },
            ],
      },
      prometheus: { endpoint: "/metrics", tokenProtected: false },
    };
  },

  /* collections */
  async installed(): Promise<InstalledGame[]> {
    return [];
  },


  /* sessions */
  async listSessions(token: string | null): Promise<AuthSession[]> {
    await latency();
    const user = currentUser(token);
    const now = new Date().toISOString();
    return [
      {
        id: 1,
        userAgent: navigator.userAgent,
        ip: "127.0.0.1",
        createdAt: now,
        lastSeenAt: now,
        expiresAt: new Date(Date.now() + 7 * 24 * 3600_000).toISOString(),
        revokedAt: null,
        device: "This browser",
        current: true,
      },
      ...(user.role === "admin"
        ? []
        : []),
    ];
  },

  async revokeSession(token: string | null, id: number): Promise<void> {
    await latency();
    currentUser(token);
    if (id === 1) fail(400, "session_current", "Sign out to revoke the current session");
  },

  async revokeOtherSessions(token: string | null): Promise<{ revoked: number }> {
    await latency();
    currentUser(token);
    return { revoked: 0 };
  },

  /* second factor (#166) */
  async mfaStatus(token: string | null): Promise<MfaStatus> {
    await latency();
    currentUser(token);
    return {
      enabled: false,
      recoveryCodesRemaining: 0,
      enabledAt: null,
      methods: [],
      pending: false,
    };
  },

  async startTotpEnrollment(token: string | null): Promise<TotpEnrollment> {
    await latency();
    const user = currentUser(token);
    const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
    return {
      secret,
      otpauthUri: `otpauth://totp/Ludex:${user.username}?secret=${secret}&issuer=Ludex&algorithm=SHA1&digits=6&period=30`,
      issuer: "Ludex",
      account: user.username,
      digits: 6,
      period: 30,
    };
  },

  async activateTotp(token: string | null, code: string): Promise<TotpActivated> {
    await latency();
    currentUser(token);
    if (!/^\d{6}$/.test(code.trim())) fail(401, "invalid_mfa_code", "That code is not valid");
    return {
      mfa: {
        enabled: true,
        recoveryCodesRemaining: 10,
        enabledAt: new Date().toISOString(),
        methods: ["totp", "recovery_codes"],
        pending: false,
      },
      recoveryCodes: Array.from({ length: 10 }, (_, index) => `DEMO${index}-CODE${index}`),
    };
  },

  async disableMfa(token: string | null): Promise<MfaStatus> {
    await latency();
    currentUser(token);
    return {
      enabled: false,
      recoveryCodesRemaining: 0,
      enabledAt: null,
      methods: [],
      pending: false,
    };
  },

  async regenerateRecoveryCodes(token: string | null): Promise<RecoveryCodes> {
    await latency();
    currentUser(token);
    return { codes: Array.from({ length: 10 }, (_, index) => `DEMO${index}-CODE${index}`) };
  },

  /* invitations (#166) */
  async listInvitations(token: string | null): Promise<Invitation[]> {
    await latency();
    const user = currentUser(token);
    if (user.role !== "admin") fail(403, "forbidden", "Administrator role required");
    return [];
  },

  async createInvitation(
    token: string | null,
    body: { role?: Role; email?: string | null; note?: string | null; expiresInDays?: number; maxUses?: number },
  ): Promise<CreatedInvitation> {
    await latency();
    const user = currentUser(token);
    if (user.role !== "admin") fail(403, "forbidden", "Administrator role required");
    const now = new Date();
    const invitation: Invitation = {
      id: Date.now(),
      role: body.role ?? "user",
      email: body.email ?? null,
      note: body.note ?? null,
      createdBy: user.id,
      createdByUsername: user.username,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + (body.expiresInDays ?? 7) * 86_400_000).toISOString(),
      maxUses: body.maxUses ?? 1,
      uses: 0,
      lastUsedAt: null,
      revokedAt: null,
      status: "pending",
      path: "/register",
    };
    const inviteToken = `demo-invite-${Date.now()}`;
    return { invitation, token: inviteToken, path: `/register?invite=${inviteToken}` };
  },

  async revokeInvitation(token: string | null): Promise<void> {
    await latency();
    const user = currentUser(token);
    if (user.role !== "admin") fail(403, "forbidden", "Administrator role required");
  },

  async previewInvitation(inviteToken: string): Promise<InvitationPreview> {
    await latency();
    if (!inviteToken) fail(404, "invitation_not_found", "This invitation link is not valid");
    return {
      role: "user",
      email: null,
      note: null,
      expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      requiresPassword: true,
    };
  },

  async acceptInvitation(
    inviteToken: string,
    body: { username: string; password: string },
  ): Promise<AuthResult> {
    await latency();
    if (!inviteToken) fail(404, "invitation_not_found", "This invitation link is not valid");
    const user = users[0];
    if (!user) fail(409, "setup_required", "This server has no accounts yet");
    return { token: `mock.${user.id}.${Date.now()}`, user: { ...user, username: body.username } };
  },

  async resetUserPassword(token: string | null): Promise<ResetPasswordResult> {
    await latency();
    const user = currentUser(token);
    if (user.role !== "admin") fail(403, "forbidden", "Administrator role required");
    return {
      username: "demo",
      password: "GeneratedDemoPassword123",
      revoked: 1,
      mustChangePassword: true,
    };
  },

  /* resumable uploads */
  async listRomRoots(token: string | null): Promise<RomRootOption[]> {
    await latency();
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    return [{ id: 1, label: "ROM library" }];
  },

  async initUpload(
    token: string | null,
    body: {
      fileName: string;
      size: number;
      sha256?: string | null;
      kind?: "game" | "rom";
      rootId?: number | null;
    },
  ): Promise<UploadSession> {
    await latency();
    const user = currentUser(token);
    if (user.role === "user") fail(403, "forbidden", "Editor role required");
    const chunkSize = 8 * 1024 * 1024;
    const now = new Date().toISOString();
    const upload: UploadSession = {
      id: `demo-upload-${Date.now().toString(36)}`,
      fileName: body.fileName,
      size: body.size,
      sha256: body.sha256 ?? null,
      chunkSize,
      totalParts: Math.max(1, Math.ceil(body.size / chunkSize)),
      receivedBytes: 0,
      receivedParts: [],
      kind: body.kind ?? "game",
      rootId: body.rootId ?? null,
      status: "open",
      createdAt: now,
      updatedAt: now,
      gameId: null,
      versionId: null,
      error: null,
    };
    demoUploads.set(upload.id, upload);
    return clone(upload);
  },

  async getUpload(token: string | null, id: string): Promise<UploadSession> {
    await latency();
    currentUser(token);
    const upload = demoUploads.get(id);
    if (!upload) fail(404, "upload_not_found", "Upload not found");
    return clone(upload);
  },

  async uploadPart(
    token: string | null,
    id: string,
    part: number,
    chunk: Blob,
    onProgress?: (loaded: number) => void,
  ): Promise<UploadPartResponse> {
    currentUser(token);
    const upload = demoUploads.get(id);
    if (!upload) fail(404, "upload_not_found", "Upload not found");
    await sleep(220);
    onProgress?.(chunk.size);
    if (!upload.receivedParts.includes(part)) {
      upload.receivedParts = [...upload.receivedParts, part].sort((a, b) => a - b);
      upload.receivedBytes += chunk.size;
    }
    upload.updatedAt = new Date().toISOString();
    return {
      id,
      part,
      receivedBytes: upload.receivedBytes,
      receivedParts: upload.receivedParts.length,
      totalParts: upload.totalParts,
    };
  },

  async completeUpload(token: string | null, id: string): Promise<CompleteUploadResponse> {
    await latency();
    currentUser(token);
    const upload = demoUploads.get(id);
    if (!upload) fail(404, "upload_not_found", "Upload not found");
    if (upload.receivedParts.length !== upload.totalParts) {
      fail(400, "upload_incomplete", "Some chunks are still missing");
    }
    const game = visibleGames()[0];
    upload.status = "complete";
    upload.gameId = game?.id ?? 1;
    upload.versionId = game?.versions[0]?.id ?? 1;
    upload.updatedAt = new Date().toISOString();
    return {
      id,
      gameId: upload.gameId,
      versionId: upload.versionId,
      fileName: upload.fileName,
      size: upload.size,
      sha256: upload.sha256,
      romIdentity:
        upload.kind === "rom"
          ? {
              platform: "n64",
              gameCode: "NZLE",
              headerTitle: "Demo ROM",
              region: "USA",
              revision: 0,
              byteOrder: "bigEndian",
              canonicalSha256: upload.sha256,
              confidence: "certain",
            }
          : null,
    };
  },

  async cancelUpload(token: string | null, id: string): Promise<void> {
    await latency();
    currentUser(token);
    demoUploads.delete(id);
  },

};
