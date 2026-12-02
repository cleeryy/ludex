//! Resumable archive and bare-ROM uploads (#21).
//!
//! `POST /api/uploads` creates a session (`kind = "game"` for an archive,
//! `kind = "rom"` for one ROM image plus its target `rootId`), `PUT
//! .../parts/{n}` stores idempotent chunks, `POST .../complete` verifies and
//! indexes the file, `DELETE` abandons it and `GET` reports progress for
//! resume-after-reload. Only administrators and editors may upload library
//! files.

use std::path::{Path, PathBuf};

use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, State};
use axum::http::StatusCode;
use axum::routing::{get, post, put};
use axum::{Json, Router};
use ludex_core::archive::is_archive_path;
use ludex_core::rom::is_rom_path;
use serde_json::json;
use utoipa::openapi::HttpMethod;

use crate::api_keys::Scope;
use crate::audit::actions;
use crate::auth::AuthUser;
use crate::db;
use crate::error::ApiError;
use crate::events::Event;
use crate::extract::{ApiPath, JsonBody};
use crate::models::{
    part_len, total_parts, CompleteUploadResponse, CreateUploadRequest, RomIdentityInfo,
    RomIdentityRow, RomRootOption, UploadPartResponse, UploadRow, UploadSession,
};
use crate::openapi::{body, ok, route, Auth, Payload, RouteDoc};
use crate::paths;
use crate::roots::{self, LibraryRoot};
use crate::state::AppState;
use crate::uploads;

/// Largest accepted chunk body (the configurable chunk size is capped at
/// 64 MiB, and axum needs a little headroom for the multipart framing of other
/// routes).
const MAX_CHUNK_BODY: usize = 65 * 1024 * 1024;

/// Upload routes, relative to `/api`.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/uploads", post(create))
        .route("/uploads/rom-roots", get(rom_roots))
        .route("/uploads/{id}", get(progress).delete(cancel))
        .route(
            "/uploads/{id}/parts/{part}",
            put(receive_part).layer(DefaultBodyLimit::max(MAX_CHUNK_BODY)),
        )
        .route("/uploads/{id}/complete", post(complete))
}

