-- 0006: what matching needs (plan: silkroute/custodian-artist-matching-plan.md) and artist portraits.
-- Everything here is internal: custodians never see a segment label, artists never see a tier.

-- A custodian's answers (or the curator's correction after a call).
CREATE TABLE IF NOT EXISTS member_profiles (
  member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
  stage TEXT CHECK (stage IN ('first-time','returning','seasoned')),
  motivations TEXT,                                  -- JSON array: love, heritage, investment, space, gift
  budget_band TEXT CHECK (budget_band IN ('under-1k','1k-5k','5k-20k','20k-plus','prefer-not')),
  set_by TEXT NOT NULL DEFAULT 'custodian' CHECK (set_by IN ('custodian','curator')),
  curator_note TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS member_profiles_segment ON member_profiles(stage, budget_band);

-- Each time the curator scores an artist (7 lines, 0-3 points each). Kept as history so a move
-- between tiers is visible; the newest row is the current tier.
CREATE TABLE IF NOT EXISTS artist_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
  rubric TEXT NOT NULL,                              -- JSON {exhibitions, sales, price, recognition, critical, collections, representation}
  score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 21),
  tier TEXT NOT NULL CHECK (tier IN ('emerging','developing','established')),
  overridden INTEGER NOT NULL DEFAULT 0,            -- 1 when the curator chose a tier other than the score's
  rising INTEGER NOT NULL DEFAULT 0,
  residency_alumni INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  scored_by TEXT,
  scored_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS artist_scores_artist ON artist_scores(artist_id, id);

-- "Selected by Raheel": works the curator pins for one custodian. Pins outrank any score.
CREATE TABLE IF NOT EXISTS curator_picks (
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  note TEXT,                                         -- the one-line reason the custodian sees
  created_at TEXT NOT NULL,
  PRIMARY KEY (member_id, work_id)
);

ALTER TABLE artists ADD COLUMN portrait_content_type TEXT;
CREATE INDEX IF NOT EXISTS artists_portrait ON artists(portrait_photo_id) WHERE portrait_photo_id IS NOT NULL;
