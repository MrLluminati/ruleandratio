-- Separate PUBLIC content database only. Never apply to staff or member D1.
-- Legacy reservations prevent accidental takeover of existing static URLs.
-- No publishing service, HTTP route, media transfer or migration of live content is enabled here.
CREATE TABLE public_routes (
 id TEXT PRIMARY KEY CHECK(length(id)=36),
 slug TEXT NOT NULL UNIQUE CHECK(length(slug) BETWEEN 1 AND 80 AND slug NOT GLOB '*[^a-z0-9-]*' AND slug NOT LIKE '-%' AND slug NOT LIKE '%-' AND instr(slug,'--')=0),
 kind TEXT NOT NULL CHECK(kind IN ('education','research','legislation','procedure','institution','news','judgment','statute')),
 path TEXT NOT NULL UNIQUE CHECK(path=CASE kind
  WHEN 'education' THEN '/education/'||slug||'/'
  WHEN 'research' THEN '/research/'||slug||'/'
  WHEN 'legislation' THEN '/bare-acts/'||slug||'/'
  WHEN 'procedure' THEN '/procedures/'||slug||'/'
  WHEN 'institution' THEN '/institutions/'||slug||'/'
  WHEN 'news' THEN '/news/'||slug||'/'
  WHEN 'judgment' THEN '/judgments/'||slug||'/'
  WHEN 'statute' THEN '/bare-acts/acts/'||slug||'/' END),
 origin TEXT NOT NULL CHECK(origin IN ('legacy-static','portal')),
 status TEXT NOT NULL CHECK(status IN ('legacy','reserved','published','withdrawn')),
 active_revision TEXT,
 generation INTEGER NOT NULL DEFAULT 0 CHECK(generation>=0),
 created_at INTEGER NOT NULL CHECK(created_at>0),
 updated_at INTEGER NOT NULL CHECK(updated_at>=created_at),
 first_published_at INTEGER CHECK(first_published_at>=created_at AND first_published_at<=updated_at),
 CHECK((origin='legacy-static' AND status='legacy' AND active_revision IS NULL AND first_published_at IS NULL)
 OR (origin='portal' AND kind IN ('education','research','legislation','procedure','institution') AND
 ((status='reserved' AND active_revision IS NULL AND first_published_at IS NULL)
 OR (status='published' AND active_revision IS NOT NULL AND first_published_at IS NOT NULL)
 OR (status='withdrawn' AND active_revision IS NULL AND first_published_at IS NOT NULL)))),
 FOREIGN KEY(id,active_revision) REFERENCES public_revisions(route_id,id)
);
CREATE TABLE public_revisions (
 route_id TEXT NOT NULL REFERENCES public_routes(id),
 id TEXT NOT NULL CHECK(length(id)=36),
 created_at INTEGER NOT NULL CHECK(created_at>0),
 payload_json TEXT NOT NULL CHECK(length(CAST(payload_json AS BLOB))<=262144 AND json_valid(payload_json) AND json_extract(payload_json,'$.schema') IN ('rr.public-article.v1','rr.public-article.v2') AND json_extract(payload_json,'$.schema') IS NOT NULL),
 payload_sha256 TEXT NOT NULL CHECK(length(payload_sha256)=64 AND payload_sha256 NOT GLOB '*[^a-f0-9]*'),
 PRIMARY KEY(route_id,id)
);
CREATE INDEX public_routes_listing ON public_routes(status,kind,first_published_at DESC,id);
CREATE TRIGGER public_routes_initial BEFORE INSERT ON public_routes BEGIN
 SELECT CASE WHEN NEW.generation<>0 OR NEW.updated_at<>NEW.created_at OR NEW.status NOT IN ('legacy','reserved') OR EXISTS(SELECT 1 FROM public_routes WHERE id=NEW.id OR slug=NEW.slug OR path=NEW.path)
 THEN RAISE(ABORT,'Initial route must be a new reservation') END;
END;
CREATE TRIGGER public_routes_change BEFORE UPDATE ON public_routes BEGIN
 SELECT CASE WHEN OLD.origin<>'portal' OR NEW.id<>OLD.id OR NEW.slug<>OLD.slug OR NEW.kind<>OLD.kind OR NEW.path<>OLD.path OR NEW.origin<>OLD.origin OR NEW.created_at<>OLD.created_at
 OR NEW.generation<>OLD.generation+1 OR NEW.updated_at<OLD.updated_at
 OR (OLD.first_published_at IS NOT NULL AND NEW.first_published_at IS NOT OLD.first_published_at)
 OR (OLD.first_published_at IS NULL AND NEW.status='published' AND NEW.first_published_at IS NOT NEW.updated_at)
 OR NEW.status NOT IN ('published','withdrawn')
 OR (NEW.status='withdrawn' AND OLD.status<>'published')
 OR (NEW.status='published' AND NOT EXISTS(SELECT 1 FROM public_revisions r WHERE r.route_id=NEW.id AND r.id=NEW.active_revision AND r.created_at<=NEW.updated_at))
 THEN RAISE(ABORT,'Invalid public route transition') END;
