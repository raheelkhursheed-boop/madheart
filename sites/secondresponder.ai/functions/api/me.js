// Lets a person see or delete their own record with the private link they got at sign-up.
// POST JSON {token, action: "view" | "delete"}. The token travels in the body, never in a URL.

async function sha256(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

const HIDDEN = ["token_hash"];
const clean = (row) => {
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (HIDDEN.includes(k)) continue;
    out[k] = typeof v === "string" && v.startsWith("[") ? JSON.parse(v) : v;
  }
  return out;
};

export async function onRequestPost({ request, env }) {
  let body;
  try { body = await request.json(); } catch { return json({ error: "bad request" }, 400); }
  const token = (body.token || "").toString();
  if (token.length < 20 || token.length > 64) return json({ error: "not found" }, 404);
  if (!env.DB) return json({ error: "unavailable" }, 503);

  const hash = await sha256(token);
  for (const table of ["volunteers", "partners"]) {
    const row = await env.DB.prepare(`SELECT * FROM ${table} WHERE token_hash = ?`).bind(hash).first();
    if (!row) continue;
    const now = new Date().toISOString();
    if (body.action === "delete") {
      await env.DB.batch([
        env.DB.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(row.id),
        env.DB.prepare("INSERT INTO events (at, kind, record_id) VALUES (?, 'record.deleted', ?)").bind(now, row.id),
      ]);
      return json({ deleted: true });
    }
    await env.DB.prepare("INSERT INTO events (at, kind, record_id) VALUES (?, 'record.viewed', ?)").bind(now, row.id).run();
    return json({ type: table === "volunteers" ? "volunteer" : "partner", record: clean(row) });
  }
  return json({ error: "not found" }, 404);
}

export function onRequest() {
  return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
}
