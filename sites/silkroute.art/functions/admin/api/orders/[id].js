// One order, for the admin desk. GET → { order, items, payments, member }
// POST { action, ... }:
//   mark_paid { reference? }  money received outside the site (bank transfer)
//   cancel                    unpaid order; the work goes back on sale
//   ship { tracking? }        paid → shipped
//   deliver                   shipped → delivered
//   refund { note? }          paid/shipped/delivered → refunded; the work leaves the gallery (back to approved)
//   note { admin_note }
import { now, json, fail, text, logEvent } from "../../../_lib/util.js";
import { markPaid, cancelOrder, releaseExpiredHolds, notifyPaid, notifyShipped } from "../../../_lib/checkout.js";

async function load(db, id) {
  const order = await db.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first();
  if (!order) return null;
  const items = (await db.prepare("SELECT * FROM order_items WHERE order_id = ?").bind(id).all()).results;
  const payments = (await db.prepare("SELECT * FROM payments WHERE order_id = ? ORDER BY created_at").bind(id).all()).results;
  const member = await db.prepare("SELECT id, email, name, country, status FROM members WHERE id = ?").bind(order.member_id).first();
  return { order, items, payments, member };
}

export async function onRequestGet({ params, env }) {
  await releaseExpiredHolds(env.DB);
  const data = await load(env.DB, String(params.id));
  return data ? json(data) : fail("Not found", 404);
}

const WORK_STATUS = { shipped: "shipped", delivered: "delivered", refunded: "approved" };

export async function onRequestPost({ params, request, env, data: ctx, waitUntil }) {
  const db = env.DB;
  const id = String(params.id);
  await releaseExpiredHolds(db);
  const order = await db.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first();
  if (!order) return fail("Not found", 404);
  let b;
  try { b = await request.json(); } catch { return fail("Bad request"); }
  const actor = ctx.user?.email;
  const t = now();

  const move = async (from, to, extra = "", args = []) => {
    if (!from.includes(order.status)) return fail(`Can't do that to an order that is ${order.status.replace("_", " ")}.`, 409);
    const items = (await db.prepare("SELECT work_id FROM order_items WHERE order_id = ?").bind(id).all()).results;
    await db.batch([
      db.prepare(`UPDATE orders SET status = ?, updated_at = ?${extra} WHERE id = ?`).bind(to, t, ...args, id),
      ...items.map((i) => db.prepare("UPDATE works SET status = ?, updated_at = ? WHERE id = ?").bind(WORK_STATUS[to], t, i.work_id)),
    ]);
    for (const i of items) await logEvent(db, i.work_id, `order:${to}`, { order: order.number }, actor);
    return null;
  };

  let err = null;
  switch (b.action) {
    case "mark_paid": {
      if (order.status !== "pending_payment") return fail(`This order is already ${order.status.replace("_", " ")}.`, 409);
      const res = await markPaid(env, order, { provider: "manual", ref: text(b.reference, 120), amount: order.total_usd, test: Boolean(order.test_mode), actor });
      if (res.ok && !res.duplicate) waitUntil(notifyPaid(env, order.id));
      break;
    }
    case "cancel": {
      const res = await cancelOrder(env, order, "admin", actor);
      if (res.error) return fail(res.error, res.status);
      break;
    }
    case "ship":
      err = await move(["paid"], "shipped", ", shipped_at = ?, tracking = ?", [t, text(b.tracking, 200)]);
      if (!err && b.notify !== false) waitUntil(notifyShipped(env, id));
      break;
    case "deliver":
      err = await move(["shipped"], "delivered", ", delivered_at = ?", [t]);
      break;
    case "refund":
      err = await move(["paid", "shipped", "delivered"], "refunded", ", admin_note = COALESCE(?, admin_note)", [text(b.note, 2000)]);
      break;
    case "note":
      await db.prepare("UPDATE orders SET admin_note = ?, updated_at = ? WHERE id = ?").bind(text(b.admin_note, 2000), t, id).run();
      break;
    default:
      return fail("Unknown action");
  }
  if (err) return err;
  return json(await load(db, id));
}
