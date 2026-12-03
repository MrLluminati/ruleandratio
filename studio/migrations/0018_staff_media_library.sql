-- Staff database only. No public R2 objects or member records.
CREATE TABLE staff_media_assets (
 id TEXT PRIMARY KEY CHECK(length(id)=36),
 sha256 TEXT NOT NULL CHECK(length(sha256)=64),
 mime TEXT NOT NULL CHECK(mime IN ('image/png','image/jpeg','image/webp')),
 bytes INTEGER NOT NULL CHECK(bytes BETWEEN 1 AND 5242880),
 width INTEGER NOT NULL CHECK(width BETWEEN 1 AND 6000),
 height INTEGER NOT NULL CHECK(height BETWEEN 1 AND 6000),
 title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
 alt_text TEXT NOT NULL CHECK(length(alt_text) BETWEEN 1 AND 500),
 caption TEXT NOT NULL DEFAULT '' CHECK(length(caption)<=500),
 credit TEXT NOT NULL CHECK(length(credit) BETWEEN 1 AND 300),
 rights_note TEXT NOT NULL CHECK(length(rights_note) BETWEEN 1 AND 1000),
 uploaded_by TEXT NOT NULL REFERENCES staff_accounts(id),
 created_at INTEGER NOT NULL,
 CHECK(width*height<=24000000)
);
CREATE INDEX staff_media_assets_created ON staff_media_assets(created_at DESC,id);
CREATE TRIGGER staff_media_assets_no_update BEFORE UPDATE ON staff_media_assets BEGIN SELECT RAISE(ABORT,'Media assets are immutable'); END;
CREATE TRIGGER staff_media_assets_no_delete BEFORE DELETE ON staff_media_assets BEGIN SELECT RAISE(ABORT,'Media assets are immutable'); END;
