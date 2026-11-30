// GET /admin/api/artists → { artists } — every artist, with work counts by status.
import { json } from "../../_lib/util.js";

export async function onRequestGet({ env }) {
  const artists = (await env.DB.prepare(
    `SELECT a.id, a.name, a.email, a.city, a.country, a.slug, a.profile_status, a.sort, a.created_at,
       (SELECT COUNT(*) FROM works w WHERE w.artist_id = a.id) AS works,
       (SELECT COUNT(*) FROM works w WHERE w.artist_id = a.id AND w.status = 'published') AS on_gallery
     FROM artists a ORDER BY a.sort, a.created_at DESC LIMIT 1000`
  ).all()).results;
  return json({ artists });
}
