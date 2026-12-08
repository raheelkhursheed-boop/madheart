// GET /admin/api/signups?type=partners|volunteers
// Returns sign-ups for review (newest first). Each view is logged to events without personal data:
// kind "admin.viewed", record_id = the list that was opened. The admin's identity is not stored.

const TABLES = { partners: "partners", volunteers: "volunteers" };
const HIDDEN = ["token_hash"];
const JSON_FIELDS = ["skills", "countries", "offers", "certifications", "resources", "registrations", "states", "phases", "hazards"];
const LIMIT = 1000;

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

const clean = (row) => {
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (HIDDEN.includes(k)) continue;
    if (JSON_FIELDS.includes(k) && typeof v === "string") { try { out[k] = JSON.parse(v); } catch { out[k] = [v]; } continue; }
    out[k] = v;
  }
  return out;
};

export async function onRequestGet({ request, env }) {
  const type = new URL(request.url).searchParams.get("type") || "partners";
  const table = TABLES[type];
  if (!table) return json({ error: "unknown type" }, 400);
  if (!env.DB) return json({ error: "unavailable" }, 503);

  const [rows, counts] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM ${table} ORDER BY created_at DESC LIMIT ${LIMIT}`),
    env.DB.prepare("SELECT (SELECT COUNT(*) FROM partners) AS partners, (SELECT COUNT(*) FROM volunteers) AS volunteers"),
    env.DB.prepare("INSERT INTO events (at, kind, record_id) VALUES (?, 'admin.viewed', ?)").bind(new Date().toISOString(), table),
  ]);
  return json({ type, records: rows.results.map(clean), counts: counts.results[0], limit: LIMIT });
}

export function onRequest() {
  return new Response("Method not allowed", { status: 405, headers: { Allow: "GET" } });
}
