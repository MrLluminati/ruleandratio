-- Add optional staff display metadata; authorization remains in staff_accounts.
CREATE TABLE IF NOT EXISTS staff_profile_details (
 staff_id TEXT PRIMARY KEY REFERENCES staff_accounts(id) ON DELETE CASCADE,
 full_name TEXT NOT NULL DEFAULT '' CHECK(length(full_name)<=160),
 designation TEXT NOT NULL DEFAULT '' CHECK(length(designation)<=120),
 biography TEXT NOT NULL DEFAULT '' CHECK(length(biography)<=1500),
 updated_at INTEGER NOT NULL
);
