// End-to-end checks for the silkroute.art back end. Run through dev/test.sh, which starts
// `wrangler pages dev` on a throwaway local database and passes BASE and LOG.
// Local emails are printed to the wrangler log instead of being sent, so codes are read from there.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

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

// Runs SQL on the local test database (used only to wind a hold's clock forward).
function localSql(sql) {
  execFileSync("npx", ["--yes", "wrangler@4", "d1", "execute", "silkroute-catalog", "--local",
    "--persist-to", process.env.STATE, "--command", sql], { cwd: dirname(dirname(fileURLToPath(import.meta.url))), stdio: "pipe" });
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

// Reads the emails printed to the wrangler log, for one address.
async function emailsTo(address, needle) {
  for (let i = 0; i < 40; i++) {
    const log = readFileSync(LOG, "utf8");
    const parts = log.split("[email not sent: no RESEND_API_KEY]").filter((p) => p.includes(`To: ${address}`));
    if (parts.some((p) => p.includes(needle))) return true;
    await sleep(250);
  }
  return false;
}

async function main() {
  console.log("Payment switch (unit)");
  const { paymentProvider } = await import("../functions/_lib/payments.js");
  check("silkroute.art at the private stage: buying closed", paymentProvider({}, "private") === null);
  check("previews at the private stage: test payments", paymentProvider({ TEST_PAYMENTS: "1" }, "private")?.test === true);
  check("preview stage without a provider: buying closed", paymentProvider({ TEST_PAYMENTS: "1" }, "preview") === null);
  check("unknown provider name is ignored", paymentProvider({ PAYMENT_PROVIDER: "toString" }, "public") === null);
  const { webhookProvider } = await import("../functions/_lib/payments.js");
  const live = { PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "sk_live_x" };
  const testKeys = { PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "sk_test_x" };
  check("Stripe with no key: buying closed", paymentProvider({ PAYMENT_PROVIDER: "stripe" }, "public") === null);
  check("Stripe live key at the private stage: no real money", paymentProvider(live, "private") === null);
  check("Stripe live key from the preview stage: live payments", paymentProvider(live, "preview")?.test === false && paymentProvider(live, "public")?.name === "stripe");
  check("Stripe test key on a preview: Stripe in test mode", paymentProvider({ ...testKeys, TEST_PAYMENTS: "1" }, "private")?.name === "stripe" && paymentProvider({ ...testKeys, TEST_PAYMENTS: "1" }, "private")?.test === true);
  check("Stripe test key on silkroute.art: buying closed", paymentProvider(testKeys, "private") === null && paymentProvider(testKeys, "public") === null);
  check("Stripe test key never takes live payments", paymentProvider({ ...testKeys, TEST_PAYMENTS: "1" }, "public") === null);
  check("restricted live keys work", paymentProvider({ PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "rk_live_x" }, "public")?.test === false);
  check("webhook: test keys answer only where test payments are allowed", webhookProvider(testKeys, "stripe") === null && webhookProvider({ ...testKeys, TEST_PAYMENTS: "1" }, "stripe")?.mode === "test");
  check("webhook: other provider names are refused", webhookProvider(live, "razorpay") === null && webhookProvider(live, "stripe")?.mode === "live");

  console.log("Stripe signatures (unit)");
  const { verifySignature } = await import("../functions/_lib/stripe.js");
  const { createHmac } = await import("node:crypto");
  const t0 = 1_800_000_000, body = '{"id":"evt_1"}';
  const sig = (secret, t, b) => createHmac("sha256", secret).update(`${t}.${b}`).digest("hex");
  check("a genuine signature passes", await verifySignature("whsec_a", `t=${t0},v1=${sig("whsec_a", t0, body)}`, body, t0 + 10));
  check("a second v1 (secret rotation) passes", await verifySignature("whsec_a", `t=${t0},v1=${"0".repeat(64)},v1=${sig("whsec_a", t0, body)}`, body, t0));
  check("another secret fails", !(await verifySignature("whsec_a", `t=${t0},v1=${sig("whsec_b", t0, body)}`, body, t0)));
  check("a changed body fails", !(await verifySignature("whsec_a", `t=${t0},v1=${sig("whsec_a", t0, body)}`, body + " ", t0)));
  check("an old timestamp (replay) fails", !(await verifySignature("whsec_a", `t=${t0},v1=${sig("whsec_a", t0, body)}`, body, t0 + 301)));
  check("missing header or secret fails", !(await verifySignature("whsec_a", null, body, t0)) && !(await verifySignature("", `t=${t0},v1=${sig("", t0, body)}`, body, t0)));
  check("garbage header fails", !(await verifySignature("whsec_a", "v1=abc", body, t0)) && !(await verifySignature("whsec_a", "nonsense", body, t0)));

  console.log("Website addresses (unit)");
  const { webUrl } = await import("../functions/_lib/util.js");
  check("www.example.com accepted as https", webUrl("www.raheelkhursheed.com").value === "https://www.raheelkhursheed.com");
  check("bare domain accepted as https", webUrl(" raheelkhursheed.com ").value === "https://raheelkhursheed.com");
  check("full address kept", webUrl("http://example.co.in/work/").value === "http://example.co.in/work/");
  check("blank website is fine", webUrl("").value === null && !webUrl("").error);
  for (const bad of ["javascript:alert(1)", "mailto:a@b.com", "a@b.com", "not a website", "localhost", "ftp://x.com", "https://u:p@x.com"]) {
    check(`refused: ${bad}`, Boolean(webUrl(bad).error), webUrl(bad));
  }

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
  form.set("website", "not a website");
  form.set("consent", "yes");
  form.set("work_count", "1");
  form.set("works[0][title]", "Dal at dawn");
  form.set("works[0][year]", "2025");
  form.set("works[0][medium]", "Oil on linen");
  form.set("works[0][price]", "1800");
  form.set("works[0][human_made]", "yes");
  form.append("works[0][photos]", new Blob([PNG], { type: "image/png" }), "dal.png");
  r = await anon("/api/submit", { method: "POST", form });
  check("submission with a broken website is refused", r.status === 400 && /website/i.test(r.data.error), r);
  form.set("website", "www.test-artist.example.com");
  r = await anon("/api/submit", { method: "POST", form });
  check("artist can submit a work", r.status === 200 && r.data.ok, r);
  check("the artist is emailed a receipt with their private link", await emailsTo(artistEmail, `https://silkroute.art${r.data.status_url}`));
  check("the receipt explains the sale price and the artist's 70%", await emailsTo(artistEmail, "you receive 70% of it"));
  check("the curator is told about the new work", await emailsTo("curator@test.local", "New work from Test Artist"));

  console.log("Artists in places our payment provider can't serve");
  for (const [country, city, label] of [["Iran", "Tabriz", "Iran"], ["Canada", "Tabriz, Iran", "a city typed with Iran"], ["", "Tehran", "Tehran with no country"],
    ["Ukraine", "Mariupol", "Mariupol, Ukraine"], ["IR", "", "the code IR"], ["Syrian Arab Republic", "", "Syria's formal name"]]) {
    const f = new FormData();
    for (const [k, v] of form.entries()) f.append(k, v);
    f.set("email", `blocked-${label.length}-${run}@test.local`); f.set("country", country); f.set("city", city);
    r = await anon("/api/submit", { method: "POST", form: f });
    check(`an artist giving ${label} is refused with the reason`, r.status === 403 && /payment provider/i.test(r.data.error || ""), r);
  }
  {
    const f = new FormData();
    for (const [k, v] of form.entries()) f.append(k, v);
    f.set("email", `nocountry-${run}@test.local`); f.set("country", "  ");
    r = await anon("/api/submit", { method: "POST", form: f });
    check("a new artist must give a country", r.status === 400 && /country/i.test(r.data.error), r);
    for (const [country, city] of [["United States", "Damascus, Maryland"], ["USA", "Havana, Florida"], ["Ukraine", "Kyiv"]]) {
      f.set("email", `fine-${country.length}-${run}@test.local`); f.set("country", country); f.set("city", city); f.set("works[0][title]", `Fine ${city}`);
      r = await anon("/api/submit", { method: "POST", form: f });
      check(`an artist in ${city}, ${country} is welcome`, r.status === 200 && r.data.ok, r);
    }
    const kyivEmail = `fine-${"Ukraine".length}-${run}@test.local`;
    const kw = ((await admin("/admin/api/works")).data.works || []).find((w) => w.title === "Fine Kyiv");
    r = await admin(`/admin/api/works/${kw?.id}`, { method: "POST", body: { action: "request_changes", note_to_artist: "Could you send a photo in daylight?" } });
    check("asking for changes works", r.status === 200 && r.data.work.status === "changes_requested" && r.data.emailing === true, r.data);
    check("the artist is emailed the curator's note and how to revise", await emailsTo(kyivEmail, "Could you send a photo in daylight?") && await emailsTo(kyivEmail, "Revise this work"));
    r = await admin(`/admin/api/works/${kw?.id}`, { method: "POST", body: { action: "decline", notify: false } });
    check("declining with 'Email the artist' unticked sends nothing", r.status === 200 && !r.data.emailing && !(await emailsTo(kyivEmail, 'About "Fine Kyiv"')), r.data);
    r = await admin(`/admin/api/works/${kw?.id}`, { method: "POST", body: { action: "reopen" } });
    r = await admin(`/admin/api/works/${kw?.id}`, { method: "POST", body: { action: "decline", note_to_artist: "Not this one." } });
    check("declining emails the artist kindly, with the note", await emailsTo(kyivEmail, "it is not one we will show this time") && await emailsTo(kyivEmail, "Not this one."));
    r = await admin(`/admin/api/works/${kw?.id}`, { method: "POST", body: { action: "reopen" } });
    const kyivArtist = ((await admin("/admin/api/artists")).data.artists || []).find((a) => a.email === kyivEmail);
    r = await admin(`/admin/api/artists/${kyivArtist?.id}`, { method: "POST", body: { country: "Iran", city: "Tabriz" } });
    check("the Artists desk flags an artist whose place is restricted", r.status === 200 && r.data.artist.restricted === true, r.data);
    r = await admin(`/admin/api/artists/${kyivArtist?.id}`, { method: "POST", body: { profile: "publish" } });
    check("their page can't be published", r.status === 409 && /payment provider/i.test(r.data.error), r);
    r = await admin(`/admin/api/works/${kw?.id}`, { method: "POST", body: { action: "approve", price_usd: 500, ship_india_usd: 0, ship_intl_usd: 50 } });
    check("their work can't be accepted", r.status === 409 && /Decline this work/i.test(r.data.error), r);
    r = await admin(`/admin/api/works/${kw?.id}`);
    check("the works desk shows the warning too", r.data.artist?.restricted === true, r.data.artist);
    await admin(`/admin/api/artists/${kyivArtist?.id}`, { method: "POST", body: { country: "Ukraine", city: "Kyiv" } });
  }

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
    check("the artist is emailed the sale price and their 70% ($1,400 of $2,000)", await emailsTo(artistEmail, "You receive: $1,400 (70% of the sale price)"));
    check("and the shipping custodians pay", await emailsTo(artistEmail, "$40 within India and $120 elsewhere"));
    r = await admin(`/admin/api/works/${work.id}`, { method: "POST", body: { action: "publish" } });
    check("publish", r.status === 200 && r.data.work.status === "published", r.data);
    check("the artist is told the work is on the gallery", await emailsTo(artistEmail, `"Dal at dawn" is now on show`));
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
    r = await admin(`/admin/api/artists/${artistRow.id}`, { method: "POST", body: { website: "javascript:alert(1)" } });
    check("admin: a script address is refused as a website", r.status === 400, r);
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
  check("a website typed as www.… is stored as https://", r.data.artist?.website === "https://www.test-artist.example.com", r.data.artist);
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

  console.log("Matching profile");
  r = await custodian("/api/me/profile");
  check("profile starts empty with the choices listed", r.status === 200 && r.data.profile.stage === null && r.data.choices.budget_band.length === 5, r.data);
  r = await custodian("/api/me/profile", { method: "POST", body: { stage: "first-time", motivations: ["heritage", "love", "love"], budget_band: "1k-5k", curator_note: "sneaky" } });
  check("custodian saves answers (duplicates dropped)", r.status === 200 && r.data.profile.stage === "first-time" && r.data.profile.motivations.length === 2, r.data);
  r = await custodian("/api/me/profile", { method: "POST", body: { stage: "beginner" } });
  check("unknown stage refused", r.status === 400, r);
  r = await admin(`/admin/api/members/${member?.id}/profile`);
  check("curator sees the answers, and the custodian couldn't write a curator note", r.data.profile?.set_by === "custodian" && r.data.profile?.curator_note === null, r.data);
  r = await admin(`/admin/api/members/${member?.id}/profile`, { method: "POST", body: { budget_band: "5k-20k", curator_note: "Met at the Srinagar dinner" } });
  check("curator corrects the budget after a call", r.data.profile?.budget_band === "5k-20k" && r.data.profile?.set_by === "curator" && r.data.profile?.stage === "first-time", r.data);
  r = await custodian("/api/me/profile", { method: "POST", body: { motivations: ["gift"] } });
  r = await admin(`/admin/api/members/${member?.id}/profile`);
  check("custodian's later answers keep the curator's note", r.data.profile?.curator_note === "Met at the Srinagar dinner" && r.data.profile?.motivations[0] === "gift", r.data);
  r = await admin(`/admin/api/members/${member?.id}/profile`, { method: "POST", body: { curator_note: null } });
  check("curator can clear the note", r.data.profile?.curator_note === null, r.data);
  r = await custodian("/api/me/profile");
  check("custodian never sees the curator's note", r.status === 200 && !("curator_note" in r.data.profile), r.data);

  console.log("Selected by Raheel");
  r = await admin(`/admin/api/members/${member?.id}/picks`, { method: "POST", body: { work_id: "w_nope" } });
  check("only gallery works can be picked", r.status === 404, r);
  r = await admin(`/admin/api/members/${member?.id}/picks`, { method: "POST", body: { work_id: work?.id, note: "Because you love the lake" } });
  check("curator picks a work for a custodian", r.status === 200 && r.data.picks.length === 1, r.data);
  r = await custodian("/api/picks");
  check("custodian sees the pick with its reason", r.data.works?.[0]?.reason === "Because you love the lake", r.data);
  r = await anon("/api/picks");
  check("picks need an account", r.status === 401, r);

  console.log("Artist tiers (internal)");
  r = await admin(`/admin/api/artists/${artistRow?.id}/score`, { method: "POST", body: { rubric: { exhibitions: 4 } } });
  check("rubric lines must be 0 to 3", r.status === 400, r);
  const rubric = { exhibitions: 2, sales: 1, price: 1, recognition: 2, critical: 1, collections: 1, representation: 2 };
  r = await admin(`/admin/api/artists/${artistRow?.id}/score`, { method: "POST", body: { rubric } });
  check("score 10 → developing", r.data.current?.score === 10 && r.data.current?.tier === "developing" && !r.data.current?.overridden, r.data);
  r = await admin(`/admin/api/artists/${artistRow?.id}/score`, { method: "POST", body: { rubric, tier: "emerging", rising: true, note: "First solo next year" } });
  check("curator override is kept with history", r.data.current?.tier === "emerging" && r.data.current?.overridden && r.data.history.length === 2, r.data);
  r = await custodian(`/api/artists/${slug}`);
  check("tier never appears on the public page", r.status === 200 && !JSON.stringify(r.data).includes("emerging"), r.data);

  console.log("Artist portrait");
  const pf = new FormData();
  pf.append("photo", new Blob([PNG], { type: "image/png" }), "me.png");
  r = await admin(`/admin/api/artists/${artistRow?.id}/portrait`, { method: "POST", form: pf });
  check("curator uploads a portrait", r.status === 200 && /^\/media\/ph_/.test(r.data.portrait || ""), r);
  const portrait = r.data.portrait;
  if (portrait) {
    const img = await fetch(BASE + portrait);
    check("portrait is served on a published page", img.status === 200 && img.headers.get("content-type") === "image/png", img.status);
  }
  r = await custodian(`/api/artists/${slug}`);
  check("public page shows the portrait", r.data.artist?.portrait === portrait, r.data.artist);
  const bad = new FormData();
  bad.append("photo", new Blob(["hello"], { type: "text/plain" }), "x.txt");
  r = await admin(`/admin/api/artists/${artistRow?.id}/portrait`, { method: "POST", form: bad });
  check("non-image portrait refused", r.status === 400, r);

  console.log("Settings and activity log");
  r = await admin("/admin/api/settings", { method: "POST", body: { residency_bps: 200 } });
  check("residency share can't go below 2.5%", r.status === 400, r);
  r = await admin("/admin/api/settings", { method: "POST", body: { residency_bps: 300 } });
  check("residency share can rise", r.status === 200 && r.data.settings.some((x) => x.key === "residency_bps" && x.value === "300"), r.data);
  await admin("/admin/api/settings", { method: "POST", body: { residency_bps: 250 } });
  r = await admin("/admin/api/events?action=artist:&limit=2");
  check("activity log filters and pages", r.status === 200 && r.data.events.length === 2 && r.data.events.every((e) => e.action.startsWith("artist:")) && r.data.next, r.data);
  r = await admin(`/admin/api/events?action=artist:&limit=2&before=${r.data.next}`);
  check("next page continues older", r.status === 200 && r.data.events.length >= 1, r.data);

  console.log("Preview stage");
  await admin("/admin/api/settings", { method: "POST", body: { launch_stage: "preview" } });
  r = await anon(`/api/artists/${slug}`);
  check("preview: artist page is public, without prices",
    r.status === 200 && r.data.prices_shown === false && r.data.works[0] && !("price_usd" in r.data.works[0]), r.data);
  r = await anon("/api/works");
  check("preview: gallery still closed to signed-out visitors", r.status === 401, r);
  r = await custodian("/api/stage");
  check("preview: no live payment provider yet, so no buying", r.data.buy === false && r.data.gallery === true, r.data);
  r = await custodian("/api/checkout", { method: "POST", body: { work_id: work?.id, address: { name: "A", line1: "B", city: "C", country: "India" } } });
  check("preview: checkout says buying opens soon", r.status === 503, r);
  await admin("/admin/api/settings", { method: "POST", body: { launch_stage: "private" } });

  console.log("Checkout");
  const INDIA = { name: "Test Custodian", line1: "Boulevard Road", city: "Srinagar", country: "India" };
  const ABROAD = { name: "Second Custodian", line1: "1 High St", city: "London", country: "United Kingdom" };
  const second = client();
  const email2 = `second-${run}@test.local`;
  await signIn(second, email2, "join");
  r = await admin("/admin/api/members");
  const member2 = (r.data.members || []).find((m) => m.email === email2);
  await admin(`/admin/api/members/${member2?.id}`, { method: "POST", body: { status: "approved", notify: false } });
  r = await second("/api/picks");
  check("picks are private to each custodian", r.status === 200 && r.data.works.length === 0, r.data);

  r = await anon("/api/checkout", { method: "POST", body: { work_id: work?.id, address: INDIA } });
  check("checkout needs an account", r.status === 401, r);
  r = await custodian("/api/checkout", { method: "POST", body: { work_id: work?.id, address: { name: "x" } } });
  check("checkout needs an address", r.status === 400, r);
  r = await custodian("/api/checkout", { method: "POST", body: { work_id: work?.id, address: INDIA } });
  const order1 = r.data.order;
  check("checkout holds the work and opens a test order",
    r.status === 201 && order1?.status === "pending_payment" && r.data.payment?.test === true, r);
  check("India shipping is added", order1?.total_usd === 2040 && order1?.ship_region === "india", order1);
  r = await custodian(`/api/works/${work?.id}`);
  check("held work shows as unavailable", r.data.work?.available === false && r.data.work?.sold === false, r.data);
  r = await second("/api/checkout", { method: "POST", body: { work_id: work?.id, address: ABROAD } });
  check("second custodian can't take a held work", r.status === 409, r);
  r = await second(`/api/orders/${order1?.id}`);
  check("custodians can't see each other's orders", r.status === 404, r);
  r = await custodian(`/api/orders/${order1?.id}/cancel`, { method: "POST" });
  check("custodian lets go of the order", r.status === 200 && r.data.order.status === "cancelled", r);
  r = await custodian(`/api/works/${work?.id}`);
  check("work is back on sale", r.data.work?.available === true, r.data);

  r = await second("/api/checkout", { method: "POST", body: { work_id: work?.id, address: ABROAD } });
  const order2 = r.data.order;
  check("international shipping is added", r.status === 201 && order2?.total_usd === 2120, r);
  r = await second(`/api/orders/${order2?.id}/pay`, { method: "POST" });
  check("test payment marks the order paid", r.status === 200 && r.data.order.status === "paid" && r.data.order.test === true, r);
  check("custodian gets a receipt", await emailsTo(email2, `[Test] Your SilkRoute order ${order2?.number}`));
  check("curator is told the work found its custodian", await emailsTo("curator@test.local", `(${order2?.number})`));
  r = await second(`/api/orders/${order2?.id}/pay`, { method: "POST" });
  check("paying twice is refused", r.status === 409, r);
  r = await custodian(`/api/works/${work?.id}`);
  check("paid work shows as sold", r.data.work?.sold === true && r.data.work?.available === false, r.data);
  r = await custodian("/api/checkout", { method: "POST", body: { work_id: work?.id, address: INDIA } });
  check("sold work can't be checked out", r.status === 409, r);
  r = await second("/api/orders");
  check("custodian's order list", r.status === 200 && r.data.orders[0]?.number === order2?.number, r.data);

  r = await admin(`/admin/api/orders/${order2?.id}`);
  check("order keeps the 70% artist share and 2.5% residency share",
    r.data.items?.[0]?.artist_payout_usd === 1400 && r.data.items?.[0]?.residency_usd === 50, r.data.items);
  r = await admin(`/admin/api/orders/${order2?.id}`, { method: "POST", body: { action: "deliver" } });
  check("can't deliver before shipping", r.status === 409, r);
  r = await admin(`/admin/api/orders/${order2?.id}`, { method: "POST", body: { action: "ship", tracking: "DHL 123" } });
  check("admin ships with tracking", r.status === 200 && r.data.order.status === "shipped" && r.data.order.tracking === "DHL 123", r.data);
  check("custodian is told it shipped, with tracking", await emailsTo(email2, "Tracking: DHL 123"));
  r = await admin(`/admin/api/orders/${order2?.id}`, { method: "POST", body: { action: "deliver" } });
  check("admin marks delivered", r.status === 200 && r.data.order.status === "delivered", r.data);
  r = await admin("/admin/api/orders?status=delivered");
  check("admin lists orders by status", r.data.orders?.some((o) => o.id === order2?.id), r.data);

  console.log("Holds run out after 30 minutes");
  const form2 = new FormData();
  form2.set("name", "Test Artist"); form2.set("email", artistEmail); form2.set("country", "India"); form2.set("bio", "Paints."); form2.set("consent", "yes");
  form2.set("work_count", "1");
  form2.set("works[0][title]", "Chinar in snow"); form2.set("works[0][price]", "900"); form2.set("works[0][human_made]", "yes");
  form2.append("works[0][photos]", new Blob([PNG], { type: "image/png" }), "chinar.png");
  await anon("/api/submit", { method: "POST", form: form2 });
  r = await admin("/admin/api/works");
  const work2 = (r.data.works || []).find((w) => w.title === "Chinar in snow");
  await admin(`/admin/api/works/${work2?.id}`, { method: "POST", body: { action: "approve", price_usd: 1000, ship_india_usd: 0, ship_intl_usd: 80 } });
  await admin(`/admin/api/works/${work2?.id}`, { method: "POST", body: { action: "publish" } });
  r = await custodian("/api/checkout", { method: "POST", body: { work_id: work2?.id, address: INDIA } });
  const order3 = r.data.order;
  check("free shipping (0) is allowed", r.status === 201 && order3?.total_usd === 1000, r);
  localSql(`UPDATE holds SET expires_at = '2000-01-01T00:00:00.000Z' WHERE order_id = '${order3?.id}'`);
  r = await custodian(`/api/works/${work2?.id}`);
  check("expired hold puts the work back on sale", r.data.work?.available === true, r.data);
  r = await custodian(`/api/orders/${order3?.id}/pay`, { method: "POST" });
  check("expired order can't be paid", r.status === 409, r);
  r = await custodian(`/api/orders/${order3?.id}`);
  check("expired order says so", r.data.order?.status === "expired", r.data);

  console.log("Bank transfer marked paid by admin");
  r = await custodian("/api/checkout", { method: "POST", body: { work_id: work2?.id, address: INDIA } });
  const order4 = r.data.order;
  r = await admin(`/admin/api/orders/${order4?.id}`, { method: "POST", body: { action: "mark_paid", reference: "NEFT-42" } });
  check("admin marks a bank transfer paid", r.status === 200 && r.data.order.status === "paid" && r.data.payments[0]?.provider === "manual", r.data);
  r = await admin(`/admin/api/orders/${order4?.id}`, { method: "POST", body: { action: "refund", note: "Buyer changed plans" } });
  check("refund takes the work off the gallery", r.status === 200 && r.data.order.status === "refunded", r.data);
  r = await custodian(`/api/works/${work2?.id}`);
  check("refunded work is no longer listed", r.status === 404, r);
  r = await anon("/api/webhooks/stripe", { method: "POST", body: {} });
  check("webhooks answer 404 until a provider is set up", r.status === 404, r);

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
