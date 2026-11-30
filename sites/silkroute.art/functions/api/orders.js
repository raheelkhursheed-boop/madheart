// GET /api/orders → { orders } — the signed-in custodian's orders, newest first.
import { json, fail } from "../_lib/util.js";
import { currentMember } from "../_lib/auth.js";
import { releaseExpiredHolds, orderView } from "../_lib/checkout.js";

export async function onRequestGet({ request, env }) {
  const m = await currentMember(request, env);
  if (!m) return fail("Not signed in", 401);
  await releaseExpiredHolds(env.DB);
  const rows = (await env.DB.prepare("SELECT * FROM orders WHERE member_id = ? ORDER BY created_at DESC LIMIT 100").bind(m.id).all()).results;
  const orders = [];
  for (const o of rows) orders.push(await orderView(env.DB, o));
  return json({ orders });
}
