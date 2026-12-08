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
| `functions/_email.js` | Confirmation email with the private link (Resend) |
| `db/schema.sql` | Database structure |
| `wrangler.toml` | Hosting bindings (Cloudflare Pages + D1) |

## How it is built

- Static HTML and CSS, no framework, no build step. Fonts are self-hosted; no third-party scripts, analytics or trackers.
- Cloudflare Pages Functions write to a Cloudflare D1 (SQLite) database. Preview branches use a separate database.
- Data minimisation: only the fields a response needs, allow-listed values, consent recorded per purpose.
- Each person gets a private link at sign-up. Only a SHA-256 hash of it is stored; with it they can see or delete their record at any time.
- An `events` table logs what happened to a record (created, viewed, deleted) without copying personal data.

## Email

Each sign-up gets a confirmation email with their private link, sent from hello@secondresponder.ai through Resend's REST API, on a free Resend account kept separate from silkroute.art's (3,000 emails a month, 100 a day). It needs one setting on the Pages project: `RESEND_API_KEY` (secret, a sending-only key restricted to secondresponder.ai). Without it, sign-ups still work and no email is sent. Only the outcome (`email.sent` / `email.failed:<code>`) is logged.

## Run your own

1. Create a D1 database and apply `db/schema.sql`.
2. Put its id in `wrangler.toml`.
3. Deploy this folder as a Cloudflare Pages project, or run it locally with `npx wrangler pages dev .`.

## Licence

- Code: [Apache License 2.0](LICENSE).
- Response protocols (`protocols.json`) and written content: [Creative Commons Attribution 4.0](LICENSE-PROTOCOLS). Use, adapt and share them, with credit to Second Responder.
- Fonts: SIL Open Font License (see `fonts/OFL.txt`).
