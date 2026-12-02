//! Recomp / native-port catalog matching.
//!
//! Some games have a native port built by recompiling the original program —
//! or by rebuilding a matching decompilation — and every one of them accepts
//! exactly one dump (or a short list of dumps) of that game. This module owns
//! the vendored catalog of those projects and answers, for one identified
//! dump, "is there a native port, and is this dump a supported build?".
//!
//! The catalog is [`CATALOG_JSON`], compiled into every binary that links
//! `ludex-core`, so the server and the desktop read the same facts. Its
//! entries carry only claims verified against the project's own repository,
//! documentation or release API; the research log lives outside the repo and
//! the JSON schema is [`RecompCatalog`].
//!
//! # Verdicts
//!
//! [`candidates`] returns one [`RecompMatch`] per catalog entry that concerns
//! the dump, tagged with a [`RecompVerdict`]:
//!
//! - [`RecompVerdict::Supported`]: every fingerprint the entry publishes
//!   matched, or the entry publishes no build-level fingerprint and its
//!   program id or game code matched.
//! - [`RecompVerdict::DifferentBuild`]: the entry targets the same program id
//!   or the same game (same three-letter N64 code family), but the build id,
//!   canonical SHA-256 or regional game code differs from the supported one.
//!   This covers a dump the project would refuse, and a build that could not
//!   be read at all.
//! - Entries with no relation to the dump are dropped, so an unknown ROM
//!   yields an empty vector rather than a list of `Unknown` rows.
//!
//! Matching is fingerprint-driven and case-insensitive: a `.nup` build id
//! prefix, an exact canonical SHA-256, a 64-bit program id, or an N64 game
//! code. The platform carried by [`GameIdentity`] is informational; no entry
//! is gated on it, because the same container format serves Switch 1 and
//! Switch 2 titles.
//!
//! The module is pure: it reads nothing but the embedded catalog and never
//! touches the filesystem, the database or the network.

use std::sync::OnceLock;

use serde::{Deserialize, Serialize};

use crate::rom::platform;

/// The vendored catalog, embedded at compile time.
pub const CATALOG_JSON: &str = include_str!("../data/recomp-catalog.json");

/// Catalog schema version this reader understands.
const CATALOG_VERSION: u32 = 1;

/// Toolchain kinds the catalog may declare.
const TOOLCHAIN_KINDS: &[&str] = &["builder", "launcher", "runtime-extract"];

/// Automation modes the catalog may declare. `cli` means the project
/// publishes a check/build command line Ludex can drive; `guide` means manual
/// steps only.
const AUTOMATION_MODES: &[&str] = &["cli", "guide"];

/// The vendored catalog: every verified recomp / native-port project.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecompCatalog {
    /// Schema version, [`CATALOG_VERSION`].
    pub version: u32,
    /// Date the entries were last verified (`YYYY-MM-DD`).
    pub updated: String,
    /// One entry per project and supported game.
    pub entries: Vec<RecompEntry>,
}

/// One verified project targeting one game.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecompEntry {
    /// Stable kebab-case id (`longshot-oot-switch2`).
    pub id: String,
    /// Game title, with the console generation in parentheses.
    pub title: String,
    /// Platform slug from [`crate::rom::PLATFORMS`] (`n64`, `switch2`).
    pub platform: String,
    /// `cli` when the project publishes a check/build command line Ludex can
    /// drive, `guide` when only manual steps are documented. Only `cli`
    /// entries may offer an automated setup; see `docs/RECOMP-BUILD.md`.
    pub automation: String,
    /// Upstream repository and license.
    pub project: RecompProject,
    /// Fingerprints this entry accepts. At least one field is set.
    #[serde(rename = "match")]
    pub match_rule: RecompMatchRule,
    /// How the port is obtained and built, when that is documented.
    pub toolchain: RecompToolchain,
    /// Human notes: pinned versions, published digests, limitations.
    pub notes: String,
}

/// Upstream project behind an entry.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecompProject {
    /// Display name (`Longshot`).
    pub name: String,
    /// Git host (`git.magicbean.dev`, `github.com`).
    pub host: String,
    /// `owner/repo` path on that host.
    pub repo: String,
    /// SPDX license identifier as published by the project.
    pub license: String,
}

