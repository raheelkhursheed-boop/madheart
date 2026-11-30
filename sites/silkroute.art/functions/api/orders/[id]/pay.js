// POST /api/orders/:id/pay — pays a pending order.
// Test orders (private stage) are confirmed at once. Live orders get { redirect_url } to the provider's
// hosted checkout; the provider's webhook then confirms the payment.
import { json, fail } from "../../../_lib/util.js";
import { sameOrigin } from "../../../_lib/auth.js";
import { launchStage } from "../../../_lib/stage.js";
import { markPaid, orderView } from "../../../_lib/checkout.js";
import { paymentProvider } from "../../../_lib/payments.js";
import { ownOrder } from "../_order.js";

export async function onRequestPost({ params, request, env }) {
  if (!sameOrigin(request)) return fail("Forbidden", 403);
  const { m, order, error } = await ownOrder(request, env, params.id);
  if (error) return error;
  if (order.status !== "pending_payment") {
    return fail(order.status === "expired" ? "The 30-minute hold ran out. Please start again." : `This order is ${order.status.replace("_", " ")}.`, 409);
  }
  if (order.test_mode) {
    await markPaid(env, order, { provider: "test", ref: `test_${order.id}`, amount: order.total_usd, test: true, actor: m.email });
    const fresh = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(order.id).first();
    return json({ order: await orderView(env.DB, fresh) });
  }
  const provider = paymentProvider(env, await launchStage(env));
  if (!provider || provider.test) return fail("Payments aren't switched on yet. Please try again soon.", 503);
  const { redirect_url } = await provider.start(env, order, request);
  return json({ redirect_url });
}
