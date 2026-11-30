-- Private contact data from verified member OIDC login only; never used as an identity key.
CREATE TABLE member_verified_contacts (
 member_id TEXT PRIMARY KEY REFERENCES member_profiles(id) ON DELETE CASCADE,
 email TEXT NOT NULL CHECK(length(email) BETWEEN 3 AND 254),
 verified_at INTEGER NOT NULL
);
