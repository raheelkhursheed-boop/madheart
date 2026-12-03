// POST /api/webhooks/:provider — payment confirmations from the payment provider (Stripe).
// The provider's webhook() checks the signature; anything it doesn't vouch for is refused.
// What counts as a valid payment is decided in _lib/apply-payment.js, shared with the check the
// work page makes when the custodian returns from the provider's page.
import { json, fail } from "../../_lib/util.js";
import { webhookProvider } from "../../_lib/payments.js";
import { applyPayment } from "../../_lib/apply-payment.js";

export async function onRequestPost({ params, request, env, waitUntil }) {
  const name = String(params.provider || "");
  const impl = webhookProvider(env, name);
  if (!impl) return fail("Not found", 404);
  const event = await impl.webhook(env, request);
  if (!event) return fail("Bad signature", 400);
  if (event.ignore || event.status !== "succeeded") return json({ ok: true });
  // The answer is 200 even when the payment isn't applied, so the provider stops retrying.
  await applyPayment(env, name, event, waitUntil);
  return json({ ok: true });
}
