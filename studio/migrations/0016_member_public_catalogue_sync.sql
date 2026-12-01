-- Member-side metadata only; no body, review evidence or billing data is copied.
CREATE TABLE member_public_catalogue_sync (
 content_key TEXT PRIMARY KEY REFERENCES member_content_catalog(content_key),
 public_path TEXT NOT NULL UNIQUE,
 title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 300),
 kind TEXT NOT NULL CHECK(kind IN ('article','judgment','statute','news','research')),
 artifact_sha256 TEXT NOT NULL CHECK(length(artifact_sha256)=64),
 deployment_commit TEXT NOT NULL CHECK(length(deployment_commit)=40),
 deployment_id TEXT NOT NULL,
 html_sha256 TEXT NOT NULL CHECK(length(html_sha256)=64),
 proof_sha256 TEXT NOT NULL CHECK(length(proof_sha256)=64),
 staff_receipt_sha256 TEXT NOT NULL CHECK(length(staff_receipt_sha256)=64),
 observed_at INTEGER NOT NULL,
 synced_at INTEGER NOT NULL DEFAULT (unixepoch())
);
-- Reject all existing catalogue keys and paths, including withdrawn or premium keys.
-- A successful insert creates the public row in the same SQLite statement.
CREATE TRIGGER member_public_catalogue_sync_insert BEFORE INSERT ON member_public_catalogue_sync BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM member_content_catalog WHERE content_key=NEW.content_key OR public_path=NEW.public_path)
 OR EXISTS(SELECT 1 FROM member_premium_content WHERE content_key=NEW.content_key)
 THEN RAISE(ABORT,'Existing catalogue identity or path; manual review required') END;
 INSERT INTO member_content_catalog(content_key,title,kind,access_level,public_path,status)
 VALUES(NEW.content_key,NEW.title,NEW.kind,'public',NEW.public_path,'published');
END;
CREATE TRIGGER member_public_catalogue_sync_no_update BEFORE UPDATE ON member_public_catalogue_sync BEGIN
 SELECT RAISE(ABORT,'Catalogue sync evidence is append-only');
END;
CREATE TRIGGER member_public_catalogue_sync_no_delete BEFORE DELETE ON member_public_catalogue_sync BEGIN
 SELECT RAISE(ABORT,'Catalogue sync evidence is append-only');
END;
