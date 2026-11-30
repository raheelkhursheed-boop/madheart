// GET /api/works → { works, total, limit, offset } — the gallery, with filters:
//   artist=<slug>  available=1  min=<usd>  max=<usd>  medium=<text>  q=<text>
//   sort=curated|newest|price_asc|price_desc  limit (≤100)  offset
// Visible to whoever may see the gallery at the current launch stage.
import { json, fail, int, text } from "../_lib/util.js";
import { currentMember } from "../_lib/auth.js";
import { releaseExpiredHolds } from "../_lib/checkout.js";
import { launchStage, canSeeGallery } from "../_lib/stage.js";
import { publicWork, WORK_COLUMNS, ON_GALLERY_SQL } from "../_lib/catalogue.js";

const SORTS = {
  curated: "w.sort, w.published_at DESC",
  newest: "w.published_at DESC",
  price_asc: "w.price_usd ASC, w.published_at DESC",
  price_desc: "w.price_usd DESC, w.published_at DESC",
};

export async function onRequestGet({ request, env }) {
  const m = await currentMember(request, env);
  const stage = await launchStage(env);
  await releaseExpiredHolds(env.DB);
  if (!canSeeGallery(stage, m)) return fail(m ? "The gallery opens to you once your place is confirmed." : "Not signed in", m ? 403 : 401);

  const q = new URL(request.url).searchParams;
  const where = [ON_GALLERY_SQL];
  const args = [];
  const artist = text(q.get("artist"), 80);
  if (artist) { where.push("a.slug = ? AND a.profile_status = 'published'"); args.push(artist.toLowerCase()); }
  if (q.get("available") === "1") where.push("w.status = 'published'");
  const min = int(q.get("min"));
  if (min != null) { where.push("w.price_usd >= ?"); args.push(min); }
  const max = int(q.get("max"));
  if (max != null) { where.push("w.price_usd <= ?"); args.push(max); }
  const medium = text(q.get("medium"), 80);
  if (medium) { where.push("w.medium LIKE ? ESCAPE '\\'"); args.push(`%${medium.replace(/[%_\\]/g, "\\$&")}%`); }
  const search = text(q.get("q"), 80);
  if (search) {
    where.push("(w.title LIKE ? ESCAPE '\\' OR a.name LIKE ? ESCAPE '\\')");
    const like = `%${search.replace(/[%_\\]/g, "\\$&")}%`;
    args.push(like, like);
  }
  const order = SORTS[q.get("sort")] || SORTS.curated;
  const limit = int(q.get("limit"), 1, 100) ?? 48;
  const offset = int(q.get("offset"), 0, 100_000) ?? 0;

  const from = `FROM works w JOIN artists a ON a.id = w.artist_id WHERE ${where.join(" AND ")}`;
  const total = (await env.DB.prepare(`SELECT COUNT(*) AS n ${from}`).bind(...args).first()).n;
  const rows = (await env.DB.prepare(`SELECT ${WORK_COLUMNS} ${from} ORDER BY ${order} LIMIT ? OFFSET ?`)
    .bind(...args, limit, offset).all()).results;
  return json({ works: rows.map((w) => publicWork(w)), total, limit, offset }, 200, { "cache-control": "private, no-store" });
}
