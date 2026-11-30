// End-to-end checks for the silkroute.art back end. Run through dev/test.sh, which starts
// `wrangler pages dev` on a throwaway local database and passes BASE and LOG.
// Local emails are printed to the wrangler log instead of being sent, so codes are read from there.
import { readFileSync } from "node:fs";

const BASE = process.env.BASE || "http://localhost:8799";
const LOG = process.env.LOG;
let failures = 0;
let passes = 0;

function check(name, ok, detail) {
  if (ok) { passes++; console.log(`  ok   ${name}`); }
  else { failures++; console.log(`  FAIL ${name}${detail ? `\n       ${JSON.stringify(detail).slice(0, 400)}` : ""}`); }
}

// A browser-like client: same-origin writes and its own cookie.
function client() {
  let cookie = "";
  return async (path, { method = "GET", body, form } = {}) => {
    const headers = { origin: BASE };
    if (cookie) headers.cookie = cookie;
    let payload;
    if (form) payload = form;
    else if (body !== undefined) { headers["content-type"] = "application/json"; payload = JSON.stringify(body); }
    const res = await fetch(BASE + path, { method, headers, body: payload, redirect: "manual" });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0].endsWith("=") ? "" : set.split(";")[0];
    const type = res.headers.get("content-type") || "";
    const data = type.includes("json") ? await res.json() : await res.text();
    return { status: res.status, data };
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function codeFor(email) {
  for (let i = 0; i < 40; i++) {
    const log = readFileSync(LOG, "utf8");
    const at = log.lastIndexOf(`To: ${email}`);
    if (at >= 0) {
      const m = /Your SilkRoute code: (\d{6})/.exec(log.slice(at));
      if (m) return m[1];
    }
    await sleep(250);
  }
  throw new Error(`No code in the log for ${email}`);
}

async function signIn(c, email, mode = "join", extra = {}) {
  const start = await c("/api/auth/start", { method: "POST", body: { mode, email, ...extra } });
  if (start.status !== 200) return start;
  const code = await codeFor(email);
  return c("/api/auth/verify", { method: "POST", body: { email, code } });
}

// The smallest valid PNG, for submissions.
const PNG = Uint8Array.from(atob(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
), (ch) => ch.charCodeAt(0));

async function main() {
  const anon = client();
  const admin = client(); // localhost + ADMIN_DEV_EMAIL stands in for Cloudflare Access
  const run = Date.now().toString(36);

  console.log("Server files are not served");
  for (const p of ["/wrangler.toml", "/migrations/0001_catalogue.sql", "/dev/e2e.mjs", "/functions/_lib/auth.js"]) {
    const r = await anon(p);
    check(`${p} is 404`, r.status === 404, r.status);
  }

  console.log("Launch stage");
  let r = await anon("/api/stage");
  check("starts private", r.status === 200 && r.data.stage === "private", r.data);
  check("signed-out visitor can't see the gallery", r.data.gallery === false && r.data.buy === false, r.data);
  r = await anon("/api/gallery");
  check("gallery API says 401 when signed out", r.status === 401, r);

  console.log("Artist submission and curation");
  const artistEmail = `artist-${run}@test.local`;
  const form = new FormData();
  form.set("name", "Test Artist");
  form.set("email", artistEmail);
  form.set("city", "Srinagar");
  form.set("country", "India");
  form.set("bio", "Paints the lake at dawn.");
  form.set("consent", "yes");
  form.set("work_count", "1");
  form.set("works[0][title]", "Dal at dawn");
  form.set("works[0][year]", "2025");
  form.set("works[0][medium]", "Oil on linen");
  form.set("works[0][price]", "1800");
  form.set("works[0][human_made]", "yes");
  form.append("works[0][photos]", new Blob([PNG], { type: "image/png" }), "dal.png");
  r = await anon("/api/submit", { method: "POST", form });
  check("artist can submit a work", r.status === 200 && r.data.ok, r);

  r = await admin("/admin/api/works");
  const list = r.data.works || r.data.items || [];
  const work = list.find((w) => w.title === "Dal at dawn");
  check("curation desk lists the submission", r.status === 200 && Boolean(work), r.data);
  if (work) {
    r = await admin(`/admin/api/works/${work.id}`, { method: "POST", body: { action: "publish" } });
    check("can't publish before approving", r.status === 409 || r.status === 400, r);
    r = await admin(`/admin/api/works/${work.id}`, {
      method: "POST", body: { action: "approve", price_usd: 2000, ship_india_usd: 40, ship_intl_usd: 120 },
    });
    check("approve with price and shipping", r.status === 200 && r.data.work.status === "approved", r.data);
    r = await admin(`/admin/api/works/${work.id}`, { method: "POST", body: { action: "publish" } });
    check("publish", r.status === 200 && r.data.work.status === "published", r.data);
  }

  console.log("Custodian sign-up and approval");
  const custodian = client();
  const email = `custodian-${run}@test.local`;
  r = await signIn(custodian, email, "join", { name: "Test Custodian", country: "India" });
  check("join and verify the emailed code", r.status === 200, r);
  r = await custodian("/api/me");
  check("new custodian waits on the list", r.data.member?.status === "waitlist", r.data);
  r = await custodian("/api/gallery");
  check("waitlisted custodian can't see the gallery", r.status === 403, r);

  r = await admin("/admin/api/members");
  const member = (r.data.members || []).find((m) => m.email === email);
  check("admin sees the new member", Boolean(member), r.data);
  if (member) {
    r = await admin(`/admin/api/members/${member.id}`, { method: "POST", body: { status: "approved", notify: false } });
    check("admin approves", r.status === 200 && r.data.status === "approved", r);
  }
  r = await custodian("/api/stage");
  check("approved custodian may see the gallery and buy", r.data.gallery === true && r.data.buy === true, r.data);
  r = await custodian("/api/gallery");
  const shown = (r.data.works || []).find((w) => w.title === "Dal at dawn");
  check("approved custodian sees the published work", r.status === 200 && Boolean(shown), r.data);
  check("published work shows the curator's price", shown?.price_usd === 2000, shown);
  if (shown?.cover) {
    const img = await fetch(BASE + shown.cover);
    check("published photo is served", img.status === 200 && img.headers.get("content-type") === "image/png", img.status);
  }

  console.log("Artist profiles");
  r = await admin("/admin/api/artists");
  const artistRow = (r.data.artists || []).find((a) => a.email === artistEmail);
  check("admin lists artists", r.status === 200 && Boolean(artistRow), r.data);
  r = await custodian("/api/artists");
  check("hidden profile isn't listed", r.status === 200 && !r.data.artists.some((a) => a.name === "Test Artist"), r.data);
  let slug;
  if (artistRow) {
    r = await admin(`/admin/api/artists/${artistRow.id}`, { method: "POST", body: { slug: "Bad Slug!" } });
    check("bad page address refused", r.status === 400, r);
    r = await admin(`/admin/api/artists/${artistRow.id}`, {
      method: "POST", body: { statement: "I paint what the water keeps.", profile: "publish" },
    });
    slug = r.data.artist?.slug;
    check("publishing makes a page address from the name", r.status === 200 && /^test-artist(-\d+)?$/.test(slug || ""), r.data);
    check("desk API never shows the artist's private link", r.data.artist && !("token" in r.data.artist), r.data.artist);
  }
  r = await custodian("/api/artists");
  const listed = (r.data.artists || []).find((a) => a.slug === slug);
  check("published profile is listed with its work count", listed?.works_count === 1, r.data);
  r = await custodian(`/api/artists/${slug}`);
  check("profile page shows statement and works with prices",
    r.status === 200 && r.data.artist.statement === "I paint what the water keeps." && r.data.works[0]?.price_usd === 2000, r.data);
  r = await anon(`/api/artists/${slug}`);
  check("private stage: signed-out visitor can't see artist pages", r.status === 401, r);

  console.log("Works API");
  r = await custodian(`/api/works?artist=${slug}&available=1&sort=price_desc`);
  check("filter by artist and availability", r.status === 200 && r.data.total === 1 && r.data.works[0].available === true, r.data);
  r = await custodian("/api/works?min=5000");
  check("price filter excludes cheaper works", r.status === 200 && !r.data.works.some((w) => w.id === work?.id), r.data);
  r = await custodian("/api/works?q=dal%20at");
  check("search by title", r.data.works?.some((w) => w.id === work?.id), r.data);
  r = await custodian("/api/works?q=%25");
  check("search treats % literally", r.status === 200 && r.data.total === 0, r.data);
  r = await custodian(`/api/works/${work?.id}`);
  check("work detail with photos", r.status === 200 && r.data.photos.length === 1 && r.data.shortlisted === false, r.data);
  r = await anon(`/api/works/${work?.id}`);
  check("work detail needs gallery access", r.status === 401, r);

  console.log("Shortlist");
  r = await custodian("/api/shortlist", { method: "POST", body: { work_id: work?.id, note: "For the hall" } });
  check("add to shortlist", r.status === 200 && r.data.works.length === 1 && r.data.works[0].note === "For the hall", r.data);
  r = await custodian("/api/shortlist", { method: "POST", body: { work_id: work?.id } });
  check("adding twice keeps one entry", r.data.works?.length === 1, r.data);
  r = await custodian("/api/shortlist", { method: "POST", body: { work_id: "w_nope" } });
  check("unknown work refused", r.status === 404, r);
  r = await custodian(`/api/works/${work?.id}`);
  check("work detail shows it is shortlisted", r.data.shortlisted === true, r.data);
  r = await custodian(`/api/shortlist?work_id=${work?.id}`, { method: "DELETE" });
  check("remove from shortlist", r.status === 200 && r.data.works.length === 0, r.data);
  r = await anon("/api/shortlist");
  check("shortlist needs an account", r.status === 401, r);

  console.log("Preview stage");
  await admin("/admin/api/settings", { method: "POST", body: { launch_stage: "preview" } });
  r = await anon(`/api/artists/${slug}`);
  check("preview: artist page is public, without prices",
    r.status === 200 && r.data.prices_shown === false && r.data.works[0] && !("price_usd" in r.data.works[0]), r.data);
  r = await anon("/api/works");
  check("preview: gallery still closed to signed-out visitors", r.status === 401, r);
  await admin("/admin/api/settings", { method: "POST", body: { launch_stage: "private" } });

  console.log("Wrong codes are limited");
  const guesser = client();
  const gEmail = `guess-${run}@test.local`;
  await guesser("/api/auth/start", { method: "POST", body: { mode: "join", email: gEmail } });
  const real = await codeFor(gEmail);
  const wrong = real === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) await guesser("/api/auth/verify", { method: "POST", body: { email: gEmail, code: wrong } });
  r = await guesser("/api/auth/verify", { method: "POST", body: { email: gEmail, code: real } });
  check("right code refused after 5 wrong tries", r.status === 429, r);

  console.log("Writes need the site's own origin");
  r = await fetch(`${BASE}/api/auth/start`, {
    method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" },
    body: JSON.stringify({ mode: "join", email: `x-${run}@test.local` }),
  });
  check("cross-site sign-in start is refused", r.status === 403, r.status);
  r = await fetch(`${BASE}/admin/api/settings`, {
    method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" },
    body: JSON.stringify({ launch_stage: "public" }),
  });
  check("cross-site admin write is refused", r.status === 403, r.status);

  console.log("Switching the launch stage");
  r = await admin("/admin/api/settings", { method: "POST", body: { launch_stage: "nonsense" } });
  check("unknown stage refused", r.status === 400, r);
  r = await admin("/admin/api/settings", { method: "POST", body: { launch_stage: "public" } });
  check("admin sets public", r.status === 200 && r.data.launch_stage === "public", r.data);
  r = await anon("/api/gallery");
  check("public stage: signed-out visitor sees the gallery", r.status === 200 && Array.isArray(r.data.works), r);
  r = await anon("/api/stage");
  check("public stage: signed-out visitor still can't buy", r.data.buy === false, r.data);
  r = await admin("/admin/api/settings", { method: "POST", body: { launch_stage: "private" } });
  r = await anon("/api/gallery");
  check("back to private closes it again", r.status === 401, r);

  console.log("Pausing signs a custodian out");
  if (member) {
    await admin(`/admin/api/members/${member.id}`, { method: "POST", body: { status: "paused" } });
    r = await custodian("/api/me");
    check("paused custodian's session ends", r.status === 401, r);
  }

  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