/// The fingerprints an entry accepts.
///
/// A dump is related to an entry when its build id starts with
/// `build_id_prefix`, its canonical SHA-256 equals `canonical_sha256`, its
/// program id is listed in `title_id`, or its N64 game code shares the first
/// three characters with `game_code`. Every field is optional, but a valid
/// entry declares at least one.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecompMatchRule {
    /// Accepted `.nup` build id prefix, lowercase hex of the NSO module id.
    #[serde(default)]
    pub build_id_prefix: Option<String>,
    /// Accepted cartridge game code (`NBKE`, `NZSE`). A different fourth
    /// character is the same game in another region or revision.
    #[serde(default)]
    pub game_code: Option<String>,
    /// Accepted canonical dump SHA-256, lowercase hex.
    #[serde(default)]
    pub canonical_sha256: Option<String>,
    /// Accepted Switch program / title id, uppercase hex, 16 digits.
    #[serde(default)]
    pub title_id: Option<String>,
}

impl RecompMatchRule {
    /// True when no fingerprint is declared, which [`validate`] rejects.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.build_id_prefix.is_none()
            && self.game_code.is_none()
            && self.canonical_sha256.is_none()
            && self.title_id.is_none()
    }
}

/// How the port reaches the user and how a build is produced.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecompToolchain {
    /// `builder` (documented CLI), `launcher` (GUI only) or
    /// `runtime-extract` (assets extracted on first run).
    pub kind: String,
    /// Binary names to look for before running `check`/`build`: the desktop
    /// tries them in a user-configured folder, then on `PATH`. A `cli` entry
    /// must declare at least one name so detection is data-driven.
    #[serde(default)]
    pub detect: Vec<String>,
    /// Support-check command; `{game}` is replaced by the dump path.
    #[serde(default)]
    pub check: Vec<String>,
    /// Build command; `{game}` and `{profile}` are placeholders.
    #[serde(default)]
    pub build: Vec<String>,
    /// Human prerequisites (GPU API, RAM, disk, dump form).
    #[serde(default)]
    pub requirements: Vec<String>,
}

/// How much a dump can be trusted against one entry.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase")]
pub enum RecompVerdict {
    /// The dump is a build the project supports.
    Supported,
    /// The project targets this game, but not this build.
    DifferentBuild,
    /// The entry has no relation to the dump. [`candidates`] never returns it.
    Unknown,
}

/// One catalog entry that concerns a dump.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct RecompMatch {
    /// The catalog entry, copied so the response owns its data.
    pub entry: RecompEntry,
    /// Whether the dump is a supported build.
    pub verdict: RecompVerdict,
    /// One sentence explaining the verdict.
    pub reason: String,
}

/// Everything a stored identification says about one dump.
///
/// Build it with [`GameIdentity::nup`] for a `.nup` container or
/// [`GameIdentity::cartridge`] for a cartridge/disc image; the unused half
/// stays `None`/empty, which the matcher skips.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct GameIdentity {
    /// Platform slug (`switch2`, `n64`, …). Informational: matching is driven
    /// by the fingerprints, not by this field.
    pub platform: String,
    /// NSO module id of `exefs/main`, lowercase hex (64 digits when complete).
    pub build_id: Option<String>,
    /// Switch title ids carried by the container, uppercase hex.
    pub title_ids: Vec<String>,
    /// Cartridge game code (`NBKE`, `NZSE`).
    pub game_code: Option<String>,
    /// Dump-independent SHA-256 computed by [`crate::rom_identity`].
    pub canonical_sha256: Option<String>,
}

impl GameIdentity {
    /// Identity of a `.nup` container.
    pub fn nup(
        platform: impl Into<String>,
        build_id: Option<String>,
        title_ids: Vec<String>,
    ) -> Self {
        Self {
            platform: platform.into(),
            build_id,
            title_ids,
            game_code: None,
            canonical_sha256: None,
        }
    }

    /// Identity of a cartridge or disc image.
    pub fn cartridge(
        platform: impl Into<String>,
        game_code: Option<String>,
        canonical_sha256: Option<String>,
    ) -> Self {
        Self {
            platform: platform.into(),
            build_id: None,
            title_ids: Vec::new(),
            game_code,
            canonical_sha256,
        }
    }
}

/// The embedded catalog, parsed once and cached for the process lifetime.
///
/// # Panics
///
/// Panics when the embedded JSON cannot be parsed. The bytes are a shipped
/// asset validated by this module's tests, so a failure is a build mistake,
/// not a runtime condition.
#[must_use]
pub fn catalog() -> &'static RecompCatalog {
    static CATALOG: OnceLock<RecompCatalog> = OnceLock::new();
    CATALOG.get_or_init(|| {
        serde_json::from_str(CATALOG_JSON).expect("embedded recomp catalog is valid JSON")
    })
}

