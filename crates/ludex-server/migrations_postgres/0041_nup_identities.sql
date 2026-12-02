-- `.nup` (NUP — NX Package Format) identification, PostgreSQL edition.
--
-- Same table and index as `0041_nup_identities.sql`. `version_id` is BIGINT to
-- match the i64 version ids sqlx decodes on both engines, and `format_major`
-- is BIGINT for the same reason (an INT4 would refuse the i64 decode).
--
-- `titles` is a JSON array of `{ kind, id, version }` in table-of-contents
-- order, and `build_id` is the NSO module id of the chosen `exefs/main`.

CREATE TABLE IF NOT EXISTS nup_identities (
    version_id   BIGINT PRIMARY KEY REFERENCES game_versions(id) ON DELETE CASCADE,
    format_major BIGINT NOT NULL,
    build_id     TEXT,
    titles       TEXT   NOT NULL,
    identified_at TEXT  NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_nup_identities_build_id
    ON nup_identities(build_id);
