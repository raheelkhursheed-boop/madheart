-- Fuller, India-first onboarding (December 2026). Adds the new sign-up fields to existing databases.
-- Every new column is optional, so records made before this change stay valid.
-- Apply once per database:
--   npx wrangler d1 execute secondresponder --remote --file=db/migrations/0002_fuller_onboarding.sql
--   npx wrangler d1 execute secondresponder-preview --remote --file=db/migrations/0002_fuller_onboarding.sql
-- (New databases get these columns from db/schema.sql and don't need this file.)

ALTER TABLE volunteers ADD COLUMN phone TEXT;
ALTER TABLE volunteers ADD COLUMN whatsapp INTEGER NOT NULL DEFAULT 0;
ALTER TABLE volunteers ADD COLUMN state TEXT;
ALTER TABLE volunteers ADD COLUMN certifications TEXT;
ALTER TABLE volunteers ADD COLUMN resources TEXT;
ALTER TABLE volunteers ADD COLUMN travel TEXT;
ALTER TABLE volunteers ADD COLUMN duration TEXT;
ALTER TABLE volunteers ADD COLUMN adult INTEGER NOT NULL DEFAULT 0;

ALTER TABLE partners ADD COLUMN reg_type TEXT;
ALTER TABLE partners ADD COLUMN reg_number TEXT;
ALTER TABLE partners ADD COLUMN darpan_id TEXT;
ALTER TABLE partners ADD COLUMN registrations TEXT;
ALTER TABLE partners ADD COLUMN states TEXT;
ALTER TABLE partners ADD COLUMN phases TEXT;
ALTER TABLE partners ADD COLUMN hazards TEXT;
ALTER TABLE partners ADD COLUMN lead_time TEXT;
ALTER TABLE partners ADD COLUMN contact_phone TEXT;
ALTER TABLE partners ADD COLUMN whatsapp INTEGER NOT NULL DEFAULT 0;
ALTER TABLE partners ADD COLUMN alt_contact_name TEXT;
ALTER TABLE partners ADD COLUMN alt_contact_phone TEXT;
ALTER TABLE partners ADD COLUMN consent_public INTEGER NOT NULL DEFAULT 0;
