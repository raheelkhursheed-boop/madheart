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
