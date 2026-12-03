// Applies a payment the provider vouched for, whether it came by webhook or from asking the provider
// directly when the custodian returns from its checkout page. Whichever arrives first records it; the
// other finds it already recorded (payments are unique per provider reference).
// A payment counts only if it is in US dollars, for the order's exact total before tax, and in the same mode
// as the order (Stripe test payments confirm only test orders, live payments only real ones).
// Anything that needs a person (a late payment, a mismatch) is logged and emailed to the curator.
import { logEvent } from "./util.js";
import { markPaid, notifyPaid } from "./checkout.js";
import { sendEmail } from "./email.js";

// event: { order_id, ref, amount_usd, tax_usd?, currency, status, test, ship_to? } from the provider.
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

// Never throws: the answer must not depend on email.
async function tellCurator(env, subject, text) {
  if (!env.NOTIFY_EMAIL) return;
  try {
    await sendEmail(env, { to: env.NOTIFY_EMAIL, subject: `[SilkRoute payments] ${subject}`, text });
  } catch (e) {
    console.error("curator email failed", e);
  }
}
