-- Second Responder onboarding database (Cloudflare D1 / SQLite).
-- Principle: collect only what a response needs, record consent, let people see and delete their own data.

CREATE TABLE IF NOT EXISTS volunteers (
  id            TEXT PRIMARY KEY,              -- random id
  created_at    TEXT NOT NULL,                 -- ISO 8601, UTC
  name          TEXT NOT NULL,
  email         TEXT NOT NULL,
  phone         TEXT,                          -- optional, used only to reach them during an activation (E.164 where possible)
  whatsapp      INTEGER NOT NULL DEFAULT 0,    -- may we reach them on WhatsApp at that number
  country       TEXT NOT NULL,
  state         TEXT,                          -- Indian state or union territory from a fixed list; elsewhere free text
  city          TEXT NOT NULL,                 -- city or district, never a street address
  skills        TEXT NOT NULL,                 -- JSON array
  certifications TEXT,                         -- JSON array: training they hold (self-declared, checked by a partner before deployment)
  resources     TEXT,                          -- JSON array: vehicle, boat, spare room and so on
  availability  TEXT NOT NULL,                 -- how soon they can respond
  travel        TEXT,                          -- how far they can go
  duration      TEXT,                          -- how long they can stay out
  languages     TEXT,                          -- comma-separated
  affiliation   TEXT,                          -- an organisation they already volunteer with, if any
  adult         INTEGER NOT NULL DEFAULT 0,    -- confirmed they are 18 or older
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
  reg_type      TEXT,                          -- trust, society, Section 8, company, government body ...
  reg_number    TEXT,                          -- registration or CIN number, for vetting
  darpan_id     TEXT,                          -- NITI Aayog NGO Darpan unique ID, for vetting
  registrations TEXT,                          -- JSON array: 12A, 80G, FCRA, CSR-1
  countries     TEXT NOT NULL,                 -- JSON array
  states        TEXT,                          -- JSON array of Indian states served, or "All of India"
  regions       TEXT,                          -- districts, cities, or provinces outside India
  offers        TEXT NOT NULL,                 -- JSON array of resource types
  phases        TEXT,                          -- JSON array: rescue, relief, rehabilitation
  hazards       TEXT,                          -- JSON array: disaster types they respond to
  capacity      TEXT,                          -- free text: what and how much
  lead_time     TEXT,                          -- how fast they can mobilise
  pilot_interest INTEGER NOT NULL DEFAULT 0,   -- open to a pilot or tabletop exercise
  contact_name  TEXT NOT NULL,
  contact_role  TEXT,
  email         TEXT NOT NULL,
  contact_phone TEXT,                          -- work phone of the person who signed up
  whatsapp      INTEGER NOT NULL DEFAULT 0,    -- may we reach that number on WhatsApp
  alt_contact_name  TEXT,                      -- who we call first when a disaster is declared near them
  alt_contact_phone TEXT,
  consent_contact INTEGER NOT NULL DEFAULT 0,
  consent_public  INTEGER NOT NULL DEFAULT 0,  -- may we name them publicly as a partner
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
  kind        TEXT NOT NULL,                   -- volunteer.created, partner.created, record.viewed, record.deleted
  record_id   TEXT NOT NULL
);
