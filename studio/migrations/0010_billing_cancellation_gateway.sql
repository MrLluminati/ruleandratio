-- Preserve historical manual requests; never automatically resubmit them.
ALTER TABLE billing_cancellation_requests ADD COLUMN gateway_state TEXT NOT NULL DEFAULT 'manual' CHECK(gateway_state IN ('manual','sending','accepted','review'));
ALTER TABLE billing_cancellation_requests ADD COLUMN gateway_cycle_end INTEGER;
ALTER TABLE billing_cancellation_requests ADD COLUMN gateway_updated_at INTEGER;
