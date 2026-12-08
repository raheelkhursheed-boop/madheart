# Second Responder: secondresponder.ai

An open, privacy-first platform that matches volunteers and partner organisations to people in a disaster.
This folder is the whole public site and its onboarding backend.

## What is here

| Path | What it does |
| --- | --- |
| `index.html` | The site |
| `join.html` | Onboarding for volunteers and partner organisations |
| `thanks.html`, `me.html` | Confirmation, and a private page where anyone can see or delete their own record |
| `privacy.html` | Privacy notice |
| `protocols.json` | Draft response protocols per disaster type, as open data |
| `functions/api/join.js` | Validates and stores sign-ups |
| `functions/api/me.js` | View or delete your own record with your private link |
| `db/schema.sql` | Database structure |
| `wrangler.toml` | Hosting bindings (Cloudflare Pages + D1) |

## How it is built

- Static HTML and CSS, no framework, no build step. Fonts are self-hosted; no third-party scripts, analytics or trackers.
- Cloudflare Pages Functions write to a Cloudflare D1 (SQLite) database. Preview branches use a separate database.
- Data minimisation: only the fields a response needs, allow-listed values, consent recorded per purpose.
- Each person gets a private link at sign-up. Only a SHA-256 hash of it is stored; with it they can see or delete their record at any time.
- An `events` table logs what happened to a record (created, viewed, deleted) without copying personal data.

## Run your own

1. Create a D1 database and apply `db/schema.sql`.
2. Put its id in `wrangler.toml`.
3. Deploy this folder as a Cloudflare Pages project, or run it locally with `npx wrangler pages dev .`.

## Admin view

`/admin` lets the team review partner and volunteer sign-ups and move them through review (status only; nothing else can be edited there).

- **Access control:** a Cloudflare Access application covers `/admin` on every hostname of this project, and `functions/_access.js` also verifies the Access token (signature, issuer, audience, expiry) on every `/admin` request, so a gap in the Access rules fails closed. It needs `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` set on the Pages project (Production and Preview); `ADMIN_EMAILS` is an optional second allow-list. Without them, `/admin` returns 403.
- **Accountability:** opening a list logs `admin.viewed` (record id = `partners` or `volunteers`); a status change logs `admin.status:<status>` against the record id. Neither stores personal data or who the admin was (Access keeps its own sign-in log).
- **Local development:** put `ADMIN_DEV_BYPASS=1` in `.dev.vars` (git-ignored). It only works on `localhost`.

## Licence

- Code: [Apache License 2.0](LICENSE).
- Response protocols (`protocols.json`) and written content: [Creative Commons Attribution 4.0](LICENSE-PROTOCOLS). Use, adapt and share them, with credit to Second Responder.
- Fonts: SIL Open Font License (see `fonts/OFL.txt`).
