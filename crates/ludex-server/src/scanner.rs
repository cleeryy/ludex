//! Library scanner: walks every enabled library root, groups files into logical
//! games and keeps the database in sync without ever deleting user progress.
//!
//! Roots are ordered (`library_roots.position`). Each version records its
//! `root_id`; a root that is missing or unmounted is marked unavailable and its
//! versions are flagged `root_unavailable` instead of `missing`, so an
//! unplugged disk never looks like a deleted game. Identical archives mirrored
//! in several roots (same file name, same size, same SHA-256) are indexed once.

use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Duration;

use anyhow::{Context, Result};
use ludex_core::archive::is_archive_path;
use ludex_core::models::{NupIdentityInfo, NupTitleInfo, RomIdentityInfo};
use ludex_core::naming::{grouping_key, parse_filename, ParsedName};
use ludex_core::nup::{self, NupIdentity};
use ludex_core::rom::{
    clean_rom_title, detect_platform, is_rom_path, parse_gamelist, rom_group_key, rom_rank,
    GamelistEntry,
};
use ludex_core::rom_identity::{ByteOrder, Confidence, RomIdentity};
use sha2::{Digest, Sha256};
use tokio::sync::{mpsc, watch};
use walkdir::{DirEntry, WalkDir};

use crate::audit::actions;
use crate::db;
use crate::db::DbTransaction;
use crate::events::{Actor, Event};
use crate::roots::{self, LibraryRoot};
use crate::state::AppState;

/// Directory names that never contain library files.
const BLOCKED_DIRECTORIES: &[&str] = &[
    "redist",
    "_commonredist",
    "support",
    "tools",
    "redistributables",
    "directx",
    "dotnet",
];

/// Files below this size are ignored unless they are portable executables.
const MIN_ARCHIVE_BYTES: u64 = 1024 * 1024;

/// ROMs can be tiny (a 32 KiB NES cart), so ROM roots use their own floor.
const MIN_ROM_BYTES: u64 = 64;

/// Maximum directory depth walked from the library root.
const MAX_DEPTH: usize = 3;

/// Buffer used when hashing archives.
const HASH_BUFFER_BYTES: usize = 64 * 1024;

/// One scan request. `root_id = None` scans every enabled root.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ScanRequest {
    /// Restrict the scan to a single root.
    pub root_id: Option<i64>,
    /// Walk the tree even when a reconnected mount kept its identity (#290).
    /// An explicit "scan this root" sets it; the scheduled scan does not, so a
    /// NAS that comes back resumes from the stored index.
    pub force: bool,
}

impl ScanRequest {
    /// Full scan over every enabled root.
    #[must_use]
    pub const fn all() -> Self {
        Self {
            root_id: None,
            force: false,
        }
    }

    /// Scan one root only.
    #[must_use]
    pub const fn root(root_id: i64) -> Self {
        Self {
            root_id: Some(root_id),
            force: true,
        }
    }

    /// Merges two queued requests: a full scan wins over a targeted one, and
    /// two different roots are merged into a full scan so neither is skipped.
    /// A forced scan forces the merged request.
    fn merge(self, other: Self) -> Self {
        let force = self.force || other.force;
        match (self.root_id, other.root_id) {
            (None, _) | (_, None) => Self {
                root_id: None,
                force,
            },
            (Some(left), Some(right)) if left == right => Self {
                root_id: Some(left),
                force,
            },
            (Some(_), Some(_)) => Self {
                root_id: None,
                force,
            },
        }
    }
}

struct Candidate {
    root_id: i64,
    root_path: PathBuf,
    relative: String,
    file_name: String,
    size: i64,
    /// Archive mtime in Unix nanoseconds, used to detect same-size replacements
    /// within the same second.
    modified: i64,
    parsed: ParsedName,
    content_hash: Option<String>,
    /// `game` for an archive, `rom` for an emulator ROM.
    kind: String,
    /// Platform slug for ROM candidates.
    platform: Option<String>,
    /// Metadata from the root's `gamelist.xml`, when present.
    gamelist: Option<GamelistEntry>,
}

struct Discovered {
    available: bool,
    error: Option<String>,
    candidates: Vec<Candidate>,
}

/// Triggers a full scan when none is running.
pub async fn trigger(state: &AppState) -> bool {
    trigger_request(state, ScanRequest::all()).await
}

/// Triggers a scan of one root when none is running.
pub async fn trigger_root(state: &AppState, root_id: i64) -> bool {
    trigger_request(state, ScanRequest::root(root_id)).await
}

async fn trigger_request(state: &AppState, request: ScanRequest) -> bool {
    if state.catalog.scan.read().await.running {
        return false;
    }
    state.catalog.scan_tx.try_send(request).is_ok()
}

/// Background worker: consumes scan requests and the periodic timer.
pub async fn worker(
    state: AppState,
    mut rx: mpsc::Receiver<ScanRequest>,
    mut cancel: watch::Receiver<bool>,
) {
    let seconds = state.core.config.scan_interval.as_secs();
    let mut ticker = if seconds == 0 {
        None
    } else {
        let mut interval = tokio::time::interval(Duration::from_secs(seconds));
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        interval.tick().await;
        Some(interval)
    };

    loop {
        let tick = async {
            match ticker.as_mut() {
                Some(ticker) => {
                    ticker.tick().await;
                }
                None => std::future::pending::<()>().await,
            }
        };

        tokio::select! {
            changed = cancel.changed() => {
                if changed.is_err() || *cancel.borrow() {
                    break;
                }
            }
            message = rx.recv() => {
                let Some(mut request) = message else {
                    break;
                };
                // Coalesce burst requests into a single pass.
                while let Ok(next) = rx.try_recv() {
                    request = request.merge(next);
                }
                run_scan(&state, request).await;
            }
            () = tick => {
                run_scan(&state, ScanRequest::all()).await;
            }
        }
    }
    tracing::debug!("library scan worker stopped");
}