/// Every catalog entry that concerns `identity`, supported builds first.
///
/// Pure: the only input is the embedded catalog. An unknown dump yields an
/// empty vector.
#[must_use]
pub fn candidates(identity: &GameIdentity) -> Vec<RecompMatch> {
    let mut matches: Vec<RecompMatch> = catalog()
        .entries
        .iter()
        .filter_map(|entry| {
            assess(entry, identity).map(|(verdict, reason)| RecompMatch {
                entry: entry.clone(),
                verdict,
                reason,
            })
        })
        .collect();
    matches.sort_by_key(|candidate| verdict_rank(candidate.verdict));
    matches
}

/// Sort order for the response: an actionable entry comes before a refusal.
fn verdict_rank(verdict: RecompVerdict) -> u8 {
    match verdict {
        RecompVerdict::Supported => 0,
        RecompVerdict::DifferentBuild => 1,
        RecompVerdict::Unknown => 2,
    }
}

/// Classifies one entry against one dump. `None` means "unrelated".
fn assess(entry: &RecompEntry, identity: &GameIdentity) -> Option<(RecompVerdict, String)> {
    let rule = &entry.match_rule;
    let mut matched: Option<String> = None;
    let mut mismatch: Option<String> = None;

    if let Some(prefix) = rule.build_id_prefix.as_deref() {
        match identity.build_id.as_deref() {
            Some(build) if starts_with_hex(build, prefix) => {
                let reason = format!("the build id matches the supported {prefix} build");
                matched.get_or_insert(reason);
            }
            Some(build) => {
                let reason = format!("build id {build} does not start with {prefix}");
                mismatch.get_or_insert(reason);
            }
            None => {
                let reason =
                    format!("the dump carries no readable build id to compare with {prefix}");
                mismatch.get_or_insert(reason);
            }
        }
    }

    if let Some(expected) = rule.canonical_sha256.as_deref() {
        match identity.canonical_sha256.as_deref() {
            Some(actual) if actual.eq_ignore_ascii_case(expected) => {
                matched.get_or_insert_with(|| "the canonical SHA-256 matches".to_string());
            }
            Some(actual) => {
                let reason = format!("canonical SHA-256 {actual} is not {expected}");
                mismatch.get_or_insert(reason);
            }
            None => {
                mismatch.get_or_insert_with(|| "the dump has no canonical SHA-256".to_string());
            }
        }
    }

    if let Some(expected) = rule.game_code.as_deref() {
        match identity.game_code.as_deref() {
            Some(actual) if actual.eq_ignore_ascii_case(expected) => {
                let reason = format!("game code {expected} matches");
                matched.get_or_insert(reason);
            }
            Some(actual) if same_game_code_family(expected, actual) => {
                let reason = format!(
                    "game code {actual} is another regional or revision build than {expected}"
                );
                mismatch.get_or_insert(reason);
            }
            Some(_) => {}
            None => {}
        }
    }

    let title_related = rule.title_id.as_deref().is_some_and(|id| {
        identity
            .title_ids
            .iter()
            .any(|title| title.eq_ignore_ascii_case(id))
    }) || rule.game_code.as_deref().is_some_and(|code| {
        identity
            .game_code
            .as_deref()
            .is_some_and(|actual| same_game_code_family(code, actual))
    });

    // A declared fingerprint that did not match only means "different build"
    // when the dump is otherwise the same game; otherwise the entry is not
    // about this dump at all.
    if let Some(reason) = mismatch {
        return title_related.then_some((RecompVerdict::DifferentBuild, reason));
    }

    if let Some(reason) = matched {
        return Some((RecompVerdict::Supported, reason));
    }

    if title_related {
        let reason = rule.title_id.as_deref().map_or_else(
            || "the game code matches; the project publishes no build fingerprint".to_string(),
            |id| format!("program id {id} matches; the project publishes no build fingerprint"),
        );
        return Some((RecompVerdict::Supported, reason));
    }

    None
}

/// True when `full` starts with `prefix`, ignoring hex case.
fn starts_with_hex(full: &str, prefix: &str) -> bool {
    full.get(..prefix.len())
        .is_some_and(|head| head.eq_ignore_ascii_case(prefix))
}

