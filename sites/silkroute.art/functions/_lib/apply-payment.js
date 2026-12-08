// Applies a payment the provider vouched for, whether it came by webhook or from asking the provider
// directly when the custodian returns from its checkout page. Whichever arrives first records it; the
// other finds it already recorded (payments are unique per provider reference).
// A payment counts only if it is in US dollars, for the order's exact total before tax, and in the same mode
// as the order (Stripe test payments confirm only test orders, live payments only real ones).
// A payment whose shipping or billing address is in a restricted place (Stripe's terms; _lib/restricted.js)
// is refunded at once and its order cancelled, whatever else is true of it.
// Anything that needs a person (a late payment, a mismatch) is logged and emailed to the curator.
import { logEvent, newId, now } from "./util.js";
import { markPaid, notifyPaid, cancelOrder } from "./checkout.js";
import { sendEmail, SIGN_OFF } from "./email.js";
import { LIVE_PROVIDERS } from "./payments.js";
import { restrictedAddress, RESTRICTED_PLACES } from "./restricted.js";

// event: { order_id, ref, amount_usd, tax_usd?, currency, status, test, ship_to?, bill_to? } from the provider.
// → { applied: boolean }. Never throws on a payment that can't be applied; it reports it instead.
export async function applyPayment(env, name, event, waitUntil, actor = `webhook:${name}`) {
  const later = (p) => (waitUntil ? waitUntil(p) : p);
  const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(String(event.order_id || "")).first();
  if (!order) {
    await logEvent(env.DB, null, "payment:unknown-order", { provider: name, ref: event.ref, order_id: event.order_id }, actor);
    await later(tellCurator(env, `Payment for an unknown order (${event.ref})`,
      `A ${name} payment (${event.ref}, US$${event.amount_usd}) names order "${event.order_id || "none"}", which isn't in the shop. Refund it from the ${name} dashboard if it is real.`));
    return { applied: false };
  }
  const where = [["shipping", event.ship_to], ["billing", event.bill_to]]
    .map(([kind, a]) => [kind, restrictedAddress(a)]).find(([, r]) => r);
  if (where) return refuseRestricted(env, name, event, order, where, later, actor);

  const problem =
    event.currency !== "usd" ? `it was in ${String(event.currency).toUpperCase()}, not US dollars` :
    Math.round(event.amount_usd * 100) !== Math.round(order.total_usd * 100) ? `it was US$${event.amount_usd}, but the order total is US$${order.total_usd}` :
    Boolean(order.test_mode) !== Boolean(event.test) ? (event.test ? "it was a test payment for a real order" : "it was a real payment for a test order") :
    null;
  if (problem) {
    const seen = await env.DB.prepare(
      "SELECT 1 AS y FROM events WHERE action = 'payment:mismatch' AND json_extract(detail, '$.ref') = ? AND json_extract(detail, '$.problem') = ?"
    ).bind(String(event.ref), problem).first();
    if (seen) return { applied: false }; // already reported (webhook retries, or the page asking again)
    await logEvent(env.DB, null, "payment:mismatch", { order: order.number, provider: name, ref: event.ref, problem }, actor);
    await later(tellCurator(env, `Payment not applied to ${order.number}`,
      `${name} payment ${event.ref} was not applied to order ${order.number}: ${problem}. Check it in the ${name} dashboard and refund it if needed.`));
    return { applied: false };
  }

  const res = await markPaid(env, order, {
    provider: name, ref: event.ref, amount: event.amount_usd, test: event.test, actor,
    tax: Number(event.tax_usd) || 0, ship_to: event.ship_to || null,
  });
  if (res.ok && !res.duplicate) await later(notifyPaid(env, order.id));
  if (res.late) {
    await later(tellCurator(env, `Refund needed: late payment for ${order.number}`,
      `${name} payment ${event.ref} (US$${event.amount_usd}) arrived after order ${order.number} was ${order.status}, so the work was not sold to this custodian. Refund it from the ${name} dashboard.`));
  }
  return { applied: Boolean(res.ok) };
}

