// Public artwork photos, only for works that are on (or have been on) the gallery,
// and portraits of artists whose page is published.
// Photo ids never change (a replaced photo gets a new id), so each one is cached at Cloudflare's
// edge after the first request: repeat views skip the database and photo storage.
// Scaling path: once R2 is enabled, serve photos from a public bucket on a media subdomain so
// image requests never run a Function at all.
import { photoResponse } from "../_lib/photos.js";

const PUBLIC = ["published", "held", "sold", "shipped", "delivered"];
const CACHE = "public, max-age=86400";

export async function onRequestGet({ params, request, env, waitUntil }) {
  const id = String(params.id || "");
  if (!env.DB || !/^ph_[a-f0-9]{16}$/.test(id)) return new Response("Not found", { status: 404 });

  const cache = typeof caches !== "undefined" ? caches.default : null;
  const key = new Request(new URL(request.url).origin + "/media/" + id);
  if (cache) {
    const hit = await cache.match(key);
    if (hit) return hit;
  }

  let row = await env.DB.prepare(
    "SELECT p.content_type, w.status FROM photos p JOIN works w ON w.id = p.work_id WHERE p.id = ?"
  ).bind(id).first();
  if (!row) {
    // An artist portrait, public once the artist's page is published.
    const a = await env.DB.prepare(
      "SELECT portrait_content_type AS content_type FROM artists WHERE portrait_photo_id = ? AND profile_status = 'published'"
    ).bind(id).first();
    if (a) row = { content_type: a.content_type, status: "published" };
  }
  if (!row || !PUBLIC.includes(row.status)) return new Response("Not found", { status: 404 });
  const res = await photoResponse(env, id, row.content_type, CACHE);
  if (!res) return new Response("Not found", { status: 404 });
  if (cache) waitUntil(cache.put(key, res.clone()));
  return res;
}
