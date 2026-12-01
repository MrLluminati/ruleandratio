-- Staff-side planning records only. No publication, member catalogue or entitlement changes.
CREATE TABLE editorial_release_identities (
 document_id TEXT PRIMARY KEY REFERENCES editorial_documents(id),
 content_key TEXT NOT NULL UNIQUE CHECK(length(content_key)<=100),
 slug TEXT NOT NULL UNIQUE,
 target TEXT NOT NULL CHECK(target IN ('public','premium')),
 public_path TEXT UNIQUE,
 CHECK((target='public' AND public_path IS NOT NULL) OR (target='premium' AND public_path IS NULL))
);
CREATE TABLE editorial_release_contracts (
 id TEXT PRIMARY KEY,
 document_id TEXT NOT NULL REFERENCES editorial_release_identities(document_id),
 revision_hash TEXT NOT NULL,
 review_id TEXT NOT NULL REFERENCES editorial_reviews(id),
 generation INTEGER NOT NULL CHECK(generation>=0),
 requested_by TEXT NOT NULL REFERENCES staff_accounts(id),
 created_at INTEGER NOT NULL,
 contract_json TEXT NOT NULL CHECK(json_valid(contract_json)),
 contract_sha256 TEXT NOT NULL CHECK(length(contract_sha256)=64),
 FOREIGN KEY(document_id,revision_hash) REFERENCES editorial_revisions(document_id,sha256)
);
CREATE INDEX editorial_release_contracts_document ON editorial_release_contracts(document_id,created_at DESC,id);
