// POST /api/webhooks/:provider — payment confirmations from Stripe or Razorpay, once one is added.
// The provider's webhook() checks the signature; anything it doesn't vouch for is refused.
import { json, fail } from "../../_lib/util.js";
import { markPaid, notifyPaid } from "../../_lib/checkout.js";
import { LIVE_PROVIDERS } from "../../_lib/payments.js";

export async function onRequestPost({ params, request, env, waitUntil }) {
  const name = String(params.provider || "");
  const impl = Object.prototype.hasOwnProperty.call(LIVE_PROVIDERS, name) ? LIVE_PROVIDERS[name] : null;
  if (!impl || env.PAYMENT_PROVIDER !== name) return fail("Not found", 404);
  const event = await impl.webhook(env, request);
  if (!event) return fail("Bad signature", 400);
  if (event.status !== "succeeded") return json({ ok: true });
  const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(event.order_id).first();
  if (!order) return fail("Unknown order", 404);
  const res = await markPaid(env, order, { provider: name, ref: event.ref, amount: event.amount_usd, test: false, actor: `webhook:${name}` });
  if (res.ok && !res.duplicate) waitUntil(notifyPaid(env, order.id));
  return json({ ok: true });
}
