// Checkout: holds, orders and payment bookkeeping. Route handlers stay thin and call these.
import { now, newId, logEvent, fail } from "./util.js";
import { currentMember } from "./auth.js";
import { sendEmail, SIGN_OFF } from "./email.js";
import { providerFor } from "./payments.js";

export const HOLD_MINUTES = 30;
export const MAX_OPEN_HOLDS = 3; // per custodian

const isoIn = (minutes) => new Date(Date.now() + minutes * 60e3).toISOString();

export async function setting(db, key, fallback) {
  const row = await db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first();
  return row ? row.value : fallback;
}

// "SR-" + six characters people can read out on the phone (no 0/O, 1/I).
export function orderNumber() {
  const abc = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return "SR-" + [...bytes].map((b) => abc[b % abc.length]).join("");
}

// Releases holds whose 30 minutes ran out: the work goes back on sale, its unpaid order expires.
// Cheap when nothing has expired; called before any read or write that depends on availability.
export async function releaseExpiredHolds(db) {
  const t = now();
  const open = `SELECT work_id FROM holds WHERE released_at IS NULL AND expires_at <= ?`;
  await db.batch([
    db.prepare(`UPDATE works SET status = 'published', updated_at = ? WHERE status = 'held' AND id IN (${open})`).bind(t, t),
    db.prepare(`UPDATE orders SET status = 'expired', cancelled_at = ?, updated_at = ?
                WHERE status = 'pending_payment' AND id IN (SELECT order_id FROM holds WHERE released_at IS NULL AND expires_at <= ?)`).bind(t, t, t),
    db.prepare("UPDATE holds SET released_at = ?, release_reason = 'expired' WHERE released_at IS NULL AND expires_at <= ?").bind(t, t),
  ]);
}

