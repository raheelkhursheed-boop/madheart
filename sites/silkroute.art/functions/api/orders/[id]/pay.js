// POST /api/orders/:id/pay — pays a pending order.
// With the built-in test provider (previews only) the order is confirmed at once. Otherwise the answer is
// { redirect_url } to the provider's hosted checkout (Stripe, in test mode on previews), and the
// provider's webhook confirms the payment.
import { json, fail } from "../../../_lib/util.js";
import { sameOrigin } from "../../../_lib/auth.js";
import { launchStage } from "../../../_lib/stage.js";
import { markPaid, orderView, ownOrder, notifyPaid } from "../../../_lib/checkout.js";
import { paymentProvider } from "../../../_lib/payments.js";

export async function onRequestPost({ params, request, env, waitUntil }) {
  if (!sameOrigin(request)) return fail("Forbidden", 403);
  const { m, order, error } = await ownOrder(request, env, params.id);
  if (error) return error;
  if (order.status !== "pending_payment") {
    return fail(order.status === "expired" ? "The 30-minute hold ran out. Please start again." : `This order is ${order.status.replace("_", " ")}.`, 409);
  }
  const provider = paymentProvider(env, await launchStage(env));
  // A test order is paid only in test mode, and a real order only with live payments.
  if (order.test_mode && (!provider || !provider.test)) return fail("This was a test order and can't be paid. Please start again.", 409);
  if (!order.test_mode && (!provider || provider.test)) return fail("Payments aren't switched on yet. Please try again soon.", 503);

  if (!provider.start) {
    const res = await markPaid(env, order, { provider: "test", ref: `test_${order.id}`, amount: order.total_usd, test: true, actor: m.email });
    if (res.ok && !res.duplicate) waitUntil(notifyPaid(env, order.id));
    const fresh = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(order.id).first();
    return json({ order: await orderView(env.DB, fresh) });
  }
  try {
    return json(await provider.start(env, order, request, m));
  } catch (e) {
    console.error("payment start failed", e);
    return fail("We couldn't open the payment page just now. Please try again in a minute.", 502);
  }
}
