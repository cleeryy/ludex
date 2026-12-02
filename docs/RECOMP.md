# Recomp & native ports (BYOR)

Frozen design, not implemented: v1 model for upstream recompilation /
native-port builds running against a user-supplied ROM. Roadmap intent:
[`COMPETITIVE-ROADMAP.md`](COMPETITIVE-ROADMAP.md), "Candidate v0.6+ backlog"
item 1; this file is authoritative and supersedes that entry's mods folder
placement.

The catalog-driven build flow (capability model, dump picker, verified tool
download, output and registration) is frozen in
[`RECOMP-BUILD.md`](RECOMP-BUILD.md).

## The assumption this breaks

1. Every indexable game is a file the scanner found in a library root.
2. Every `game_versions` row has a real file, and "available" means that
   archive is present (`routes/games/list.rs:167-171`).
3. The scanner is the only creator of games (`scanner.rs:624-636`).
4. The desktop installs only what the server serves; each install is owned or
   foreign.
5. A version folder is replaced on update, so nothing may live inside it.

## Target model

`recomp` is a version source plus a `games.kind` value. `library_roots.kind`
stays `game`/`rom`: a recomp game has no root, no archive and no server-side
file. Archive storage (local/S3), the scanner and the download pipeline are
untouched.

### Server (additive migration 0038, mirrored in `migrations_postgres`)

- `game_sources`, 1:1 with `games` (PK/FK `game_id`, `ON DELETE CASCADE`):
  `kind` (`recomp` for v1, `native_port` reserved), `repo_owner`, `repo_name`,
  `asset_pattern`, `rom_platform`, `rom_sha256`, `pinned_tag`, `checked_at`.
  The server never calls GitHub; the desktop reports tag and timestamp.
- `game_versions` gains nullable `source_url` and `source_tag`. `file_path`
  stays `NOT NULL` (`migrations/0006_library_ops.sql:41-63`), so a recomp
  version stores a synthetic marker such as `recomp:owner/repo@v1.2.0` with
  `root_id = NULL`. Additive only: no table rebuild.
- `games.kind` is plain `TEXT` with no CHECK
  (`migrations/0019_core_gaming.sql:46-51`, PostgreSQL `:41-46`), so the new
  value is a validation change, not a schema change.
- Creation: `POST /api/game-sources` inserts the `games` row (`kind =
  'recomp'`) and its source row in one transaction, plus the first
  `game_versions` row for the pinned tag; `PATCH /api/game-sources/{gameId}`
  edits repo/pattern/pinned tag. There is no generic `POST /api/games`
  (`routes/games/mod.rs:39-83`); this is the only non-scanner creation path
  (admin/write, like root edits).

### Desktop (schema 29, append-only)

- `game_roms`: `game_id` PK, `path`, `sha256`, `verified_at`. The ROM path was
  previously passed ad hoc (`roms.rs:563-575`); ROM bytes never leave the device.
- `game_mods`: `id`, `game_id`, `kind` (`mod`/`texture_pack`), `name`, `path`
  (outside the install folder), `enabled`. The table is the desired state; an
  install or upgrade re-applies enabled rows into the new folder.
- `installed_games.source = 'recomp'` with `SOURCE_RECOMP`. Third ownership
  branch: Ludex owns, updates and deletes the install folder, but never through
  the archive update path. `is_launcher_source` (`db.rs:64-77`) must exclude
  it; `commands.rs:548` and `update/game.rs:110-120` must branch on it.

### Web types to widen

`"game" | "rom"` becomes `"game" | "rom" | "recomp"` in
`apps/web/src/lib/types.ts:91` (summary), `:925` (`GameListQuery`), `:4822`
(`AdminGameRow`), `:4856` (`AdminGamesQuery`); `lib/library-filters.ts:52`;
`lib/game-sections.ts:26`.
Widen the `kind` guards in `screens/game-detail.tsx` and
`lib/game-sections.ts:152-156` too, so archive sections stay hidden.

## The three branch points that need code

### 1. Server: list, availability, validation

- `routes/games/list.rs:107-120` rejects filters other than `game`/`rom`;
  accept `recomp`.
- The availability predicate (`list.rs:167-171`) counts non-missing archives.
  For `kind = 'recomp'` availability is "a `game_sources` row exists"; there
  is no library file to go missing.
