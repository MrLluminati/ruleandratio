-- Public catalogue D1 only: conservative operational reservations, not a billing meter.
-- Never store originals, private media identifiers or review evidence in this database.
CREATE TABLE public_media_budget (
 id INTEGER PRIMARY KEY CHECK(id=1),
 period TEXT NOT NULL CHECK(length(period)=7 AND period GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'),
 attempts INTEGER NOT NULL CHECK(attempts BETWEEN 0 AND 1000),
 reserved_bytes INTEGER NOT NULL CHECK(reserved_bytes BETWEEN 0 AND 209715200)
);
INSERT INTO public_media_budget VALUES (1,'2000-01',0,0);
