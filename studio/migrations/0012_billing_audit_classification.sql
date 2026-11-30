-- Read-only classification of the latest audit flags. Unknown flags require review.
CREATE VIEW billing_audit_findings AS
 SELECT a.subscription_id,a.checked_at,a.complete,j.value AS flag,
 CASE
  WHEN j.value IN ('CUSTOMER_EMAIL_UNAVAILABLE','PAYMENT_EMAIL_FALLBACK_MATCH') THEN 'informational'
  WHEN j.value IN ('SUBSCRIPTION_MAPPING_MISMATCH','PLAN_PRICE_OR_CURRENCY_MISMATCH','PAYMENT_MAPPING_OR_AMOUNT_MISMATCH','ENTITLEMENT_MAPPING_REVIEW','REFUND_HOLD_ACCESS_CONFLICT','PROVIDER_REFUND_NOT_RECONCILED') THEN 'critical'
  ELSE 'warning'
 END AS severity
 FROM billing_audit_snapshots a CROSS JOIN json_each(a.flags_json) j;
