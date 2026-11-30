// GET /api/artists/:slug → { artist, works, prices_shown }
// Works always show; prices and availability only to visitors who may see the gallery.
import { json, fail } from "../../_lib/util.js";
import { currentMember } from "../../_lib/auth.js";
import { releaseExpiredHolds } from "../../_lib/checkout.js";
import { launchStage, canSeeArtists, canSeeGallery } from "../../_lib/stage.js";
import { publicArtist, publicWork, WORK_COLUMNS, ON_GALLERY_SQL } from "../../_lib/catalogue.js";

export async function onRequestGet({ params, request, env }) {
  const slug = String(params.slug || "").toLowerCase();
  const m = await currentMember(request, env);
  const stage = await launchStage(env);
  await releaseExpiredHolds(env.DB);
  if (!canSeeArtists(stage, m)) return fail(m ? "Artist pages open to you once your place is confirmed." : "Not signed in", m ? 403 : 401);
  const artist = await env.DB.prepare("SELECT * FROM artists WHERE slug = ? AND profile_status = 'published'").bind(slug).first();
  if (!artist) return fail("Not found", 404);
  const prices = canSeeGallery(stage, m);
  const works = (await env.DB.prepare(
    `SELECT ${WORK_COLUMNS} FROM works w JOIN artists a ON a.id = w.artist_id
     WHERE w.artist_id = ? AND ${ON_GALLERY_SQL} ORDER BY w.sort, w.published_at DESC LIMIT 200`
  ).bind(artist.id).all()).results;
  return json({ artist: publicArtist(artist), works: works.map((w) => publicWork(w, prices)), prices_shown: prices },
    200, { "cache-control": "private, no-store" });
}
