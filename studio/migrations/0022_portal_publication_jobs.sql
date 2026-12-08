-- STAFF ONLY. Apply before enabling the future Studio portal publication action.
-- A ready job is a durable commit lock; no time-based takeover or expiry.
CREATE TABLE portal_publication_jobs (
 id TEXT PRIMARY KEY CHECK(length(id)=36),
 document_id TEXT NOT NULL REFERENCES editorial_documents(id),
 slug TEXT NOT NULL,
 public_path TEXT NOT NULL,
 route_id TEXT NOT NULL UNIQUE CHECK(length(route_id)=36),
 revision_id TEXT NOT NULL UNIQUE CHECK(length(revision_id)=36),
 revision_hash TEXT NOT NULL CHECK(length(revision_hash)=64),
 review_id TEXT NOT NULL REFERENCES editorial_reviews(id),
 reviewer_id TEXT NOT NULL REFERENCES staff_accounts(id),
 generation INTEGER NOT NULL CHECK(generation>=0),
 binding_sha256 TEXT NOT NULL CHECK(length(binding_sha256)=64),
 requested_by TEXT NOT NULL REFERENCES staff_accounts(id),
 payload_json TEXT NOT NULL CHECK(json_valid(payload_json) AND length(CAST(payload_json AS BLOB))<=262144),
 payload_sha256 TEXT NOT NULL CHECK(length(payload_sha256)=64),
 created_at INTEGER NOT NULL CHECK(created_at>0),
 state TEXT NOT NULL DEFAULT 'ready' CHECK(state IN ('ready','verified','cancelled')),
 finished_at INTEGER,
 finished_by TEXT REFERENCES staff_accounts(id),
 CHECK((state='ready' AND finished_at IS NULL AND finished_by IS NULL) OR (state<>'ready' AND finished_at>=created_at AND finished_by IS NOT NULL)),
 FOREIGN KEY(document_id,revision_hash) REFERENCES editorial_revisions(document_id,sha256)
);
CREATE UNIQUE INDEX portal_jobs_document ON portal_publication_jobs(document_id) WHERE state<>'cancelled';
CREATE UNIQUE INDEX portal_jobs_slug ON portal_publication_jobs(slug) WHERE state<>'cancelled';
CREATE UNIQUE INDEX portal_jobs_path ON portal_publication_jobs(public_path) WHERE state<>'cancelled';
CREATE TRIGGER portal_jobs_insert BEFORE INSERT ON portal_publication_jobs BEGIN
 SELECT CASE WHEN NEW.state<>'ready' OR EXISTS(SELECT 1 FROM portal_publication_jobs WHERE id=NEW.id OR route_id=NEW.route_id OR revision_id=NEW.revision_id)
 OR NOT EXISTS(SELECT 1 FROM editorial_documents d JOIN editorial_reviews r ON r.id=d.current_review_id JOIN staff_accounts a ON a.id=NEW.requested_by JOIN staff_accounts b ON b.id=r.reviewer_id WHERE d.id=NEW.document_id AND d.kind='article' AND d.status='approved' AND d.generation=NEW.generation AND d.current_revision_hash=NEW.revision_hash AND r.id=NEW.review_id AND r.reviewer_id=NEW.reviewer_id AND r.document_id=d.id AND r.decision='approved' AND r.revision_hash=d.current_revision_hash AND r.review_plan_hash=d.review_plan_hash AND json_extract(r.evidence_json,'$.releaseScope')='public-release' AND a.status='active' AND a.role IN ('owner','admin') AND b.status='active' AND b.role IN ('owner','admin','reviewer'))
 OR EXISTS(SELECT 1 FROM editorial_release_identities WHERE document_id=NEW.document_id OR slug=NEW.slug OR public_path=NEW.public_path)
 THEN RAISE(ABORT,'Portal publication approval or identity conflict') END;
END;
CREATE TRIGGER portal_jobs_change BEFORE UPDATE ON portal_publication_jobs BEGIN
 SELECT CASE WHEN OLD.state<>'ready' OR NEW.state NOT IN ('verified','cancelled') OR NEW.id<>OLD.id OR NEW.document_id<>OLD.document_id OR NEW.slug<>OLD.slug OR NEW.public_path<>OLD.public_path OR NEW.route_id<>OLD.route_id OR NEW.revision_id<>OLD.revision_id OR NEW.revision_hash<>OLD.revision_hash OR NEW.review_id<>OLD.review_id OR NEW.reviewer_id<>OLD.reviewer_id OR NEW.generation<>OLD.generation OR NEW.binding_sha256<>OLD.binding_sha256 OR NEW.requested_by<>OLD.requested_by OR NEW.payload_json<>OLD.payload_json OR NEW.payload_sha256<>OLD.payload_sha256 OR NEW.created_at<>OLD.created_at OR NOT EXISTS(SELECT 1 FROM staff_accounts WHERE id=NEW.finished_by AND status='active' AND role IN ('owner','admin')) THEN RAISE(ABORT,'Invalid publication job transition') END;
