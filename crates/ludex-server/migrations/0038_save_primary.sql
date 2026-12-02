-- Global save manager.
--
-- `save_primary` is the per-game "this is the save I keep" pointer chosen from
-- the cross-game save list. It is not a second source of truth for history:
-- `conflict_of` stays the authority on conflicts, and the pointer only wins
-- over `created_at` when picking the latest snapshot of a game. `snapshot_id`
-- is nullable so `ON DELETE SET NULL` can clear the pointer when the snapshot
-- itself is removed, and the row survives as an empty slot.
--
-- `idx_save_snapshots_user_created` serves the global list: one user's rows
-- ordered by `created_at DESC, id DESC` for keyset pagination.

CREATE TABLE IF NOT EXISTS save_primary (
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    game_id     INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    snapshot_id INTEGER REFERENCES save_snapshots(id) ON DELETE SET NULL,
    promoted_at TEXT    NOT NULL,
    device_id   TEXT,
    PRIMARY KEY (user_id, game_id)
);

CREATE INDEX IF NOT EXISTS idx_save_snapshots_user_created
    ON save_snapshots(user_id, created_at DESC, id DESC);
