// Stripe Checkout: the custodian pays on Stripe's hosted page; Stripe's webhook confirms the payment.
// No SDK: two REST calls and a signature check, all with fetch and Web Crypto.
//
// Settings (Cloudflare Pages → silkroute-art → Settings → Variables and Secrets):
//   PAYMENT_PROVIDER = "stripe"                       (wrangler.toml)
//   STRIPE_SECRET_KEY      secret. sk_live_… on silkroute.art, sk_test_… on previews (restricted rk_… keys work too)
//   STRIPE_WEBHOOK_SECRET  secret. whsec_… of the endpoint https://<site>/api/webhooks/stripe
//   STRIPE_TAX = "1"       turns on Stripe Tax (wrangler.toml). Needs the head office address in Stripe's Tax
//                          settings first. Tax is added on top of the price (exclusive) and only where a
//                          registration is added in Stripe → Tax → Registrations; elsewhere it is zero.
//   STRIPE_TAX_CODE        optional product tax code for the works (default txcd_99999999, tangible goods).
// The key decides the mode: a test key never moves money and only works where TEST_PAYMENTS = "1".
import { now } from "./util.js";
import { RESTRICTED_COUNTRIES } from "./restricted.js";

const API = (env) => (env.STRIPE_API || "https://api.stripe.com").replace(/\/+$/, "");
const SESSION_MINUTES = 31; // Stripe's shortest session is 30 minutes
const TOLERANCE_SECONDS = 300; // webhook timestamps older than this are refused (replays)

// "live" | "test" | null (no usable key).
export function mode(env) {
  const k = String(env.STRIPE_SECRET_KEY || "");
  if (/^(sk|rk)_live_/.test(k)) return "live";
  if (/^(sk|rk)_test_/.test(k)) return "test";
  return null;
}