END;
CREATE TRIGGER portal_jobs_no_delete BEFORE DELETE ON portal_publication_jobs BEGIN SELECT RAISE(ABORT,'Publication job history is retained'); END;
CREATE TRIGGER portal_jobs_audit_start AFTER INSERT ON portal_publication_jobs BEGIN
 INSERT INTO audit_events VALUES (NEW.id||':ready',NEW.requested_by,'portal-publication-ready',NEW.document_id,NEW.revision_hash,NEW.created_at,json_object('jobId',NEW.id,'publicPath',NEW.public_path,'payloadSha256',NEW.payload_sha256));
END;
CREATE TRIGGER portal_jobs_audit_finish AFTER UPDATE ON portal_publication_jobs BEGIN
 INSERT INTO audit_events VALUES (NEW.id||':'||NEW.state,NEW.finished_by,'portal-publication-'||NEW.state,NEW.document_id,NEW.revision_hash,NEW.finished_at,json_object('jobId',NEW.id,'publicPath',NEW.public_path,'payloadSha256',NEW.payload_sha256));
END;
CREATE TRIGGER portal_lock_document_update BEFORE UPDATE ON editorial_documents WHEN EXISTS(SELECT 1 FROM portal_publication_jobs WHERE document_id=OLD.id AND state='ready') BEGIN SELECT RAISE(ABORT,'Publication commit in progress'); END;
CREATE TRIGGER portal_lock_document_delete BEFORE DELETE ON editorial_documents WHEN EXISTS(SELECT 1 FROM portal_publication_jobs WHERE document_id=OLD.id AND state='ready') BEGIN SELECT RAISE(ABORT,'Publication commit in progress'); END;
CREATE TRIGGER portal_lock_review_update BEFORE UPDATE ON editorial_reviews WHEN EXISTS(SELECT 1 FROM portal_publication_jobs WHERE review_id=OLD.id AND state='ready') BEGIN SELECT RAISE(ABORT,'Publication commit in progress'); END;
CREATE TRIGGER portal_lock_review_delete BEFORE DELETE ON editorial_reviews WHEN EXISTS(SELECT 1 FROM portal_publication_jobs WHERE review_id=OLD.id AND state='ready') BEGIN SELECT RAISE(ABORT,'Publication commit in progress'); END;
CREATE TRIGGER portal_lock_revision_update BEFORE UPDATE ON editorial_revisions WHEN EXISTS(SELECT 1 FROM portal_publication_jobs WHERE document_id=OLD.document_id AND revision_hash=OLD.sha256 AND state='ready') BEGIN SELECT RAISE(ABORT,'Publication commit in progress'); END;
CREATE TRIGGER portal_lock_revision_delete BEFORE DELETE ON editorial_revisions WHEN EXISTS(SELECT 1 FROM portal_publication_jobs WHERE document_id=OLD.document_id AND revision_hash=OLD.sha256 AND state='ready') BEGIN SELECT RAISE(ABORT,'Publication commit in progress'); END;
CREATE TRIGGER portal_lock_staff_update BEFORE UPDATE ON staff_accounts WHEN (NEW.id<>OLD.id OR NEW.role<>OLD.role OR NEW.status<>OLD.status) AND EXISTS(SELECT 1 FROM portal_publication_jobs WHERE state='ready' AND (requested_by=OLD.id OR reviewer_id=OLD.id)) BEGIN SELECT RAISE(ABORT,'Publication commit in progress'); END;
CREATE TRIGGER portal_lock_staff_delete BEFORE DELETE ON staff_accounts WHEN EXISTS(SELECT 1 FROM portal_publication_jobs WHERE state='ready' AND (requested_by=OLD.id OR reviewer_id=OLD.id)) BEGIN SELECT RAISE(ABORT,'Publication commit in progress'); END;
CREATE TRIGGER portal_lock_legacy_insert BEFORE INSERT ON editorial_release_identities WHEN EXISTS(SELECT 1 FROM portal_publication_jobs WHERE state<>'cancelled' AND (document_id=NEW.document_id OR slug=NEW.slug OR public_path=NEW.public_path)) BEGIN SELECT RAISE(ABORT,'Portal publication identity reserved'); END;
CREATE TRIGGER portal_lock_legacy_update BEFORE UPDATE ON editorial_release_identities WHEN EXISTS(SELECT 1 FROM portal_publication_jobs WHERE state<>'cancelled' AND (document_id=NEW.document_id OR slug=NEW.slug OR public_path=NEW.public_path)) BEGIN SELECT RAISE(ABORT,'Portal publication identity reserved'); END;
