-- 0003: site settings, changed from the admin desk. launch_stage decides who sees the gallery:
--   private  approved custodians only (start here)
--   preview  approved custodians buy; artist profiles are public
--   public   everyone
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);
INSERT OR IGNORE INTO settings (key, value, updated_at, updated_by)
VALUES ('launch_stage', 'private', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration');
