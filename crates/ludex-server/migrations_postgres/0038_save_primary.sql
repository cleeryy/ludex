-- Global save manager, PostgreSQL edition.
--
-- Same table and index as `0038_save_primary.sql`. BIGINT columns match the
-- i64 row decoders sqlx uses for both engines. `snapshot_id` is nullable so
-- `ON DELETE SET NULL` can clear the pointer when the snapshot is removed.

CREATE TABLE IF NOT EXISTS save_primary (
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    game_id     BIGINT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    snapshot_id BIGINT REFERENCES save_snapshots(id) ON DELETE SET NULL,
    promoted_at TEXT   NOT NULL,
    device_id   TEXT,
    PRIMARY KEY (user_id, game_id)
);

CREATE INDEX IF NOT EXISTS idx_save_snapshots_user_created
    ON save_snapshots(user_id, created_at DESC, id DESC);