/// Runs one complete scan. Errors are recorded in the status, never returned.
pub async fn run_scan(state: &AppState, request: ScanRequest) {
    {
        let mut status = state.catalog.scan.write().await;
        status.running = true;
        status.started_at = Some(db::now());
        status.finished_at = None;
        status.scanned = 0;
        status.added = 0;
        status.updated = 0;
        status.removed = 0;
        status.metadata_pending = 0;
        status.errors.clear();
    }

    let roots = match selected_roots(state, request.root_id).await {
        Ok(roots) => roots,
        Err(error) => {
            finish_with_error(state, format!("scan failed: {error}")).await;
            return;
        }
    };

    let mut errors: Vec<String> = Vec::new();
    let mut candidates: Vec<Candidate> = Vec::new();
    let mut scanned_roots: Vec<i64> = Vec::new();
    // Roots actually walked this run. A root that reconnected with an unchanged
    // mount identity reuses its index, so it must never feed the missing sweep
    // (#290) — its versions were not seen, not gone.
    let mut walked_roots: Vec<i64> = Vec::new();
    let mut unavailable_roots: Vec<i64> = Vec::new();
    // Versions indexed after this instant appeared while the scan was walking
    // the disk; they cannot be "missing" (#CI flake in parental/age tests).
    let started_at = db::now();

    for root in &roots {
        let path = PathBuf::from(&root.path);
        let root_id = root.id;
        let kind = root.kind.clone();

        // #290: resolve the mount before walking. An absent automount is
        // triggered once; a root that stays absent is offline, not deleted.
        let probe = crate::mounts::HostProbe;
        let check_path = path.clone();
        let mount = tokio::task::spawn_blocking(move || crate::mounts::ensure(&probe, &check_path))
            .await
            .unwrap_or_else(|error| crate::mounts::EnsuredMount {
                status: crate::mounts::RootMountStatus::Offline {
                    mount_point: None,
                    message: format!(
                        "The library at {} could not be checked: {error}. The indexed games were kept.",
                        root.path
                    ),
                    absent_mount: false,
                },
                plan: None,
                attempt_error: None,
            });

        if !mount.status.is_online() {
            unavailable_roots.push(root.id);
            if errors.len() < 20 {
                if let crate::mounts::RootMountStatus::Offline { message, .. } = &mount.status {
                    errors.push(message.clone());
                }
            }
            if let Err(error) = roots::record_mount(&state.core.pool, root.id, &mount.status).await
            {
                tracing::warn!(root_id = root.id, %error, "could not record offline root");
            }
            continue;
        }

        let stored = match (
            root.mount_device_id.as_deref(),
            root.mount_marker.as_deref(),
        ) {
            (Some(device), marker) => ludex_core::mount::MountIdentity::decode(&format!(
                "{device}:{}",
                marker.unwrap_or_default()
            )),
            _ => None,
        };
        let identity = match &mount.status {
            crate::mounts::RootMountStatus::Online { identity, .. } => *identity,
            crate::mounts::RootMountStatus::Offline { .. } => unreachable!(),
        };
        if !request.force
            && ludex_core::mount::may_reuse_index(root.offline != 0, stored, &identity)
        {
            scanned_roots.push(root.id);
            if let Err(error) = roots::record_resumed(&state.core.pool, root.id, &identity).await {
                tracing::warn!(root_id = root.id, %error, "could not record resumed root");
            }
            tracing::info!(
                root = %root.path,
                "library root reconnected with the same mount; reusing the stored index"
            );
            continue;
        }

        let discovered =
            tokio::task::spawn_blocking(move || discover_root(&path, root_id, &kind)).await;
        match discovered {
            Ok(Ok(discovered)) => {
                if discovered.available {
                    let count = discovered.candidates.len();
                    candidates.extend(discovered.candidates);
                    scanned_roots.push(root.id);
                    walked_roots.push(root.id);
                    if let Err(error) =
                        roots::record_scanned(&state.core.pool, root.id, &identity).await
                    {
                        tracing::warn!(root_id = root.id, %error, "could not record scan state");
                    }
                    tracing::debug!(root = %root.path, files = count, "root scanned");
                } else {
                    unavailable_roots.push(root.id);
                    if errors.len() < 20 {
                        errors.push(format!(
                            "{}: {}",
                            root.path,
                            discovered
                                .error
                                .unwrap_or_else(|| "root is unavailable".to_string())
                        ));
                    }
                    if let Err(error) = roots::record_scan(
                        &state.core.pool,
                        root.id,
                        false,
                        Some("root is missing or not a directory"),
                    )
                    .await
                    {
                        tracing::warn!(root_id = root.id, %error, "could not record root state");
                    }
                }
            }
            Ok(Err(error)) => {
                unavailable_roots.push(root.id);
                if errors.len() < 20 {
                    errors.push(format!("{}: {error}", root.path));
                }
                if let Err(error) =
                    roots::record_scan(&state.core.pool, root.id, false, Some(&error.to_string()))
                        .await
                {
                    tracing::warn!(root_id = root.id, %error, "could not record root state");
                }
            }
            Err(error) => {
                unavailable_roots.push(root.id);
                if errors.len() < 20 {
                    errors.push(format!("{}: scan task failed: {error}", root.path));
                }
                if let Err(error) =
                    roots::record_scan(&state.core.pool, root.id, false, Some("scan task failed"))
                        .await
                {
                    tracing::warn!(root_id = root.id, %error, "could not record root state");
                }
            }
        }
    }

    mark_root_availability(state, &scanned_roots, &unavailable_roots).await;

    let scanned = i64::try_from(candidates.len()).unwrap_or(i64::MAX);
    state.catalog.scan.write().await.scanned = scanned;

    let (candidates, skipped) =
        tokio::task::spawn_blocking(move || dedupe_across_roots(candidates))
            .await
            .unwrap_or_else(|error| {
                tracing::warn!(%error, "dedupe task failed; indexing every candidate");
                (Vec::new(), Vec::new())
            });
    if !skipped.is_empty() {
        tracing::info!(
            duplicates = skipped.len(),
            "skipped mirrored archives present in several roots"
        );
    }

    let mut seen: HashSet<(i64, String)> = HashSet::with_capacity(candidates.len() + skipped.len());
    // A mirrored archive that is skipped is still on disk: keep any row that
    // was indexed for it before it became a duplicate.
    seen.extend(skipped);
    let mut new_games: Vec<i64> = Vec::new();
    let mut new_game_ids = HashSet::new();
    let mut added: i64 = 0;
    let mut updated: i64 = 0;

    for candidate in &candidates {
        // Record the file as present before indexing so a transient database
        // error never marks an existing file as missing.
        seen.insert((candidate.root_id, candidate.relative.clone()));
        match process_candidate(state, candidate).await {
            Ok(outcome) => {
                if outcome.version_created {
                    added += 1;
                } else {
                    updated += 1;
                }
                if outcome.game_created && new_game_ids.insert(outcome.game_id) {
                    new_games.push(outcome.game_id);
                }
            }
            Err(error) => {
                if errors.len() < 20 {
                    errors.push(format!("{}: {error}", candidate.relative));
                }
                tracing::warn!(
                    path = %candidate.relative,
                    error = %error,
                    "failed to index library file"
                );
            }
        }
    }

    let removed = match mark_missing(state, &seen, &walked_roots, started_at).await {
        Ok(removed) => removed,
        Err(error) => {
            if errors.len() < 20 {
                errors.push(format!("mark missing: {error}"));
            }
            0
        }
    };

    let fingerprinted = backfill_fingerprints(state).await;
    // Full SHA-256 for new and legacy rows (#216): a background job, never on
    // this path, bounded per scan so a huge library does not read every byte
    // on every scan. The admin endpoint can hash everything.
    let _ = crate::content_hash::schedule(state, crate::content_hash::SCAN_LIMIT);

    {
        let mut status = state.catalog.scan.write().await;
        status.running = false;
        status.finished_at = Some(db::now());
        status.added = added;
        status.updated = updated;
        status.removed = removed;
        status.metadata_pending = i64::try_from(new_games.len()).unwrap_or(0);
        status.errors = errors;
    }

    tracing::info!(
        scanned,
        added,
        updated,
        removed,
        roots = scanned_roots.len(),
        unavailable_roots = unavailable_roots.len(),
        fingerprinted,
        new_games = new_games.len(),
        "library scan finished"
    );

    if !new_games.is_empty() {
        for game_id in &new_games {
            let title = db::query_scalar::<String>("SELECT title FROM games WHERE id = ?")
                .bind(game_id)
                .fetch_optional(&state.core.pool)
                .await
                .ok()
                .flatten()
                .unwrap_or_default();
            state.core.events.emit(
                Event::new(actions::GAME_INGESTED, Actor::System)
                    .target("game", game_id.to_string())
                    .metadata(serde_json::json!({ "title": title, "source": "scan" })),
            );
        }
        tokio::spawn(enrich_batch(state.clone(), new_games));
    }
}

async fn selected_roots(state: &AppState, root_id: Option<i64>) -> Result<Vec<LibraryRoot>> {
    match root_id {
        Some(id) => Ok(roots::get(&state.core.pool, id)
            .await?
            .into_iter()
            .collect()),
        None => roots::enabled(&state.core.pool).await,
    }
}

async fn mark_root_availability(state: &AppState, available: &[i64], unavailable: &[i64]) {
    for id in available {
        let _ = db::query(
            "UPDATE game_versions SET root_unavailable = 0
             WHERE root_id = ? AND root_unavailable = 1",
        )
        .bind(id)
        .execute(&state.core.pool)
        .await;
    }
    for id in unavailable {
        let _ = db::query(
            "UPDATE game_versions SET root_unavailable = 1, missing = 0 WHERE root_id = ?",
        )
        .bind(id)
        .execute(&state.core.pool)
        .await;
    }
}

async fn finish_with_error(state: &AppState, message: String) {
    tracing::error!(error = %message, "library scan failed");
    let mut status = state.catalog.scan.write().await;
    status.running = false;
    status.finished_at = Some(db::now());
    status.errors = vec![message];
}

struct ProcessOutcome {
    game_id: i64,
    version_id: i64,
    version_created: bool,
    game_created: bool,
    /// Header identity written for a ROM version, when the bytes named one.
    rom_identity: Option<RomIdentityInfo>,
}

async fn process_candidate(state: &AppState, candidate: &Candidate) -> Result<ProcessOutcome> {
    let key = if candidate.kind == "rom" {
        rom_group_key(&candidate.file_name)
    } else {
        grouping_key(&candidate.parsed)
    };
    let remote_storage = candidate.kind != "rom" && state.transfer.storage.is_remote();
    // The game row and its version row are one unit: a crash between the two
    // inserts used to leave a game with no versions (which every listing hides)
    // and a re-scan could not match it. Object-storage publishing runs after
    // the commit so a slow upload never holds the SQLite write lock.
    let (game_id, version_id, version_created, changed, game_created, publish) = state
        .core
        .pool
        .with_tx(async |tx| {
            let (game_id, game_created) = ensure_game(tx, candidate, &key).await?;
            let (version_id, version_created, changed, publish) =
                upsert_version(tx, game_id, candidate, remote_storage).await?;
            Ok::<_, anyhow::Error>((
                game_id,
                version_id,
                version_created,
                changed,
                game_created,
                publish,
            ))
        })
        .await?;

    let mut rom_identity = None;
    if candidate.kind == "rom" {
        // Header identity is read after the row is committed: hashing a ROM
        // must never hold the SQLite write lock.
        let path = candidate.root_path.join(&candidate.relative);
        rom_identity = record_rom_identity(state, &path, version_id, changed).await;
        apply_gamelist_metadata(state, game_id, candidate).await;
    }
    if publish {
        publish_archive(state, candidate, version_id).await;
    }
    Ok(ProcessOutcome {
        game_id,
        version_id,
        version_created,
        game_created,
        rom_identity,
    })
}