/// True for game codes of the same family: equal length and the same first
/// three characters (system + game), so only the region/revision differs.
fn same_game_code_family(left: &str, right: &str) -> bool {
    left.len() == right.len()
        && left.len() >= 4
        && left
            .as_bytes()
            .get(..3)
            .zip(right.as_bytes().get(..3))
            .is_some_and(|(left, right)| left.eq_ignore_ascii_case(right))
}

/// Checks the invariants the embedded catalog must satisfy.
///
/// Used by the test suite; a desktop build can call it before trusting an
/// updated file. Every problem is reported, not just the first.
///
/// # Errors
///
/// Returns the list of problems found, empty when the catalog is valid.
pub fn validate(catalog: &RecompCatalog) -> Result<(), Vec<String>> {
    let mut problems = Vec::new();
    if catalog.version != CATALOG_VERSION {
        problems.push(format!(
            "catalog version {} is not {CATALOG_VERSION}",
            catalog.version
        ));
    }
    if chrono::NaiveDate::parse_from_str(&catalog.updated, "%Y-%m-%d").is_err() {
        problems.push(format!(
            "catalog updated date {:?} is not YYYY-MM-DD",
            catalog.updated
        ));
    }

    let mut seen: Vec<&str> = Vec::new();
    for entry in &catalog.entries {
        let label = format!("entry {:?}", entry.id);
        if !is_slug(&entry.id) {
            problems.push(format!("{label}: id is not kebab-case"));
        }
        if seen.contains(&entry.id.as_str()) {
            problems.push(format!("{label}: duplicate id"));
        } else {
            seen.push(&entry.id);
        }
        if entry.title.trim().is_empty() {
            problems.push(format!("{label}: empty title"));
        }
        if platform(&entry.platform).is_none() {
            problems.push(format!("{label}: unknown platform {:?}", entry.platform));
        }
        for (field, value) in [
            ("project.name", &entry.project.name),
            ("project.host", &entry.project.host),
            ("project.repo", &entry.project.repo),
            ("project.license", &entry.project.license),
        ] {
            if value.trim().is_empty() {
                problems.push(format!("{label}: empty {field}"));
            }
        }

        validate_match_rule(&label, &entry.match_rule, &mut problems);
        validate_toolchain(&label, &entry.toolchain, &mut problems);

        if !AUTOMATION_MODES.contains(&entry.automation.as_str()) {
            problems.push(format!(
                "{label}: unknown automation {:?}",
                entry.automation
            ));
        }
        if entry.automation == "cli"
            && (entry.toolchain.check.is_empty() || entry.toolchain.build.is_empty())
        {
            problems.push(format!(
                "{label}: automation cli needs both check and build commands"
            ));
        }
        if entry.automation == "cli" && entry.toolchain.detect.is_empty() {
            problems.push(format!(
                "{label}: automation cli needs a toolchain.detect name"
            ));
        }
    }

    if problems.is_empty() {
        Ok(())
    } else {
        Err(problems)
    }
}

/// Fingerprint checks for one entry.
fn validate_match_rule(label: &str, rule: &RecompMatchRule, problems: &mut Vec<String>) {
    if rule.is_empty() {
        problems.push(format!("{label}: match declares no fingerprint"));
    }
    if let Some(prefix) = rule.build_id_prefix.as_deref() {
        if !(4..=64).contains(&prefix.len()) || !prefix.len().is_multiple_of(2) || !is_hex(prefix) {
            problems.push(format!(
                "{label}: buildIdPrefix {prefix:?} is not 4-64 even-length hex digits"
            ));
        }
    }
    if let Some(code) = rule.game_code.as_deref() {
        if code.len() != 4 || !code.bytes().all(|byte| byte.is_ascii_alphanumeric()) {
            problems.push(format!(
                "{label}: gameCode {code:?} is not 4 alphanumeric characters"
            ));
        }
    }
    if let Some(hash) = rule.canonical_sha256.as_deref() {
        if hash.len() != 64 || !is_hex(hash) {
            problems.push(format!("{label}: canonicalSha256 is not 64 hex characters"));
        }
    }
    if let Some(title_id) = rule.title_id.as_deref() {
        if title_id.len() != 16 || !is_hex(title_id) {
            problems.push(format!(
                "{label}: titleId {title_id:?} is not 16 hex digits"
            ));
        }
    }
}

