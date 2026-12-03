-- 0004: public artist profiles and the custodian shortlist.
-- Profiles stay hidden until the curator publishes them from the admin desk.
ALTER TABLE artists ADD COLUMN slug TEXT;                 -- /artists/<slug>
ALTER TABLE artists ADD COLUMN statement TEXT;            -- artist statement, public
ALTER TABLE artists ADD COLUMN portrait_photo_id TEXT;    -- key in photo storage
ALTER TABLE artists ADD COLUMN profile_status TEXT NOT NULL DEFAULT 'hidden'
  CHECK (profile_status IN ('hidden','published'));
ALTER TABLE artists ADD COLUMN profile_published_at TEXT;
ALTER TABLE artists ADD COLUMN sort INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS artists_slug ON artists(slug) WHERE slug IS NOT NULL;
CREATE INDEX IF NOT EXISTS artists_profile ON artists(profile_status, sort);

CREATE TABLE IF NOT EXISTS shortlist (
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  note TEXT,                                            -- private note from the custodian
  created_at TEXT NOT NULL,
  PRIMARY KEY (member_id, work_id)
);
CREATE INDEX IF NOT EXISTS shortlist_work ON shortlist(work_id);

-- The gallery's default order (curated, then newest) reads straight off this index.
CREATE INDEX IF NOT EXISTS works_gallery ON works(status, sort, published_at);
