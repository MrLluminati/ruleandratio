-- Historical, point-in-time evidence only. Does not grant publication or member access.
CREATE TABLE editorial_public_deployment_receipts (
 receipt_sha256 TEXT PRIMARY KEY CHECK(length(receipt_sha256)=64),
 release_id TEXT NOT NULL REFERENCES editorial_release_contracts(id),
 deployment_id TEXT NOT NULL,
 merge_commit TEXT NOT NULL CHECK(length(merge_commit)=40),
 observed_at INTEGER NOT NULL,
 recorded_at INTEGER NOT NULL DEFAULT (unixepoch()),
 receipt_json TEXT NOT NULL CHECK(json_valid(receipt_json)),
 UNIQUE(release_id,deployment_id),
 CHECK(json_extract(receipt_json,'$.schema') IS 'rr.public-deployment-receipt.v1'),
 CHECK(json_extract(receipt_json,'$.state') IS 'observed-deployed'),
 CHECK(json_extract(receipt_json,'$.releaseId') IS release_id),
 CHECK(json_extract(receipt_json,'$.deployment.id') IS deployment_id),
 CHECK(json_extract(receipt_json,'$.mergeCommit') IS merge_commit)
);
CREATE INDEX editorial_public_deployment_release ON editorial_public_deployment_receipts(release_id,observed_at DESC);
CREATE TRIGGER editorial_public_deployment_no_update BEFORE UPDATE ON editorial_public_deployment_receipts BEGIN
 SELECT RAISE(ABORT,'Deployment receipts are append-only');
END;
CREATE TRIGGER editorial_public_deployment_no_delete BEFORE DELETE ON editorial_public_deployment_receipts BEGIN
 SELECT RAISE(ABORT,'Deployment receipts are append-only');
END;
