// Stripe Checkout end to end against a local stand-in for Stripe's API, on the second local wrangler
// that dev/test.sh starts with Stripe test keys (STRIPE_API points here). Never calls Stripe.
// Covers: the session sent to Stripe, reusing it, the hold, signed webhooks (genuine, forged, replayed,
// wrong amount, wrong mode, duplicate, late, unknown order), cancelling, and the work page in a browser.
import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const BASE = process.env.BASE || "http://localhost:8797";
const LOG = process.env.LOG;
const MOCK_PORT = Number(process.env.STRIPE_MOCK_PORT || 8796);
const SECRET = process.env.STRIPE_WEBHOOK_SECRET || "whsec_local";
// TAX=1: the wrangler under test has STRIPE_TAX = "1", and the stand-in charges 13% tax on top.
const TAX = process.env.TAX === "1";
let passes = 0, failures = 0;
const check = (name, ok, detail) => {
  if (ok) { passes++; console.log(`  ok   ${name}`); }
  else {
    failures++; console.log(`  FAIL ${name}${detail ? `\n       ${JSON.stringify(detail).slice(0, 500)}` : ""}`);
    if (detail?.status >= 500 && LOG) { // the server's own error, from wrangler's log
      const errs = readFileSync(LOG, "utf8").split("\n").filter((l) => /Error|error:/.test(l));
      console.log(errs.slice(-5).map((l) => "       " + l).join("\n"));
    }
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- A small stand-in for the parts of Stripe's API we use. ----
const sessions = new Map(), calls = [];
let n = 0;
function unflatten(params) {
  const out = {};
  for (const [k, v] of params) {
    const path = k.replace(/\]/g, "").split("[");
    let o = out;
    path.forEach((p, i) => { if (i === path.length - 1) o[p] = v; else o = o[p] ??= {}; });
  }
  return out;
}
const mock = createServer(async (req, res) => {
  let raw = "";
  for await (const c of req) raw += c;
  const send = (code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
  calls.push({ method: req.method, url: req.url, auth: req.headers.authorization, key: req.headers["idempotency-key"], body: raw });
  if (req.headers.authorization !== "Bearer sk_test_local") return send(401, { error: { message: "bad key" } });
  let m;
  if (req.method === "POST" && req.url === "/v1/checkout/sessions") {
    const p = unflatten(new URLSearchParams(raw));
    const id = `cs_test_${++n}`;
    const items = Object.values(p.line_items || {});
    const subtotal = items.reduce((a, i) => a + Number(i.price_data.unit_amount) * Number(i.quantity), 0);
    const tax = p.automatic_tax?.enabled === "true" ? Math.round(subtotal * 0.13) : 0;
    const allowed = Object.values(p.shipping_address_collection?.allowed_countries || {});
    const s = {
      id, object: "checkout.session", status: "open", livemode: false, url: `http://127.0.0.1:${MOCK_PORT}/pay/${id}`,
      success_url: p.success_url, cancel_url: p.cancel_url, expires_at: Number(p.expires_at), currency: "usd",
      amount_subtotal: subtotal, amount_total: subtotal + tax, total_details: { amount_discount: 0, amount_shipping: 0, amount_tax: tax },
      collected_information: allowed.length ? { shipping_details: { name: "Stripe Addressee",
        address: { line1: "2 Checkout Lane", line2: null, city: allowed.includes("IN") ? "Srinagar" : "Lyon", state: null, postal_code: "190001",
          country: allowed.includes("IN") ? "IN" : "FR" } } } : null,
      metadata: p.metadata, client_reference_id: p.client_reference_id, payment_intent: `pi_test_${n}`, params: p,
      payment_status: "unpaid",
    };
    sessions.set(id, s);
    return send(200, s);
  }
  if (req.method === "GET" && (m = req.url.match(/^\/v1\/checkout\/sessions\/([^/]+)$/))) {
    const s = sessions.get(decodeURIComponent(m[1]));
    return s ? send(200, s) : send(404, { error: { message: "no such session" } });
  }
  if (req.method === "POST" && (m = req.url.match(/^\/v1\/checkout\/sessions\/([^/]+)\/expire$/))) {
    const s = sessions.get(decodeURIComponent(m[1]));
    if (!s) return send(404, { error: { message: "no such session" } });
    s.status = "expired";
    return send(200, s);
  }
  if (req.method === "GET" && req.url.startsWith("/pay/")) {
    res.writeHead(200, { "content-type": "text/html" });
    return res.end("<!doctype html><title>Stripe test checkout</title><h1>Stripe test checkout</h1>");
  }
  send(404, { error: { message: "not mocked" } });
});

// ---- Helpers for the shop. ----
function client() {
  let cookie = "";
  const c = async (path, { method = "GET", body, form, headers: extra = {} } = {}) => {
    const headers = { origin: BASE, ...extra };
    if (cookie) headers.cookie = cookie;
    let payload = form;
    if (body !== undefined) { headers["content-type"] = "application/json"; payload = typeof body === "string" ? body : JSON.stringify(body); }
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
async function emailed(address, needle) {
  for (let i = 0; i < 40; i++) {
    const parts = readFileSync(LOG, "utf8").split("[email not sent: no RESEND_API_KEY]").filter((p) => p.includes(`To: ${address}`));
    if (parts.some((p) => p.includes(needle))) return true;
    await sleep(250);
  }
  return false;
}
function event(type, session, { livemode = false, t = Math.floor(Date.now() / 1000), secret = SECRET, amount, payment_status = "paid" } = {}) {
  const body = JSON.stringify({
    id: `evt_${Math.random().toString(36).slice(2)}`, type, livemode,
    data: { object: { ...session, params: undefined, livemode, payment_status, status: "complete", amount_total: amount ?? session.amount_total } },
  });
  const sig = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  return { body, headers: { "stripe-signature": `t=${t},v1=${sig}` } };
}
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

async function main() {
  await new Promise((r) => mock.listen(MOCK_PORT, "127.0.0.1", r));
  const run = Date.now().toString(36);
  const anon = client(), admin = client(), cust = client(), hook = client();

  // Four published works by one artist (US$1,500 + US$30 India / US$90 abroad), and an approved custodian.
  const form = new FormData();
  const fields = { name: "Stripe Artist", email: `stripe-${run}@test.local`, city: "Srinagar", country: "India", bio: "Weaves light.", consent: "yes", work_count: "4" };
  for (let i = 0; i < 4; i++) Object.assign(fields, { [`works[${i}][title]`]: `Pay ${i} ${run}`, [`works[${i}][price]`]: "900", [`works[${i}][human_made]`]: "yes" });
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  for (let i = 0; i < 4; i++) form.append(`works[${i}][photos]`, new Blob([PNG], { type: "image/png" }), "p.png");
  const sub = await anon("/api/submit", { method: "POST", form });
  if (sub.status >= 300) throw new Error(`submit failed: ${JSON.stringify(sub.data)}`);
  const works = [];
  for (let i = 0; i < 4; i++) {
    const w = (await admin("/admin/api/works")).data.works.find((x) => x.title === `Pay ${i} ${run}`);
    await admin(`/admin/api/works/${w.id}`, { method: "POST", body: { action: "approve", price_usd: 1500, ship_india_usd: 30, ship_intl_usd: 90 } });
    await admin(`/admin/api/works/${w.id}`, { method: "POST", body: { action: "publish" } });
    works.push(w);
  }
  const email = `stripe-cust-${run}@test.local`;
  await cust("/api/auth/start", { method: "POST", body: { mode: "join", email, name: "Stripe Custodian" } });
  await cust("/api/auth/verify", { method: "POST", body: { email, code: await codeFor(email) } });
  const member = (await admin("/admin/api/members")).data.members.find((m) => m.email === email);
  await admin(`/admin/api/members/${member.id}`, { method: "POST", body: { status: "approved", notify: false } });
  const address = { name: "Stripe Custodian", line1: "1 Boulevard Road", city: "Srinagar", country: "India" };
  const rival = client(), otherEmail = `stripe-other-${run}@test.local`;
  await rival("/api/auth/start", { method: "POST", body: { mode: "join", email: otherEmail, name: "Other Custodian" } });
  await rival("/api/auth/verify", { method: "POST", body: { email: otherEmail, code: await codeFor(otherEmail) } });
  const otherMember = (await admin("/admin/api/members")).data.members.find((m) => m.email === otherEmail);
  await admin(`/admin/api/members/${otherMember.id}`, { method: "POST", body: { status: "approved", notify: false } });

  console.log("Stripe Checkout (test mode, local stand-in for Stripe)");
  let r = await cust("/api/stage");
  check("buying is open on a preview with Stripe test keys", r.data.buy === true, r.data);
  r = await cust("/api/checkout", { method: "POST", body: { work_id: works[0].id, address } });
  check("checkout holds the work and names Stripe in test mode", r.status === 201 && r.data.payment.provider === "stripe" && r.data.payment.test === true, r.data);
  const order = r.data.order, r0 = r;
  r = await cust(`/api/works/${works[0].id}`);
  check("the work page knows the hold is the custodian's own", r.data.my_order === order.id && r.data.work.available === false, r.data);
  r = await rival(`/api/works/${works[0].id}`);
  check("another custodian sees the hold but not the order", r.status === 200 && r.data.my_order === null && r.data.work.available === false, r.data);
  const holdBefore = Date.parse(order.hold_expires_at);

  r = await cust(`/api/orders/${order.id}/pay`, { method: "POST" });
  const s1 = sessions.get(`cs_test_1`);
  check("pay answers with Stripe's checkout page", r.status === 200 && r.data.redirect_url === s1?.url, r.data);
  const p = s1?.params || {};
  const line = (i) => p.line_items?.[i]?.price_data || {};
  check("Stripe is asked for US dollars, the work at 150000 cents", line(0).currency === "usd" && line(0).unit_amount === "150000" && /Pay 0 .* by Stripe Artist/.test(line(0).product_data?.name), line(0));
  check("shipping within India is its own line, 3000 cents", line(1).unit_amount === "3000" && line(1).product_data?.name === "Shipping within India", line(1));
  check("the order is in the session's metadata and reference", p.metadata?.order_id === order.id && p.client_reference_id === order.id && p.payment_intent_data?.metadata?.order_id === order.id, p);
  check("the custodian's email is passed on", p.customer_email === email, p.customer_email);
  check("success and cancel bring them back to the work", p.success_url?.endsWith(`/work?id=${works[0].id}&order=${order.id}&paid=1`) && p.cancel_url?.endsWith(`/work?id=${works[0].id}&order=${order.id}`), p);
  check("Stripe may show the price in the custodian's currency (Adaptive Pricing)", p.adaptive_pricing?.enabled === "true", p.adaptive_pricing);
  if (TAX) {
    check("checkout says tax is added on Stripe's page", r0.data.payment.tax === true, r0.data.payment);
    check("Stripe Tax is on for the session", p.automatic_tax?.enabled === "true", p.automatic_tax);
    check("prices are before tax (exclusive), the work as tangible goods", line(0).tax_behavior === "exclusive" && line(0).product_data?.tax_code === "txcd_99999999", line(0));
    check("shipping carries Stripe's shipping tax code", line(1).tax_behavior === "exclusive" && line(1).product_data?.tax_code === "txcd_92010001", line(1));
    check("an India order lets Stripe's page take only an Indian address", JSON.stringify(Object.values(p.shipping_address_collection?.allowed_countries || {})) === '["IN"]', p.shipping_address_collection);
  } else {
    check("checkout says no tax is added", r0.data.payment.tax === false, r0.data.payment);
    check("without Stripe Tax the session asks for no tax and no address", !p.automatic_tax && !p.shipping_address_collection && !line(0).tax_behavior && !line(0).product_data?.tax_code, p);
  }
  check("the session lasts at least Stripe's 30 minutes", Number(p.expires_at) * 1000 >= Date.now() + 30 * 60e3 - 5e3, p.expires_at);
  check("the call carries the secret key and an idempotency key", calls.at(-1).auth === "Bearer sk_test_local" && calls.at(-1).key === `silkroute-${order.id}-first`, calls.at(-1));
  r = await cust(`/api/orders/${order.id}`);
  check("the hold lasts until after the session ends", Date.parse(r.data.order.hold_expires_at) > Number(p.expires_at) * 1000 && Date.parse(r.data.order.hold_expires_at) > holdBefore, r.data.order);
  check("the order shows Stripe as its provider", r.data.order.provider === "stripe", r.data.order);

  const before = sessions.size;
  r = await cust(`/api/orders/${order.id}/pay`, { method: "POST" });
  check("paying again reuses the same Stripe page", r.data.redirect_url === s1.url && sessions.size === before, r.data);

  console.log("Stripe webhooks");
  let e = event("checkout.session.completed", s1);
  r = await hook("/api/webhooks/razorpay", { method: "POST", body: e.body, headers: e.headers });
  check("another provider's webhook path answers 404", r.status === 404, r);
  r = await hook("/api/webhooks/stripe", { method: "POST", body: e.body, headers: { "stripe-signature": e.headers["stripe-signature"].replace(/v1=./, "v1=0") } });
  check("a forged signature is refused", r.status === 400, r);
  r = await hook("/api/webhooks/stripe", { method: "POST", body: e.body + " ", headers: e.headers });
  check("a changed body is refused", r.status === 400, r);
  const old = event("checkout.session.completed", s1, { t: Math.floor(Date.now() / 1000) - 600 });
  r = await hook("/api/webhooks/stripe", { method: "POST", body: old.body, headers: old.headers });
  check("a replayed (old) event is refused", r.status === 400, r);
  const wrongKey = event("checkout.session.completed", s1, { secret: "whsec_other" });
  r = await hook("/api/webhooks/stripe", { method: "POST", body: wrongKey.body, headers: wrongKey.headers });
  check("an event signed with another secret is refused", r.status === 400, r);

  const unpaid = event("checkout.session.completed", s1, { payment_status: "unpaid" });
  r = await hook("/api/webhooks/stripe", { method: "POST", body: unpaid.body, headers: unpaid.headers });
  check("a completed but not yet paid session changes nothing", r.status === 200 && (await cust(`/api/orders/${order.id}`)).data.order.status === "pending_payment", r);
  const short = event("checkout.session.completed", s1, { amount: 100 });
  r = await hook("/api/webhooks/stripe", { method: "POST", body: short.body, headers: short.headers });
  check("a payment for the wrong amount is not applied", r.status === 200 && (await cust(`/api/orders/${order.id}`)).data.order.status === "pending_payment", r);
  check("the curator hears about the wrong amount", await emailed("curator@test.local", `Payment not applied to ${order.number}`));
  const liveForTest = event("checkout.session.completed", s1, { livemode: true });
  r = await hook("/api/webhooks/stripe", { method: "POST", body: liveForTest.body, headers: liveForTest.headers });
  check("a live payment can't confirm a test order", r.status === 200 && (await cust(`/api/orders/${order.id}`)).data.order.status === "pending_payment", r);
  const other = event("customer.created", { id: "cus_1", object: "customer" });
  r = await hook("/api/webhooks/stripe", { method: "POST", body: other.body, headers: other.headers });
  check("other event types are acknowledged and ignored", r.status === 200, r);

  r = await hook("/api/webhooks/stripe", { method: "POST", body: e.body, headers: e.headers });
  check("the genuine event is accepted", r.status === 200, r);
  r = await cust(`/api/orders/${order.id}`);
  check("the order is paid, in test mode, by Stripe", r.data.order.status === "paid" && r.data.order.test === true && r.data.order.provider === "stripe", r.data.order);
  if (TAX) {
    check("the order records Stripe's 13% tax on top of the total", r.data.order.tax_usd === 198.9 && r.data.order.charged_usd === 1728.9 && r.data.order.total_usd === 1530, r.data.order);
    check("the order ships to the address given on Stripe's page", r.data.order.ship_to.line1 === "2 Checkout Lane" && r.data.order.ship_to.country === "India" && r.data.order.ship_to.name === "Stripe Addressee", r.data.order.ship_to);
    check("the receipt shows the tax and what was charged", await emailed(email, "Sales tax or VAT US$198.90, so US$1,728.90 was charged in all"));
  } else {
    check("no tax is recorded and the typed address stands", r.data.order.tax_usd === 0 && r.data.order.charged_usd === 1530 && r.data.order.ship_to.line1 === "1 Boulevard Road", r.data.order);
  }
  r = await cust(`/api/works/${works[0].id}`);
  check("the work is sold", r.data.work?.sold === true || r.data.work?.available === false, r.data.work);
  check("the custodian gets a [Test] receipt", await emailed(email, `[Test] Your SilkRoute order ${order.number}`));
  r = await hook("/api/webhooks/stripe", { method: "POST", body: e.body, headers: e.headers });
  const pays = (await admin(`/admin/api/orders/${order.id}`)).data;
  check("a repeated event is harmless", r.status === 200 && (pays.payments || []).filter((x) => x.status === "succeeded").length === 1, pays.payments);

  console.log("Letting go, late payments, unknown orders");
  r = await cust("/api/checkout", { method: "POST", body: { work_id: works[1].id, address: { ...address, country: "France" } } });
  const order2 = r.data.order;
  r = await cust(`/api/orders/${order2.id}/pay`, { method: "POST" });
  const s2 = [...sessions.values()].find((s) => s.metadata?.order_id === order2.id);
  if (TAX) {
    const allowed2 = Object.values(s2?.params.shipping_address_collection?.allowed_countries || {});
    check("an international order lets Stripe's page take any address but India's", !allowed2.includes("IN") && allowed2.includes("FR") && allowed2.includes("US") && allowed2.length > 200, allowed2.length);
  }
  check("international shipping is its own line, 9000 cents", s2?.params.line_items?.[1]?.price_data?.unit_amount === "9000" && s2?.params.line_items?.[1]?.price_data?.product_data?.name === "International shipping", s2?.params);
  r = await cust(`/api/orders/${order2.id}/cancel`, { method: "POST" });
  check("letting go cancels the order", r.status === 200 && r.data.order.status === "cancelled", r.data);
  check("letting go closes the Stripe page", s2?.status === "expired", s2?.status);
  r = await cust(`/api/works/${works[1].id}`);
  check("the work is back on sale", r.data.work?.available === true, r.data.work);
  const late = event("checkout.session.completed", s2);
  r = await hook("/api/webhooks/stripe", { method: "POST", body: late.body, headers: late.headers });
  check("a late payment doesn't revive the order", r.status === 200 && (await cust(`/api/orders/${order2.id}`)).data.order.status === "cancelled", r);
  check("the curator is told to refund the late payment", await emailed("curator@test.local", `Refund needed: late payment for ${order2.number}`));
  r = await cust(`/api/works/${works[1].id}`);
  check("the work stays on sale after the late payment", r.data.work?.available === true, r.data.work);
  const ghost = event("checkout.session.completed", { ...s2, id: "cs_test_ghost", metadata: { order_id: "o_nope" }, client_reference_id: "o_nope" });
  r = await hook("/api/webhooks/stripe", { method: "POST", body: ghost.body, headers: ghost.headers });
  check("a payment for an unknown order is acknowledged and reported", r.status === 200 && await emailed("curator@test.local", "Payment for an unknown order"), r);

  console.log("Paid on Stripe's page, with no webhook");
  r = await cust("/api/checkout", { method: "POST", body: { work_id: works[3].id, address } });
  const order4 = r.data.order;
  await cust(`/api/orders/${order4.id}/pay`, { method: "POST" });
  const s4 = [...sessions.values()].find((s) => s.metadata?.order_id === order4.id);
  r = await cust(`/api/orders/${order4.id}`);
  check("an unpaid Stripe page leaves the order waiting", r.data.order.status === "pending_payment", r.data.order);
  const right = s4.amount_total;
  Object.assign(s4, { status: "complete", payment_status: "paid", amount_total: 100 });
  r = await cust(`/api/orders/${order4.id}`);
  await cust(`/api/orders/${order4.id}`);
  check("a paid page for the wrong amount is not applied when the custodian returns", r.data.order.status === "pending_payment", r.data.order);
  check("the curator hears about it once, however often the page asks", await emailed("curator@test.local", `Payment not applied to ${order4.number}`)
    && readFileSync(LOG, "utf8").split(`Payment not applied to ${order4.number}`).length - 1 === 1);
  s4.amount_total = right;
  r = await cust(`/api/orders/${order4.id}`);
  check("returning from a paid Stripe page marks the order paid without the webhook", r.data.order.status === "paid" && r.data.order.provider === "stripe", r.data.order);
  check("the custodian gets the receipt", await emailed(email, `Your SilkRoute order ${order4.number}`));
  const after = event("checkout.session.completed", s4);
  r = await hook("/api/webhooks/stripe", { method: "POST", body: after.body, headers: after.headers });
  const pays4 = (await admin(`/admin/api/orders/${order4.id}`)).data;
  check("the webhook arriving afterwards changes nothing", r.status === 200 && (pays4.payments || []).filter((x) => x.status === "succeeded").length === 1, pays4.payments);

  // ---- The work page in a browser: pay, go to Stripe, come back before and after the webhook. ----
  let chromium;
  try { ({ chromium } = createRequire(import.meta.url)("playwright")); } catch { console.log("\nBrowser part skipped: Playwright isn't installed."); }
  if (chromium) {
    console.log("Stripe on the work page (browser)");
    const browser = await chromium.launch();
    const ctx = await browser.newContext();
    const [name, value] = cust.cookie().split("=");
    await ctx.addCookies([{ name, value, url: BASE }]);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (x) => errors.push(x.message));
    await page.goto(`${BASE}/work?id=${works[2].id}`);
    await page.waitForSelector("#piece:not([hidden])", { timeout: 10000 }).catch(() => {});
    await page.click("#buy");
    const f = page.locator("#ship");
    await f.locator("[name=name]").fill("Stripe Custodian");
    await f.locator("[name=line1]").fill("1 Boulevard Road");
    await f.locator("[name=city]").fill("Srinagar");
    await f.locator("[name=country]").fill("india.");
    await f.locator("button[type=submit]").click();
    await page.waitForSelector("#pay:not([hidden])", { timeout: 10000 }).catch(() => {});
    const note = await page.textContent("#order-sum");
    check("the order explains paying on Stripe's page, maybe in local currency", note.includes("Stripe's secure page") && note.includes("your own currency"), note);
    check(TAX ? "the order says tax is added on Stripe's page" : "the order says nothing about tax", note.includes("Sales tax or VAT") === TAX, note);
    check("the held order shows the Stripe test-card note", (await page.textContent("#test-note")).includes("4242 4242 4242 4242") && await page.isVisible("#test-note"));
    await page.goto(`${BASE}/work?id=${works[2].id}`);
    await page.waitForSelector("#pay:not([hidden])", { timeout: 10000 }).catch(() => {});
    check("opening the work again picks up their own hold", await page.isVisible("#pay") && (await page.textContent("#cost")).includes("Held for you"), await page.textContent("#cost"));
    await page.click("#pay-go");
    await page.waitForURL(/\/pay\/cs_test_/, { timeout: 10000 }).catch(() => {});
    check("Pay goes to Stripe's checkout page", /\/pay\/cs_test_/.test(page.url()), page.url());
    const s3 = [...sessions.values()].at(-1);

    await page.goto(s3.success_url);
    await page.waitForSelector("#confirm:not([hidden])", { timeout: 10000 }).catch(() => {});
    check("coming back before Stripe's confirmation shows 'Confirming'", await page.isVisible("#confirm"));
    const ok3 = event("checkout.session.completed", s3);
    await hook("/api/webhooks/stripe", { method: "POST", body: ok3.body, headers: ok3.headers });
    await page.waitForSelector("#done:not([hidden])", { timeout: 15000 }).catch(() => {});
    check("the page turns to Paid once the confirmation arrives", await page.isVisible("#done") && !(await page.isVisible("#confirm")));
    check("the price gives way to 'Found its custodian'", (await page.textContent("#cost")).includes("Found its custodian"));
    await page.goto(s3.success_url);
    await page.waitForSelector("#done:not([hidden])", { timeout: 10000 }).catch(() => {});
    check("coming back after the confirmation shows Paid at once", await page.isVisible("#done") && !(await page.isVisible("#confirm")));
    check("no script errors on the work page", errors.length === 0, errors);
    await browser.close();
  }

  mock.close();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}

main().catch((x) => { console.error(x); process.exit(1); });
