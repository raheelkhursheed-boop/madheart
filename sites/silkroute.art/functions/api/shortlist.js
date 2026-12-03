// The custodian's shortlist (signed in, and allowed to see the gallery).
//   GET                         → { works: [...] } newest first
//   POST   { work_id, note? }   → adds it (or updates the note)
//   DELETE ?work_id=...         → removes it
import { now, json, fail, text } from "../_lib/util.js";
import { currentMember, sameOrigin } from "../_lib/auth.js";
import { launchStage, canSeeGallery } from "../_lib/stage.js";
import { publicWork, WORK_COLUMNS, ON_GALLERY_SQL } from "../_lib/catalogue.js";

const MAX_ITEMS = 200;

async function who(request, env) {
  const m = await currentMember(request, env);
  if (!m) return { error: fail("Not signed in", 401) };
  if (!canSeeGallery(await launchStage(env), m)) return { error: fail("The gallery opens to you once your place is confirmed.", 403) };
  return { m };
}

async function list(env, memberId) {
  const rows = (await env.DB.prepare(
    `SELECT ${WORK_COLUMNS}, s.note AS shortlist_note, s.created_at AS shortlisted_at
     FROM shortlist s JOIN works w ON w.id = s.work_id JOIN artists a ON a.id = w.artist_id
     WHERE s.member_id = ? AND ${ON_GALLERY_SQL} ORDER BY s.created_at DESC`
  ).bind(memberId).all()).results;
  return { works: rows.map((r) => ({ ...publicWork(r), note: r.shortlist_note, shortlisted_at: r.shortlisted_at })) };
}

export async function onRequestGet({ request, env }) {
  const { m, error } = await who(request, env);
  if (error) return error;
  return json(await list(env, m.id));
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return fail("Forbidden", 403);
  const { m, error } = await who(request, env);
  if (error) return error;
  let b;
  try { b = await request.json(); } catch { return fail("Please try again."); }
  const workId = text(b.work_id, 64);
  const work = workId && await env.DB.prepare(`SELECT id FROM works w WHERE w.id = ? AND ${ON_GALLERY_SQL}`).bind(workId).first();
  if (!work) return fail("That work isn't on the gallery.", 404);
  const count = (await env.DB.prepare("SELECT COUNT(*) AS n FROM shortlist WHERE member_id = ?").bind(m.id).first()).n;
  if (count >= MAX_ITEMS) return fail(`Your shortlist holds up to ${MAX_ITEMS} works.`, 409);
  await env.DB.prepare(
    `INSERT INTO shortlist (member_id, work_id, note, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(member_id, work_id) DO UPDATE SET note = excluded.note`
  ).bind(m.id, work.id, text(b.note, 500), now()).run();
  return json(await list(env, m.id));
}

export async function onRequestDelete({ request, env }) {
  if (!sameOrigin(request)) return fail("Forbidden", 403);
  const { m, error } = await who(request, env);
  if (error) return error;
  const workId = new URL(request.url).searchParams.get("work_id") || "";
  await env.DB.prepare("DELETE FROM shortlist WHERE member_id = ? AND work_id = ?").bind(m.id, workId).run();
  return json(await list(env, m.id));
}
