-- Latest read-only reconciliation snapshot; no provider payloads or contact data.
CREATE TABLE billing_audit_snapshots (
 subscription_id TEXT PRIMARY KEY REFERENCES billing_subscriptions(id),
 checked_at INTEGER NOT NULL,
 complete INTEGER NOT NULL CHECK(complete IN (0,1)),
 provider_status TEXT,
 provider_paid_count INTEGER,
 ledger_charge_count INTEGER NOT NULL,
 flags_json TEXT NOT NULL
);
CREATE INDEX billing_audit_checked ON billing_audit_snapshots(checked_at);
CREATE VIEW billing_audit_pending_attempts AS
 SELECT 'provisioning' AS kind,local_id AS reference,state,updated_at FROM billing_provisioning_attempts WHERE state IN ('reserved','review')
 UNION ALL
 SELECT 'cancellation',subscription_id,gateway_state,COALESCE(gateway_updated_at,requested_at) FROM billing_cancellation_requests WHERE status='requested';
