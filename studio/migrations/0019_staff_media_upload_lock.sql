-- Staff only. At most one R2 upload may be in flight.
CREATE TABLE staff_media_upload_lock (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 upload_id TEXT NOT NULL UNIQUE CHECK(length(upload_id)=36),
 actor_id TEXT NOT NULL REFERENCES staff_accounts(id),
 created_at INTEGER NOT NULL,
 bytes INTEGER NOT NULL CHECK(bytes BETWEEN 1 AND 5242880)
);
