-- Staff only. Original image registry and bytes remain immutable.
CREATE TABLE staff_media_metadata (
 asset_id TEXT NOT NULL REFERENCES staff_media_assets(id),
 version INTEGER NOT NULL CHECK(version>=1),
 title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
 alt_text TEXT NOT NULL CHECK(length(alt_text) BETWEEN 1 AND 500),
 caption TEXT NOT NULL CHECK(length(caption)<=500),
 credit TEXT NOT NULL CHECK(length(credit) BETWEEN 1 AND 300),
 rights_note TEXT NOT NULL CHECK(length(rights_note) BETWEEN 1 AND 1000),
 edited_by TEXT NOT NULL REFERENCES staff_accounts(id),
 created_at INTEGER NOT NULL,
 PRIMARY KEY(asset_id,version)
);
INSERT INTO staff_media_metadata SELECT id,1,title,alt_text,caption,credit,rights_note,uploaded_by,created_at FROM staff_media_assets;
CREATE TABLE staff_media_approvals (
 asset_id TEXT NOT NULL,
 version INTEGER NOT NULL,
 approved_by TEXT NOT NULL REFERENCES staff_accounts(id),
 approved_at INTEGER NOT NULL,
 PRIMARY KEY(asset_id,version),
 FOREIGN KEY(asset_id,version) REFERENCES staff_media_metadata(asset_id,version)
);
-- Legacy uploads were not explicitly approved; remain pending standalone approval.
CREATE TRIGGER staff_media_metadata_no_update BEFORE UPDATE ON staff_media_metadata BEGIN SELECT RAISE(ABORT,'Media metadata versions are immutable'); END;
CREATE TRIGGER staff_media_metadata_no_delete BEFORE DELETE ON staff_media_metadata BEGIN SELECT RAISE(ABORT,'Media metadata versions are immutable'); END;
CREATE TRIGGER staff_media_approvals_no_update BEFORE UPDATE ON staff_media_approvals BEGIN SELECT RAISE(ABORT,'Media approvals are immutable'); END;
CREATE TRIGGER staff_media_approvals_no_delete BEFORE DELETE ON staff_media_approvals BEGIN SELECT RAISE(ABORT,'Media approvals are immutable'); END;
CREATE VIEW staff_media_current AS
 SELECT a.id,a.sha256,a.mime,a.bytes,a.width,a.height,a.uploaded_by,a.created_at,
 m.version,m.title,m.alt_text,m.caption,m.credit,m.rights_note,m.edited_by,m.created_at AS edited_at,
 CASE WHEN p.asset_id IS NULL THEN 0 ELSE 1 END AS approved
 FROM staff_media_assets a JOIN staff_media_metadata m ON m.asset_id=a.id
 LEFT JOIN staff_media_approvals p ON p.asset_id=m.asset_id AND p.version=m.version
 WHERE m.version=(SELECT MAX(v.version) FROM staff_media_metadata v WHERE v.asset_id=a.id);