async fn ensure_game(
    transaction: &mut DbTransaction<'_>,
    candidate: &Candidate,
    key: &str,
) -> Result<(i64, bool)> {
    let existing = db::query_as::<(i64, Option<String>)>(
        "SELECT id, platform FROM games WHERE group_key = ? ORDER BY id LIMIT 1",
    )
    .bind(key)
    .fetch_optional(&mut *transaction)
    .await
    .context("find grouped game")?;
    if let Some((id, platform)) = existing {
        // A ROM indexed before platform detection existed gets backfilled.
        if candidate.kind == "rom" && platform.is_none() {
            if let Some(platform) = candidate.platform.as_deref() {
                db::query("UPDATE games SET platform = ?, updated_at = ? WHERE id = ?")
                    .bind(platform)
                    .bind(db::db_time(db::now()))
                    .bind(id)
                    .execute(&mut *transaction)
                    .await
                    .context("backfill ROM platform")?;
            }
        }
        return Ok((id, false));
    }

    let rom = candidate.kind == "rom";
    let gamelist = candidate.gamelist.as_ref();
    let title = if rom {
        gamelist
            .and_then(|entry| entry.name.clone())
            .filter(|name| !name.trim().is_empty())
            .unwrap_or_else(|| clean_rom_title(&candidate.file_name))
    } else if candidate.parsed.title.trim().is_empty() {
        candidate.file_name.clone()
    } else {
        candidate.parsed.title.clone()
    };
    let sort_title = if rom || candidate.parsed.sort_title.trim().is_empty() {
        title.clone()
    } else {
        candidate.parsed.sort_title.clone()
    };
    let release_date = if rom {
        gamelist
            .and_then(|entry| entry.release_date.as_deref())
            .and_then(parse_gamelist_date)
            .map(db::db_time)
    } else {
        candidate
            .parsed
            .year
            .and_then(db::date_from_year)
            .map(db::db_time)
    };
    let tags_json = db::dump_json_list(&candidate.parsed.tags);
    let early_access = i64::from(!rom && looks_early_access(&candidate.file_name));
    let now = db::db_time(db::now());

    let game_id = db::query(
        "INSERT INTO games
            (title, sort_title, group_key, release_date, tags_json, early_access,
             root_id, kind, platform, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&title)
    .bind(&sort_title)
    .bind(key)
    .bind(release_date)
    .bind(tags_json)
    .bind(early_access)
    .bind(candidate.root_id)
    .bind(&candidate.kind)
    .bind(candidate.platform.as_deref())
    .bind(&now)
    .bind(&now)
    .returning_id(&mut *transaction)
    .await
    .context("insert game")?;

    Ok((game_id, true))
}

/// Parses `YYYYMMDDT000000`, `YYYY-MM-DD` and `YYYY` gamelist dates.
fn parse_gamelist_date(raw: &str) -> Option<chrono::DateTime<chrono::Utc>> {
    let trimmed = raw.trim();
    if trimmed.len() >= 8 && trimmed.as_bytes()[..8].iter().all(u8::is_ascii_digit) {
        let formatted = format!("{}-{}-{}", &trimmed[0..4], &trimmed[4..6], &trimmed[6..8]);
        return db::parse_date(&formatted);
    }
    db::parse_date(trimmed)
}

/// Applies local `gamelist.xml` metadata to a ROM game without overwriting
/// values that were set manually or by a provider.
async fn apply_gamelist_metadata(state: &AppState, game_id: i64, candidate: &Candidate) {
    let Some(entry) = candidate.gamelist.as_ref() else {
        return;
    };
    let description = entry
        .description
        .as_deref()
        .map(str::trim)
        .filter(|text| !text.is_empty());
    let developers = db::dump_json_list(
        &entry
            .developer
            .iter()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
            .collect::<Vec<_>>(),
    );
    let publishers = db::dump_json_list(
        &entry
            .publisher
            .iter()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
            .collect::<Vec<_>>(),
    );
    let genres = db::dump_json_list(
        &entry
            .genre
            .iter()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
            .collect::<Vec<_>>(),
    );
    let has_developers = developers != "[]";
    let has_publishers = publishers != "[]";
    let has_genres = genres != "[]";
    if description.is_some() || has_developers || has_publishers || has_genres {
        let _ = db::query(
            "UPDATE games SET
                description = COALESCE(description, ?),
                developers_json = CASE WHEN developers_json = '[]' THEN ? ELSE developers_json END,
                publishers_json = CASE WHEN publishers_json = '[]' THEN ? ELSE publishers_json END,
                genres_json = CASE WHEN genres_json = '[]' THEN ? ELSE genres_json END,
                updated_at = ?
             WHERE id = ?",
        )
        .bind(description)
        .bind(developers)
        .bind(publishers)
        .bind(genres)
        .bind(db::db_time(db::now()))
        .bind(game_id)
        .execute(&state.core.pool)
        .await;
    }

    let Some(image) = entry
        .image
        .as_deref()
        .map(str::trim)
        .filter(|image| !image.is_empty())
    else {
        return;
    };
    let cover = if image.starts_with("http://") || image.starts_with("https://") {
        crate::media::download_media(
            &state.core.config.media_dir,
            image,
            state.core.config.providers_allow_private,
        )
        .await
        .ok()
    } else {
        copy_gamelist_image(state, candidate, image).await
    };
    if let Some(cover) = cover {
        let _ = db::query(
            "UPDATE games SET cover_path = COALESCE(cover_path, ?), updated_at = ? WHERE id = ?",
        )
        .bind(cover)
        .bind(db::db_time(db::now()))
        .bind(game_id)
        .execute(&state.core.pool)
        .await;
    }
}

/// Copies a gamelist image into the media directory. Only files inside the
/// library root are accepted.
async fn copy_gamelist_image(
    state: &AppState,
    candidate: &Candidate,
    image: &str,
) -> Option<String> {
    let root = PathBuf::from(&candidate.root_path);
    let relative = candidate
        .relative
        .rsplit_once('/')
        .map_or("", |(parent, _)| parent);
    let joined = if relative.is_empty() {
        root.join(image)
    } else {
        root.join(relative).join(image)
    };
    let canonical_root = root.canonicalize().ok()?;
    let canonical = joined.canonicalize().ok()?;
    if !canonical.starts_with(&canonical_root) || !canonical.is_file() {
        return None;
    }
    let extension = canonical
        .extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| extension.to_ascii_lowercase())
        .filter(|extension| matches!(extension.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif"))
        .unwrap_or_else(|| "png".to_string());
    let digest = Sha256::digest(canonical.to_string_lossy().as_bytes());
    let name = format!("rom-{}.{}", hex::encode(digest), extension);
    let destination = state.core.config.media_dir.join(&name);
    if tokio::fs::try_exists(&destination).await.unwrap_or(false) {
        return Some(name);
    }
    tokio::fs::create_dir_all(&state.core.config.media_dir)
        .await
        .ok()?;
    tokio::fs::copy(&canonical, &destination).await.ok()?;
    Some(name)
}

async fn upsert_version(
    transaction: &mut DbTransaction<'_>,
    game_id: i64,
    candidate: &Candidate,
    remote_storage: bool,
) -> Result<(i64, bool, bool, bool)> {
    let release_date = candidate
        .parsed
        .year
        .and_then(db::date_from_year)
        .map(db::db_time);
    let now = db::db_time(db::now());
    let version = candidate.parsed.version.clone();
    let early_access = i64::from(looks_early_access(&candidate.file_name));

    let existing = db::query_as::<(
        i64,
        i64,
        Option<String>,
        Option<i64>,
        String,
        Option<String>,
    )>(
        "SELECT id, size, archive_hash, file_modified, storage_backend, object_key
         FROM game_versions WHERE root_id = ? AND file_path = ? LIMIT 1",
    )
    .bind(candidate.root_id)
    .bind(&candidate.relative)
    .fetch_optional(&mut *transaction)
    .await
    .context("find indexed version")?;

    if let Some((id, previous_size, previous_hash, previous_modified, backend, object_key)) =
        existing
    {
        // Re-fingerprint when the archive was replaced (size or mtime changed)
        // or when the row predates the fingerprint column.
        let replaced = previous_size != candidate.size
            || previous_modified.unwrap_or(-1) != candidate.modified;
        let fingerprint = if previous_hash.is_none() || replaced {
            fingerprint_for(candidate).await
        } else {
            previous_hash
        };
        db::query(
            "UPDATE game_versions SET
                game_id = ?, file_name = ?, size = ?, version = ?,
                release_date = COALESCE(?, release_date), early_access = ?,
                missing = 0, root_unavailable = 0,
                content_hash = COALESCE(?, content_hash),
                archive_hash = ?, file_modified = ?, updated_at = ?,
                indexed_at = ?
             WHERE id = ?",
        )
        .bind(game_id)
        .bind(&candidate.file_name)
        .bind(candidate.size)
        .bind(version)
        .bind(release_date)
        .bind(early_access)
        .bind(candidate.content_hash.as_deref())
        .bind(fingerprint)
        .bind(candidate.modified)
        .bind(&now)
        .bind(&now)
        .bind(id)
        .execute(&mut *transaction)
        .await
        .context("update game version")?;
        if replaced {
            // The bytes behind the row changed: the stored full hash describes
            // the old archive (#216). Clearing it makes the background job
            // re-hash the replacement instead of advertising a stale digest.
            db::query("UPDATE game_versions SET content_sha256 = NULL WHERE id = ?")
                .bind(id)
                .execute(&mut *transaction)
                .await
                .context("reset the stale archive hash")?;
        }
        // New archives, replaced archives and rows indexed before S3 was
        // enabled are published once. The local file stays in place as the
        // fallback, so a failed upload never makes a game undownloadable.
        let publish = remote_storage && (replaced || backend != "s3" || object_key.is_none());
        Ok((id, false, replaced, publish))
    } else {
        // Index the row first so the version is downloadable immediately; the
        // fingerprint is filled in right after (it reads up to 2 MiB).
        let version_id = db::query(
            "INSERT INTO game_versions
                (game_id, root_id, file_path, file_name, size, version, release_date,
                 early_access, missing, root_unavailable, content_hash, indexed_at,
                 archive_hash, file_modified, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, NULL, ?, ?)",
        )
        .bind(game_id)
        .bind(candidate.root_id)
        .bind(&candidate.relative)
        .bind(&candidate.file_name)
        .bind(candidate.size)
        .bind(version)
        .bind(release_date)
        .bind(early_access)
        .bind(candidate.content_hash.as_deref())
        .bind(&now)
        .bind(candidate.modified)
        .bind(&now)
        .returning_id(&mut *transaction)
        .await
        .context("insert game version")?;

        if let Some(fingerprint) = fingerprint_for(candidate).await {
            db::query(
                "UPDATE game_versions SET archive_hash = ?, updated_at = ?
                 WHERE root_id = ? AND file_path = ?",
            )
            .bind(fingerprint)
            .bind(db::db_time(db::now()))
            .bind(candidate.root_id)
            .bind(&candidate.relative)
            .execute(&mut *transaction)
            .await
            .context("store the archive fingerprint")?;
        }
        Ok((version_id, true, true, remote_storage))
    }
}

/// Uploads an archive to object storage and records the key on its row.
///
/// Failures are logged and leave the row on `local`: the scan itself is not
/// failed and the next scan retries the upload.
async fn publish_archive(state: &AppState, candidate: &Candidate, version_id: i64) {
    let path = candidate.root_path.join(&candidate.relative);
    let identity = format!(
        "{}:{}:{}:{}",
        candidate.root_id, candidate.relative, candidate.size, candidate.modified
    );
    match state
        .transfer
        .storage
        .publish_archive(&identity, &candidate.file_name, &path)
        .await
    {
        Ok(Some(stored)) => {
            if let Err(error) = db::query(
                "UPDATE game_versions SET storage_backend = ?, object_key = ?, etag = ?,
                    updated_at = ? WHERE id = ?",
            )
            .bind(stored.backend.as_str())
            .bind(&stored.key)
            .bind(stored.etag.as_deref())
            .bind(db::db_time(db::now()))
            .bind(version_id)
            .execute(&state.core.pool)
            .await
            {
                tracing::warn!(
                    version = version_id,
                    %error,
                    "uploaded archive but could not record its object key"
                );
            }
        }
        Ok(None) => {}
        Err(error) => {
            tracing::warn!(
                file = %candidate.relative,
                %error,
                "could not upload archive to object storage; keeping the local file"
            );
        }
    }
}

/// Reads the header or container of one ROM version and stores its identity
/// row (v1.0 ROM identification, `.nup` containers).
///
/// Cartridge and disc formats fill `rom_identities`; a `.nup` — recognised by
/// its extension or by the `NUP\x01` magic — fills `nup_identities` instead.
/// Runs after the version row is committed, off the async runtime, and only
/// when the bytes may have changed: a steady-state rescan of an unchanged file
/// reads nothing. A truncated or unrecognised file writes no row and drops a
/// stale one; an I/O error only logs and keeps the last known row. Nothing here
/// can fail the scan.
///
/// Shared by the scanner and the ROM upload path, which both need the row and
/// the identity it returns for their response. A `.nup` has no
/// [`RomIdentityInfo`], so the return value is `None` for one.
async fn record_rom_identity(
    state: &AppState,
    path: &Path,
    version_id: i64,
    changed: bool,
) -> Option<RomIdentityInfo> {
    // Both tables are checked: a file replaced by the other format must be
    // re-identified even though its version row did not move.
    let existing = db::query_scalar::<String>(
        "SELECT identified_at FROM rom_identities WHERE version_id = ?
         UNION ALL
         SELECT identified_at FROM nup_identities WHERE version_id = ?
         LIMIT 1",
    )
    .bind(version_id)
    .bind(version_id)
    .fetch_optional(&state.core.pool)
    .await
    .ok()
    .flatten();
    if !changed && existing.is_some() {
        return None;
    }

    let relative = path.display().to_string();
    let owned = path.to_path_buf();
    let identified = match tokio::task::spawn_blocking(move || identify_indexed_rom(&owned)).await {
        Ok(Ok(identified)) => identified,
        Ok(Err(error)) => {
            tracing::debug!(path = %relative, %error, "could not read the ROM header");
            return None;
        }
        Err(error) => {
            tracing::debug!(path = %relative, %error, "ROM identity task failed");
            return None;
        }
    };
    let Some(identified) = identified else {
        // The extension matched but the bytes are not plausible (truncated or
        // forged): no row beats a row that lies, and a stale row must not
        // survive a replacement.
        drop_identity_rows(state, version_id).await;
        return None;
    };
    match identified {
        IdentifiedRom::Nup(identity) => {
            if let Err(error) = db::query("DELETE FROM rom_identities WHERE version_id = ?")
                .bind(version_id)
                .execute(&state.core.pool)
                .await
            {
                tracing::warn!(version = version_id, %error, "could not drop a stale ROM identity");
            }
            store_nup_identity(state, version_id, &identity).await;
            None
        }
        IdentifiedRom::Cartridge {
            identity,
            canonical_sha256,
            size,
        } => {
            if let Err(error) = db::query("DELETE FROM nup_identities WHERE version_id = ?")
                .bind(version_id)
                .execute(&state.core.pool)
                .await
            {
                tracing::warn!(version = version_id, %error, "could not drop a stale NUP identity");
            }
            store_cartridge_identity(state, version_id, &identity, canonical_sha256, size).await
        }
    }
}

/// Stores the header identity of a cartridge/disc ROM version.
async fn store_cartridge_identity(
    state: &AppState,
    version_id: i64,
    identity: &RomIdentity,
    canonical_sha256: Option<String>,
    size: u64,
) -> Option<RomIdentityInfo> {
    if let Some(digest) = canonical_sha256.as_deref() {
        if canonical_is_raw(identity, size) {
            // The canonical digest IS the SHA-256 of the stored bytes here, so
            // the background content-hash job can skip this row instead of
            // reading the whole ROM a second time.
            if let Err(error) = db::query(
                "UPDATE game_versions SET content_sha256 = ?
                 WHERE id = ? AND content_sha256 IS NULL",
            )
            .bind(digest)
            .bind(version_id)
            .execute(&state.core.pool)
            .await
            {
                tracing::debug!(
                    version = version_id,
                    %error,
                    "could not reuse the canonical ROM hash"
                );
            }
        }
    }

    let now = db::db_time(db::now());
    let stored = db::query(
        "INSERT INTO rom_identities
            (version_id, platform, game_code, header_title, region, revision,
             byte_order, canonical_sha256, confidence, identified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (version_id) DO UPDATE SET
            platform = excluded.platform,
            game_code = excluded.game_code,
            header_title = excluded.header_title,
            region = excluded.region,
            revision = excluded.revision,
            byte_order = excluded.byte_order,
            canonical_sha256 = excluded.canonical_sha256,
            confidence = excluded.confidence,
            identified_at = excluded.identified_at",
    )
    .bind(version_id)
    .bind(identity.platform.id)
    .bind(identity.game_code.as_deref())
    .bind(identity.title.as_deref())
    .bind(identity.region.as_deref())
    .bind(identity.revision.map(i64::from))
    .bind(identity.byte_order.map(byte_order_label))
    .bind(canonical_sha256.as_deref())
    .bind(confidence_label(identity.confidence))
    .bind(&now)
    .execute(&state.core.pool)
    .await;

    match stored {
        Ok(_) => Some(rom_identity_info(identity, canonical_sha256)),
        Err(error) => {
            tracing::warn!(version = version_id, %error, "could not store the ROM identity");
            None
        }
    }
}

/// Stores the `.nup` identity of one version.
async fn store_nup_identity(
    state: &AppState,
    version_id: i64,
    identity: &NupIdentity,
) -> Option<NupIdentityInfo> {
    let info = nup_identity_info(identity);
    let titles = match serde_json::to_string(&info.titles) {
        Ok(titles) => titles,
        Err(error) => {
            tracing::warn!(version = version_id, %error, "could not serialise NUP titles");
            return None;
        }
    };
    let now = db::db_time(db::now());
    let stored = db::query(
        "INSERT INTO nup_identities
            (version_id, format_major, build_id, titles, identified_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (version_id) DO UPDATE SET
            format_major = excluded.format_major,
            build_id = excluded.build_id,
            titles = excluded.titles,
            identified_at = excluded.identified_at",
    )
    .bind(version_id)
    .bind(i64::from(info.format_major))
    .bind(info.build_id.as_deref())
    .bind(&titles)
    .bind(&now)
    .execute(&state.core.pool)
    .await;

    match stored {
        Ok(_) => Some(info),
        Err(error) => {
            tracing::warn!(version = version_id, %error, "could not store the NUP identity");
            None
        }
    }
}

/// Drops the identity rows of one version, in both tables.
async fn drop_identity_rows(state: &AppState, version_id: i64) {
    for statement in [
        "DELETE FROM rom_identities WHERE version_id = ?",
        "DELETE FROM nup_identities WHERE version_id = ?",
    ] {
        if let Err(error) = db::query(statement)
            .bind(version_id)
            .execute(&state.core.pool)
            .await
        {
            tracing::warn!(version = version_id, %error, "could not drop a stale identity");
        }
    }
}

/// Public shape of a `.nup` identity, shared by the API and the scan path.
fn nup_identity_info(identity: &NupIdentity) -> NupIdentityInfo {
    NupIdentityInfo {
        format_major: identity.format_major,
        build_id: identity.build_id.clone(),
        titles: identity
            .titles
            .iter()
            .map(|title| NupTitleInfo {
                kind: title.kind,
                id: title.id_hex.clone(),
                version: title.version,
            })
            .collect(),
    }
}

/// Public shape of a header identity, shared by the API and the scan path.
fn rom_identity_info(identity: &RomIdentity, canonical_sha256: Option<String>) -> RomIdentityInfo {
    RomIdentityInfo {
        platform: identity.platform.id.to_string(),
        game_code: identity.game_code.clone(),
        header_title: identity.title.clone(),
        region: identity.region.clone(),
        revision: identity.revision,
        byte_order: identity
            .byte_order
            .map(|order| byte_order_label(order).to_string()),
        canonical_sha256,
        confidence: confidence_label(identity.confidence).to_string(),
    }
}

/// One ROM file that was successfully identified.
enum IdentifiedRom {
    /// Cartridge or disc image read from its header.
    Cartridge {
        identity: RomIdentity,
        canonical_sha256: Option<String>,
        size: u64,
    },
    /// Format 1 `.nup` container.
    Nup(NupIdentity),
}

/// Identifies one ROM file, choosing the NUP reader or the cartridge header
/// reader from the extension or the bytes themselves.
fn identify_indexed_rom(path: &Path) -> std::io::Result<Option<IdentifiedRom>> {
    if is_nup_container(path)? {
        return Ok(nup::identify(path)?.map(IdentifiedRom::Nup));
    }
    Ok(
        identify_rom_file(path)?.map(|(identity, canonical_sha256, size)| {
            IdentifiedRom::Cartridge {
                identity,
                canonical_sha256,
                size,
            }
        }),
    )
}

/// Whether `path` is a `.nup`, by extension or by its `NUP\x01` magic.
///
/// The content is the authority: a container renamed to another ROM extension
/// is still read as one, and a `.nup` that is not a container is rejected by
/// the reader rather than guessed from its name.
fn is_nup_container(path: &Path) -> std::io::Result<bool> {
    if path
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case("nup"))
    {
        return Ok(true);
    }
    let mut magic = [0_u8; 4];
    let mut file = File::open(path)?;
    match file.read_exact(&mut magic) {
        Ok(()) => Ok(magic == *b"NUP\x01"),
        Err(error) if error.kind() == std::io::ErrorKind::UnexpectedEof => Ok(false),
        Err(error) => Err(error),
    }
}

/// Reads the header identity and canonical digest of one ROM file.
///
/// `identify` reads at most 64 KiB. The canonical hash streams the file in
/// 64 KiB chunks and only runs once a header was found, so an unrecognised
/// multi-gigabyte disc image is never read end to end.
fn identify_rom_file(path: &Path) -> std::io::Result<Option<(RomIdentity, Option<String>, u64)>> {
    let Some(identity) = ludex_core::rom_identity::identify(path)? else {
        return Ok(None);
    };
    let canonical_sha256 = ludex_core::rom_identity::canonical_sha256(path)?;
    let size = std::fs::metadata(path)?.len();
    Ok(Some((identity, canonical_sha256, size)))
}

/// Whether the canonical digest of `identity` is also the SHA-256 of the raw
/// file bytes, so it can fill `game_versions.content_sha256`.
///
/// True for every raw-stream format, for a big-endian N64 dump and for an SNES
/// image without a 512-byte copier header. A byte- or word-swapped N64 dump and
/// a copier-prefixed SNES image keep `content_sha256` to the background job:
/// their canonical digest describes the normalised bytes, not the stored ones.
fn canonical_is_raw(identity: &RomIdentity, size: u64) -> bool {
    match identity.platform.id {
        "n64" => identity.byte_order == Some(ByteOrder::BigEndian),
        "snes" => size % 1024 != 512,
        _ => true,
    }
}

fn byte_order_label(order: ByteOrder) -> &'static str {
    match order {
        ByteOrder::BigEndian => "bigEndian",
        ByteOrder::ByteSwapped => "byteSwapped",
        ByteOrder::WordSwapped => "wordSwapped",
    }
}

fn confidence_label(confidence: Confidence) -> &'static str {
    match confidence {
        Confidence::Guess => "guess",
        Confidence::Likely => "likely",
        Confidence::Certain => "certain",
    }
}

/// Cheap archive fingerprint for a discovered file, computed off the async
/// runtime. A failure is logged and leaves the row without a fingerprint: the
/// file is still indexed and update detection falls back to version ids.
async fn fingerprint_for(candidate: &Candidate) -> Option<String> {
    let path = candidate.root_path.join(&candidate.relative);
    let relative = candidate.relative.clone();
    match tokio::task::spawn_blocking(move || ludex_core::archive_fingerprint(&path)).await {
        Ok(Ok(value)) => Some(value),
        Ok(Err(error)) => {
            tracing::debug!(path = %relative, error = %error, "could not fingerprint archive");
            None
        }
        Err(error) => {
            tracing::debug!(path = %relative, error = %error, "fingerprint task failed");
            None
        }
    }
}

/// Fill fingerprints for rows indexed before the column existed (or whose
/// archive was unreadable during a previous scan). Bounded per scan so a huge
/// library does not turn every scan into a full read pass.
async fn backfill_fingerprints(state: &AppState) -> i64 {
    let rows = db::query_as::<(i64, String, String)>(
        "SELECT v.id, v.file_path, r.path
         FROM game_versions v
         JOIN library_roots r ON r.id = v.root_id
         WHERE v.archive_hash IS NULL AND v.missing = 0 AND v.root_unavailable = 0
           AND r.available = 1
         LIMIT 200",
    )
    .fetch_all(&state.core.pool)
    .await
    .unwrap_or_default();

    let mut updated = 0;
    for (id, relative, root_path) in rows {
        let path = PathBuf::from(root_path).join(&relative);
        let relative_for_log = relative.clone();
        let fingerprint = match tokio::task::spawn_blocking(move || {
            ludex_core::archive_fingerprint(&path)
        })
        .await
        {
            Ok(Ok(value)) => value,
            Ok(Err(error)) => {
                tracing::debug!(path = %relative_for_log, error = %error, "could not fingerprint archive");
                continue;
            }
            Err(error) => {
                tracing::debug!(path = %relative_for_log, error = %error, "fingerprint task failed");
                continue;
            }
        };
        let result = db::query(
            "UPDATE game_versions SET archive_hash = ?, updated_at = COALESCE(updated_at, indexed_at) WHERE id = ?",
        )
        .bind(fingerprint)
        .bind(id)
        .execute(&state.core.pool)
        .await;
        match result {
            Ok(_) => updated += 1,
            Err(error) => tracing::debug!(error = %error, "could not store archive fingerprint"),
        }
    }
    updated
}

/// Marks versions of scanned, available roots as missing when they vanished.
///
/// Versions under an unavailable root are never touched: the disk is gone, not
/// the game. A targeted scan only considers the roots it walked.
async fn mark_missing(
    state: &AppState,
    seen: &HashSet<(i64, String)>,
    scanned_roots: &[i64],
    started_at: chrono::DateTime<chrono::Utc>,
) -> Result<i64> {
    if scanned_roots.is_empty() {
        return Ok(0);
    }
    let placeholders = std::iter::repeat_n("?", scanned_roots.len())
        .collect::<Vec<_>>()
        .join(",");
    let query = format!(
        "SELECT v.id, v.game_id, v.file_path, v.root_id, v.indexed_at
         FROM game_versions v
         JOIN library_roots r ON r.id = v.root_id
         WHERE v.missing = 0 AND v.root_unavailable = 0 AND r.available = 1
           AND v.root_id IN ({placeholders})"
    );
    let mut request = db::query_as::<(i64, i64, String, Option<i64>, String)>(&query);
    for id in scanned_roots {
        request = request.bind(id);
    }
    let rows = request
        .fetch_all(&state.core.pool)
        .await
        .context("list indexed versions")?;

    let mut removed = 0;
    for (id, game_id, file_path, root_id, indexed_at) in rows {
        let Some(root_id) = root_id else {
            continue;
        };
        if seen.contains(&(root_id, file_path.clone())) {
            continue;
        }
        // A row indexed while we were walking the disk (an ingest, a manual
        // insert) was never part of the snapshot this scan compares against.
        // The old code marked it missing, hiding a freshly added game.
        if db::parse_time(&indexed_at).is_none_or(|at| at >= started_at) {
            continue;
        }
        db::query("UPDATE game_versions SET missing = 1 WHERE id = ?")
            .bind(id)
            .execute(&state.core.pool)
            .await
            .context("mark version missing")?;
        state.core.events.emit(
            Event::new(actions::GAME_DELETED, Actor::System)
                .target("game", game_id.to_string())
                .metadata(serde_json::json!({
                    "filePath": file_path,
                    "rootId": root_id,
                    "source": "scan",
                })),
        );
        removed += 1;
    }
    Ok(removed)
}

async fn enrich_batch(state: AppState, game_ids: Vec<i64>) {
    use futures_util::StreamExt;
    // `enrich_game` filters the provider chain for ROM entries: only external
    // ROM metadata plugins (or the local gamelist) apply.
    futures_util::stream::iter(game_ids)
        .for_each_concurrent(2, |game_id| {
            let state = state.clone();
            async move {
                crate::metadata::enrich_game(&state, game_id).await;
                let mut status = state.catalog.scan.write().await;
                status.metadata_pending = (status.metadata_pending - 1).max(0);
            }
        })
        .await;
}

fn discover_root(root: &Path, root_id: i64, kind: &str) -> Result<Discovered> {
    if !root.is_dir() {
        return Ok(Discovered {
            available: false,
            error: Some("path is missing or not a directory".to_string()),
            candidates: Vec::new(),
        });
    }
    let rom_root = kind == "rom";
    let gamelist = if rom_root {
        read_gamelist(root)
    } else {
        HashMap::new()
    };
    let mut candidates = Vec::new();
    let mut primary_stems: HashSet<(String, String)> = HashSet::new();
    for entry in WalkDir::new(root)
        .max_depth(if rom_root { MAX_DEPTH + 2 } else { MAX_DEPTH })
        .follow_links(false)
        .into_iter()
        .filter_entry(keep_entry)
        .filter_map(Result::ok)
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let Some(mut candidate) = candidate_from_entry(root, &entry, kind) else {
            continue;
        };
        if rom_root {
            let lower = candidate.file_name.to_ascii_lowercase();
            let extension = lower.rsplit_once('.').map(|(_, extension)| extension);
            if matches!(extension, Some("cue" | "gdi" | "chd")) {
                if let Some((parent, stem)) = split_stem(&candidate.relative) {
                    primary_stems.insert((parent, stem));
                }
            }
            let key = candidate
                .relative
                .trim_start_matches("./")
                .to_ascii_lowercase();
            candidate.gamelist = gamelist
                .get(&key)
                .cloned()
                .or_else(|| gamelist.get(&lower).cloned());
        }
        candidate.root_id = root_id;
        candidates.push(candidate);
    }
    if rom_root {
        // Never index both a disc descriptor and its track file as two games.
        candidates.retain(|candidate| {
            let lower = candidate.file_name.to_ascii_lowercase();
            let extension = lower.rsplit_once('.').map(|(_, extension)| extension);
            if !matches!(extension, Some("bin" | "iso")) {
                return true;
            }
            let Some((parent, stem)) = split_stem(&candidate.relative) else {
                return true;
            };
            !primary_stems.contains(&(parent, stem))
        });
        // Prefer one file per ROM when several descriptors point at the same
        // disc; `rom_rank` orders cue/gdi ahead of bin/iso.
        candidates.sort_by(|left, right| {
            left.relative
                .cmp(&right.relative)
                .then_with(|| rom_rank(&left.file_name).cmp(&rom_rank(&right.file_name)))
        });
    } else {
        candidates.sort_by(|left, right| left.relative.cmp(&right.relative));
    }
    Ok(Discovered {
        available: true,
        error: None,
        candidates,
    })
}

