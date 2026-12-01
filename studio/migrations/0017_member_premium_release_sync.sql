-- Member staging only: exact reviewed body and metadata are inserted atomically.
CREATE TABLE member_premium_release_sync (
 content_key TEXT PRIMARY KEY REFERENCES member_content_catalog(content_key),
 slug TEXT NOT NULL UNIQUE,
 title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 300),
 kind TEXT NOT NULL CHECK(kind IN ('article','judgment','news','research')),
 contract_sha256 TEXT NOT NULL CHECK(length(contract_sha256)=64),
 revision_sha256 TEXT NOT NULL CHECK(length(revision_sha256)=64),
 body_sha256 TEXT NOT NULL CHECK(length(body_sha256)=64),
 public_metadata_json TEXT NOT NULL CHECK(json_valid(public_metadata_json)),
 staging_test INTEGER NOT NULL CHECK(staging_test IN (0,1)),
 synced_at INTEGER NOT NULL DEFAULT (unixepoch())
);
-- Transient ingress row exists only within the atomic INSERT statement.
CREATE TABLE member_premium_release_ingress (
 content_key TEXT PRIMARY KEY,
 slug TEXT NOT NULL,
 title TEXT NOT NULL,
 kind TEXT NOT NULL,
 contract_sha256 TEXT NOT NULL,
 revision_sha256 TEXT NOT NULL,
 body_sha256 TEXT NOT NULL,
 public_metadata_json TEXT NOT NULL CHECK(json_valid(public_metadata_json)),
 body_markdown TEXT NOT NULL CHECK(length(body_markdown) BETWEEN 1 AND 250000),
 staging_test INTEGER NOT NULL CHECK(staging_test IN (0,1))
);
CREATE TRIGGER member_premium_release_ingress_insert AFTER INSERT ON member_premium_release_ingress BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM member_content_catalog WHERE content_key=NEW.content_key OR (access_level='public' AND public_path LIKE '%/'||NEW.slug||'/'))
 OR EXISTS(SELECT 1 FROM member_premium_content WHERE content_key=NEW.content_key)
 OR EXISTS(SELECT 1 FROM member_premium_release_sync WHERE slug=NEW.slug)
 THEN RAISE(ABORT,'Existing catalogue identity or slug; manual review required') END;
 INSERT INTO member_content_catalog(content_key,title,kind,access_level,public_path,status)
 VALUES(NEW.content_key,NEW.title,NEW.kind,'premium',NULL,'published');
 INSERT INTO member_premium_content(content_key,body_markdown) VALUES(NEW.content_key,NEW.body_markdown);
 INSERT INTO member_premium_release_sync(content_key,slug,title,kind,contract_sha256,revision_sha256,body_sha256,public_metadata_json,staging_test)
 VALUES(NEW.content_key,NEW.slug,NEW.title,NEW.kind,NEW.contract_sha256,NEW.revision_sha256,NEW.body_sha256,NEW.public_metadata_json,NEW.staging_test);
 DELETE FROM member_premium_release_ingress WHERE content_key=NEW.content_key;
END;
CREATE TRIGGER member_premium_release_sync_no_update BEFORE UPDATE ON member_premium_release_sync BEGIN
 SELECT RAISE(ABORT,'Premium release evidence is append-only');
END;
CREATE TRIGGER member_premium_release_sync_no_delete BEFORE DELETE ON member_premium_release_sync BEGIN
 SELECT RAISE(ABORT,'Premium release evidence is append-only');
END;
