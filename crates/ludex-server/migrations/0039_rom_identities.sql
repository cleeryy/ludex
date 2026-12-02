-- Byte-level ROM identification.
--
-- A ROM root used to trust the file name: `Pokemon Emerald.gba` was labelled
-- GBA whatever its bytes said, and the game code, region and revision printed
-- on the cartridge header were lost. `ludex_core::rom_identity` reads the
-- header (at most the first 64 KiB) and `canonical_sha256` hashes the dump
-- after undoing N64 byte/word swaps and SNES copier headers, so a `.z64`, a
-- `.v64` and a `.n64` copy of one cartridge share one digest.
--
-- The scanner stores one row per version:
--
-- * `platform`, `game_code`, `header_title`, `region`, `revision` and
--   `byte_order` come from the header, not the file name.
-- * `canonical_sha256` is the dump-independent digest, kept separate from
--   `game_versions.content_sha256` (which always describes the stored bytes).
-- * `confidence` is `guess`, `likely` or `certain`; a truncated or forged
--   header writes no row at all instead of inventing one.
-- * Re-scans upsert on the primary key, so identity never duplicates.
--
-- The canonical index answers "do I already own this cartridge under another
-- extension?" without walking every version row.

CREATE TABLE IF NOT EXISTS rom_identities (
    version_id       INTEGER PRIMARY KEY REFERENCES game_versions(id) ON DELETE CASCADE,
    platform         TEXT,
    game_code        TEXT,
    header_title     TEXT,
    region           TEXT,
    revision         INTEGER,
    byte_order       TEXT,
    canonical_sha256 TEXT,
    confidence       TEXT    NOT NULL,
    identified_at    TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rom_identities_canonical
    ON rom_identities(canonical_sha256);