fn split_stem(relative: &str) -> Option<(String, String)> {
    let (parent, name) = relative.rsplit_once('/').unwrap_or(("", relative));
    let stem = name.rsplit_once('.').map_or(name, |(stem, _)| stem);
    Some((parent.to_ascii_lowercase(), stem.to_ascii_lowercase()))
}

/// Reads `gamelist.xml` from a ROM root, keyed by normalised relative path.
fn read_gamelist(root: &Path) -> HashMap<String, GamelistEntry> {
    let path = root.join("gamelist.xml");
    let Ok(text) = std::fs::read_to_string(path) else {
        return HashMap::new();
    };
    parse_gamelist(&text)
        .into_iter()
        .map(|entry| {
            let key = entry
                .path
                .trim_start_matches("./")
                .replace('\\', "/")
                .to_ascii_lowercase();
            (key, entry)
        })
        .collect()
}

/// Test-only convenience wrapper returning relative candidates.
#[cfg(test)]
fn discover(root: &Path) -> Result<Vec<Candidate>> {
    Ok(discover_root(root, 0, "game")?.candidates)
}

#[cfg(test)]
fn discover_roms(root: &Path) -> Result<Vec<Candidate>> {
    Ok(discover_root(root, 0, "rom")?.candidates)
}

/// Drops archives that are byte-identical mirrors in several roots.
///
/// Hashing every archive on every scan would be prohibitively expensive on a
/// multi-terabyte library, so only candidates that share a file name and size
/// across roots are hashed. Returns the kept candidates and how many were
/// skipped.
fn dedupe_across_roots(candidates: Vec<Candidate>) -> (Vec<Candidate>, Vec<(i64, String)>) {
    let mut groups: HashMap<(String, i64), Vec<usize>> = HashMap::new();
    for (index, candidate) in candidates.iter().enumerate() {
        groups
            .entry((candidate.file_name.to_ascii_lowercase(), candidate.size))
            .or_default()
            .push(index);
    }

    let mut dropped: HashSet<usize> = HashSet::new();
    for indexes in groups.values() {
        let roots: HashSet<i64> = indexes
            .iter()
            .map(|index| candidates[*index].root_id)
            .collect();
        if roots.len() < 2 {
            continue;
        }
        let mut kept_hash: Option<String> = None;
        for index in indexes {
            if dropped.contains(index) {
                continue;
            }
            let candidate = &candidates[*index];
            let Some(hash) = candidate.content_hash.clone().or_else(|| {
                let path = candidate.root_path.join(&candidate.relative);
                hash_file(&path).ok().map(|(_, hash)| hash)
            }) else {
                continue;
            };
            match &kept_hash {
                None => kept_hash = Some(hash),
                Some(known) if *known == hash => {
                    dropped.insert(*index);
                    tracing::debug!(
                        path = %candidate.relative,
                        root_id = candidate.root_id,
                        "skipping mirrored archive"
                    );
                }
                Some(_) => {}
            }
        }
    }

    let mut kept = Vec::with_capacity(candidates.len() - dropped.len());
    let mut skipped = Vec::with_capacity(dropped.len());
    for (index, candidate) in candidates.into_iter().enumerate() {
        if dropped.contains(&index) {
            skipped.push((candidate.root_id, candidate.relative));
        } else {
            kept.push(candidate);
        }
    }
    (kept, skipped)
}

