// GET /api/orders/:id → { order }
// While an order waits for payment on the provider's page, this also asks the provider whether it has been
// paid, so the custodian sees "Paid" as soon as they return, even before (or without) the webhook.
import { json } from "../../_lib/util.js";
import { orderView, ownOrder } from "../../_lib/checkout.js";
import { webhookProvider } from "../../_lib/payments.js";
import { applyPayment } from "../../_lib/apply-payment.js";

export async function onRequestGet({ params, request, env, waitUntil }) {
  let { order, error } = await ownOrder(request, env, params.id);
  if (error) return error;
  const impl = order.status === "pending_payment" && order.payment_provider ? webhookProvider(env, order.payment_provider) : null;
  if (impl?.confirm) {
    const payment = await impl.confirm(env, order).catch((e) => { console.error("payment check failed", e); return null; });
    if (payment && String(payment.order_id) === order.id) {
      await applyPayment(env, impl.name, payment, waitUntil, `return:${impl.name}`);
      order = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(order.id).first();
    }
  }
  return json({ order: await orderView(env.DB, order) });
}
