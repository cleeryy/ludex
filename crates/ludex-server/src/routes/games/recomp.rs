//! Native-port / recomp candidates for one ROM game.
//!
//! The matcher lives in [`ludex_core::recomp`]; this route only loads the
//! stored identification of the game and hands it over. The client never
//! supplies an identity, so a caller cannot ask "is this build supported?"
//! for a file the server never read.

use axum::extract::State;
use axum::Json;
use ludex_core::recomp::{candidates, GameIdentity, RecompMatch};

use crate::auth::AuthUser;
use crate::db;
use crate::error::ApiError;
use crate::extract::ApiPath;
use crate::state::AppState;

/// Response of `GET /api/games/{id}/recomp`.
#[derive(Debug, Clone, serde::Serialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct RecompCandidatesResponse {
    /// Entries that concern the stored dump, supported builds first. Empty for
    /// games that are not `kind = "rom"` and for ROMs the scanner could not
    /// identify.
    pub candidates: Vec<RecompMatch>,
}

/// Game columns the route needs before it reads an identity.
#[derive(Debug, sqlx::FromRow)]
struct RecompGameRow {
    kind: String,
    platform: Option<String>,
    default_version_id: Option<i64>,
}

/// Reports the native ports that target one ROM game and whether the stored
/// dump is a supported build.
///
/// The identity comes from `nup_identities` when the game has one, otherwise
/// from `rom_identities`, using the pinned version first and the newest
/// available version after that — the same preference as the game detail.
pub(super) async fn recomp_candidates(
    State(state): State<AppState>,
    _user: AuthUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<RecompCandidatesResponse>, ApiError> {
    let game = db::query_as::<RecompGameRow>(
        "SELECT kind, platform, default_version_id FROM games WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(&state.core.pool)
    .await
    .map_err(ApiError::from)?
    .ok_or_else(|| ApiError::not_found("game_not_found", "Game not found"))?;

    if game.kind != "rom" {
        return Ok(Json(RecompCandidatesResponse {
            candidates: Vec::new(),
        }));
    }

    let platform = game.platform.unwrap_or_default();
    let identity = if let Some(nup) =
        super::list::fetch_nup_identity(&state.core.pool, id, game.default_version_id).await?
    {
        GameIdentity::nup(
            platform,
            nup.build_id,
            nup.titles.into_iter().map(|title| title.id).collect(),
        )
    } else if let Some(rom) =
        super::list::fetch_rom_identity(&state.core.pool, id, game.default_version_id).await?
    {
        GameIdentity::cartridge(platform, rom.game_code, rom.canonical_sha256)
    } else {
        return Ok(Json(RecompCandidatesResponse {
            candidates: Vec::new(),
        }));
    };

    Ok(Json(RecompCandidatesResponse {
        candidates: candidates(&identity),
    }))
}