// A paid order from a restricted place: refund it in full, cancel the order, put the work back on sale,
// and tell the custodian and the curator. Safe to repeat: a refunded payment is recorded once, and the
// refund itself carries an idempotency key.
async function refuseRestricted(env, name, event, order, [kind, r], later, actor) {
  const db = env.DB;
  const seen = await db.prepare("SELECT status FROM payments WHERE provider = ? AND provider_ref = ?").bind(name, String(event.ref)).first();
  if (seen) return { applied: false };
  const detail = { order: order.number, provider: name, ref: event.ref, address: kind, country: r.code, why: r.why };
  let refundId = null;
  try {
    refundId = await LIVE_PROVIDERS[name].refund(env, event.ref, `restricted ${kind} address`);
  } catch (e) {
    console.error("restricted refund failed", e);
    const told = await db.prepare(
      "SELECT 1 AS y FROM events WHERE action = 'payment:restricted-refund-failed' AND json_extract(detail, '$.ref') = ?"
    ).bind(String(event.ref)).first();
    if (!told) {
      await logEvent(db, null, "payment:restricted-refund-failed", { ...detail, error: String(e?.message || e) }, actor);
      await later(tellCurator(env, `Refund this payment now: ${order.number} (restricted ${kind} address)`,
        `${name} payment ${event.ref} (US$${event.amount_usd}) for order ${order.number} has a ${kind} address in a place SilkRoute can't sell to (${r.code}). The automatic refund failed: refund it in full from the ${name} dashboard today. The order has not been marked paid.`));
    }
    return { applied: false };
  }
  const t = now();
  try {
    await db.prepare(
      `INSERT INTO payments (id, order_id, provider, provider_ref, amount_usd, status, test_mode, detail, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'refunded', ?, ?, ?, ?)`
    ).bind(newId("pay"), order.id, name, String(event.ref), event.amount_usd, event.test ? 1 : 0,
      JSON.stringify({ restricted: kind, country: r.code, refund: refundId }), t, t).run();
  } catch (e) {
    if (/UNIQUE/i.test(String(e?.message))) return { applied: false }; // the webhook and the page at once
    throw e;
  }
  if (order.status === "pending_payment") await cancelOrder(env, order, "restricted", actor, "refunded");
  await logEvent(db, null, "payment:restricted", { ...detail, refund: refundId }, actor);
  const member = await db.prepare("SELECT email, name FROM members WHERE id = ?").bind(order.member_id).first();
  const test = order.test_mode ? "[Test] " : "";
  if (member?.email) {
    await later(sendEmail(env, {
      to: member.email,
      subject: `${test}Your SilkRoute order ${order.number} has been refunded`,
      text: `${member.name ? `Dear ${member.name},` : "Hello,"}

We're sorry: we couldn't complete order ${order.number}, and your payment has been refunded in full. It usually reaches your account within 5 to 10 days.

Under our payment provider's terms, SilkRoute can't accept orders from ${RESTRICTED_PLACES}. The ${kind} address given on the payment page is in one of these places.

${SIGN_OFF}`,
    }).catch((e) => console.error("refund email failed", e)));
  }
  await later(tellCurator(env, `Refunded: ${order.number} (restricted ${kind} address)`,
    `${name} payment ${event.ref} (US$${event.amount_usd}) for order ${order.number} had a ${kind} address in a restricted place (${r.code}). It was refunded automatically (${refundId}), the order was cancelled and the work is back on sale. Nothing to do.`));
  return { applied: false, refunded: true };
}

// Never throws: the answer must not depend on email.
async function tellCurator(env, subject, text) {
  if (!env.NOTIFY_EMAIL) return;
  try {
    await sendEmail(env, { to: env.NOTIFY_EMAIL, subject: `[SilkRoute payments] ${subject}`, text });
  } catch (e) {
    console.error("curator email failed", e);
  }
}
