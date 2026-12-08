// POST /admin/api/status  JSON {type: "partners"|"volunteers", id, status}
// Moves a sign-up through review. Logged as "admin.status:<status>" against the record id, nothing else.

const STATUSES = {
  partners: ["new", "in-conversation", "vetted", "active", "inactive"],
  volunteers: ["new", "contacted", "verified", "standby", "inactive"],
};

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

export async function onRequestPost({ request, env }) {
  // Same-origin JSON only, so another site can't drive this with the admin's Access cookie.
  const origin = request.headers.get("Origin");
  if (origin !== new URL(request.url).origin) return json({ error: "forbidden" }, 403);
  if (!(request.headers.get("Content-Type") || "").startsWith("application/json")) return json({ error: "bad request" }, 400);

  let body;
  try { body = await request.json(); } catch { return json({ error: "bad request" }, 400); }
  const table = Object.hasOwn(STATUSES, body.type) ? body.type : null;
  const id = (body.id || "").toString();
  if (!table || !/^[0-9a-f-]{36}$/.test(id) || !STATUSES[table].includes(body.status)) return json({ error: "bad request" }, 400);
  if (!env.DB) return json({ error: "unavailable" }, 503);

  const [upd] = await env.DB.batch([
    env.DB.prepare(`UPDATE ${table} SET status = ? WHERE id = ?`).bind(body.status, id),
    env.DB.prepare("INSERT INTO events (at, kind, record_id) SELECT ?, ?, id FROM " + table + " WHERE id = ?")
      .bind(new Date().toISOString(), `admin.status:${body.status}`, id),
  ]);
  if (!upd.meta.changes) return json({ error: "not found" }, 404);
  return json({ ok: true, status: body.status });
}

export function onRequest() {
  return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
}
