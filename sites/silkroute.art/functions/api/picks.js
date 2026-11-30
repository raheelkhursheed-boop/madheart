// GET /api/picks → { works } — "Selected by Raheel": works the curator chose for this custodian,
// each with its one-line reason. Works no longer on the gallery drop out on their own.
import { json, fail } from "../_lib/util.js";
import { currentMember } from "../_lib/auth.js";
import { launchStage, canSeeGallery } from "../_lib/stage.js";
import { publicWork, WORK_COLUMNS, ON_GALLERY_SQL } from "../_lib/catalogue.js";

export async function onRequestGet({ request, env }) {
  const m = await currentMember(request, env);
  if (!m) return fail("Not signed in", 401);
  if (!canSeeGallery(await launchStage(env), m)) return fail("The gallery opens to you once your place is confirmed.", 403);
  const rows = (await env.DB.prepare(
    `SELECT ${WORK_COLUMNS}, c.note AS pick_note FROM curator_picks c
     JOIN works w ON w.id = c.work_id JOIN artists a ON a.id = w.artist_id
     WHERE c.member_id = ? AND ${ON_GALLERY_SQL} ORDER BY c.created_at DESC LIMIT 50`
  ).bind(m.id).all()).results;
  return json({ works: rows.map((r) => ({ ...publicWork(r), reason: r.pick_note })) }, 200, { "cache-control": "private, no-store" });
}