// "India", "india.", "INDIA ", "Republic of India", "IN", "IND", "Bharat", "भारत" all ship within India.
// The work page (shop.js isIndia) uses the same rule, so the quote shown is the price charged.
export const INDIA_NAMES = ["india", "in", "ind", "bharat", "bharath", "hindustan", "भारत", "bharat ganarajya"];
export const isIndia = (country) => {
  const s = String(country || "").normalize("NFKC").toLowerCase()
    .replace(/[.,;:()'"!]/g, " ").replace(/\s+/g, " ").trim().replace(/^(the )?republic of /, "");
  return INDIA_NAMES.includes(s);
};
export const shippingRegion = (country) => (isIndia(country) ? "india" : "international");

// Holds one published work for the member and opens a pending order for it.
// Returns { order } or { error, status }.
export async function startCheckout(env, member, work, address, testMode) {
  const db = env.DB;
  const open = await db.prepare("SELECT COUNT(*) AS n FROM holds WHERE member_id = ? AND released_at IS NULL").bind(member.id).first();
  if (open.n >= MAX_OPEN_HOLDS) return { error: `You can hold up to ${MAX_OPEN_HOLDS} works at a time.`, status: 409 };

  const t = now();
  // Taking the work off sale is the lock: only one request can move it from published to held.
  const took = await db.prepare("UPDATE works SET status = 'held', updated_at = ? WHERE id = ? AND status = 'published'")
    .bind(t, work.id).run();
  if (!took.meta.changes) return { error: "Someone else is checking out this work right now, or it has just been sold.", status: 409 };

  const region = shippingRegion(address.country);
  const shipping = region === "india" ? work.ship_india_usd : work.ship_intl_usd;
  const artistBps = Number(await setting(db, "artist_share_bps", "7000"));
  const residencyBps = Number(await setting(db, "residency_bps", "250"));
  const order = {
    id: newId("o"), number: orderNumber(), member_id: member.id, status: "pending_payment",
    subtotal_usd: work.price_usd, shipping_usd: shipping, total_usd: work.price_usd + shipping, ship_region: region,
    test_mode: testMode ? 1 : 0, created_at: t,
  };
  const expires = isoIn(HOLD_MINUTES);
  try {
    await db.batch([
      db.prepare(
        `INSERT INTO orders (id, number, member_id, status, subtotal_usd, shipping_usd, total_usd, ship_region,
           ship_name, ship_line1, ship_line2, ship_city, ship_region_name, ship_postcode, ship_country, ship_phone,
           test_mode, created_at, updated_at)
         VALUES (?, ?, ?, 'pending_payment', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(order.id, order.number, member.id, order.subtotal_usd, shipping, order.total_usd, region,
             address.name, address.line1, address.line2, address.city, address.region, address.postcode, address.country,
             address.phone, order.test_mode, t, t),
      db.prepare(
        `INSERT INTO order_items (order_id, work_id, artist_id, title, price_usd, shipping_usd, artist_bps, residency_bps,
           artist_payout_usd, residency_usd) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(order.id, work.id, work.artist_id, work.title, work.price_usd, shipping, artistBps, residencyBps,
             Math.round(work.price_usd * artistBps / 10000), Math.round(work.price_usd * residencyBps / 10000)),
      db.prepare("INSERT INTO holds (work_id, member_id, order_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)")
        .bind(work.id, member.id, order.id, t, expires),
    ]);
  } catch (e) {
    await db.prepare("UPDATE works SET status = 'published', updated_at = ? WHERE id = ? AND status = 'held'").bind(now(), work.id).run();
    console.error("checkout failed", e);
    return { error: "We couldn't start checkout. Please try again.", status: 500 };
  }
  await logEvent(db, work.id, "held", { order: order.number, member: member.id, test: Boolean(testMode) }, member.email);
  return { order: { ...order, hold_expires_at: expires } };
}

// Records a successful payment. Idempotent for the same provider reference.
// "IN" → "India". Stripe gives ISO country codes; the shop shows and ships by name.
export function countryName(code) {
  try { return new Intl.DisplayNames(["en"], { type: "region" }).of(code) || code; } catch { return code; }
}

// tax: sales tax or VAT the provider collected on top of the total. ship_to: the address the provider's page
// collected (and taxed by), which replaces the one typed in the shop.
export async function markPaid(env, order, { provider, ref, amount, test, actor, tax = 0, ship_to = null }) {
  const db = env.DB;
  const t = now();
  if (ref) {
    const seen = await db.prepare("SELECT id FROM payments WHERE provider = ? AND provider_ref = ?").bind(provider, ref).first();
    if (seen) return { ok: true, duplicate: true };
  }
  const payment = db.prepare(
    `INSERT INTO payments (id, order_id, provider, provider_ref, amount_usd, status, test_mode, detail, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'succeeded', ?, ?, ?, ?)`
  );
  if (order.status !== "pending_payment") {
    // Money arrived for an order that had expired or was cancelled: record it for a refund, change nothing else.
    await payment.bind(newId("pay"), order.id, provider, ref || null, amount, test ? 1 : 0, `late: order was ${order.status}`, t, t).run();
    await logEvent(db, null, "payment:late", { order: order.number, provider, ref }, actor);
    return { ok: false, late: true };
  }
  const items = (await db.prepare("SELECT work_id FROM order_items WHERE order_id = ?").bind(order.id).all()).results;
  try {
    await db.batch([
    payment.bind(newId("pay"), order.id, provider, ref || null, amount, test ? 1 : 0,
      tax > 0 || ship_to ? JSON.stringify({ tax_usd: tax, charged_usd: Math.round((amount + tax) * 100) / 100, ship_to }) : null, t, t),
    db.prepare("UPDATE orders SET status = 'paid', payment_provider = ?, payment_ref = ?, paid_at = ?, updated_at = ? WHERE id = ?")
      .bind(provider, ref || null, t, t, order.id),
    ...(ship_to ? [db.prepare(
      `UPDATE orders SET ship_name = COALESCE(?, ship_name), ship_line1 = COALESCE(?, ship_line1), ship_line2 = ?,
         ship_city = COALESCE(?, ship_city), ship_region_name = ?, ship_postcode = ?, ship_country = ? WHERE id = ?`
    ).bind(ship_to.name, ship_to.line1, ship_to.line2, ship_to.city, ship_to.region, ship_to.postcode,
      countryName(ship_to.country), order.id)] : []),
    ...items.map((i) => db.prepare("UPDATE works SET status = 'sold', updated_at = ? WHERE id = ?").bind(t, i.work_id)),
    db.prepare("UPDATE holds SET released_at = ?, release_reason = 'paid' WHERE order_id = ? AND released_at IS NULL").bind(t, order.id),
    ]);
  } catch (e) {
    // The same provider reference arriving twice at once: the unique index lets only one through.
    if (ref && /UNIQUE/i.test(String(e?.message))) return { ok: true, duplicate: true };
    throw e;
  }
  for (const i of items) await logEvent(db, i.work_id, "sold", { order: order.number, provider, test: Boolean(test) }, actor);
  return { ok: true };
}

// Cancels an unpaid order and puts its works back on sale. status "refunded" when its payment was refunded.
export async function cancelOrder(env, order, reason, actor, status = "cancelled") {
  if (order.status !== "pending_payment") return { error: `This order is ${order.status.replace("_", " ")} and can't be cancelled here.`, status: 409 };
  const db = env.DB;
  const t = now();
  const items = (await db.prepare("SELECT work_id FROM order_items WHERE order_id = ?").bind(order.id).all()).results;
  await db.batch([
    db.prepare("UPDATE orders SET status = ?, cancelled_at = ?, updated_at = ? WHERE id = ?").bind(status, t, t, order.id),
    ...items.map((i) => db.prepare("UPDATE works SET status = 'published', updated_at = ? WHERE id = ? AND status = 'held'").bind(t, i.work_id)),
    db.prepare("UPDATE holds SET released_at = ?, release_reason = ? WHERE order_id = ? AND released_at IS NULL").bind(t, reason, order.id),
  ]);
  for (const i of items) await logEvent(db, i.work_id, "released", { order: order.number, reason }, actor);
  // Close the provider's payment page too, so nobody pays for a work that is back on sale.
  const p = providerFor(order);
  if (p?.abandon) await p.abandon(env, order);
  return { ok: true };
}

// What a custodian sees of an order.
export async function orderView(db, order) {
  const items = (await db.prepare(
    `SELECT i.work_id, i.title, i.price_usd, i.shipping_usd, a.name AS artist_name,
       (SELECT p.id FROM photos p WHERE p.work_id = i.work_id ORDER BY p.position LIMIT 1) AS cover_id
     FROM order_items i JOIN artists a ON a.id = i.artist_id WHERE i.order_id = ?`
  ).bind(order.id).all()).results;
  const hold = await db.prepare("SELECT expires_at FROM holds WHERE order_id = ? AND released_at IS NULL").bind(order.id).first();
  const tax = await orderTax(db, order.id);
  return {
    tax_usd: tax, charged_usd: Math.round((order.total_usd + tax) * 100) / 100,
    id: order.id, number: order.number, status: order.status, test: Boolean(order.test_mode), provider: order.payment_provider || null,
    subtotal_usd: order.subtotal_usd, shipping_usd: order.shipping_usd, total_usd: order.total_usd, currency: order.currency || "USD",
    ship_to: {
      name: order.ship_name, line1: order.ship_line1, line2: order.ship_line2, city: order.ship_city,
      region: order.ship_region_name, postcode: order.ship_postcode, country: order.ship_country, phone: order.ship_phone,
    },
    hold_expires_at: hold ? hold.expires_at : null,
    tracking: order.tracking,
    created_at: order.created_at, paid_at: order.paid_at, shipped_at: order.shipped_at, delivered_at: order.delivered_at,
    items: items.map((i) => ({ work_id: i.work_id, title: i.title, artist: i.artist_name, price_usd: i.price_usd,
      shipping_usd: i.shipping_usd, cover: i.cover_id ? `/media/${i.cover_id}` : null })),
  };
}

// The signed-in custodian's own order, for the /api/orders/:id routes.
// → { m, order } or { error: Response }. Tidies run-out holds first so the status is current.
export async function ownOrder(request, env, id) {
  const m = await currentMember(request, env);
  if (!m) return { error: fail("Not signed in", 401) };
  await releaseExpiredHolds(env.DB);
  const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ? AND member_id = ?").bind(String(id || ""), m.id).first();
  if (!order) return { error: fail("Not found", 404) };
  return { m, order };
}

const usd = (n) => `US$${Number(n).toLocaleString("en-US", { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

// Tax collected with the order's payment (0 when none, or before it is paid).
export async function orderTax(db, orderId) {
  const p = await db.prepare(
    "SELECT detail FROM payments WHERE order_id = ? AND status = 'succeeded' AND detail LIKE '{%' ORDER BY created_at DESC LIMIT 1"
  ).bind(orderId).first();
  try { return Number(JSON.parse(p?.detail || "{}").tax_usd) || 0; } catch { return 0; }
}

async function orderEmailFacts(db, orderId) {
  const order = await db.prepare(
    "SELECT o.*, m.email, m.name AS member_name FROM orders o JOIN members m ON m.id = o.member_id WHERE o.id = ?"
  ).bind(orderId).first();
  const items = (await db.prepare(
    "SELECT i.title, a.name AS artist FROM order_items i JOIN artists a ON a.id = i.artist_id WHERE i.order_id = ?"
  ).bind(orderId).all()).results;
  const works = items.map((i) => `"${i.title}" by ${i.artist}`).join(", ");
  const tax = await orderTax(db, orderId);
  const taxLine = tax > 0
    ? `\nSales tax or VAT ${usd(tax)}, so ${usd(Math.round((order.total_usd + tax) * 100) / 100)} was charged in all.` : "";
  return { order, works, taxLine, test: order.test_mode ? "[Test] " : "" };
}

// Emails the custodian a receipt and tells the curator. Never throws: a failed email must not undo a sale.
export async function notifyPaid(env, orderId) {
  try {
    const { order, works, taxLine, test } = await orderEmailFacts(env.DB, orderId);
    await sendEmail(env, {
      to: order.email,
      subject: `${test}Your SilkRoute order ${order.number}`,
      text: `${order.member_name ? `Dear ${order.member_name},` : "Hello,"}

Thank you. ${works} will soon be in your care.

Order ${order.number}
Total ${usd(order.total_usd)}, including ${usd(order.shipping_usd)} shipping to ${order.ship_country}.${taxLine}

We will write again when it ships, with tracking. You can see your order at https://silkroute.art/account

${SIGN_OFF}`,
    });
    if (env.NOTIFY_EMAIL) {
      await sendEmail(env, {
        to: env.NOTIFY_EMAIL,
        reply_to: order.email,
        subject: `${test}Sold: ${works} (${order.number})`,
        text: `${works} has found its custodian: ${order.member_name || order.email} (${order.email}).
Total ${usd(order.total_usd)} (${usd(order.subtotal_usd)} + ${usd(order.shipping_usd)} shipping to ${order.ship_city}, ${order.ship_country}).${taxLine}
Paid via ${order.payment_provider}${order.payment_ref ? `, reference ${order.payment_ref}` : ""}.

Ship it from https://silkroute.art/admin

${SIGN_OFF}`,
      });
    }
  } catch (e) {
    console.error("order email failed", e);
  }
}

export async function notifyShipped(env, orderId) {
  try {
    const { order, works, test } = await orderEmailFacts(env.DB, orderId);
    const tracking = order.tracking ? `\n\nTracking: ${order.tracking}` : "";
    await sendEmail(env, {
      to: order.email,
      subject: `${test}Your SilkRoute order ${order.number} is on its way`,
      text: `${order.member_name ? `Dear ${order.member_name},` : "Hello,"}

${works} has left us and is on its way to you.${tracking}

${SIGN_OFF}`,
    });
  } catch (e) {
    console.error("shipping email failed", e);
  }
}
