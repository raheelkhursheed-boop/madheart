// Browser check of the shop pages (gallery, work, checkout, account, artist) against the local
// wrangler started by dev/test.sh. Needs Playwright; test.sh skips this file when it isn't installed.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE || "http://localhost:8799";
const LOG = process.env.LOG;
let passes = 0, failures = 0;
const check = (name, ok, detail) => {
  if (ok) { passes++; console.log(`  ok   ${name}`); }
  else { failures++; console.log(`  FAIL ${name}${detail ? `\n       ${String(detail).slice(0, 400)}` : ""}`); }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function client() {
  let cookie = "";
  const c = async (path, { method = "GET", body, form } = {}) => {
    const headers = { origin: BASE };
    if (cookie) headers.cookie = cookie;
    let payload = form;
    if (body !== undefined) { headers["content-type"] = "application/json"; payload = JSON.stringify(body); }
    const res = await fetch(BASE + path, { method, headers, body: payload, redirect: "manual" });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const data = (res.headers.get("content-type") || "").includes("json") ? await res.json() : await res.text();
    return { status: res.status, data };
  };
  c.cookie = () => cookie;
  return c;
}

async function codeFor(email) {
  for (let i = 0; i < 40; i++) {
    const log = readFileSync(LOG, "utf8");
    const at = log.lastIndexOf(`To: ${email}`);
    const m = at >= 0 && /Your SilkRoute code: (\d{6})/.exec(log.slice(at));
    if (m) return m[1];
    await sleep(250);
  }
  throw new Error(`No code for ${email}`);
}

const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

async function main() {
  const run = Date.now().toString(36);
  const anon = client(), admin = client(), cust = client();

  // A published work by an artist with a published page, and an approved custodian.
  const form = new FormData();
  for (const [k, v] of Object.entries({ name: "Page Artist", email: `page-${run}@test.local`, city: "Srinagar", country: "India",
    bio: "Weaves light.", website: "www.page-artist.example.com", consent: "yes", work_count: "1",
    "works[0][title]": `Chinar ${run}`, "works[0][year]": "2024", "works[0][medium]": "Pashmina", "works[0][price]": "900", "works[0][human_made]": "yes" })) form.set(k, v);
  form.append("works[0][photos]", new Blob([PNG], { type: "image/png" }), "c.png");
  await anon("/api/submit", { method: "POST", form });
  const work = (await admin("/admin/api/works")).data.works.find((w) => w.title === `Chinar ${run}`);
  await admin(`/admin/api/works/${work.id}`, { method: "POST", body: { action: "approve", price_usd: 1500, ship_india_usd: 30, ship_intl_usd: 90 } });
  await admin(`/admin/api/works/${work.id}`, { method: "POST", body: { action: "publish" } });
  const artist = (await admin("/admin/api/artists")).data.artists.find((a) => a.email === `page-${run}@test.local`);
  const slug = (await admin(`/admin/api/artists/${artist.id}`, { method: "POST", body: { statement: "Threads remember.", profile: "publish" } })).data.artist.slug;

  const email = `page-cust-${run}@test.local`;
  await cust("/api/auth/start", { method: "POST", body: { mode: "join", email, name: "Page Custodian" } });
  await cust("/api/auth/verify", { method: "POST", body: { email, code: await codeFor(email) } });
  const member = (await admin("/admin/api/members")).data.members.find((m) => m.email === email);
  await admin(`/admin/api/members/${member.id}`, { method: "POST", body: { status: "approved", notify: false } });

  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  const [name, value] = cust.cookie().split("=");
  await ctx.addCookies([{ name, value, url: BASE }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/status of 40[134]/.test(m.text()) && errors.push(m.text()));

  console.log("Shop pages in a browser");
  await page.goto(`${BASE}/gallery?q=${encodeURIComponent(`Chinar ${run}`)}`);
  const cardSel = `.w:has-text("Chinar ${run}")`;
  await page.waitForSelector(cardSel, { timeout: 10000 }).catch(() => {});
  check("gallery shows the work with its price", (await page.locator(cardSel).textContent().catch(() => "")).includes("$1,500"));
  await page.locator(`${cardSel} [data-save]`).click();
  await page.waitForSelector(`${cardSel} [data-save].on`, { timeout: 5000 }).catch(() => {});
  check("Save on a gallery card saves it", (await cust("/api/shortlist")).data.works.some((w) => w.id === work.id));

  await page.goto(`${BASE}/work?id=${work.id}`);
  await page.waitForSelector("#piece:not([hidden])", { timeout: 10000 }).catch(() => {});
  check("work page shows title and artist link", (await page.textContent("#by")).includes("Page Artist") && await page.locator(`#by a[href="/artist?s=${slug}"]`).count() === 1);
  check("work page knows it is saved", (await page.textContent("#save")).includes("Saved"));
  await page.click("#buy");
  const f = page.locator("#ship");
  await f.locator("[name=name]").fill("Page Custodian");
  await f.locator("[name=line1]").fill("1 Boulevard Road");
  await f.locator("[name=city]").fill("Srinagar");
  await f.locator("[name=country]").fill("India");
  check("shipping quote shows the India total", (await page.textContent("#quote")).includes("$1,530"));
  await f.locator("button[type=submit]").click();
  await page.waitForSelector("#pay:not([hidden])", { timeout: 10000 }).catch(() => {});
  check("holding shows a countdown and the test note",
    /\d+:\d\d/.test(await page.textContent("#clock")) && await page.isVisible("#test-note"));

  // Leave and come back through the account page's "Finish paying".
  await page.goto(`${BASE}/account`);
  await page.waitForSelector("#orders-s:not([hidden])", { timeout: 10000 }).catch(() => {});
  check("account lists the held order", (await page.textContent("#orders").catch(() => "")).includes("Waiting for payment"));
  check("account lists the saved work", await page.locator(`#saved-grid ${cardSel}`).count() === 1);
  await page.click("text=Finish paying");
  await page.waitForSelector("#pay:not([hidden])", { timeout: 10000 }).catch(() => {});
  check("Finish paying picks the hold up again", await page.isVisible("#pay"));
  await page.click("#pay-go");
  await page.waitForSelector("#done:not([hidden])", { timeout: 10000 }).catch(() => {});
  check("test payment completes the order", await page.isVisible("#done"));

  await page.goto(`${BASE}/account`);
  await page.waitForSelector("#match:not([hidden])", { timeout: 10000 }).catch(() => {});
  check("account shows the paid order", (await page.textContent("#orders").catch(() => "")).includes("Paid, being prepared"));
  await page.check("input[name=stage][value=first-time]");
  await page.check("input[name=motivations][value=heritage]");
  await page.check("input[name=budget_band][value='1k-5k']");
  await page.click("#match button[type=submit]");
  await page.waitForSelector("#match-saved:not([hidden])", { timeout: 5000 }).catch(() => {});
  const p = (await cust("/api/me/profile")).data.profile;
  check("matching answers save", p.stage === "first-time" && p.motivations.join() === "heritage" && p.budget_band === "1k-5k", JSON.stringify(p));

  await page.goto(`${BASE}/artist?s=${slug}`);
  await page.waitForSelector("#who:not([hidden])", { timeout: 10000 }).catch(() => {});
  check("artist page shows statement and works", (await page.textContent("#statement")) === "Threads remember." && await page.locator(cardSel).count() === 1);
  check("artist page links the website as https", await page.locator('a[href="https://www.page-artist.example.com"]').count() === 1);

  await page.goto(`${BASE}/submit`);
  await page.waitForLoadState("load");
  const web = page.locator("input[name=website]");
  if (await web.count()) {
    await web.fill("www.raheelkhursheed.com");
    check("submit form accepts www.… as a website", await web.evaluate((el) => el.checkValidity()));
  }

  check("no script errors on the pages", errors.length === 0, errors.join(" | "));
  await browser.close();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