END;
CREATE TRIGGER public_routes_no_delete BEFORE DELETE ON public_routes BEGIN
 SELECT RAISE(ABORT,'Public route reservations are retained');
END;
CREATE TRIGGER public_revisions_insert BEFORE INSERT ON public_revisions BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM public_routes r WHERE r.id=NEW.route_id AND r.origin='portal'
 AND NEW.created_at>=r.created_at AND json_extract(NEW.payload_json,'$.slug') IS r.slug AND json_extract(NEW.payload_json,'$.type') IS r.kind)
 OR EXISTS(SELECT 1 FROM public_revisions WHERE route_id=NEW.route_id AND id=NEW.id)
 THEN RAISE(ABORT,'Invalid public revision binding') END;
END;
CREATE TRIGGER public_revisions_no_update BEFORE UPDATE ON public_revisions BEGIN
 SELECT RAISE(ABORT,'Public revisions are immutable');
END;
CREATE TRIGGER public_revisions_no_delete BEFORE DELETE ON public_revisions BEGIN
 SELECT RAISE(ABORT,'Public revisions are retained');
END;

-- Pre-provisioning baseline: derived media lookup, never a grant by itself.
CREATE TABLE public_revision_media (
 route_id TEXT NOT NULL,
 revision_id TEXT NOT NULL,
 variant TEXT NOT NULL CHECK(variant IN ('featured','thumbnail')),
 sha256 TEXT NOT NULL CHECK(length(sha256)=64 AND sha256 NOT GLOB '*[^a-f0-9]*'),
 PRIMARY KEY(route_id,revision_id,variant,sha256),
 FOREIGN KEY(route_id,revision_id) REFERENCES public_revisions(route_id,id)
);
CREATE INDEX public_media_lookup ON public_revision_media(variant,sha256,route_id,revision_id);
CREATE TRIGGER public_revision_media_index AFTER INSERT ON public_revisions
 WHEN json_extract(NEW.payload_json,'$.schema')='rr.public-article.v2'
 BEGIN
 INSERT INTO public_revision_media(route_id,revision_id,variant,sha256)
 SELECT NEW.route_id,NEW.id,'featured',json_extract(NEW.payload_json,'$.featuredImage.featured.sha256') WHERE json_type(NEW.payload_json,'$.featuredImage')='object'
 UNION
 SELECT NEW.route_id,NEW.id,'thumbnail',json_extract(NEW.payload_json,'$.featuredImage.thumbnail.sha256') WHERE json_type(NEW.payload_json,'$.featuredImage')='object'
 UNION
 SELECT NEW.route_id,NEW.id,'featured',json_extract(value,'$.image.sha256') FROM json_each(NEW.payload_json,'$.inlineImages');
END;
CREATE TRIGGER public_revision_media_insert BEFORE INSERT ON public_revision_media BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM public_revision_media WHERE route_id=NEW.route_id AND revision_id=NEW.revision_id AND variant=NEW.variant AND sha256=NEW.sha256)
 OR NOT EXISTS(SELECT 1 FROM public_revisions r WHERE r.route_id=NEW.route_id AND r.id=NEW.revision_id AND json_extract(r.payload_json,'$.schema')='rr.public-article.v2'
 AND ((NEW.variant='featured' AND (json_extract(r.payload_json,'$.featuredImage.featured.sha256')=NEW.sha256 OR EXISTS(SELECT 1 FROM json_each(r.payload_json,'$.inlineImages') WHERE json_extract(value,'$.image.sha256')=NEW.sha256)))
 OR (NEW.variant='thumbnail' AND json_extract(r.payload_json,'$.featuredImage.thumbnail.sha256')=NEW.sha256)))
 THEN RAISE(ABORT,'Invalid public media index reference') END;
END;
CREATE TRIGGER public_revision_media_no_update BEFORE UPDATE ON public_revision_media BEGIN
 SELECT RAISE(ABORT,'Public media index is immutable');
END;
CREATE TRIGGER public_revision_media_no_delete BEFORE DELETE ON public_revision_media BEGIN
 SELECT RAISE(ABORT,'Public media index is retained');
END;
