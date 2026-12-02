-- `.nup` (NUP — NX Package Format) identification.
--
-- A `.nup` is a single-file container of already-decrypted Switch 1/2 trees
-- (base, update and add-on packages). `ludex_core::nup` reads only the
-- superblock, the checksum-verified table of contents, one `exefs` directory
-- and the first 96 bytes of its `main` NSO; nothing is unpacked.
--
-- The shape does not fit `rom_identities`: a cartridge header names one
-- platform, game code and region, while a container lists several packages
-- with their own title ids and opaque versions. The scanner therefore keeps
-- one row per version here:
--
-- * `format_major` is the NUP format major (always 1 today).
-- * `build_id` is the 32-byte NSO module id of the chosen `exefs/main`,
--   lowercase hex; recomp catalogs match a prefix of it.
-- * `titles` is a JSON array of `{ kind, id, version }`, in table-of-contents
--   order. `version` is the raw `u32` from the package record, widened and
--   never decoded.
-- * Re-scans upsert on the primary key, so identity never duplicates.
--
-- The build-id index answers "which dump is this recomp build?" without
-- walking every version row.

CREATE TABLE IF NOT EXISTS nup_identities (
    version_id   INTEGER PRIMARY KEY REFERENCES game_versions(id) ON DELETE CASCADE,
    format_major INTEGER NOT NULL,
    build_id     TEXT,
    titles       TEXT    NOT NULL,
    identified_at TEXT   NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_nup_identities_build_id
    ON nup_identities(build_id);