- `validate_root_kind` (`routes/library.rs:320-329`) stays two-valued: a recomp
  game has no root, so `recomp` is rejected there by design.
- Routes that resolve `file_path` (`download.rs`, `versions.rs` local-path,
  `delete.rs`, integrity/health) must skip versions with `source_url` set.

### 2. Desktop: ownership and update classification

- `SOURCE_RECOMP = "recomp"`; `is_launcher_source` returns false for it.
- Uninstall (`commands.rs:548`) deletes the install folder, like `ludex`.
- `update/game.rs:110-120` skips only Steam and adopted. Recomp must skip the
  server `latest_version` comparison and use the tag check; otherwise it is
  offered an "update" that has no archive.

### 3. Desktop: launch resolution

- `launch.rs:266-310` branches on `launch_uri` and `SOURCE_ADOPTED`. Recomp
  takes the normal path: resolve the executable inside the versioned folder,
  then append the local ROM path as an argument.
- Verify `game_roms.sha256` before spawning; refuse on mismatch.
  `roms.rs:235-300` (emulator + ROM) is not involved: no emulator is launched.
- The ROM argument is appended after launch-option args, not stored as one.

## v1 flow

1. **Link repo** — user enters `owner/repo`, asset pattern and optional pinned
   tag. Desktop calls `POST/PATCH /api/game-sources`; the server creates the
   recomp game and its first `game_versions` row.
2. **Verify local ROM** — desktop hashes the picked file, compares against
   `rom_sha256`, stores the `game_roms` row only on a match.
3. **Download release asset** — desktop resolves the tag (pinned or latest via
   GitHub API) and selects the asset by pattern. No server involvement.
4. **Stage** — `<install_root>/<slug>/.<slug>.staging-*`, reusing the
   staging/commit helpers (`install/commit.rs:120-135`), not the download job.
5. **Install** — commit into `<install_root>/<slug>/<tag>` (label from
   `paths.rs:162`); `installed_games` gets `source = 'recomp'` and the tag's
   `game_versions` row as `version_id`; re-apply mods.
6. **Launch** — verify ROM hash, resolve the executable, spawn with the ROM
   argument.
7. **Check for a newer tag** — compare the installed tag against upstream
   latest, report through `checked_at`. No archive download check.
8. **Upgrade in place** — repeat 3-6 with `replace_path` at the old versioned
   folder; `remove_previous` (`install/commit.rs:1220-1247`) deletes only it.
   Mods live outside and are re-applied.

## Non-goals (v1)

- Server-side ROM storage or upload (only the hash is stored); downloading,
  redistributing or bundling ROMs.
- Mirroring upstream binaries into a library root; that is a later opt-in.
- Storefront scraping or auto-discovery of repos.
- Packaging parity beyond whatever the upstream asset provides.

### Top 3 risks

1. **GitHub API limits and asset drift.** Unauthenticated calls cap at 60/h
   and asset names change between tags; a wrong pick installs the wrong binary.
   Mitigate with a tag pin and a conditional fetch modeled on
   `crates/ludex-server/src/desktop_download.rs:98-160` (hardcoded to
   `cleeryy/ludex`; reuse the pattern, not the code).
2. **Synthetic `file_path` leaking into archive code.** An unguarded consumer
   (stream, local-path, delete, integrity, health, counts) errors or touches
   the wrong path; each needs a `source_url IS NULL` guard and a test.
3. **Ownership misclassification.** As a launcher source, uninstall leaves
   files and updates hit a missing archive; as plain `ludex`, the archive
   updater runs. Both need regression tests.

## Open questions for implementation

- `asset_pattern` grammar (glob vs `{platform}`/`{arch}` template) and
  multi-asset releases.
- ROM revisions: upstream builds may require a specific dump even when the
  user's hash matches; define the error/override UX.
- Mods materialization: copy vs symlink/junction into the install folder, and
  whether texture packs follow a loader-specific directory layout.
- `checked_at` ownership and clock skew for browser-only clients.
- Downgrade and prerelease policy for pinned tags.
- Admin/health semantics with no root and no archive, including counts.
- Confirm 0038 is free in both backends and desktop schema 29 is next.
