// GET /admin/api/orders?status=paid → { orders, counts } — every order, newest first, with its works.
import { json } from "../../_lib/util.js";
import { releaseExpiredHolds } from "../../_lib/checkout.js";

const STATUSES = ["pending_payment", "paid", "shipped", "delivered", "cancelled", "expired", "refunded"];

export async function onRequestGet({ request, env }) {
  await releaseExpiredHolds(env.DB);
  const status = new URL(request.url).searchParams.get("status");
  const filter = STATUSES.includes(status) ? "WHERE o.status = ?" : "";
  const stmt = env.DB.prepare(
    `SELECT o.id, o.number, o.status, o.total_usd, o.ship_region, o.ship_country, o.test_mode, o.created_at, o.paid_at,
       m.email AS member_email, m.name AS member_name,
       (SELECT group_concat(i.title, ' · ') FROM order_items i WHERE i.order_id = o.id) AS works
     FROM orders o JOIN members m ON m.id = o.member_id ${filter} ORDER BY o.created_at DESC LIMIT 500`
  );
  const orders = (await (filter ? stmt.bind(status) : stmt).all()).results;
  const counts = (await env.DB.prepare("SELECT status, COUNT(*) AS n FROM orders GROUP BY status").all()).results;
  return json({ orders, counts });
}