/// Streaming SHA-256 of a file, with its size.
pub fn hash_file(path: &Path) -> std::io::Result<(u64, String)> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0_u8; HASH_BUFFER_BYTES];
    let mut size = 0_u64;
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
        size += read as u64;
    }
    Ok((size, hex::encode(hasher.finalize())))
}

/// Best-effort early-access detection from the file name.
fn looks_early_access(file_name: &str) -> bool {
    let lowered = file_name.to_ascii_lowercase();
    lowered.contains("(ea)")
        || lowered.contains("early access")
        || lowered.contains("(earlyaccess)")
}

fn keep_entry(entry: &DirEntry) -> bool {
    if entry.depth() == 0 {
        return true;
    }
    let name = entry.file_name().to_string_lossy();
    if name.starts_with('.') || is_staging_dir_name(&name) {
        return false;
    }
    if entry.file_type().is_dir() {
        let lowered = name.to_ascii_lowercase();
        if BLOCKED_DIRECTORIES.contains(&lowered.as_str()) {
            return false;
        }
    }
    true
}

/// Staging folders written by the desktop installer (#225):
/// `.slug.staging-<8 hex>` and the legacy `slug-staging-<8 hex>`.
///
/// A local copy of the desktop predicate: the server crate does not depend on
/// the desktop app, and a half-written install must never be indexed as a
/// game. Deliberately narrow: the suffix must be exactly eight hexadecimal
/// characters.
fn is_staging_dir_name(name: &str) -> bool {
    let name = name.strip_prefix('.').unwrap_or(name);
    let lowered = name.to_ascii_lowercase();
    let separator = [".staging-", "-staging-"]
        .iter()
        .filter_map(|separator| lowered.rfind(separator))
        .max();
    let Some(index) = separator else {
        return false;
    };
    if index == 0 {
        return false;
    }
    let Some(suffix) = name.get(index + ".staging-".len()..) else {
        return false;
    };
    suffix.len() == 8 && suffix.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn candidate_from_entry(root: &Path, entry: &DirEntry, kind: &str) -> Option<Candidate> {
    candidate_from_path(root, entry.path(), kind)
}

/// Counts the files a scan of `root` would inspect, using the scanner's own
/// filters (blocked directories, minimum sizes, archive/ROM extensions).
///
/// Used by the Library Health Center to compare the index with what is really
/// on disk (#165). It only stats files: nothing is hashed or written.
#[must_use]
pub fn count_indexable_files(root: &Path, kind: &str) -> usize {
    if !root.is_dir() {
        return 0;
    }
    let rom_root = kind == "rom";
    WalkDir::new(root)
        .max_depth(if rom_root { MAX_DEPTH + 2 } else { MAX_DEPTH })
        .follow_links(false)
        .into_iter()
        .filter_entry(keep_entry)
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_file())
        .filter(|entry| candidate_from_entry(root, entry, kind).is_some())
        .count()
}