async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    JsonBody(request): JsonBody<CreateUploadRequest>,
) -> Result<(StatusCode, Json<UploadSession>), ApiError> {
    user.require_editor()?;
    // Best-effort housekeeping; never let a cleanup hiccup block a new upload.
    let _ = uploads::cleanup_stale(&state, state.core.config.upload_ttl).await;

    // `kind` selects the destination and the indexing path: an archive is
    // indexed like a scan would, a bare ROM moves into the chosen ROM root.
    // Anything else is a client bug, not a silently different upload.
    let kind = match request.kind.as_deref().map(str::trim) {
        None | Some("") | Some("game") => "game",
        Some("rom") => "rom",
        Some(_) => {
            return Err(ApiError::bad_request(
                "invalid_kind",
                "kind must be 'game' or 'rom'",
            ))
        }
    };
    let file_name = uploads::sanitize_file_name(&request.file_name);
    if kind == "rom" {
        // `.zip` is a valid arcade ROM extension in the platform table, but a
        // ZIP sent as a ROM would be stored as one opaque file: archives are
        // always the archive path.
        if !is_rom_path(&file_name) || is_archive_path(Path::new(&file_name)) {
            return Err(ApiError::bad_request(
                "invalid_extension",
                "ROM uploads must be a supported ROM file (.z64, .gba, .iso, .cue, ...)",
            ));
        }
    } else if !is_archive_path(Path::new(&file_name)) {
        if is_rom_path(&file_name) {
            // A ROM sent as an archive would land in the ingest root and never
            // be indexed: refuse it instead of accepting a dead upload.
            return Err(ApiError::bad_request(
                "invalid_extension",
                "ROM files need kind = \"rom\" and a ROM root; archives must be .zip, .rar or .7z",
            ));
        }
        return Err(ApiError::bad_request(
            "invalid_file_name",
            "Uploads must be .zip, .rar or .7z archives",
        ));
    }
    let rom_root = if kind == "rom" {
        Some(rom_root_for_upload(&state, request.root_id).await?)
    } else {
        None
    };
    if request.size <= 0 {
        return Err(ApiError::bad_request(
            "invalid_size",
            "size must be greater than zero",
        ));
    }
    let max = i64::try_from(state.core.config.upload_max_bytes).unwrap_or(i64::MAX);
    if request.size > max {
        return Err(ApiError::bad_request(
            "upload_too_large",
            format!("Uploads are limited to {max} bytes"),
        ));
    }
    let sha256 = match request.sha256.as_deref().map(str::trim) {
        None | Some("") => None,
        Some(value) => {
            let value = value.to_ascii_lowercase();
            if value.len() != 64 || !value.chars().all(|c| c.is_ascii_hexdigit()) {
                return Err(ApiError::bad_request(
                    "invalid_sha256",
                    "sha256 must be 64 hexadecimal characters",
                ));
            }
            Some(value)
        }
    };

    let chunk_size =
        i64::try_from(state.core.config.upload_chunk_bytes).unwrap_or(16 * 1024 * 1024);
    let id = uuid::Uuid::new_v4().to_string();
    let dir = uploads::upload_dir(&state.core.config.data_dir, &id)?;
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(ApiError::from)?;
    let now = db::db_time(db::now());
    db::query(
        "INSERT INTO uploads
            (id, user_id, file_name, size, sha256, chunk_size, status, kind, root_id,
             created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(user.id)
    .bind(&file_name)
    .bind(request.size)
    .bind(&sha256)
    .bind(chunk_size)
    .bind(kind)
    .bind(rom_root.as_ref().map(|root| root.id))
    .bind(&now)
    .bind(&now)
    .execute(&state.core.pool)
    .await
    .map_err(ApiError::from)?;

    let row = fetch_row(&state, &id).await?;
    Ok((StatusCode::CREATED, Json(row.to_public(Vec::new()))))
}

async fn rom_roots(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Vec<RomRootOption>>, ApiError> {
    user.require_editor()?;
    let roots = roots::enabled(&state.core.pool)
        .await
        .map_err(ApiError::from)?;
    Ok(Json(
        roots
            .into_iter()
            .filter(|root| root.kind == "rom" && root.offline == 0)
            .map(|root| RomRootOption {
                id: root.id,
                label: root.label,
            })
            .collect(),
    ))
}

async fn progress(
    State(state): State<AppState>,
    user: AuthUser,
    ApiPath(id): ApiPath<String>,
) -> Result<Json<UploadSession>, ApiError> {
    let row = fetch_owned(&state, &user, &id).await?;
    let dir = uploads::upload_dir(&state.core.config.data_dir, &id)?;
    let parts = uploads::received_parts(&dir, total_parts(row.size, row.chunk_size));
    Ok(Json(row.to_public(parts)))
}

async fn receive_part(
    State(state): State<AppState>,
    user: AuthUser,
    ApiPath((id, part)): ApiPath<(String, i64)>,
    body: Bytes,
) -> Result<Json<UploadPartResponse>, ApiError> {
    let row = fetch_owned(&state, &user, &id).await?;
    if row.status != "open" {
        return Err(ApiError::conflict(
            "upload_not_open",
            "This upload is no longer accepting chunks",
        ));
    }
    let expected_parts = total_parts(row.size, row.chunk_size);
    if !(0..expected_parts).contains(&part) {
        return Err(ApiError::bad_request(
            "invalid_part",
            format!("Part must be between 0 and {}", expected_parts - 1),
        ));
    }
    let expected = part_len(row.size, row.chunk_size, part);
    let received = i64::try_from(body.len()).unwrap_or(i64::MAX);
    if received != expected {
        return Err(ApiError::bad_request(
            "invalid_part_size",
            format!("Part {part} must be exactly {expected} bytes"),
        ));
    }

    let path = uploads::part_path(&state.core.config.data_dir, &id, part)?;
    let temporary = path.with_extension("part.tmp");
    // `path` is `{data_dir}/uploads/{id}/{part}.part` where `id` passed
    // `paths::component` in `fetch_row` and `part` is an i64; see
    // `uploads::tests::destinations_stay_inside_the_library`.
    // codeql[rust/path-injection]
    tokio::fs::write(&temporary, &body)
        .await
        .map_err(ApiError::from)?;
    // Same confined path, renamed in place.
    // codeql[rust/path-injection]
    tokio::fs::rename(&temporary, &path)
        .await
        .map_err(ApiError::from)?;
    db::query("UPDATE uploads SET updated_at = ? WHERE id = ?")
        .bind(db::db_time(db::now()))
        .bind(&id)
        .execute(&state.core.pool)
        .await
        .map_err(ApiError::from)?;

    let dir = uploads::upload_dir(&state.core.config.data_dir, &id)?;
    let parts = uploads::received_parts(&dir, expected_parts);
    Ok(Json(UploadPartResponse {
        id,
        part,
        received_bytes: uploads::received_bytes(row.size, row.chunk_size, &parts),
        received_parts: i64::try_from(parts.len()).unwrap_or(0),
        total_parts: expected_parts,
    }))
}

async fn complete(
    State(state): State<AppState>,
    user: AuthUser,
    ApiPath(id): ApiPath<String>,
) -> Result<Json<CompleteUploadResponse>, ApiError> {
    let row = fetch_owned(&state, &user, &id).await?;
    if row.status == "complete" {
        return completed_response(&state, row).await;
    }
    if row.status != "open" {
        return Err(ApiError::conflict(
            "upload_not_open",
            "This upload cannot be completed",
        ));
    }

    // A ROM session resolves its target root again: the root may have been
    // removed or switched to an archive root since the session was created.
    let rom_root = if row.kind == "rom" {
        let Some(root_id) = row.root_id else {
            mark_error(&state, &id, "the ROM root is no longer set").await;
            return Err(ApiError::conflict(
                "root_unavailable",
                "The target ROM root is not available",
            ));
        };
        let Some(root) = roots::get(&state.core.pool, root_id)
            .await
            .map_err(ApiError::from)?
        else {
            mark_error(&state, &id, "the ROM root was deleted").await;
            return Err(ApiError::conflict(
                "root_unavailable",
                "The target ROM root is not available",
            ));
        };
        if root.kind != "rom" {
            mark_error(&state, &id, "the target root is not a ROM root").await;
            return Err(ApiError::conflict(
                "invalid_kind",
                "The target library root is not a ROM root anymore",
            ));
        }
        Some(root)
    } else {
        None
    };
    let target_dir = rom_root.as_ref().map_or_else(
        || state.core.config.games_dir.clone(),
        |root| PathBuf::from(&root.path),
    );

    let dir = uploads::upload_dir(&state.core.config.data_dir, &id)?;
    let expected_parts = total_parts(row.size, row.chunk_size);
    let parts = uploads::received_parts(&dir, expected_parts);
    if i64::try_from(parts.len()).unwrap_or(0) != expected_parts {
        return Err(ApiError::bad_request(
            "upload_incomplete",
            format!("{} of {expected_parts} chunks received", parts.len()),
        ));
    }
    for part in 0..expected_parts {
        let path = uploads::part_path(&state.core.config.data_dir, &id, part)?;
        // Confined by `part_path`; see
        // `uploads::tests::destinations_stay_inside_the_library`.
        // codeql[rust/path-injection]
        let size = tokio::fs::metadata(&path)
            .await
            .map_err(|_| ApiError::bad_request("upload_incomplete", "A chunk is missing"))?
            .len();
        if i64::try_from(size).unwrap_or(i64::MAX) != part_len(row.size, row.chunk_size, part) {
            return Err(ApiError::bad_request(
                "invalid_part_size",
                format!("Chunk {part} has an unexpected size; upload it again"),
            ));
        }
    }

    // #290: refuse before assembling when the library is below its floor.
    let min_free = roots::min_free_bytes(
        &state.core.pool,
        &state.core.config,
        rom_root.as_ref().map(|root| root.id),
    )
    .await;
    crate::mounts::preflight(&target_dir, u64::try_from(row.size).unwrap_or(0), min_free)?;

    let destination = uploads::unique_destination(&target_dir, &row.file_name)?;
    let temporary = uploads::temporary_destination(&target_dir, &id)?;
    // Resolve symlinks before writing: the lexical join above already confines
    // both paths, and this catches a link planted inside the library root.
    paths::canonical_within(&target_dir, &destination).await?;
    paths::canonical_within(&target_dir, &temporary).await?;
    let assembled = uploads::assemble(&dir, row.size, row.chunk_size, &temporary).await;
    let (size, hash) = match assembled {
        Ok(value) => value,
        Err(error) => {
            // `temporary` is a single component under `target_dir`, checked by
            // `paths::canonical_within` above.
            // codeql[rust/path-injection]
            let _ = tokio::fs::remove_file(&temporary).await;
            mark_error(&state, &id, &format!("could not assemble chunks: {error}")).await;
            return Err(ApiError::internal());
        }
    };

    if size != row.size {
        // Same confined temporary path.
        // codeql[rust/path-injection]
        let _ = tokio::fs::remove_file(&temporary).await;
        let message = format!("Assembled {} bytes, expected {}", size, row.size);
        mark_error(&state, &id, &message).await;
        return Err(ApiError::unprocessable("size_mismatch", message));
    }
    if let Some(expected) = row.sha256.as_deref() {
        if !hash.eq_ignore_ascii_case(expected) {
            // Same confined temporary path.
            // codeql[rust/path-injection]
            let _ = tokio::fs::remove_file(&temporary).await;
            mark_error(&state, &id, "SHA-256 does not match the declared hash").await;
            return Err(ApiError::unprocessable(
                "hash_mismatch",
                "SHA-256 does not match the declared hash",
            ));
        }
    }

    // `temporary` and `destination` are single components under `target_dir`
    // (checked by `paths::canonical_within`); see
    // `uploads::tests::destinations_stay_inside_the_library`.
    // codeql[rust/path-injection]
    tokio::fs::rename(&temporary, &destination)
        .await
        .map_err(ApiError::from)?;
    let file_name = destination
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or(&row.file_name)
        .to_string();
    let (game_id, version_id, rom_identity) = if let Some(root) = rom_root.as_ref() {
        match crate::scanner::index_uploaded_rom(&state, root, &destination).await {
            Ok((game_id, version_id, identity)) => {
                // The assembled bytes were verified above; record the stored
                // file's digest so the background job has nothing left to read.
                if let Err(error) = db::query(
                    "UPDATE game_versions SET content_sha256 = ?, updated_at = ? WHERE id = ?",
                )
                .bind(&hash)
                .bind(db::db_time(db::now()))
                .bind(version_id)
                .execute(&state.core.pool)
                .await
                {
                    tracing::warn!(version = version_id, %error, "could not store the ROM digest");
                }
                (game_id, version_id, identity)
            }
            Err(error) => {
                mark_error(&state, &id, &format!("indexing failed: {error}")).await;
                return Err(ApiError::internal());
            }
        }
    } else {
        match crate::scanner::index_uploaded_archive(&state, &destination).await {
            Ok((game_id, version_id)) => (game_id, version_id, None),
            Err(error) => {
                mark_error(&state, &id, &format!("indexing failed: {error}")).await;
                return Err(ApiError::internal());
            }
        }
    };

    let now = db::db_time(db::now());
    db::query(
        "UPDATE uploads SET status = 'complete', game_id = ?, version_id = ?,
            error = NULL, updated_at = ? WHERE id = ?",
    )
    .bind(game_id)
    .bind(version_id)
    .bind(&now)
    .bind(&id)
    .execute(&state.core.pool)
    .await
    .map_err(ApiError::from)?;
    // The chunks are no longer needed; the row stays for progress queries.
    let _ = tokio::fs::remove_dir_all(&dir).await;
    state.core.events.emit(
        Event::new(actions::UPLOAD_COMPLETED, user.actor())
            .target("game", game_id.to_string())
            .metadata(json!({
                "uploadId": id,
                "versionId": version_id,
                "fileName": file_name,
                "size": size,
                "sha256": hash,
                "kind": row.kind,
            })),
    );

    Ok(Json(CompleteUploadResponse {
        id,
        game_id,
        version_id,
        file_name,
        size,
        sha256: row.sha256,
        rom_identity,
    }))
}

async fn cancel(
    State(state): State<AppState>,
    user: AuthUser,
    ApiPath(id): ApiPath<String>,
) -> Result<StatusCode, ApiError> {
    let row = fetch_owned(&state, &user, &id).await?;
    if row.status == "complete" {
        // Keep the indexed game; only drop the progress row.
        db::query("DELETE FROM uploads WHERE id = ?")
            .bind(&id)
            .execute(&state.core.pool)
            .await
            .map_err(ApiError::from)?;
        return Ok(StatusCode::NO_CONTENT);
    }
    uploads::remove(&state, &id).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn completed_response(
    state: &AppState,
    row: UploadRow,
) -> Result<Json<CompleteUploadResponse>, ApiError> {
    let (Some(game_id), Some(version_id)) = (row.game_id, row.version_id) else {
        return Err(ApiError::conflict(
            "upload_incomplete",
            "This upload was not indexed",
        ));
    };
    let rom_identity = if row.kind == "rom" {
        stored_rom_identity(state, version_id).await
    } else {
        None
    };
    Ok(Json(CompleteUploadResponse {
        id: row.id,
        game_id,
        version_id,
        file_name: row.file_name,
        size: row.size,
        sha256: row.sha256,
        rom_identity,
    }))
}

/// Reads the identity row stored for a version, in the public API shape.
async fn stored_rom_identity(state: &AppState, version_id: i64) -> Option<RomIdentityInfo> {
    db::query_as::<RomIdentityRow>(
        "SELECT version_id, platform, game_code, header_title, region, revision,
                byte_order, canonical_sha256, confidence
         FROM rom_identities WHERE version_id = ?",
    )
    .bind(version_id)
    .fetch_optional(&state.core.pool)
    .await
    .ok()
    .flatten()
    .and_then(|row| row.to_public())
}

/// Resolves and checks the target root of a `kind = "rom"` upload.
///
/// Library roots are shared, admin-managed paths (no per-user owner in
/// `library_roots`), so an editor may target any enabled ROM root. The check
/// covers kind, availability and a real write probe: an upload that passed
/// this cannot fail later because the path turned read-only.
async fn rom_root_for_upload(
    state: &AppState,
    root_id: Option<i64>,
) -> Result<LibraryRoot, ApiError> {
    let Some(root_id) = root_id else {
        return Err(ApiError::bad_request(
            "invalid_root",
            "A ROM upload needs a rootId naming a ROM library root",
        ));
    };
    let Some(root) = roots::get(&state.core.pool, root_id)
        .await
        .map_err(ApiError::from)?
    else {
        return Err(ApiError::bad_request(
            "invalid_root",
            "The selected library root does not exist",
        ));
    };
    if root.kind != "rom" {
        return Err(ApiError::bad_request(
            "invalid_kind",
            "The selected library root is not a ROM root",
        ));
    }
    if root.enabled == 0 {
        return Err(ApiError::bad_request(
            "invalid_root",
            "The selected ROM root is disabled",
        ));
    }
    if root.offline != 0 {
        return Err(ApiError::bad_request(
            "invalid_root",
            "The selected ROM root is offline",
        ));
    }
    if !uploads::probe_writable(Path::new(&root.path)).await {
        return Err(ApiError::bad_request(
            "invalid_root",
            "The selected ROM root is missing or not writable",
        ));
    }
    Ok(root)
}

async fn fetch_row(state: &AppState, id: &str) -> Result<UploadRow, ApiError> {
    // The id arrives from the request path and is used to build storage paths:
    // require a single directory entry before the row lookup, so a traversal
    // attempt never reaches `uploads::upload_dir`.
    if paths::component(id).is_err() {
        return Err(ApiError::not_found("upload_not_found", "Upload not found"));
    }
    db::query_as::<UploadRow>(
        "SELECT id, user_id, file_name, size, sha256, chunk_size, status,
                kind, root_id, game_id, version_id, error, created_at, updated_at
         FROM uploads WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(&state.core.pool)
    .await
    .map_err(ApiError::from)?
    .ok_or_else(|| ApiError::not_found("upload_not_found", "Upload not found"))
}

async fn fetch_owned(state: &AppState, user: &AuthUser, id: &str) -> Result<UploadRow, ApiError> {
    user.require_scope(Scope::Write)?;
    let row = fetch_row(state, id).await?;
    if row.user_id != user.id {
        user.require_editor()?;
        user.require_admin_access()?;
    }
    Ok(row)
}

async fn mark_error(state: &AppState, id: &str, message: &str) {
    let _ = db::query("UPDATE uploads SET error = ?, updated_at = ? WHERE id = ?")
        .bind(message)
        .bind(db::db_time(db::now()))
        .bind(id)
        .execute(&state.core.pool)
        .await;
}

/// OpenAPI operations served by this module (#237).
pub(crate) const DOCS: &[RouteDoc] = &[
    // Resumable uploads
    body(
        route(
            HttpMethod::Post,
            "/uploads",
            "Uploads",
            "Start a resumable archive or ROM upload",
            Auth::Editor,
            Payload::Schema("UploadSession"),
        ),
        "CreateUploadRequest",
    ),
    route(
        HttpMethod::Get,
        "/uploads/rom-roots",
        "Uploads",
        "List ROM roots an editor may upload into",
        Auth::Editor,
        Payload::Array("RomRootOption"),
    ),
    route(
        HttpMethod::Get,
        "/uploads/{id}",
        "Uploads",
        "Upload progress for resume",
        Auth::Editor,
        Payload::Schema("UploadSession"),
    ),
    route(
        HttpMethod::Put,
        "/uploads/{id}/parts/{part}",
        "Uploads",
        "Upload one chunk (idempotent, binary body)",
        Auth::Editor,
        Payload::Schema("UploadPartResponse"),
    ),
    route(
        HttpMethod::Post,
        "/uploads/{id}/complete",
        "Uploads",
        "Verify, assemble and index the archive or ROM",
        Auth::Editor,
        Payload::Schema("CompleteUploadResponse"),
    ),
    ok(
        route(
            HttpMethod::Delete,
            "/uploads/{id}",
            "Uploads",
            "Abandon an upload",
            Auth::Editor,
            Payload::None,
        ),
        204,
    ),
];
