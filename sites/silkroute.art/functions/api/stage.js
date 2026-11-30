// GET /api/stage → { stage, gallery, artists, buy, signed_in }
// Tells the pages what the current visitor may see, so they can show the right doors.
import { json } from "../_lib/util.js";
import { currentMember } from "../_lib/auth.js";
import { launchStage, canSeeGallery, canSeeArtists, canBuy } from "../_lib/stage.js";

export async function onRequestGet({ request, env }) {
  const stage = env.DB ? await launchStage(env) : "private";
  const m = env.DB ? await currentMember(request, env) : null;
  return json({
    stage,
    signed_in: Boolean(m),
    gallery: canSeeGallery(stage, m),
    artists: canSeeArtists(stage, m),
    buy: canBuy(stage, m),
  }, 200, { "cache-control": "private, no-store" });
}