fn candidate_from_path(root: &Path, path: &Path, kind: &str) -> Option<Candidate> {
    let file_name = path.file_name()?.to_str()?.to_string();
    let rom = kind == "rom";
    if rom && !is_rom_path(&file_name) {
        return None;
    }
    let platform = if rom {
        detect_platform(&file_name)
    } else {
        None
    };
    let is_executable = !rom
        && path
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| extension.eq_ignore_ascii_case("exe"));
    if !rom && !is_executable && !is_archive_path(path) {
        return None;
    }
    let lowered = file_name.to_ascii_lowercase();
    if lowered.ends_with(".part") || lowered.ends_with(".tmp") {
        return None;
    }
    if is_executable && (lowered.starts_with("unins") || lowered.starts_with("uninstall")) {
        return None;
    }
    let metadata = path.metadata().ok()?;
    if !metadata.is_file() {
        return None;
    }
    let size = metadata.len();
    if rom && size < MIN_ROM_BYTES {
        return None;
    }
    if !rom && !is_executable && size < MIN_ARCHIVE_BYTES {
        return None;
    }
    let relative = relative_path(root, path)?;
    let modified = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|duration| i64::try_from(duration.as_nanos()).unwrap_or(i64::MAX))
        .unwrap_or(0);
    let parsed = if rom {
        let title = clean_rom_title(&file_name);
        ParsedName {
            title: title.clone(),
            year: None,
            version: None,
            tags: Vec::new(),
            sort_title: title.clone(),
            slug: ludex_core::slug::slugify(&title),
        }
    } else {
        parse_filename(&file_name)
    };
    Some(Candidate {
        root_id: 0,
        root_path: root.to_path_buf(),
        relative,
        file_name: file_name.clone(),
        size: i64::try_from(size).unwrap_or(i64::MAX),
        modified,
        parsed,
        content_hash: None,
        kind: if rom { "rom" } else { "game" }.to_string(),
        platform: platform.map(|platform| platform.id.to_string()),
        gamelist: None,
    })
}

/// Indexes one archive that was just written into the ingest library root and
/// returns `(game_id, version_id)`.
///
/// Used by resumable uploads so their result is downloadable immediately
/// instead of waiting for the next scheduled scan. Enrichment still happens in
/// the background, like a normal scan.
pub async fn index_uploaded_archive(state: &AppState, path: &Path) -> Result<(i64, i64)> {
    let roots = roots::enabled(&state.core.pool).await?;
    let root = roots
        .iter()
        .find(|root| Path::new(&root.path) == state.core.config.games_dir)
        .or_else(|| roots.first())
        .context("no enabled library root for uploads")?;
    let root_path = PathBuf::from(&root.path);
    let mut candidate = candidate_from_path(&root_path, path, "game")
        .context("uploaded file is not an indexable archive")?;
    candidate.root_id = root.id;
    let outcome = process_candidate(state, &candidate).await?;
    let _ = crate::content_hash::schedule(state, 0);
    if outcome.game_created {
        announce_ingest(state, outcome.game_id).await;
    }
    Ok((outcome.game_id, outcome.version_id))
}

/// Indexes one ROM that was just written into a `kind = "rom"` library root
/// and returns `(game_id, version_id, rom_identity)`.
///
/// Shares the scanner's grouping, game/version upsert and header identity so a
/// re-upload of the same title joins the game row a scan would have created,
/// and the returned identity is the one stored in `rom_identities`.
pub async fn index_uploaded_rom(
    state: &AppState,
    root: &LibraryRoot,
    path: &Path,
) -> Result<(i64, i64, Option<RomIdentityInfo>)> {
    let root_path = PathBuf::from(&root.path);
    let mut candidate = candidate_from_path(&root_path, path, "rom")
        .context("uploaded file is not an indexable ROM")?;
    candidate.root_id = root.id;
    let outcome = process_candidate(state, &candidate).await?;
    if outcome.game_created {
        announce_ingest(state, outcome.game_id).await;
    }
    Ok((outcome.game_id, outcome.version_id, outcome.rom_identity))
}

/// Emits `game.ingested` and enriches a newly created uploaded game in the
/// background, like a scan would.
async fn announce_ingest(state: &AppState, game_id: i64) {
    let title = db::query_scalar::<String>("SELECT title FROM games WHERE id = ?")
        .bind(game_id)
        .fetch_optional(&state.core.pool)
        .await
        .ok()
        .flatten()
        .unwrap_or_default();
    state.core.events.emit(
        Event::new(actions::GAME_INGESTED, Actor::System)
            .target("game", game_id.to_string())
            .metadata(serde_json::json!({ "title": title, "source": "upload" })),
    );
    let state = state.clone();
    tokio::spawn(async move {
        crate::metadata::enrich_game(&state, game_id).await;
    });
}

/// Returns the path relative to the library root, using `/` separators.
#[must_use]
pub fn relative_path(root: &Path, path: &Path) -> Option<String> {
    let relative = path.strip_prefix(root).ok()?;
    let mut parts = Vec::new();
    for component in relative.components() {
        parts.push(component.as_os_str().to_str()?.to_string());
    }
    (!parts.is_empty()).then(|| parts.join("/"))
}

