-- Bare-file ROM uploads (#393): same columns as
-- `0040_upload_kind.sql`. `root_id` matches the BIGINT id of `library_roots`.

ALTER TABLE uploads ADD COLUMN kind TEXT NOT NULL DEFAULT 'game';
ALTER TABLE uploads ADD COLUMN root_id BIGINT REFERENCES library_roots(id) ON DELETE SET NULL;
