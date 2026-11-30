// POST /api/orders/:id/cancel — the custodian lets go of a pending order; the work goes back on sale.
import { json, fail } from "../../../_lib/util.js";
import { sameOrigin } from "../../../_lib/auth.js";
import { cancelOrder, orderView } from "../../../_lib/checkout.js";
import { ownOrder } from "../_order.js";

export async function onRequestPost({ params, request, env }) {
  if (!sameOrigin(request)) return fail("Forbidden", 403);
  const { m, order, error } = await ownOrder(request, env, params.id);
  if (error) return error;
  const res = await cancelOrder(env, order, "cancelled", m.email);
  if (res.error) return fail(res.error, res.status);
  const fresh = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(order.id).first();
  return json({ order: await orderView(env.DB, fresh) });
}