// { a: { b: [ { c: 1 } ] } } → a[b][0][c]=1, the form encoding Stripe's API takes.
function encode(obj, prefix = "", out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") encode(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

async function call(env, method, path, params, idempotencyKey) {
  const headers = { authorization: `Bearer ${env.STRIPE_SECRET_KEY}` };
  if (params) headers["content-type"] = "application/x-www-form-urlencoded";
  if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
  const res = await fetch(API(env) + path, { method, headers, body: params ? encode(params).toString() : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Stripe ${method} ${path}: ${res.status} ${data?.error?.message || ""}`.trim());
  return data;
}

const cents = (usd) => Math.round(Number(usd) * 100);

export const taxOn = (env) => env.STRIPE_TAX === "1";
const SHIPPING_TAX_CODE = "txcd_92010001";
// Every country Stripe Checkout can collect a shipping address for (its allowed_countries list).
export const STRIPE_COUNTRIES = ("AC AD AE AF AG AI AL AM AO AQ AR AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR " +
  "BS BT BV BW BY BZ CA CD CF CG CH CI CK CL CM CN CO CR CV CW CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FO " +
  "FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HN HR HT HU ID IE IL IM IN IO IQ IS IT JE JM JO JP KE " +
  "KG KH KI KM KN KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MK ML MM MN MO MQ MR MS MT MU MV MW MX " +
  "MY MZ NA NC NE NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PY QA RE RO RS RU RW SA SB SC SD SE SG " +
  "SH SI SJ SK SL SM SN SO SR SS ST SV SX SZ TA TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE " +
  "VG VN VU WF WS XK YE YT ZA ZM ZW").split(" ");
// Stripe's page always asks for the shipping address, limited to the region the custodian already paid
// shipping for, and never offering a restricted country (Cuba, Iran, North Korea, Syria; _lib/restricted.js).
// Stripe Tax also taxes goods where they are delivered.
export const shipCountries = (region) => (region === "india" ? ["IN"] : STRIPE_COUNTRIES.filter((c) => c !== "IN"))
  .filter((c) => !RESTRICTED_COUNTRIES.includes(c));

// → { redirect_url } to Stripe's checkout page for this order. Reuses an open session, so a second
// click or "Finish paying" goes back to the same page instead of opening a second way to pay.
export async function start(env, order, request, member) {
  const db = env.DB;
  if (order.payment_provider === "stripe" && /^cs_/.test(order.payment_ref || "")) {
    const s = await call(env, "GET", `/v1/checkout/sessions/${encodeURIComponent(order.payment_ref)}`).catch(() => null);
    if (s && s.status === "open" && s.url && s.expires_at * 1000 > Date.now() + 120e3) return { redirect_url: s.url };
    if (s && s.status === "complete") return { redirect_url: s.success_url };
  }

  const items = (await db.prepare(
    `SELECT i.work_id, i.title, i.price_usd, a.name AS artist FROM order_items i JOIN artists a ON a.id = i.artist_id
     WHERE i.order_id = ?`
  ).bind(order.id).all()).results;
  if (!items.length) throw new Error(`order ${order.id} has no items`);

  const origin = new URL(request.url).origin;
  const back = `${origin}/work?id=${encodeURIComponent(items[0].work_id)}&order=${encodeURIComponent(order.id)}`;
  const tax = taxOn(env);
  const price = (usd, name, taxCode) => ({
    currency: "usd", unit_amount: cents(usd), product_data: { name, tax_code: tax ? taxCode : undefined },
    tax_behavior: tax ? "exclusive" : undefined,
  });
  const lines = items.map((i) => ({
    quantity: 1, price_data: price(i.price_usd, `${i.title}, by ${i.artist}`, env.STRIPE_TAX_CODE || "txcd_99999999"),
  }));
  if (order.shipping_usd > 0) {
    lines.push({
      quantity: 1,
      price_data: price(order.shipping_usd, order.ship_region === "india" ? "Shipping within India" : "International shipping", SHIPPING_TAX_CODE),
    });
  }
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_MINUTES * 60;
  const meta = { order_id: order.id, order_number: order.number };
  const s = await call(env, "POST", "/v1/checkout/sessions", {
    mode: "payment",
    client_reference_id: order.id,
    customer_email: member?.email || undefined,
    line_items: lines,
    metadata: meta,
    payment_intent_data: { metadata: meta, description: `SilkRoute order ${order.number}` },
    submit_type: "pay",
    // Stripe's page may show the price in the custodian's own currency; the order and webhook stay in US dollars.
    adaptive_pricing: { enabled: true },
    automatic_tax: tax ? { enabled: true } : undefined,
    // Restricted jurisdictions: shipping can't be to a restricted country, and the billing address is always
    // collected so it can be checked too when the payment is confirmed (apply-payment.js).
    shipping_address_collection: { allowed_countries: shipCountries(order.ship_region) },
    billing_address_collection: "required",
    success_url: `${back}&paid=1`,
    cancel_url: back,
    expires_at: expiresAt,
    // Keyed on the order and its previous session, so a retry after a network error can't open two pages,
    // while a fresh page after an expired one gets a new key.
  }, `silkroute-${order.id}-${order.payment_ref || "first"}`);

  const t = now();
  // The work stays held while the custodian is on Stripe's page, and a little longer, so a payment
  // made at the last second never lands on a work that went back on sale.
  const holdUntil = new Date((expiresAt + 120) * 1000).toISOString();
  await db.batch([
    db.prepare("UPDATE orders SET payment_provider = 'stripe', payment_ref = ?, updated_at = ? WHERE id = ? AND status = 'pending_payment'")
      .bind(s.id, t, order.id),
    db.prepare("UPDATE holds SET expires_at = ? WHERE order_id = ? AND released_at IS NULL AND expires_at < ?")
      .bind(holdUntil, order.id, holdUntil),
    db.prepare("INSERT INTO events (work_id, action, detail, actor, at) VALUES (NULL, 'stripe:session', ?, ?, ?)")
      .bind(JSON.stringify({ order: order.number, session: s.id, test: !s.livemode }), member?.email || null, t),
  ]);
  return { redirect_url: s.url };
}

// Closes an open checkout page when the custodian lets the work go. Best effort: the session ends
// by itself within minutes, and a payment that still arrives is recorded for a refund.
export async function abandon(env, order) {
  if (order.payment_provider !== "stripe" || !/^cs_/.test(order.payment_ref || "")) return;
  await call(env, "POST", `/v1/checkout/sessions/${encodeURIComponent(order.payment_ref)}/expire`, {}).catch(() => {});
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
function sameText(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// Stripe-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body"> (several v1 during secret rotation).
export async function verifySignature(secret, header, body, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!secret || !header) return false;
  const parts = String(header).split(",").map((p) => p.trim().split("="));
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v || "");
  if (!Number.isFinite(t) || !sigs.length || Math.abs(nowSeconds - t) > TOLERANCE_SECONDS) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const want = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${body}`)));
  return sigs.some((s) => sameText(s, want));
}

