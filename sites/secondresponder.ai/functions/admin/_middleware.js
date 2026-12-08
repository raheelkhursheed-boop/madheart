// Every request under /admin (the page, its script and its API) must carry a valid Cloudflare Access token.
import { verifyAdmin } from "../_access.js";

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

export async function onRequest(context) {
  const admin = await verifyAdmin(context.request, context.env);
  if (!admin) return new Response("Not authorised.", { status: 403, headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8" } });
  context.data.admin = admin;
  const res = await context.next();
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(NO_STORE)) out.headers.set(k, v);
  return out;
}
