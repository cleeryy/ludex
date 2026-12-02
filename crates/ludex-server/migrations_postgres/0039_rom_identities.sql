-- Byte-level ROM identification, PostgreSQL edition.
--
-- Same table and index as `0039_rom_identities.sql`. `version_id` is BIGINT to
-- match the i64 version ids sqlx decodes on both engines, and `revision` is
-- BIGINT for the same reason (an INT4 would refuse the i64 decode).
--
-- `canonical_sha256` is the dump-independent digest (N64 byte/word swaps undone,
-- SNES copier header stripped) and stays separate from
-- `game_versions.content_sha256`, which always describes the stored bytes.

CREATE TABLE IF NOT EXISTS rom_identities (
    version_id       BIGINT PRIMARY KEY REFERENCES game_versions(id) ON DELETE CASCADE,
    platform         TEXT,
    game_code        TEXT,
    header_title     TEXT,
    region           TEXT,
    revision         BIGINT,
    byte_order       TEXT,
    canonical_sha256 TEXT,
    confidence       TEXT NOT NULL,
    identified_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rom_identities_canonical
    ON rom_identities(canonical_sha256);