// A Stripe address as the shop keeps it.
const place = (a, name = null) => (a && a.country ? {
  name, line1: a.line1 || null, line2: a.line2 || null, city: a.city || null,
  region: a.state || null, postcode: a.postal_code || null, country: a.country,
} : null);

// A Checkout Session as the payment it records:
// → { order_id, ref, amount_usd, tax_usd, currency, status, test, ship_to, bill_to }. amount_usd is what was
// paid before tax, to compare with the order total. bill_to is checked for restricted places, never stored.
function fromSession(s, livemode, status) {
  const taxCents = Number(s.total_details?.amount_tax) || 0;
  // The shipping address given on Stripe's page. Newer API versions nest it under collected_information.
  const sd = s.collected_information?.shipping_details || s.shipping_details || null;
  return {
    order_id: s.metadata?.order_id || s.client_reference_id,
    ref: s.payment_intent || s.id,
    amount_usd: (Number(s.amount_total) - taxCents) / 100,
    tax_usd: taxCents / 100,
    currency: String(s.currency || "").toLowerCase(),
    status,
    test: !livemode,
    ship_to: place(sd?.address, sd?.name || null),
    bill_to: place(s.customer_details?.address),
  };
}

// → the payment as above | { ignore: true } | null when not genuinely from Stripe.
export async function webhook(env, request) {
  const body = await request.text();
  if (!(await verifySignature(env.STRIPE_WEBHOOK_SECRET, request.headers.get("stripe-signature"), body))) return null;
  let event;
  try { event = JSON.parse(body); } catch { return null; }
  const s = event?.data?.object || {};
  const status = {
    "checkout.session.completed": s.payment_status === "paid" ? "succeeded" : "pending",
    "checkout.session.async_payment_succeeded": "succeeded",
    "checkout.session.async_payment_failed": "failed",
  }[event.type];
  if (!status || s.object !== "checkout.session") return { ignore: true };
  return fromSession(s, Boolean(event.livemode), status);
}

// Refunds a payment in full (one from a restricted place). The key makes a repeat harmless.
// → the refund's id. Throws if Stripe refuses.
export async function refund(env, ref, reason) {
  const by = /^cs_/.test(ref) ? null : { payment_intent: ref };
  if (!by) throw new Error(`no payment to refund for ${ref}`);
  const r = await call(env, "POST", "/v1/refunds", { ...by, metadata: { why: reason } },
    `silkroute-refund-${ref}`);
  return r.id;
}

// Asks Stripe directly whether this order's checkout page has been paid, for when the custodian comes back
// before the webhook (or when no webhook reaches us). → the payment as above, or null if not paid yet.
// The answer comes from Stripe's API with our own key, so it needs no signature.
export async function confirm(env, order) {
  if (order.payment_provider !== "stripe" || !/^cs_/.test(order.payment_ref || "")) return null;
  const s = await call(env, "GET", `/v1/checkout/sessions/${encodeURIComponent(order.payment_ref)}`).catch(() => null);
  if (!s || s.status !== "complete" || s.payment_status !== "paid") return null;
  return fromSession(s, Boolean(s.livemode), "succeeded");
}