/// Resolves a database `file_path` inside the library root, rejecting traversal.
#[must_use]
pub fn resolve_relative(root: &Path, relative: &str) -> Option<PathBuf> {
    let mut path = root.to_path_buf();
    for part in relative.split('/') {
        if part.is_empty() || part == "." || part == ".." {
            return None;
        }
        path.push(part);
    }
    path.starts_with(root).then_some(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn touch(path: &Path, size: u64) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).expect("mkdir");
        }
        let file = fs::File::create(path).expect("create");
        file.set_len(size).expect("size");
    }

    #[test]
    fn discovery_skips_junk_and_respects_depth() {
        let temp = tempfile::tempdir().expect("tempdir");
        let root = temp.path();
        touch(&root.join("Hades (2020).zip"), MIN_ARCHIVE_BYTES + 1);
        touch(&root.join("Hades (2020) v1.1.zip"), MIN_ARCHIVE_BYTES + 1);
        touch(&root.join("tiny.zip"), 1024);
        touch(&root.join("notes.txt"), MIN_ARCHIVE_BYTES * 2);
        touch(&root.join("Portable.exe"), 1024);
        touch(&root.join("unins000.exe"), 1024);
        touch(&root.join("Redist/dependency.zip"), MIN_ARCHIVE_BYTES * 2);
        touch(&root.join(".hidden/secret.zip"), MIN_ARCHIVE_BYTES * 2);
        touch(
            &root.join("Game/too/deep/nested.zip"),
            MIN_ARCHIVE_BYTES + 1,
        );

        let candidates = discover(root).expect("discover");
        let names: Vec<&str> = candidates
            .iter()
            .map(|candidate| candidate.file_name.as_str())
            .collect();
        assert!(names.contains(&"Hades (2020).zip"), "{names:?}");
        assert!(names.contains(&"Hades (2020) v1.1.zip"), "{names:?}");
        assert!(names.contains(&"Portable.exe"), "{names:?}");
        assert!(!names.contains(&"tiny.zip"), "{names:?}");
        assert!(!names.contains(&"notes.txt"), "{names:?}");
        assert!(!names.contains(&"unins000.exe"), "{names:?}");
        assert!(!names.contains(&"dependency.zip"), "{names:?}");
        assert!(!names.contains(&"secret.zip"), "{names:?}");
        assert!(!names.contains(&"nested.zip"), "{names:?}");
    }

    #[test]
    fn missing_roots_are_reported_unavailable() {
        let temp = tempfile::tempdir().expect("tempdir");
        let discovered = discover_root(&temp.path().join("gone"), 1, "game").expect("discover");
        assert!(!discovered.available);
        assert!(discovered.candidates.is_empty());
        assert!(discovered.error.is_some());
    }

    #[test]
    fn mirrored_archives_are_deduped_by_content_hash() {
        let first = tempfile::tempdir().expect("tempdir");
        let second = tempfile::tempdir().expect("tempdir");
        touch(
            &first.path().join("Hades (2020).zip"),
            MIN_ARCHIVE_BYTES + 1,
        );
        touch(
            &second.path().join("Hades (2020).zip"),
            MIN_ARCHIVE_BYTES + 1,
        );
        let mut candidates = discover(first.path()).expect("first");
        candidates.extend(discover(second.path()).expect("second"));
        candidates[0].root_id = 1;
        candidates[1].root_id = 2;

        let (kept, skipped) = dedupe_across_roots(candidates);
        assert_eq!(skipped.len(), 1);
        assert_eq!(skipped[0].0, 2);
        assert_eq!(kept.len(), 1);
        assert_eq!(kept[0].root_id, 1);
    }

    #[test]
    fn same_name_different_content_is_kept_twice() {
        let first = tempfile::tempdir().expect("tempdir");
        let second = tempfile::tempdir().expect("tempdir");
        let left = first.path().join("Hades (2020).zip");
        let right = second.path().join("Hades (2020).zip");
        touch(&left, MIN_ARCHIVE_BYTES + 1);
        touch(&right, MIN_ARCHIVE_BYTES + 2);
        // Same size, different bytes: same size is required to trigger hashing.
        let size = MIN_ARCHIVE_BYTES as usize + 1;
        fs::write(&left, vec![1_u8; size]).expect("write left");
        fs::write(&right, vec![2_u8; size]).expect("write right");
        let mut candidates = discover(first.path()).expect("first");
        candidates.extend(discover(second.path()).expect("second"));
        candidates[0].root_id = 1;
        candidates[1].root_id = 2;
        assert_eq!(candidates[0].size, candidates[1].size);

        let (kept, skipped) = dedupe_across_roots(candidates);
        assert!(skipped.is_empty());
        assert_eq!(kept.len(), 2);
    }

    #[test]
    fn early_access_is_detected_from_file_names() {
        assert!(looks_early_access("Upcoming (2024) (EA).zip"));
        assert!(looks_early_access("Game (Early Access).zip"));
        assert!(!looks_early_access("Hades (2020).zip"));
    }

    #[test]
    fn staging_folder_names_are_recognised() {
        assert!(is_staging_dir_name(".hades.staging-7719566e"));
        assert!(is_staging_dir_name("hades.staging-7719566e"));
        assert!(is_staging_dir_name("hades-staging-7719566e"));
        assert!(is_staging_dir_name(
            "uncharted-legacy-of-thieves-collection.staging-38817712"
        ));
        assert!(is_staging_dir_name("Hades-Staging-7719566E"));
        for name in [
            "hades",
            "staging",
            "Hades (2020)",
            ".staging-7719566e",
            "hades.staging-7719566",
            "hades.staging-7719566ef",
            "hades.staging-zzzzzzzz",
        ] {
            assert!(!is_staging_dir_name(name), "{name} must not match");
        }
    }

    #[test]
    fn staging_folders_are_never_indexed() {
        let temp = tempfile::tempdir().expect("tempdir");
        let root = temp.path();
        touch(&root.join("Hades (2020).zip"), MIN_ARCHIVE_BYTES + 1);
        // A finished install next to a leftover staging copy (#225): only the
        // real archive may be discovered.
        touch(
            &root.join("hades-staging-7719566e/Hades.zip"),
            MIN_ARCHIVE_BYTES + 1,
        );
        touch(
            &root.join(".hades.staging-deadbeef/Hades.zip"),
            MIN_ARCHIVE_BYTES + 1,
        );

        let candidates = discover(root).expect("discover");
        let names: Vec<&str> = candidates
            .iter()
            .map(|candidate| candidate.file_name.as_str())
            .collect();
        assert_eq!(names, vec!["Hades (2020).zip"], "{names:?}");
        assert_eq!(count_indexable_files(root, "game"), 1);
    }

    #[test]
    fn versions_of_the_same_title_share_a_group() {
        let first = parse_filename("Hades (2020).zip");
        let second = parse_filename("Hades (2020) v1.1.zip");
        assert_eq!(grouping_key(&first), grouping_key(&second));
        assert_eq!(first.year, Some(2020));
        assert_eq!(second.version.as_deref(), Some("1.1"));
    }

    #[test]
    fn relative_paths_roundtrip_and_reject_traversal() {
        let root = Path::new("/library");
        let relative = relative_path(root, &root.join("Game/Sub/file.zip")).expect("relative");
        assert_eq!(relative, "Game/Sub/file.zip");
        assert_eq!(
            resolve_relative(root, &relative).as_deref(),
            Some(root.join("Game/Sub/file.zip").as_path())
        );
        assert!(resolve_relative(root, "../etc/passwd").is_none());
        assert!(resolve_relative(root, "/etc/passwd").is_none());
        assert!(resolve_relative(root, "Game//file.zip").is_none());
    }

    #[test]
    fn scan_requests_merge_to_the_broadest_scope() {
        assert_eq!(
            ScanRequest::root(3).merge(ScanRequest::root(3)).root_id,
            Some(3)
        );
        assert_eq!(
            ScanRequest::root(3).merge(ScanRequest::root(4)).root_id,
            None
        );
        assert_eq!(ScanRequest::root(3).merge(ScanRequest::all()).root_id, None);
        assert_eq!(ScanRequest::all().merge(ScanRequest::root(3)).root_id, None);
    }

    #[tokio::test]
    async fn scan_publishes_archives_and_records_the_object_key() {
        let temp = tempfile::tempdir().expect("tempdir");
        let games = temp.path().join("games");
        let data = temp.path().join("data");
        let media = temp.path().join("media");
        for directory in [&games, &data, &media] {
            fs::create_dir_all(directory).expect("mkdir");
        }
        touch(&games.join("Hades (2020).zip"), MIN_ARCHIVE_BYTES + 1);

        let config = crate::config::Config::for_local(games, data, media);
        let (scan_tx, _scan_rx) = mpsc::channel(1);
        let mut state = crate::state::AppState::for_tests(config, scan_tx).await;
        state.set_storage(crate::storage::ArchiveStorage::from_store(
            std::sync::Arc::new(object_store::memory::InMemory::new()),
        ));

        run_scan(&state, ScanRequest::all()).await;
        let (game_id, backend, key, etag): (i64, String, Option<String>, Option<String>) =
            db::query_as(
                "SELECT game_id, storage_backend, object_key, etag FROM game_versions LIMIT 1",
            )
            .fetch_one(&state.core.pool)
            .await
            .expect("indexed version");
        assert_eq!(backend, "s3");
        let key = key.expect("object key");
        assert!(key.starts_with("archives/"), "{key}");
        assert!(etag.is_some());

        // A second scan is a no-op: the row keeps pointing at the same object.
        run_scan(&state, ScanRequest::all()).await;
        let after: Option<String> =
            db::query_scalar("SELECT object_key FROM game_versions WHERE game_id = ? LIMIT 1")
                .bind(game_id)
                .fetch_one(&state.core.pool)
                .await
                .expect("row");
        assert_eq!(after.as_deref(), Some(key.as_str()));

        let object = state
            .transfer
            .storage
            .open(&key, None)
            .await
            .expect("uploaded object");
        assert_eq!(object.size, MIN_ARCHIVE_BYTES + 1);
    }

    #[test]
    fn rom_discovery_detects_platforms_and_prefers_descriptors() {
        let temp = tempfile::tempdir().expect("tempdir");
        let root = temp.path();
        touch(&root.join("Chrono Trigger (USA).sfc"), 4096);
        touch(&root.join("Final Fantasy VII (USA).cue"), 128);
        touch(&root.join("Final Fantasy VII (USA).bin"), 4096);
        touch(&root.join("Metal Slug.zip"), 4096);
        touch(&root.join("notes.txt"), 4096);
        touch(&root.join("gamelist.xml"), 512);

        let candidates = discover_roms(root).expect("discover roms");
        let names: Vec<&str> = candidates
            .iter()
            .map(|candidate| candidate.file_name.as_str())
            .collect();
        assert!(names.contains(&"Chrono Trigger (USA).sfc"), "{names:?}");
        assert!(names.contains(&"Final Fantasy VII (USA).cue"), "{names:?}");
        assert!(names.contains(&"Metal Slug.zip"), "{names:?}");
        assert!(!names.contains(&"Final Fantasy VII (USA).bin"), "{names:?}");
        assert!(!names.contains(&"notes.txt"), "{names:?}");
        assert!(!names.contains(&"gamelist.xml"), "{names:?}");
        let chrono = candidates
            .iter()
            .find(|candidate| candidate.file_name.starts_with("Chrono"))
            .unwrap();
        assert_eq!(chrono.platform.as_deref(), Some("snes"));
        assert_eq!(chrono.kind, "rom");
    }

    #[tokio::test]
    async fn scan_indexes_a_rom_root_with_gamelist_metadata() {
        let temp = tempfile::tempdir().expect("tempdir");
        let games = temp.path().join("roms");
        let data = temp.path().join("data");
        let media = temp.path().join("media");
        for directory in [&games, &data, &media] {
            fs::create_dir_all(directory).expect("mkdir");
        }
        touch(&games.join("Chrono Trigger (USA).sfc"), 4096);
        fs::write(
            games.join("gamelist.xml"),
            r#"<?xml version="1.0"?>
            <gameList><game>
              <path>./Chrono Trigger (USA).sfc</path>
              <name>Chrono Trigger</name>
              <desc>A time travel RPG.</desc>
              <developer>Square</developer>
              <genre>Role-Playing</genre>
            </game></gameList>"#,
        )
        .expect("gamelist");

        let config = crate::config::Config::for_local(games, data, media);
        let (scan_tx, _scan_rx) = mpsc::channel(1);
        let state = crate::state::AppState::for_tests(config, scan_tx).await;
        db::query("UPDATE library_roots SET kind = 'rom'")
            .execute(&state.core.pool)
            .await
            .expect("mark rom root");

        run_scan(&state, ScanRequest::all()).await;
        let (title, kind, platform, description, genres): (
            String,
            String,
            Option<String>,
            Option<String>,
            String,
        ) = db::query_as(
            "SELECT title, kind, platform, description, genres_json FROM games LIMIT 1",
        )
        .fetch_one(&state.core.pool)
        .await
        .expect("indexed rom");
        assert_eq!(title, "Chrono Trigger");
        assert_eq!(kind, "rom");
        assert_eq!(platform.as_deref(), Some("snes"));
        assert_eq!(description.as_deref(), Some("A time travel RPG."));
        assert!(genres.contains("Role-Playing"), "{genres}");

        // A second scan does not duplicate the game.
        run_scan(&state, ScanRequest::all()).await;
        let count: i64 = db::query_scalar("SELECT COUNT(*) FROM games")
            .fetch_one(&state.core.pool)
            .await
            .expect("count");
        assert_eq!(count, 1);
    }

    #[test]
    fn hash_file_is_stable() {
        let temp = tempfile::tempdir().expect("tempdir");
        let path = temp.path().join("file.bin");
        fs::write(&path, b"ludex").expect("write");
        let (size, hash) = hash_file(&path).expect("hash");
        assert_eq!(size, 5);
        assert_eq!(
            hash,
            "44e01fcd380808bc2738f7bfa8bd7b5ef9f387536083fa67215a3f171c9b702e".to_string()
        );
    }

    /// Big-endian synthetic N64 image with a forged but plausible header.
    fn n64_rom(revision: u8, len: usize) -> Vec<u8> {
        let mut rom = vec![0_u8; len];
        rom[0..4].copy_from_slice(&[0x80, 0x37, 0x12, 0x40]);
        rom[0x20..0x2D].copy_from_slice(b"MYSTERY QUEST");
        rom[0x2D..0x34].fill(b' ');
        rom[0x3B..0x3F].copy_from_slice(b"NZLE");
        rom[0x3F] = revision;
        for (index, byte) in rom[0x40..].iter_mut().enumerate() {
            *byte = (index % 241) as u8;
        }
        rom
    }

    /// Synthetic GBA cartridge: title at 0xA0, game code at 0xAC, revision at
    /// 0xBC.
    fn gba_rom() -> Vec<u8> {
        let mut rom = vec![0_u8; 0x200];
        rom[0xA0..0xAC].copy_from_slice(b"EMERALD\0\0\0\0\0");
        rom[0xAC..0xB0].copy_from_slice(b"AXVE");
        rom[0xBC] = 3;
        rom
    }

    async fn rom_root() -> (tempfile::TempDir, AppState) {
        let temp = tempfile::tempdir().expect("tempdir");
        let roms = temp.path().join("roms");
        let data = temp.path().join("data");
        let media = temp.path().join("media");
        for directory in [&roms, &data, &media] {
            fs::create_dir_all(directory).expect("mkdir");
        }
        let config = crate::config::Config::for_local(roms, data, media);
        let (scan_tx, _scan_rx) = mpsc::channel(1);
        let state = crate::state::AppState::for_tests(config, scan_tx).await;
        db::query("UPDATE library_roots SET kind = 'rom'")
            .execute(&state.core.pool)
            .await
            .expect("mark rom root");
        (temp, state)
    }

    #[tokio::test]
    async fn scan_records_rom_identities_from_the_header_bytes() {
        let (temp, state) = rom_root().await;
        let roms = temp.path().join("roms");
        let n64 = n64_rom(2, 0x2000);
        fs::write(roms.join("Mystery Quest.z64"), &n64).expect("n64");
        fs::write(roms.join("Emerald.gba"), gba_rom()).expect("gba");
        // Supported extension, no plausible header: indexed, never identified.
        fs::write(roms.join("Broken.gba"), vec![0_u8; 0x200]).expect("broken");

        run_scan(&state, ScanRequest::all()).await;

        let rows = db::query_as::<crate::models::RomIdentityRow>(
            "SELECT version_id, platform, game_code, header_title, region, revision,
                    byte_order, canonical_sha256, confidence
             FROM rom_identities ORDER BY platform",
        )
        .fetch_all(&state.core.pool)
        .await
        .expect("identities");
        assert_eq!(rows.len(), 2, "{rows:?}");
        assert_eq!(rows[0].platform.as_deref(), Some("gba"));
        assert_eq!(rows[0].game_code.as_deref(), Some("AXVE"));
        assert_eq!(rows[0].header_title.as_deref(), Some("EMERALD"));
        assert_eq!(rows[0].region.as_deref(), Some("USA"));
        assert_eq!(rows[0].revision, Some(3));
        assert_eq!(rows[0].byte_order, None);
        assert_eq!(rows[0].confidence, "certain");
        assert_eq!(rows[1].platform.as_deref(), Some("n64"));
        assert_eq!(rows[1].game_code.as_deref(), Some("NZLE"));
        assert_eq!(rows[1].header_title.as_deref(), Some("MYSTERY QUEST"));
        assert_eq!(rows[1].region.as_deref(), Some("USA"));
        assert_eq!(rows[1].revision, Some(2));
        assert_eq!(rows[1].byte_order.as_deref(), Some("bigEndian"));
        assert_eq!(rows[1].confidence, "certain");

        // A big-endian dump hashes raw, so the canonical digest doubles as the
        // stored-bytes digest and the background job has nothing left to read.
        let expected = hex::encode(Sha256::digest(&n64));
        let (canonical, content): (Option<String>, Option<String>) = db::query_as(
            "SELECT i.canonical_sha256, v.content_sha256
             FROM rom_identities i JOIN game_versions v ON v.id = i.version_id
             WHERE v.file_name = 'Mystery Quest.z64'",
        )
        .fetch_one(&state.core.pool)
        .await
        .expect("hashes");
        assert_eq!(canonical.as_deref(), Some(expected.as_str()));
        assert_eq!(content, canonical);

        // The unreadable cartridge is still indexed as a ROM, with no identity.
        let (title, kind): (String, String) = db::query_as(
            "SELECT g.title, g.kind FROM games g
             JOIN game_versions v ON v.game_id = g.id WHERE v.file_name = 'Broken.gba'",
        )
        .fetch_one(&state.core.pool)
        .await
        .expect("broken rom");
        assert_eq!(title, "Broken");
        assert_eq!(kind, "rom");
        let broken: i64 = db::query_scalar(
            "SELECT COUNT(*) FROM rom_identities i
             JOIN game_versions v ON v.id = i.version_id WHERE v.file_name = 'Broken.gba'",
        )
        .fetch_one(&state.core.pool)
        .await
        .expect("broken identity count");
        assert_eq!(broken, 0);

        // A rescan updates the row in place: same count, new revision and hash.
        fs::write(roms.join("Mystery Quest.z64"), n64_rom(5, 0x2010)).expect("n64 rev 5");
        run_scan(&state, ScanRequest::all()).await;
        let (count, revision, canonical): (i64, Option<i64>, Option<String>) = db::query_as(
            "SELECT COUNT(*), MAX(i.revision), MAX(i.canonical_sha256)
             FROM rom_identities i JOIN game_versions v ON v.id = i.version_id
             WHERE v.file_name = 'Mystery Quest.z64'",
        )
        .fetch_one(&state.core.pool)
        .await
        .expect("updated identity");
        assert_eq!(count, 1, "a rescan must update, not duplicate");
        assert_eq!(revision, Some(5));
        assert_eq!(
            canonical.as_deref(),
            Some(hex::encode(Sha256::digest(n64_rom(5, 0x2010))).as_str())
        );
    }

    #[test]
    fn canonical_matches_raw_only_when_no_bytes_are_normalised() {
        let n64 = |order| RomIdentity {
            platform: *ludex_core::rom::platform("n64").expect("n64"),
            game_code: None,
            title: None,
            region: None,
            revision: None,
            byte_order: Some(order),
            confidence: Confidence::Certain,
        };
        assert!(canonical_is_raw(&n64(ByteOrder::BigEndian), 0x2000));
        assert!(!canonical_is_raw(&n64(ByteOrder::ByteSwapped), 0x2000));
        assert!(!canonical_is_raw(&n64(ByteOrder::WordSwapped), 0x2000));

        let snes = RomIdentity {
            platform: *ludex_core::rom::platform("snes").expect("snes"),
            game_code: None,
            title: Some("TRIGGER".to_string()),
            region: None,
            revision: None,
            byte_order: None,
            confidence: Confidence::Likely,
        };
        // A 512-byte copier header is stripped by the canonical hash.
        assert!(canonical_is_raw(&snes, 32 * 1024));
        assert!(!canonical_is_raw(&snes, 32 * 1024 + 512));
    }
}
