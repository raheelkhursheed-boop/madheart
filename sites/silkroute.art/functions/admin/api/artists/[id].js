// One artist, for the curator. GET → { artist, works, score } (score = current internal tier, or null)
// POST { name?, city?, country?, website?, instagram?, bio?, statement?, slug?, sort?, profile? }
//   profile: "publish" | "hide". Publishing gives the artist a page at /artists/<slug>
//   (made from the name if no slug is set).
import { now, json, fail, text, int, logEvent, webUrl, instagramHandle } from "../../../_lib/util.js";
import { slugify, uniqueSlug } from "../../../_lib/catalogue.js";
import { scores } from "../../../_lib/matching.js";
import { restrictedArtist, ARTIST_REFUSAL } from "../../../_lib/restricted.js";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

async function load(db, id) {
  const artist = await db.prepare("SELECT * FROM artists WHERE id = ?").bind(id).first();
  if (!artist) return null;
  delete artist.token; // the private link is the artist's, not shown on the desk API
  const works = (await db.prepare(`SELECT w.id, w.title, w.year, w.status, w.price_usd, w.asking_price_usd, w.sort,
      (SELECT p.id FROM photos p WHERE p.work_id = w.id ORDER BY p.position LIMIT 1) AS cover_id
    FROM works w WHERE w.artist_id = ? ORDER BY w.sort, w.created_at DESC`)
    .bind(id).all()).results;
  artist.portrait = artist.portrait_photo_id ? `/media/${artist.portrait_photo_id}` : null;
  artist.portrait_admin = artist.portrait_photo_id ? `/admin/api/photos/${artist.portrait_photo_id}` : null;
  artist.restricted = restrictedArtist(artist);
  return { artist, works, score: (await scores(db, id)).current };
}

export async function onRequestGet({ params, env }) {
  const data = await load(env.DB, String(params.id));
  return data ? json(data) : fail("Not found", 404);
}

export async function onRequestPost({ params, request, env, data: ctx }) {
  const id = String(params.id);
  const a = await env.DB.prepare("SELECT * FROM artists WHERE id = ?").bind(id).first();
  if (!a) return fail("Not found", 404);
  let b;
  try { b = await request.json(); } catch { return fail("Bad request"); }
  const has = (k) => Object.prototype.hasOwnProperty.call(b, k);
  const f = {
    name: has("name") ? text(b.name, 120) || a.name : a.name,
    city: has("city") ? text(b.city, 120) : a.city,
    country: has("country") ? text(b.country, 120) : a.country,
    website: a.website,
    instagram: a.instagram,
    bio: has("bio") ? text(b.bio, 3000) : a.bio,
    statement: has("statement") ? text(b.statement, 5000) : a.statement,
    sort: has("sort") ? int(b.sort, -100000, 100000) ?? 0 : a.sort,
    slug: a.slug,
    profile_status: a.profile_status,
  };
  if (has("website")) {
    const web = webUrl(b.website);
    if (web.error) return fail(web.error);
    f.website = web.value;
  }
  if (has("instagram")) {
    const ig = instagramHandle(b.instagram);
    if (ig.error) return fail(ig.error);
    f.instagram = ig.handle ? "@" + ig.handle : null;
  }
  if (has("slug")) {
    const s = (text(b.slug, 60) || "").toLowerCase();
    if (s && !SLUG.test(s)) return fail("The page address may use only lower-case letters, numbers and single hyphens.");
    if (s && await env.DB.prepare("SELECT id FROM artists WHERE slug = ? AND id != ?").bind(s, id).first()) {
      return fail("Another artist already has that page address.", 409);
    }
    f.slug = s || null;
  }
  if (b.profile === "publish") {
    f.profile_status = "published";
    if (!f.slug) f.slug = await uniqueSlug(env.DB, slugify(f.name), id);
  } else if (b.profile === "hide") {
    f.profile_status = "hidden";
  }
  if (f.profile_status === "published" && !f.slug) return fail("A published page needs an address.");
  // A restricted place: publishing is refused; a page already live is hidden as the change is saved.
  let hiddenForPlace = false;
  if (f.profile_status === "published" && restrictedArtist(f)) {
    if (b.profile === "publish") return fail(ARTIST_REFUSAL.replace("We're sorry. ", "") + " This page can't be published.", 409);
    f.profile_status = "hidden";
    hiddenForPlace = true;
  }

  const t = now();
  await env.DB.prepare(
    `UPDATE artists SET name=?, city=?, country=?, website=?, instagram=?, bio=?, statement=?, sort=?, slug=?,
       profile_status=?, profile_published_at = CASE WHEN ? = 'published' THEN COALESCE(profile_published_at, ?) ELSE profile_published_at END,
       updated_at=? WHERE id=?`
  ).bind(f.name, f.city, f.country, f.website, f.instagram, f.bio, f.statement, f.sort, f.slug,
         f.profile_status, f.profile_status, t, t, id).run();
  if (f.profile_status !== a.profile_status) {
    await logEvent(env.DB, null, `artist:${f.profile_status}`, { artist: id, slug: f.slug, ...(hiddenForPlace ? { why: "restricted place" } : {}) }, ctx.user?.email);
  }
  return json({ ...(await load(env.DB, id)), hidden_for_place: hiddenForPlace });
}
