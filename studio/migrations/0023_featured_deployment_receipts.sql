-- Staff-only point-in-time observations; no publication status or entitlement grants.
-- Separate featured-only receipt ledger; the standard and inline ledgers remain unchanged.
CREATE TABLE editorial_featured_deployment_receipts (
 receipt_sha256 TEXT PRIMARY KEY CHECK(length(receipt_sha256)=64),
 release_id TEXT NOT NULL REFERENCES editorial_release_contracts(id),
 deployment_id TEXT NOT NULL,
 merge_commit TEXT NOT NULL CHECK(length(merge_commit)=40),
 deployment_commit TEXT NOT NULL CHECK(length(deployment_commit)=40),
 observed_at INTEGER NOT NULL,
 recorded_at INTEGER NOT NULL DEFAULT (unixepoch()),
 receipt_json TEXT NOT NULL CHECK(json_valid(receipt_json)),
 UNIQUE(release_id,deployment_id),
 CHECK(json_extract(receipt_json,'$.schema') IS 'rr.media-deployment-receipt.v2'),
 CHECK(json_extract(receipt_json,'$.state') IS 'observed-deployed'),
 CHECK(json_extract(receipt_json,'$.releaseId') IS release_id),
 CHECK(json_extract(receipt_json,'$.deployment.id') IS deployment_id),
 CHECK(json_extract(receipt_json,'$.mergeCommit') IS merge_commit),
 CHECK(json_extract(receipt_json,'$.deploymentCommit') IS deployment_commit)
);
CREATE INDEX editorial_featured_deployment_release ON editorial_featured_deployment_receipts(release_id,observed_at DESC);
CREATE TRIGGER editorial_featured_deployment_no_update BEFORE UPDATE ON editorial_featured_deployment_receipts BEGIN
 SELECT RAISE(ABORT,'Featured deployment receipts are append-only');
END;
CREATE TRIGGER editorial_featured_deployment_no_delete BEFORE DELETE ON editorial_featured_deployment_receipts BEGIN
 SELECT RAISE(ABORT,'Featured deployment receipts are append-only');
END;
-- Also block REPLACE semantics when recursive triggers are disabled.
CREATE TRIGGER editorial_featured_deployment_no_replace BEFORE INSERT ON editorial_featured_deployment_receipts
 WHEN EXISTS(SELECT 1 FROM editorial_featured_deployment_receipts WHERE receipt_sha256=NEW.receipt_sha256 OR (release_id=NEW.release_id AND deployment_id=NEW.deployment_id))
 BEGIN SELECT RAISE(ABORT,'Featured deployment receipt already recorded'); END;
