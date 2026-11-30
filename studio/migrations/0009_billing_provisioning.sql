-- One durable provisioning reservation per member. Never auto-release an ambiguous provider POST.
CREATE TABLE billing_provisioning_attempts (
 member_id TEXT PRIMARY KEY REFERENCES member_profiles(id),
 local_id TEXT NOT NULL UNIQUE,
 plan_id TEXT NOT NULL REFERENCES billing_plans(id),
 state TEXT NOT NULL CHECK(state IN ('reserved','created','review')),
 provider_subscription_id TEXT,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL
);
