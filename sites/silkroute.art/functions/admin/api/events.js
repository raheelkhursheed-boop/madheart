// The activity log. GET /admin/api/events?work_id=&action=&before=<id>&limit= → { events, next }
// Newest first; pass `next` back as `before` for the page after.
import { int, json, text } from "../../_lib/util.js";

export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  const where = [];
  const args = [];
  const workId = text(q.get("work_id"), 64);
  if (workId) { where.push("work_id = ?"); args.push(workId); }
  const action = text(q.get("action"), 64);
  if (action) { where.push("action LIKE ? ESCAPE '\\'"); args.push(action.replace(/[%_\\]/g, "\\$&") + "%"); }
  const before = int(q.get("before"), 1, Number.MAX_SAFE_INTEGER);
  if (before) { where.push("id < ?"); args.push(before); }
  const limit = int(q.get("limit"), 1, 200) ?? 100;
  const rows = (await env.DB.prepare(
    `SELECT id, work_id, action, detail, actor, at FROM events ${where.length ? "WHERE " + where.join(" AND ") : ""}
     ORDER BY id DESC LIMIT ?`
  ).bind(...args, limit).all()).results;
  const events = rows.map((e) => {
    let detail = null;
    try { detail = e.detail ? JSON.parse(e.detail) : null; } catch { detail = e.detail; }
    return { ...e, detail };
  });
  return json({ events, next: rows.length === limit ? rows.at(-1).id : null });
}
