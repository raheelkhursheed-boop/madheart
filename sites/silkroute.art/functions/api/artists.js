// GET /api/artists → { artists: [...] } — published artist profiles, in curator order.
// Open to everyone from the preview stage on; before that, to approved custodians.
import { json, fail } from "../_lib/util.js";
import { currentMember } from "../_lib/auth.js";
import { launchStage, canSeeArtists } from "../_lib/stage.js";
import { publicArtist, ON_GALLERY_SQL } from "../_lib/catalogue.js";

export async function onRequestGet({ request, env }) {
  const m = await currentMember(request, env);
  const stage = await launchStage(env);
  if (!canSeeArtists(stage, m)) return fail(m ? "Artist pages open to you once your place is confirmed." : "Not signed in", m ? 403 : 401);
  const rows = (await env.DB.prepare(
    `SELECT a.*,
       (SELECT COUNT(*) FROM works w WHERE w.artist_id = a.id AND ${ON_GALLERY_SQL}) AS works_count,
       (SELECT p.id FROM photos p JOIN works w ON w.id = p.work_id
          WHERE w.artist_id = a.id AND ${ON_GALLERY_SQL} ORDER BY w.sort, w.published_at DESC, p.position LIMIT 1) AS cover_id
     FROM artists a WHERE a.profile_status = 'published' ORDER BY a.sort, a.name LIMIT 500`
  ).all()).results;
  return json({
    artists: rows.map((a) => ({ ...publicArtist(a), works_count: a.works_count, cover: a.cover_id ? `/media/${a.cover_id}` : null })),
  }, 200, { "cache-control": "private, no-store" });
}
