-- Bare-file ROM uploads (#393): an upload session is either an archive that is
-- indexed as a game (`kind = 'game'`, the default and the historical
-- behaviour) or a single ROM image that lands in the selected ROM root
-- (`kind = 'rom'`). `root_id` is the target `library_roots` row, set once at
-- create time so `complete` (which receives no body) knows where to move the
-- assembled file.

ALTER TABLE uploads ADD COLUMN kind TEXT NOT NULL DEFAULT 'game';
ALTER TABLE uploads ADD COLUMN root_id INTEGER REFERENCES library_roots(id) ON DELETE SET NULL;
