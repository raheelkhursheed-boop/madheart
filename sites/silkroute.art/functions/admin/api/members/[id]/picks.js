// "Selected by Raheel" for one custodian.
// GET → { picks }   POST { work_id, note? } adds or updates   DELETE ?work_id=… removes
import { now, json, fail, text } from "../../../../_lib/util.js";
import { ON_GALLERY_SQL } from "../../../../_lib/catalogue.js";

const MAX_PICKS = 50;

async function list(db, memberId) {
  return (await db.prepare(
    `SELECT c.work_id, c.note, c.created_at, w.title, w.status, a.name AS artist_name
     FROM curator_picks c JOIN works w ON w.id = c.work_id JOIN artists a ON a.id = w.artist_id
     WHERE c.member_id = ? ORDER BY c.created_at DESC`
  ).bind(memberId).all()).results;
}

async function member(env, id) {
  return env.DB.prepare("SELECT id FROM members WHERE id = ?").bind(String(id || "")).first();
}

export async function onRequestGet({ params, env }) {
  const m = await member(env, params.id);
  if (!m) return fail("No such account.", 404);
  return json({ picks: await list(env.DB, m.id) });
}

export async function onRequestPost({ params, request, env }) {
  const m = await member(env, params.id);
  if (!m) return fail("No such account.", 404);
  let b;
  try { b = await request.json(); } catch { return fail("Bad request"); }
  const work = await env.DB.prepare(`SELECT w.id FROM works w WHERE w.id = ? AND ${ON_GALLERY_SQL}`).bind(text(b.work_id, 64) || "").first();
  if (!work) return fail("Only works on the gallery can be picked.", 404);
  const n = (await env.DB.prepare("SELECT COUNT(*) AS n FROM curator_picks WHERE member_id = ?").bind(m.id).first()).n;
  const exists = await env.DB.prepare("SELECT 1 AS y FROM curator_picks WHERE member_id = ? AND work_id = ?").bind(m.id, work.id).first();
  if (!exists && n >= MAX_PICKS) return fail(`Up to ${MAX_PICKS} picks per custodian.`, 409);
  await env.DB.prepare(
    `INSERT INTO curator_picks (member_id, work_id, note, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(member_id, work_id) DO UPDATE SET note = excluded.note`
  ).bind(m.id, work.id, text(b.note, 200), now()).run();
  return json({ picks: await list(env.DB, m.id) });
}

export async function onRequestDelete({ params, request, env }) {
  const m = await member(env, params.id);
  if (!m) return fail("No such account.", 404);
  const workId = new URL(request.url).searchParams.get("work_id") || "";
  await env.DB.prepare("DELETE FROM curator_picks WHERE member_id = ? AND work_id = ?").bind(m.id, workId).run();
  return json({ picks: await list(env.DB, m.id) });
}
