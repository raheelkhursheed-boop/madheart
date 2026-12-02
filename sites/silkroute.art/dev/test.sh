#!/usr/bin/env bash
# End-to-end test of the silkroute.art back end on a throwaway local database.
# Never touches Cloudflare: wrangler runs D1 and KV in a temp folder on this machine.
#   bash sites/silkroute.art/dev/test.sh
set -euo pipefail
SITE="$(cd "$(dirname "$0")/.." && pwd)"
STATE="$(mktemp -d)"
LOG="$STATE/wrangler.log"
PORT="${PORT:-8799}"
WRANGLER="npx --yes wrangler@4"
cd "$SITE"

if curl -s -o /dev/null "http://localhost:$PORT/"; then
  echo "Port $PORT is already in use (an old wrangler still running?). Stop it or set PORT." >&2
  exit 1
fi

$WRANGLER d1 migrations apply silkroute-catalog --local --persist-to "$STATE" >"$STATE/migrate.log" 2>&1 \
  || { cat "$STATE/migrate.log"; exit 1; }

setsid $WRANGLER pages dev . --port "$PORT" --persist-to "$STATE" \
  --binding ADMIN_DEV_EMAIL=admin@test.local --binding AUTH_SECRET=test-secret --binding TEST_PAYMENTS=1 --binding NOTIFY_EMAIL=curator@test.local \
  --binding 'TEST_RATES={"INR":83.2,"EUR":0.92,"GBP":0.79,"PKR":278.5,"AED":3.6725,"JPY":150.4,"KWD":0.307}' >"$LOG" 2>&1 &
PID=$!
trap 'kill -- -$PID 2>/dev/null || true; rm -rf "$STATE"' EXIT

for _ in $(seq 1 60); do
  curl -sf "http://localhost:$PORT/api/stage" >/dev/null 2>&1 && break
  sleep 1
done

BASE="http://localhost:$PORT" LOG="$LOG" STATE="$STATE" node "$SITE/dev/e2e.mjs"

# The shop pages in a real browser, when Playwright is installed.
if node -e "require('playwright')" >/dev/null 2>&1; then
  echo; echo "Browser checks"
  BASE="http://localhost:$PORT" LOG="$LOG" node "$SITE/dev/pages.mjs"
  echo; echo "Every form and path with messy input"
  BASE="http://localhost:$PORT" LOG="$LOG" node "$SITE/dev/forms.mjs"
else
  echo; echo "Browser checks skipped: Playwright isn't installed (npm i -g playwright)."
fi
