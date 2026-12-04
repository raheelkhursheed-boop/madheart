-- Second Responder onboarding database (Cloudflare D1 / SQLite).
-- Principle: collect only what a response needs, record consent, let people see and delete their own data.

CREATE TABLE IF NOT EXISTS volunteers (
  id            TEXT PRIMARY KEY,              -- random id
  created_at    TEXT NOT NULL,                 -- ISO 8601, UTC
  name          TEXT NOT NULL,
  email         TEXT NOT NULL,
  country       TEXT NOT NULL,
  city          TEXT NOT NULL,                 -- city or district, never a street address
  skills        TEXT NOT NULL,                 -- JSON array
  availability  TEXT NOT NULL,
  languages     TEXT,
  affiliation   TEXT,                          -- an organisation they already volunteer with, if any
  consent_contact INTEGER NOT NULL DEFAULT 0,  -- may we email them
  consent_share   INTEGER NOT NULL DEFAULT 0,  -- may we share their details with a vetted partner during an activation
  status        TEXT NOT NULL DEFAULT 'new',   -- new, contacted, verified, standby, inactive
  source        TEXT,                          -- web, waitlist-v1, referral
  token_hash    TEXT NOT NULL                  -- SHA-256 of the private manage link token
);
CREATE INDEX IF NOT EXISTS volunteers_email ON volunteers(email);
CREATE INDEX IF NOT EXISTS volunteers_country ON volunteers(country, status);

CREATE TABLE IF NOT EXISTS partners (
  id            TEXT PRIMARY KEY,
  created_at    TEXT NOT NULL,
  org_name      TEXT NOT NULL,
  org_type      TEXT NOT NULL,
  website       TEXT,
  countries     TEXT NOT NULL,                 -- JSON array
  regions       TEXT,                          -- states, provinces or cities served
  offers        TEXT NOT NULL,                 -- JSON array
  capacity      TEXT,                          -- free text: what and how much
  pilot_interest INTEGER NOT NULL DEFAULT 0,   -- open to a pilot or tabletop exercise
  contact_name  TEXT NOT NULL,
  contact_role  TEXT,
  email         TEXT NOT NULL,
  consent_contact INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'new',   -- new, in-conversation, vetted, active, inactive
  source        TEXT,
  token_hash    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS partners_email ON partners(email);
CREATE INDEX IF NOT EXISTS partners_country ON partners(status);

-- Accountability log: what happened to a record, without copying personal data into it.
CREATE TABLE IF NOT EXISTS events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  at          TEXT NOT NULL,
  kind        TEXT NOT NULL,                   -- volunteer.created, partner.created, record.viewed, record.deleted, email.sent, email.failed:<code>
  record_id   TEXT NOT NULL
);