/// Toolchain checks for one entry.
fn validate_toolchain(label: &str, toolchain: &RecompToolchain, problems: &mut Vec<String>) {
    if !TOOLCHAIN_KINDS.contains(&toolchain.kind.as_str()) {
        problems.push(format!(
            "{label}: unknown toolchain kind {:?}",
            toolchain.kind
        ));
    }
    for (name, command) in [
        ("detect", &toolchain.detect),
        ("check", &toolchain.check),
        ("build", &toolchain.build),
    ] {
        if command
            .iter()
            .any(|token| token.trim().is_empty() || token.contains(char::is_whitespace))
        {
            problems.push(format!("{label}: {name} has an empty or spaced token"));
        }
    }
    if toolchain.kind == "builder" && (toolchain.check.is_empty() || toolchain.build.is_empty()) {
        problems.push(format!(
            "{label}: a builder needs both check and build commands"
        ));
    }
    if toolchain
        .requirements
        .iter()
        .any(|requirement| requirement.trim().is_empty())
    {
        problems.push(format!("{label}: empty requirement"));
    }
}

/// Kebab-case: lowercase ASCII alphanumerics and hyphens, no edge hyphen.
fn is_slug(value: &str) -> bool {
    !value.is_empty()
        && !value.starts_with('-')
        && !value.ends_with('-')
        && value
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
}

