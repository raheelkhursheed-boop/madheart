// Stripe Checkout: the custodian pays on Stripe's hosted page; Stripe's webhook confirms the payment.
// No SDK: two REST calls and a signature check, all with fetch and Web Crypto.
//
// Settings (Cloudflare Pages → silkroute-art → Settings → Variables and Secrets):
//   PAYMENT_PROVIDER = "stripe"                       (wrangler.toml)
//   STRIPE_SECRET_KEY      secret. sk_live_… on silkroute.art, sk_test_… on previews (restricted rk_… keys work too)
//   STRIPE_WEBHOOK_SECRET  secret. whsec_… of the endpoint https://<site>/api/webhooks/stripe
// The key decides the mode: a test key never moves money and only works where TEST_PAYMENTS = "1".
import { now } from "./util.js";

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
  const lines = items.map((i) => ({
    quantity: 1,
    price_data: { currency: "usd", unit_amount: cents(i.price_usd), product_data: { name: `${i.title}, by ${i.artist}` } },
  }));
  if (order.shipping_usd > 0) {
    lines.push({
      quantity: 1,
      price_data: {
        currency: "usd", unit_amount: cents(order.shipping_usd),
        product_data: { name: order.ship_region === "india" ? "Shipping within India" : "International shipping" },
      },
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

// → { order_id, ref, amount_usd, currency, status, test } | { ignore: true } | null when not genuinely from Stripe.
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
  return {
    order_id: s.metadata?.order_id || s.client_reference_id,
    ref: s.payment_intent || s.id,
    amount_usd: Number(s.amount_total) / 100,
    currency: String(s.currency || "").toLowerCase(),
    status,
    test: !event.livemode,
  };
}
