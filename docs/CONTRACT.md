# Ludex API + desktop contract (v0.4)

Single source of truth for the server, web UI and Tauri shell. All JSON is
`camelCase`. All routes are under `/api` unless stated. Auth is
`Authorization: Bearer <jwt>` or, for integrations, `Authorization: Bearer
ldx_<token>` (an API key) except public routes.

## Errors

```json
{ "error": { "code": "invalid_credentials", "message": "Invalid username or password" } }
```

HTTP status is meaningful: 400 validation, 401 unauthenticated, 403 forbidden,
404 not found, 409 conflict, 422 semantic, 429 rate limited, 500 internal.

## Types

```ts
type Role = "admin" | "editor" | "user";
type ProgressState =
  | "unplayed" | "playing" | "completed" | "abandoned" | "onHold" | "planToPlay";

interface User {
  id: number; username: string; email: string | null; role: Role;
  activated: boolean; avatarUrl: string | null; createdAt: string;
  /** Identity source. `oidc` accounts are linked to an identity provider. */
  source: "local" | "oidc";
  /** Issuer of the linked provider; `null` for local accounts. */
  oidcIssuer: string | null;
  /** Maximum age rating this account may access; `null` = unrestricted (#39). */
  ageLimit: number | null;
  /** When the first-run wizard was completed or dismissed (#119). */
  onboardingCompletedAt: string | null;
  /** Canonical wizard step to resume at (#119), 0..=20. */
  onboardingStep: number;
  /** Interface language (#188); null/empty inherits the server/browser. */
  locale: string | null;
}

interface GameSummary {
  id: number; title: string; sortTitle: string; releaseDate: string | null;
  coverUrl: string | null; backgroundUrl: string | null; rating: number | null;
  genres: string[]; earlyAccess: boolean;
  /** Available archives; missing rows are excluded (#210). */
  versionCount: number;
  availableVersionCount: number;
  missingVersionCount: number;
  /** available | partially_missing | missing (#210). */
  status: "available" | "partially_missing" | "missing";
  totalSize: number;
  state: ProgressState; minutesPlayed: number; bookmarked: boolean;
  lastPlayedAt: string | null; maxPlayers: number | null;
  /** `game` for an archive, `rom` for an emulator ROM (#52). */
  kind: "game" | "rom";
  /** Platform slug for a ROM entry (`snes`, `gba`, …); null otherwise. */
  platform: string | null;
  /** Per-game emulator override; null uses the platform default. */
  emulatorId: number | null;
  /** Present only when the row came from a search (`q`). */
  matchedField?: "title" | "sortTitle" | "altTitle";
  matchedTitle?: string; matchScore?: number;
}

interface GameVersion {
  id: number; fileName: string; size: number; version: string | null;
  releaseDate: string | null; earlyAccess: boolean;
  /** Cheap archive fingerprint (`sha256-sample:<hex>`), null until computed. */
  archiveHash: string | null;
  /** Archive container the server detected (`zip`, `7z`, `rar`, `exe`, …);
   *  null when it cannot tell (#226). */
  archiveFormat: string | null;
  /** True when the server can serve this archive as a per-entry stream (#226).
   *  False means the app downloads the whole archive, then extracts it. */
  streamSupported: boolean;
  /** Full SHA-256 of the archive bytes (#216); null while a legacy row awaits
   *  the background backfill. Verified by the desktop before extraction. */
  contentSha256: string | null;
  /** Last time the version row changed (indexed, renamed or re-hashed). */
  updatedAt: string | null;
  /** The archive vanished at the last scan; a scan never deletes the row (#210). */
  missing?: boolean;
  /** The library root holding the archive was offline at the last scan (#210). */
  rootUnavailable?: boolean;
  downloadUrl: string; // /api/games/{id}/download?versionId={id}
}

/** Newest available version, used by desktop clients to detect updates. */
interface LatestVersion {
  gameId: number; versionId: number;
  versionLabel: string | null;   // parsed from the file name
  fileName: string;
  archiveHash: string | null;    // `sha256-sample:<hex>` sampled fingerprint
  contentSha256: string | null;  // full SHA-256, null while pending (#216)
  archiveSize: number;           // bytes
  updatedAt: string | null;      // RFC 3339
  earlyAccess: boolean;
  downloadUrl: string;
}

/** Header identity of a ROM entry (v1.0), read from the file bytes. */
interface RomIdentityInfo {
  /** Platform slug from the header (`n64`, `gba`, `nds`, `gamecube`, `snes`). */
  platform: string;
  /** Game code (`NZLE`, `AXVE`, `GALE01`); null when the header has none. */
  gameCode: string | null;
  /** Internal header title, trimmed; null when absent. */
  headerTitle: string | null;
  /** Region decoded from the header (`USA`, `Japan`, `Europe`, …). */
  region: string | null;
  /** Header revision byte; null when absent or erased (0xFF). */
  revision: number | null;
  /** N64 dump order: bigEndian (.z64), byteSwapped (.v64), wordSwapped (.n64). */
  byteOrder: "bigEndian" | "byteSwapped" | "wordSwapped" | null;
  /** SHA-256 of the normalised dump: every N64 byte order of one cartridge
   *  agrees, and an SNES copier header is stripped. Null when not hashed. */
  canonicalSha256: string | null;
  /** How much the header fields can be trusted. */
  confidence: "guess" | "likely" | "certain";
}

/** Identity of a `.nup` container (Nintendo Switch 2), read from its bytes. */
interface NupIdentityInfo {
  /** NUP format major from the fourth magic byte (always 1 today). */
  formatMajor: number;
  /** NSO module id of the chosen `exefs/main`, 64 lowercase hex digits. */
  buildId: string | null;
  /** Every package, in table-of-contents order. */
  titles: Array<{
    /** Package kind: 0 base, 1 update, 2 add-on. */
    kind: number;
    /** 64-bit title id, uppercase hex, zero-padded to 16 digits. */
    id: string;
    /** Raw package version, opaque: never split into major/minor/micro. */
    version: number;
  }>;
}

/** One verified recomp / native-port project from the vendored core catalog. */
interface RecompEntry {
  /** Stable kebab-case id (`longshot-oot-switch2`). */
  id: string;
  title: string;
  /** Platform slug (`n64`, `switch2`). */
  platform: string;
  /** `cli` when the project publishes a check/build command line the desktop
   *  can drive, `guide` when only manual steps are documented. Only `cli`
   *  entries may offer an automated setup (`docs/RECOMP-BUILD.md`). */
  automation: "cli" | "guide";
  project: { name: string; host: string; repo: string; license: string };
  /** Accepted fingerprints; at least one is set. */
  match: {
    buildIdPrefix: string | null;    // .nup NSO module id prefix, lowercase hex
    gameCode: string | null;         // N64 cartridge code (`NBKE`, `NZSE`)
    canonicalSha256: string | null;  // dump-independent SHA-256
    titleId: string | null;          // Switch program id, uppercase hex
  };
  toolchain: {
    kind: "builder" | "launcher" | "runtime-extract";
    /** Support-check command; `{game}` is the dump path. Empty when undocumented. */
    check: string[];
    /** Build command; `{game}` and `{profile}` are placeholders. */
    build: string[];
    requirements: string[];
  };
  notes: string;
}

/** Whether the stored dump is a build the project supports. */
type RecompVerdict = "supported" | "differentBuild" | "unknown";

interface RecompCandidate {
  entry: RecompEntry;
  verdict: RecompVerdict;
  /** One sentence: which fingerprint matched, or which one differs. */
  reason: string;
}

interface GameVideo {
  title: string;
  url: string;
  thumbnailUrl: string | null;
  /** YouTube id for IGDB trailers; null for direct file URLs. */
  videoId?: string | null;
  /** "youtube" or "file". */
  provider?: string | null;
}

interface GameDetail extends GameSummary {
  description: string | null;
  screenshots: string[]; // media URLs
  /** Deprecated alias of `videos`, kept for v0.2 clients. */
  trailers: GameVideo[];
  /** Trailers and other videos, with provider metadata. */
  videos: GameVideo[];
  developers: string[]; publishers: string[]; tags: string[]; ageRating: number | null;
  provider: { slug: string; id: string; url: string | null } | null;
  altTitles: string[];
  versions: GameVersion[];          // available archives only
  /** Rows whose archive is missing or whose root is offline (#210). */
  missingVersions: GameVersion[];
  /** Header identity for `kind = "rom"`; null for archives and for ROMs the
   *  scanner could not identify (truncated/forged header). */
  romIdentity: RomIdentityInfo | null;
  /** `.nup` identity for a Nintendo Switch 2 `kind = "rom"`; null for
   *  archives, cartridges and containers the scanner could not identify. */
  nupIdentity: NupIdentityInfo | null;
  /** Pinned version for downloads, installs and update checks; null = newest. */
  defaultVersionId: number | null;
  launch: {
    executable: string | null; parameters: string | null;
    installerExecutable: string | null; installerParameters: string | null;
    uninstallerExecutable: string | null; uninstallerParameters: string | null;
  };
}

interface NewsPost {
  id: number; title: string; body: string; author: string;
  createdAt: string; updatedAt: string;
}

interface IngestJob {
  id: string; title: string; url: string | null;
  status: "queued" | "downloading" | "verifying" | "done" | "error" | "cancelled";
  fileName: string | null; downloadedBytes: number; totalBytes: number | null;
  speedBps: number; attempt: number; error: string | null;
  createdAt: string; updatedAt: string;
}

interface ScanStatus {
  running: boolean; startedAt: string | null; finishedAt: string | null;
  scanned: number; added: number; updated: number; removed: number;
  metadataPending: number; errors: string[];
}
```

## Public

| Method | Route | Response |
|---|---|---|
| GET | `/api/health` | `{ status: "ok", version, uptimeSeconds }` |
| GET | `/api/health/details` | database/disk/library/ingest/watcher/integrity details (`HealthDetails`); public, no paths or secrets |
| GET | `/api/setup/status` | `{ needsSetup: boolean, serverName: string, version: string }` |
| POST | `/api/setup` | body `{ username, password, serverName? }` → `{ token, user }`; 409 if users exist |
| GET | `/api/media/{name}` | cached image/file (public, immutable cache headers) |
| GET | `/api/config` | `{ serverName, version, features: { igdb, steam, ingest, localMode, oidc, archiveSha256 }, maxUploadBytes, oidcDisplayName, defaultLocale, parallelPartsMax }` (public, used by setup/login). `features.archiveSha256` is `true` in this build: version payloads carry `contentSha256` and download/stream responses the `X-Ludex-Archive-Sha256` header (#216). `features.oidc` and `oidcDisplayName` reflect the live OIDC client, so a saved admin configuration applies without a restart; `defaultLocale` is the admin interface default (`""` = System/English, #188). `parallelPartsMax` (8) is the largest part count one download job may open (#217) |
| GET | `/api/desktop/download` | latest stable desktop installers as links (`DesktopDownload`); optional `?platform=windows\|linux\|macos`, see *Desktop download page (#164)* |
| GET | `/api/share/{token}` | public share page (`ShareView`); see *Share links (#9)* |
| POST | `/api/share/{token}/access` | exchange a share link for a 15-minute download ticket; see *Share links (#9)* |
| GET | `/api/share/collection/{token}` | public collection page (`CollectionShareView`, metadata only); see *Shareable collections (#173)* |
| POST | `/api/share/collection/{token}/access` | unlock a password-protected collection page → `CollectionShareView`; see *Shareable collections (#173)* |

```ts
interface HealthDetails {
  status: "ok" | "degraded";       // degraded when SELECT 1 fails
  version: string;
  commit: string;                  // LUDEX_GIT_COMMIT, or "unknown"
  uptimeSeconds: number;
  database: {
    ok: boolean;
    backend: "sqlite" | "postgres";
    sizeBytes: number;
    connections: number;
    idleConnections: number;
    maxConnections: number;
  };
  disk: { dataFreeBytes: number; gamesFreeBytes: number; mediaFreeBytes: number };
  library: {
    games: number; versions: number; rootsTotal: number; rootsAvailable: number;
    mediaFiles: number; mediaBytes: number;
  };
  ingest: {
    queued: number; running: number; failed: number;
    done: number; cancelled: number; total: number;
  };
  watcher: {
    enabled: boolean; pending: boolean; roots: number;
    lastEventAt: string | null; lastError: string | null;
  };
  integrity: {
    id: number; status: "completed" | "failed"; findings: number;
    startedAt: string | null; finishedAt: string | null;
  } | null;
  storageBackend: "local" | "s3";
}
```

`/api/health/details` never returns filesystem paths, credentials or bucket
keys. It is safe for uptime monitors and dashboards.

## Desktop download page (#164)

`GET /api/desktop/download` powers the public `#/download` page. It is
unauthenticated (a visitor who cannot sign in yet still needs the client),
returns links only, and never proxies a binary: the browser downloads straight
from the release assets. The parsed release document is cached in-process for
ten minutes, so a shared NAT or a busy page does not spend GitHub's
unauthenticated rate limit. The global per-IP API limiter still applies.

| Method | Route | Notes |
|---|---|---|
| GET | `/api/desktop/download?platform=windows\|linux\|macos` | `platform` is optional; omitted lists every asset, an unknown value answers 400 `invalid_platform` |

```ts
interface DesktopAsset {
  platform: "windows" | "linux" | "macos";
  kind: "installer" | "appimage" | "deb" | "rpm" | "dmg";
  name: string;                     // release asset file name
  url: string;                      // https release asset, or the configured mirror
  sizeBytes: number;
  sha256: string | null;            // set when the release publishes SHA256SUMS
}

interface DesktopDownload {
  channel: "stable";
  source: "github" | "mirror" | "cache" | "fallback";
  stale: boolean;                   // cache/fallback answer that could not be refreshed
  version: string | null;           // "0.3.2" (no leading v)
  tag: string | null;               // "v0.3.2"
  releasedAt: string | null;        // RFC 3339
  releaseUrl: string;               // always present, even offline
  notes: string | null;             // first paragraph, plain text, bounded
  checksumsUrl: string | null;      // SHA256SUMS asset when published
  platform: "windows" | "linux" | "macos" | null; // echo of the query
  recommended: DesktopAsset | null; // best installer for `platform`
  assets: DesktopAsset[];
}
```

- Updater artifacts (`*.sig`, `latest.json`, `*.tar.gz`, `*.nsis.zip`) are never
  listed as installers. Windows `.exe`/`.msi`, Linux `.AppImage`/`.deb`/`.rpm`
  and macOS `.dmg`/`.pkg` are.
- `recommended` prefers the one-file installer: `setup.exe`, `.AppImage`, `.dmg`,
  then `.deb`, then `.rpm`.
- **Offline / rate-limited upstream.** The endpoint still answers `200`:
  `source: "cache"` with `stale: true` when a previous answer exists, otherwise
  `source: "fallback"` with no assets and the configured release page in
  `releaseUrl`. A visitor never sees a broken button.
- **No credentials.** The request to the releases API carries no `Authorization`
  header and no token is read from the environment; a public GitHub quota is all
  the feature needs.
- **Checksums.** When the release publishes a release-wide `SHA256SUMS` (or
  `SHA256SUMS.txt`) asset, it is fetched once per cache window and parsed;
  matching assets get `sha256`, and `checksumsUrl` links the file. Per-asset
  `*.sha256` files (the server tarball publishes one) are not treated as a
  manifest.
- **Security.** Only absolute `http(s)` URLs from the upstream are emitted;
  `javascript:`, `data:` and malformed URLs are dropped.
- The SPA route `#/download` lives **outside** the auth gate. It detects the
  visitor's OS for the primary button, lists every platform, and shows a
  "open this address on your PC" card on phones. The in-app "Get the desktop
  app" prompt is client-side only: once per session ("Not now" is stored in
  `sessionStorage`), permanently hidden with "Don't show again"
  (`localStorage`), and never rendered inside Tauri or an installed PWA.

## Auth

| Method | Route | Notes |
|---|---|---|
| POST | `/api/auth/login` | `{ username, password }` → `{ token, user }`, or `{ mfaRequired: true, challengeToken }` when a second factor is on (#166) |
| POST | `/api/auth/login/mfa` | `{ challengeToken, code }` → `{ token, user }`; the only way a 2FA account gets a session (#166) |
| GET | `/api/auth/mfa` | second-factor status of the account (#166) |
| POST | `/api/auth/mfa/totp/enroll` | start a TOTP enrolment; the secret is returned **once** (#166) |
| POST | `/api/auth/mfa/totp/activate` | `{ code }` → `{ mfa, recoveryCodes }`; codes are shown once (#166) |
| POST | `/api/auth/mfa/disable` | `{ password }` → `{ mfa }`; signs out other devices (#166) |
| POST | `/api/auth/mfa/recovery-codes` | `{ password }` → `{ codes }`; replaces the previous set (#166) |
| GET | `/api/auth/me` | `{ user }` |
| POST | `/api/auth/logout` | 204 (client discards token) |
| POST | `/api/auth/change-password` | `{ currentPassword, newPassword }` |
| PUT | `/api/auth/onboarding` | `{ completed?, step? }` → `{ user }`; self-service wizard preference, see *Onboarding (#119)* |
| POST | `/api/auth/desktop-handoff` | session + `write` scope; `{ state }` → `{ expiresAt }`; binds the calling web session to a desktop sign-in, see *Desktop web handoff (#157)* |
| POST | `/api/auth/desktop-handoff/claim` | public; `{ state }` → `{ code, expiresAt }` **once**; 410 `handoff_unavailable` when unknown, expired or used |
| POST | `/api/auth/device` | public; `{}` → `{ code, state, expiresAt, intervalSeconds }`; 6-char unambiguous code, 5 min pairing window, 10 creations/IP/min — see *Device pairing (M6-B)* |
| POST | `/api/auth/device/approve` | session + `write` scope; `{ code }` → `{ expiresAt }`; binds the code's state to the calling account exactly like `desktop-handoff`; 410 `device_unavailable` (unknown/expired/malformed, indistinguishable), 409 `device_state_conflict` (approved for another account), 12 approvals/account/min |
| POST | `/api/account/avatar` | authenticated, `write` scope; multipart field `file` (PNG/JPEG/WebP, ≤2 MiB, ≤4096×4096) → updated `User`; see *Account avatars (#183)* |
| DELETE | `/api/account/avatar` | clears `users.avatar_path`, deletes the managed file → updated `User` |
| PATCH | `/api/account/profile` | authenticated, `write` scope; `{ locale?: string \| null }` → updated `User`; see *Interface language (#188)* |
| GET | `/api/account/preferences` | authenticated, `read` scope; → `{ document, revision, schemaVersion, updatedAt }`; `document` is `null` and `revision` 0 until the account syncs; `Cache-Control: private, no-store` and `ETag: "<revision>"`; see *Account preference sync (#201)* |
| PUT | `/api/account/preferences` | authenticated, `write` scope; `If-Match: "<revision>"` (or `*`) required; `{ document, schemaVersion? }` → the stored document; 409 `revision_conflict` with the current `revision` on a stale write |
| PATCH | `/api/account/preferences` | authenticated, `write` scope; `If-Match` required; `{ patch, schemaVersion? }` deep-merges the fragment, validates the result and bumps the revision |
| DELETE | `/api/account/preferences` | authenticated, `write` scope; deletes the account document (reset). An `If-Match` revision is honoured when present, so a stale device cannot wipe a newer document |

### Account avatars (#183)

Any authenticated account can set its own logo. The server never trusts the
client MIME type or the file name: PNG, JPEG and WebP are recognised by their
magic bytes, a known extension must agree with the sniffed format, and the
pixel dimensions are read from the image header (PNG, JPEG SOF, WebP VP8/VP8L/
VP8X). SVG, HTML, GIF and unknown payloads are rejected with 400
`invalid_avatar_type`; payloads above 2 MiB get 413 `avatar_too_large`, and
headers above 4096×4096 get 400 `invalid_avatar_dimensions`.

The file is stored in the media directory as
`avatar-<user-id>-<sha256>.<png|jpg|webp>` and served by the public
`/api/media/{name}` route. The name is content-addressed, so a new upload
changes `avatarUrl` immediately; the previous `avatar-*` file of that account
is deleted after the row is updated. Artwork and provider images are never
touched by the delete path. Both endpoints return the refreshed `User`
serializer and write one `user.avatar_updated` audit event (format,
dimensions, bytes, SHA-256 — never a path).


### Interface language (#188)

The language follows the account, with an explicit per-device escape hatch.

- `users.locale` is nullable; `NULL`/`""` means inherit. Values are canonical
  codes from `apps/web/src/locales/manifest.json`, validated against the same
  95 % coverage gate the picker uses: unknown codes return 400
  `invalid_locale`, registered-but-gated ones (including `en-XA`) return 400
  `locale_unavailable`. The server embeds both locale JSON files at build time,
  so it cannot drift from the picker.
- `PATCH /api/account/profile { locale }` writes the preference. An absent
  field leaves it untouched; `null` or `""` clears it. `User.locale` is carried
  by `/api/me`, login, MFA login, OIDC exchange, invitation acceptance and the
  user list, so a client never needs a second `/api/me` round-trip after
  sign-in.
- `settings.default_locale` is the administrator default, managed through
  `PUT /api/admin/server` with the same validation. `""` clears it. It is
  published as `defaultLocale` in `GET /api/config`, which is public, so the
  login/setup screens honour it before an account exists.
- Resolution order in the web client: explicit device override
  (`localStorage["ludex.locale"]`) → account locale → server default →
  `navigator.languages` → `en`. The picker always shows the effective value and
  its source; below-the-gate locales stay visible but disabled with their
  coverage reason. Choosing a language saves to the account and applies
  immediately; "Only this device" writes the local override instead.
- The desktop mirrors the account locale into `settings.json.uiLanguage` after
  sign-in (`set_config_sync_defaults`), so a game launch uses the same language
  as the interface; the web caches the account/server values in `localStorage`
  for offline boots.

### Account preference sync (#201)

Account-level settings follow the user across browsers and devices through one
validated JSON document; genuinely device-specific settings never enter it.

- **Model.** `user_preferences` is one row per account: `document_json`,
  `schema_version` (currently `1`), `revision` and `updated_at`. The row is
  created on the first write and deleted by a reset. `ON DELETE CASCADE` ties it
  to the account.
- **Allowlist.** Only `theme` (`selection`, `accent`, `tint`), `bigPicture`
  (`layout`, `sound`, `haptics`), `library` (`view`) and `updates` (`prompt`,
  `notifications`) are accepted; any other key, at any depth, is 400
  `unknown_preference_key`. `updates.notifications` is `app-and-os` (default),
  `app` or `off`; `off` hides the notice and the OS banner but never the badge
  or the update center (#213).
  Values are typed and canonicalised (hex colours lowercased, enums checked);
  `theme.selection` is a built-in id, `system` or `custom:<hash>`, which keeps
  URLs, paths and token-shaped strings out by construction. An unknown
  `schemaVersion` is 400 `unsupported_schema_version`.
- **Limits.** The canonical document is capped at 64 KiB (413
  `preferences_too_large`); a declared `Content-Length` above that plus framing
  is rejected before parsing.
- **Concurrency.** `GET` returns the current `revision` (0 when absent) and an
  `ETag: "<revision>"`. `PUT`/`PATCH` require `If-Match` (428
  `precondition_required` otherwise) and answer 409 `revision_conflict` with the
  current `revision` in the body when another device wrote first; `If-Match: *`
  is the explicit "overwrite anyway" escape hatch. The conditional `UPDATE ...
  WHERE revision = ?` and the unique row per account close the read/write race
  on both backends.
- **Reset.** `DELETE` removes the row; clients fall back to their defaults and
  the next write starts at revision 1. Local device files and caches are not
  touched.
- **Caching and audit.** Every response carries `Cache-Control: private,
  no-store`. A write or reset emits `user.preferences_updated` with the
  revision, schema version, key names and byte size — never the values.
- **Client.** `PreferencesProvider` sits above the router. It boots from a
  per-account, per-server cache, fetches the document and applies it; a first
  sign-in with no server document uploads the device's account-scoped values
  instead of resetting the theme. Writes are optimistic and debounced (~700 ms),
  carry the revision and retry after a network failure (queued offline and
  flushed on `online`/visibility). A 409 stops the automatic retry and shows
  "Keep this device" / "Use the server". Signing out stops syncing and keeps the
  cache; another account uses a different cache key. The panel in Settings →
  Account shows the status, last sync, source and the reset action.
- **Device-scoped, never synced.** Install, download and temp roots, bandwidth,
  Sunshine/Moonlight paths and credentials, the controller hardware mapping
  (`profileId`), overlay settings, window chrome (native title bar, close to
  tray), server profiles and tokens, the update channel, skipped versions and
  the remind-later window. Notification kinds already live in
  `notification_prefs` and keep their own account-scoped endpoint; the
  preference document does not duplicate them.
- **Desktop mirror.** The Tauri app calls `apply_account_preferences` after a
  successful sync. It copies only the account-owned fields into
  `settings.json` (`accountTheme`, `accountBigPictureLayout`,
  `accountLibraryView`, `accountSound`, `accountHaptics`, `accountUpdatePrompt`,
  `accountUpdateNotifications`), rejects unknown keys and never overwrites
  device paths, bandwidth, overlay settings or tokens. When the webview profile is
  reset but the app data survives, the web app falls back to this mirror before
  the first server read.

### Desktop web handoff (#157)

A remote desktop server signs in **only** through its web page; the embedded
local server (mode `local`, `127.0.0.1`) keeps accepting the local connection
without a browser. The desktop app cannot receive an OIDC redirect, so the
browser hands any web session back through a short-lived, state-bound one-time
code. No local port is opened and no token ever travels in a URL. The web
sign-in itself can be password, MFA or OIDC: the handoff is provider-independent
and works on servers with no OIDC client configured.

1. The app generates a 32-byte state (`43` chars base64url or `64` hex) and
   opens `{serverUrl}/#/login?desktop_state=<state>` in the system browser
   (or `{serverUrl}/#/setup?desktop_state=<state>` when the server has no users
   yet, see *First-run setup (#175)*).
2. The web app keeps the state in `sessionStorage` across an OIDC redirect and
   reloads.
3. After a successful sign-in (password, MFA, OIDC or an already signed-in
   browser) it calls `POST /api/auth/desktop-handoff { state }` once and shows
   *"Return to Ludex; you can close this tab."*. Without `desktop_state`,
   nothing changes.
4. The app polls `POST /api/auth/desktop-handoff/claim { state }` every second
   for up to five minutes, then redeems the code through
   `POST /api/auth/oidc/exchange` — the only place a JWT is issued.

```ts
interface DesktopHandoff {           // POST /api/auth/desktop-handoff
  expiresAt: string;                 // RFC 3339, ~2 min (LUDEX_DESKTOP_HANDOFF_TTL_SECONDS)
}

interface DesktopHandoffClaim {      // POST /api/auth/desktop-handoff/claim
  code: string;                      // single-use exchange code, never a token
  expiresAt: string;
}
```

- `state` must be 43–128 characters of `A-Z a-z 0-9 - _` and is compared in
  constant time; a state already bound to another account is a `409
  handoff_state_conflict`.
- Creation requires an authenticated web session with the `write` scope (any
  sign-in method; no OIDC provider is required) and is limited to 12 handoffs
  per account per minute (`429 handoff_throttled` + `Retry-After`). Claims are
  limited to 120 per address per minute. `POST /api/auth/oidc/exchange` has no
  provider gate; `/api/auth/oidc/start` and `/api/auth/oidc/callback` still
  answer `404 oidc_disabled` when OIDC is not configured.
- Claims answer `410 handoff_unavailable` for unknown, expired and already-used
  states alike: the endpoint never reveals whether a sign-in is pending or for
  whom. The code is removed on claim, so a second claim always fails.
- Pending handoffs live in memory only (bounded to 1024 entries, lazy expiry on
  every access) and die with the process. The code expires with the handoff.
- Audited as `oidc.handoff_created`, `oidc.handoff_claimed` and
  `oidc.handoff_failed` (reason only). Neither the state nor the code is
  recorded.

### Device pairing (M6-B)

A console that boots cold (or any headless device) pairs by a short code the
player types into `#/pair` on an already signed-in browser:

1. The device calls `POST /api/auth/device` (public) and gets `{ code, state,
   expiresAt, intervalSeconds }`. The code is 6 characters from
   `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no `0/O/1/I/L` homoglyphs), generated
   crypto-randomly; the state is the same 32-byte base64url value the handoff
   uses. Pairing window: 300 s.
2. The player approves at `#/pair` → `POST /api/auth/device/approve` (session +
   `write`, 12/account/min). Approval binds the state to the account by
   inserting into the same `DesktopHandoffs` store the desktop flow uses, so
   the redeemable code carries the handoff TTL (120 s), not the pairing window.
3. The device polls `POST /api/auth/desktop-handoff/claim { state }` every
   `intervalSeconds` (never below 2 s) and redeems the code through
   `POST /api/auth/oidc/exchange` — the claim/exchange routes are unchanged and
   need no OIDC provider, so a password-only server can pair a console too.

Invariants mirror the handoff exactly: in-memory store bounded to 1024
entries, lazy expiry on every access, constant-time comparison, single-use
claim, `410 device_unavailable` for unknown/expired/malformed codes (nothing
revealed), `409 device_state_conflict` when the code is bound to another
account, creation limited to 10/IP/min (`429 device_throttled` +
`Retry-After`). Audited as `device.code_created` / `device.code_approved`;
neither code nor state is recorded. No QR is offered (no encoder exists in the
tree and M6 adds no dependency).

### First-run setup (#175)

A server with no users is finished from the web, including when a desktop app
starts the flow. The desktop wizard reads `GET /api/setup/status` and always
uses the server's real page for a remote server:

- **`needsSetup: true`** — the app opens
  `{serverUrl}/#/setup?desktop_state=<state>` (`oidc_login_start` with
  `page: "setup"`). The administrator account is created on the `/setup` page
  (`POST /api/setup`); the page keeps `desktop_state` and returns to `#/login`,
  where the fresh session is handed back through
  `POST /api/auth/desktop-handoff`. When OIDC is configured, the setup page also
  offers **Sign in with `<provider>`** while a desktop state is pending; the
  provider must be allowed to create the account and grant the administrator
  role (an admin group in the provider settings). Otherwise the callback fails
  before a session exists and the local administrator form on the page remains
  the way out.
- **Existing users** — the app opens `{serverUrl}/#/login?desktop_state=<state>`
  (`page: "login"`) and waits for the same handoff.

The Tauri app no longer renders an in-app password or administrator-creation
form for a remote server: remote sign-in is web-only. Local mode (the embedded
server on `127.0.0.1`) keeps its local connection and auto-provisioned session
without opening a browser. A plain browser first run on `#/setup` is unchanged
and shows the provider button only while a desktop state is pending.

### Onboarding preferences (#119)

The optional first-run wizard stores two preference fields on the account:

- `onboardingCompletedAt` — set when the account finishes or chooses
  "Don't show again"; `null` while the tour is pending. Sending
  `{ "completed": false }` clears it and reopens the wizard (Settings → Help,
  "Restart onboarding").
- `onboardingStep` — canonical step index, validated to **0..=20**
  (`400 invalid_onboarding_step` otherwise). The canonical order is
  `welcome`, `library`, `downloads`, `saves`, `appearance`, `admin`, `finish`;
  non-administrators skip `admin`, and the server does not interpret the index.

`PUT /api/auth/onboarding` requires an authenticated session (or an API key
with the `write` scope) and always acts on the calling account. Both fields are
omitted from `PATCH /api/users/{id}`: an administrator cannot amend another
account's wizard state through user management, and unknown fields in that
payload are ignored. New and existing accounts default to
`null` / `0`.

## Games (authenticated)

| Method | Route | Notes |
|---|---|---|
| GET | `/api/games` | query: `q`, `genre`, `state`, `bookmarked`, `earlyAccess`, `yearFrom`, `yearTo`, `players`, `playtimeMin`, `playtimeMax`, `minRating`, `provider`, `platform`, `kind` (`game\|rom`), `status` (`available` default, `missing`, `partial`, `all`; #210), `sort` (`title\|releaseDate\|rating\|addedAt\|lastPlayed\|playtime`), `order` (`asc\|desc`), `page` (1), `limit` (48, max 200) → `{ items, total, page, limit }`. The default hides games with zero available versions; `status=all` is the "show missing" view, `status=missing` its count/listing. |
| GET | `/api/games/suggest` | query: `q`, `limit` (8, max 20) → `{ query, suggestions: [{ id, title, year, coverUrl, matchedField, matchedTitle, score }] }`; top matches, best first |
| GET | `/api/games/{id}` | `GameDetail`; a `kind = "rom"` entry carries `romIdentity` (header platform, game code, title, region, revision, dump byte order, canonical SHA-256, confidence) — or `nupIdentity` (`formatMajor`, `buildId`, `titles`) for a `.nup` container — and `null` in the other field. Both are `null` when the file could not be identified |
| GET | `/api/games/{id}/recomp` | session; `{ candidates: RecompCandidate[] }`. The dump identity is read server-side from `nup_identities`/`rom_identities` (pinned version first, else the newest available), never from the client. Entries that concern the dump are returned `supported` first: `supported` when a published build-id prefix, game code or canonical SHA-256 matches (or the entry publishes no build fingerprint and only the program id/game code identifies the game); `differentBuild` when a catalogued project targets the same program/game but the stored build differs, including when no build id could be read. Unrelated entries are omitted, so an unknown ROM, an unidentified ROM, or a non-ROM game returns `{ candidates: [] }` — `unknown` is never emitted. 404 `game_not_found` for an unknown game id |
| GET | `/api/games/random` | same filters as list → `GameSummary`; 404 when empty |
| PATCH | `/api/games/{id}` | editor; editable metadata fields (`altTitles`, `players`) + `launch` object; returns `GameDetail` |
| POST | `/api/games/{id}/refresh-metadata` | editor; 202 `{ queued: true }`. The job fetches the stored provider id when one is set instead of searching by title again (#135) |
| GET | `/api/games/{id}/metadata/candidates` | editor; query `q` (defaults to the game title, 1-120 chars), `provider` (one slug), `year` → `{ query, gameId, manualFields, candidates, providers }`. Network runs only when this route is called; each provider has a 6 s deadline and its own error state |
| POST | `/api/games/{id}/metadata/apply` | editor; `{ provider, providerId, replaceManual? }` → `GameDetail`; caches the record's cover/background/screenshots/trailers, replaces title/year/description/genres/developers/publishers/rating/ageRating/maxPlayers/altTitles, always sets `provider.slug/id/url`, and emits `game.metadata_matched` |
| POST | `/api/games/{id}/download-ticket` | `{ versionId? }` → `{ url, expiresAt }` (15 min, no auth needed on the URL) |
| GET | `/api/games/{id}/download?versionId=&token=` | file stream, single Range under a matching `If-Range` (a stale/missing validator match returns the full `200`, per RFC 9110 §13.1.5), `Content-Disposition`, strong `ETag`, and `X-Ludex-Archive-Sha256: <hex>` when the version has a full hash (#216). Optional `jobId`/`partIndex` (or `X-Ludex-Job-Id`) size a parallel download; see *Parallel ranged downloads (#217)* |
| GET | `/api/games/{id}/versions/{versionId}/stream?token=` | Compatibility tar stream: an uncompressed `application/x-tar` of the archive entries, no archive stored on the client. ZIP, 7z and RAR (RAR4/RAR5) are supported; unsupported files return 415, encrypted archives return 409. Exact `Content-Length`, `X-Accel-Buffering: no`, `X-Ludex-Archive-Sha256` when known. The desktop installs through the per-entry manifest instead, because a tar cannot be checkpointed (#203). Same auth rules as download. |
| GET | `/api/games/{id}/versions/{versionId}/stream/manifest?token=` | Ordered ZIP manifest for resumable per-entry installs (#115): `{ format: "zip", entryCount, totalBytes, totalCompressedBytes, entries: [{ index, path, size, compressedSize, mode, crc32, isDir }] }`. Same auth as `/stream` (Bearer or download ticket). Non-ZIP → `415 stream_unsupported`. |
| GET | `/api/games/{id}/versions/{versionId}/stream/entries/{index}?token=` | Raw content of one ZIP entry, single HTTP `Range` supported (`206` + `Content-Range`, `416` + `Content-Range: bytes */size`). A compressed entry resumed past 1 MiB answers `409 entry_resume_restart` + `X-Ludex-Entry-Resume: restart` instead of walking the prefix; `?restart=1` serves it from byte 0 with the normal `200` (#309). `Content-Length` is exact. Unknown index → `404 entry_not_found`; directories → `404 entry_not_found`. Same auth as `/stream`. |
| GET | `/api/games/{id}/versions/latest` | preferred version (`games.defaultVersionId`, else the newest non-missing version) → `LatestVersion`; 404 `no_versions` when the game has none |
| GET | `/api/games/{id}/versions` | editor; every version, newest first, including missing archives → `GameVersionsResponse` (`gameId`, `defaultVersionId`, `versions: GameVersionInfo[]`) |
| PUT | `/api/games/{id}/versions/default` | editor; `{ versionId }` pins the version used by downloads, fresh installs and `/versions/latest`; returns `GameVersionsResponse`. Pinning an older version is a rollback and keeps newer archives available. 404 `version_not_found`, 409 `version_missing` / `root_unavailable` |
| DELETE | `/api/games/{id}/versions/{versionId}?confirm=true` | editor; deletes one archive file (local and object storage) and its row, keeps the game/metadata/saves and appends `game.version_deleted` to the audit log. 400 `confirmation_required`, 409 `version_missing`, `root_unavailable`, `version_in_use` (download or stream running) or `last_version`; when the deleted row was the default, the pin moves to the newest remaining version. Returns `{ versionId, freedBytes, defaultVersionId }` |
| DELETE | `/api/games/{id}?mode=library\|archives&confirm=true` | removes a whole game (#209, #210). `mode=library` requires editor and deletes the rows only: archives stay on disk and a scan re-adds the game. `mode=archives` requires administrator and unlinks the archive files first, then the rows. `keepFiles=true` is accepted as a legacy spelling of `mode=library`. Every file must canonicalise below its resolved library root; a symlink or a path that escapes the root is refused with `409 unsafe_path` and nothing is deleted. A file that is already gone is not an error. An offline root (`root_unavailable`) or an in-flight transfer is `409`. Requires `confirm=true` (`400 confirmation_required`), `400 mode_required` without a mode, and `404 game_not_found`. Returns `{ gameId, mode, versions, missingVersions, deletedFiles, freedBytes, keptFiles }` and appends `game.deleted` (actor, mode, paths, counts) to the audit log. Cascade: versions, progress, bookmarks, play sessions, collection entries, share links, achievements + unlocks + sources/scans, cloud-save snapshots and remote installs. Kept: the activity feed and notifications (game id set to null), audit logs, health findings, uploads and provider fetches. |
| GET | `/api/games/{id}/versions/{versionId}/local-path` | embedded/local mode + loopback only → `{ path }`, else 404 |

### Recomp / native-port candidates

`GET /api/games/{id}/recomp` tells a dump that the server already identified
whether a native port targets it. The catalog is vendored in
`crates/ludex-core/data/recomp-catalog.json` and embedded with `include_str!`,
so the server and the desktop read the same facts; it carries only claims
verified against the project's own repository, documentation or release API
(as of 2026-12-02: Longshot, Recompia, the Xenoblade Chronicles 2 Switch 2
Edition port, and the N64 decompilation ports matched by US game code).
`RecompMatch.verdict` is a verdict on the stored dump, not on the game: a
different `.nup` build of the right program is `differentBuild`, not
`supported`. `automation` separates what the desktop may drive from what only a
guide can describe: `cli` requires `toolchain.check` and `toolchain.build`
(Longshot today), `guide` covers every project with no supported command line.
Only `cli` entries may offer an automated setup; the desktop flow is frozen in
`docs/RECOMP-BUILD.md`. The matcher is pure and lives in `ludex_core::recomp`;
`validate` checks ids, required fields, the automation mode and command vectors
before a catalog update ships.

### Version management and rollback (#168)

Every archive a game owns stays a first-class row. `GET /api/games/{id}/versions`
returns all of them, including missing rows, so an editor can see what happened
instead of watching an archive disappear:

```ts
interface GameVersionInfo {
  id: number;
  fileName: string;
  size: number;
  version: string | null;
  releaseDate: string | null;
  earlyAccess: boolean;
  archiveHash: string | null;   // `sha256-sample:<hex>` when computed
  archiveFormat: string | null; // `zip`, `7z`, `rar`, `exe`, …; null when unknown (#226)
  streamSupported: boolean;     // per-entry stream usable for this archive (#226)
  contentSha256: string | null; // full SHA-256, null while pending (#216)
  indexedAt: string | null;     // first scan that indexed the row
  updatedAt: string | null;     // last rename/re-hash/scan touch
  missing: boolean;             // file vanished; row kept for history
  rootUnavailable: boolean;     // library root offline
  downloadUrl: string;
}

interface GameVersionsResponse {
  gameId: number;
  defaultVersionId: number | null;
  versions: GameVersionInfo[];  // newest first
}
```

`defaultVersionId` is the preferred version: `POST /api/games/{id}/download-ticket`
without `versionId`, `GET /api/games/{id}/download` without `versionId`,
`GET /api/games/{id}/versions/latest` (therefore desktop update detection and
fresh installs) all use it. Setting an older version is a rollback: nothing is
rewritten, and the newer archives stay downloadable by naming their
`versionId`. When the pinned row is missing the server silently falls back to
the newest available version, so a game is never left unlaunchable by a stale
pin.

Deletion only removes the archive: the game, metadata, progress, saves and the
audit trail stay. The last available version, a missing archive, an archive on
an offline root and one used by an in-flight download/stream are refused with
a specific `409` code. Deleting the pinned archive moves the pin to the newest
remaining version.

### Parallel ranged downloads (#217)

The server is ready for a client that fetches one archive over several Range
requests. There is still exactly one range per request (no
`multipart/byteranges`); a job is identified by its client-generated id.
**No client uses it today:** the field campaign measured `aria2c -x8` at 1.12×
on the WAN and 0.64× on a cold LAN, below the 1.5× gate, so the desktop stays
single-stream. The contract is published and enforced anyway, because it costs
nothing when unused and a future measurement then needs no server change.

| Field | Where | Rules |
|---|---|---|
| `X-Ludex-Job-Id` | header (preferred) | 1-64 chars of `A-Z a-z 0-9 - _`; wins over the query parameter |
| `jobId` | query | same rules; missing or empty = single-stream download |
| `partIndex` | query | optional `0..=255`, log label only; larger → `400 invalid_part_index` |

Invalid job ids answer `400 invalid_job_id`. A job keeps the same id across
all its ranges, resumes and retries.

| Scope | Budget |
|---|---|
| one job on one address | 240 part requests per minute |
| one address across all jobs | 600 part requests per minute |
| one job on one address | 8 concurrent part streams (`parallelPartsMax`) |
| one address across all jobs | 16 concurrent part streams |
| single-stream client (no job id) | 120 requests per address + version per minute (#195, unchanged) |

Budgets use a fixed 60 s window. A request over budget is
`429 too_many_download_attempts` with `Retry-After` (seconds). The published
`parallelPartsMax` in `GET /api/config` is the concurrent-part ceiling for one
job, so a client can clamp N before it sends anything. A normal 4-8 part
download never reaches the request budgets.

Every download logs one `download stream closed` line with `game`, `version`,
`status`, `job` (`null` for single-stream), `part` (`null` if omitted),
`range_start`, `range_end`, `bytes`, `elapsed_ms` and `outcome`
(`complete`, `error` or `client_abort`). `complete` means the bytes sent equal
the announced window (`range_end - range_start + 1`, or the archive size for a
full `200`); `client_abort` is anything shorter. Tokens are never logged.

### Manual metadata match (#135)

`GET /api/games/{id}/metadata/candidates` searches IGDB (when configured) and
the enabled community providers in priority order. Steam is the fallback: it
is queried when no other provider is configured, or when the request asks for
`provider=steam` explicitly. Responses are ranked by a lenient title/year score
so a weak automatic match is still pickable:

```ts
interface MetadataCandidate {
  provider: string; providerName: string; providerId: string;
  providerUrl: string | null; title: string; year: number | null;
  coverUrl: string | null; summary: string | null;
  developers: string[]; platforms: string[];
  score: number; confidence: number; // 0-1
  selected: boolean;                // matches the game's current provider id
}
interface MetadataProviderStatus {
  slug: string; name: string; ok: boolean;
  error: string | null; candidates: number; elapsedMs: number;
}
```

A provider that fails (timeout, unreachable, bad payload) appears in
`providers` with `ok: false`; the request still answers 200 with the other
providers' candidates. Unknown slugs and empty queries are `400
invalid_provider` / `400 invalid_query`.

`POST /api/games/{id}/metadata/apply` fetches the record by id (`IGDB
games/{id}`, Steam `appdetails?appids=`, community `GET {base_url}/games/{id}`)
and writes it to the game row. `provider.slug`, `provider.id`, `provider.url`
and the cached artwork always follow the selected record. Fields absent from
the record keep their current value. Metadata fields edited by hand through
`PATCH /api/games/{id}` are tracked in `games.manual_fields_json`
(`title`, `releaseDate`, `description`, `genres`, `developers`, `publishers`,
`rating`, `ageRating`, `altTitles`, `players`) and are preserved unless the
request sets `replaceManual: true`; the candidates response lists them as
`manualFields`. A missing record is `404 metadata_candidate_not_found`, a
provider failure `502 provider_request_failed`. Replaced artwork files become
unreferenced and are collected by the media GC after its grace period.

Artwork URLs (`coverUrl`, `backgroundUrl`, `screenshots`, and `gamelist.xml`
images) are fetched through the shared outbound URL policy (#237): `http` or
`https` only, no embedded credentials, public addresses only (private,
loopback, link-local, CGNAT, multicast, unspecified and the
`169.254.169.254` metadata address are refused, IPv4-mapped IPv6 included).
Redirects are followed manually with a policy check on every hop (at most 3),
the connection is pinned to the validated address, and the download is capped
at 25 MiB / 30 s with non-image responses rejected. A refused or failed URL is
logged and skipped: the artwork field stays empty and `metadata/apply` and
`refresh-metadata` still succeed. `LUDEX_PROVIDER_ALLOW_PRIVATE=true` opts
private targets back in (tests and LAN artwork servers).

### Version fingerprints

`archiveHash` is a **sampled** fingerprint, not a full content hash: SHA-256 over
the file size, the first MiB and the last MiB (`sha256-sample:<hex>`, see
`ludex_core::fingerprint`). It changes when an archive is replaced, costs two
read windows per file, and is computed by the scanner (new files immediately,
older rows over the next scans). `updatedAt` moves whenever the row is
re-indexed. Clients compare `versionId` first and fall back to the fingerprint
when a version was re-uploaded in place.

`contentSha256` is the **full** SHA-256 of the archive (#216): every byte, not a
sample. It is computed by a background job (`content_hash::run`) after a scan,
an ingest or an adopt — never in a request path — and for `s3` rows the object is
streamed through the hasher without staging a copy. Legacy rows stay
downloadable with `contentSha256: null` while the job works through them; the
scan backfills a bounded batch per pass and `POST /api/integrity/content-hashes`
hashes everything on demand. Storing the hash does not move `updatedAt`
(a backfill is not an archive change), but a scan that detects a replaced
archive (size or mtime changed) clears `contentSha256` so it is recomputed.

The same digest is sent as `X-Ludex-Archive-Sha256` on the download and tar
stream responses. Clients verify it before extraction, retry once from zero on
a mismatch, then fail with the expected/actual digests and install nothing. The
header and field are identical; `features.archiveSha256` in `/api/config`
advertises the capability.

### Library filters and search

`yearFrom`/`yearTo` are inclusive release years. `players` is the minimum
supported player count (`maxPlayers`). `playtimeMin`/`playtimeMax` are inclusive
minutes played by the requesting user. `minRating` is 0-100. `provider` is a
metadata slug (`igdb`, `steam`). All filters combine with `AND` and are safe to
share in a URL.

When `q` is present, titles, sort titles and provider aliases are matched
server-side with diacritic-insensitive fuzzy scoring (trigram + Levenshtein
fallback). Results are ranked by relevance and carry `matchedField`,
`matchedTitle` and `matchScore`; `sort` is ignored in that mode. `GET
/api/games/suggest` exposes the same scorer for type-ahead suggestions.

### Progress / bookmarks

| Method | Route | Body | Response |
|---|---|---|---|
| PUT | `/api/games/{id}/progress` | `{ state }` | `{ state, minutesPlayed, lastPlayedAt }` |
| POST | `/api/games/{id}/playtime` | `{ minutes, messageId? }` | updated progress |
| PUT | `/api/games/{id}/bookmark` | `{ bookmarked }` | `{ bookmarked }` |
| POST | `/api/games/{id}/installed` | desktop install report → `{ recorded }` |
| GET | `/api/stats` | — | `{ games, versions, totalBytes, users, byState: Record<ProgressState, number> }` |

`minutes` is clamped to `1..=1440`. `messageId` is the desktop outbox message
id (the local session id, at most 128 characters): the server records accepted
ids per user in `playtime_messages` and replays return the current progress
without adding the minutes again. The receipt, the `progress` increment and the
`play_sessions` row commit in one transaction, so a crash anywhere leaves
nothing half-applied and the desktop can retry the same message safely.
Requests without `messageId` (older clients, scripts) keep the additive
behaviour. `400 invalid_message_id` when the id is longer than 128 characters.


### Missing archives and the read side (#210)

A scan never deletes a game row. When an archive disappears, the version is
marked `missing` (or `rootUnavailable` when the whole root is offline) and the
row stays. `GameSummary.status` becomes `missing` when no available version is
left, and `GET /api/games` hides those rows by default. A deep link to
`/game/{id}` still resolves, `GET /api/games/{id}` lists the vanished files in
`missingVersions`, and `status=missing` / `status=all` list them again. Re-adding
the file and rescanning flips the same version row back and restores the same
game id, its progress and its saves.

### Admin Games manager (#209)

Administrator-only. The table is filtered, sorted and paginated in SQL so no
full-library payload ever reaches the browser.

| Method | Route | Notes |
|---|---|---|
| GET | `/api/admin/games` | query: `q` (title substring), `status` (`available` default, `missing`, `partial`, `all`), `provider`, `kind` (`game\|rom`), `sort` (`title\|releaseDate\|addedAt\|updatedAt\|size\|versions\|missing\|installed`), `order` (`asc\|desc`), `page` (1), `limit` (50, max 200) → `AdminGamesResponse`. Column set: id, title, year, kind/platform, provider, available/missing version counts, total size, default version, cover, installed report count + last report, added/updated. `counts` carries the facet counts after the non-status filters. 403 for a non-administrator or a key without the `admin` scope. |
| POST | `/api/admin/games/bulk` | `{ ids: number[] (1..=500), action: "remove_from_library"\|"delete_archives"\|"delete_missing_versions"\|"refresh_metadata", confirm?: boolean, dryRun?: boolean }`. A destructive action with `dryRun: true` returns `{ dryRun: true, preview: { items: [{ gameId, title, versions, availableVersionCount, missingVersionCount, files, bytes, paths }], games, files, bytes } }` and changes nothing (`delete_missing_versions` deletes only missing version rows, never files, and keeps the game). Execution requires `confirm: true`; results are per item (`{ gameId, ok, code, message, deletedFiles, deletedVersions, freedBytes }`) plus `totals` — one failure never rolls back the others. `delete_archives` with more than 25 games returns `202 { jobId }` and runs in the background. Every run emits one `game.bulk_action` audit event (and one `game.deleted` per removed game). |
| GET | `/api/admin/games/jobs/{id}` | `{ id, action, status: "running"\|"completed"\|"failed", total, done, succeeded, failed, startedAt, finishedAt, results }`; unknown id → 404 `job_not_found`. |

`DELETE /api/games/{id}` shares the same path checks and cascade: the
`mode=library` action is editor-level (database only), `mode=archives` is
administrator-level. The admin table and the game page both call it.

## Share links (#9)

Editor-managed, account-free links to one game or one version. The plaintext
token is returned **once**, at creation; only its SHA-256 is stored.

| Method | Route | Auth | Notes |
|---|---|---|---|
| POST | `/api/games/{id}/shares` | editor | body `{ versionId?, expiresInHours?, password?, maxDownloads?, label? }` → 201 `ShareLink` (includes `token`); 404 `game_not_found`; 400 `invalid_expiry` (`1..=8760`), `invalid_max_downloads` (`1..=100000`), `invalid_password` (min 4 chars), `invalid_label`, `invalid_version` (version not under this game) |
| GET | `/api/shares` | editor | every link, newest first, with `gameTitle`; never includes `token` |
| DELETE | `/api/shares/{id}` | editor | 204; 404 `share_not_found`; idempotent for an already revoked row |
| GET | `/api/share/{token}` | public | `ShareView` (metadata only); 404 `share_not_found` for unknown, revoked, expired or exhausted links |
| POST | `/api/share/{token}/access` | public | body `{ password? }` (omitted body = no password) → `{ url, expiresAt }`; 401 `invalid_share_password`, 410 `share_expired`, 410 `share_exhausted`, 404 `share_not_found`, 429 `rate_limited` |

The web client serves the public page at `#/share/{token}` outside its auth
gate, and editors create, list and revoke links from the game detail page.

```ts
interface ShareLink {
  id: number; token?: string;          // token only in the creation response
  gameId: number; versionId: number | null; // null = latest at access time
  gameTitle: string | null;            // management list only
  label: string | null;
  expiresAt: string | null;            // RFC 3339
  hasPassword: boolean;
  maxDownloads: number | null;         // null = unlimited
  downloadCount: number;
  revokedAt: string | null; createdAt: string;
}

interface ShareView {
  game: {
    id: number; title: string; description: string | null;
    coverUrl: string | null; backgroundUrl: string | null; screenshots: string[];
    releaseDate: string | null; rating: number | null;
    genres: string[]; developers: string[]; publishers: string[];
    ageRating: number | null;
  };
  version: {
    id: number; version: string | null; size: number;
    releaseDate: string | null; earlyAccess: boolean;
  };
  expiresAt: string | null; hasPassword: boolean;
  remainingDownloads: number | null;   // null = unlimited
}
```

Security model:

- **No library exposure.** The public page is built from a dedicated `games`
  query: no `progress`, `bookmarks`, `playSessions`, file paths, versions list
  or other games. `ShareView` is metadata plus a short-lived download ticket.
- **Expiry.** Optional `expiresAt`; the access route answers 410 `share_expired`
  and the metadata page answers 404. `versionId: null` resolves the newest
  available version at access time, so a link survives a library update.
- **Password.** Optional, min 4 characters, stored as Argon2id. Wrong or missing
  password → 401 `invalid_share_password`; the token itself is still subject to
  the rate limit. Every attempt performs exactly one Argon2 verification, so
  latency does not reveal whether a token exists or is protected.
- **Download cap.** `maxDownloads` is reserved atomically (`UPDATE … WHERE
  download_count < max_downloads`), so parallel requests cannot exceed it. The
  cap is reached → 410 `share_exhausted`.
- **Revocation.** `DELETE /api/shares/{id}` sets `revoked_at`; every public
  route answers 404 from then on. Revoking an unknown link is a 404.
- **Rate limiting.** 30 `POST /api/share/{token}/access` attempts per token per
  sliding 60 s window → 429 `rate_limited`. Attempts are consumed even when the
  password is correct.
- **Tickets, not links to the file.** `POST …/access` returns
  `/api/games/{id}/download?versionId={id}&token=…`, a 15-minute JWT scoped to
  the game and version. Range requests, `Content-Disposition` and object
  storage work exactly like the authenticated download.
- **Audit.** `share.created`, `share.revoked`, `share.access` and
  `share.access_denied` are recorded; the token and password never appear in
  logs, audit metadata or responses.

## Collections (#25, #173)

Collections are per-user shelves. `kind=manual` stores an explicit list;
`kind=smart` stores a rule tree and evaluates it at read time. `visibility`
controls who can read a shelf:

| Visibility | Who can read it | Listings |
|---|---|---|
| `private` | owner only (default) | never listed |
| `unlisted` | owner plus anyone holding a live share token | never listed |
| `public` | every authenticated account | `/api/collections`, the community profile and the feed |

There is no `friends` value yet: Ludex has no friend graph (#161), so the
server only offers these three modes. When that graph lands, a fourth variant
can be added without changing the other three.

The legacy `isPublic` boolean is still accepted on write (`true` maps to
`public`, `false` to `private`) and mirrored on read for older clients.
`visibility` wins when both are present. Shelves created before migration 0021
were backfilled from `is_public`. Private and unlisted collections never appear
in another account's list, profile, feed or search; direct reads return 404.

```ts
type CollectionKind = "manual" | "smart";
type CollectionVisibility = "private" | "unlisted" | "public";
type SmartField =
  | "genre" | "year" | "players" | "playtime"
  | "rating" | "installed" | "provider" | "title";

interface SmartRule {
  field: SmartField;
  /** Defaults: "is" except title → "contains", players/playtime/rating → "gte". */
  op?: "is" | "contains" | "gte" | "lte" | "between";
  value: string | number | boolean;
  value2?: string | number; // upper bound for "between"
}
interface SmartRules { match: "all" | "any"; rules: SmartRule[] }

interface Collection {
  id: number; name: string; description: string | null;
  isPublic: boolean; visibility: CollectionVisibility;
  kind: CollectionKind; rules: SmartRules;
  gameCount: number; owner: { id: number; username: string; displayName: string | null };
  owned: boolean; createdAt: string; updatedAt: string;
}
```

Rules combine with `all` (AND) or `any` (OR). An empty rule tree matches
nothing, so a fresh smart collection reads as empty. `installed` means "a
downloadable version exists" because the server cannot see the desktop's local
installs. Playtime and installed state are evaluated for the requesting user.
Unknown fields, operators or value types return `400 invalid_rules` on write.

| Method | Route | Notes |
|---|---|---|
| GET | `/api/collections` | own collections plus public ones, own first; unlisted/private excluded |
| POST | `/api/collections` | `{ name, description?, isPublic?, visibility?, kind?, rules?, gameIds? }` → 201 `Collection` |
| GET | `/api/collections/{id}` | owner or public, else 404 |
| PATCH | `/api/collections/{id}` | owner; partial fields; switching manual→smart clears the explicit list |
| DELETE | `/api/collections/{id}` | owner; 204; deletes share links by cascade |
| GET | `/api/collections/{id}/games` | `?page=&limit=` → `Paginated<GameSummary>`; smart rules evaluated live |
| POST | `/api/collections/{id}/games` | owner, manual only; `{ gameIds: number[] }` → `{ added, total }`; smart → 409 |
| DELETE | `/api/collections/{id}/games/{gameId}` | owner, manual only; 204 |
| POST | `/api/collections/import` | copy a public or link-shared shelf; see below |
| POST | `/api/collections/{id}/share` | owner; `{ expiresInHours?, password?, label? }` → 201 `CollectionShareLink` (includes `token`); 409 `collection_private` |
| GET | `/api/collections/{id}/shares` | owner; every link, newest first, never includes `token` |
| DELETE | `/api/collections/{id}/shares/{shareId}` | owner; 204; 404 `collection_share_not_found`; idempotent |

Names are unique per owner (case-insensitive) → `409 collection_exists`.

### Shareable collections (#173)

A share link is a bearer capability like the game shares in *Share links (#9)*:
only the SHA-256 of the token is stored and the plaintext URL is returned once,
at creation. Public access never returns account data: the payload contains
game ids, titles, covers, release years and genres only. It never joins
progress, bookmarks, play sessions, library roots or download tickets, and a
collection share never offers game files.

```ts
interface CollectionShareLink {
  id: number; token?: string; collectionId: number; collectionName: string;
  label: string | null; expiresAt: string | null; hasPassword: boolean;
  viewCount: number; revokedAt: string | null; createdAt: string;
}
interface CollectionShareView {
  collection: {
    name: string; description: string | null; kind: CollectionKind;
    gameCount: number; updatedAt: string;
    owner: { displayName: string } | null; // only when the profile is public
  };
  games: SharedCollectionGame[];  // empty when a password is required
  expiresAt: string | null;
  hasPassword: boolean;
}
interface SharedCollectionGame {
  id: number; title: string; coverUrl: string | null;
  releaseYear: number | null; genres: string[];
}
```

- **Expiry.** Optional `expiresInHours` (`1..=8760`). An expired link answers
  404 on the public page and 410 `share_expired` on access.
- **Password.** Optional (minimum 4 characters, Argon2id). The public page still
  shows the name, description, owner and game count, but `games` stays empty
  until `POST /api/share/collection/{token}/access` presents the right password
  (`401 invalid_share_password`). One verification is spent even for
  unprotected or unknown links, so timing cannot reveal whether a token exists.
- **Revocation and privacy.** `DELETE /api/collections/{id}/shares/{shareId}`
  sets `revoked_at`. Deleting the collection cascades, and switching it to
  `private` invalidates every live token immediately (404). A private
  collection cannot create a link in the first place (`409 collection_private`).
- **Rate limiting.** 30 public page/access attempts per token per minute → 429
  `rate_limited`.
- **Views.** `viewCount` and `lastViewedAt` count successful public opens.
- **Smart shelves.** Evaluated at view time against viewer-independent facts
  (playtime 0, `installed` = a downloadable version exists), so every visitor
  sees the same games.
- **Web.** The public page lives at `#/collection-share/{token}`, outside the
  auth gate. The owner manages links from the collection page.

### Copy to library (#173)

`POST /api/collections/import` copies a public or link-shared shelf into the
caller's account. Body `{ sourceId?, token?, password?, name? }`: provide
exactly one of `sourceId` and `token`, otherwise `400 invalid_source`.

- `sourceId` only resolves **public** shelves. Private and unlisted shelves
  answer 404; unlisted ones must be imported through their share token.
- `token` accepts any live token whose collection is unlisted or public,
  including password-protected links (`password` required). Expired, revoked
  and private links answer 404/410 with the share-link codes.
- Manual shelves copy their games, deduped by game id, skipping games that no
  longer exist, keeping the source order. Smart shelves copy their rules as
  rules when the tree is still valid; an empty or invalid tree falls back to an
  empty manual shelf.
- The target is always a new **private** collection owned by the caller. The
  default name is the source name; `name` overrides it.
- **Idempotent per target name.** Importing the same share again finds the
  collection previously copied from that source and merges missing games
  instead of duplicating the shelf (`created: false`, `added: 0`). A name that
  already exists but was not copied from this source returns
  `409 collection_exists`.
- Response `201` (first import) or `200` (merge):
  `{ collection: Collection, created: boolean, added: number, skipped: number }`.
- Copying never exposes or transfers game files; only game ids and collection
  metadata are read.
- **Audit.** `collection.shared`, `collection.share_revoked`,
  `collection.share_accessed`, `collection.share_denied` and
  `collection.imported` are recorded. Tokens and passwords never appear in
  audit metadata or logs.

## Community (#10)

Profiles are opt-in. `users.public_profile` defaults to false; only opted-in
accounts appear in the directory, the feed and profile pages. Private profiles
return 404 to everyone else, including their activity.

```ts
interface PublicProfile {
  id: number; username: string; displayName: string | null; bio: string | null;
  avatarUrl: string | null; publicProfile: boolean;
  /** Friends-only presence opt-in (#161). */
  presenceEnabled: boolean;
  /** Friends-only activity/achievement feed opt-in (#161). */
  friendsActivity: boolean;
  createdAt: string;
}
interface PublicStats {
  games: number; completed: number; minutesPlayed: number;
  bookmarked: number; collections: number;
}
interface PublicProfileResponse {
  user: PublicProfile; stats: PublicStats;
  library: GameSummary[];   // progress or bookmark rows, most recent first
  collections: Collection[]; // public collections only, for every viewer
}
type ActivityKind =
  | "game_added" | "game_installed" | "game_played"
  | "game_completed" | "collection_created" | "achievement_unlocked";
interface Activity {
  id: number; kind: ActivityKind; createdAt: string;
  metadata: Record<string, unknown>;
  user: { id: number; username: string; displayName: string | null; avatarUrl: string | null };
  game: { id: number; title: string; coverUrl: string | null; releaseYear: number | null } | null;
  collection: { id: number; name: string } | null;
}
interface ActivityPage { items: Activity[]; nextBefore: number | null }
```

| Method | Route | Notes |
|---|---|---|
| GET | `/api/me/profile` | own profile, including `publicProfile` |
| PATCH | `/api/me/profile` | `{ publicProfile?, presenceEnabled?, friendsActivity?, displayName?, bio? }`; `null` clears text |
| GET | `/api/community/users` | public profiles, alphabetical |
| GET | `/api/community/users/{id}` | `PublicProfileResponse`; private → 404 for others |
| GET | `/api/community/users/{id}/activity` | `?limit=&before=` → `ActivityPage` |
| GET | `/api/community/feed` | public activity, newest first; `?limit=&before=` |

Activity is recorded server-side: `game_added` when a game first enters the
account's library (first progress row or playtime report), `game_played` on a
playing state or playtime report (deduped 30 min), `game_completed` on the
completed state (deduped 60 min), `collection_created` on creation, and
`game_installed` from `POST /api/games/{id}/installed` (deduped 60 min; the
desktop calls it). Feed entries survive deletion of the referenced game or
collection as `null` references.

## Friends, presence and notifications (#161)

Friendships are opt-in relationships between two accounts on the same server.
No federation, no member search, no email exposure: a request targets an exact
username (case-insensitive) or a user id. Declining or cancelling deletes the
request, so the pair can retry later. Blocking removes the friendship, drops
pending requests and notifications mentioning the blocked account, and stops
further requests in both directions.

```ts
interface SocialUser {
  id: number; username: string; displayName: string | null; avatarUrl: string | null;
}
interface FriendGame { id: number; title: string }
interface FriendPresence {
  state: "online" | "in_game" | "offline";
  game: FriendGame | null;     // only while in_game
  lastSeen: string | null;     // null when the account never checked in
}
interface Friend { user: SocialUser; since: string; presence: FriendPresence | null }
interface FriendRequest { id: number; user: SocialUser; createdAt: string }
interface FriendsResponse {
  friends: Friend[]; incoming: FriendRequest[]; outgoing: FriendRequest[];
  blocked: SocialUser[];
}
type NotificationKind =
  | "friend_request" | "friend_accepted" | "friend_achievement" | "collection_share";
interface AppNotification {
  id: number; kind: NotificationKind; createdAt: string; readAt: string | null;
  actor: SocialUser | null; game: FriendGame | null;
  achievement: { id: number; key: string; name: string; points: number } | null;
  payload: Record<string, unknown>;
}
interface NotificationPage { items: AppNotification[]; nextBefore: number | null; unreadCount: number }
interface NotificationPrefs {
  friendRequests: boolean; friendAccepted: boolean;
  friendAchievements: boolean; collectionShares: boolean;
}
```

| Method | Route | Notes |
|---|---|---|
| GET | `/api/friends` | friends, incoming/outgoing requests, blocks |
| POST | `/api/friends/requests` | `{ username? , userId? }`; exact match only; 201; rate-limited per account |
| POST | `/api/friends/requests/{id}/accept` | addressee only → `Friend` |
| POST | `/api/friends/requests/{id}/decline` | addressee only; 204 |
| DELETE | `/api/friends/requests/{id}` | cancel an outgoing request; 204 |
| DELETE | `/api/friends/{id}` | either side; 204 |
| GET | `/api/blocks` | accounts you blocked |
| POST | `/api/blocks/{id}` | block; 204 |
| DELETE | `/api/blocks/{id}` | unblock; 204 |
| GET | `/api/friends/activity` | feed of friends with `friendsActivity` on; `?limit=&before=` |
| GET | `/api/presence` | own presence and opt-in |
| POST | `/api/presence` | `{ state: "online" \| "in_game", gameId? }` heartbeat |
| GET | `/api/presence/friends` | compact poll payload; `pollAfterSeconds: 30` |
| GET | `/api/notifications` | `?limit=&before=` → `NotificationPage` |
| POST | `/api/notifications/read-all` | `{ updated, unreadCount: 0 }` |
| POST | `/api/notifications/{id}/read` | `{ updated, unreadCount }` |
| GET | `/api/me/notification-prefs` | per-kind preferences |
| PATCH | `/api/me/notification-prefs` | partial `NotificationPrefs` |

Presence is opt-in (`users.presence_enabled`, default false). A row older than
120 seconds reads as `offline` with `game: null`; only accepted friends of an
opted-in account ever receive a presence object, and no endpoint returns the
game to anyone else. Progress writes and playtime reports mark the account
`in_game`; clients may also heartbeat. The web polls
`GET /api/presence/friends` every 30 seconds.

Notifications are persisted per recipient and honour the per-kind preferences
at write time (a muted kind writes nothing). The actor is never notified about
their own action. `friend_achievement` needs the unlocker's
`friendsActivity` opt-in on top of the recipient's `friendAchievements`. Rows
are pruned on every write: the newest 200 per account are kept and rows older
than 90 days are deleted. Friend request, acceptance, removal and block
operations also emit the audited events `friend.requested`,
`friend.accepted`, `friend.removed`, `friend.blocked` and `friend.unblocked`;
the first three are subscribable through webhooks.

## Cloud saves (per user)

Per-user save snapshots, manual or automatic (#108). The desktop archives the
save paths detected by #107 and uploads them after each session; the server
stores opaque archives and never inspects them.

```ts
interface SaveSnapshot {
  id: number; gameId: number; versionId: number | null;
  label: string; fileName: string; size: number; sha256: string;
  createdAt: string;
  /** `manual` for a user upload, `auto` for the post-session sync (#108). */
  source: "manual" | "auto";
  /** Opaque device identifier; display only, never authorisation. */
  deviceId: string | null;
  /** Promoted to a restore point; retention never prunes it (#295). */
  pinned: boolean;
  /** Newest save file mtime on the uploading device (#296). */
  clientMtime?: string | null;
  /** Device clock minus server clock at upload time, in seconds (#296). */
  clockOffsetSecs?: number;
  /** The game's own save counter, when the client knew it (#296). */
  saveSeq?: number | null;
  /** Losing side of a conflict: a restore point, never "the latest save". */
  conflictOf?: number | null;
  /** Target of the per-game `save_primary` pointer (#393). */
  isPrimary?: boolean;
}
```

| Method | Route | Notes |
|---|---|---|
| GET | `/api/games/{id}/saves` | current user's snapshots, newest first |
| POST | `/api/games/{id}/saves` | multipart `file`, optional `label`, `source` (`manual` \| `auto`), optional `deviceId`; max 2 GiB. An `auto` upload whose SHA-256 already exists for the user and game returns `200` with the existing snapshot; a new one returns `201` |
| GET | `/api/games/{id}/saves/history` | snapshots with `pinned` (newest first), restore receipts and `autoRetention` (#295) |
| GET | `/api/games/{id}/saves` | current user's snapshots, newest first; conflict copies are included and marked by `conflictOf`, and the `save_primary` target is marked by `isPrimary` |
| POST | `/api/games/{id}/saves` | multipart `file`, optional `label`, `source` (`manual` \| `auto`), `deviceId`, `deviceLabel`, `clientMtime`, `clientSentAt`, `saveSeq`; max 2 GiB. An `auto` upload whose SHA-256 already exists returns `200`. Before an `auto` upload becomes latest, the shared conflict policy (#296) runs: same hash is a no-op, a strict descendant fast-forwards, same-device/no-device uploads continue the line, and otherwise the upload is kept aside with `conflictOf`/`save (conflict <device> <date>)` and an open `save_conflicts` row. A new snapshot returns `201` |
| GET | `/api/games/{id}/saves/policy` | `{ policy: "ask" \| "prefer_device", deviceId }`; per-game override (#296) |
| PUT | `/api/games/{id}/saves/policy` | `{ policy, deviceId? }` → same shape. `prefer_device` requires `deviceId`; `ask` clears it. Requires write scope |
| GET | `/api/games/{id}/saves/conflicts` | open conflicts newest first: `{ id, gameId, status, reason, detectedAt, existing: SaveSnapshot, candidate: SaveSnapshot }` (#296) |
| POST | `/api/games/{id}/saves/conflicts/{conflictId}/resolve` | `{ strategy: "keep_local" \| "keep_remote" }` → the resolved conflict view. Relabels the losing side `save (conflict <device> <date>)`, clears the winner's conflict marker, keeps both archives. Repeating is `409 conflict_resolved` (#296) |
| GET | `/api/saves/{id}/download` | owner (or admin) download, `Content-Disposition` |
| POST | `/api/saves/{id}/restore` | body `{ deviceId?, kind?: "server" \| "local" }`; pins the snapshot, stores a receipt and returns `{ snapshot, receipt }` (`201`, #295) |
| POST | `/api/games/{id}/saves/prune` | body `{ keep? }` (1–50); deletes unpinned automatic snapshots beyond the window, keeps the newest snapshot and every pinned point, returns `{ removed, kept, protected }` (#295) |
| DELETE | `/api/saves/{id}` | owner (or admin), 204 |
| GET | `/api/saves` | current user's snapshots across every game: `gameId`, `q`, `source` (`manual` \| `auto`), `pinned`, `primary` (`true` = rows named by the per-game `save_primary` pointer, `false` = the others), `conflict` (`open` \| `none`), `sort` (`created_desc` \| `created_asc` \| `size_desc`), opaque `cursor`, `limit` (1–100). Returns `{ items, nextCursor }`; each item adds `gameTitle`, `deviceLabel`, `isLatest`, `isPrimary`, `openConflictId`. Keyset pagination, no COUNT/OFFSET |
| POST | `/api/saves/{id}/promote` | body `{ deviceId? }`; writes the per-game `save_primary` pointer (migration 0038) and pins the snapshot. Idempotent; returns `{ gameId, snapshotId, promotedAt }`. `latest_snapshot` and the prune window honour the pointer, so the promoted save is the one the next sync compares against |
| DELETE | `/api/saves/{id}/promote` | clears the pointer (204); the pin is left alone |
| POST | `/api/saves/delete` | `{ ids }`, max 100; per-id access check; refuses ids named in an open conflict; clears the primary pointer; returns `{ deleted, missing, blocked }` |
| POST | `/api/saves/archive` | `{ ids }`, max 50 ids and 8 GiB declared; streams `application/zip` (chunked, no `Content-Length`) with entries `{gameId}/{snapshotId}-{fileName}` |

Storage: `{data_dir}/saves/{user_id}/{game_id}/{snapshot_id}-{sanitized_name}`.
The file name is sanitised again on read, so a tampered row cannot escape the
user/game directory; a stored name that cannot be confined is `400
invalid_path` (#266). A user can never see another user's snapshots. Automatic
uploads are pruned to the newest **10 per user and game**; manual snapshots are
never pruned, and neither are pinned restore points or the newest snapshot
(#295). The
desktop game page shows the latest snapshot, last upload/restore, effective
automatic-backup toggle and a conflict dialog; `lib/cloud-saves.ts` wraps the
Tauri commands. The browser build can still upload/download manual archives and
states that automatic sync needs the desktop app.

## Users (admin)

| Method | Route | Notes |
|---|---|---|
| GET | `/api/users` | `User[]`; never includes password hashes or OIDC subjects |
| POST | `/api/users` | `{ username, password, email?, role }` → `User` (always `source: "local"`) |
| PATCH | `/api/users/{id}` | `{ username?, email?, password?, role?, activated? }` → `User` |
| DELETE | `/api/users/{id}` | 204; cannot delete the last admin or self |

`PATCH` fields:

- `username` — local accounts only; validated and unique (`409 username_taken`).
- `email` — local accounts only; `null` or `""` clears it.
- `password` — local accounts only, write-only; at least 8 characters
  (`400 invalid_password`). Hashed with Argon2 and never returned, logged or
  copied into audit metadata. A reset records `user.password_reset`.
- `role`, `activated` — always editable, including for SSO-linked accounts:
  they are local authorisation controls, not identity data.
- Onboarding fields (`onboardingCompletedAt`, `onboardingStep`) are deliberately
  **not** writable here; only the account itself can change them through
  `PUT /api/auth/onboarding`.

Identity is owned by the OIDC provider once an account is linked: attempts to
change `username`, `email` or `password` fail with `409 managed_by_idp` and a
message naming the issuer. Unlinking or re-linking an identity is out of scope.
`user.updated` metadata only lists the changed field names in `fields` (no
values, passwords, hashes or subjects).

Existing guards stay in force: an administrator cannot deactivate or delete
themselves while active, and the last active administrator cannot be demoted,
deactivated or deleted (`409 last_admin`, `422 cannot_deactivate_self`).
Changing your own username or password through this route is allowed.

## Admin OIDC settings (#103)

Administrators configure SSO from **Admin → Authentication**. All routes
require an administrator session (`403 forbidden` otherwise). The client secret
is write-only: no response ever includes it, and audit metadata never contains
it. See `docs/OIDC.md` for precedence, encryption and rotation details.

| Method | Route | Notes |
|---|---|---|
| GET | `/api/admin/oidc` | effective non-secret settings + `secretConfigured`, `envLockedFields`, `status`, `linkedAccounts` |
| PUT | `/api/admin/oidc` | validate the payload, encrypt a replacement secret, run discovery, persist and hot-swap; a failure leaves the previous config active |
| POST | `/api/admin/oidc/test` | discovery against the submitted values; no persistence |
| POST | `/api/admin/oidc/reset` | delete the saved row and fall back to `LUDEX_OIDC_*` only |

```ts
interface OidcSettings {
  enabled: boolean;
  issuer: string | null;
  clientId: string | null;
  redirectUrl: string | null;     // relative path or absolute URI
  publicBaseUrl: string | null;
  scopes: string;                 // space-separated, openid always added
  displayName: string;            // "Sign in with …" label
  autoCreate: boolean;
  defaultRole: "admin" | "editor" | "user";
  groupsClaim: string;            // dot path allowed
  adminGroups: string[];
  secretConfigured: boolean;      // true when a secret is stored at rest
}

interface OidcAdminResponse {
  settings: OidcSettings;
  envLockedFields: string[];      // camelCase names pinned by LUDEX_OIDC_*
  status: {
    ok: boolean;
    issuer: string | null;
    checkedAt: string | null;     // null = not checked since start
    error: string | null;
  };
  linkedAccounts: number;         // users with oidc_issuer set
}

interface OidcSettingsInput {
  enabled?: boolean;
  issuer?: string | null;
  clientId?: string | null;
  redirectUrl?: string | null;
  publicBaseUrl?: string | null;
  scopes?: string;
  displayName?: string;
  autoCreate?: boolean;
  defaultRole?: "admin" | "editor" | "user";
  groupsClaim?: string;
  adminGroups?: string[];
  replaceSecret?: string | null;  // write-only; blank keeps the stored secret
  clearSecret?: boolean;          // remove the secret (public PKCE client)
}
```

`PUT` returns the same `OidcAdminResponse` as `GET`. Validation failures use
`400 invalid_oidc_*` (`invalid_oidc_issuer`, `insecure_oidc_issuer`,
`invalid_oidc_client_id`, `invalid_oidc_redirect_url`,
`invalid_oidc_public_base_url`, `invalid_oidc_groups_claim`). A discovery
failure returns `502 oidc_discovery_failed` with the provider error in
`message`, and nothing is persisted or swapped. Requesting a save while the
stored secret cannot be decrypted (server secret changed) returns
`400 oidc_secret_unreadable` unless the request replaces or clears it.

`POST /api/admin/oidc/test` returns:

```ts
interface OidcTestResult {
  ok: true;
  discovery: {
    issuer: string;
    authorizationEndpoint: string;
    tokenEndpoint: string;
    jwksUri: string;
    idTokenSigningAlgValuesSupported: string[];
    tokenEndpointAuthMethodsSupported: string[];
  };
}
```

Each successful save or test records `settings.oidc_updated` in the audit log
with `{ issuer, enabled, fields }` (field names only) or `{ reset: true, … }`
for a reset.

## API keys (#40)

API keys are random `ldx_<64 hex>` bearer tokens. The plaintext token is
returned exactly once by `POST /api/keys`; only its SHA-256 and a non-secret
`prefix` are stored. Keys inherit their owner's role but are limited by their
scopes: `read` (GET), `write` (mutations: progress, saves, library scan,
ingest, key management) and `admin` (administrator routes). `admin` implies
`write`, which implies `read`.

```ts
interface ApiKey {
  id: number; userId: number; name: string; prefix: string;
  scopes: ("read" | "write" | "admin")[];
  createdAt: string; lastUsedAt: string | null; revokedAt: string | null;
}
// POST response adds `secret: string` (never returned again).
```

| Method | Route | Notes |
|---|---|---|
| GET | `/api/keys` | own keys, newest first; `?all=true` (admin) lists every account |
| POST | `/api/keys` | `{ name, scopes?, userId? }` → 201 `ApiKey & { secret }`; `userId` requires admin |
| DELETE | `/api/keys/{id}` | revoke (idempotent, 204); owner or admin |

`Authorization: Bearer ldx_...` is accepted everywhere a JWT is. Every use
updates `lastUsedAt`. Revoked or unknown keys get the same 401 as a bad JWT.

## Audit log (#42)

Every security-relevant event is written to `audit_logs` with an actor
(`user`, `api_key` or `system`), action, optional target, secret-free JSON
metadata, IP when known, and timestamp. Recorded actions: `login.succeeded`,
`login.failed`, `user.created|updated|deleted|password_changed|password_reset`,
`user.preferences_updated` (revision, key names and size; never the values),
`api_key.created|revoked`,
`game.ingested|deleted`, `game.metadata_matched`, `download.completed`, `settings.updated`,
`settings.oidc_updated`, `settings.metadata_provider_updated`,
`webhook.created|updated|deleted`,
`save.uploaded|deleted`, `oidc.login`, `oidc.linked`,
`oidc.handoff_created|claimed|failed`, `device.code_created|approved`, `diagnostics.deleted`.

```ts
interface AuditLog {
  id: number; actorId: number | null; actorKind: "user" | "api_key" | "system";
  action: string; targetType: string | null; targetId: string | null;
  metadata: Record<string, unknown>; ip: string | null; createdAt: string;
}
interface AuditPage { items: AuditLog[]; nextBefore: number | null }
```

| Method | Route | Notes |
|---|---|---|
| GET | `/api/audit` | admin + `admin` scope. Query: `limit` (50, max 200), `before` (id cursor), `actorId`, `actorKind`, `action`, `targetType`, `targetId` |

Newest first. Pass `nextBefore` as `before` to fetch the next page; `null`
means the last page.

## Anonymous diagnostics (#171)

Opt-in crash and error reports. The toggle is off by default and lives on the
device (`LocalSettings.diagnosticsEnabled`); the server only sees reports a user
explicitly sent after previewing the exact payload. A report is not linked to an
account: the row carries a random install id generated on the device, never a
username, user id or IP address. The server keeps reports for 90 days
(`DIAGNOSTICS_RETENTION_DAYS`) and sweeps expired rows on every insert.

```ts
interface DiagnosticsReportInput {
  installId: string;    // [A-Za-z0-9_-]{8,64}, random, generated locally
  appVersion: string;   // 1-64 chars
  platform: "linux" | "windows" | "macos" | "web" | "android" | "ios" | "other";
  os: string;           // 1-120 chars
  locale?: string;      // up to 32 chars
  channel?: string;     // up to 32 chars
  errorKind: "panic" | "startup" | "command" | "api" | "install" | "launch" | "update" | "web" | "other";
  summary: string;      // 1-2000 chars, redacted again server-side
  detail?: Record<string, unknown>; // object, serialised cap 16 KiB, depth 4
}

interface DiagnosticsReport { id: number; installId: string; appVersion: string; platform: string; os: string; locale: string; channel: string; errorKind: string; summary: string; detail: Record<string, unknown>; createdAt: string }
interface DiagnosticsPage {
  items: DiagnosticsReport[]; nextBefore: number | null; total: number;
  byVersion: { value: string; count: number }[];
  byKind: { value: string; count: number }[];
  byPlatform: { value: string; count: number }[];
  retentionDays: number;
}
```

| Method | Route | Notes |
|---|---|---|
| POST | `/api/diagnostics` | public; body above, capped at 24 KiB (larger bodies get `413 report_too_large`). Throttled per address (`LUDEX_DIAGNOSTICS_RATE_LIMIT`, default 10 per hour, 0 disables; `429 rate_limited`). Unknown fields are rejected with `400 invalid_report`; field errors use `invalid_install_id`, `invalid_platform`, `invalid_error_kind`, `invalid_summary`, `invalid_detail`, `detail_too_large`. Returns `202 { accepted: true }` |
| GET | `/api/diagnostics` | admin + `admin` scope. Query: `limit` (50, max 200), `before` (id cursor), `kind`. Returns `DiagnosticsPage`; `null` `nextBefore` is the last page |
| DELETE | `/api/diagnostics/{id}` | admin + `admin` scope; 204 on success, 404 `report_not_found`. Emits `diagnostics.deleted` in the audit log |

Every string is run through `ludex_core::redact` before storage (client-side
first, then again on the server): URLs → `<url>`, absolute paths →
`<path:hash>`, IPv4/IPv6 → `<ip>`, e-mails → `<email>`, `Bearer` credentials and
`token=…` values → `<token>`, plus the configured home directory, username and
hostname. Reports are read-only for everyone except the admin delete route.

## Webhooks (#41)

Administrators register outbound HTTP endpoints. Deliveries are asynchronous:
each event is stored in `webhook_deliveries`, signed with HMAC-SHA256 over the
exact JSON body, retried up to 5 times with exponential backoff (1 s, 2 s, 4 s,
8 s; base configurable with `LUDEX_WEBHOOKS_BACKOFF_MS`) and a 10 s request
timeout. Non-2xx responses and network errors are retried; redirects are not
followed. Loopback/private/link-local targets are rejected unless
`LUDEX_WEBHOOKS_ALLOW_PRIVATE=true` (tests/LAN only).

Events: `game.ingested`, `game.deleted`, `download.completed`, `user.created`,
`save.uploaded`. The test endpoint queues a `webhook.test` delivery.

Request headers:

```
Content-Type: application/json
X-Ludex-Signature: sha256=<hex HMAC-SHA256 of the raw body with the webhook secret>
X-Ludex-Event: game.ingested
X-Ludex-Delivery: 42
```

Payload:

```json
{
  "event": "game.ingested",
  "timestamp": "2026-11-10T12:00:00Z",
  "data": { "title": "Celeste", "source": "scan" }
}
```

```ts
interface Webhook {
  id: number; url: string; events: string[]; enabled: boolean; createdAt: string;
}
// POST response adds `secret: string`; PATCH adds it only when rotateSecret=true.
```

| Method | Route | Notes |
|---|---|---|
| GET | `/api/webhooks` | admin + `admin` scope; secrets never returned |
| POST | `/api/webhooks` | `{ url, events, enabled? }` → 201 `Webhook & { secret }` |
| PATCH | `/api/webhooks/{id}` | `{ url?, events?, enabled?, rotateSecret? }` → `Webhook` (+ new `secret` if rotated) |
| DELETE | `/api/webhooks/{id}` | 204 |
| POST | `/api/webhooks/{id}/test` | 202 `{ deliveryId }`; webhook must be enabled |

## Metadata providers (#28)

Administrators install community metadata sources as HTTP sidecars. No
third-party code runs inside the server. IGDB (when configured) is always tried
first; enabled providers run next in ascending `priority`, then the Steam Store
fallback, then the file-name parser. A provider only fills metadata that is
still empty and a failing provider never fails an enrichment or a scan.

Provider contract: `GET {baseUrl}/search?title=<urlencoded>&year=<optional>`
with `Accept: application/json` and, when configured, `Authorization: Bearer
<token>`. The response is `{ "results": [ProviderCandidate, ...] }`; at most 50
entries are read. Optional `GET {baseUrl}/games/{id}` returns one candidate or a
`results` envelope.

```ts
interface ProviderCandidate {
  id: string; title: string;
  description?: string; releaseDate?: string; coverUrl?: string;
  backgroundUrl?: string; screenshots?: string[]; genres?: string[];
  developers?: string[]; publishers?: string[]; tags?: string[];
  rating?: number; ageRating?: number; providerUrl?: string;
}

/** Canonical fields a mapping may target. */
type MetadataProviderField =
  | "id" | "title" | "description" | "releaseDate" | "coverUrl" | "backgroundUrl"
  | "screenshots" | "genres" | "developers" | "publishers" | "tags" | "rating"
  | "ageRating" | "providerUrl";

interface MetadataProvider {
  id: number; name: string; baseUrl: string;
  /** Whether a bearer token is stored. The token is never returned. */
  secretConfigured: boolean;
  priority: number; enabled: boolean;
  /** Canonical field -> dot path in a non-canonical response. */
  mapping: Partial<Record<MetadataProviderField, string>>;
  createdAt: string; updatedAt: string;
}

interface ProviderTestResult {
  ok: boolean; candidates: ProviderCandidate[];
  error?: string; statusCode?: number; elapsedMs: number;
}
```

| Method | Route | Notes |
|---|---|---|
| GET | `/api/admin/metadata-providers` | admin + `admin` scope; ordered by priority |
| POST | `/api/admin/metadata-providers` | `{ name, baseUrl, token?, priority?, enabled?, mapping? }` → 201 `MetadataProvider`; new providers default to disabled |
| PUT | `/api/admin/metadata-providers/{id}` | `{ name?, baseUrl?, token?, clearToken?, priority?, enabled?, mapping? }` → `MetadataProvider`; blank/absent `token` keeps the stored one |
| DELETE | `/api/admin/metadata-providers/{id}` | 204; fetch history is cascaded |
| POST | `/api/admin/metadata-providers/{id}/test` | `{ title, year? }` → 200 `ProviderTestResult`; provider failures are reported in the body, not as 5xx |
| POST | `/api/admin/metadata-providers/reorder` | `{ ids: number[] }` → `MetadataProvider[]`; priorities become 10, 20, ... |

Requests are server-side only, time out after 10 s, cap the body at 2 MiB and
disable redirects. Private/loopback targets are refused unless
`LUDEX_PROVIDER_ALLOW_PRIVATE=true` (tests only). Tokens are encrypted at rest
(AES-256-GCM, HKDF-derived key, purpose-bound AAD) and are never serialised.
Every attempt is recorded in `provider_fetches` (provider, game, ok, status,
short error) with a 30-day retention. Writes emit
`settings.metadata_provider_updated` with the id, name, enabled, priority and
changed field names, never the token. Field mapping validation accepts only the
canonical fields above and dot-separated object keys.

## VirusTotal (#224)

Administrators can store a VirusTotal API key and have Ludex report whether an
archive — or an executable next to it — is clean, suspicious, malicious, or
honestly unknown. Lookups are **hash only** by default: Ludex sends one
`GET /files/{sha256}` per unique hash using the full archive SHA-256 it already
stores (`contentSha256`, #216). Nothing is uploaded unless an administrator
explicitly asks for it for one file, with consent in the same request.

The public API allows 4 requests/minute and 500/day. Ludex enforces both: the
daily counter is persisted (`virustotal_budget`) so a restart does not reset it,
and the per-minute window is in memory. Refused requests never leave the
machine and report `quota_exceeded`.

```ts
type VtVerdict =
  | "clean" | "suspicious" | "malicious"      // API answer
  | "not_found"                               // HTTP 404: never seen, NOT clean
  | "unknown"                                 // outage, timeout, unhashed archive
  | "disabled"                                // no API key configured
  | "quota_exceeded"                          // local or VirusTotal rate limit
  | "error";                                  // VirusTotal rejected the key

type VtSource = "cache" | "api";
type VtMode = "hash" | "hash_and_binaries" | "upload";

interface VtStats {
  malicious: number; suspicious: number; undetected: number;
  harmless: number; timeout: number; failure: number;
  /** Sum of the buckets above: the "N/72" denominator. */
  totalEngines: number;
}

interface ScanReport {
  versionId: number;
  /** Full SHA-256 that was looked up ("" when the archive could not be hashed). */
  sha256: string;
  verdict: VtVerdict;
  stats: VtStats;
  checkedAt: string;              // RFC 3339
  source: VtSource;
  permalink: string | null;       // https://www.virustotal.com/gui/file/<sha256>
}

interface QuotaStatus {
  dailyLimit: number; usedToday: number; remaining: number; resetAt: string;
}

interface VtRescanStatus {
  enabled: boolean;
  /** 0 = manual only, 24 = daily, 168 = weekly, 720 = monthly. */
  intervalHours: number;
  includeMalicious: boolean;      // off by default, malicious TTL is 100 days
  lastRunAt: string | null;
  nextRunAt: string | null;       // null when disabled or manual only
  cursor: string | null;          // last sha256 the pass processed
  lastError: string | null;       // invalid_key: | quota_exceeded: | outage: | disabled:
  scannedLastRun: number;         // hashes refreshed by the last pass
  remaining: number;              // distinct stale archives right now
  due: boolean;                   // server clock, not the browser's
}

/** PUT body: the three writable fields; history is kept server-side. */
interface VtRescanInput { enabled: boolean; intervalHours: number; includeMalicious?: boolean; }

interface VtIntegrationStatus {
  configured: boolean;
  source: "env" | "database" | "none";
  fingerprint: string | null;     // "...last4", never the key
  addedAt: string | null;
  lastUsedAt: string | null;
  /** Prefixed with `invalid_key:` / `quota_exceeded:` / `outage:`. */
  lastError: string | null;
  quota: QuotaStatus;
}

interface VtTestResult { ok: boolean; message: string; }
/** `POST /api/admin/integrations/virustotal/test` — body optional. */
interface VtTestRequest { apiKey?: string; }
interface VtScanResponse { scans: ScanReport[]; }
interface VtGameReport { gameId: number; versions: ScanReport[]; }
```

| Method | Route | Notes |
|---|---|---|
| GET | `/api/admin/integrations/virustotal` | admin + `admin` scope → `VtIntegrationStatus` |
| PUT | `/api/admin/integrations/virustotal` | `{ apiKey }` → `VtIntegrationStatus`; encrypted at rest (AES-256-GCM, purpose-bound AAD), never returned; 400 `invalid_api_key`; 409 `env_managed` |
| DELETE | `/api/admin/integrations/virustotal` | 200 `VtIntegrationStatus`; 409 `env_managed` |
| POST | `/api/admin/integrations/virustotal/test` | admin; optional body `{ apiKey? }` → 200 `VtTestResult`; with `apiKey` the unsaved key is validated and never stored (its failure does not become `lastError`), without it the stored/env key is tested; `GET /users/{key}` is used and rejections are reported in the body, not as 5xx |
| POST | `/api/admin/virustotal/scan` | admin; `{ gameId?, versionId?, mode?, force?, confirmUpload?, iUnderstand? }` (`consent?` is accepted as an alias) → `VtScanResponse` |
| GET | `/api/games/{id}/virustotal` | authenticated (read scope) → `VtGameReport`; cached rows only, never calls the API |
| GET | `/api/admin/integrations/virustotal/rescan` | admin → `VtRescanStatus`; `remaining`/`due` are computed by the server |
| PUT | `/api/admin/integrations/virustotal/rescan` | admin; `{ enabled, intervalHours, includeMalicious? }` → `VtRescanStatus`; 400 `invalid_interval` unless `intervalHours` is 0, 24, 168 or 720; the last run and error history are kept |
| POST | `/api/admin/integrations/virustotal/rescan/run` | admin; runs one pass now → `VtRescanStatus`; 409 `rescan_disabled` when the policy is off, 409 `rescan_running` when a pass is already running |

**Verdict mapping.** `malicious > 0` → `malicious` (it wins over every other
counter); else `suspicious > 0` → `suspicious`; else a known file → `clean`.
HTTP 404 → `not_found`; 401/403 → `error` (`lastError` starts `invalid_key:`);
429 or an exhausted local budget → `quota_exceeded`; 5xx/timeout/network →
`unknown` (`outage:`); no key → `disabled`. `unknown`, `not_found`, `disabled`,
`quota_exceeded` and `error` are never presented or stored as `clean`.

**Cache.** Keyed by SHA-256 with the raw-ish stats and detections. `clean` and
`not_found` live 7 days, `suspicious` 1 day, `malicious` for an effectively
indefinite period (100 years; the constant is `MALICIOUS_TTL_SECONDS`). A fresh
row answers `source: "cache"` with no request; `force: true` re-checks.
Concurrent scans of the same hash share one request (single-flight). Failures
are not cached, so a later scan retries.

**Periodic re-check (#239).** The integration also carries one persisted
policy (`virustotal_rescan`, a single row), **off by default**, so the server can
re-check every archive on its own with no page open. `intervalHours` selects how
old a report must be before it is fetched again: `0` (manual only), `24`, `168`
or `720`. Any other value is 400 `invalid_interval`. Enabling or changing the
interval schedules `nextRunAt = now + interval`; saving the same enabled
interval keeps the run already scheduled. Disabling, or `0`, clears
`nextRunAt` and stops future automatic passes.

A pass selects versions that have a published `content_sha256` (`missing = 0`,
`root_unavailable = 0`) whose latest cache entry is missing or older than the
interval, **oldest first** (never-checked archives first). It skips `malicious`
verdicts unless `includeMalicious` is on (their cache lifetime is 100 days on
purpose), skips reports newer than the interval, and deduplicates by SHA-256: two
games sharing one archive hash are one lookup. Every request goes through the
same `lookup_hash` path as a manual scan — `GET /files/{sha256}` only, never an
upload — paced at one request per `4/minute` slot and stopped at the daily
budget. With `intervalHours = 0`, a manual run uses each cache row's own TTL as
its staleness window.

Failures are soft and recorded in `lastError` with a category prefix: a rejected
key (`invalid_key:`) stops the pass at once, an exhausted quota
(`quota_exceeded:`, daily budget or rate window) stops it, and an outage
(`outage:`) stops it after three consecutive failures; no key at all reports
`disabled:`. The schedule moves on either way: `lastRunAt`, `nextRunAt`,
`cursor` (last processed SHA-256) and `scannedLastRun` are persisted, so a
restart keeps the schedule, and the archives left over stay stale for the next
run. A library larger than 500 archives drains over several days instead of
failing. Every accepted PUT emits `virustotal.rescan_policy` (enabled, interval,
malicious opt-in, next run) and every pass emits `virustotal.rescan_run`
(`scanned`, `remaining`, `budgetExhausted`, error category). Neither event ever
carries the API key or a file.

**Modes.** `hash` (default) looks the archive hash up. `hash_and_binaries`
does the same and then hashes at most five executables/installers
(`exe`, `msi`, `dmg`, `pkg`, `appimage`) found beside the archive on a local
root, ranked installers first; every hash uses the same quota and returns its
own `ScanReport` under the same `versionId`. `upload` is opt-in per file:
it needs exactly one version, `confirmUpload: true` and
`iUnderstand: "public-sharing"` (the server also accepts `consent` under that
name; anything else is 422 `upload_consent_required`), a local archive (422
`upload_requires_local_archive`), and ≤ 650 MB (413 `upload_too_large`). Files
≤ 32 MB go to `POST /files`, larger ones through `GET /files/upload_url`. The
report for an upload is `verdict: "unknown"` until VirusTotal finishes
analysing it. No other mode ever uploads anything.

```jsonc
// POST /api/admin/virustotal/scan — explicit, consent-gated upload
{
  "versionId": 42,
  "mode": "upload",
  "confirmUpload": true,
  "iUnderstand": "public-sharing"
}
```

**Key precedence.** `LUDEX_VIRUSTOTAL_API_KEY` wins over the database row; the
admin API reports `source: "env"` and refuses `PUT`/`DELETE` with 409
`env_managed`. Responses expose only the `...last4` fingerprint. The key never
appears in logs, audit events or error messages.

**Configuration.** `LUDEX_VIRUSTOTAL_API_BASE` (default
`https://www.virustotal.com/api/v3`), `LUDEX_VIRUSTOTAL_PER_MINUTE` (4),
`LUDEX_VIRUSTOTAL_DAILY_LIMIT` (500) and `LUDEX_VIRUSTOTAL_TIMEOUT_MS` (20000).

**Audit.** Every looked-up hash emits `game.scanned` with `gameId`,
`versionId`, `sha256`, `verdict`, `mode` and `source`; never the key. The
verdict is advisory: it never deletes, quarantines or blocks an install.

## Library

| Method | Route | Notes |
|---|---|---|
| POST | `/api/library/scan` | admin/editor; 202 `{ started: boolean }`; scans every enabled root |
| GET | `/api/library/scan` | `ScanStatus` |
| GET | `/api/library/folders` | `{ gamesDir, mediaDir, dataDir }` (admin) |
| GET | `/api/library/roots` | admin + `admin` scope; `LibraryRoot[]`, ordered |
| POST | `/api/library/roots` | admin; `{ path, label?, enabled?, kind? }` (`kind`: `game` default or `rom`) → 201 `LibraryRoot`; 409 `root_exists` |
| PATCH | `/api/library/roots/{id}` | admin; `{ label?, path?, enabled?, position?, kind?, minFreeBytes? }` → `LibraryRoot`; 409 `root_kind_locked` when indexed versions exist; a path change clears the mount fingerprint |
| DELETE | `/api/library/roots/{id}?force=` | admin; 204; 409 `root_not_empty` unless `force=true` |
| POST | `/api/library/roots/{id}/scan` | admin/editor; 202 `{ started, rootId }`; scans that root only; always walks the tree |
| POST | `/api/library/roots/{id}/mount` | admin; re-checks the root's mount and tries its automount once (#290) → `LibraryRoot` |
| GET | `/api/library/watcher` | admin; `LibraryWatcherStatus` |

```ts
interface LibraryRoot {
  id: number; label: string; path: string;
  enabled: boolean; available: boolean; position: number;
  createdAt: string; lastScanAt: string | null; lastError: string | null;
  versionCount: number;
  /** `game` for game archives, `rom` for an emulator ROM library (#52). */
  kind: "game" | "rom";
  /** True when the configured mount is absent: offline, never deleted (#290). */
  offline: boolean;
  /** Free space kept free on the root, in bytes (#290, default 5 GiB). */
  minFreeBytes: number;
}

interface LibraryWatcherStatus {
  enabled: boolean; debounceMs: number;
  roots: { id: number; label: string; path: string }[];
  lastEventAt: string | null; lastScanAt: string | null;
  pending: boolean; lastError: string | null;
}
```

A root whose path is missing or unmounted is reported with `available: false`
and a `lastError`; its versions keep `missing = 0` and downloads answer
`404 root_unavailable`. Removing a root keeps games, progress and cloud saves.
An unmounted root is also `offline: true`: the scanner tries the matching
`.automount` (or the `_netdev` fstab entry) once, and a reconnect with an
unchanged mount identity (device id + mount-point marker) reuses the stored
index instead of rescanning. The per-root free-space floor refuses uploads and
cache extractions below `minFreeBytes` with `507 insufficient_space`.
See [`LIBRARY.md`](./LIBRARY.md) for scan ordering, mirror deduplication and
watcher platform limits, and [`MOUNTS.md`](./MOUNTS.md) for removable/network
roots.

## Library Health Center (#165)

One cached report tells an administrator whether the library is healthy and
offers safe repairs. Reading or starting a report requires the editor role;
actions that delete a database row or run the media collector require an
administrator **and** `confirm: true`.

| Method | Route | Notes |
|---|---|---|
| GET | `/api/admin/health/library?severity=&category=&limit=&offset=` | admin/editor; latest cached report plus filtered findings. `limit` 1–500 (default 200) |
| POST | `/api/admin/health/library/scan` | admin/editor; 202 `{ reportId, status }`; 409 `health_running` while another report runs |
| POST | `/api/admin/health/library/actions` | admin/editor; body `{ action, findingIds?, confirm? }`. Destructive actions require admin + `confirm: true` (400 `confirmation_required`, 403 for editors) |

```ts
type HealthSeverity = "error" | "warning" | "info";
type HealthCategory =
  | "missing" | "unavailable" | "orphan" | "duplicate"
  | "metadata" | "integrity" | "counts";

interface LibraryHealthCounts {
  error: number; warning: number; info: number; total: number;
}

interface LibraryHealthReport {
  id: number; status: "running" | "completed" | "failed";
  trigger: "manual" | "scheduled" | "action";
  progress: number;            // percent, 0–100
  total: number;               // rows/files considered
  findingsCount: number; counts: LibraryHealthCounts;
  byCategory: { category: HealthCategory; count: number }[];
  error: string | null; startedAt: string; finishedAt: string | null;
}

interface LibraryHealthFinding {
  id: number; reportId: number;
  category: HealthCategory;
  kind: string;                // missing_archive, media_orphan, duplicate_game, …
  severity: HealthSeverity;
  gameId?: number; versionId?: number; rootId?: number;
  path?: string;
  title: string; detail: string;
  evidence: Record<string, unknown>;
  actions: HealthAction[];
  createdAt: string;
}

type HealthAction =
  | "rescan_root" | "refresh_metadata" | "mark_missing"
  | "remove_version" | "remove_orphan_game"
  | "media_gc_dry_run" | "media_gc_apply" | "review";
```

Checks: unavailable roots; missing archives (local files and S3 objects);
games with no available version; orphan game rows and unreferenced artwork;
duplicate games (normalised title + year, or provider id) and byte-identical
archives (`content_hash`); metadata gaps (cover, description, release date,
provider); index/disk count differences; and the findings of the latest
completed integrity report. No archive is hashed here: deep verification stays
in the integrity check.

The handler returns `{ report, findings, findingsTotal }`. When no report has
run yet `report` is `null`. Reports are generated in the background, persist
across restarts, and older reports are pruned after every successful run.

Action rules:

| Action | Role | Confirmation | Effect |
|---|---|---|---|
| `rescan_root` | editor | no | Queue a scan of the finding's root (or every root) |
| `refresh_metadata` | editor | no | Queue metadata enrichment for the finding's game |
| `mark_missing` | editor | no | Re-check the file, then set `missing = 1` (scanner behaviour) |
| `media_gc_dry_run` | editor | no | Return the media GC plan; deletes nothing |
| `media_gc_apply` | admin | yes | Delete unreferenced artwork past the grace period; archives are never touched |
| `remove_version` | admin | yes | Delete a missing version row; refuses while the file exists, and never deletes a file |
| `remove_orphan_game` | admin | yes | Delete a game with no versions and no progress, bookmarks or saves |
| `review` | client | — | Open the related game for a human decision; the API rejects it with `unknown_health_action` |

Every applied action is written to the audit log as
`health.action_applied`; starting a report writes `health.scan_started`.
Scheduled by `LUDEX_HEALTH_INTERVAL_HOURS` (default 24, `0` disables).

## Integrity checks

| Method | Route | Notes |
|---|---|---|
| POST | `/api/integrity/check` | admin + `admin` scope; `{ scope?: "all" \| "archives" \| "media" }` → 202 `{ reportId, status }`; 409 `integrity_running` |
| GET | `/api/integrity/reports?limit=` | admin; newest first, `limit` 1–200 (default 20) |
| GET | `/api/integrity/reports/{id}` | admin; `{ report, findings }`; 404 `report_not_found` |
| GET | `/api/integrity/content-hashes` | admin; full archive hash backfill state (#216): `{ running, pending, hashed, failed, total, startedAt, finishedAt, lastError, rowsPerSecond }` |
| POST | `/api/integrity/content-hashes` | admin; starts a full backfill in the background → 202 with the status, or 200 when a run was already active (it keeps picking up pending rows) |

```ts
type IntegrityScope = "all" | "archives" | "media";

interface IntegrityReport {
  id: number; scope: IntegrityScope;
  status: "running" | "completed" | "failed";
  checked: number; findingsCount: number;
  error: string | null; startedAt: string; finishedAt: string | null;
}

interface IntegrityFinding {
  id: number; kind: "missing" | "corrupt" | "size_mismatch";
  targetType: "archive" | "media"; targetId: string | null;
  path: string | null; detail: string | null; createdAt: string;
}
```

Checks never delete anything: findings are informational. The first successful
hash of an archive or media file becomes its baseline. Scheduled by
`LUDEX_INTEGRITY_INTERVAL_HOURS` (default 168, `0` disables).

## Backups (#169)

Backup archives are read from and written to `LUDEX_BACKUP_DIR`
(default `{LUDEX_DATA_DIR}/backups`). Clients only name an archive by its file
name; the server canonicalises it and rejects any name or symlink that escapes
the directory. The archive format and the `ludex-backup` CLI are unchanged
(see [`BACKUP.md`](./BACKUP.md)).

| Method | Route | Notes |
|---|---|---|
| GET | `/api/admin/backups` | admin + `admin` scope; `{ directory, backups: BackupEntry[] }`, newest first |
| POST | `/api/admin/backups` | admin; `{ dryRun?, includeMedia?, uploadS3? }` → 201 `BackupCreated`; `409 backup_busy` |
| POST | `/api/admin/backups/{name}/verify` | admin; re-checks every SHA-256 and opens the snapshot; `422 backup_failed` on a corrupt archive |
| POST | `/api/admin/backups/{name}/restore` | admin; `{ dryRun?, includeMedia?, confirmation? }`; `dryRun` previews, a real run requires `confirmation` equal to `{name}` and writes a `ludex-pre-restore-*` safety copy first; `400 confirmation_required`, `409 restore_blocked`, `422 backup_failed` |
| GET | `/api/admin/backups/{name}/download` | admin; authenticated binary stream (`application/gzip`) for an offsite copy |
| DELETE | `/api/admin/backups/{name}?confirm={name}` | admin; `400 confirmation_required` when `confirm` does not match |

```ts
interface BackupEntry {
  name: string; path: string; size: number; createdAt: string;
  kind: "manual" | "pre_restore" | "other";
  verification: {
    state: "unverified" | "verified" | "failed";
    checkedAt: string | null; message: string | null;
    games: number | null; versions: number | null; users: number | null;
    saves: number | null; files: number | null; bytes: number | null;
    serverVersion: string | null;
  };
}

interface RestoreBackupResponse {
  dryRun: boolean; overwrote: boolean; files: number; bytes: number;
  games: number; versions: number; users: number; createdAt: string;
  safetyBackup: string | null; restartRequired: boolean;
}
```

Verification state is persisted next to each archive as
`<archive>.verify.json`; it never contains secrets. The database is replaced on
disk, so a real restore answers `restartRequired: true` and the server keeps
serving the previous data until it is restarted. Audit actions:
`backup.created`, `backup.restored`, `backup.deleted` (no secrets, only the file
name and counters).

## Object storage (#47)

Game archives can live on local roots (`local`, default) or in an
S3-compatible bucket (`s3`). Metadata, media and saves stay on local disk. The
API shape is unchanged: downloads and stream installs are proxied through the
server with the same auth rules.

`game_versions` gains `storage_backend` (`local`/`s3`), `object_key` and `etag`
(migration `0010_storage_ops.sql`). These columns are not exposed in
`GameVersion`; the download URL is identical for both backends.

| Behaviour | Result |
|---|---|
| `GET /api/games/{id}/download` on an `s3` row | proxied object, single `Range` supported (`206`/`416`), `Content-Disposition`, no redirect |
| object missing from the bucket | local file if present, else `404 file_not_found` |
| bucket unreachable / 5xx | local file if present, else `502 storage_unavailable` |
| `s3` backend configured but no usable client | local file if present, else `503 storage_unavailable` |
| `local` row (including all pre-#47 rows) | served from the library root as before |
| `GET …/local-path` on an `s3` row | `404 local_path_unavailable` |
| `GET …/stream`, `…/stream/manifest`, `…/stream/entries/{index}` on an `s3` row | archive staged under `{DATA}/tmp`, then streamed/served; the staged copy is removed when the response ends |

Configuration and operations: [`STORAGE.md`](./STORAGE.md).

## Metrics and health details (#48)

`GET /metrics` (root path, not under `/api`) exposes Prometheus text format:

- `ludex_http_requests_total{method,route,status}` and
  `ludex_http_request_duration_seconds{method,route}` with fixed buckets;
- `ludex_games`, `ludex_game_versions{missing}`, `ludex_library_roots{available}`;
- `ludex_ingest_jobs{status}`, `ludex_scan_running`,
  `ludex_scan_last_success_timestamp_seconds`, `ludex_scan_duration_seconds`,
  `ludex_scan_files{result}`;
- `ludex_webhook_deliveries{state}`, `ludex_webhook_retries`;
- `ludex_media_cache_files`, `ludex_media_cache_bytes`,
  `ludex_disk_free_bytes{volume}`, `ludex_database_size_bytes`;
- `ludex_process_uptime_seconds`, `ludex_build_info{version,commit}`,
  `ludex_storage_backend_info{backend}`, `ludex_integrity_findings{status}`.

When `LUDEX_METRICS_TOKEN` is set, scrapes require
`Authorization: Bearer <token>` (`401` otherwise). Without it, `/metrics` is
public but limited to 30 scrapes per minute per client IP (`429` beyond that).
Route labels use the axum route template (`/api/games/{id}`), never the concrete
id, so cardinality stays bounded.

Prometheus scrape configuration:

```yaml
scrape_configs:
  - job_name: ludex
    scrape_interval: 30s
    authorization:
      type: Bearer
      credentials_file: /etc/prometheus/ludex-metrics-token
    static_configs:
      - targets: ["ludex.lan:8080"]
```

## Observability dashboard (#170)

One admin-only snapshot feeds the in-product **Admin → Observability** page.
It aggregates the in-process metrics registry, background worker counters, the
database pool, storage volumes, the audit log, webhook deliveries and the last
integrity report. Nothing is sampled on disk: the windowed series comes from a
fixed 288-slot (24 h at 5 min) in-memory timeline, and a response never carries
more than 96 points. Every list is capped (12 audit events, 8 webhook failures,
8 findings), so the endpoint stays cheap with a large library.

```ts
type ObservabilityWindow = "1h" | "24h";

interface ObservabilitySnapshot {
  generatedAt: string; window: ObservabilityWindow;
  server: { version: string; commit: string; uptimeSeconds: number; startedAt: string };
  requests: {
    total: number; perSecond: number; success: number; redirects: number;
    clientErrors: number; serverErrors: number; errorRate: number;
    averageMs: number; p50Ms: number; p95Ms: number; p99Ms: number;
  };
  series: { at: string; requests: number; success: number; redirects: number;
            clientErrors: number; serverErrors: number; averageMs: number }[];
  topErrors: { method: string; route: string; status: number; count: number }[];
  active: { scans: number; ingestRunning: number; ingestQueued: number;
            downloads: number; integrityRunning: boolean };
  database: { ok: boolean; backend: string; sizeBytes: number; latencyMs: number;
              connections: number; idleConnections: number; maxConnections: number };
  storage: {
    backend: string;
    disk: { dataFreeBytes: number; gamesFreeBytes: number; mediaFreeBytes: number };
    media: { files: number; bytes: number };
    saves: { snapshots: number; bytes: number };
    backups: { archives: number; bytes: number; latestAt: string | null };
    roots: { label: string; enabled: boolean; available: boolean;
             versions: number; lastError: string | null }[];
  };
  recentEvents: { id: number; action: string; actorKind: string;
                  targetType: string | null; targetId: string | null;
                  createdAt: string | null }[];
  webhooks: { pending: number; failed: number;
              recentFailures: { id: number; event: string; statusCode: number | null;
                                attempts: number; lastError: string | null;
                                nextAttemptAt: string | null }[] };
  integrity: { last: { id: number; status: string; findings: number;
                       startedAt: string | null; finishedAt: string | null } | null;
               recentFindings: { kind: string; targetType: string; targetId: string | null;
                                 detail: string | null; createdAt: string | null }[] };
  prometheus: { endpoint: string; tokenProtected: boolean };
}
```

| Method | Route | Notes |
|---|---|---|
| GET | `/api/admin/observability?window=1h\|24h` | admin + `admin` scope. `window` defaults to `1h`; any other value is `400 invalid_window` |

- Latency percentiles come from the cumulative histogram since process start;
  `requests.*` and `series` cover the selected window only.
- `topErrors` lists the five most frequent 4xx/5xx route templates since
  process start; it is capped and never contains a concrete id or query string.
- `active.downloads` counts archive transfers currently streaming, including
  range and entry streams.
- `storage.backups` aggregates `{data_dir}/backups` archives created by
  `ludex-backup`; it is zero when the operator backs up elsewhere.
- Library root **paths** and integrity finding paths are never returned; roots
  are identified by their label. The metrics token is reported as configured or
  not, never echoed.
- The web page refreshes every 30 s, can be refreshed on demand, and offers
  quick links to `/metrics`, the recent audit events and the integrity report.

## Media cache garbage collection

| Method | Route | Notes |
|---|---|---|
| POST | `/api/media/gc?dryRun=true\|false` | admin + `admin` scope; `dryRun` defaults to `true` |

```ts
interface MediaGcResult {
  dryRun: boolean; graceHours: number;
  scanned: number; referenced: number;
  orphanFiles: number; orphanBytes: number;
  deletedFiles: number; deletedBytes: number;
  candidates: string[]; // up to 100 orphan file names
  startedAt: string; finishedAt: string;
}
```

Only unreferenced files older than `LUDEX_MEDIA_GC_GRACE_HOURS` (default 24)
are removed; files referenced by a game or user row are never deleted. A
scheduled run is enabled by `LUDEX_MEDIA_GC_INTERVAL_HOURS` (default `0`).

## Ingest (admin/editor) — adapted from gv-downloader

| Method | Route | Notes |
|---|---|---|
| GET | `/api/ingest/downloads` | `IngestJob[]`, newest first |
| POST | `/api/ingest/downloads` | `{ url, title? }` → 201 `IngestJob` |
| GET | `/api/ingest/downloads/{id}` | `IngestJob` |
| DELETE | `/api/ingest/downloads/{id}` | cancel; deletes `.part`; 204 |
| POST | `/api/ingest/downloads/{id}/retry` | resume error/cancelled job |
| PUT | `/api/ingest/downloads/{id}` | `{ url }` replace URL, requeue if stopped |
| GET | `/api/ingest/files` | `{ name, size, partial, modifiedAt }[]` |
| DELETE | `/api/ingest/files/{name}` | delete a library file; 204 |
| POST | `/api/ingest/files/{name}/verify` | full archive test → `{ ok, log }` |
| GET | `/api/ingest/stats` | `{ gamesDir, diskTotal, diskFree, libraryBytes, gameCount, activeJobs }` |

A successful ingest triggers `library/scan` automatically.

## News

| Method | Route | Notes |
|---|---|---|
| GET | `/api/news` | `NewsPost[]` |
| POST | `/api/news` | admin; `{ title, body }` |
| PATCH | `/api/news/{id}` | admin |
| DELETE | `/api/news/{id}` | admin |

## Server config

| Method | Route | Notes |
|---|---|---|
| GET | `/api/config` | public; `{ serverName, version, features: { igdb, steam, ingest, localMode, archiveSha256 }, maxUploadBytes, defaultLocale, parallelPartsMax }` (`parallelPartsMax: 8` #217, `archiveSha256` #216) |
| GET | `/api/admin/server` | admin; `{ serverName, defaultLocale }` |
| PUT | `/api/admin/server` | admin; `{ defaultLocale?: string \| null }` → `{ serverName, defaultLocale }`; `null`/`""` clears it (#188) |

## Desktop (Tauri) commands

The web bundle runs in both browsers and Tauri. `apps/web/src/lib/native.ts`
detects Tauri (`window.__TAURI_INTERNALS__`) and calls these commands; in a
browser every function reports `available: false`.

```ts
interface LocalSettings {
  mode: "local" | "remote";
  serverUrl: string;            // remote URL, or the embedded server URL
  token: string | null;         // JWT
  gamesDir: string | null;      // local library folder
  installDir: string;           // mirrors the default install location (#99)
  installRootConfirmed: boolean; // user confirmed a drive-based install root (#145)
  downloadDir: string;          // mirrors the default download location; empty = {installDir}/.ludex-tmp
  locations: InstallLocation[]; // named install/download/temp folders (#99)
  serverPort: number;           // preferred embedded port, 0 = random
  streamInstall: boolean;       // remote ZIP installs stream per-entry instead of storing the archive
  downloadPolicy: "automatic" | "stream" | "classic"; // #235: how a version is transported. `automatic` (default) resolves per version: server file manifest when available (#231), else a per-entry ZIP stream, else the classic archive. `stream` and `classic` pin one path for troubleshooting. A probe that finds no ready cache falls back silently; only a started transfer that fails states its reason on the job. The removed `installTransport` (`classic | auto | files`) is migrated (`classic` → `classic`, `auto`/`files` → `automatic`) and never written back
  serverFileCache: boolean;          // #241: serve the embedded server's extracted files in local mode (default true); a remote server keeps its own LUDEX_EXTRACTED_CACHE opt-in. Applies at the next local server start
  serverFileCacheBudgetGb: number;   // #241: budget of the embedded extracted cache in GiB, default 50, clamped 1..1000; the server also has a bounded default, never unbounded
  downloadStaging: "configured" | "installVolume"; // #226/#235: where the archive is staged. Default "installVolume": next to the install, so a NAS download folder is not read back over SMB. "configured" keeps the download folder and survives migration only when the user picked it explicitly
  downloadStagingConfirmed?: boolean; // #235: true once the user picked a staging policy explicitly; a settings file without it had the historical "configured" default and migrates to "installVolume"
  keepArchives: boolean;        // keep the downloaded archive after install
  archivePasswords: string[];   // tried in order
  bandwidthLimitKib: number;    // global cap stored in KiB/s; the UI presents Mb/s (#199), 0 = unlimited
  downloadStallTimeoutSecs: number; // idle seconds before a download reconnects with Range (#195), default 30, clamped 5..600
  downloadRetryWindowSecs: number;  // automatic retry window in seconds (#212), default 21600 (6 h), 0 = until the app closes, clamped 60..604800 otherwise
  autoResumeDownloads: boolean;      // re-enter interrupted downloads on launch (#212), default true; never a paused/cancelled job; two consecutive unclean launches park the job instead (#234); LUDEX_SAFE_MODE=1 skips it
  keepAwakeAfterMinutes: number;     // #288: keep the machine awake this many minutes after the last install/game/stream ends; default 5, 0 releases immediately, clamped 0..60. Applies to the running inhibitor on save
  downloadConcurrency: number;       // parallel archive downloads (#221), default 1, clamped 1..2; extraction stays serialised
  shaderPrepAfterInstall: boolean;   // #293: prepare shaders after every install unless the game has its own choice; default false
  shaderPrepBudgetSecs: number;      // #293: time budget of one warm start, default 180, clamped 30..900
  shaderPrep: Record<string, { state: "never"|"queued"|"running"|"done"|"failed"|"cancelled"; enabled: boolean; preparedAt: string|null; cacheBytes: number; durationMs: number|null; message: string|null }>; // #293: per-game preparation records, keyed by game id as a string; device-local, never synced
  closeToTray: boolean;         // closing the window hides to the tray (default true)
  nativeTitleBar: boolean;      // OS title bar instead of Ludex's own (#111), default false
  launchAtLogin: boolean;       // #393: one current-user OS entry starts Ludex at sign-in, default false; written by `set_launch_at_login`, see docs/STARTUP.md
  startMinimized: boolean;      // #393: a start made by that entry stays in the tray, default false; ignored on a manual launch and cleared when `launchAtLogin` is off
  updateChannel: "stable" | "early"; // app updater channel (default stable)
  checkUpdatesOnStartup: boolean;    // throttled to once per 24 h
  lastUpdateCheckAt: string | null;  // RFC 3339, drives the throttle
  skippedUpdateVersion: string | null; // #163: no prompt/badge for this version
  notifiedUpdateVersion: string | null; // #213: OS banner already raised for this version
  diagnosticsEnabled: boolean;       // #171: opt-in anonymous reports, default false
  diagnosticsInstallId: string;      // #171: random local id, cleared when disabled
  discordPresence: boolean;          // Discord Rich Presence (#12), default false
  discordClientId: string;           // Discord application id, not a bot token
  installerSilentArgs: string[][];   // silent install attempts (#7), empty = presets
  installerTimeoutSecs: number;      // per attempt, default 600, clamped 30-7200
  steamRoot: string;                 // Steam folder override (#13), empty = detect
  compatUmuPath: string;             // umu-run override (#90), empty = detect
  compatProtonPath: string;          // Proton folder/script override (#90), empty = detect
  compatWinePath: string;            // wine override (#90), empty = detect
  defaultLaunchMode: "auto" | "native" | "proton" | "umu"; // new games on Linux (#89)
  audioDefaultSink?: string;         // #289 global output override; empty = follow the system default
  ludusaviManifestPath: string;      // explicit manifest file (#107), empty = managed copy then a detected install
  ludusaviBinary: string;            // ludusavi executable (#107), empty = PATH; fallback only
  ludusaviManifestAutoUpdate: boolean; // startup refresh (#153), default true, max once per 24 h
  ludusaviManifestUrl: string;       // mirror/pinned manifest URL (#153), empty = the canonical upstream manifest
  winePrefix: string;                // Wine/Proton prefix override (#107), empty = detect
  /** Ambiguous cross-platform save identities resolved by the user (#294).
   *  `identity` is the logical form, `path` the local folder picked. */
  saveIdentityMappings: { gameId: number; identity: string; path: string }[];
  cloudAutoSync: boolean;            // global automatic save backup (#108), default true
  cloudDeviceId: string;             // random UUID generated on first use, not a hardware id
  cloudDeviceLabel: string | null;   // null = host name, then "Desktop"
  servers: ServerProfile[];          // saved servers (#24), metadata only
  activeServerId: string;            // profile backing serverUrl/token
  sunshineAppsPath: string;          // Sunshine apps.json override (#97), empty = detect
  sunshineConfPath: string;          // Sunshine sunshine.conf override (#97)
  moonlightBinary: string;           // Moonlight binary override (#98), empty = detect
  moonlightConfigPath: string;       // Moonlight config override (#98), empty = detect
  moonlightHost: string;             // manual host name/IP fallback (#151), empty = use saved hosts
  consoleMode: boolean;              // publish one Ludex console app instead of one app per game (#172), default false
  consoleAppName: string;            // Sunshine name for the console app (#172), empty/blank = "Ludex"
  consoleFullscreen: boolean;        // console app starts fullscreen (#172), default true; off publishes --windowed
  consoleExitShortcut: string;       // in-console quit chord back to the desktop (#172), default "f12"
  consolePerGameApps: boolean;       // expert: also keep one Sunshine app per game (#172), default false
  gamevaultRoots: string[];          // ordered GameVault install roots (#134)
  gamevaultScanDepth: number;        // executable search depth for scans, 4-8, default 6
  launcherSources: LauncherGame["source"][]; // sources launcher_scan may read (#155); all by default, empty = none
  overlayEnabled: boolean;           // in-game overlay (#144), default true
  overlayTrigger: "doubleHome" | "chord" | "keyboard"; // native gesture, default doubleHome
  overlayOpacity: number;            // panel background opacity, 0.35-1.0, default 0.92
  overlayScale: number;              // panel scale, 0.6-1.3, default 1.0
  overlayTabs: ("game" | "library" | "downloads" | "achievements")[]; // shown tabs; "game" always drawn
  overlayDisabledGames: number[];    // per-game opt-outs (#144), local to this device
  gameControllers: Record<string, { deviceId: string; name: string }>; // #314: per-game preferred controller (`vendor:product`), device-local, never synced
}

interface InstallLocation {
  id: string;                   // stable id; "" on create, filled by the backend
  label: string;                // 1-60 characters
  path: string;                 // absolute folder
  kind: "install" | "download" | "temp";
  default: boolean;             // at most one per kind
}

interface LocationStatus extends InstallLocation {
  exists: boolean;              // the folder itself exists right now
  writable: boolean;            // a probe file can be created
  freeBytes: number | null;     // null when the drive is missing
  totalBytes: number | null;
  note: string | null;          // missing drive, read-only, will be created…
  requiredBytes: number | null; // set by check_location
  freeSpaceOk: boolean | null;  // null when free space is unknown
}

/** #145: one detected install-root candidate; nothing is created. */
interface StorageSuggestion {
  path: string;                 // e.g. "C:\\Games", "~/Games"
  label: string;                // "C:", "Home", volume name
  volume: string;               // volume/mount root
  kind: "fixed" | "removable" | "network" | "other";
  exists: boolean;
  writable: boolean;
  freeBytes: number | null;
  totalBytes: number | null;
  recommended: boolean;
  current: boolean;             // equals the current default install root
  fallback: boolean;            // {appDataDir}/Games
  nearlyFull: boolean;          // < 10 GiB free or < 10% of the volume
  note: string | null;
}

/** #145. `needsChoice` is `!installRootConfirmed`; `install_game` accepts the
 *  path directly (`installDir`) while the root is not saved as a location. */
interface StorageSuggestions {
  suggestions: StorageSuggestion[];
  recommendedPath: string | null;
  currentPath: string;
  currentIsFallback: boolean;
  needsChoice: boolean;
  platform: "windows" | "macos" | "linux";
}

interface InstalledGame {
  gameId: number; versionId: number; title: string; version: string | null;
  installPath: string; executable: string | null; sizeBytes: number;
  installedAt: string; lastLaunchedAt: string | null;
  /** Fingerprint of the archive this install came from, when known. */
  archiveHash: string | null;
  /** `ludex` entries were installed here, `adopted` folders were linked in place (#129); everything else is a launcher import (#13, #116). */
  source: "ludex" | "adopted" | "steam" | "epic" | "gog" | "ea" | "ubisoft" | "xbox" | "itch" | "heroic" | "lutris";
  /** External launch URI (`steam://rungameid/<appid>`) for imported entries. */
  launchUri: string | null;
}

/** Preview of a silent installer run (#7, #93). */
interface InstallerPlan {
  executable: string | null;
  detected: string[];       // installer-looking files in the install folder
  attempts: string[][];     // argument sets, in order
  timeoutSecs: number;
  interactive: boolean;
  platform: string;         // "windows", "linux", "macos"
  compatTool: string | null; // Linux: tool a run would use (UMU/Proton/Wine)
  prefix: string | null;     // Wine prefix the installer would write into
  repack: RepackState | null; // guided repack state (#214)
}

/** Repack payload detected after extraction (#214). */
interface RepackState {
  needed: boolean;          // no executable and a setup program exists
  ready: boolean;           // executable already recorded: never re-offered
  setup: string | null;     // best setup program, relative to installPath
  candidates: string[];     // every setup program found, best first
  markers: string[];        // payload markers (`data/`, `unarc.dll`, `2 .bin`)
  executableCandidates: string[]; // rescan of an install without an exe
  message: string;
}

interface InstallerAttempt {
  args: string[]; exitCode: number | null;
  timedOut: boolean; cancelled: boolean;
  error: string | null; durationMs: number;
}

interface InstallerReport {
  gameId: number; executable: string;
  success: boolean; cancelled: boolean; timedOut: boolean; interactive: boolean;
  exitCode: number | null; attempts: InstallerAttempt[];
  recordedExecutable: string | null; // set after a successful install
  candidates: string[];              // exe picker suggestions
  compatTool: string | null;         // Linux tool used (#93)
  logTail: string | null;            // last 8 KiB of the Linux installer log
  message: string;
}

/** Outcome of the guided repack flow (#214). */
interface RepackRunReport {
  gameId: number;
  setup: string;                     // setup program that ran
  success: boolean; cancelled: boolean; timedOut: boolean;
  exitCode: number | null;
  recordedExecutable: string | null; // single program after a successful exit
  candidates: string[];              // ranked programs found after the setup
  logTail: string | null;
  compatTool: string | null;
  message: string;
}

/** Discord Rich Presence state (#12). */
interface PresenceStatus {
  enabled: boolean; configured: boolean; connected: boolean;
  lastError: string | null; details: string | null; retryInSeconds: number;
}

/** One installed Steam game discovered on disk (#13). */
interface SteamGame {
  appId: number; name: string; installDir: string; libraryPath: string;
  sizeBytes: number; lastPlayed: number | null;
  matchedGameId: number | null; matchedTitle: string | null;
  imported: boolean; localGameId: number; // negative app id when unmatched
}

interface SteamPreview {
  roots: string[]; games: SteamGame[]; warnings: string[];
  matched: boolean;  // false: the server could not be listed
}

interface SteamImportReport {
  imported: InstalledGame[];
  skipped: { appId: number; title: string; reason: string }

/** One game another launcher installed on this machine (#116). */
interface LauncherGame {
  source: "steam" | "epic" | "gog" | "ea" | "ubisoft" | "xbox" | "itch" | "heroic" | "lutris";
  externalId: string;               // Steam app id, Epic AppName, GOG product id…
  name: string;
  installDir: string | null;        // null when the launcher exposes no folder
  launchUri: string | null;         // null when the launcher has no launch id
  sizeBytes: number;
  lastPlayed: number | null;        // Unix seconds, when the launcher records it
  detail: string | null;            // launcher-side detail shown next to the title
  issue: string | null;             // why it needs a manual launch URI
  matchedGameId: number | null;
  matchedTitle: string | null;
  imported: boolean;
  localGameId: number;              // negative id used when nothing matched
}

interface LauncherSource {
  id: LauncherGame["source"];
  label: string;
  found: number;
  available: boolean;               // false: not installed / unsupported platform
  disabled: boolean;                // #155: turned off in Settings → Integrations; nothing was read
  detail: string;                   // path or registry key read, or why it was not
}

interface LauncherPreview {
  roots: string[];                  // files, folders and registry keys read
  games: LauncherGame[];
  sources: LauncherSource[];
  warnings: string[];
  matched: boolean;                 // false: the server could not be listed
}

interface LauncherImportEntry {
  source: LauncherGame["source"];
  externalId: string;
  gameId?: number | null;           // manual mapping, overrides title matching
  launchUri?: string | null;        // manual URI for launchers without a deep link
}

interface LauncherImportReport {
  imported: InstalledGame[];
  skipped: { source: string; externalId: string; title: string; reason: string }[];
}

/** Adopting an existing local folder (#129). */
interface AdoptExistingInstall {
  gameId: number; title: string; source: string; installPath: string;
}

interface AdoptPreview {
  folder: string;              // canonical folder that would be stored
  executable: string | null;   // discovery choice; null when inconclusive
  executableCandidates: string[]; // ranked files found (#134)
  sizeBytes: number;
  fileCount: number;
  versionId: number;           // 0 = unknown, never guessed from the title
  version: string | null;
  warnings: string[];          // includes unreadable folders and depth notes
  existing: AdoptExistingInstall | null; // needs replace: true when not adopted
}

interface DeleteAdoptedPreview {
  folder: string; sizeBytes: number; fileCount: number;
  deleted: boolean;            // false for the preview call
  missing: boolean;            // folder already gone; only the row was removed
  warnings: string[];
}

interface ManifestReport { gameId: number; files: number; bytes: number; builtAt: string }

interface ManifestProgress {
  gameId: number; filesDone: number; filesTotal: number;
  bytesDone: number; bytesTotal: number; message: string;
}

type GameVaultMatchStatus = "exact" | "containment" | "ambiguous" | "none";

interface GameVaultCandidate {
  folder: string; name: string;
  sourceRoot: string;                // configured root it was found under (#134)
  executable: string | null;         // null = "link anyway and choose" (#134)
  executableCandidates: string[];    // ranked, best first (#134)
  sizeBytes: number; fileCount: number;
  metadataTitle: string | null;      // read from gamevault.json, never written
  matchedGameId: number | null; matchedTitle: string | null;
  matchStatus: GameVaultMatchStatus; // ambiguous is never adopted automatically
  installed: string | null;          // adopted / ludex / launcher id
  notes: string[];                   // depth, skipped subfolders, chosen exe…
  warnings: string[];                // unreadable folder, broken link, long path
}

interface GameVaultRootScan {
  root: string;
  candidates: number;
  warnings: string[];
  error: string | null;              // root unreadable or refused
}

interface GameVaultRootProposal {
  path: string;
  reason: string;                    // usual location, GameVault config file…
  exists: boolean;
  configured: boolean;               // already in the ordered list
  gameFolders: number;               // immediate folders that look like games
}

interface GameVaultScan {
  roots: GameVaultRootScan[];        // one per configured root, in order (#134)
  candidates: GameVaultCandidate[];  // deduplicated by canonical folder
  warnings: string[];
  matched: boolean;                  // false: the server could not be listed
  maxDepth: number;                  // folder depth used for this scan
}

interface GameVaultAdoptEntry {
  folder: string; gameId: number;
  versionId?: number | null; version?: string | null;
  executable?: string | null;        // chosen among the ranked candidates
}

interface GameVaultAdoptReport {
  adopted: InstalledGame[];
  skipped: { folder: string; reason: string }[];
}

/** How a game is started on Linux (#89) plus the shared working directory (#187); stored per game in the desktop index. */
interface LaunchOptions {
  mode: "auto" | "native" | "proton" | "umu";
  toolId: string;                    // compat_scan tool id, empty = best available
  prefixPath: string;                // empty = {installPath}/.prefix (#92)
  env: Record<string, string>;       // DXVK_*, PROTON_*, WINEDLLOVERRIDES…
  winetricksVerbs: string[];         // run on demand in the game prefix
  steamAppId: number | null;         // ProtonDB (#91) and GAMEID
  workingDir: string;                // cwd override; empty = automatic rule (#187)
  display: DisplayProfile;           // per-game Gamescope profile (#287); desktop by default
  audioSink?: string;                // #289: full PipeWire/Pulse sink name; empty = profile default
}

/** #287: nested Gamescope. The default is a strict no-op (desktop, untouched). */
interface DisplayProfile {
  mode: "desktop" | "gamescope";
  width: number;                     // game width, 0 until a profile is enabled
  height: number;                    // game height
  refresh: number;                   // Hz; 0 = desktop rate
  filter: string;                    // linear|nearest|fsr|nis|pixel|sgsr or empty
  adaptiveSync: boolean;             // #292: only when the build advertises --adaptive-sync and the output supports VRR
  hdr: boolean;                      // applied only when the build advertises --hdr-enabled and the output advertises HDR metadata
}

/** One PipeWire/Pulse sink (#289). */
interface AudioSink {
  index: number;                     // sink index used by move-sink-input
  name: string;                      // full sink name
  description: string;               // human label; falls back to the name
  isDefault: boolean;                // matches pactl get-default-sink
}

/** Result of probing the host audio stack (#289). */
interface AudioSinks {
  sinks: AudioSink[];
  defaultSink: string;               // the sound server default; empty = none
  globalDefault: string;             // Ludex override; empty = follow the system
  pactl: boolean;                    // false: audio routing is unavailable
  player: string | null;             // pw-play or paplay
}

/** Live volume/mute state for the console OSD (#289). */
interface AudioVolumeState {
  sink: string;
  label: string;
  percent: number;
  muted: boolean;
  available: boolean;                // false when no sink or a failed read
  pactl: boolean;
}

/** What an input device looks like to the player (#314). */
type ControllerRole = "wheel" | "gamepad" | "joystick" | "mouse" | "keyboard" | "unknown";

/** One device read from /proc/bus/input/devices (#314). */
interface InputDevice {
  name: string;
  vendor: string | null;             // four lowercase hex digits
  product: string | null;
  deviceId: string | null;           // "046d:c260"; null = SDL cannot match it
  jsIndex: number | null;            // 2 for /dev/input/js2
  eventIndex: number | null;         // 261 for /dev/input/event261
  jsPath: string | null;
  eventPath: string | null;
  connected: boolean;                // the kernel node still exists
  role: ControllerRole;
  isJoystick: boolean;               // SDL presents it as a controller
}

/** The launch-time device order (#314); Linux only, read-only. */
interface ControllerInventory {
  available: boolean;                // false off Linux or in a sandbox
  source: string;                    // path that was read, for support
  note: string | null;               // why the list is unavailable
  devices: InputDevice[];            // joysticks first, in js order
}

/** The preferred controller of one game (#314); device-local, never synced. */
interface ControllerPreference { deviceId: string; name: string }

/** What the next launch adds to the environment (#314). */
interface ControllerLaunch {
  env: Record<string, string>;       // SDL_GAMECONTROLLER_IGNORE_DEVICES, SDL_GAMEPAD_IGNORE_DEVICES, SDL_JOYSTICK_DEVICE
  summary: string | null;            // applied, for the launch log
  warning: string | null;            // missing device: environment untouched
}

interface GameControllers {
  inventory: ControllerInventory;
  preferred: ControllerPreference | null;
  launch: ControllerLaunch;
}

/** One detected Steam/Proton/UMU/Wine tool (#90). */
interface CompatTool {
  id: string;                        // "umu:<path>", "proton:<dir>", "wine:<path>"
  name: string;
  kind: "umu" | "proton" | "wine";
  version: string | null;            // Proton `version` file when present
  path: string;                      // umu-run, proton script or wine binary
  protonPath: string | null;         // Proton folder (PROTONPATH)
  source: string;                    // "path" | "steam" | "compatibilitytools.d" | "override"
  steamRoot: string | null;
}

interface CompatScan {
  platform: string; linux: boolean;
  steamRoots: string[];              // libraries whose Proton builds were read
  tools: CompatTool[];               // UMU first, then GE/Proton, then Wine
  umu: string | null; proton: string | null; wine: string | null;
  winetricks: string | null; protonfixes: string | null;
  defaultMode: "auto" | "native" | "proton" | "umu";
  steamClientPath: string | null;    // STEAM_COMPAT_CLIENT_INSTALL_PATH
  suggestedVerbs: string[];
  warnings: string[];
  gamescope: GamescopeInfo | null;   // #287: probed with `gamescope --help`
  displayCapabilities: DisplayCapabilities; // #292: per connected output
}

/** #292: one connected output, from `/sys/class/drm`. */
interface DisplayOutput {
  connector: string;                 // "card0-DP-1"
  status: string;                    // `status` file; connected
  active: boolean;                   // `enabled` (or the only connected output)
  vrr: "supported" | "incapable" | "unknown";   // `vrr_capable`
  hdr: "supported" | "incapable" | "unknown";   // EDID CEA HDR static metadata
  maxRefresh: number | null;         // EDID range limits / detailed timing, Hz
  colorDepth: number | null;         // EDID video input definition, bits per channel
}

interface DisplayCapabilities {
  outputs: DisplayOutput[];          // connected outputs, sorted by connector
  active: string | null;             // connector considered active
}

/** #287: what the installed Gamescope advertises; support is never inferred from the version. */
interface GamescopeInfo {
  path: string;
  version: string | null;
  hdr: boolean;                      // `--hdr-enabled` in the help output
  adaptiveSync: boolean;             // #292: `--adaptive-sync` in the help output
  filters: string[];                 // values listed for `--filter`; empty = unsupported
}

interface PrefixInfo {                // #92
  gameId: number; path: string; custom: boolean;
  exists: boolean; sizeBytes: number;
}

interface WinetricksReport {
  verbs: string[]; success: boolean; timedOut: boolean;
  exitCode: number | null; output: string; durationMs: number;
}

/** ProtonDB summary (#91), cached seven days in the desktop index. */
interface ProtonDbRating {
  appId: number | null;
  status: "ok" | "cached" | "stale" | "unavailable" | "notFound" | "noAppId";
  tier: "platinum" | "gold" | "silver" | "bronze" | "borked" | "pending" | null;
  bestTier: string | null; trendingTier: string | null; confidence: string | null;
  total: number; score: number | null;
  url: string | null;                // https://www.protondb.com/app/<id>
  fetchedAt: string | null; message: string | null;
}

/** A game with a newer version on the server (#30). */
interface GameUpdate {
  gameId: number; title: string;
  installedVersionId: number; installedVersion: string | null;
  latestVersionId: number; latestVersionLabel: string | null;
  archiveSize: number; archiveHash: string | null; updatedAt: string | null;
  reason: "newVersion" | "replacedArchive";
}

interface PlaySession {
  id: string; gameId: number; startedAt: string; endedAt: string | null;
  minutes: number; seconds: number;
}

interface GamePlaytime {
  gameId: number; totalSeconds: number; sessions: number;
  firstPlayedAt: string | null; lastPlayedAt: string | null;
  byDay: { day: string; seconds: number }[];   // UTC days, newest first, 30 days
  recentSessions: PlaySession[];               // newest first
}

interface UpdateStatus {
  configured: boolean;              // false: build has no signing key
  channel: "stable" | "early";
  currentVersion: string;
  lastCheckedAt: string | null;
  endpoint: string;                 // GitHub latest.json the check used (#163)
  skippedVersion: string | null;    // #163: prompt/badge silenced for this version
  notify: boolean;                  // false when the version is skipped, or none is available
  available: { version: string; currentVersion: string; notes: string | null;
               publishedAt: string | null; releaseUrl: string; // (#163)
               isPrerelease: boolean; build: number | null;
               sizeBytes: number | null } | null; // release artifact size (#213)
  install: UpdateInstall;           // #312: how this copy is installed
  message: string | null;
}

/** How the running desktop install is managed, detected at update time (#312). */
interface UpdateInstall {
  kind: "appimage" | "dpkg" | "rpm" | "pacman" | "system" | "portable" | "bundled";
  package: string | null;           // owning package (dpkg/rpm/pacman)
  target: string | null;            // file an update has to replace
  owner: string | null;             // "user:group (mode)", when readable
  command: string | null;           // package-manager command (dpkg/rpm/pacman)
  alternateCommands: string[];      // AUR helper forms of a pacman package
}

/** Installed-binary self-check (#186). */
interface InstallCandidate {
  path: string;                     // full path of the other ludex.exe
  root: string;                     // scanned install root
  sizeBytes: number | null;
  modifiedAt: string | null;        // RFC 3339
  commit: string | null;            // build marker; null = pre-marker build
  differs: boolean;                 // not the running build
}

interface InstallMismatch {
  runningVersion: string;
  expectedVersion: string;          // version the updater reported as installed
  exe: string | null;
  detectedAt: string;               // RFC 3339
}

interface InstallHealth {
  runningExe: string | null;
  runningVersion: string;
  buildCommit: string;              // LUDEX_BUILD_COMMIT stamped at build time
  platform: string;                 // std::env::consts::OS
  logPath: string | null;           // {appDataDir}/logs/ludex.log
  installRoots: string[];           // scanned roots (empty outside Windows)
  duplicates: InstallCandidate[];
  pendingVersion: string | null;    // installed, not yet verified by a restart
  mismatch: InstallMismatch | null; // last update that did not take effect
}

interface InstallJob {
  jobId: string; gameId: number; versionId: number;
  phase: "queued" | "waitingForSpace" | "downloading" | "verifying"
       | "extracting" | "finalizing" | "paused"
       | "done" | "cancelled" | "error" | "interrupted";
  // `waitingForSpace` (#222): the head of the queue has no disk room yet. It
  //   keeps its queuePosition and starts by itself when a reservation is
  //   released (`check_install_space` re-evaluates it now).
  // `verifying` (#223): the archive is re-read for its SHA-256. Disk/CPU work,
  //   not network: the next queued download may already run. `bytesDone` is
  //   the hashed byte count, and the download's speed is 0 (never frozen).
  bytesDone: number; bytesTotal: number | null; speedBps: number;
  message: string | null; installPath: string | null;
  stream: boolean;              // job used a stream install (#114)
  resumable: boolean;           // a real checkpoint exists: paused, `.part` or completed entries
                                // "Resume" only when true, otherwise the UI says "Restart" (#205/#208)
  entriesDone: number | null;   // per-entry stream installs
  entriesTotal: number | null;
  currentEntry: string | null;  // entry currently being written
  resumedEntries: number | null;// files already present when this attempt started
  reconnecting: boolean;        // true while a stalled/dropped download waits to reconnect (#195)
  attempt: number;              // connection attempt that produced this snapshot; the next one while reconnecting
  lastError: string | null;     // last transport error, kept until the transfer completes (#195)
  stalledForMs: number | null;  // silence that triggered the stall, in milliseconds
  nextRetryAt: string | null;   // RFC 3339 time of the next automatic retry (#212); the row shows a countdown + "Retry now"
  httpStatus: number | null;    // HTTP status of the last response (#212); diagnostics only
  waitingForNetwork: boolean;   // true while retries are parked because the OS reports offline (#212)
  queuePosition: number | null; // install queue slot (#202); null when finished or from an older build
  prefetching: boolean;         // archive downloads ahead of its turn, another job holds the extractor (#221)
  space: InstallSpaceStatus | null; // peak disk requirement and volume (#222); ok=false while waiting
  verifiedSha256: string | null;    // archive digest proved before extraction (#216/#223), or the manifest's archiveSha256 (#231)
  fileManifest?: boolean;          // #231: this attempt downloads the server's files; no archive is written and nothing is extracted here
  manifestFallback?: boolean;      // #231: a file-manifest attempt fell back to the classic archive; `message` carries the reason
}

interface InstallSpaceStatus {  // #222
  volume: string;               // folder on the volume, for the message
  neededBytes: number;          // peak requirement, safety margin included
  freeBytes: number;            // what the filesystem reports now
  reservedBytes: number;        // held by the other active installs on that volume
  availableBytes: number;       // freeBytes - reservedBytes
  ok: boolean;
}

interface VerifyIssue {
  path: string;                 // relative to the install folder, "/" separated
  expectedSize: number; actualSize: number | null;
  expectedSha256: string; actualSha256: string | null;
}

interface VerifyReport {
  gameId: number;
  status: "ok" | "issues" | "noManifest";
  filesChecked: number; bytesChecked: number;
  missing: VerifyIssue[]; corrupt: VerifyIssue[];
  extra: { path: string; size: number }[];
  checkedAt: string; message: string | null;
}

interface RepairReport {
  gameId: number;
  repaired: string[];           // restored relative paths
  failed: string[];             // damaged paths the archive could not restore
  fallback: boolean;            // true: a full reinstall is required
  message: string;
  verify: VerifyReport;         // state after the repair
}
```

Cloud save types (#108):

```ts
type CloudSaveReason = "on" | "global_off" | "game_off";
type CloudSaveStrategy = "remote" | "keep_local";

interface CloudSaveStatus {
  gameId: number; serverConfigured: boolean;
  /** The server rejected the saved session (or none is stored): offer one
   *  sign-in, never retry. Also emitted as `cloud-save://auth-required`. */
  authRequired: boolean;
  /** `identity` is game + root kind + relative path, never an absolute path
   *  (#294). `availability` is `present`, `translated`, `pending_mapping`,
   *  `other_platform` or `missing`; a root that only exists on the other OS is
   *  `other_platform`, never `missing`. `resolvedPath` is set for `translated`. */
  paths: {
    path: string; kind: string; primary: boolean; exists: boolean;
    files: number; sizeBytes: number; lastModified: string | null;
    identity: string | null; rootKind: string | null; relativePath: string | null;
    originPlatform: "windows" | "proton" | "linux" | "macos" | "unknown" | string;
    availability: "present" | "translated" | "pending_mapping" | "other_platform" | "missing";
    resolvedPath: string | null;
  }[];
  /** Guessed folders and the automatic decision for each (#180). `status` is
   *  `saving`, `waiting` or `skipped`; `reason` explains a skip. */
  candidates: {
    path: string; source: string; confidence: string;
    status: "saving" | "waiting" | "skipped";
    reason: string | null; primary: boolean; sizeBytes: number;
  }[];
  localFiles: number; localBytes: number; localNewestMtime: string | null;
  latest: SaveSnapshot | null;
  lastHash: string | null; lastUploadAt: string | null; lastRestoreAt: string | null;
  toggle: { enabled: boolean; reason: CloudSaveReason };
  conflict: {
    localNewestMtime: string | null; lastUploadAt: string | null;
    lastHash: string | null; remoteSha256: string;
    remoteCreatedAt: string; remoteDeviceId: string | null;
  } | null;
  pending: { pending: boolean; attempts: number; nextAttemptAt: string | null; error: string | null };
  /** Identities this machine cannot resolve without one choice (#294). `reason`
   *  is `ambiguous` (several candidates validated) or `rejected` (a candidate
   *  existed but did not look like the same save). Nothing is picked silently. */
  pendingMappings: {
    gameId: number; identity: string; rootKind: string; relativePath: string;
    reason: "ambiguous" | "rejected" | string; candidates: string[];
  }[];
  deviceId: string | null;
  /** ISO timestamp of the last save detection, null when it never ran (#158). */
  lastDetectionAt: string | null;
  message: string | null;
}

interface CloudSaveRestoreOutcome {
  restored: boolean; strategy: CloudSaveStrategy;
  snapshotId: number | null; backupPath: string | null; message: string;
}

interface CloudSyncToggleResponse {
  gameId: number | null; globalEnabled: boolean;
  effective: { enabled: boolean; reason: CloudSaveReason };
}

/** Auto-managed Ludusavi manifest (#153). `path`, `source` and the file itself
 *  stay on the desktop machine and are never sent to the server. */
interface ManifestStatus {
  present: boolean;
  path: string | null;          // {appDataDir}/manifest/ludusavi-manifest.yaml
  version: string | null;       // "sha256:<12 hex>"
  updatedAt: string | null;     // last successful download, RFC 3339
  checkedAt: string | null;     // last check, successful or not
  source: string;               // effective download URL (official or mirror)
  sizeBytes: number;
  autoUpdate: boolean;          // ludusaviManifestAutoUpdate
  stale: boolean;               // older than 24 h, or never checked
  error: string | null;         // last download error; the cached copy is kept
  message: string;
}

interface ManifestUpdate extends ManifestStatus {
  updated: boolean;             // the cached file was replaced
  notModified: boolean;         // the server answered 304
}

/** Game settings editor (#105/#147). `filePath` is relative to the install folder.
 *  `editable: false` means the UI never calls `read_game_config`; `note` gives
 *  the reason (binary/NUL bytes, over 1 MiB, unparseable, unsupported encoding,
 *  path escaping the install folder). No filename blacklist. */
interface ConfigFileInfo {
  path: string; name: string;
  format: "ini" | "cfg" | "toml" | "json";
  sizeBytes: number; entries: number; editable: boolean; note: string | null;
}
interface ConfigEntry {
  key: string;                  // Section/key (INI), section.key (TOML), a.b[0] (JSON)
  value: string;
  valueType: "string" | "number" | "boolean";
  section: string | null; line: number;
}
interface ConfigDocument {
  path: string; name: string; format: ConfigFileInfo["format"];
  sizeBytes: number; entries: ConfigEntry[]; note: string | null;
}
interface ConfigBackupRecord {
  id: string; gameId: number; filePath: string;
  backupPath: string;           // local machine only
  diff: string; bytes: number;
  origin: "manual" | "adapter" | "restore" | "common-field" | "sync";
  createdAt: string;            // RFC 3339
}
/** Common config fields (#148). Detection is read-only. An ambiguous match has
 *  no file/key/value: the UI lists `candidates` and never auto-picks. */
interface CommonFieldCandidate {
  file: string; key: string; value: string;
  valueType: "string" | "number" | "boolean";
  line: number; section: string | null;
  exact: boolean;               // key itself matched, not just its section
}
interface CommonFieldMatch {
  field: "language" | "playerName"; label: string;
  confidence: "certain" | "likely" | "ambiguous";
  source: "builtin" | "template"; // catalog heuristic vs pinned per-game mapping
  file: string | null; key: string | null; value: string | null;
  valueType: ConfigEntry["valueType"] | null;
  allowedValues: string[];      // values the file itself lists (GOG langs[n])
  candidates: CommonFieldCandidate[];
  note: string | null;
}
interface CommonFieldsReport {
  gameId: number; installPath: string;
  fields: CommonFieldMatch[];   // empty = no panel
  mappings: ConfigFieldMapping[];
  notes: string[];
}
interface ConfigFieldMapping {
  gameId: number;
  field: "language" | "playerName";
  file: string; key: string;    // relative to the install folder
  createdAt: string;
}
interface CommonFieldPreview {
  field: "language" | "playerName";
  file: string; key: string;
  currentValue: string; nextValue: string;
  unchanged: boolean; diff: string;
}
interface ConfigSyncPrefs {
  gameId: number; enabled: boolean;
  language: string; playerName: string; // last values handed over by the UI
  applyLanguage: boolean; applyPlayerName: boolean;
  lastAppliedAt: string | null; updatedAt: string;
}
interface AdapterField {
  id: string; label: string;
  control: "select" | "toggle" | "number" | "text";
  value: string | null;
  options: { value: string; label: string }[];
  file: string | null; key: string | null; // null = read-only / outside the install folder
  valueType: ConfigEntry["valueType"];
  note: string | null;
}
interface AdapterReport {
  gameId: number; installPath: string;
  adapters: Array<{
    id: "unreal" | "gog" | "godot" | "unity";
    label: string; detected: boolean; evidence: string | null;
    files: { path: string; label: string; exists: boolean }[];
    fields: AdapterField[]; notes: string[];
  }>;
  notes: string[];
}

/* -------------------- Multiple servers and accounts (#24) ----------------- */

interface ServerProfile {
  id: string;                         // "local" for the embedded server, else srv_<hash>
  label: string; url: string;
  username: string | null;            // a local reference, not a credential
  lastUsedAt: string | null; createdAt: string | null;
  active: boolean; local: boolean;
  hasToken: boolean;                  // a token is present in the secret store
}

interface ServerList {
  servers: ServerProfile[];
  activeId: string | null;
  tokenStorage: "keychain" | "database"; // where saved profile tokens live
  keychain: string | null;            // "secret-service" | "macos-keychain"
  warning: string | null;             // set while the SQLite fallback is used
  message: string | null;
}

interface ServerTest {
  ok: boolean; status: number | null; version: string | null;
  latencyMs: number; message: string;
}

/* ------------------ Sunshine host (#97) and Moonlight (#98) --------------- */

/** Runtime console status (#172); active only for `ludex --console`. */
interface ConsoleStatus {
  active: boolean;
  fullscreen: boolean;     // false when started with --windowed
  appName: string;         // configured console name, or "Ludex"
  exitShortcut: string;    // in-console quit chord, e.g. "f12"
}

interface SunshineStatus {
  detected: boolean; platform: string;
  appsPath: string | null; confPath: string | null; binary: string | null;
  source: string | null; overridden: boolean; appsFound: boolean;
  entries: number; managedEntries: number;
  needsElevation: boolean;   // Program Files install Windows refuses to write (#182)
  warnings: string[]; message: string;
}

interface SunshinePreviewEntry {
  gameId: number; title: string; name: string; cmd: string;
  workingDir: string; imagePath: string | null;
  action: "add" | "update" | "unchanged"; needsLudexScheme: boolean;
  console?: boolean;       // true for the console entry, which uses gameId 0 (#172)
}

interface SunshinePreview {
  status: SunshineStatus;
  entries: SunshinePreviewEntry[];
  removals: { name: string; gameId: number | null }[];
  skipped: { gameId: number; title: string; reason: string }[];
  canSync: boolean; message: string;
}

interface SunshineReport {
  written: boolean; dryRun: boolean;
  appsPath: string | null; backupPath: string | null;
  added: number; updated: number; unchanged: number; removed: number;
  managedEntries: number;
  skipped: { gameId: number; title: string; reason: string }[];
  message: string;
}

/** sunshine_sync rejects with this object, not a plain string (#182). */
interface SunshineError {
  code: "sunshine_error" | "sunshine_write_failed" | "sunshine_needs_elevation";
  message: string;
  needsElevation: boolean;   // PermissionDenied under Program Files: the grant can fix it
}

/** grant_sunshine_write_access result (#182). */
interface SunshineGrant {
  status: "granted" | "cancelled" | "failed";
  path: string | null;       // config folder the ACL change targeted
  message: string;
}

interface MoonlightHost {
  name: string; address: string;
  localAddress: string | null; remoteAddress: string | null;
  manualAddress: string | null; paired: boolean;
}

interface MoonlightStatus {
  detected: boolean; platform: string;
  binary: string | null; configPath: string | null;
  configSource: string | null;       // Moonlight.ini, Windows registry, Moonlight.conf, override (#151)
  configFound: boolean;
  manualHost: string | null;         // moonlightHost fallback (#151)
  hosts: MoonlightHost[]; supported: boolean;
  warnings: string[]; message: string;
}

interface StreamLaunch {
  launched: boolean; host: string; app: string;
  command: string[]; message: string;
}

interface StreamTarget {
  published: boolean; appName: string | null; gameId: number;
  hosts: MoonlightHost[]; moonlight: MoonlightStatus; sunshine: SunshineStatus;
  message: string;
}

/* Streaming host prerequisites (#291) */

type StreamCheckStatus = "ok" | "warning" | "missing" | "broken" | "unknown";

interface StreamCheck {
  id: string; label: string; status: StreamCheckStatus;
  detail: string; hint?: string;
}

interface DisplayOutput {
  name: string; connected: boolean; active: boolean | null;
  width: number | null; height: number | null;
}

interface NetworkMtu { interface: string; mtu: number; up: boolean; tunnel: boolean; }

interface MtuChoice {
  interface: string; mtu: number; packetSize: number;
  source: "override" | "tunnel" | "route" | "lowest"; detail: string;
}

interface StreamHostReport {
  supported: boolean; detected: boolean; ready: boolean;
  binary: string | null; version: string | null;
  configPath: string | null; configExists: boolean;
  configuredOutput: string | null; configuredAudio: string | null;
  configuredPacketSize: number | null;
  service: { unit: string | null; enabled: boolean; active: boolean; detail: string };
  capture: {
    kms: boolean; drmNodes: number; session: string | null;
    sessionType: string | null; seat: string | null;
    sessionActive: boolean | null; detail: string;
  };
  outputs: DisplayOutput[]; interfaces: NetworkMtu[]; mtu: MtuChoice | null;
  encoder: { available: boolean; hardware: boolean; names: string[]; detail: string };
  credentialsStored: boolean; configRevertible: boolean; firewallRevertible: boolean;
  checks: StreamCheck[]; warnings: string[];
  message: string; checkedAt: string; durationMs: number;
}

interface StreamConfigPlan {
  path: string; exists: boolean; output: string;
  packetSize: number; interface: string;
  edits: { key: string; value: string; previous: string | null }[];
  files: { path: string; action: "write" | "backup" | "delete"; bytes: number; mode: string; preview: string }[];
  commands: string[]; backup: string;
  needsElevation: boolean; applicable: boolean;
  blocked: string | null; warnings: string[]; message: string;
}

interface FirewallRule { protocol: "tcp" | "udp"; first: number; last: number; purpose: string; }

interface FirewallPlan {
  tool: "ufw" | "firewalld" | "nftables" | "none";
  label: string; rules: FirewallRule[]; commands: string[];
  applied: boolean; needsElevation: boolean; supported: boolean;
  blocked: string | null; message: string;
}

interface PairingOutcome {
  mode: "paired" | "pin-rejected" | "credentials-required" | "unreachable"
      | "invalid-pin" | "browser" | "failed";
  url: string; status: number | null; apps: number | null;
  credentialsSaved: boolean; message: string;
}

/* ------------------------- Remote play wizard (#179) ---------------------- */

type RemotePlayProtocol = "tcp" | "udp";

/** The only ports the wizard can map. TCP 47990 and UDP 5353 never appear. */
interface RemotePlayPortPlan {
  tcp: number[];                    // [47984, 47989, 48010]
  udp: number[];                    // [47998, 47999, 48000, 48010] (+ 48002 when microphone)
  leaseSecs: number;                // clamped 600..=7200
  microphone: boolean;
  total: number;
  neverMapped: number[];            // [47990, 5353]
  warnings: string[];
}

/** Every remote play command rejects with this object, not a bare string. */
interface RemotePlayFailure {
  code: "consent_required" | "cgnat" | "double_nat" | "upnp_unavailable"
      | "public_igd" | "sunshine_unsafe" | "sunshine_upnp_active" | "port_owned"
      | "upnp_fault" | "mapping_failed" | "verification_failed" | "cleanup_failed"
      | "lease_invalid" | "port_plan_invalid" | "no_lan_address"
      | "not_mapped" | "state_unavailable" | "detection_failed";
  message: string;
}

interface IgdDevice {
  location: string;                 // SSDP LOCATION (description URL)
  controlUrl: string;               // absolute WANIPConnection/WANPPPConnection control URL
  serviceType: string;
  friendlyName: string; model: string;
}

interface ActiveMapping {
  protocol: RemotePlayProtocol; externalPort: number; internalPort: number;
  internalClient: string; leaseSecs: number; description: string;
  expiresAt: number;                // Unix seconds
}

interface RemotePlaySession {
  gateway: IgdDevice | null;
  mappings: ActiveMapping[];
  publicIp: string | null; lanIp: string | null; updatedAt: string | null;
}

interface RemotePlayVpnAddress {
  address: string; interface: string; service: string;
}

interface RemotePlayVpnStatus {
  detected: boolean; services: string[];
  address: string | null;           // preferred VPN/mesh address (#206)
  addresses: RemotePlayVpnAddress[]; // every VPN/mesh address, with interface and service
  interfaces: string[];             // VPN adapters with no usable address (#206)
  message: string;
}

/** One classified local address (#206). */
interface RemotePlayLocalAddress {
  address: string; interface: string;
  kind: "vpn" | "lan" | "ipv6" | "cgnat" | "public" | "ula"
      | "link_local" | "loopback" | "virtual";
  service: string | null;           // set for a known VPN/mesh adapter only
  prefix: number;
}

/** The address the wizard advertises, with the reason it was chosen (#206). */
interface RemotePlayAdvertisedAddress {
  address: string | null;
  source: "vpn" | "lan" | "ipv6" | "none";
  interface: string | null; service: string | null;
  reason: string;                   // shown under the Moonlight address field
}

/** Remote play summary (#179, #206). */
interface SunshineRemoteStatus {
  running: boolean; configPath: string | null; portBase: number;
  portsOpen: number[];              // TCP ports answering on 127.0.0.1
  upnpEnabled: boolean;
  originWebUiAllowed: string | null; originPinAllowed: string | null;
  wanEncryptionMode: number | null;
  blockers: string[];               // unsafe sunshine.conf values; mapping refuses
  warnings: string[]; message: string;
}

interface RemotePlayUpnpStatus {
  available: boolean; friendlyName: string | null; model: string | null;
  message: string;
}

interface RemotePlayDirectAssessment {
  allowed: boolean;
  /** `ok`, `cgnat`, `double_nat`, `upnp_unavailable` or `public_igd`. */
  code: string; message: string; vpnRecommended: boolean;
}

interface RemotePlayStatus {
  platform: string; lanIp: string | null; ipv6: string | null;
  publicIp: string | null;          // public address probe, wizard only
  vpn: RemotePlayVpnStatus;
  addresses: RemotePlayLocalAddress[];       // every local address, classified (#206)
  advertised: RemotePlayAdvertisedAddress;   // address shown by the wizard (#206)
  sunshine: SunshineRemoteStatus;
  upnp: RemotePlayUpnpStatus; direct: RemotePlayDirectAssessment;
  active: RemotePlaySession;
  leaseDefaultSecs: number; leaseMinSecs: number; leaseMaxSecs: number;
  warnings: string[]; message: string;
}

interface RemotePlayPortResult {
  protocol: RemotePlayProtocol; port: number;
  status: "reachable" | "mapped" | "not_mapped" | "conflict" | "unknown";
  mapped: boolean;
  reachable: boolean | null;        // null for UDP: no external echo service
  description: string | null; note: string;
}

interface RemotePlayVerification {
  verified: boolean; publicIp: string | null; lanIp: string | null;
  reachable: boolean | null; ports: RemotePlayPortResult[];
  notes: string[]; message: string;
}

interface RemotePlayReport {
  enabled: boolean; publicIp: string | null; lanIp: string | null;
  leaseSecs: number; mappings: ActiveMapping[];
  verification: RemotePlayVerification; message: string;
}

interface RemotePlayCleanupPort {
  protocol: RemotePlayProtocol; port: number;
  status: "removed" | "absent" | "failed"; note: string;
}

interface RemotePlayCleanup {
  complete: boolean; removed: number;
  ports: RemotePlayCleanupPort[]; message: string;
}
```

| Command | Args | Returns |
|---|---|---|
| `get_settings` | — | `LocalSettings`; while the app lock is engaged (`locked: true`) the snapshot is returned with `token: null` so the webview cannot read the JWT |
| `save_settings` | `{ settings }` | `LocalSettings`; also re-applies the window decorations when `nativeTitleBar` changed (#111). Refused while the app lock is engaged |
| `set_native_title_bar` | `{ enabled }` | `LocalSettings`; shows the OS title bar (`true`) or Ludex's own (`false`) on the live window and persists it, no restart. No-op decoration change on macOS (#111) |
| `set_launch_at_login` | `{ enabled }` | `LocalSettings`; writes (`true`) or removes (`false`) the current-user login entry — LaunchAgent, XDG autostart file, `HKCU\…\Run` value — with the `--autostart` argument, then persists `launchAtLogin`. The flag is only stored when the OS call succeeded; disabling also clears `startMinimized`. Applies immediately, never elevates. Per-platform paths and contents: [`STARTUP.md`](STARTUP.md) (#393) |
| `apply_account_preferences` | `{ document }` | `LocalSettings`; mirrors the synced account document into `settings.json` (`accountTheme`, `accountBigPictureLayout`, `accountLibraryView`, `accountSound`, `accountHaptics`, `accountUpdatePrompt`, `accountUpdateNotifications`). Rejects unknown keys and never touches device paths, bandwidth, overlay settings, tokens or server profiles (#201, #213) |
| `overlay_status` | — | `OverlayStatus`; overlay feature switch/opacity/scale/tabs, running game with pid, presentation (`closed`, `window`, `inApp`), native listener status (backend, available, running, controllers, battery), capabilities, trigger deliverability, the "why it does not open" checklist, the foreground fullscreen hint, the last trigger verdict and the platform limitation note (#144, #190). Also re-arms a listener thread that failed to spawn. Local only |
| `set_overlay_settings` | `{ settings: OverlaySettingsPatch }` | `OverlayStatus`; merges any subset of `enabled`, `trigger`, `opacity`, `scale`, `tabs`, `disabledGames`, validates/clamps it, persists it and applies it live (an open overlay picks up opacity/scale/tabs; disabling closes it) (#144) |
| `open_overlay` | — | `OverlayStatus`; opens the overlay. When the main window is focused it is drawn in-app (`presentation: "inApp"`); otherwise a transparent always-on-top `overlay` window is created on demand on the current monitor, shown, unminimized and focused with one retry (`presentation: "window"`). Refused when the overlay or the running game is opted out; the refusal and its reason are logged and returned in `lastTrigger` (#144, #190) |
| `close_overlay` | — | `OverlayStatus`; hides the overlay window and hands focus back (Windows: captured HWND; X11: `xdotool` when available). Never pauses or stops the game (#144) |
| `overlay_game_state` | — | `OverlayGameState \| null`; session id, game id, title, launch time, elapsed seconds, total playtime and per-game disable flag of the newest running game (#144) |
| `set_overlay_game_disabled` | `{ gameId, disabled }` | `OverlayStatus`; persists a per-game opt-out; disabling the running game closes the overlay (#144) |
| `overlay_show_big_picture` | — | `null`; closes the overlay, brings the main window forward and emits `overlay://navigate` with `/bigpicture` (#144) |
| `pick_folder` | `{ title? }` | `string \| null` |
| `local_server_start` | — | `{ url, token }` |
| `local_server_stop` | — | `null` |
| `local_server_status` | — | `{ running, url }` |
| `install_game` | `{ gameId, versionId, serverUrl, token, title, version?, executable?, installDir?, downloadDir?, locationId?, downloadLocationId?, expectedBytes?, stream? }` | `InstallJob` (starts background; survives dialog close). `locationId`/`downloadLocationId` pick #99 named locations; `installDir` is the direct-root override used while a #145 recommendation is not saved yet; `expectedBytes` is the archive size used for the peak disk estimate (archive + extracted × 1.5 + margin, #222). A job that cannot fit yet is queued as `waitingForSpace` instead of failing; an unknown id or a read-only/missing location still fails immediately |
| `cancel_install` | `{ jobId }` | `null` |
| `pause_install` | `{ jobId }` | `InstallJob` (`paused`; keeps the `.part`) |
| `resume_install` | `{ jobId, mode? }` | `InstallJob`; continues the **same** job (#205/#208). Accepts `paused`, `error`, `interrupted` and `cancelled` rows, including a job persisted by a previous app run: the worker is rebuilt from `install_job_params`, keeps the `.part`/staging path and the per-entry checkpoint, and never creates a second history row. `mode` is `null`/`"keep"` (same transport), `"download"` (explicit retry as a download) or `"stream"` (explicit restart of the per-entry stream); both reuse the job id. A `done` job or an unknown/legacy row without parameters is refused with a clear reason. A manual resume also clears the automatic-resume failure streak, including a job parked by the startup circuit breaker (#234) |
| `retry_install_now` | `{ jobId }` | `InstallJob` (#212); wakes a download waiting in a retry backoff. Same job id, same offset, same attempt budget. Refused with a string error when the job is not `reconnecting` or is from a previous session |
| `set_download_network_state` | `{ online }` | `null` (#212); the web shell forwards `navigator.onLine` (and the `online`/`offline` events). While offline, download and stream retries park without consuming an attempt |
| `get_install_job` | `{ jobId }` | `InstallJob` |
| `check_install_space` | `{ jobId }` | `InstallJob` (#222); re-evaluates the disk reservation of a `waitingForSpace` job ("Check again"). The scheduler already retries automatically when another job releases its reservation; this returns the refreshed row and starts the job when it now fits |
| `install_space_ledger` | — | `InstallSpaceTotal[]` (`{ volume, reservedBytes, jobs }`, #222); the per-volume reservation totals shown in Settings → Storage |
| `list_install_jobs` | — | `InstallJob[]`; active jobs first in queue order (`queuePosition`, lowest first, running install at the front), then history newest first |
| `reorder_install_job` | `{ jobId, action, position? }` | `InstallJob[]` (the new queue order, same shape as `list_install_jobs`). `action` is `"top"`, `"up"`, `"down"` or `"position"`; `position` is the 0-based place inside the waiting queue and is required (and validated) for `"position"`. Queued and paused jobs move; the running install is never preempted and is refused with a clear message, as is a finished job or a row from a previous session. Moving a job to the top makes it the next one the scheduler starts (#202) |
| `delete_install_job` | `{ jobId }` | `null`; removes one terminal (`done`, `cancelled`, `error`, `interrupted`) row from Downloads history. Refuses active and paused jobs. Never deletes the install folder, archives or `.part` files |
| `clear_finished_install_jobs` | — | `number` (rows removed); deletes every terminal history row, keeps active/paused jobs and all files on disk |
| `remote_installs_sync` | — | `{ claimed: string[], skipped: number, error: string \| null }`; picks up phone-queued installs (#167) via `GET /api/remote-installs?status=queued`, claims each row, starts the normal `install_game` pipeline and mirrors progress (`claimed` → `downloading` → `ready`/`failed`/`cancelled`) every 2 s. Safe to call repeatedly; two desktops racing get `409` on the loser |
| `list_installed` | — | `InstalledGame[]` |
| `launch_game` | `{ gameId, executable?, args? }` | `{ sessionId, tool, source }`; after the spawn, a worker thread waits up to 30 s (250 ms poll) for the first top-level window owned by the game PID and brings it forward (see *Focus on launch*), then hides Ludex on success. The lift is fire-and-forget: a game without a window never delays or fails the launch (#219) |
| `stop_game` | `{ sessionId }` | `null` |
| `game_session` | `{ gameId }` | `GameSession \| null`; the live session of that game (#191): `sessionId`, `gameId`, root `pid`, `startedAt`, `elapsedSeconds`, stored `executable` and `title`. Resolved from the same process registry the launch watcher owns, so it clears when the tracked tree exits; the game page polls it while open and invalidates on `game://exited` |
| `resume_game` | `{ gameId }` | `ResumeGameResult`; brings the running game's window back without launching a second instance. Windows: `EnumWindows` + `GetWindowThreadProcessId` picks the PID's top-level window, `ShowWindow` restores it and the focus ladder runs `SetForegroundWindow`, then the foreground-lock workaround (`AttachThreadInput` on the foreground thread), then `BringWindowToTop`; tool windows are skipped. Linux/X11: `xdotool search --pid`, then `windowmap` + `windowactivate --sync`. When no window is found or the window manager refuses focus, Ludex hides itself and returns `focused: false` with `reason` (`noWindow`/`focusRefused`) so the shell asks for Alt+Tab. macOS has no window-by-PID lookup and always takes that fallback; Wayland compositors may ignore the focus request (#191) |
| `force_close_game` | `{ sessionId }` | `ForceCloseResult` `{ escalated }`; stops the tracked process tree (same pass as `stop_game`), waits up to 2 s for the root PID and the session row to disappear, then escalates to a hard kill (`taskkill /F /T /PID` on Windows, a second `SIGKILL` tree pass elsewhere) and verifies again for up to 3 s. Returns an actionable error when the game is still alive; a closed game always leaves the session row finished, never a ghost `running` state (#191) |
| `uninstall_game` | `{ gameId }` | `null` |
| `move_install` | `{ gameId, targetDir }` | `InstalledGame` (new path) |
| `verify_install` | `{ gameId }` | `VerifyReport` |
| `repair_install` | `{ gameId }` | `RepairReport` |
| `open_path` | `{ path }` | `null` |
| `launch_logs` | `{ gameId }` | `LaunchLogEntry[]` (`{ name, path, size, modified }`), the game's retained `launch-<gameId>-<sessionId>.log` files newest first (#394). Read-only: the folder is `<appDataDir>/logs/`, `ludex.log` and other names stay out of the list |
| `launch_log_tail` | `{ path, lines? }` | `string`: the last `lines` lines (default 400, capped at 2000), UTF-8 lossy, no trailing newline. `path` must name a `launch-*.log` inside the app data log folder — a bare name is resolved there, anything whose canonical path leaves the folder (traversal, symlink) or is not a launch log is refused with a string error (#394) |
| `open_launch_log_folder` | `{ gameId }` | `null`; creates `<appDataDir>/logs/` when missing, then reveals it with the opener plugin (#394) |
| `get_disk_usage` | `{ path }` | `{ totalBytes, freeBytes }` |
| `list_recent_games` | `{ limit? }` | `InstalledGame[]`, newest launch first (default 8, max 50) |
| `get_game_playtime` | `{ gameId, days?, sessions? }` | `GamePlaytime` (defaults: 30 days, 10 sessions) |
| `check_game_updates` | — | `GameUpdate[]`; per-game failures are skipped |
| `update_game` | `{ gameId }` | `InstallJob`; installs the newest server version, keeps the previous install until the new files are in place |
| `check_for_updates` | `{ manual? }` | `UpdateStatus`; manual checks bypass the 24 h throttle. A skipped version keeps `available` but sets `notify: false` (#163) |
| `install_update` | — | `UpdateStatus` after download+install; refuses when no signing key is configured. Signature, disk and network failures return a specific message (#163). The install kind (AppImage, dpkg/rpm/pacman-owned, system-owned, portable ELF) is detected at update time and `UpdateStatus.install` tells the UI which action it may offer. A portable install is replaced atomically; a pacman-owned one is refused before the download; a system-owned one downloads, verifies and keeps the binary, then returns the exact `sudo install -m755` command without touching the file (#312) |
| `restart_app` | — | `null` (restarts Ludex; Linux/macOS after an update) |
| `update_status` | — | `UpdateStatus` without a network check: current version, channel, endpoint, skipped version, last check, and `install` (kind, package, target, owner, command, alternateCommands) (#163, #312) |
| `set_update_channel` | `{ channel }` | Persists `updateChannel` then re-checks on it; unknown values are rejected (#163) |
| `set_update_skip` | `{ version }` | Persists `skippedUpdateVersion` (`null` clears it) and returns the status without a network check. Silences prompts/badges only; clearing it also forgets `notifiedUpdateVersion` (#163, #213) |
| `notify_update_available` | `{ version, title, body, kind? }` | `boolean`; raises one OS notification (Windows toast, macOS Notification Center, Linux libnotify) for a new build (`kind` omitted/`"available"`, deduped by `notifiedUpdateVersion`) or a finished install (`"installed"`, one-shot). Refused with `false` when a game or console session runs, when the main window is focused and restored, when the account preference is not `app-and-os`, or when the platform/permission cannot show it. A click focuses Ludex and emits `ui://navigate` with `/updates`. Never starts a check, download or install (#213) |
| `update_install_health` | — | `InstallHealth`: running exe, installed version and `LUDEX_BUILD_COMMIT`, `{appDataDir}/logs/ludex.log` path, scanned Windows install roots, other `ludex.exe` copies with their own build marker, the version a just-finished install recorded, and the last update that did not take effect (#186) |
| `dismiss_update_mismatch` | — | `InstallHealth` after clearing a stored mismatch; a later successful update clears it automatically (#186) |
| `installer_plan` | `{ gameId?, executable? }` | `InstallerPlan`; never runs anything. On Linux `compatTool`/`prefix` show the tool a run would use. `repack` reports the guided setup state (#214) |
| `run_installer` | `{ gameId, executable?, interactive?, args? }` | `InstallerReport`; Windows runs `setup.exe` directly, Linux through UMU/Proton/Wine (#93); interactive runs use no arguments and no timeout |
| `run_repack_installer` | `{ gameId, setup? }` | `RepackRunReport`; runs the detected setup **interactively** (no silent switches, no timeout, never elevated), then rescans the install folder and records a single game executable. Refuses when one is already recorded (`ready`), keeping the guided flow from looping. `setup` must be one of `InstallerPlan.repack.candidates` (#214) |
| `cancel_installer` | `{ gameId }` | `null`; stops a running installer at the next poll |
| `set_executable` | `{ gameId, executable }` | `InstalledGame`; the file must be inside the install folder or its Wine prefix |
| `choose_executable` | `{ gameId }` | `InstalledGame \| null`; system file dialog, records the pick |
| `list_game_executables` | `{ gameId, refresh? }` | `GameExecutables`; scans the game's install folder (depth 4-8, default 6, bounded, loop-safe) for the Launch options pickers. `entries` are `{ path, name, sizeBytes, modifiedAt, kind: "launch" \| "installer" \| "uninstaller" \| "other", recommended }`; `path` is relative to `installPath` and never leaves it, `recommended` marks the `pick_executable` result. Installer kinds are `setup*`, `install*`, `gog*`; uninstallers are `unins*`, `uninstall*`. Works for `ludex` installs, adopted folders and launcher imports that have a folder; a row without a usable folder errors. Cached for 5 s, `refresh: true` rescans (#143) |
| `check_game_executable` | `{ gameId, path }` | `string`: the normalised forward-slash relative path. Resolves the value inside the install folder and rejects `..`, absolute paths outside it and symlink escapes; used before saving the server launch config (#143) |
| `compat_scan` | — | `CompatScan`; detects Steam roots, Proton builds, UMU, Wine, winetricks and protonfixes, plus Gamescope capabilities (#90, #287) |
| `controller_inventory` | — | `ControllerInventory`; launch-time joysticks from `/proc/bus/input/devices` and `/dev/input/js*` with role, `vendor:product`, node index and connection state. Read-only, Linux only; never opens a device (#314) |
| `game_controllers` | `{ gameId }` | `GameControllers`; the inventory, the stored preference and the environment the next launch adds (#314) |
| `set_game_controller` | `{ gameId, deviceId }` | `GameControllers`; stores a `vendor:product` pair or clears it with `null`. SDL wildcards (`0000`, `ffff`) are refused (#314) |
| `virtual_pad_status` | — | `VirtualPadAvailability`; `status` = `available` (the `/dev/uinput` node is writable), `missingPermission` (absent or not writable) or `unsupportedPlatform`, with `path` and the sentence naming the fix (#315) |
| `set_game_virtual_pad` | `{ gameId, enabled }` | `GameControllers`; stores or clears the per-game virtual gamepad opt-in in the device settings (never synced). Saving succeeds even when the host cannot create the device yet: the launch re-probes (#315) |
| `runtime_catalog` | — | `RuntimeCatalog`; the shipped, version-pinned "Make it run" manifest (#178). Managed providers carry an allow-listed HTTPS URL, size and SHA-256; `refresh.enabled` stays false until a signing key ships |
| `make_it_run_diagnose` | `{ gameId }` | `RuntimeDiagnosis`; platform/arch, detections, issues and the numbered plan. Reads filesystem/registry only, never the network (#178) |
| `make_it_run_apply` | `{ gameId, stepIds, consent }` | `RuntimeApplyReport`; refuses without `consent: true`, accepts only steps the current plan offers, downloads/verifies/installs in order, re-diagnoses after each step. Progress on `runtime://progress` |
| `make_it_run_cancel` | `{ gameId }` | `boolean`; asks the running apply to stop at the next chunk |
| `make_it_run_import` | `{ gameId, providerId, path }` | `RuntimeImportReport`; GPTK only: hashes the user's DMG in place, records path/SHA-256, never copies it |
| `make_it_run_pick_import` | `{ gameId }` | `string \| null`; native `.dmg` picker |
| `make_it_run_remove` | `{ gameId, providerId }` | `RuntimeRemovalReport`; deletes only the managed folder and cached archive, or forgets an imported DMG / registry redistributable without deleting any user file |
| `make_it_run_select` | `{ gameId, providerId }` | `RuntimeDiagnosis`; records a user-installed wrapper as the game's runtime |
| `set_runtime_prerequisites` | `{ gameId, prerequisites }` | `RuntimeDiagnosis`; records declared ids (`vcrun`, `dotnet`, `directx`, `physx`); unknown ids are rejected |
| `compat_rules_status` | — | `CompatRulesStatus`; active database (`schema`, `version`, `origin` = `shipped`/`cached`), rule and local counts, `degraded` + `notes`, cache/local paths, `signatureConfigured`, `lastCheckedAt`/`fetchedAt` and the last update `message`. Reads files only (#301) |
| `compat_rules_report` | `{ gameId }` | `CompatRulesReport`; the matched rules for one installed game with their reason, confidence, source, origin ("learned locally" vs "rule 2026.11"), every field they applied or kept (`user-choice` / `rule-conflict` / `duplicate`), known issues and prerequisites. Hashes the executable only when a rule matches by `exe_sha256`. Read-only (#301) |
| `compat_rules_update` | `{ force? }` | `CompatRulesStatus`; fetches `data/compat-rules.toml` and its `.minisig` from `main`, verifies the signature with the updater key, validates and caches atomically. Network/validation failures land in `message` (never a thrown error) and the active rules stay in use. Throttled to 24 h unless `force: true` (#301) |
| `get_launch_options` | `{ gameId }` | `LaunchOptions`; defaults when nothing was saved (#89). Paths are normalised before they reach a process API (#187) |
| `set_launch_options` | `{ gameId, options }` | `LaunchOptions`; validates env names, verbs, prefix, the working directory (must exist; a relative value is resolved against the install folder and stored absolute) and the display profile (resolution bounds, documented filter) (#89, #92, #187, #287) |
| `audio_sinks` | — | `AudioSinks`; `pactl list short sinks` + `pactl list sinks` descriptions + `get-default-sink`, plus Ludex's global override and the installed tone player (#289). A missing `pactl` is `pactl: false`, never an error |
| `audio_test_sink` | `{ sink }` | `string`; plays a generated 260 ms 440 Hz WAV on that sink through `pw-play --target` or `paplay --device`, returning the player used. Fails naming both when neither is installed (#289) |
| `audio_volume_state` | `{ sink? }` | `AudioVolumeState`; live volume/mute of the given sink, or the resolved default (#289) |
| `audio_volume_step` | `{ direction, sink? }` | `AudioVolumeState`; `up`/`down` step 5 %, `toggleMute`; exact `pactl set-sink-volume` or `set-sink-mute` arguments, then a fresh read (#289) |
| `set_audio_default_sink` | `{ sink }` | `null`; stores the global output override in `settings.json` (`audioDefaultSink`); an empty string clears it, a name that is not connected is refused (#289) |
| `wine_prefix_info` | `{ gameId }` | `PrefixInfo`; path, custom flag, existence and size (#92) |
| `launch_diagnostics_bundle` | `{ gameId }` | `LaunchBundleInfo { path, fileName, bytes, planHash, reportUrl }`; writes `{appDataDir}/diagnostics/launch-bundle-<gameId>-<stamp>.zip` with `manifest.json` (resolved plan, prefix health, distro/kernel/GPU driver, UMU/Proton/Wine/Gamescope versions, last failure), `report.md` and the retained `launch-*.log` files. Environment values whose key names a credential are masked, then `redact` strips bearer tokens, passwords, server URLs, e-mail/IP addresses, the account name, the hostname and the home directory (remaining paths become `<path:hash>`); the plan is identified by its SHA-256. No game file, save or account token is read. `reportUrl` is a prefilled GitHub new-issue URL with metadata only and no automatic upload (#298) |
| `portable_bundle_estimate` | `{ gameId }` | `PortableBundleEstimate { supported, platform, gameId, bytes, runtimeRequirement, executablePresent, reason }`; walks the install folder (the two Wine prefixes are excluded: `{install}/.prefix` and `support/prefix`) and reads the install row + launch options. `supported` is false off Linux; `runtimeRequirement` is `linux-native` or `windows-compat`; a missing executable or a launcher entry is reported in `reason` instead of failing (#332) |
| `create_portable_bundle` | `{ gameId, destination?, args? }` | `PortableBundleInfo { path, bytes, runtimeRequired, fileCount, replaced, copied }`; writes `run.sh` (0755), `install.sh` (0755), `ludex-game.json` and `support/README.txt` in the install folder, or copies the folder to `<destination>/<install folder name>` first (refusing an existing target or a destination inside the install) and generates there. Progress on `portable://progress { gameId, phase, bytesDone, bytesTotal, message }`. The scripts resolve `SCRIPT_DIR` at run time, contain no absolute path, no `$HOME` and no Ludex reference, refuse a missing or foreign `ludex-game.json`, and replace same-named files an archive shipped (`replaced`). Generated automatically after a successful `source: "ludex"` install; that failure only logs and emits `portable://status` (#332) |
| `export_game_profile` | `{ gameId }` | `ProfileExport` — `{ toml, warnings }`. One schema-versioned TOML document per game (#300): launch plan, display profile, prerequisites, notes and build stamps. The Wine prefix and the per-game audio device (#289) are absent, the tool is a name (never a path), the working directory is relative to the install folder and environment values holding a local path are dropped with a warning. Unknown keys from a newer profile are preserved |
| `preview_game_profile_import` | `{ gameId, text }` | `ProfileProposal` — `{ title, schemaVersion, appVersion, rulesVersion, diff, warnings, errors, canApply }`. Pure read: diffs the parsed document against the stored profile and never writes. `diff` rows are `{ field, before, after }` with dotted paths (`launch.mode`, `launch.env.DXVK_HUD`, `display.width`, `prerequisites`, `future.audio`). A missing Proton build, an unknown prerequisite or an absent working folder are warnings; invalid values are blocking `errors` (#300) |
| `apply_game_profile_import` | `{ gameId, text }` | `LaunchOptions`; re-parses and re-validates the reviewed text, refuses blocking errors, then writes the launch plan and the declared prerequisites. `prefix_path` and the per-game `audio_sink` (#289) are never touched; a missing tool resolves to best available and a missing working folder keeps the local choice (#300) |
| `reset_wine_prefix` | `{ gameId }` | `null`; deletes the game prefix after UI confirmation, refuses while the game runs |
| `run_winetricks` | `{ gameId, verbs? }` | `WinetricksReport`; runs `winetricks -q <verbs>` with the game prefix, 30 min timeout (#92) |
| `launch_plan_get` | `{ gameId }` | `LaunchPlanView`; the auto-configuration plan (#297): runtime, Proton preference, GAMEID/env, prefix policy, prerequisite recipe, wrappers, matched rules and the one-sentence summary, plus `stored`, `stale`, `running`, `lastFailure`. Reads the local index, files and DRM sysfs only |
| `launch_plan_refresh` | `{ gameId }` | `LaunchPlanView`; re-evaluates the rules against the current inputs and stores the result under `<appDataDir>/launch-plans/<gameId>.json` |
| `launch_plan_export` | `{ gameId }` | `string`; portable JSON (`kind: ludex-launch-plan`), no machine-specific paths |
| `launch_plan_cancel` | `{ gameId }` | `boolean`; cancels the prerequisite recipe of an automatic launch in flight |
| `protondb_rating` | `{ gameId, appId?, refresh? }` | `ProtonDbRating`; cached 7 days, never fails offline (#91) |
| `presence_status` | — | `PresenceStatus` (never blocks on the IPC socket) |
| `steam_scan` | — | `SteamPreview`; reads Steam metadata, matches titles, marks imports |
| `steam_import` | `{ appIds }` | `SteamImportReport`; no download, launches through Steam |
| `launcher_scan` | `{ sources?: LauncherGame["source"][] }` | `LauncherPreview`; reads Steam, Epic, GOG, EA, Ubisoft, Xbox, itch, Heroic and Lutris metadata (#116), matches titles and marks existing imports. `sources` is the enabled set (#155): a source outside it is never read and is reported with `disabled: true`; omitting it uses `launcherSources` from the settings |
| `launcher_import` | `{ entries: LauncherImportEntry[], sources?: LauncherGame["source"][] }` | `LauncherImportReport`; writes external rows with `launchUri`, `versionId: 0`, `source` = launcher id. Nothing is downloaded or copied; a second import of the same URI is refused, and an entry from a disabled source is skipped with a reason (#155) |
| `adopt_installation` | `{ gameId, folder, versionId?, version?, executable?, title? }` | `AdoptPreview`; canonicalizes and validates the folder, runs read-only executable discovery, returns ranked candidates, size/file count/warnings and any existing row. Writes nothing (#129, #134) |
| `confirm_adopt_installation` | `{ gameId, folder, versionId?, version?, executable?, replace?, title? }` | `InstalledGame`; writes the `source: "adopted"` row with `installRoot` = the folder's parent and `archiveHash: null`. Nothing is copied or moved. Replacing a `ludex`/launcher row requires `replace: true`; launcher-owned folders are refused |
| `build_install_manifest` | `{ gameId }` | `ManifestReport`; hashes the folder into `install_manifests` (progress on `install://manifest-progress`). No file is written inside the game folder |
| `unlink_installation` | `{ gameId }` | `null`; removes the index row, manifest and detected save paths. Files stay on disk |
| `delete_adopted_installation` | `{ gameId, confirmPath? }` | `DeleteAdoptedPreview`; without `confirmPath` it only counts files/size. With a `confirmPath` exactly equal to the canonical stored path it deletes the folder and the row. Refuses non-adopted rows, symlinks and folders directly inside a drive/home/install root |
| `scan_gamevault_folders` | `{ roots?: string[] }` | `GameVaultScan`; scans every configured root (or the given list) in one pass, with per-root status. Lists immediate subfolders that contain an executable (depth 4-8, default 6), match a library title or carry GameVault metadata; a matched folder is never dropped when no executable is found. Deduplicates by canonical folder and matches titles by exact normalised title, then word-boundary containment. Ambiguity is reported, never guessed (#134) |
| `adopt_gamevault_installations` | `{ roots: string[], entries: GameVaultAdoptEntry[] }` | `GameVaultAdoptReport`; bulk adoption of selected candidates after confirmation. Every folder must be an immediate child of one of the roots; per-entry failures are skipped with a reason |
| `add_gamevault_root` | `{ path }` | `LocalSettings`; canonicalizes the folder, refuses the home/drive root and duplicates, appends it to `gamevaultRoots` (#134) |
| `remove_gamevault_root` | `{ path }` | `LocalSettings`; removes the matching canonical root (#134) |
| `reorder_gamevault_roots` | `{ roots: string[] }` | `LocalSettings`; persists the new order, ignoring unknown entries and keeping unlisted roots at the end (#134) |
| `detect_gamevault_roots` | — | `GameVaultRootProposal[]`; read-only probe of the usual GameVault locations and GameVault's client config files. Never writes to GameVault (#134) |
| `detect_save_paths` | `{ gameId }` | `SavePaths`; reads the manifest (explicit path → managed copy → user install), then the optional Ludusavi CLI, merges persisted manual paths and saves the mapping + preview. The official manifest is accepted up to 250,000 games / 64 MiB per file, parsed in 4,000-game chunks and cached by SHA-256 (#236); a rejected file reports the actual count/size in `message`. `saves` entries are `{ path, kind: "file" \| "directory", source: "manifest" \| "manual" \| "override", primary, sizeBytes, lastModified, notes }`; `detected: false` plus `message` is the explicit "no save folder detected" state. Paths stay local |
| `redetect_save_paths` | `{ gameId }` | `SavePaths`; same as `detect_save_paths`, for a re-run after the game created its saves |
| `get_save_paths` | `{ gameId }` | `SavePaths` from SQLite + last preview; never rescans the disk |
| `set_save_paths` | `{ gameId, paths: { path, kind?, primary?, source? }[] }` | `SavePaths`; replaces the per-game manual override list, checks each path is readable and inside an allowlisted root, allows at most one primary. `source` is `manual` (default) or `override` |
| `ludusavi_manifest_status` | — | `ManifestStatus`; cached save-path manifest (`{appDataDir}/manifest/ludusavi-manifest.yaml`), version, last updated/checked, size and effective source URL. Local only (#153) |
| `update_ludusavi_manifest` | — | `ManifestUpdate`; downloads or refreshes the manifest now, ignoring the 24 h throttle. Conditional `If-None-Match`, 64 MiB cap, 60 s timeout, optional SHA-256 check; the body must parse as a manifest before it replaces the cached copy, and any failure keeps the cached copy (its `version` and `updatedAt` stay in the status). No tests hit the network (#153, #236) |
| `remove_ludusavi_manifest` | — | `ManifestStatus`; deletes the cached manifest and its metadata so detection falls back to a user-installed copy or manual paths (#153) |
| `cloud_save_status` | `{ gameId }` | `CloudSaveStatus`; detected paths, latest snapshot (remote failures go in `message`), last upload/restore, effective toggle + reason, pending retry, conflict, `lastDetectionAt`, the automatic candidate decisions (#108, #158, #180) and the logical identity/availability of each path (#294). The local walk is cached and bounded (200 ms / 4 000 files) and runs on the blocking pool, so opening a game page never scans the whole disk (#159) |
| `cloud_save_status` | `{ gameId }` | `CloudSaveStatus`; detected paths, latest canonical snapshot (conflict copies excluded; remote failures go in `message`), last upload/restore, effective toggle + reason, pending retry, conflict (both sides, reason, clock offset), per-game `policy`, `clockOffsetSecs`, `lastDetectionAt` and the automatic candidate decisions (#108, #158, #180, #296). The local walk is cached and bounded (200 ms / 4 000 files) and runs on the blocking pool, so opening a game page never scans the whole disk (#159) |
| `set_cloud_save_sync` | `{ gameId?, enabled }` | `CloudSyncToggleResponse`; `gameId` null changes the global default, a number stores a per-game override. Local only |
| `set_cloud_save_policy` | `{ gameId, policy, deviceId? }` | `CloudSavePolicy`; `ask` or `prefer_device`. The omitted `deviceId` means this machine. Stored on the server (#296) |
| `sync_cloud_save_now` | `{ gameId }` | `CloudSaveStatus`; archives and uploads immediately. Works with automatic sync off; an unchanged hash is a no-op. Failures stay in `pending` |
| `restore_cloud_save` | `{ gameId, strategy: "remote" \| "keep_local" }` | `CloudSaveRestoreOutcome`; verifies the SHA-256, backs up newer local files before a `remote` restore and returns `backupPath`, runs at most once per snapshot. `keep_local` records and uploads the local state (#108) |
| `resolve_cloud_save_conflict` | `{ gameId, strategy }` | `CloudSaveRestoreOutcome`; same operation as `restore_cloud_save`, using the explicit strategy |
| `resolve_save_identity` | `{ gameId, identity, path }` | `CloudSaveStatus`; records the folder chosen for an ambiguous cross-platform save identity (#294). The path must classify to the same root kind and relative path as `identity`, so it cannot point at an unrelated folder; the choice is persisted in `settings.json` (`saveIdentityMappings`) and reused, so the ambiguity is asked once. Local only |
| `list_save_restore_points` | `{ gameId }` | `SaveRestorePointsView`; local per-session restore points, retention window, total size and last capture (#295) |
| `capture_save_restore_point` | `{ gameId, label? }` | `SaveRestorePoint \| null`; manual point, `null` when the save already matches the newest one (#295) |
| `restore_save_point` | `{ gameId, pointId }` | `LocalSaveRestoreOutcome`; verifies the SHA-256, archives the current files as a `pre_restore` point, then extracts (#295) |
| `prune_save_restore_points` | `{ gameId, keep? }` | `SavePruneReport`; explicit retention pass, never removes the newest point (#295) |
| `set_save_restore_retention` | `{ sessions }` | clamped 1–50 (default 5); returns the stored window (#295) |
| `list_locations` | — | `LocationStatus[]`; probes every named location, default first then roomiest writable. Never fails on a missing drive |
| `check_location` | `{ id?, path?, requiredBytes? }` | `LocationStatus`; one location by id or path, with `freeSpaceOk` when `requiredBytes` is set |
| `suggest_storage_locations` | — | `StorageSuggestions`; detected fixed drives as `<drive>:\Games` candidates on Windows (`~/Games`, `/mnt/...`, `/media/...`, `/Volumes/...` elsewhere), with free/total bytes, writability, `recommended`/`current`/`fallback` flags and `needsChoice`. Read-only: never creates a folder or changes settings (#145) |
| `list_game_configs` | `{ gameId }` | `{ gameId, installPath, files: ConfigFileInfo[] }`; every ini/cfg/conf/godot/prefs/toml/json/info file under the install folder (depth ≤5, 200 files). No filename or folder blacklist (#147): configs under `Data/`, `Content/`, `Engine/` or `Binaries/` are listed, and only hidden folders, `drive_c` and symlinks are skipped; read-only entries carry `editable: false` and a `note`. The walk runs on the blocking pool so the game page paints first, and a scan over 50 ms logs one warning with its counters (#159) |
| `read_game_config` | `{ gameId, path }` | `ConfigDocument`; parsed entries with byte-preserving spans, never writes. Decodes UTF-8 (±BOM), UTF-16LE/BE (BOM) and Windows-1252 |
| `write_game_config` | `{ gameId, path, edits: { key, value }[], origin? }` | `{ document, diff, backup }`; validates types, copies the original to `{appDataDir}/config-backups/game-<id>/`, records the diff, then replaces the file atomically in its original encoding/BOM. Refuses binary/NUL files, files over 1 MiB, values unrepresentable in the source encoding and paths outside the install folder |
| `restore_game_config` | `{ gameId, backupId }` | `{ document, diff, backup }`; backs up the current file first, then restores the history entry byte-for-byte |
| `list_game_config_backups` | `{ gameId }` | `ConfigBackupRecord[]`, newest first (max 100) |
| `game_config_adapters` | `{ gameId }` | `AdapterReport`; Unreal/GOG/Godot/Unity detection plus typed fields (#106). The walk runs on the blocking pool, keeps only config files and engine markers, and prunes bulk asset folders (`data`, `content`, `paks`, `engine`, `binaries`, `movies`, `audio`); `Engine/`/`Binaries/` and a root `Content/Paks` listing still count as evidence (#159) |
| `game_config_common_fields` | `{ gameId }` | `CommonFieldsReport`; read-only detection of the language/player-name keys across the editable config files. Reports `confidence` (`certain`/`likely`/`ambiguous`), the source (`builtin` catalog or pinned `template`), the exact file/key and the file's allowed values. Ambiguous matches return candidates with no chosen key; no match returns `fields: []` (#148) |
| `preview_game_config_common_field` | `{ gameId, file, key, target: { field, value } }` | `CommonFieldPreview`; normalises the value (`fr`/`French`/`Français`, allowed values, player-name rules), validates the file's encoding and returns the before/after diff. Never writes |
| `apply_game_config_common_field` | `{ gameId, file, key, target }` | `{ document, diff, backup }`; same normalisation, then the regular backup + atomic write with `origin: "common-field"` |
| `save_game_config_field_mapping` / `delete_game_config_field_mapping` | `{ gameId, field, file, key }` / `{ gameId, field }` | `CommonFieldsReport` after the change. A pinned file/key overrides the catalog; re-pinning replaces it. Deleting returns to heuristics (#148) |
| `export_game_config_mappings` | `{ gameId }` | `string`; pretty JSON `{ gameId, exportedAt, mappings[] }` for saving/importing a template (#148) |
| `game_config_sync_prefs` / `set_game_config_sync_prefs` | `{ gameId }` / `{ gameId, prefs: { enabled, language?, playerName?, applyLanguage?, applyPlayerName? } }` | `ConfigSyncPrefs`; the per-game opt-in that re-applies the values at launch without a dialog. Off by default; toggling it off stops all writes (#148) |
| `set_config_sync_defaults` | `{ language, playerName }` | `LocalSettings`; mirrors the web locale/profile name so launch-time sync uses the current values even when the game page was never opened (#148) |
| `sunshine_status` | — | `SunshineStatus`; Sunshine install, `apps.json`/`sunshine.conf` paths, binary and managed-entry counts (#97) |
| `sunshine_preview` | — | `SunshinePreview`; what a sync would add, update and remove, including the console entry and the per-game entries console mode migrates out (#172). Never writes |
| `sunshine_sync` | `{ dryRun?, removeMissing?, downloadCovers? }` | `SunshineReport`. With `consoleMode` on it writes one managed `Ludex` entry (`console: true`, no `gameId`) and removes the per-game entries of the active server in the same write; `consolePerGameApps` keeps both. The console entry carries an `image-path` to the bundled artwork materialized under `{appDataDir}/sunshine/` (#207); a failed image write only drops the logo. Every real write copies `apps.json` to `apps.json.ludex-backup-<stamp>-<id>.bak` first. `removeMissing` defaults to true. Rejects with `SunshineError`; `needsElevation` is set when Windows denies the write with `PermissionDenied` on a path under `Program Files`/`Program Files (x86)` (#182) |
| `sunshine_remove_managed` | — | `SunshineReport`; removes every entry carrying the Ludex marker (all servers), including the console app; user apps stay, backup first |
| `grant_sunshine_write_access` | — | `SunshineGrant`; one explicit UAC prompt that grants this Windows account modify rights on the detected Sunshine config folder (`icacls "<dir>" /grant "<DOMAIN\user>:(OI)(CI)M" /Q` through the shared elevation module, #192). No path argument: the folder is the parent of the detected `apps.json` and must canonicalize inside `Program Files`/`Program Files (x86)`, otherwise it is refused. `cancelled` means the prompt was declined and nothing changed; `failed` carries the reason. Windows only; never runs automatically and never writes `apps.json` (#182) |
| `console_mode` | — | `ConsoleStatus`; whether this process is the Sunshine-launched console (`ludex --console`), its fullscreen flag, configured app name and exit shortcut (#172) |
| `exit_console` | — | `null`; quits a console session back to the desktop. Refused when console mode is not active, so it can never close the desktop app (#172) |
| `quit_app` (pending #196) | — | `null`; quits the Ludex process from the console Power surface. Not implemented in the Tauri registry yet: the web bridge calls it, reports the missing command, and falls back to `exit_console` in a console session so the player is not trapped |
| `system_sleep` (pending #196) | — | `null`; best-effort OS sleep from the Power surface, behind a capability probe. Not implemented yet; the web UI keeps the action visible but reports the failure instead of faking a sleep state |
| `inhibit_status` | — | `InhibitStatus { supported, active, holding, jobs, count, reasons[], graceMinutes }`; the live suspend inhibitor (#288). `supported` is false without `systemd-inhibit`; `active` means work is running, `holding` means the lock (or its grace window) is actually held. Emitted as `inhibit://status` on every transition. On Linux the desktop holds one `systemd-inhibit --what=idle:sleep:handle-lid-switch --mode=block --who=Ludex --why=… sleep infinity` child while an install/verify/repair, a game or a stream runs, kills and reaps it when the last reason ends, and again on app exit; see `docs/POWER.md` |
| `shader_prep_stats` | `{ gameId }` | `ShaderPrepView { gameId, state, enabled, preparedAt, cacheBytes, durationMs, message, cachePath, budgetSecs, supported }`; one game's shader preparation (#293). `cacheBytes` is the live size of `{appDataDir}/shader-cache/{gameId}`; `supported` is false outside Linux |
| `list_shader_prep` | — | `ShaderPrepView[]`; every game with a preparation record plus the queue's live jobs, newest prepared first (Downloads section) |
| `set_shader_prep_enabled` | `{ gameId, enabled }` | `ShaderPrepView`; per-game "Prepare after install", which wins over the global `shaderPrepAfterInstall` |
| `set_shader_prep_budget` | `{ seconds }` | `number`; stores the clamped budget (30..900 s) and returns it |
| `prepare_game_shaders` | `{ gameId }` | `ShaderPrepView`; queues a warm start. One game at a time, never blocks the first launch; emits `shader-prep://progress` and `shader-prep://changed` |
| `cancel_shader_prep` | `{ gameId }` | `ShaderPrepView`; drops a queued job or stops the running process tree. The partial cache is kept |
| `clear_shader_cache` | `{ gameId }` | `ShaderPrepView`; deletes the cache folder and resets the record. Refused while a run owns it |
| `moonlight_status` | — | `MoonlightStatus`; binary, config source (portable `Moonlight.ini`, Windows registry, `Moonlight.conf`), parsed hosts and the manual host fallback (#98, #151) |
| `stream_target` | `{ gameId }` | `StreamTarget`; whether the game is published and which hosts can stream it. The filesystem/registry probes run on the blocking pool (#159) |
| `stream_game` | `{ gameId, host? }` | `StreamLaunch`; runs `moonlight stream <host> <app>` for a published game. Refuses unpaired hosts and missing Moonlight |
| `moonlight_stream` | `{ host, appName }` | `StreamLaunch`; advanced/manual start of any Sunshine app |
| `remote_play_status` | `{ probePublic? }` | `RemotePlayStatus`; LAN/IPv6 addresses, every classified local address, the advertised address and its source (#206), detected VPN services and their mesh addresses, Sunshine process/config (`sunshine.conf` is read, never written), SSDP/UPnP gateway, WAN-vs-public comparison and any active mapping. `probePublic: true` contacts `api.ipify.org` then `ifconfig.me` with a 4 s timeout; it is false for the Settings summary and true only when the wizard opens (#179) |
| `remote_play_plan` | `{ microphone?, leaseSecs? }` | `RemotePlayPortPlan`; the exact ports/protocol/lease shown on the consent screen. Clamps the lease to 600..=7200 s and never includes TCP 47990 or UDP 5353 |
| `remote_play_enable` | `{ microphone?, leaseSecs?, confirm }` | `RemotePlayReport`; `confirm: false` is refused with `consent_required`. Re-runs detection, refuses CGNAT/double NAT/no IGD/public IGD/unsafe Sunshine settings, refuses a port owned by another program, maps with the short lease, queries every mapping back, then rolls everything back if verification fails. Refreshing a Ludex mapping is allowed. Records the session in `{appDataDir}/remote-play/session.json` before returning (#179) |
| `remote_play_verify` | — | `RemotePlayVerification`; one row per planned port with `mapped` from the IGD query and, for TCP, a 1.5 s connect probe to the public address. UDP is `mapped` with `reachable: null` (no protocol-aware echo). Distinguishes `not_mapped`/`conflict` from a mapped port that this machine cannot hairpin (#179) |
| `remote_play_refresh` | — | `RemotePlayReport`; re-adds mappings whose remaining lease is under half, then verifies. Called every 5 min while the wizard is open; a no-op when nothing is due |
| `remote_play_disable` | — | `RemotePlayCleanup`; deletes every recorded mapping, queries each back, reports `removed`/`absent`/`failed`, and clears the state file only when every port is gone. Failed entries stay recorded for a retry or the startup sweep (#179) |
| `stream_host_status` | — | `StreamHostReport`; Sunshine binary/version, `sunshine.service` enabled+active, `/dev/dri` + `loginctl` capture state, connected outputs with DPMS, network interfaces and the MTU→`packet_size` choice, encoder probe, current `output_name`/`stream_audio`/`packet_size`, `configRevertible`/`firewallRevertible` from `{appDataDir}/stream-host.json` (#291) |
| `stream_host_self_test` | — | `{ host, selfTest }`; the report plus distinct findings (`sunshine-missing`, `sunshine-disabled`, `capture-unavailable`, `no-output`, `display-blanked`, `wrong-output`, `encoder-unavailable`, `mtu-low`). No frame is captured (#291) |
| `stream_host_config_plan` | `{ output?, interface? }` | `StreamConfigPlan`; dry run for `sunshine.conf`: only `output_name`, `stream_audio` and `packet_size` change, every other byte is preserved. Lists edits, files, backup path, mode, commands and `needsElevation`. Never writes (#291) |
| `stream_host_config_apply` | `{ output?, interface?, consent }` | `StreamConfigApply`; `consent: false` is refused with `consent_required`. Recomputes the plan, copies the original to `sunshine.conf.ludex.bak`, records its SHA-256 in `{appDataDir}/stream-host.json`, writes atomically and verifies the read-back. `pkexec` only when the file is not writable; the service is never restarted (#291) |
| `stream_host_config_revert` | — | `ConfigRevert`; restores the backup byte for byte when its SHA-256 still matches, deletes a file Ludex created, then clears the record. Refuses `nothing_to_revert`/`backup_missing`/`backup_mismatch` (#291) |
| `stream_host_firewall_plan` | — | `FirewallPlan`; detected tool (`ufw`/`firewalld`/`nftables` or `none`), the exact rules (TCP 47984-47990 and 48010, UDP 47998-48010), commands, whether Ludex rules are recorded, and `blocked` when no tool or `pkexec` exists (#291) |
| `stream_host_firewall_apply` | `{ consent }` | `FirewallReport`; `consent: false` is refused. Queries the existing rules as root first, opens only the missing ones through one `pkexec sh -c`, and records their ids. No blanket allow, no caller-supplied port (#291) |
| `stream_host_firewall_revert` | — | `FirewallReport`; closes only the rule ids Ludex recorded (or drops the `ludex_stream` table it created). Refuses when the active tool changed (#291) |
| `stream_host_pair` | `{ pin, username?, password?, remember? }` | `PairingOutcome`; `POST http://127.0.0.1:<port>/api/pin` with HTTP Basic, then `GET /api/apps`. Modes: `paired`, `pin-rejected`, `credentials-required`, `unreachable`, `invalid-pin`. `remember` stores the credentials in the secret store (`stream-host.sunshine-user`, `stream-host.sunshine-password`); the password is never returned (#291) |
| `stream_host_pairing_page` | — | `PairingOutcome`; opens `http://127.0.0.1:47990/` in a Ludex window (system browser on failure) with a `browser` mode and the reason. Used when the API has no credentials yet (#291) |
| `list_servers` | — | `ServerList`; saved servers, active profile and token-storage backend (#24) |
| `save_server` | `{ id?, label, url, username?, token? }` | `ServerList`; validates and normalises the URL, stores the token in the secret store |
| `persist_session` | `{ serverUrl, token }` | `LocalSettings`; the single writer for the desktop session. Normalises the URL, creates or updates the matching profile, stores the token under the profile secret and in `settings.token`, and makes that profile active. Called by the web UI after every sign-in so the native cloud-save engine never runs on a stale JWT. Refused while the app lock is engaged |
| `clear_session` | — | `LocalSettings`; the mirror of `persist_session`. Drops `settings.token` and the active profile's secret, keeps the profile row (URL, label, username) so the next sign-in finds the same server, and clears every queued automatic upload so the retry worker cannot send anything after sign-out. Called by the web sign-out in the desktop app. Refused while the app lock is engaged |
| `remove_server` | `{ id }` | `ServerList`; deletes the saved token. When the active profile is removed the first remaining one becomes active |
| `switch_server` | `{ id }` | `ServerList`; refused while a game runs or an install is active. Swaps the per-profile desktop index |
| `test_server` | `{ url, token? }` | `ServerTest`; `GET {url}/api/health` with an 8 s timeout. Uses the saved token when omitted |
| `oidc_login_start` | `{ serverUrl?, page?: "login" \| "setup" }` | `{ sessionId, webLoginUrl, expiresAt }`; generates a 32-byte state and opens `{serverUrl}/#/login?desktop_state=…`, or `/#/setup?desktop_state=…` when `page` is `"setup"` (default `"login"`; any other value is rejected). A browser-open failure is a string error naming the fallback URL (#157). `serverUrl` lets the first-run wizard sign in to a candidate server before it is written to the settings; without it the active settings URL is used (#175). `webLoginUrl` matches the chosen page |
| `oidc_login_poll` | `{ sessionId }` | `{ status: "claimed" \| "expired" \| "cancelled" \| "error", code, message }`; polls the claim endpoint every second for up to five minutes, then the webview redeems `code` through the existing exchange. `code` is `null` unless `status` is `claimed`; the app never logs the state or the code (#157) |
| `oidc_login_cancel` | `{ sessionId }` | Stops an in-flight poll; idempotent, the attempt resolves as `cancelled` (#157) |
| `open_external_url` | `{ url }` | Opens an `http(s)` address in the system browser (the "Open web login" fallback). Refuses any other scheme (#157) |
| `app_lock_status` | — | `AppLockStatus { enabled, locked, biometricAvailable, biometricKind, idleMinutes }`; `biometricKind` is `"touchId"` on macOS when available (or `"faceId"` if ever reported), otherwise `null`. Available even while locked |
| `enable_app_lock` | `{ pin, idleMinutes }` | `AppLockStatus`; requires the app unlocked and the lock currently disabled. Validates a 4–8 digit PIN, hashes it with Argon2id, persists `{appDataDir}/app_lock.json` (0600), clamps `idleMinutes` to 0..=1440 |
| `change_app_lock_pin` | `{ currentPin, newPin }` | `AppLockStatus`; requires enabled + unlocked, verifies `currentPin`, stores the new Argon2id hash |
| `disable_app_lock` | `{ currentPin }` | `AppLockStatus`; requires enabled + unlocked, verifies `currentPin`, clears the hash and disables the lock |
| `set_app_lock_idle_minutes` | `{ idleMinutes }` | `AppLockStatus`; requires enabled + unlocked; 0 = never lock on idle, clamped 0..=1440 |
| `lock_app` | — | `AppLockStatus`; sets `locked: true` when enabled (no-op otherwise) |
| `unlock_app_pin` | `{ pin }` | `AppLockStatus` on success (`locked: false`); refuses on wrong PIN with a cooldown after repeated failures (5 attempts → 30 s) |
| `unlock_app_biometric` | — | `AppLockStatus` on success; macOS Touch ID through `LocalAuthentication` (`LAContext`, `deviceOwnerAuthenticationWithBiometrics`, empty fallback title, 0 reuse duration). Cancellation/failure keeps the lock and returns an actionable string error; non-macOS answers `biometryNotAvailable` |
| `reset_app_lock` | — | `AppLockStatus`; forgotten-PIN recovery from the lock screen: disables the lock and removes the hash. In `remote` mode it also clears the session like `clear_session` (token, profile secret, queued uploads) so the next boot asks for a browser sign-in again; in `local` mode the local session stays |
| `diagnostics_status` | — | `{ enabled, installId, appVersion, platform, os, locale, channel, reports, unsent, downloads }`; generates the random install id on first read. `downloads` is the redacted download bundle (#212): `{ jobId, gameId, phase, stream, attempt, offset, bytesTotal, httpStatus, lastError, nextRetryAt, waitingForNetwork }` (at most 10 jobs, no token). Local capture is on, uploading is not (#171) |
| `set_diagnostics_enabled` | `{ enabled }` | Refreshed status. Enabling only records consent; disabling deletes the local queue and forgets the install id (#171) |
| `diagnostics_preview` | `{ reportId? }` | `{ reportId, payload }`; the exact JSON body, already redacted. Defaults to the newest report (#171) |
| `diagnostics_send` | `{ reportId }` | `{ reportId, sent: true }`; refuses with a string error while the toggle is off. There is no automatic send path (#171) |
| `diagnostics_delete_reports` | — | `null`; clears every report stored on the device (#171) |
| `diagnostics_record_error` | `{ kind, summary, command?, stack? }` | `null`; called by the web error boundary, unhandled-rejection listener and invoke wrapper. Stored locally only (#171) |

### App lock

The desktop-only local privacy lock is stored outside `settings.json` in
`{appDataDir}/app_lock.json` (owner-only 0600, atomic writes). No plaintext PIN
is ever kept: the file stores the Argon2id PHC hash, `enabled` and
`idleMinutes` (default 15). The lock starts engaged when enabled; the desktop
UI (Settings → App lock) also locks after `idleMinutes` without activity
(0 = never; the UI offers 5/15/30/60) and on demand. While locked the web shell
unmounts the app providers, clears the React Query cache and the webview token
cache, and shows an opaque full-window unlock screen (PIN field plus Touch ID when available). A forgotten
PIN can reset the lock from that screen; on a remote server this also signs the
device out so server access still requires the web login.

**Remote play safety (#179).** The wizard is VPN-first: direct mode is an
advanced opt-in that shows the exact ports, protocol and lease before the user
can confirm. TCP 47984/47989/48010 and UDP 47998/47999/48000/48010 (plus
optional UDP 48002) are the only ports ever mapped; TCP 47990 (Sunshine Web UI)
and UDP 5353 (mDNS) are never forwarded. Mapping is refused, with a specific
`code`, on CGNAT (`100.64.0.0/10`), private or mismatched WAN addresses
(double NAT), a missing or non-private UPnP IGD, or unsafe Sunshine settings
(`origin_web_ui_allowed=wan`, `origin_pin_allowed=wan`, `wan_encryption_mode=0`).
Ludex never disables a firewall and never writes `sunshine.conf`. The session
file is the cleanup source of truth: disabling removes every mapping and
verifies it, and the next app start removes leftovers from a crashed run. The
lease is a 1 h default (600..=7200 s) and is the final fallback. No credential,
PIN or token is read, logged or returned.

**Remote play addresses (#206).** `remote_play_status` enumerates every
interface and address (`sysinfo::Networks`, never a shell command) and
classifies each one: `vpn` (Tailscale `tailscale*`, Netbird `wt0`/`netbird*`,
WireGuard `wg*`/`wireguard*`, ZeroTier `zt*`/`zerotier*`, OpenVPN and
`tun*`/`tap*`/`utun*`), `lan` (RFC 1918 on a physical adapter), `ipv6` (global
`2000::/3`), `cgnat` (`100.64.0.0/10` on an adapter that is not a known VPN),
`public`, `ula`, `link_local`, `loopback` and `virtual` (Docker, veth, bridges,
VM/hypervisor adapters). The advertised address is the preferred VPN/mesh
address when one exists, otherwise the LAN address (default-route adapter
first), then a global IPv6 address; `advertised.source` says which and
`advertised.reason` is shown under the Moonlight field. `vpn.addresses` lists
every mesh address with its interface and service, and `vpn.interfaces` names a
VPN adapter that is up without an address, so the wizard says so instead of
silently showing the LAN address. A CGNAT WAN address, a Docker/veth bridge,
loopback, link-local and IPv6 ULA are never advertised. The selected
interface/address/source is logged at debug level; no credential, PIN or token
is involved.

**Streaming host prerequisites (#291).** `stream_host_*` cover the host side of
a Moonlight stream; `docs/STREAMING.md` is the operator guide. Detection reads
`sunshine.conf`, `/sys/class/drm`, `/dev/dri`, `/sys/class/net`,
`/proc/net/route`, the systemd unit and `loginctl`; command probes
(`systemctl`, `loginctl`, `sunshine --version`, `vainfo`, `ffmpeg`) are bounded
by 4 s. The config write owns exactly three keys (`output_name`,
`stream_audio`, `packet_size`) and preserves every other byte; a backup plus a
SHA-256 in `{appDataDir}/stream-host.json` makes the revert byte-identical. The
firewall rules are the fixed Sunshine ranges (TCP 47984-47990 and 48010, UDP
47998-48010) — never a blanket allow — and only rule ids recorded as added are
closed. Pairing uses `POST /api/pin` and `GET /api/apps` over plain HTTP on
`127.0.0.1:47989`, with the admin credentials from the secret store; any failure
falls back to opening `127.0.0.1:47990` in a window. Nothing here restarts the
Sunshine service or captures a frame.

Events:

- `install://progress` → `InstallJob`
- `install://done` → `InstallJob`
- `install://error` → `{ jobId, message }`
- `install://jobs` → `InstallJob[]` (whole queue after any change)
- `install://move-progress` → `{ gameId, bytesDone, bytesTotal, message }`
- `install://verify-progress` → `{ gameId, filesDone, filesTotal, bytesDone, bytesTotal, message }`
- `install://repair-progress` → same shape plus `phase: "downloading" | "extracting" | "restoring" | "verifying"`
- `game://exited` → `{ sessionId, gameId, minutesPlayed, secondsPlayed, source, exitCode, immediateExit }` (#129 adds `source`; #187 adds the root process `exitCode` as an unsigned 32-bit value — NTSTATUS bits are preserved — and `immediateExit`, true when the process tree ended within 5 s; the shell shows a danger toast with the code in hex; #191 invalidates the game page's `game_session` poll on it)
- `launch://plan-progress` → `{ gameId, phase, stepId, index, total, percent, message }` (#297: the prerequisite recipe of an automatic launch; `phase` is `prerequisites`, `done` or `failed`, `message` is human text and never a winetricks verb)
- `launch://plan-failed` → `{ gameId, sessionId, planSentence, rules, failure }` (#297: emitted from the #298 recovery failure arm when the session ran an automatic plan, so there is exactly one classifier and one counter update. `failure` is `{ kind: "no-first-frame" | "fatal-exit", exitCode, seconds, budgetSecs, hint }`; `kind` is `fatal-exit` when the recovery fatal-code check matched, `budgetSecs` is the 30 s recovery budget. The failure is also stored as `lastFailure` with the plan; #298 owns the revert)
- `game://focus` → `{ gameId, sessionId, focused, window, reason }` (#219: the launch focus attempt ended. `focused: false` means the game runs but its window was not brought forward, with `reason` `noWindow` or `focusRefused`; the shell warns the player and points at the game page's Resume/Force close actions. Never emitted when the game exited before its window appeared, and never on macOS, where focus on launch is a documented no-op. The Console's launch plate stays up until this event, or until the main window has been out of focus for 1.2 s, or until `game://exited`)
- `pad://state` → `{ target, pads: [{ index, id, buttons, axes }] }` (every controller in the W3C standard layout, read by the desktop app itself; `target` is `"overlay"`, `"main"` or `""`. See "Controller feed" under the in-game overlay)
- `audio://notice` → `{ gameId, kind, requested, used }` (#289: the saved sink was gone and the launch fell back to the profile default. `kind` is `gameSinkMissing`, `defaultSinkMissing` or `noSink`; emitted at most once per reason per launch, never when `pactl` is missing)
- `game://recovery` → `{ gameId, title, reverted, fromHash, toHash, message }` (#298: the second consecutive failure with the same launch profile reverted the game to the last plan that worked. The options are already written back, so the next Play uses them; `message` is the one-sentence notice. Emitted once per revert, never on the first failure, never after a deliberate stop, and never when no working plan is known yet)
- `install://manifest-progress` → `{ gameId, filesDone, filesTotal, bytesDone, bytesTotal, message }` (#129)
- `cloud-save://synced` → `gameId` (automatic upload completed or was unchanged)
- `cloud-save://pending` → `gameId` (automatic upload failed and was queued for retry)
- `save-manifest://updated` → `ManifestUpdate` (the save database was refreshed, manually or at startup) (#153)
- `local-server://status` → `{ running, url }`
- `ui://navigate` → `string` (tray menu asked for a route, e.g. `/downloads`)
- `ui://launch` → `number` (tray "Recent games" item; the UI calls `launch_game`)
- `update://available` → `UpdateStatus` (startup check found a version; emitted
  for a skipped version too, with `notify: false` — listeners gate prompts and
  badges on that flag, #163)
- `update://progress` → `{ downloaded, total, percent, speedBps }`
- `update://installed` → `{ version, restarted }`
- `installer://done` → `{ gameId, success, exitCode, tool }` (#7, #93; `tool` is
  the Linux compatibility tool or `null`)
- `launch_game` returns `{ sessionId, tool, source }`; `tool` is the Linux
  compatibility tool name when one was used (#89), `source` is the install
  source (`ludex`, `adopted`, or a launcher id) since #129.

Native install layout: `{installDir}/{slug}/{versionLabel}/game files` plus a
desktop SQLite index at `{appDataDir}/servers/<profileId>/index.db` (installed
games, sessions with exact seconds, install jobs, file manifests, archive
fingerprints, resumable stream manifests); an installation without a saved
server still uses `{appDataDir}/ludex-desktop.db`, which the first profile
adopts by copy. Update bookkeeping lives in `{appDataDir}/install-state.json`
and the startup self-check appends to `{appDataDir}/logs/ludex.log` (#186).
Per-entry stream checkpoints live in
`install_stream_manifests` (one manifest per job/version) and the
`install_jobs.stream_completed` hex bitset (schema v10). Schema v17 adds
`install_job_params` (the request needed to rebuild a worker after a restart)
and `install_jobs.staging_path`, `resumable` and `entries_total`. Schema v18
adds `install_jobs.queue_position` (#202): a compact `0..n` slot per active job
that survives a restart; terminal rows carry `NULL`, so a finished or cancelled
job never leaves a gap. Schema v19 adds `install_jobs.verified_sha256` (#223):
the digest proved before extraction, so Downloads can show it after a restart
without rehashing the archive. Schema v20 adds the file-manifest checkpoint
(#231): `install_file_manifests` (job id, game/version, `archive_sha256`,
staging folder, total bytes, file count) and `install_job_files` (one row per
committed file: relative path, size, SHA-256, completed_at). The rows describe
files written into the staging folder; a different `archive_sha256` invalidates
the whole checkpoint and the install restarts from zero. Schema v21 adds the
automatic-resume circuit breaker (`resume_markers`, `resume_failures`, #234) and
v22 adds `install_manifests.trusted_archive_sha256` (#240). Schema v23 turns
`sessions` into the playtime outbox: `sync_attempts`, `sync_next_at` and
`sync_error` track failed deliveries so the desktop retries a finished session
with bounded backoff (5 attempts, 30 s → 8 min) instead of dropping it or
hammering a dead server; `synced = 0` rows are the queue and the message id sent
to `/api/games/{id}/playtime` is the session id. Every migration runs in one
transaction and a snapshot (`<name>-backup-<UTC stamp>-v<NNNN>.db`, last 3 kept)
is written with `VACUUM INTO` before the first statement; a database whose
`user_version` is newer than the build is refused instead of opened. The
scheduler admits
the lowest position into a **download** slot (1, or 2 with
`downloadConcurrency`) and a single **extract/commit** slot (#221); the phase
strings persisted in `install_jobs` are the `as_str()` values, so
`waitingForSpace` is stored as `waiting_for_space` and `verifying` as
`verifying`. Stream, file-manifest and classic jobs share the same queue; a
stream job holds both slots because it writes while it downloads, and a
file-manifest job holds the download slot for its whole run (no prefetch).
Local archive extraction
uses `GET /api/games/{id}/versions/{vid}/local-path` when the embedded server is
in local mode; remote installs download with Range resume and delete the temp
archive by default (`keepArchives` setting false).

### Compatibility rules (#301)

The launch defaults come from a versioned TOML database. Shipped rules are
embedded at build time; a signed copy (`data/compat-rules.toml` +
`.minisig`, minisign key shared with the updater) is fetched from `main` at
most once per 24 h in a detached startup task. A cache that fails the signature,
the schema check or validation is ignored and the shipped file is used; the
failure is logged once. A local `compat-rules.local.toml` is evaluated first and
replaces a shipped rule with the same id. Every rule carries a human reason and
a source, and a plan override must point to a real `LaunchOptions` /
`DisplayProfile` field: unknown TOML keys, reserved environment variables,
partial Gamescope profiles and unknown prerequisites are rejected by
`compat_rules::validate`. The provider interface for the launch planner (#297)
is `compat_rules::evaluate` / `plan_for_launch`; `docs/COMPAT-RULES.md` is the
format contract.

### File-manifest transport (#231) and the download policy (#235)

The launcher-style path is the default. `downloadPolicy` selects the transport;
`automatic` resolves it per version, in this order:

1. **Files** — `GET /api/versions/{vid}/manifest?token=` returns a ready
   extracted cache. No archive is downloaded and nothing is extracted on this
   device.
2. **Stream** — a ZIP the server can serve per entry (`streamSupported`) while
   `streamInstall` is on.
3. **Classic** — the archive is downloaded, verified, extracted. This is the
   honest preflight copy the install dialog shows for 7z/RAR and for an older
   server.

`stream` and `classic` pin one path for troubleshooting. `classic` never probes
the manifest and never streams.

- `automatic` probes the manifest once per attempt. When the server is the
  embedded local server (the only place the desktop is known to hold the admin
  role), a cache miss also sends `POST /api/admin/versions/{vid}/extract` and
  polls for up to 120 s (2 s interval). A remote server is probed only.
- A `409 extracted_cache_unavailable` (or a disabled cache, which the extract
  route acknowledges as `status: "unavailable"`) is a **silent** fallback: the
  job continues with the stream/archive path and `tracing` records the reason.
  The user sees a message only when a transfer that already started fails
  (`manifestFallback: true`, "installing from the classic archive instead"),
  and that attempt finishes on the classic archive, once.
- Before the first byte the job re-charges the #222 ledger with the manifest's
  `totalBytes` on the install volume (no archive bytes: nothing is written
  here) and runs a free-space preflight with the same 5 % + 2 GiB margin.
- Files are downloaded by a 4–8 worker pool. The budget is
  `parallelPartsMax` from `GET /api/config`, clamped to 4..8 (4 when the server
  does not advertise it). Each file has its own `Range` resume from
  `{staging}/.ludex-parts/{index}.part`, a SHA-256 check against the manifest
  (plus `X-Ludex-File-Sha256` when the server sends it), and a commit sequence
  of mkdir → fsync → rename into `{staging}/{path}`. Mode/executable bits are
  applied on Unix. The staging folder is then moved into the install folder by
  the unchanged `move_dir` commit.
- A corrupt body is deleted and downloaded again (up to 3 attempts per file);
  it is never renamed into place. A completed file is recorded in
  `install_job_files`, so a restart that reuses the job id (paused job, app
  restart, "install again") skips it. A file whose recorded size no longer
  matches the copy on disk is downloaded again.
- `verifying` is reused for the per-file digest check and reports file X/Y
  through `entriesDone`/`entriesTotal` and `message`.
- Any manifest failure (409 `extracted_cache_unavailable`, 404, 5xx, an unsafe
  or inconsistent manifest, a file that cannot be served) falls back **once**
  to the classic archive. The job sets `manifestFallback: true`, states the
  reason in `message`, discards the file checkpoint and starts from a clean
  staging folder. The classic path itself is untouched.
- A file-manifest install records `archiveHash: null` (there is no archive to
  fingerprint); update detection therefore relies on the version id until the
  server publishes its fingerprint. `verifiedSha256` carries the manifest's
  `archiveSha256`.

### Desktop integrations (#7, #12, #13, #14, #116)

- **Silent installers.** `run_installer` tries `installerSilentArgs` (default
  `/S`, `/silent`, `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART`, `--silent`) in
  order, treats exit codes `0` and `3010` as success, kills an attempt after
  `installerTimeoutSecs` and moves on. After success it records the game binary
  it finds (never the installer), including a binary the setup program wrote
  inside the Wine prefix. Windows runs `setup.exe` directly; Linux runs it
  through the game's UMU/Proton/Wine tool with the game prefix and captures the
  log (`logTail`); macOS refuses. An interactive run sends no arguments and has
  no timeout. Nothing runs without an explicit command.
- **Repack archives (#214).** An archive whose payload is an installer finishes
  extraction with no executable: the job message points at the setup and the
  Installer panel leads with the guided flow. Detection scans the archive root
  and its deepest single-folder wrapper for `setup.exe`/`install*.exe`,
  preferring a shallow `setup.exe` and ignoring `unins*`, `vcredist*`,
  `dxsetup`, `dotnet*` and crash handlers; `data/`, `_CommonRedist`, `unarc.dll`,
  `ISDone.dll` and `.bin`/`.arc`/`.cab` parts are reported as payload markers.
  `run_repack_installer` runs the chosen setup once, interactively and without
  elevation (the same `Command` path as #181, never a shell), waits for exit,
  then rescans the install folder and the Wine prefix with the executable
  ranking. A successful exit with a single program records it; several programs
  or a non-zero exit leave the extracted files in place and return the ranked
  list so the UI can offer Retry or “Use this executable”. An install that
  already has an executable is `ready` and never re-runs the setup; a folder
  with neither setup nor executable falls back to the executable picker. The
  manual silent/interactive controls remain below for reruns.
- **Linux compatibility (#89, #90, #91, #92, #93).** `compat_scan` reports Steam
  roots, `compatibilitytools.d` and `steamapps/common` Proton builds,
  `umu-run`, system `wine`/`wine64`, `winetricks` and `protonfixes`; every path
  can be overridden in Settings → Compatibility. Per game, `launchOptions`
  chooses `auto | native | proton | umu`, a tool id, a Wine prefix (default
  `{installPath}/.prefix`), environment overrides and winetricks verbs.
  `auto` runs native files directly and Windows `.exe` through UMU, then the
  best GE-Proton/Proton build, then Wine; the error names what is missing when
  none is installed. UMU gets `PROTONPATH`, `GAMEID`, `UMU_LOG`,
  `STEAM_COMPAT_DATA_PATH`, `STEAM_COMPAT_CLIENT_INSTALL_PATH` and
  `WINEPREFIX`; Proton gets the Steam compatibility variables and
  `WINEPREFIX=<prefix>/pfx`; Wine gets `WINEPREFIX=<prefix>`. Playtime tracking
  is unchanged (the launched process tree is sampled). `protondb_rating` reads
  `protondb.com/api/v1/reports/summaries/<appid>.json`, caches summaries for
  seven days in the desktop SQLite index, returns stale data instead of failing
  offline, and supports a manual `steamAppId`. `wine_prefix_info`,
  `reset_wine_prefix` and `run_winetricks` manage the prefix; reset refuses
  while the game runs and never deletes an install folder or its ancestor.
  Launch-time controllers (#314): `controller_inventory` reads
  `/proc/bus/input/devices` and `/dev/input/js*`, classifies wheel/pad/mouse/
  keyboard and shows the order the game gets. A per-game preferred controller
  (`set_game_controller`, stored in the device settings, never synced) adds
  `SDL_GAMECONTROLLER_IGNORE_DEVICES`/`SDL_GAMEPAD_IGNORE_DEVICES` for the
  other connected joysticks and `SDL_JOYSTICK_DEVICE` for the chosen node. A
  missing device leaves the environment untouched and logs a warning; the
  overlay and Console mode are untouched. See `docs/CONTROLLERS.md`.
  Virtual gamepad (#315): a per-game opt-in (`set_game_virtual_pad`, device
  settings, never synced) makes the Linux launch create one `uinput` device
  named `Ludex Virtual Gamepad` before the spawn, feed it from the preferred
  controller's `/dev/input/eventN` node, and hide every connected physical
  joystick from SDL. The environment is only changed once the device exists;
  a missing or read-only `/dev/uinput`, no readable pad or a refused ioctl
  keeps the physical pads untouched and writes a warning. The device is
  destroyed when the session ends. `virtual_pad_status` reports host readiness
  for Settings → Controllers.
  Launch profiles are counted per SHA-256 of the options/executable/arguments
  (#298): a launch that ends inside the 30 s first-frame budget, or with a fatal
  exit (`53`/`0x35`, `0xC0000409`), is a failure; the second consecutive
  failure with the same profile writes the last plan that worked back to the
  game row, and the next launch uses it. Deliberate stops and sessions past the
  budget are never failures. See [LAUNCH-PLANS.md](LAUNCH-PLANS.md).
- **Guided runtime installer (#178).** "Make it run" turns a missing
  compatibility runtime into a numbered, consent-driven plan. The manifest is
  shipped with the app (`schemaVersion`, `manifestVersion`, `generatedAt`), not
  fetched: `runtime_catalog` returns providers with `id`, `platform`, `kind`,
  pinned `version`, `licence`, `homepage`, `managed`, `requiresAdmin`,
  `requiresConsent`, `download` (`url`, `sizeBytes`, `sha256`, `archive`,
  `stripComponents`, `entryPoint`), `install`, `detection`, `manualSteps` and
  `notes`. Remote refresh reports `refresh.enabled: false` until an Ed25519 key
  ships, and the app then fails closed on a bad signature.
  Managed pinning: UMU Launcher 1.4.4, GE-Proton 11-12 (x86_64), VC++
  2015–2022 x64/x86, .NET Desktop Runtime 10.0.15 and DirectX June 2010.
  macOS providers (Whisky fork, Heroic, CrossOver 26, Sikarugir, Rosetta 2,
  GPTK) are detection-only or import-only; nothing is bundled or downloaded by
  Ludex. `make_it_run_diagnose` reports every provider (`installed`,
  `applicable`, `version`, `path`, `evidence`), the GPU/Vulkan signal, free
  space, elevation, managed runtimes and the last audit rows.
  The plan contains stable step ids (`linux-umu`, `linux-proton`,
  `linux-prefix`, `linux-prefix-reset`, `linux-configure`, `windows-vcrun-2022-x64`,
  `windows-dotnet`, `windows-directx`, `macos-rosetta`, `macos-whisky`,
  `macos-gptk`, …) with `action` (`install`, `import`, `preparePrefix`,
  `configure`, `manual`), `status`, `requiresAdmin`, `requiresConsent`,
  `download` and `manual`. Manual steps are never applied by the backend.
  `make_it_run_apply` accepts only ids from the current plan, requires
  `consent: true`, and never accepts a URL, size or checksum from the web view.
  It downloads to `{appData}/runtime-cache`, checks size and SHA-256, aborts
  before extracting or executing on any mismatch, re-checks redirects against
  the same allow-list, then extracts with path-traversal guards (no symlinks,
  no absolute paths, 4 GiB/200k-entry cap) or runs a fixed-argument installer.
  Progress events are `runtime://progress` with `{ gameId, stepId, providerId,
  phase, bytesDone, bytesTotal, percent, message }` where `phase` is
  `downloading | verifying | extracting | installing | done | failed |
  cancelled`. Cancellation is checked between chunks and before any installer
  runs. The apply log path is returned in `logPath`; each step also reports its
  own `status` and `message`. After a run, the final diagnosis is rebuilt, so a
  removed/imported/repaired provider changes the next plan.
  Windows machine-wide redistributables need elevation. Ludex downloads and
  verifies them first, then, when the app is not elevated, returns step status
  `needsElevation` with the exact `program` and fixed `args` for the user to run
  in an elevated terminal. It never builds a shell string and never bypasses
  UAC. macOS wrapper steps open the official HTTPS page and are re-detected on
  the next scan; GPTK is hashed in place and never copied.
  Persistence: `runtime_installs` is machine-wide, `runtime_game_prefs` keeps
  the chosen provider/version/prefix/prerequisites per game, `runtime_audit`
  records `install`, `configure`, `import`, `remove`, `select`, `cancel` and
  `needs-elevation` locally. Removing a managed runtime never touches a game
  folder, its save files or its Wine prefix.
  Anti-cheat: kernel-level EAC/BattlEye without the developer's Proton support
  is unsupported; the catalog carries that notice and Ludex never bypasses it.
- **Executable picker (#143).** The Launch options form offers the programs
  actually present in the install folder instead of a free-text path.
  `list_game_executables` returns them with `kind` (`launch`, `installer`,
  `uninstaller`, `other`), size, modification time and `recommended` (the
  `pick_executable` heuristic from #134). The launch picker preselects the
  detected program, marks it "Detected" and hides redistributables/support
  programs; separate filtered lists drive the installer and uninstaller fields.
  A "Browse folder" action opens the folder in the OS file manager and a manual
  relative path stays available as an advanced fallback (and for games with no
  folder on this device). Before saving, `check_game_executable` normalises the
  value and refuses traversal, absolute paths outside the folder and symlink
  escapes. The listing is cached for 5 s with an explicit refresh; moving,
  repairing or running an installer invalidates it.
- **Discord presence.** Optional, off by default, uses the local Discord IPC
  (application id, no bot token). Payload: game title, public cover URL
  (`https`, non-private host), session start; idle when nothing runs.
  Reconnects with a 4 s → 120 s backoff. `presence_status` exposes
  `connected`, `lastError` and `retryInSeconds`.
- **Launcher import (#13, #116).** `launcher_scan` reads Steam
  (`steamapps/libraryfolders.vdf` + `appmanifest_*.acf`), Epic
  (`LauncherInstalled.dat` + `.item` manifests), GOG (`galaxy-2.0.db` and the
  registry), EA app and Ubisoft Connect (registry), Xbox / Microsoft Store
  (`Get-AppxPackage` + `AppxManifest.xml`), itch (`butler.db`), Heroic
  (`store_cache` JSON and sideloaded apps) and Lutris (`pga.db`). Only entries
  reported as installed, with an existing folder when one is recorded, are
  listed; parsers are pure and covered by fixtures, and a missing or malformed
  file is a warning. Titles are matched by normalised title, then
  edition-stripped titles, against the server library; ambiguous titles are
  never guessed and can be mapped by hand in the preview. `launcher_import`
  writes `versionId: 0`, `source` = the launcher id and `launchUri` (steam://,
  com.epicgames.launcher://, goggalaxy://, origin://, uplay://,
  shell:AppsFolder\…, itch://caves/…/launch, heroic://launch/…,
  lutris:rungameid/…). Matched games keep their server `gameId`; unmatched ones
  get a deterministic negative id (Steam keeps `-appId`). The partial unique
  index on `launchUri` plus a scan-time check refuse duplicates and the same
  install folder reported by two clients. Entries without a documented launch
  id are flagged and accept a manual URI; `file:`, `javascript:` and `data:`
  schemes are refused. Uninstalling an import only removes the index entry,
  never the launcher's files. Playtime for negative ids is not synced to the
  server. The web Library merges this index with the server shelf: a matched
  import is shown once on its server card with a source badge, and unmatched
  imports appear under `Launcher imports` (Installed filter and launcher source
  chips included) with a local dialog offering Play, Open folder, Open in
  <launcher> and Remove from Ludex. `/game/<id>` only routes positive ids, so a
  negative local id never becomes a server game page (#154).
- **Launcher source selection (#155).** `LocalSettings.launcherSources` keeps
  the sources the user ticked in Settings → Integrations (all nine by default;
  a settings file written before #155 has no key and deserializes to the full
  list, an empty array means "none"). Both launcher commands accept the set
  explicitly, so an unsaved toggle already applies, and fall back to the
  setting when the argument is absent. A source outside the set is never
  probed — no manifest, registry key or database is opened — and its
  `LauncherSource` comes back with `disabled: true`, `found: 0` and a
  "Disabled in Settings → Integrations" detail, which the preview renders as
  `Disabled` instead of `Not detected`. Disabling never deletes or hides rows
  already imported from that source (the local index is untouched and the
  installed list does not filter by source); re-enabling restores its scan on
  the next run, no restart. The set is normalised on every save: known ids
  only, deduplicated, in display order.
- **Adopted installs (#129).** `adopt_installation` validates a folder the user
  points at (absolute, canonical, no `..`, no link in the chosen path, not a
  drive/home root or the install root, no symlink escaping the tree), runs
  read-only executable discovery (#134) and returns a preview (executable,
  ranked candidates, size, file count, version, warnings, existing row). Nothing
  is written until `confirm_adopt_installation`, and nothing is ever copied or
  moved. The row uses `source: "adopted"`, `installRoot` = the folder's parent,
  `versionId: 0` ("unknown") unless the user picked a server version — versions
  are never matched from the title — and `archiveHash: null`. One row per game:
  replacing a `ludex` or launcher row needs `replace: true`, a folder already
  owned by a launcher import (#116) is refused, and the same folder cannot back
  two entries. Launching uses the normal pipeline with the executable's own
  folder as working directory (#160) unless the game has a stored
  `workingDir` override, which wins (#187). Stored install, executable and
  launch-option paths are normalised: a Windows verbatim `\\?\` drive path is
  stripped and `\\?\UNC\srv\share` becomes `\\srv\share` before the path is
  stored or handed to `Command::new`/`current_dir`; a path longer than the
  legacy `MAX_PATH` keeps the prefix so long-path support still applies. The
  same normalisation runs when reading old rows. Process-tree playtime applies;
  `launch_game` and `game://exited` report the source. An adopted folder has no
  manifest, so `verify_install` returns
  `noManifest` until `build_install_manifest` hashes it (progress on
  `install://manifest-progress`); Repair still needs a server archive.
  `unlink_installation` drops the row/manifest/save paths and keeps the files;
  `delete_adopted_installation` previews (canonical path, size, file count) and
  deletes only with a `confirmPath` exactly equal to the stored canonical path,
  refusing non-adopted rows, links and folders directly inside a drive, home or
  install root. `uninstall_game` refuses adopted rows. Game updates are not
  offered for adopted rows: an update would replace files Ludex does not own.
  `scan_gamevault_folders` scans every configured GameVault root (#134) in one
  pass. Immediate subfolders are kept when they contain a plausible executable
  (searched to `gamevaultScanDepth`, default 6, clamped 4-8), match a library
  title or carry GameVault metadata. A matched folder is never dropped: when no
  executable is found it is returned with `executable: null`, an explicit note
  and the `.exe` files that were found, so the user can link it and choose the
  executable in the game settings. Per-candidate `warnings` carry unreadable
  folders, broken links and long-path errors with the affected path. Discovery
  follows junctions/symlinks with canonicalisation and a visited set (no loops),
  skips redist/support/tools/installer folders, and returns a ranked candidate
  list: an unrelated executable is never auto-picked among several. Duplicate
  roots and folders reachable from two roots are listed once. GameVault roots
  live in local settings as an ordered list (`gamevaultRoots`) with
  add/remove/reorder commands, and `detect_gamevault_roots` proposes usual
  locations and roots read from GameVault's config files without writing
  anything. `adopt_gamevault_installations` only accepts immediate children of
  one of the scanned roots.
- **Playnite.** The plugin lives in `integrations/playnite/` and is a pure API
  client; there is no dedicated endpoint.

### Focus on launch (#219)

Launching a game must bring its window to the foreground instead of leaving the
player on Ludex. After the process spawns, a worker thread polls every 250 ms
for up to 30 s for a top-level window owned by the launched process or one of
its descendants (a launcher's child, a Proton or UMU tree; never a process
outside that tree, at most 24 descendants, newest first, re-read every
second), picks the first visible non-minimised window (`ShowWindow` restores a
minimised one) and focuses it with the same primitives as Resume
(`window_focus.rs`, shared by `launch.rs` and `resume.rs`). For the first 5 s
only a window that is already visible counts, so a hidden helper window is
never shown and reported as the game:

- **Windows**: `AllowSetForegroundWindow(pid)` right after the spawn, so the
  game may take the foreground itself; the focus ladder then tries
  `SetForegroundWindow`, the foreground-lock workaround (`AttachThreadInput` on
  the foreground thread, detached immediately) and `BringWindowToTop`. Tool
  windows (`WS_EX_TOOLWINDOW`) are skipped.
- **Linux/X11**: `xdotool search --pid`, `windowmap`, `windowactivate --sync`.
  A Wayland compositor decides focus itself; the refusal is logged and
  reported.
- **macOS**: no window-by-PID lookup, so focus on launch is a documented no-op
  and the launcher leaves focus alone (it does not wait, warn or hide). `open
  -a` is not used: it activates an application bundle and can start a second
  instance for a bare executable.

Ludex never takes focus before the game has a window, and a failure never fails
the launch: the launch result is already returned, and the outcome is logged
(game id, PID, window handle, elapsed, result) and emitted as `game://focus`.
On success Ludex hides itself (desktop and Big Picture) so the game is visible;
a console session (#172) keeps its shell because the shell is the streamed
display. On failure Ludex stays on screen and the shell tells the player the
game is running but its window was not found, with Resume and Force close one
click away on the game page. No second instance is ever started.

### Resume and force close (#191)

A running game appears in the game page hero as a `Running` badge with
**Resume** as the primary action and **Force close** next to it (danger style,
always behind a confirmation that spells out the difference from the normal
stop). The hero derives its action from the live session, not from install
state alone: **Resume** while running, **Play** when installed, **Install**
when not installed on the desktop, **Download** in the browser build. The
`game_session` poll (2.5 s) keeps the state current across navigation and a
`game://exited` event clears it immediately, so a crashed game never leaves a
stale **Resume**.

Resume never starts a second instance and never changes the launch pipeline:
it finds a top-level window owned by the session's root PID, restores it when
minimised and focuses it. A launcher that owns the real game under another PID,
an exclusive-fullscreen window or a compositor that refuses focus can defeat
that lookup; in that case Ludex hides itself, logs the reason with the session
id and PID, and the shell tells the user to Alt+Tab back. Force close keeps the
normal tree stop as its first pass and only escalates when the tree survives it;
the failure path keeps the toast, the log and the session row consistent.

### Locations (#99)

`locations` replaces the two single folders with named entries, each with a
`kind` (`install`, `download`, `temp`), a label, an absolute path and one
`default` flag per kind. `normalize` migrates an old `settings.json` containing
only `installDir`/`downloadDir` into one install and (when set) one download
location; the legacy fields then mirror the defaults for older bundles, and
`save_settings` maps an old-style folder patch onto the default location.

`list_locations` probes each folder: existence, writability (a temporary probe
file in the folder or its nearest existing parent), free/total bytes, and a
note for a missing drive. It never creates anything, and a missing location is
data, not an error: Settings still opens, and `install_game` fails that one job
with a clear message. Installs pin their resolved folders on the job, so a
download that pauses overnight survives a renamed location.

The free-space guard keeps 256 MiB in reserve. On the install volume it
requires the extracted size (or twice that when the archive shares the volume:
peak usage is archive + extracted copy); on a different download volume it
requires the archive size there. `expectedBytes` is optional so old callers keep
working. Extraction always stages inside the install root, so a cross-volume
download is read from the download folder and unpacked directly into the
install volume; the archive is deleted afterwards unless `keepArchives`.

`downloadStaging` (#226/#235) chooses where the archive is written:
`installVolume` (the default) stages the `.part` next to the install and
deletes it after extraction unless `keepArchives`; `configured` uses the
download folder. With a NAS or SMB download folder, `configured` writes the
archive over the network and then reads it back twice (full SHA-256, then
extraction); `installVolume` keeps both local. A settings file written before
`downloadStagingConfirmed` existed had the historical `configured` default and
migrates to `installVolume`; picking either radio in Settings sets the flag, so
an explicit `configured` survives. Changing the setting never moves an existing
resumable `.part`; it only applies to a new job.

### Suggested install roots (#145)

`suggest_storage_locations` proposes drive-based roots instead of only
`{appDataDir}/Games`: every fixed drive as `<drive>:\Games` on Windows
(`GetLogicalDrives` + `GetDriveTypeW`, so network and removable drives stay
out by default), and `~/Games`, `/mnt/...`, `/media/...` (Linux) or
`/Volumes/...` (macOS) plus the app-data folder elsewhere. Each suggestion
carries free/total bytes, writability, `recommended`, `current`, `fallback`
and `nearlyFull` (below 10 GiB free or 10% of the volume). It is read-only:
no folder is created and `settings.json` is not touched.

The recommendation is the current default install root when the user already
has one, otherwise the writable non-fallback candidate with the most free
space, otherwise the app-data fallback. `needsChoice` mirrors
`installRootConfirmed`, a desktop-only settings flag that starts `false` and is
set by any edit of the Settings → Storage folder list (including the
detected-drive quick-add); while it is false the install dialog
preselects the recommended drive and passes its path as the legacy
`installDir` (the saved locations are unchanged). Settings → Storage lists the
candidates with checkboxes and install/download/scratch roles; "Add selected"
only appends locations and clears the stale default of that kind, so an
existing installation is never moved. A settings file written before #145 has
no `installRootConfirmed` key and keeps its `installDir` and locations
untouched.

### Game settings editor (#105) and adapters (#106)

Config files are discovered up to five folders deep inside the install folder,
up to 200 files per scan. The scanner has no filename or directory blacklist
(#147): every `ini`, `cfg`, `conf`, `godot`, `prefs` (including Unity's
extension-less `prefs`), `toml`, `json` and `info` file is listed, such as
`steam_emu.ini` or `Cracks/…/settings.ini`. Only scan-safety skips remain:
hidden folders, Wine `drive_c` prefixes and symlinks. Each parser records the
byte span of a value token; an edit replaces only that span, so comments,
ordering, quoting style and unrelated whitespace survive. Values are validated
against the existing type (string, number, boolean) and newlines/control
characters are refused.

Text is decoded as UTF-8 (with or without BOM), UTF-16LE/BE (with BOM) or, when
the bytes are neither valid UTF-8 nor contain NULs, Windows-1252. A save
re-encodes with the same encoding and BOM and keeps CRLF/LF exactly; a value
the source encoding cannot represent (for example CJK text in a Windows-1252
file) is refused before anything is written. A file is listed read-only
(`editable: false` with a `note`) when it contains NUL bytes or cannot be
decoded, is over 1 MiB, does not parse in its format, or its path (symlinks
resolved) leaves the install folder; the UI shows the note and never calls
`read_game_config` for those entries.

Every write copies the original to
`{appDataDir}/config-backups/game-<gameId>/<timestamp>-<uuid>-<name>` first,
then replaces the file atomically (temp file in the same folder + rename,
preserving the Unix mode). `config_edits` stores the relative path, absolute
backup path, line diff, size, origin and timestamp. Restoring a backup first
copies the current file to a new `restore` backup, so a restore is undoable too,
and writes the backup bytes verbatim (UTF-16 and Windows-1252 files included).

Adapters are detection-only: `game_config_adapters` scans the install folder for
markers (`*.uproject`, `*.pak`, `Engine/`, `goggame-*.info`, `project.godot`,
`*.pck`, `*_Data/globalgamemanagers`, `UnityPlayer.dll`, `prefs`) and maps
resolution, window mode, V-Sync, frame limit, quality and language to typed
fields with the exact file and key. A field whose storage lives outside the
install folder (Windows registry, UE `%LOCALAPPDATA%`, Godot `user://`) is
returned read-only with a note instead of being edited.

Common fields (#148) build on the same file layer. `game_config_common_fields`
reads the editable config files (up to 40) and matches key and section names
case-insensitively against a built-in catalog: language
(`Language`, `Locale`, `Culture`, `LanguageID`, `TextLanguage`, …) and player
name (`UserName`, `Username`, `PlayerName`, `Nickname`, `AccountName`, …).
Section-derived matches (`[Internationalization] Fallback`, `[Player] Name`) and
Unity's `_h<hash>` suffix are handled; only string (and numeric language ids,
reported as unmappable) values qualify. Each match carries a confidence and a
source: `certain`/`likely` resolve to one file + key, `ambiguous` lists the
candidates and resolves to nothing until the user pins one
(`save_game_config_field_mapping`). A pinned mapping always wins over the
catalog and is exported as JSON. Detection never writes.

Applying a field normalises the value first: language codes and names map onto
the style the file already uses (`en`→`fr`, `english`→`french`,
`English`→`French`, `Français`→`Deutsch`, `en-US`→`fr`) and the file's own
allowed list (GOG `langs[n]`) takes precedence; player names are trimmed,
limited to 32 characters and a conservative character set. The preview runs the
same parsing and encoding checks as the write and returns the exact diff, so a
value Windows-1252 or JSON cannot represent fails before the user confirms. The
write then goes through the normal backup + atomic replace path with
`origin: "common-field"`.

A game can opt into "keep in sync" (`set_game_config_sync_prefs`): at the next
launch, `launch` re-detects the fields and writes the mirrored app language and
profile name without a dialog, logging warnings instead of blocking the launch.
The values come from `set_config_sync_defaults` (kept current by the web app)
with the last value sent by the panel as a fallback; toggling the opt-in off
stops every write. Each applied change appears in the Backups tab with
`origin: "sync"`.

### Install lifecycle

- **Pause / resume.** Pausing stops the HTTP body read at the next chunk
  boundary, flushes and keeps the `.part` file; the job stays in the queue with
  phase `paused` (persisted across restarts). Resuming sends
  `Range: bytes=<offset>-` and continues with the same job id. Per-entry stream
  installs pause too: they stop between entries or at the next chunk, keep the
  staging folder, the `.ludex-partial` entry files and the checkpoint, and
  resume from the first missing entry/byte. There is no non-resumable stream
  path any more: 7z/RAR archives and old servers fall back to the classic
  resumable download *before* writing anything (#203). Cancelling discards the
  `.part`; cancelling a per-entry stream install keeps the completed files when
  at least one exists.
- **Retry = resume (#205/#208).** `resume_install` accepts failed, interrupted,
  paused and cancelled jobs, in memory or persisted. The job parameters (game,
  version, source URL, title, folders, stream flag, expected size, `.part` path,
  archive format, staging folder and checkpoint) are stored in
  `install_job_params` + `install_jobs` when the job starts and after every
  completed entry; the token is never stored and is read from the settings/
  secret store on resume. A retry therefore keeps one history row and continues
  at the checkpoint. `install_game` also adopts the most recent resumable job of
  the same version/transport/install root instead of inserting a second row, and
  focuses an already-running job instead of starting another. "Resume" is only
  shown when a checkpoint exists; otherwise the action is "Restart" with a
  confirmation that it starts from zero.
- **Install queue order (#202).** Every active job carries a persisted
  `queuePosition`; the scheduler starts the lowest position when a slot frees
  instead of relying on the order the tasks reached a semaphore.
  `reorder_install_job` moves a waiting job to the top, one place up/down or to
  an explicit place inside the waiting queue; running jobs keep the front slot
  and are refused, and a finished job cannot be reordered. Positions compact to
  `0..n` after every change, so a completed/cancelled job leaves no gap, and
  the order survives a restart. Downloads and Big Picture render the same list;
  the web UI reorders optimistically and rolls back on refusal.
- **Pipeline (#221).** Two resources instead of one install slot: a download
  slot (`MAX_CONCURRENT_DOWNLOADS = 2` as a hard cap, `downloadConcurrency`
  1–2, default 1) and a single extraction/commit slot
  (`MAX_CONCURRENT_EXTRACTS = 1`). A worker releases the download slot as soon
  as its transfer ends and then takes the extractor, so the next queued game
  downloads while the previous one verifies and unpacks; that job carries
  `prefetching: true`. A stream install holds both slots (it writes while it
  downloads) and drops the extractor if it falls back to the classic download.
  Queue order is not bypassed: only the head is admitted, and a job that does
  not fit its disk reservation is parked as `waitingForSpace` (#222) instead of
  being skipped. One archive per game/version is enforced before admission.
- **Disk-space ledger (#222).** A per-volume (device id) reservation per job:
  peak `archive + extracted` on one volume, or one requirement per volume when
  the archive and the install are on different disks; streams reserve the
  extracted tree only; the extracted size falls back to `archive × 1.5`
  (`extractionEstimated`) when unknown. Every requirement carries a 5 % + 2 GiB
  safety margin. Admission requires `free - other reservations >= needed`;
  otherwise the job is `waitingForSpace` with `space.neededBytes`,
  `space.freeBytes`, `space.reservedBytes`, `space.availableBytes` and the
  volume. Done/failed/paused/cancelled jobs release their reservation, a
  resume takes it again, and the ledger is rebuilt from the active rows at
  startup so a restart never double-counts. ENOSPC stops the job with the
  volume named and the `.part` kept.
- **Verifying phase (#223).** A resumed or pre-existing `.part` is rehashed
  from byte 0 before extraction. That pass is phase `verifying` with
  `bytesDone` as the hashed byte count, `speedBps: 0` and a message like
  `Verifying archive (one pass, 42.5 GB of 96.3 GB)`; the row renders an
  indeterminate bar and an elapsed time instead of an ETA. The digest is cached next to the
  archive in `{part}.verified.json` (`size`, `mtime`, `etag`, `sha256`) and
  reused while it matches, so an unchanged archive is not rehashed. A mismatch
  deletes the bytes and the cache and retries once from zero; the failure keeps
  both digests. Verification runs after the download slot is released, so the
  next download can start while a 96 GB archive hashes.
- **Extracting phase (#232).** The classic path unpacks into the staging folder
  with the shared `ludex_core::archive` extractor. ZIP entries are inflated by
  up to eight workers (capped by the CPU count; `LUDEX_EXTRACT_WORKERS`
  overrides it for a diagnosis, 1 forces the sequential path), 7z uses a
  system `7zz`/`7z` binary when one is installed (`LUDEX_SEVEN_ZIP=crate`
  forces the Rust decoder) and falls back to it on any failure, and RAR stays
  sequential because RAR5 solid archives are. `bytesDone`/`bytesTotal` are the
  archive's declared uncompressed bytes, `speedBps` is the measured average,
  and `message` carries `Extracting 1234/5678 files · 412 MB/s · 2 min left`.
  A cancel is polled between entries and every 1 MiB chunk: the job ends
  `cancelled`, the downloaded archive and the staging folder are kept, and the
  partial tree is not published.
- **Finalizing phase and the file manifest (#240).** The extractor hashes every
  byte it writes (ZIP/7z through the copy loop, RAR through its scratch copy,
  the native 7-Zip path through the verification read), and the install
  manifest is assembled from that result: **the installed tree is not read
  again** to hash it. `message` is `Recording file hashes from extraction` and
  the phase is `finalizing`; the old `Hashing X of Y files` walk only runs for
  a legacy install, a repair or a single-file copy, where no transport digest
  exists. The proved archive digest (#216/#223) is stored on the manifest row
  as `trusted_archive_sha256` (desktop schema 21) and is never re-proved by
  hashing the tree. A per-entry stream hashes while writing and hashes only the
  entries it adopts from an earlier attempt; its archive digest is `null`. A
  file-manifest install (#231, opt-in) stores the server's manifest as-is: the
  files the engine downloaded were verified before commit, and a file it adopts
  from a checkpoint is trusted exactly as #231 already trusts it (by size), so
  the digest recorded is the server's, not a re-read of the file.
  The install log carries `archive_read_bytes`, `tree_written_bytes`,
  `tree_read_bytes` and `hashed_bytes`, so a support bundle can show one
  archive read plus one extracted write for a normal install. Verification and
  repair are unchanged: they compare the files on disk against the per-file
  SHA-256.
- **Bandwidth limit.** `bandwidthLimitKib` caps the copy loop of archive
  downloads, repairs and stream installs. 0 means unlimited. The cap is read
  when a transfer starts. The field keeps its KiB/s storage for compatibility;
  Settings and the onboarding summary present it in Mb/s (`1 Mb/s =
  122.0703125 KiB/s`, #199). Network speeds are always rendered in decimal bits
  (`Kb/s`, `Mb/s`, `Gb/s`); file sizes stay in bytes.
- **Download resilience (#195, #212).** A response that yields no bytes for
  `downloadStallTimeoutSecs` (default 30 s) is abandoned; the `.part` is kept and
  the next request resumes with `Range: bytes=<last flushed byte>-`. Reconnects
  use exponential backoff with jitter (1 s base, capped at 5 min) and keep
  retrying for `downloadRetryWindowSecs` (default 6 h; 0 = until the app closes),
  so a 40 GB install does not need a manual Resume after a WAN outage. Only
  permanent failures stop immediately (`400`/`401`/`403`/`404`/`415`, a changed
  archive/ETag/size after two explicit restarts, a rejected resume offset, disk
  full); three identical permanent errors trip a circuit breaker so a bug cannot
  hot-loop. `Retry-After` on `429`/`503` is honoured (capped at 30 min). While a
  retry waits, the job stays in the active queue with `reconnecting`, `attempt`,
  `lastError`, `stalledForMs`, `httpStatus` and `nextRetryAt`; the UI shows a
  countdown and a `retry_install_now` action, and cancel still stops at once.
  While the OS reports offline the wait is parked (`waitingForNetwork`) without
  counting an attempt, and resumes on the next online event.
- **Stream job-level retry (#212).** After the five per-entry attempts, the
  stream job backs off and runs the same job again against the same checkpoint;
  completed entries and per-entry `.part` files are adopted, so no byte is
  fetched twice. The same window applies. A structurally unusable path (an
  unsupported format, or zero bytes received for the whole job) still falls back
  to the classic resumable download once instead of looping. Each entry attempt
  within `waiting_for_network` is skipped while offline; the first body chunk
  must arrive within 20 s or the attempt is abandoned, keeping the whole burst
  inside Cloudflare's 100 s 524 budget.
- **Resume on launch (#212).** `mark_interrupted_jobs` still marks rows that were
  active at exit, preserving their queue position. At startup, when
  `autoResumeDownloads` (default true) is on, the desktop rebuilds each of those
  workers from `install_job_params` and re-queues it at its recorded position;
  paused, cancelled and genuinely failed jobs are never auto-resumed. The same
  job id, `.part` offset and stream checkpoint are reused, so one history row
  remains.
- **Crash-loop guard (#234).** The desktop release profile uses
  `panic = "unwind"` and every install/resume worker future is polled inside
  `crash_guard::guard_worker`: a panic fails **that job** (`error` with the panic
  message and `file:line`), keeps the `.part`/staging folder, and the app keeps
  running. `verify_install` is guarded the same way. A native fault (segfault,
  OOM kill) still cannot be caught, so the startup path also keeps a persisted
  circuit breaker: before each automatic resume it writes a `{jobId, at}` marker
  (`resume_markers`) and clears it only after the app has been healthy for 15 s
  (a clean exit clears it too, so a quick launch/quit is not a crash).
  A marker still present at the next launch increments `resume_failures[jobId]`;
  after **two consecutive unclean launches** the job is not resumed again. It
  stays `error` with "Resume disabled after repeated crashes — keep the partial
  file and retry manually", the `.part` is untouched and the UI always opens.
  A manual `resume_install` resets the streak and continues the same job.
  `LUDEX_SAFE_MODE=1` or `ludex --safe-mode` skips all automatic resume for
  support. A contained panic is also recorded in the local diagnostics store
  with the job id and panic location.
- **Download diagnostics (#211/#212).** `diagnostics_status.downloads` carries up
  to 10 in-memory jobs with the redacted `lastError`, `attempt`, `offset`
  (bytes already on disk), `bytesTotal`, `httpStatus`, `nextRetryAt` and
  `stream`. Tokens, URLs and absolute paths are redacted with the same context as
  a crash report; the job parameters (which hold the token) are never included.
- **Manifests.** At install completion the desktop hashes every installed file
  (relative path, size, SHA-256) into `install_manifests`. Hashing failures are
  logged and never fail the install; such installs report `noManifest` until
  reinstalled. `verify_install` compares sizes first and hashes only matching
  files; extras are reported but do not count as damage. `repair_install`
  downloads the version archive (Range resume, or the local library file),
  extracts it to a temporary folder and copies back only the missing/corrupt
  files after checking their hashes. When no archive can be obtained it returns
  `fallback: true` with a message asking for a full reinstall. An adopted folder
  (#129) has no manifest until `build_install_manifest` hashes it; until then
  verify reports `noManifest` instead of a clean pass.
- **Repack payloads (#214).** An archive that contains a setup program instead
  of the game still finishes `done` with the extracted files in place and
  `executable: null`; the job message names the detected setup and the Installer
  panel leads with the guided flow. The install job never runs the setup itself.
- **Game updates (#30).** `check_game_updates` compares each installed game with
  `GET /api/games/{id}/versions/latest`: a different `versionId` is a
  `newVersion`, an identical id with a different `archiveHash` is a
  `replacedArchive`. `update_game` reuses the install pipeline into staging; the
  previous folder is untouched until the new install is in place and indexed,
  then removed. Saves live outside the install folder and are never modified.
- **Playtime sessions (#26).** A session is opened at launch and closed when the
  whole process tree is empty (polled once per second), not only when the direct
  child exits. `sessions` stores `started_at`, `ended_at`, `minutes` (rounded,
  for the server) and `seconds` (exact, for local reports). `get_game_playtime`
  aggregates totals, per-UTC-day buckets and the recent sessions.
- **Tray (#15).** `closeToTray` (default true) hides the window instead of
  quitting; the tray menu offers Show/Hide, Downloads, Recent games (latest
  launch, else import/install date), Check for updates and Quit. Left click
  toggles the window and the tooltip reports active downloads.
- **Launch at login (#393).** `launchAtLogin` writes one current-user OS entry
  (LaunchAgent, XDG autostart file, `HKCU\…\Run`) carrying `--autostart`, so
  `startMinimized` can keep that start in the tray while a manual launch always
  opens the window; a console session is never hidden. The window is created
  with `"visible": false` and the setup hook is the only place that opens it.
  See [`STARTUP.md`](STARTUP.md) for the exact paths.
- **App updates (#16, #163).** `stable` follows the latest GitHub release,
  `early` follows the newest per-build `-edge.N` prerelease (resolved from the
  release list through the GitHub API, then that release's `latest.json`).
  Checks run at startup at most
  once per 24 h plus on demand from `/updates`, Settings or the tray. The update
  center shows the current version, the queried endpoint, the last check, the
  available version with sanitised release notes/date and a release-page link;
  `UpdateStatus` carries `endpoint`, `skippedVersion` and `notify`. Skipping a
  version persists `skippedUpdateVersion` and silences the launch prompt, badge
  and toast only: the install stays available. Switching channel persists
  `updateChannel` and re-checks immediately. Install requires a configured
  signing key; without one the status reports `configured: false` and
  `install_update` refuses explicitly. Signature, disk and network failures are
  mapped to specific messages, and the raw updater error is logged before it is
  mapped. The install kind is detected at update time (#312): an AppImage or a
  dpkg/rpm-owned binary keeps the plugin flow, a portable ELF is replaced by
  Ludex itself with the release `.deb` (same minisign key, atomic rename, `.old`
  backup, rollback), and a non-writable target reports its owner, mode and the
  exact `sudo install` command. See `docs/UPDATES.md`. No token, signing key or
  password is logged.
  The browser build has no updater: `/updates` explains that updates are
  desktop-only and links to the release page.
- **Installed-binary self-check (#186).** Every build embeds
  `LUDEX_BUILD_COMMIT=<sha>`. `install_update` records the target version in
  `{appDataDir}/install-state.json` before the installer runs. On the next
  start the running version is compared with that record: a match clears it, a
  difference stores an `InstallMismatch` that `update_install_health` reports
  (the web toast names the running and expected versions), so a locked or
  partial update cannot present itself as successful. The same start scans
  `%LOCALAPPDATA%\Ludex`, `%LOCALAPPDATA%\Programs\Ludex`, `%PROGRAMFILES%\Ludex`
  and `%PROGRAMFILES(X86)%\Ludex` for other `ludex.exe` copies, and appends the
  running path, version, commit and every duplicate to
  `{appDataDir}/logs/ludex.log`. Nothing is uploaded; the log is local only.
  `dismiss_update_mismatch` clears the stored mismatch once the user acted on
  it, and a later successful update clears it automatically.
- **Move.** `move_install` takes a new install root and keeps the
  `{slug}/{versionLabel}` layout. Same filesystem: an atomic rename. Different
  filesystem: copy to a hidden sibling, verify the byte count, rename into
  place, then delete the old folder; any failure leaves the original intact.
  It refuses while the game runs or an install for it is active, and updates
  the index, the executable path and the manifest path.

### Streaming and multiple servers (#97, #98, #24)

**Sunshine (#97).** Detection reads `apps.json` and `sunshine.conf` from the
usual folders: `%ProgramFiles%\Sunshine\config`, `%ProgramFiles(x86)%`,
`%LOCALAPPDATA%\Sunshine`, `~/.config/sunshine`, the Sunshine Flatpak path and
`/etc/sunshine`; `sunshineAppsPath`/`sunshineConfPath` override them. Publishing
adds one entry per installed game (installed through Ludex or imported from
Steam):

```json
{
  "name": "Celeste",
  "cmd": "steam://rungameid/504230" | "C:\\Games\\Celeste\\Celeste.exe" | "ludex://play/42",
  "working-dir": "C:\\Games\\Celeste",
  "image-path": "C:\\Users\\me\\AppData\\Roaming\\cloud.cleeryy.ludex\\streaming\\art\\42.jpg",
  "detached": "true",
  "ludex": { "managed": true, "version": 1, "gameId": 42, "serverId": "srv_3f2a1c4b" }
}
```

The order is Steam URI, recorded executable, then a `ludex://play/<id>` URI (the
preview flags that last case because it needs a registered handler). The
`ludex` marker is what makes re-sync idempotent: only marked entries for the
current profile are updated or removed, entries written by another server stay,
user-created apps are never touched, and a second sync with unchanged input
performs no write. An empty/whitespace `apps.json` means an empty app list, a
UTF-8 BOM or UTF-16LE/BE file is decoded and written back in its original
encoding (backups stay byte-exact), and a malformed `apps.json` is reported and
left untouched. A write inside `Program Files` that Windows denies is reported
as a permission problem with the user-writable-folder/elevation hint (#150).
Covers are cached under `{appDataDir}/streaming/art/<gameId>.<ext>` (8 MiB cap,
5 s timeout); a cover failure never blocks publishing. The first write to an
existing file copies it to `apps.json.ludex-backup-<UTC>-<id>.bak`; a failed
backup aborts the write. Sunshine and Moonlight are never bundled or installed
by Ludex.

**Console artwork (#207).** The managed `Ludex` app also gets an `image-path`
so Moonlight shows the Ludex logo instead of a blank tile. The asset is a
600×900 PNG (the box-art ratio Moonlight renders) with the Ludex mark and
wordmark, embedded in the binary with `include_bytes!` and materialized once
under `{appDataDir}/sunshine/ludex-console-<hash>.png`. `<hash>` is the first
16 hex characters of the asset's SHA-256: a Ludex update whose bytes differ
writes a new file, points the console entry at it and prunes the old one, while
a second sync with the same bytes reuses the file. `{appDataDir}` survives app
updates. On Unix the folder is created `0755` and the PNG `0644`, so a Sunshine
systemd unit running as another account can read it. On Windows the file lives
under `%APPDATA%\cloud.cleeryy.ludex\sunshine\`, which the default LocalSystem
Sunshine service can read; publishing never asks for elevation just for the
logo. A failed image write is logged and the sync continues without
`image-path`, so Sunshine falls back to a blank tile. Per-game covers are
unchanged.

**One-time elevation (#182).** A denied write under `Program Files` makes
`sunshine_sync` reject with `SunshineError { needsElevation: true }`; the
settings panel then offers **Grant write access** next to the error. The
command takes no path: it re-runs the same detection as `sunshine_status`,
takes the parent of the detected `apps.json`, canonicalizes it (so `..` and
symlinks cannot escape) and refuses anything outside `Program Files`/
`Program Files (x86)`. When the folder is already writable it returns
`granted` without a prompt. Otherwise it starts one elevated
`icacls "<dir>" /grant "<DOMAIN\user>:(OI)(CI)M" /Q` through the shared
elevation module (#192, see below), maps exit code `1223` to `cancelled`, and
verifies that `apps.json` and the folder are writable before reporting
`granted`. A successful grant does not write `apps.json`: the panel retries the
publish once. Ludex never elevates itself, never touches the ACLs when the
config is already writable, and non-Windows platforms return an unsupported
error. This grants modify rights on the whole config folder, including
`sunshine.conf`.

**Shared one-shot elevation (#192).** `apps/desktop/src-tauri/src/elevate.rs`
is the only way Ludex asks for administrator rights. A request is the typed
`ElevationRequest { operation, arguments, reason }` where `operation` is a
closed enum — `grantPathAcl`, `runInstaller`, `installService`,
`installDriver`, `addFirewallRule`, `removeFirewallRule`, `writeConfigFile` —
so the webview can never name an executable or add a command. `plan()` validates
the reason (non-empty, ≤ 400 chars, no control characters) and every path:
absolute, free of `.`/`..`, canonicalized, and contained in the expected root
(`Program Files`/`Program Files (x86)` for ACLs, services, drivers and config
writes; Ludex's SHA-256-verified runtime download cache for installers). Config
writes are limited to `conf`/`json`/`ini`/`cfg`/`txt`/`xml`/`yaml`/`yml` files
of at most 2 KiB, so the operation can never replace an executable. The
command is then a fixed program plus an argument array (quoted per token, no
string interpolation) or a UTF-16LE `-EncodedCommand`. `run()` starts exactly
one hidden (`CREATE_NO_WINDOW`) PowerShell helper that issues
`Start-Process -Verb RunAs -PassThru` and waits at most 30 minutes for the
elevated child; the helper itself is not elevated. Exit code mapping:
`0` → `completed`, `1223` (`ERROR_CANCELLED`) → `cancelled`, `1460` (the
helper's timeout) → `failed`, anything else → `failed` with the first stderr
line. Only one prompt can be open at a time, nothing is persisted, Ludex is
never relaunched elevated, and non-Windows returns the typed `unsupported`
status. The elevated helper runs only the whitelisted binary: it never reads a
token, the user database or any Ludex file. Firewall changes only accept
`Ludex`-prefixed rule names, and the installer/config/ACL paths are re-checked
after canonicalization, so a symlink cannot redirect the operation. Reusable
helpers: `grant_path_acl`, `run_verified_installer` (#178, installer roots from
`runtime::install::elevation_roots`), `add_firewall_rule` /
`remove_firewall_rule` (#179), each logging `elevation.requested`,
`elevation.granted`, `elevation.cancelled` or `elevation.failed` with the
operation, target and elapsed milliseconds.

**Elevation confirmation UI (#192).** `ElevationConfirm`
(`apps/web/src/components/ui/elevation-confirm.tsx`) is the reusable dialog: it
names the operation (from the same whitelist), the exact target path or rule and
the reason, offers **Continue as administrator** and **Cancel**, and keeps the
error inside the dialog for a retry. Cancelling changes nothing and leaves the
manual instructions (for Sunshine: set a config folder the account can write
to) available. After `completed`, the caller retries the original action once.
The Sunshine publish error uses it through `lib/elevation.ts`.

**Console mode (#172).** `consoleMode` publishes a single managed entry instead
of the per-game list. Its command is the Ludex binary itself:

```json
{
  "name": "Ludex",
  "cmd": "\"C:\\Program Files\\Ludex\\ludex.exe\" --console",
  "working-dir": "C:\\Program Files\\Ludex",
  "detached": "true",
  "ludex": { "managed": true, "version": 1, "console": true, "serverId": "srv_3f2a1c4b" }
}
```

The marker has `console: true` and no `gameId`, so the existing marker rules
still apply: idempotent updates, another server's entry untouched, backups and
encoding preserved. The first console sync removes the active server's per-game
entries in the same write (reported as `removed`), never the user's own apps.
`consoleAppName` (default `Ludex`), `consoleFullscreen` (off publishes
`--windowed`) and `consoleExitShortcut` shape the entry and the in-console quit
chord. `consolePerGameApps` is the expert opt-out that keeps one app per game
next to the console; turning console mode back off removes the console entry on
the next sync. An AppImage publishes the real `APPIMAGE` path rather than the
temporary mount. The process started with `--console` writes no tray icon,
bypasses close-to-tray, opens Big Picture fullscreen and closes for real so
Moonlight sees the session end; `exit_console` is the same quit path from the
UI.

**Moonlight (#98, #151).** Installed Moonlight-qt on Windows keeps its Qt
`QSettings` in `HKCU\SOFTWARE\Moonlight Game Streaming Project`, so Ludex
reads that key read-only with `reg query` and maps `hosts\<n>\address`,
`customname`, `srvcert` and `pairstatus` to `MoonlightHost`; the registry is
never written and an absent key is not an error. Portable builds are read from
`Moonlight.ini` next to `Moonlight.exe` (then the current directory), and Linux
/ Flatpak keep `~/.config/Moonlight Game Streaming Project/Moonlight.conf` and
its Flatpak path. `.conf` parsing accepts `host\address`, `host/address` and
per-host sections; `srvcert`/`servercert` or `pairstatus` mark a host as
paired, and `manualaddress` wins over `address`, then local/remote. The source is
reported as `configSource`, and “not found”, “exists but unreadable” and
“configured but no host saved” are distinct messages. `moonlightHost` is a
manual name/IP fallback when no saved host is readable (saved hosts win).
`stream_game` resolves the app name from the Sunshine marker and runs
`moonlight stream <host> <app>` detached. A missing binary, an unreadable
config, a missing host or an unpaired host is an explicit error; macOS host
parsing is reported as unsupported (Moonlight uses a plist there) instead of
guessing.

**Servers (#24).** `servers` holds metadata only; tokens live in the OS
keychain (`secret-tool` on Linux, `security` on macOS) or, when no keychain is
available, in `{appDataDir}/secrets.db` (mode 0600) with a warning in the UI.
The active connection token still lives in `settings.json` (0600) because every
command reads it synchronously. The existing single-server install becomes the
first profile on launch; the legacy database is copied (not moved) to
`{appDataDir}/servers/<id>/index.db`, so each server has its own installed
games, sessions and install jobs. Switching is refused while a game or an
install is active. In the browser, profiles and per-server tokens live in
`localStorage` (`ludex.servers.v1`, `ludex.activeServer.v1`,
`ludex.token.<id>`), the library view and filters are namespaced per server, and
the existing token is migrated into the first profile. Removing a profile never
deletes its index or install folders.
### Emulator registry (#52)

Desktop-only JSON registry at `{appDataDir}/emulators.json`. Presets cover
RetroArch cores and standalone emulators; commands are user-edited and are
never bundled.

| Command | Args | Response |
|---|---|---|
| `get_rom_settings` | — | `{ registry: { emulators, defaults }, platforms }` |
| `save_rom_emulator` | `{ emulator }` | updated registry |
| `delete_rom_emulator` | `{ id }` | updated registry (built-ins are disabled, not removed) |
| `set_rom_default` | `{ platform, emulatorId \| null }` | updated registry |
| `validate_rom_command` | `{ command }` | `{ valid, error, program, args }` |
| `launch_rom_game` | `{ gameId, platform, romPath, emulatorId? }` | `{ sessionId, emulatorName, emulatorId }`; records a play session |
| `stop_rom_game` | `{ sessionId }` | stops the process tree (same session map as installed games) |

## Embedded server Rust API (used by the desktop app)

```rust
pub struct Config { /* env/CLI fields + builder setters */ }
impl Config {
    pub fn from_env() -> anyhow::Result<Self>;
    pub fn for_local(games_dir: PathBuf, data_dir: PathBuf, media_dir: PathBuf) -> Self;
}

pub struct ServerHandle {
    pub url: String,        // http://127.0.0.1:<port>
    pub token: String,      // JWT for the auto-provisioned local admin
    pub shutdown: tokio::sync::oneshot::Sender<()>,
}

pub async fn run(config: Config) -> anyhow::Result<()>;
pub async fn start(config: Config) -> anyhow::Result<ServerHandle>;
```

`start` binds, migrates, bootstraps the local admin when `config.local_mode`,
spawns the HTTP server, and returns once the listener is ready. Dropping/sending
on `shutdown` stops it gracefully.

## Stream install (ZIP, 7z and RAR)

Stream installs let the desktop install a remote archive without storing it:
files are written straight into the staging folder. There are two protocols.

**Sequential tar (compatibility).**
`GET /api/games/{id}/versions/{versionId}/stream` returns an uncompressed tar
stream of the archive entries. It is kept for older clients and manual use, but
the desktop no longer installs through it: a tar has no entry boundary the
client can checkpoint, so pausing or resuming it would restart from zero
(#203). ZIP, 7z and RAR (RAR4/RAR5) are supported; unsupported files return
415. Encrypted archives return 409 `archive_password_required` because the
stream route has no password parameter. `Content-Length` is set to the exact
tar size.

**Per-entry (resumable, ZIP only, #115).**
`GET …/stream/manifest` lists the ZIP central directory in order. Each entry has
a stable `index` (its central-directory position), a sanitized relative `path`,
uncompressed/compressed sizes, permission bits, CRC-32 and `isDir`.
`GET …/stream/entries/{index}` serves the raw entry with single-Range support:
stored entries seek directly to their data offset; DEFLATE/Zstd entries are
decompressed from the start and the offset is skipped. That walk is bounded: a
compressed entry past `MAX_COMPRESSED_RESUME_SKIP` (1 MiB, in
`crates/ludex-server/src/transfer/zip.rs`) is not answered with a `206` that
would stay silent for minutes. The server answers `409 entry_resume_restart`
immediately, with `X-Ludex-Entry-Resume: restart` and the usual error body
`{"error":{"code":"entry_resume_restart","message":"…"}}`. The client discards
that entry's `.part` file and re-requests the same URL with `?restart=1`, which
ignores any `Range` header and streams the entry from byte 0 as a `200` with
the full `Content-Length`; offsets grow from there. A second refusal for the
same entry fails, it never restarts a multi-gigabyte entry in a loop. Stored
entries never answer the signal and keep the direct-seek `206`. Directories
answer 404; out-of-range indexes answer 404 `entry_not_found`; unsatisfiable or
malformed ranges answer 416 with `Content-Range: bytes */<size>`. Path
validation is identical to the tar stream: absolute paths, `..`, drive letters,
NUL bytes and symlinks are rejected.

Every entry response, the tar stream and the extracted-cache file route carry
`Cache-Control: private, no-store, no-transform`, `X-Accel-Buffering: no` and
`Incremental: ?1` (RFC 10036), so a reverse proxy neither re-encodes the body
nor withholds the response head (#310). `no-store` means `?restart=1` and a
`Range` are never served from a cache.

The desktop persists the manifest and a completed-entry bitset in its SQLite
index. On retry, pause/resume or app restart it verifies the manifest
fingerprint (SHA-256 of the JSON), keeps completed files, resumes a partial
entry with `Range` and requests only missing entries. A different fingerprint
is an explicit restart: the stale staging folder is deleted and the job message
says the archive changed, instead of mixing old and new files. Cancel stops
between entries and keeps completed files when at least one exists. 7z/RAR
archives and servers without these endpoints fall back to the classic
resumable download *before* any data is written; no archive is stored for the
per-entry path.

**Connection drops, stalls and retries (#204).**
Every entry response is read with a stall timeout (45 s without a chunk). A
stalled body, a dropped connection, a proxy 502/504 or a short body is retried
for that entry only, with exponential backoff (0.5 s, 1 s, 2 s, 4 s; five
attempts), resuming at the exact `.part` byte with `Range`. A compressed entry
the server refuses to walk (`409 entry_resume_restart`) is restarted once: the
client drops that `.part`, logs the entry index, name and reason, and requests
`?restart=1` from byte 0. A second refusal fails the entry (the job stays
resumable) instead of looping. 401/403/404/415 are not retried. Each attempt
logs the entry index, path, bytes kept, elapsed time and error; a completed
entry logs its index, bytes and duration. When the whole job has received zero
bytes and every attempt fails at the transport level, the stream path is
declared unavailable and the job falls back once to the classic resumable
download (same job id, one history row). Otherwise the job fails with a
resumable error that names the entry and the kept offset, and Resume
continues from there.

**Reverse proxy.** `Caddyfile` for the stream endpoints:

```caddy
example.com {
    # Never pass the archive streams through `encode`: it withholds the
    # response head until the first body byte, which can be minutes away on a
    # compressed entry (#310). Keep this matcher even though the server sends
    # `Incremental: ?1` and `Cache-Control: no-transform`: Caddy only honours
    # those from 2.11.7 on, and other proxies need the same exclusion.
    @ludex_stream path /api/games/*/versions/*/stream/* /api/versions/*/files/*
    handle @ludex_stream {
        reverse_proxy 127.0.0.1:8080 {
            flush_interval -1
            transport http {
                read_timeout 0
                write_timeout 0
            }
        }
    }

    handle {
        encode zstd gzip
        reverse_proxy 127.0.0.1:8080
    }
}
```

`flush_interval -1` disables response buffering, and the zero read/write
timeouts stop Caddy from closing a long decompress-and-skip. The server also
sends `X-Accel-Buffering: no` and an exact `Content-Length` per entry; a
buffering proxy in front of a 20 GB archive otherwise turns a slow entry into a
502/504 that looks like a network drop.

Core API:

```rust
pub struct StreamEntry { pub index: usize, pub path: String, pub size: u64,
    pub compressed_size: u64, pub mode: u32, pub crc32: u32, pub is_dir: bool }
pub struct StreamManifest { pub format: String, pub entry_count: usize,
    pub total_bytes: u64, pub total_compressed_bytes: u64, pub entries: Vec<StreamEntry> }
pub fn zip_stream_manifest(path: &Path) -> Result<StreamManifest, ArchiveError>;
pub fn zip_entry_info(path: &Path, index: usize) -> Result<StreamEntry, ArchiveError>;
pub fn write_zip_entry_range<W: std::io::Write>(
    path: &Path, index: usize, offset: u64, length: Option<u64>, writer: &mut W,
) -> Result<u64, ArchiveError>;
pub fn zip_tar_size(path: &Path) -> Result<u64, ArchiveError>;
pub fn stream_zip_as_tar<W: std::io::Write>(
    path: &Path, writer: &mut W,
) -> Result<TarStreamReport, ArchiveError>;
pub fn archive_tar_size(path: &Path) -> Result<u64, ArchiveError>;
pub fn stream_archive_as_tar<W: std::io::Write>(
    path: &Path, writer: &mut W,
) -> Result<TarStreamReport, ArchiveError>;
pub struct TarStreamReport { pub files: u64, pub bytes: u64, pub tar_bytes: u64 }
```

Tar entries must use sanitized relative paths, reject traversal/symlinks/special
files, keep file modes when available, and never load a whole entry into memory.
The byte count returned by `archive_tar_size` comes from the same entry plan as
the stream writer, and the stream re-checks it before completing. RAR streaming
decompresses entries through libunrar into a private scratch file (libunrar can
only extract to a path), copied to the tar in 64 KiB chunks and deleted
immediately; the scratch directory never outlives the request.
Per-entry entries follow the same rules: sanitised relative paths, no links or
special files, file modes preserved and chunked copies.

## Server-side extracted cache + file manifest (#231/#241)

The prototype answers one question with a measurement: is it faster to extract
a large archive **once on the server** and fetch the files in parallel than to
download the archive and extract it on the client? Two deployments differ:

- **Self-hosted server**: opt-in. `LUDEX_EXTRACTED_CACHE` defaults to `0`, the
  classic download stays the fallback, and nothing is written while the feature
  is off.
- **Desktop local mode**: on by default (#241). The embedded server runs on the
  client's machine, so the file transport costs no extra network; the desktop
  setting `serverFileCache` (Settings → Downloads → Server file cache) turns it
  off, and `serverFileCacheBudgetGb` (default 50 GiB, clamped 1..=1000) bounds
  it. The value is passed to the embedded server's `Config` on start, so a
  change applies at the next local server start (restart Ludex or stop/start the
  local server). A remote server is never affected and keeps its own env opt-in.

The cache is keyed by the archive's full content SHA-256
(`game_versions.contentSha256`, #216) plus the extraction options key:

```text
{data_dir}/extracted/<archive_sha256>/
    manifest.json   # formatVersion, optionsKey, archiveSha256, generatedAt,
                    # totalBytes, fileCount, files[], directories[]
    meta.json       # versionId, bytes, files, createdAt, lastUsedAt
    files/          # extracted tree; manifest paths are relative to this root
```

Extraction runs into `.tmp-<sha256>-<uuid>/` and is published with a single
`rename`, so a reader never sees a half-written tree and a crash leaves only a
temporary directory that the startup scan removes. `archiveSha256` is the
server-trusted identity; the client never supplies a cache key.

| Method | Route | Notes |
|---|---|---|
| POST | `/api/admin/versions/{versionId}/extract` | administrator; starts or joins the extraction job → `ExtractStatus` (200). Dedupes by archive content, so concurrent polls never start a second extraction. `404 version_not_found`, `404 file_not_found` (missing archive), `409 content_hash_unavailable` when the version has no full hash yet (run `POST /api/integrity/content-hashes` first) |
| GET | `/api/versions/{versionId}/manifest?token=` | download ticket or Bearer; `200` `{ versionId, archiveSha256, status: "ready", generatedAt, totalBytes, fileCount, files: [{ path, size, sha256, mode, executable }], directories: [string] }`. `files` is sorted by `path`; `directories` lists only directories that hold no file. `409 extracted_cache_unavailable` when disabled or not extracted |
| GET | `/api/versions/{versionId}/files/{*path}?token=` | download ticket or Bearer; file bytes with exact `Content-Length`, single `Range` under a matching `If-Range` (`ETag` is the file SHA-256), `X-Ludex-File-Sha256`, `X-Ludex-Archive-Sha256`. `416 invalid_range` with `Content-Range: bytes */<size>`; `404 file_not_found` for an unknown path, `..`, an absolute path, a backslash or a symlink. Optional `jobId` / `X-Ludex-Job-Id` scopes the #217 concurrent cap (8 streams per job, 16 per address; the per-minute reconnect budgets do not apply because each file is one request, and the global rate limiter is the backstop) |
| GET | `/api/admin/extracted-cache` | administrator; `{ enabled, root, budgetBytes, usedBytes, entries: [{ sha256, versionId, bytes, files, createdAt, lastUsedAt }] }` |
| DELETE | `/api/admin/extracted-cache/{sha256}` | administrator; `204` when removed, `404 cache_entry_not_found`, `409 cache_entry_in_use` while a file is being served or the entry is being extracted |

`ExtractStatus`:

```ts
type ExtractState = "queued" | "extracting" | "ready" | "failed" | "unavailable";
interface ExtractStatus {
  versionId: number;
  archiveSha256: string;  // empty only when the cache is disabled and no hash is stored
  status: ExtractState;
  files: number;          // files delivered so far, then the final count
  bytes: number;
  error: string | null;   // "failed" detail; null otherwise
}
```

Rules the server enforces:

- **Caps.** At most 200 000 files, 128 GiB per file and 512 GiB extracted per
  entry. `verify_archive` rejects an oversized archive before extraction; the
  manifest walk re-checks what landed on disk and fails the entry otherwise.
- **Symlinks and special files are refused.** The extractor already rejects
  link entries; the manifest walk and the file route canonicalise every path
  and refuse anything that resolves outside `files/`, so a cache entry can
  never serve outside its own tree.
- **Eviction.** Least-recently-used by `lastUsedAt`, a TTL for entries unused
  for `LUDEX_EXTRACTED_CACHE_TTL_HOURS` (default 14 days) and the byte budget
  after every insertion. An entry held by a live response (lease/refcount),
  or with a running extraction, is never removed.
- **Lifecycle.** A failed extraction deletes its temp directory and keeps the
  failure reportable for 60 s; the next request retries. A restart rebuilds
  the index from `meta.json` + `manifest.json` and deletes leftovers. Deleting
  a version drops its entry unless another version still references the same
  digest.
- **Audit.** A successful extraction appends `version.extracted` with the
  version id, archive digest, file count, bytes and duration.

Configuration for a self-hosted server (see the configuration table below):
`LUDEX_EXTRACTED_CACHE=1`, `LUDEX_EXTRACTED_CACHE_DIR` (default
`{data_dir}/extracted`), `LUDEX_EXTRACTED_CACHE_BUDGET_BYTES` (default 200 GiB)
and `LUDEX_EXTRACTED_CACHE_TTL_HOURS` (default 336, `0` disables the TTL). The
embedded server ignores the environment and uses `Config::for_local` (cache on)
plus `Config::with_extracted_cache(enabled, budget)` from the desktop settings;
its directory is `{appData}/server/extracted` and its budget defaults to 50 GiB.

A disabled cache is a silent probe miss, never an install failure: the manifest
and file routes answer `409 extracted_cache_unavailable`, `file_manifest::prepare`
reports `NotReady` without polling, and the install continues on the stream or
classic archive with no prompt (#235).

The measurement procedure and the 1.5-2x gate live in
[PERFORMANCE.md](PERFORMANCE.md); the transport from the client's point of view
is in [DOWNLOADS.md](DOWNLOADS.md).

## Shared Rust core API

`ludex-core` exposes (server + desktop depend on it):

```rust
pub fn parse_filename(name: &str) -> ParsedName;
pub fn detect_format(path: &Path) -> io::Result<ArchiveFormat>;
pub fn verify_archive(path: &Path, password: Option<&str>) -> Result<ArchiveReport>;
pub fn extract_archive(path: &Path, dest: &Path, opts: &ExtractOptions,
                       progress: &mut dyn FnMut(ExtractProgress)) -> Result<ExtractReport>;
pub fn pick_executable(root: &Path, title: &str) -> Option<PathBuf>;
pub fn discover_executables(root: &Path, title: &str, max_depth: usize) -> Discovery;
pub fn slugify(s: &str) -> String;
```

`Discovery` is the read-only folder scan (#134): ranked `ExecutableCandidate`s
with depth/tier/score/size, the chosen executable (never an unrelated file among
several) and path-bearing notes for unreadable folders, broken links and depth
truncation. `discover_executables` follows junctions/symlinks with a visited set
and clamps `max_depth` to 4..=8.

Archive support: zip, rar (RAR4/RAR5), 7z. Extraction must be streaming, must
reject absolute paths and `..` entries, and must support a password list.

## OpenAPI document

`GET /api/openapi.json` is public and always enabled. It is generated from the
server's route table and `utoipa` DTO schemas; the contract test
(`crates/ludex-server/tests/openapi.rs`) fails when a route registration and the
document disagree. `GET /api/docs` renders a minimal explorer when
`LUDEX_OPENAPI_DOCS=true` (404 otherwise). See `docs/OPENAPI.md`.

## Sessions and revocation (#19)

Every password/OIDC login issues a JWT with a `jti` backed by an
`auth_sessions` row.

```ts
interface AuthSession {
  id: number;
  userAgent: string | null;
  ip: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string | null;
  current: boolean;
  device: string | null;             // readable label, e.g. "Firefox on Linux" (#166)
}
```

- `POST /api/auth/login` → `{ token, user, expiresAt }`. Failures return 401
  `invalid_credentials`; repeated failures return 429 `login_throttled` with a
  `Retry-After` header (per IP + username, exponential backoff, then lockout).
- `POST /api/auth/logout` revokes the current token (204). Using it afterwards
  returns 401 `session_revoked`.
- `GET /api/auth/sessions` lists the caller's sessions, newest first.
- `DELETE /api/auth/sessions/{id}` revokes one session (own, or any as admin).
- `POST /api/me/password` (alias of `/api/auth/change-password`) verifies the
  current password, updates the hash and revokes every other session of the
  account. The calling session stays valid.
- `DELETE /api/users/{id}/sessions` (admin) revokes every session of an
  account and invalidates all older tokens. Returns `{ "revoked": n }`.
- `DELETE /api/auth/sessions` revokes every **other** session of the caller and
  keeps the calling one alive. Returns `{ "revoked": n }`.

All 429 responses carry `Retry-After` (seconds). The error envelope is
unchanged.

## Invitations, TOTP and account security (#166)

### Invitations

Administrators create links; the token is returned exactly once and only its
SHA-256 hash is stored.

| Method | Route | Notes |
|---|---|---|
| GET | `/api/invitations` | admin; metadata only, never the token |
| POST | `/api/invitations` | admin; `{ role?, email?, note?, expiresInDays?, maxUses? }` → 201 `{ invitation, token, path }` |
| DELETE | `/api/invitations/{id}` | admin; revokes immediately (204) |
| GET | `/api/invitations/{token}` | public preview for `#/register?invite=…` (same path segment as `DELETE`; the server reads it as the token) |
| POST | `/api/invitations/{token}/accept` | public; `{ username, password }` → 201 `{ token, user }` (path segment is the token) |

```ts
interface Invitation {
  id: number; role: Role; email: string | null; note: string | null;
  createdBy: number | null; createdByUsername: string | null;
  createdAt: string; expiresAt: string;
  maxUses: number; uses: number; lastUsedAt: string | null;
  revokedAt: string | null;
  status: "pending" | "used" | "expired" | "revoked";
  path: string;                      // "/register"; append ?invite=<token>
}
```

- `expiresInDays` 1..=90 (default 7), `maxUses` 1..=100 (default 1), `note` at
  most 500 characters. Invalid values answer `invalid_expiry`,
  `invalid_max_uses`, `invalid_note` or `invalid_email`.
- Redemption is atomic: `UPDATE … WHERE uses < max_uses AND revoked_at IS NULL
  AND expires_at > ?` is the single-use guarantee, even under concurrent
  requests. The account inherits the invited role and email and is signed in by
  the response.
- Dead links answer **410** with `invitation_used`, `invitation_expired`,
  `invitation_revoked` or `invitation_unavailable`; an unknown token is 404
  `invitation_not_found`. Redemption is limited per address
  (`LUDEX_INVITATION_ATTEMPT_LIMIT`, 30 per ten minutes by default) and answers
  `429 invitation_rate_limited` with `Retry-After`.
- Audited as `invitation.created`, `invitation.redeemed` (username, role, uses)
  and `invitation.revoked`. The token, the password hash and the password never
  reach the audit trail.

### TOTP second factor

`POST /api/auth/login` stops at a challenge when the account has a confirmed
TOTP secret: it returns **no token and no user**, only a hashed, single-use
`challengeToken` valid for five minutes. `POST /api/auth/login/mfa` accepts a
six-digit code (RFC 6238, SHA-1, 30 s, ±1 step) or a recovery code.

- Enrolment: `POST /api/auth/mfa/totp/enroll` returns the base32 secret and the
  `otpauth://` URI once; `POST /api/auth/mfa/totp/activate { code }` confirms
  and returns ten recovery codes, each `XXXXX-XXXXX` and single use.
- Accepted TOTP time steps are stored (`user_mfa.last_used_step`), so a code
  cannot be replayed inside its 30-second window. Five wrong codes burn the
  challenge (`429 mfa_attempts_exceeded`); a used challenge is
  `401 challenge_used`.
- Recovery codes are stored as SHA-256 hashes and consumed atomically;
  `POST /api/auth/mfa/recovery-codes { password }` replaces the set.
- Disabling requires the account password and revokes every other session.
- Audited as `mfa.enrollment_started`, `mfa.enabled`, `mfa.disabled`,
  `mfa.recovery_codes_rotated` and `login.challenge`. Secrets, codes and
  challenge tokens never appear in an event.
- The factor guards the **local password** path. OIDC sign-ins (web exchange
  and desktop handoff) are authenticated by the identity provider and are not
  challenged for a local TOTP code; enable MFA at the provider for those
  accounts. Disabling an account still blocks both paths immediately.

### Sessions and forced resets

`AuthSession` gained `device`, a readable label derived from the `User-Agent`
("Chrome on macOS", "Ludex app on Windows"). The raw header stays in
`userAgent`.

`POST /api/users/{id}/reset-password` (admin) `{ password?, requireChange? }`:

- without `password` the server generates a 32-character temporary password and
  returns it once (`password` is `null` when the administrator chose it);
- always revokes every session of the account (`{ revoked }`);
- sets `users.must_change_password`, surfaced as `mustChangePassword` on the
  account; the next successful password change clears it;
- refuses accounts owned by the identity provider (`409 managed_by_idp`).

### Client behaviour

Any client that signs in with a password (web, desktop, scripts) must treat
`mfaRequired: true` as "ask for a code", not as an error: the response has no
`token`. Submit the challenge to `POST /api/auth/login/mfa` and only then store
the returned token. The desktop login dialog handles this in a follow-up; until
then a 2FA-protected account signs in through the web and the desktop handoff
(#157) or an API key.

### Not implemented: WebAuthn/passkeys

Passkeys are **not** shipped in this release. A WebAuthn implementation needs a
CBOR/COSE verifier and an attestation policy; relying on a hand-rolled parser
would be worse than no passkey support. TOTP plus recovery codes are the
supported second factor. The API reserves the `methods` array in `MfaStatus` so
a `webauthn` entry can be added without a breaking change. See `SECURITY.md`.

## Resumable archive and ROM uploads (#21, #393)

Admin/editor only. Chunks live under `{data}/uploads/{id}`; the response shape
is:

```ts
interface UploadSession {
  id: string; fileName: string; size: number; sha256: string | null;
  chunkSize: number; totalParts: number; receivedBytes: number;
  receivedParts: number[]; kind: "game" | "rom"; rootId: number | null;
  status: "open" | "complete" | "failed";
  createdAt: string; updatedAt: string;
  gameId: number | null; versionId: number | null; error: string | null;
}
```

- `GET /api/uploads/rom-roots` lists the enabled, online ROM roots an editor may
  target: `[{ id, label }]`. Empty means the Upload screen offers no ROM mode.
- `POST /api/uploads` with `{ fileName, size, sha256?, kind?, rootId? }` → 201.
  `kind` defaults to `game`. For `game`, `fileName` must end in `.zip`, `.rar`
  or `.7z`. For `rom`, `fileName` must be a supported ROM extension
  (`ludex_core::rom::PLATFORMS`) that is not an archive (`.zip` stays an
  archive), and `rootId` must name an enabled, online `library_roots` row with
  `kind = rom` whose path is writable. Errors: 400 `invalid_kind` (unknown mode
  or a non-ROM root), `invalid_extension` (ROM/game mismatch), `invalid_root`
  (missing, disabled, offline or read-only root), `invalid_file_name`,
  `invalid_size`, `upload_too_large`, `invalid_sha256`. `size` is bounded by
  `LUDEX_UPLOAD_MAX_BYTES`; `sha256` is optional, lowercase hex, verified at
  completion.
- `PUT /api/uploads/{id}/parts/{n}` carries the raw chunk as the request body
  (`application/octet-stream`). The exact expected length is
  `min(chunkSize, size - n*chunkSize)`. Re-sending an identical chunk is
  idempotent and returns 200.
- `GET /api/uploads/{id}` reports progress for resume-after-reload, including
  the session `kind` and `rootId`.
- `POST /api/uploads/{id}/complete` assembles the parts and verifies
  size/SHA-256. A `game` upload is written into the ingest library root and
  indexed as before. A `rom` upload keeps its sanitised name at the top of the
  selected ROM root (collision suffix `Name (2).z64`), is indexed as one
  `kind = "rom"` game/version with the extension-detected platform, receives
  the verified SHA-256 in `content_sha256`, and records its `rom_identities`
  row with the same header helper the scanner uses; a `.nup` records its
  `nup_identities` row instead (its `nupIdentity` appears on `GameDetail`).
  Both return `{ id, gameId, versionId, fileName, size, sha256, romIdentity }`
  where `romIdentity` is the public `RomIdentityInfo` for a cartridge ROM
  (null for archives, an unrecognised header or a `.nup`). Calling it again on
  a completed upload is idempotent. Errors: 400 `upload_incomplete` /
  `invalid_part_size`, 422
  `size_mismatch` / `hash_mismatch`, 409 `root_unavailable` when a ROM root was
  deleted or changed to `game` after the session started.
- `DELETE /api/uploads/{id}` abandons the upload and removes its chunks.
- An `{id}` that is not a single path component (separator, `.`, `..`, control
  character) is `404 upload_not_found`; a stored archive name that cannot be
  confined to the library root is `400 invalid_path`. Neither touches the
  filesystem (#266).
- Unfinished uploads older than `LUDEX_UPLOAD_TTL_HOURS` (default 24 h) are
  removed lazily on the next initiate and by an hourly worker.

## Devices (#184)

The desktop registers itself once with a stable, locally generated client id
(random UUID stored in `settings.json`, never a hardware fingerprint) and
heartbeats every 25 s while it is signed in — including when the window is
hidden to the tray. The phone lists these devices to answer "which of my PCs is
online?" and to target a remote install at one of them. Routes require the normal
account session or API key; `clientId` is a routing key, never a credential.

- `POST /api/devices/heartbeat` with
  `{ clientId, name?, platform?, appVersion?, capabilities? }` registers or
  refreshes the caller's device. `capabilities` is
  `{ installedGameIds?: number[], installedCount?: number|null,
  freeDiskBytes?: number|null, streamingAvailable?: boolean }`; counts are
  clamped and at most 500 game ids are kept. The endpoint always returns `200`
  with the device row; a first registration is audited once as
  `device.registered`. Heartbeats are limited to 30 per account per minute
  (`429 rate_limited`). A revoked device gets `403 device_revoked`.
- `GET /api/devices` lists the caller's active devices, newest heartbeat first:
  `{ id, name, platform, appVersion, online, lastSeenAt, installedCount,
  freeDiskBytes, streamingAvailable, capabilities, createdAt, revokedAt }`.
  `online` means `lastSeenAt` is less than 60 s old. Revoked devices are hidden.
- `DELETE /api/devices/{id}` revokes a device (`204`). The row is kept so the
  same client id cannot silently re-register; the device can no longer
  heartbeat or claim a remote install, and queued installs targeted at it are
  failed with a clear message. Audited as `device.revoked`.
- A device from another account is always `404 device_not_found`, never listed
  and never usable as a target. No token is stored or returned by this API.

## Remote installs (#167)

The mobile companion queues an install on the server; a desktop signed into the
same account claims it. V1 uses the normal account session on both devices (no
pairing code yet) — see `docs/REMOTE-ACCESS.md` for the transport and OpenTunnel
warnings. Routes require `Authorization: Bearer <jwt|ldx_...>`:

- `GET /api/remote-installs?status=queued,claimed&limit=100` lists the caller's
  requests, newest first. `status` accepts a comma-separated list; `limit` is
  clamped to 1–200. `deviceId=<registry id>` additionally hides requests
  targeted at another PC (untargeted requests stay visible to every desktop).
- `GET /api/remote-installs/{id}` reads one request owned by the caller (404
  otherwise, including other accounts).
- `POST /api/remote-installs` with `{ gameId, versionId?, device?, targetDeviceId? }`
  queues an install. Needs the `write` capability (a read-only API key gets
  `403 insufficient_scope`). The game must exist and be within the account's
  age limit (404 `game_not_found`); `versionId` must belong to the game and not
  be missing (400 `invalid_version`); omitted, the newest available version is
  used (404 `version_not_found` if none).
  - `targetDeviceId` optionally pins the request to one registered PC. Only that
    device may claim it; another PC gets `409 wrong_device`, and the desktop's
    `?deviceId=` listing hides it. Omit it for the backward-compatible
    account-wide queue that any signed-in desktop may claim. An unknown or
    foreign target is `404 device_not_found`; a revoked one is `400 device_revoked`.
  - **Idempotent per account and game**: a second request returns `200` with the
    existing row, including its progress; a `failed`/`cancelled` row is reset to
    `queued` (`version` and `device` refreshed) and also returns `200`. A new
    row returns `201`.
  - Queueing is limited to 20 requests per account per rolling 60 s
    (`429 rate_limited`, in-memory, resets on restart).
  - Audited as `remote_install.requested` with game/version/device metadata.
- `POST /api/remote-installs/{id}/status` with
  `{ status, progress?, message?, clientId? }` is the desktop's progress report.
  `clientId` is the stable local device id; it is required to claim a targeted
  request (the server resolves it to the registered device, `409 wrong_device`
  otherwise) and optional for the account-wide queue, where a revoked device is
  rejected with `403 device_revoked`. Allowed transitions: `queued → claimed|cancelled`,
  `claimed → downloading|failed|cancelled`,
  `downloading → ready|failed|cancelled`; repeating the current status is a
  no-op so progress patches are idempotent (409 `invalid_transition` otherwise).
  `progress` is clamped to 0–100 and defaults to 100 on `ready`. Claim/terminal
  transitions are audited as `remote_install.updated` with the target and
  claiming device ids.
- `DELETE /api/remote-installs/{id}` cancels an active request (it stays as
  `cancelled` history) or deletes a finished row (204). Audited as
  `remote_install.cancelled`.

```ts
type RemoteInstallStatus =
  | "queued" | "claimed" | "downloading" | "ready" | "failed" | "cancelled";

interface RemoteInstall {
  id: string;
  gameId: number; gameTitle: string; coverUrl: string | null;
  versionId: number | null; version: string | null; sizeBytes: number | null;
  device: string | null;
  /** PC the phone targeted, or `null` for the account-wide queue (#184). */
  targetDeviceId: string | null;
  /** Display name of the target PC, resolved by the server. */
  targetDeviceName: string | null;
  /** PC that actually claimed the request, when known. */
  claimedByDeviceId: string | null;
  status: RemoteInstallStatus;
  progress: number;                 // 0-100
  message: string | null;
  requestedAt: string; updatedAt: string;
  claimedAt: string | null; completedAt: string | null;
}
```

Desktop pickup (v1): heartbeat this PC, poll `?status=queued&deviceId=<id>`,
claim (with `clientId`), install through the existing download endpoint, then
report progress. The mobile UI renders `queued`, `claimed` and `downloading` as
"in progress" and shows "ready" once the desktop finishes. A queued request
targeted at an offline PC says "will start when <PC> is online"; a queued
request untouched for two minutes is labelled "PC offline".

## Configuration for the new features

| Variable | Default | Purpose |
| --- | --- | --- |
| `LUDEX_JWT_TTL_MINUTES` | `10080` (7 days) | Session token lifetime; sessions also expire server-side |
| `LUDEX_RATE_LIMIT_RPS` | `100` (`0` disables) | Global requests/second per client IP |
| `LUDEX_RATE_LIMIT_BURST` | `300` | Global burst per client IP |
| `LUDEX_DIAGNOSTICS_RATE_LIMIT` | `10` (`0` disables) | Anonymous diagnostics reports accepted per client IP per hour (#171) |
| `LUDEX_LOGIN_MAX_ATTEMPTS` | `5` (`0` disables) | Failed logins before lockout |
| `LUDEX_LOGIN_LOCKOUT_SECONDS` | `900` | Lockout duration |
| `LUDEX_LOGIN_BACKOFF_MS` | `500` | Base exponential backoff from the third failure |
| `LUDEX_UPLOAD_CHUNK_BYTES` | `16777216` | Chunk size returned by `POST /api/uploads` (capped at 64 MiB) |
| `LUDEX_UPLOAD_MAX_BYTES` | `107374182400` | Largest accepted archive upload |
| `LUDEX_MIN_FREE_BYTES` | unset | Overrides every root's free-space floor (#290); `0` disables the server-side floor. The embedded local server uses `0` |
| `LUDEX_UPLOAD_TTL_HOURS` | `24` | Stale upload cleanup age |
| `LUDEX_DESKTOP_HANDOFF_TTL_SECONDS` | `120` (30–600) | Lifetime of a pending desktop web handoff (#157) |
| `LUDEX_DESKTOP_RELEASES_API` | `https://api.github.com/repos/cleeryy/ludex/releases/latest` | GitHub-compatible releases endpoint polled by the public download page (#164); no token |
| `LUDEX_DESKTOP_RELEASES_PAGE` | `https://github.com/cleeryy/ludex/releases` | Releases page used as the offline fallback link (#164) |
| `LUDEX_DESKTOP_DOWNLOAD_BASE_URL` | unset | Flat mirror replacing asset URLs (`{base}/{fileName}`), e.g. an internal artifact proxy (#164) |
| `LUDEX_DESKTOP_DOWNLOAD_TTL_SECONDS` | `600` (10–86400) | In-process cache for release metadata (#164) |
| `LUDEX_DESKTOP_DOWNLOAD_TIMEOUT_SECONDS` | `5` (1–30) | Upstream timeout for release metadata and checksums (#164) |
| `LUDEX_HEALTH_INTERVAL_HOURS` | `24` (`0` disables) | Scheduled Library Health Center reports (#165) |
| `LUDEX_OPENAPI_DOCS` | `false` | Serve `/api/docs` |
| `LUDEX_EXTRACTED_CACHE` | `0` | Server-side extracted cache + file manifest (#231). The desktop's embedded local server enables it through `serverFileCache` instead (#241) |
| `LUDEX_EXTRACTED_CACHE_DIR` | `{data_dir}/extracted` | Cache root; one directory per archive SHA-256 |
| `LUDEX_EXTRACTED_CACHE_BUDGET_BYTES` | `214748364800` (200 GiB) | Byte budget of the extracted cache |
| `LUDEX_EXTRACTED_CACHE_TTL_HOURS` | `336` (14 days) | Evict an entry unused for that long; `0` disables the TTL |

## Achievements (#117, #118)

Definitions are per game; `gameId: null` marks a global achievement. Unlocks
are per account and immutable (the first timestamp wins). Hidden definitions
are masked to `{ name: "Hidden achievement", description: null, iconUrl: null }`
until the requested account unlocks them. A showcase is only visible when the
target account enabled `publicProfile`; otherwise `GET
/api/users/{id}/achievements` returns 404 `profile_not_found`.

```ts
type AchievementProvider = "manual" | "game_files" | "gog_galaxy_api" | "gog_galaxy_sqlite";

interface Achievement {
  id: number; gameId: number | null; gameTitle: string | null; coverUrl: string | null;
  key: string; name: string; description: string | null; iconUrl: string | null;
  points: number; hidden: boolean; provider: AchievementProvider;
  unlocked: boolean; unlockedAt: string | null;
  progress: number;              // 0..1
  unlockPercentage: number;      // 0..100, share of activated accounts
  source: string | null;         // where the unlock came from when unlocked
}

interface GameAchievements {
  gameId: number; total: number; unlocked: number;
  points: number; unlockedPoints: number;
  completion: number;            // 0..100, one decimal
  achievements: Achievement[];
  lastScan: { scannedAt: string; providers: string[]; found: number; unlocked: number } | null;
}

interface UserAchievements {
  user: { id: number; username: string; displayName: string | null; publicProfile: boolean };
  unlocked: number; unlockedPoints: number; games: number;
  achievements: Achievement[];   // newest unlock first
}

interface AchievementScanReport {
  gameId: number; userId: number; scannedAt: string;
  found: number; unlocked: number;
  providers: { provider: string; status: "ok" | "skipped" | "error"; found: number; unlocked: number; message: string | null }[];
  warnings: string[];
}
```

| Method | Route | Auth | Notes |
|---|---|---|---|
| GET | `/api/games/{id}/achievements` | read | `GameAchievements`; 404 `game_not_found` |
| GET | `/api/me/achievements` | read | `UserAchievements` for the caller |
| GET | `/api/users/{id}/achievements` | read | Public showcase; 404 `profile_not_found` when private |
| POST | `/api/games/{id}/achievements` | admin | `{ key, name, description?, iconPath?, points?, hidden? }` → 201 `{ gameId, key }`; 409 `achievement_exists` |
| PATCH | `/api/games/{id}/achievements/{key}` | admin | partial `{ name?, description?, iconPath?, points?, hidden? }` → `{ gameId, key }`; 404 `achievement_not_found` |
| DELETE | `/api/games/{id}/achievements/{key}` | admin | 204, cascades unlocks |
| POST | `/api/games/{id}/achievements/{key}/unlock` | write | `{ userId?, source? }` → `{ unlocked: boolean, achievement }`; `unlocked` is false on a repeat; `userId` for another account is admin-only |
| POST | `/api/games/{id}/achievements/scan` | write | `{ installPath?, appId?, providers? }` → `AchievementScanReport`; 400 `invalid_install_path` / `unknown_provider`, 403 `path_not_allowed` |

Scans are idempotent and server-side: `installPath` must live under
`LUDEX_ACHIEVEMENT_SCAN_ROOTS` (default: the library roots). New unlocks emit
`achievement.unlocked` to the audit log and webhooks. See
`docs/ACHIEVEMENTS.md` for the provider formats and environment variables.

Environment: `LUDEX_ACHIEVEMENT_SCAN_INTERVAL_HOURS` (0 = off),
`LUDEX_ACHIEVEMENT_PROVIDERS`, `LUDEX_ACHIEVEMENT_SCAN_ROOTS`,
`LUDEX_ACHIEVEMENT_LOCAL_API_URLS`, `LUDEX_ACHIEVEMENT_GALAXY_DB`,
`LUDEX_ACHIEVEMENT_ALLOW_REMOTE_APIS`.



## Controller profiles (#51)

Profiles are stored per account so a player finds the same deadzone, mapping
and vibration preference on every device. `gameId: null` is the account-wide
profile; any game id is an override. The document is validated by
`ludex_core::gamepad` before it reaches SQLite.

```ts
type ControllerAction =
  | "left" | "right" | "up" | "down" | "confirm" | "back"
  | "menu" | "downloads" | "prevTab" | "nextTab";

interface ControllerProfile {
  name: string;                 // 1-64 characters
  deadzone: number;             // 0..0.95, radial
  sensitivity: number;          // 0.1..3
  curve: number;                // 0.5..4 (1 = linear)
  invertX: boolean;
  invertY: boolean;
  triggerThreshold: number;     // 0..1, applied to buttons 6/7
  vibration: boolean;
  /** `buttonN` (0..31), `axisN-` / `axisN+` (0..7) → action. */
  mappings: Record<string, ControllerAction>;
}

interface ControllerProfileEntry {
  gameId: number | null; gameTitle: string | null;
  profile: ControllerProfile; updatedAt: string;
}

interface ControllerProfilesResponse {
  global: ControllerProfileEntry | null;
  games: ControllerProfileEntry[];
  presets: { id: "xbox" | "dualsense" | "steamdeck" | "generic"; label: string; profile: ControllerProfile }[];
}
```

| Method | Route | Notes |
|---|---|---|
| GET | `/api/controller-profiles` | current account + presets |
| PUT | `/api/controller-profiles` | body `{ gameId?: number \| null, profile }`; upserts the scope; returns the entry |
| DELETE | `/api/controller-profiles/{gameId}` | `0` deletes the account profile; 204 |

Resolution is `game ?? global ?? xbox preset`. The web client applies it in
`useGamepad`; the editor supports live pad detection, per-input remapping,
JSON import/export and reset.

### Gamepad navigation diagnostics (#137)

`useGamepad` polls only while its screen is mounted and the window is visible,
re-scans on focus and on `gamepadconnected` / `gamepaddisconnected`, and reads
the pad that last produced input (sticky while it stays connected).
Open Library (or Big Picture) with `?gamepadDebug=1` in the route query — after
the hash works too, e.g. `#/library?gamepadDebug=1` — to show an overlay with
the pad id/index/mapping, raw axes and pressed buttons, the resolved profile
and the last action, and to enable `[gamepad]` lines in `console.debug`. The
overlay is absent unless the flag is present. While a modal dialog is open the
gamepad cannot move focus behind it; B dismisses it (the same path as Escape),
and focus returns to the gamepad target afterwards.

Status: the target is Windows/WebView2 with the standard mapping; a pad that
only reports itself after its first button press is expected and handled by the
poll loop. A physical Xbox and DualSense pass on Windows is still required
before calling this verified. Linux and Steam Deck are **not** verified: Steam
Input may hide the physical pad or present a virtual Xbox pad, and the browser
Gamepad API is only available on secure origins (`tauri://localhost` and
localhost included). Use the debug overlay there to confirm the axes/buttons
before changing a profile.

### Console layouts (#141, #267, #268)

`/console/*` renders one of three compositions — `shelf` (Stage, default),
`grid` (Wall) and `compact` (List) — from a single navigation model.
`/bigpicture` is a one-release redirect to `/console`, kept for old links, the
Sunshine shortcut and `overlay_show_big_picture`. The retired six-layout
registry (Dock, Spotlight, Hero, ...) is gone; a stored retired value migrates
to Stage instead of resetting the choice.

Directions are resolved per composition by a pure table: the rail (`shelf`)
walks left/right and changes shelf with up/down; `grid` walks left/right and
steps a row with up/down, using the same column count as its CSS grid;
`compact` walks the list with up/down and changes shelf with left/right.
A/Enter, B/Escape, Y/downloads, X/search and LB/RB mean the same thing in all
three.

The composition is a **device** preference, not an account setting: it is
stored in `localStorage` under `ludex.bigPicture.layout` (scoped per server
through `scopedStorageKey`, like `ludex.libraryView`) and shared by a module
store. There is no layout picker: the toggle is a Settings row in the Console
appearance panel, and it applies to a running screen without a reload.
Unknown or missing values fall back to `shelf`. Switching compositions
preserves the selected game and shelf; the ring is restored to that game.

The `console_v2` device flag (`ludex.console.shell`, default off) decides
whether `/` opens the Console or the desktop home. A `/console` deep link and
native Console mode (`ludex --console`) always enter the Console.

### Console controller-first operation (#138)

`/console` is operable with a controller alone. Input is routed by
`components/big-picture/input.ts` as a pure action → command table shared by the
keyboard and the pad, so the two can never drift:

| Input | Library | Overlay open |
|---|---|---|
| D-pad / left stick | `left/right/up/down` (per `stepForLayout`) | move the overlay highlight |
| A / Cross | activate (play, install, download) | select |
| B / Circle | open the exit confirmation | close the overlay |
| X / Square | search keyboard | — |
| Y / Triangle | download queue | — |
| LB/RB (L1/R1) | previous/next shelf | — |
| LT/RT (L2/R2) | previous/next page (`pageStepForLayout`) | — |
| Start/Options, Guide | quick actions menu | close the overlay |

LB and LT both produce the logical `prevTab` action, and Start and X both
produce `menu`: Big Picture reads the physical source (`ActionSource` in
`lib/gamepad-core.ts`) to split them, so a remapped button still fires the
logical action. `withBigPictureDefaults` only adds the inputs a stored profile
leaves unmapped — Start (9) and Guide (16/17) → `menu`, LT/RT (6/7) →
`prevTab`/`nextTab` — and never overrides a remap, which is why switching
profiles cannot break navigation.

The hint strip (`components/big-picture/parts.tsx`) is generated from the same
context registry (`hintsFor` in `components/big-picture/controller.ts`):
library, quick switcher, menu, exit confirmation, controller profiles, download
queue and search each advertise their own actions, and the labels follow the pad
family detected from the Gamepad id (Xbox, DualSense, Steam Deck, generic).
Without a pad the same list is expressed as keys, so keyboard/mouse parity is
explicit rather than implied.

Overlays are non-modal panels (`role="group"`, never `aria-modal`) so the
gamepad keeps driving them; Escape/B closes them, there is no focus trap, and
the queue overlay only reads `state/downloads` — installs keep running behind
it. The controller overlay lists the automatic resolution, the saved account
profile, per-game overrides and the four built-in presets; the choice is a
device preference stored in `localStorage` under
`ludex.bigPicture.controller` (scoped per server, JSON
`{ profileId, haptics }`, `profileId: null` = automatic). The screen hands the
selected profile straight to `useGamepad`, so deadzone, curve, sensitivity,
inversion, trigger threshold and remapping apply on the next press without
leaving Big Picture. The active profile and pad family are shown in the header
and in the footer indicator.

Couch search (`components/big-picture/search.ts` + `search-overlay.tsx`) is a
real text input plus an on-screen QWERTY and one result row per match inside
one focus grid, so the d-pad reaches both. The query is debounced
(`SEARCH_DEBOUNCE_MS = 140`), matching is accent/case insensitive over title,
genres and release year, and selecting a result resolves its shelf slot and
moves the ring to that card. An empty query suggests recently played titles.

Haptics are optional: `hapticPattern` in `lib/gamepad-core.ts` gives focus moves
a light tick and confirm/back a stronger pulse; `useGamepad` plays it through
`vibrationActuator.playEffect("dual-rumble", …)` only when the profile's
`vibration` flag, the Big Picture haptics preference and a supporting pad are all
present — otherwise it is a silent no-op. The haptics switch lives in the
controller overlay. Focus, overlay and card rings use the `data-gamepad-focus`
attribute, so the TV-sized `--focus` ring stays visible for non-keyboard input.

## Emulators and ROMs (#52)

A library root has `kind: "game" | "rom"`. ROM roots index emulator ROMs
(`nes`, `sfc`, `gba`, `n64`, `cue`, `chd`, `iso`, `gdi`, `wbfs`, `nsp`, …),
group region/revision variants, attach a `platform`, read an optional local
`gamelist.xml` and never compute PC-game metadata for the entry.

```ts
interface Emulator {
  id: number; name: string; command: string; platforms: string[];
  enabled: boolean; createdAt: string; updatedAt: string;
}

interface PlatformInfo {
  id: string; label: string; extensions: string[];
  retroarchCore: string | null; gameCount: number;
}

interface EmulatorLaunch {
  gameId: number; platform: string; emulatorId: number; emulatorName: string;
  program: string; args: string[]; romPath: string; // server-side path
}
```

| Method | Route | Notes |
|---|---|---|
| GET | `/api/platforms` | platform catalog with ROM counts |
| GET | `/api/emulators` | configured emulators |
| POST | `/api/emulators` | admin; body `{ name, command, platforms[], enabled? }` |
| PATCH | `/api/emulators/{id}` | admin; partial update |
| DELETE | `/api/emulators/{id}` | admin; 204 |
| POST | `/api/emulators/validate` | admin; body `{ command }` → `{ valid, error, program, args }`; never executes |
| GET | `/api/emulators/defaults` | `[{ platform, emulatorId }]` |
| PUT | `/api/emulators/defaults` | admin; body `{ defaults: [{ platform, emulatorId \| null }] }` |
| PUT | `/api/games/{id}/emulator` | editor; body `{ emulatorId: number \| null }`; 204 |
| POST | `/api/games/{id}/launch-command` | resolve the per-game emulator and substitute `%ROM%`; 404 `emulator_not_configured`, 422 `not_a_rom` |

Commands are tokenised into `program` + `args` and spawned without a shell:
`%ROM%` is required, `%ROM_DIR%`, `%ROM_NAME%` and `%ROM_STEM%` are optional,
quotes are preserved, and `;`, `|`, `&&`, `$(`, backticks, `>` and `<` are
rejected instead of interpreted. No emulator binary is bundled.

## App update notifications (#213)

A new build is announced without ever starting a check, a download or an
install; the badge and `/updates` stay the source of truth.

- **In-app.** `update://available` raises one persistent notice per version
  (bottom-end card, same slot as the badge, which it replaces while visible):
  title `Ludex {version} is available`, body `You are on {current} · {size}`
  (`sizeBytes` from `UpdateStatus.available`, omitted when GitHub does not
  answer the HEAD probe), actions **Open update center** / **Later** /
  **Skip this version**. `localStorage` key `ludex.update.notice` holds
  `{ version, state: "shown" | "later", until }`: a shown version never
  re-raises, **Later** waits for the same 24 h window as the launch prompt
  and then re-raises, a newer version is a new notice. Closing the card marks
  it read, which never skips the version. Skipping stays the backend
  `skippedUpdateVersion`, so `notify: false` silences the notice, badge and
  launch prompt until a newer version. On `/updates`, `/setup`, `/login` and
  Console no card is drawn — the Console keeps the per-version notice on its
  own notice surface (never a desktop toast), once per version.
- **While the app stays open.** A six-hour loop re-runs the throttled startup
  check (still at most one network check per 24 h and never when "check at
  startup" is off), so a window left open for days raises the same
  `update://available` event instead of waiting for a relaunch.
- **OS (desktop only).** `notify_update_available` uses
  `tauri-plugin-notification` (Windows toast, macOS Notification Center, Linux
  libnotify). The web view asks only when the account preference is
  `app-and-os` and the notice is due; the command re-checks the window and the
  session, so a focused, restored window (in-app card already visible), a
  running game (overlay/badge instead) or the `--console` Sunshine shell
  (in-shell toast) never gets a popup. `notifiedUpdateVersion` in
  `settings.json` dedupes across checks, relaunches and windows; clearing the
  skip resets it. No action buttons are registered: a click on the banner
  focuses Ludex and emits `ui://navigate` with `/updates`, which works on every
  platform. macOS needs the one-time system permission; a denial is silent.
  `tauri-plugin-notification` is part of the desktop dependency set and the
  capability list grants `notification:allow-notify` only.
- **Installed.** After `update://installed` (Linux/macOS, restart pending) the
  same background rule raises `Ludex {version} is installed` /
  `Restart Ludex to use it.`; the click opens the update center where the
  restart action lives. In-app, the existing success toast stays.
- **Preference.** Account-scoped `updates.notifications` (`app-and-os`
  default, `app`, `off`) lives in the preference document and is mirrored to
  `settings.json.accountUpdateNotifications`, so a startup check that finds a
  build while the window is in the tray knows whether to raise a banner. It
  never hides the badge or the update center. The existing notification
  preferences have no quiet-hours window, so none is applied here.
- **Tests.** `apps/web/src/lib/updates.test.ts` covers dedupe per version,
  skip/later, the preference matrix, OS-only-when-unfocused and game/console
  suppression; `update_notify.rs` repeats the platform gate and text bounds in
  Rust. `preferences` tests cover the new allowlisted key on both backends.
- **Manual platform checks (not automatable here).** Windows 10/11: toast
  appears with an unfocused window, is not repeated after relaunch, a click
  brings Ludex forward on `/updates`, Focus Assist/notification settings can
  hide it. macOS: the permission prompt appears once, the banner is in
  Notification Center, a click activates the app. Linux: a running notification
  daemon (GNOME/KDE libnotify) shows it; without a daemon the command returns
  `false` and the in-app notice is the only surface. Also verify a skipped
  version stays silent and that a game launch suppresses the banner.

## Web client preferences (#23, #29)

These are browser-local values, not server configuration; no API or database
shape changes.

| Storage | Key | Values |
|---|---|---|
| `localStorage` | `ludex.theme` | `v2` JSON: `config` (`selection`, `accent`, `tint`), resolved `mode`, `bases`, `vars` and `themeColor` per mode. Legacy `dark`/`light`/`system` strings are migrated to `midnight`/`light`/`system` |
| `localStorage` | `ludex.theme.custom.v1` | imported theme files, validated with the same token/contrast rules as the picker |
| `localStorage` | `ludex.locale` | explicit per-device language override (#188), from `apps/web/src/locales/manifest.json`; absent = follow the account/server |
| `localStorage` | `ludex.locale.account` | cache of the account preference from the last `/api/me` or login, read before the first render |
| `localStorage` | `ludex.locale.server` | cache of `defaultLocale` from the last `/api/config`, read before the first render |
| `localStorage` | `ludex.preferences.v1.<userId>` | cached account preference document, revision and pending flag, scoped per server by `scopedStorageKey` (#201) |
| `localStorage` | `ludex.update.pref` | account update reminder choice (`always`, `notify`, `off`); the channel, skipped version and remind-later window stay device-local (#201) |
| `localStorage` | `ludex.update.notifications` | account update notification channels (`app-and-os`, `app`, `off`), synced through the account document (#213) |
| `localStorage` | `ludex.update.notice` | last in-app update notice `{ version, state: "shown" \| "later", until }`; the per-version dedupe and the Later window (#213) |
| `localStorage` | `ludex.bigPicture.sound` | Big Picture sound cue preference (`on`/`off`, absent = on), synced through the account document (#201) |
| `localStorage` | `ludex.pwa.installDismissedAt` | epoch ms; the install prompt is hidden for 30 days |

The web client applies `theme` and `locale` before the first paint
(`apps/web/index.html`). Language resolution is device override → account
preference → server default → `navigator.languages` → `en` (#188); the inline
boot script and `bootstrapI18n` use the same order and the same cache keys. The boot script replays the ready-made CSS variable
map stored in `ludex.theme`, so accents, tints and imported themes paint
without a flash and without duplicating the theme registry in HTML. It also
sets `<html lang>` and `<html dir>` from the locale manifest. The app uses
`Intl` for dates, numbers, relative times and plural categories. The service worker only caches the app shell and the public
`/api/media/` image route; every other `/api/` request, including auth and JSON,
bypasses the cache. See `docs/I18N.md`.

### In-game overlay (#144)

The overlay is the Steam-like panel over a running game. It is **not** injected
into the game and never hooks a process: Ludex only draws its own window above
a borderless/windowed-fullscreen game. A game in exclusive fullscreen usually
cannot show any non-injected overlay, and that limitation is reported verbatim
by `platformNote` in `OverlayStatus`.

```ts
interface OverlayStatus {
  enabled: boolean;
  open: boolean;
  trigger: "doubleHome" | "chord" | "keyboard";
  opacity: number;            // 0.35-1.0
  scale: number;              // 0.6-1.3
  tabs: ("game" | "library" | "downloads" | "achievements")[];
  disabledGames: number[];
  game: OverlayGameState | null;
  gameDisabled: boolean;
  presentation: "closed" | "window" | "inApp";
  listener: {
    backend: "gilrs" | "unsupported" | "failed" | "none";
    available: boolean;       // gilrs initialised
    running: boolean;         // listener thread alive (incl. retry loop)
    platform: string;
    reason: string | null;
    controllers: { id: string; name: string; active: boolean; battery: number | null; charging: boolean }[];
  };
  capabilities: {
    platform: "windows" | "linux" | "macos" | "other";
    floatingWindow: boolean;  // a separate always-on-top window exists
    alwaysOnTop: boolean;     // best effort on Wayland
    globalListener: boolean;
    guideButton: boolean;     // Guide/Home reaches the process (false on Windows)
    chord: boolean;
  };
  triggerStatus: {
    trigger: "doubleHome" | "chord" | "keyboard";
    guideEnabled: boolean;
    chordEnabled: boolean;
    effective: "guide" | "chord" | "keyboard" | "none";
    deliverable: boolean;     // at least one configured pad gesture can fire
    noteCode: string | null;  // guide-unsupported-windows, no-controller, ...
    note: string | null;      // English fallback
  };
  diagnostics: {
    canOpen: boolean;           // feature switch + per-game opt-out
    triggerDeliverable: boolean;
    overGame: boolean;          // floating window can draw above the game now
    summary: string;            // first blocking id, else first warning, else "ready"
    checks: { id: string; level: "ok" | "info" | "warning" | "blocking"; message: string }[];
  };
  foreground: { title: string | null; fullscreen: "windowed" | "fullscreen" | "unknown" } | null;
  lastTrigger: {
    at: string;                 // RFC 3339
    source: "controller" | "manual" | "settings";
    action: "open" | "close";
    outcome: "openedWindow" | "openedInApp" | "closed" | "ignored";
    detail: string | null;      // ignore reason or window-creation error
  } | null;
  platformNote: string;
  keyboardShortcut: string;   // "Shift+Tab"
}

interface OverlayGameState {
  sessionId: string;
  gameId: number;
  title: string;
  pid: number;                // root pid of the launched game
  startedAt: string;          // RFC 3339
  elapsedSeconds: number;     // this session
  totalSeconds: number;       // finished sessions + this one
  disabled: boolean;
}

type OverlaySettingsPatch = Partial<Pick<OverlayStatus,
  "enabled" | "trigger" | "opacity" | "scale" | "tabs"> & { disabledGames: number[] }>;
```

- **Triggers.** Phase 1 is the in-app overlay opened by `Shift+Tab` while Ludex
  is focused. Phase 2 adds a native, OS-level gamepad listener (`gilrs`) in a
  background thread: a double Guide/Home/PS press inside 400 ms toggles the
  overlay, a single press is never swallowed, and the LB+RB+Start chord is the
  fallback for pads whose Guide button is not exposed (Windows XInput does not
  expose it and macOS keeps it for its own Game overlay). `trigger: "chord"`
  disables the Guide gesture so Steam/OS keeps it; `trigger: "keyboard"`
  disables both pad gestures. Hot-plug, controller id and a 0.25 deadzone for
  activity reporting are handled by the listener. Each controller reports
  `battery`/`charging` when the host exposes it. Backends: evdev on Linux,
  IOKit on macOS, and **XInput** on Windows. The default Windows backend
  (Windows.Gaming.Input) only reports a pad while a window of the process has
  the focus, which is exactly when the in-game overlay is not needed; XInput is
  read regardless of focus. The cost is that a pad which is not an XInput
  device (a DualSense without Steam Input or a wrapper) is not seen by the
  listener on Windows; the web view still reads it while Ludex is focused.
- **Controller feed (`pad://state`).** The same thread publishes every
  controller in the W3C standard layout (17 buttons, 4 axes, sticks pointing
  down and right) as `{ target, pads: [{ index, id, buttons, axes }] }`. A hat
  reported as two axes becomes d-pad buttons 12-15 and a trigger reported as an
  axis becomes button 6/7. `target` names the one window allowed to act on the
  pad: `"overlay"` while the floating overlay is open, otherwise `"main"` while
  the main window has the system focus, otherwise `""` (the pad is being used
  to play; no pad is described). Frames are levels, coalesced to one per 8 ms
  and de-duplicated; losing the focus is published at once. The web lays them
  over its own Gamepad API reading (`lib/native-pad.ts`): a button either side
  sees is pressed once, a pad the web view does not report at all is still
  usable, and the pad loop stands down while another window is addressed. This
  is what makes the d-pad and the triggers work in a web view that drops them
  (WebKitGTK forwards only the buttons it can name for a pad the system has no
  mapping for), and what lets the floating overlay be driven with the pad even
  when the compositor never gives it the focus.
- **Trigger deliverability (#190).** `triggerStatus` resolves the configured
  setting into the gesture that can actually fire. On Windows `doubleHome` is
  demoted to `effective: "chord"` with `noteCode: "guide-unsupported-windows"`:
  the default gesture would otherwise never fire and the overlay would silently
  do nothing. `effective: "none"` means no pad gesture can fire
  (`trigger: "keyboard"`, no controller, listener unavailable, or an
  unsupported platform) and the settings panel points at the keyboard shortcut.
  macOS behaves like Windows here: `doubleHome` resolves to the chord.
- **Window.** When a game owns the focus, `open_overlay` creates the `overlay`
  webview window on demand: transparent (Windows/Linux; opaque on macOS, where
  transparency needs the private API Ludex does not enable), always-on-top,
  undecorated, focusable, skipped from the taskbar, visible on every
  workspace, sized to cover the monitor the main window is on,
  shown/unminimized and focused; the topmost flag is re-asserted on every open
  because some window managers drop it after a hide. The focus is requested
  again once the window is really on screen (GTK drops a focus request for a
  window that is not mapped yet), for up to 1.5 s on a helper thread. On macOS
  the window is also raised to the screen-saver level and declared a
  fullscreen auxiliary that joins every Space, so it can sit above another
  application's fullscreen window. `open_overlay` and `close_overlay` are async
  commands: creating a webview window from a synchronous command deadlocks on
  Windows. The window is excluded from the saved window state. When the main
  window is focused the same panel is drawn in-app; both shells mount the
  in-app host (the desktop shell and the Console), and it reports its own
  close back so the desktop app never counts an overlay as open that nothing
  shows. `close_overlay` hides the window and restores focus: the captured
  foreground HWND on Windows; `xdotool` on X11 when installed (Wayland
  delegates to the compositor); on macOS the application that was in front
  (`NSRunningApplication.activate`, never Ludex itself); otherwise no other
  window is focused while a game is running.
- **Listener lifecycle (#190).** The listener thread is a supervisor: it always
  starts at boot, independently of later settings loads, and retries a failed
  `Gilrs::new()` with a capped backoff (1, 2, 4, 8, 16, then 30 s) instead of
  going deaf for the session. Every `overlay_status` read re-arms a thread that
  could not be spawned. Hot-plug edges reset the gesture detector (a new pad can
  never inherit a held chord) and republish the controller list immediately.
  Every trigger button press/release and every open/close attempt is logged at
  info with its source, game id/pid, presentation, focus capture result and the
  reason an attempt was ignored; `lastTrigger` exposes the same verdict to the
  panel.
- **Why it does not open (#190).** `diagnostics.checks` is the status decision
  tree: one row per reason, in evaluation order. Stable ids are
  `overlay-disabled`, `game-disabled`, `listener-unsupported`,
  `listener-stopped`, `listener-failed`, `no-controller`,
  `guide-unsupported-windows`, `trigger-keyboard`, `trigger-no-controller`,
  `trigger-unavailable`, `no-game`, `game-fullscreen`, `game-windowed`,
  `game-fullscreen-unknown`, `no-floating-window`; `level` is `ok`, `info`,
  `warning` or `blocking`, and `summary` is the first blocking id, else the
  first warning, else `ready`. Settings → Profiles renders the list plus the
  configured/effective gesture, the detected controllers (name and id), the
  running game with its pid, the last trigger verdict, a **Preview the overlay**
  / **Open the overlay now** fallback that reports whether the in-app or
  floating presentation was used, and the `keyboardShortcut` hint. The
  `platformNote` stays verbatim.
- **Fullscreen detection (#190).** On Windows the foreground window style is
  read on each status call while a game is running (`WS_CAPTION`/`WS_THICKFRAME`
  and the monitor coverage). On X11 `_NET_WM_STATE_FULLSCREEN` is read through
  `xprop` when installed; Wayland and macOS report `unknown`. Style bits cannot
  separate borderless from exclusive fullscreen without DXGI, so both report
  `fullscreen` and the checklist explains the exclusive risk and how to fix it
  (``switch the game to borderless or windowed fullscreen``). The overlay still
  tries to open: the limitation is advisory, never a refusal.
- **Content.** Current game and playtime, Resume/Exit, Library quick launch,
  Downloads progress (the Rust install queue keeps running), achievements of
  the running game, controller status/battery in the footer and a Big Picture
  link. Gamepad-first navigation with a focus trap; `Esc` and B close it.
- **Privacy and behaviour.** No telemetry, no network call beyond the user's own
  server (achievements/cover), no injection or anti-cheat bypass. The game is
  never paused. Per-game disable lives in `overlayDisabledGames` and can be set
  from the overlay footer or Settings → Profiles.
- **Electron/web overlay windows.** The `overlay` label is declared in
  `capabilities/default.json`; the web entry is `index.html?overlay=1`, which
  mounts a router-free provider tree instead of the main app shell.
- **Manual validation (Windows, Linux, macOS).** CI cannot press a controller
  or launch an exclusive-fullscreen game, and the macOS and Windows code paths
  are only compiled, never run, by the test suite. Before a release, on each
  system: connect an Xbox pad, launch a borderless game from Ludex (also from
  Console mode), press LB+RB+Start (and the double Guide gesture on Linux) and
  confirm the floating window appears above the game, answers the d-pad and
  B, and that focus returns on close; repeat with the trigger set to `keyboard`
  and with no pad connected to confirm the checklist explains each case; set the
  game to exclusive fullscreen and confirm the panel shows the actionable
  message instead of failing silently. Keep the log excerpt (trigger buttons,
  presentation, focus token, refusal reason) in the issue.