/// True when every character is an ASCII hex digit.
fn is_hex(value: &str) -> bool {
    value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The published Longshot build id, padded to a full 32-byte module id.
    fn longshot_build() -> String {
        format!("e0f3ccfa{}", "00".repeat(28))
    }

    /// The full Recompia main build id, as published.
    const RECOMPIA_BUILD: &str = "76a489f3bd3642fa5e18bd83d32c98bacc5f7d0e";

    fn nup(build_id: &str, title_id: &str) -> GameIdentity {
        GameIdentity::nup(
            "switch2",
            Some(build_id.to_string()),
            vec![title_id.to_string()],
        )
    }

    #[test]
    fn the_embedded_catalog_is_valid() {
        if let Err(problems) = validate(catalog()) {
            panic!("embedded catalog is invalid: {problems:#?}");
        }
        let ids: Vec<&str> = catalog()
            .entries
            .iter()
            .map(|entry| entry.id.as_str())
            .collect();
        for expected in [
            "longshot-oot-switch2",
            "recompia-pokopia-switch2",
            "xc2-ns2-recomp",
        ] {
            assert!(ids.contains(&expected), "missing {expected}: {ids:?}");
        }
    }

    #[test]
    fn validation_rejects_duplicates_and_empty_commands() {
        let mut broken = catalog().clone();
        broken.entries[0].toolchain.check.push(String::new());
        broken.entries[0].toolchain.build.clear();
        broken.entries[0].toolchain.detect.clear();
        broken.entries[1].id = broken.entries[0].id.clone();
        broken.entries[2].match_rule = RecompMatchRule::default();
        broken.entries[2].automation = "magic".to_string();

        let problems = validate(&broken).expect_err("catalog must be rejected");
        assert!(
            problems
                .iter()
                .any(|problem| problem.contains("duplicate id")),
            "{problems:?}"
        );
        assert!(
            problems
                .iter()
                .any(|problem| problem.contains("empty or spaced token")),
            "{problems:?}"
        );
        assert!(
            problems
                .iter()
                .any(|problem| problem.contains("no fingerprint")),
            "{problems:?}"
        );
        assert!(
            problems
                .iter()
                .any(|problem| problem.contains("unknown automation")),
            "{problems:?}"
        );
        assert!(
            problems
                .iter()
                .any(|problem| problem.contains("automation cli needs")),
            "{problems:?}"
        );
        assert!(
            problems
                .iter()
                .any(|problem| problem.contains("toolchain.detect")),
            "{problems:?}"
        );
    }

    #[test]
    fn the_cli_entry_declares_the_builder_to_detect() {
        let longshot = catalog()
            .entries
            .iter()
            .find(|entry| entry.id == "longshot-oot-switch2")
            .expect("the Longshot entry");
        assert_eq!(longshot.toolchain.detect, ["longshot-builder"]);

        let mut broken = catalog().clone();
        broken.entries[0].toolchain.detect = vec!["long shot".to_string()];
        let problems = validate(&broken).expect_err("a spaced detect name is rejected");
        assert!(
            problems
                .iter()
                .any(|problem| problem.contains("detect has an empty or spaced token")),
            "{problems:?}"
        );
    }

    #[test]
    fn only_longshot_is_driven_by_a_cli() {
        let cli: Vec<&str> = catalog()
            .entries
            .iter()
            .filter(|entry| entry.automation == "cli")
            .map(|entry| entry.id.as_str())
            .collect();
        assert_eq!(cli, ["longshot-oot-switch2"]);
        assert!(
            catalog()
                .entries
                .iter()
                .all(|entry| AUTOMATION_MODES.contains(&entry.automation.as_str())),
            "every entry declares a known automation mode"
        );
    }

    #[test]
    fn longshot_supported_build_is_supported() {
        let matches = candidates(&nup(&longshot_build(), "0400486024DEC000"));
        assert_eq!(matches.len(), 1, "{matches:#?}");
        assert_eq!(matches[0].entry.id, "longshot-oot-switch2");
        assert_eq!(matches[0].verdict, RecompVerdict::Supported);
        assert!(
            matches[0].reason.contains("e0f3ccfa"),
            "{}",
            matches[0].reason
        );
    }

    #[test]
    fn longshot_other_build_is_a_different_build() {
        let matches = candidates(&nup(&"ab".repeat(32), "0400486024DEC000"));
        assert_eq!(matches.len(), 1, "{matches:#?}");
        assert_eq!(matches[0].entry.id, "longshot-oot-switch2");
        assert_eq!(matches[0].verdict, RecompVerdict::DifferentBuild);
    }

    #[test]
    fn pokopia_published_build_is_supported() {
        let matches = candidates(&nup(RECOMPIA_BUILD, "0400A3A01EE4C000"));
        assert_eq!(matches.len(), 1, "{matches:#?}");
        assert_eq!(matches[0].entry.id, "recompia-pokopia-switch2");
        assert_eq!(matches[0].verdict, RecompVerdict::Supported);
    }

    #[test]
    fn a_container_without_a_readable_build_id_is_a_different_build() {
        let identity = GameIdentity::nup("switch2", None, vec!["0400486024DEC000".to_string()]);
        let matches = candidates(&identity);
        assert_eq!(matches.len(), 1, "{matches:#?}");
        assert_eq!(matches[0].verdict, RecompVerdict::DifferentBuild);
        assert!(matches[0].reason.contains("no readable build id"));
    }

    #[test]
    fn n64_cartridge_matches_by_game_code() {
        let identity =
            GameIdentity::cartridge("n64", Some("NBKE".to_string()), Some("11".repeat(32)));
        let matches = candidates(&identity);
        assert_eq!(matches.len(), 1, "{matches:#?}");
        assert_eq!(matches[0].entry.id, "lighthouse-banjo-kazooie");
        assert_eq!(matches[0].verdict, RecompVerdict::Supported);
        assert!(matches[0].reason.contains("NBKE"), "{}", matches[0].reason);
    }

    #[test]
    fn another_region_of_a_catalogued_cartridge_is_a_different_build() {
        let identity = GameIdentity::cartridge("n64", Some("NZSP".to_string()), None);
        let matches = candidates(&identity);
        assert_eq!(matches.len(), 1, "{matches:#?}");
        assert_eq!(matches[0].entry.id, "2ship2harkinian-majoras-mask");
        assert_eq!(matches[0].verdict, RecompVerdict::DifferentBuild);
    }

    #[test]
    fn an_unknown_rom_has_no_candidates() {
        let cartridge = GameIdentity::cartridge("n64", Some("ZZZE".to_string()), None);
        assert!(candidates(&cartridge).is_empty());
        let container = GameIdentity::nup(
            "switch2",
            Some("cd".repeat(32)),
            vec!["0100000000000000".to_string()],
        );
        assert!(candidates(&container).is_empty());
    }

    #[test]
    fn a_program_match_without_a_published_fingerprint_still_matches() {
        let identity = GameIdentity::nup(
            "switch2",
            Some("00".repeat(32)),
            vec!["0400E95004038001".to_string()],
        );
        let matches = candidates(&identity);
        assert_eq!(matches.len(), 1, "{matches:#?}");
        assert_eq!(matches[0].entry.id, "xc2-ns2-recomp");
        assert_eq!(matches[0].verdict, RecompVerdict::Supported);
        assert!(matches[0].reason.contains("no build fingerprint"));
    }
}
