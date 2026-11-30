// GET /api/orders/:id → { order }
import { json } from "../../_lib/util.js";
import { orderView } from "../../_lib/checkout.js";
import { ownOrder } from "./_order.js";

export async function onRequestGet({ params, request, env }) {
  const { order, error } = await ownOrder(request, env, params.id);
  if (error) return error;
  return json({ order: await orderView(env.DB, order) });
}
