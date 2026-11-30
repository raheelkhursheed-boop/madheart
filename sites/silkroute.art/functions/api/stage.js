// GET /api/stage → { stage, gallery, artists, buy, signed_in }
// buy is true only when this visitor may buy AND a way to pay is switched on.
// Tells the pages what the current visitor may see, so they can show the right doors.
import { json } from "../_lib/util.js";
import { currentMember } from "../_lib/auth.js";
import { launchStage, canSeeGallery, canSeeArtists, canBuy } from "../_lib/stage.js";
import { paymentProvider } from "../_lib/payments.js";

export async function onRequestGet({ request, env }) {
  const stage = env.DB ? await launchStage(env) : "private";
  const m = env.DB ? await currentMember(request, env) : null;
  return json({
    stage,
    signed_in: Boolean(m),
    gallery: canSeeGallery(stage, m),
    artists: canSeeArtists(stage, m),
    buy: canBuy(stage, m) && Boolean(paymentProvider(env, stage)),
  }, 200, { "cache-control": "private, no-store" });
}
