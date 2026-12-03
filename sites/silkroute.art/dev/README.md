# silkroute.art back end: developer notes

Not served: `functions/_middleware.js` answers 404 for `/dev/*` and `/migrations/*`.

## Test
`bash sites/silkroute.art/dev/test.sh` starts `wrangler pages dev` on a throwaway local
database, applies `migrations/`, and runs `dev/e2e.mjs` (artist submission → curation →
custodian sign-up → approval → gallery → launch-stage switch). Needs Node 22; nothing is installed in the repo.

## Databases
| Where | D1 | KV (signups / photos) |
| --- | --- | --- |
| silkroute.art (production) | silkroute-catalog | silkroute-signups / silkroute-photos |
| branch previews | silkroute-catalog-preview | silkroute-signups-preview / silkroute-photos-preview |

Schema changes are new numbered files in `migrations/`. Never edit a file that has been applied.
Apply to the preview database freely; apply to production only with Raheel's OK:
`npx wrangler d1 migrations apply silkroute-catalog --remote`.

## Launch stage
`settings.launch_stage` = private | preview | public. Rules live in `functions/_lib/stage.js`;
the admin desk changes it through `POST /admin/api/settings`.

## Checkout
`functions/_lib/checkout.js`: a checkout moves a work from `published` to `held` (that update is the lock),
opens a `pending_payment` order and a 30-minute hold. Reads treat a run-out hold as on sale (`LIVE_STATUS`),
so they never write; the next checkout, order view or admin action tidies it (order → `expired`).
Each order item stores the price, shipping and the split (artist 70%, residency 2.5%, from `settings`).

Payments: `functions/_lib/payments.js`. `TEST_PAYMENTS = "1"` (previews and local tests only) lets test orders
be confirmed without money at the private stage. On silkroute.art buying stays closed until the preview stage
and a live provider (`PAYMENT_PROVIDER` + an entry in `LIVE_PROVIDERS`, webhook at `/api/webhooks/<provider>`).

## Matching and admin
`functions/_lib/matching.js` holds the vocabulary from the matching plan. Custodians answer at
`/api/me/profile`; the curator corrects at `/admin/api/members/:id/profile` and pins works at
`/admin/api/members/:id/picks` (custodians read them at `/api/picks`). Artist tiers are scored at
`/admin/api/artists/:id/score` and kept as history; they never reach a public endpoint.
Automatic scoring waits for Raheel's answers to the plan's open questions.
