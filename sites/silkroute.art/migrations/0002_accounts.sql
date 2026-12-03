-- 0002: accounts. Sign-in is by emailed code; no passwords.
CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,             -- lower-case
  name TEXT, country TEXT,
  interest TEXT,                          -- first-work | a-few | collector
  status TEXT NOT NULL DEFAULT 'waitlist' CHECK (status IN ('waitlist','approved','paused')),
  updates_ok INTEGER NOT NULL DEFAULT 0,  -- agreed to the monthly letter
  source TEXT,                            -- join | waitlist-import | sign-in
  admin_note TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  verified_at TEXT,                       -- first time they entered a code
  approved_at TEXT, last_seen_at TEXT
);
CREATE INDEX IF NOT EXISTS members_status ON members(status);
CREATE TABLE IF NOT EXISTS login_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT
);
CREATE INDEX IF NOT EXISTS login_codes_email ON login_codes(email, created_at);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,                    -- SHA-256 of the cookie value
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_member ON sessions(member_id);
