// Loads the signed-in custodian's own order for the /api/orders/:id routes. Not a route itself.
import { fail } from "../../_lib/util.js";
import { currentMember } from "../../_lib/auth.js";
import { releaseExpiredHolds } from "../../_lib/checkout.js";

export async function ownOrder(request, env, id) {
  const m = await currentMember(request, env);
  if (!m) return { error: fail("Not signed in", 401) };
  await releaseExpiredHolds(env.DB);
  const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ? AND member_id = ?").bind(String(id || ""), m.id).first();
  if (!order) return { error: fail("Not found", 404) };
  return { m, order };
}
