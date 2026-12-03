// POST /api/webhooks/:provider — payment confirmations from the payment provider (Stripe).
// The provider's webhook() checks the signature; anything it doesn't vouch for is refused.
// A payment counts only if it is in US dollars, for the order's exact total before tax, and in the same mode
// as the order (Stripe test payments confirm only test orders, live payments only real ones).
// Anything that needs a person (a late payment, a mismatch) is logged and emailed to the curator.
import { json, fail, logEvent } from "../../_lib/util.js";
import { markPaid, notifyPaid } from "../../_lib/checkout.js";
import { sendEmail } from "../../_lib/email.js";
import { webhookProvider } from "../../_lib/payments.js";

export async function onRequestPost({ params, request, env, waitUntil }) {
  const name = String(params.provider || "");
  const impl = webhookProvider(env, name);
  if (!impl) return fail("Not found", 404);
  const event = await impl.webhook(env, request);
  if (!event) return fail("Bad signature", 400);
  if (event.ignore || event.status !== "succeeded") return json({ ok: true });

  // From here on the answer is 200 even when we don't apply the payment, so the provider stops retrying.
  const actor = `webhook:${name}`;
  const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(String(event.order_id || "")).first();
  if (!order) {
    await logEvent(env.DB, null, "payment:unknown-order", { provider: name, ref: event.ref, order_id: event.order_id }, actor);
    waitUntil(tellCurator(env, `Payment for an unknown order (${event.ref})`,
      `A ${name} payment (${event.ref}, US$${event.amount_usd}) names order "${event.order_id || "none"}", which isn't in the shop. Refund it from the ${name} dashboard if it is real.`));
    return json({ ok: true });
  }
  const problem =
    event.currency !== "usd" ? `it was in ${event.currency.toUpperCase()}, not US dollars` :
    Math.round(event.amount_usd * 100) !== Math.round(order.total_usd * 100) ? `it was US$${event.amount_usd}, but the order total is US$${order.total_usd}` :
    Boolean(order.test_mode) !== Boolean(event.test) ? (event.test ? "it was a test payment for a real order" : "it was a real payment for a test order") :
    null;
  if (problem) {
    await logEvent(env.DB, null, "payment:mismatch", { order: order.number, provider: name, ref: event.ref, problem }, actor);
    waitUntil(tellCurator(env, `Payment not applied to ${order.number}`,
      `${name} payment ${event.ref} was not applied to order ${order.number}: ${problem}. Check it in the ${name} dashboard and refund it if needed.`));
    return json({ ok: true });
  }

  const res = await markPaid(env, order, {
    provider: name, ref: event.ref, amount: event.amount_usd, test: event.test, actor,
    tax: Number(event.tax_usd) || 0, ship_to: event.ship_to || null,
  });
  if (res.ok && !res.duplicate) waitUntil(notifyPaid(env, order.id));
  if (res.late) {
    waitUntil(tellCurator(env, `Refund needed: late payment for ${order.number}`,
      `${name} payment ${event.ref} (US$${event.amount_usd}) arrived after order ${order.number} was ${order.status}, so the work was not sold to this custodian. Refund it from the ${name} dashboard.`));
  }
  return json({ ok: true });
}

// Never throws: the webhook's answer must not depend on email.
async function tellCurator(env, subject, text) {
  if (!env.NOTIFY_EMAIL) return;
  try {
    await sendEmail(env, { to: env.NOTIFY_EMAIL, subject: `[SilkRoute payments] ${subject}`, text });
  } catch (e) {
    console.error("curator email failed", e);
  }
}
