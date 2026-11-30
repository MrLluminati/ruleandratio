-- Optional, self-described member data. No public profile, identity or entitlement changes.
ALTER TABLE member_profiles ADD COLUMN professional_title TEXT NOT NULL DEFAULT '' CHECK(length(professional_title)<=100);
ALTER TABLE member_profiles ADD COLUMN organisation TEXT NOT NULL DEFAULT '' CHECK(length(organisation)<=150);
ALTER TABLE member_profiles ADD COLUMN city TEXT NOT NULL DEFAULT '' CHECK(length(city)<=80);
ALTER TABLE member_profiles ADD COLUMN region TEXT NOT NULL DEFAULT '' CHECK(length(region)<=80);
ALTER TABLE member_profiles ADD COLUMN research_interests_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(research_interests_json) AND json_type(research_interests_json)='array' AND length(research_interests_json)<=2000);
