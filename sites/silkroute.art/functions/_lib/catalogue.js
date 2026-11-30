// Shared catalogue queries and the public shape of artists and works.

// Works that appear on the gallery. Only "published" can be held or bought.
export const ON_GALLERY = ["published", "held", "sold", "shipped", "delivered"];
const IN_LIST = ON_GALLERY.map((s) => `'${s}'`).join(",");

// A work whose checkout hold has run out counts as on sale again, even before the next checkout
// tidies the hold away. Reads never have to write, so they stay cheap and cacheable.
export const LIVE_STATUS = `CASE WHEN w.status = 'held' AND NOT EXISTS (
    SELECT 1 FROM holds h WHERE h.work_id = w.id AND h.released_at IS NULL
      AND h.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) THEN 'published' ELSE w.status END`;

export const WORK_COLUMNS = `w.id, w.title, w.year, w.medium, w.height_cm, w.width_cm, w.depth_cm, w.framed,
  w.description, w.price_usd, w.ship_india_usd, w.ship_intl_usd, ${LIVE_STATUS} AS status, w.published_at,
  a.name AS artist_name, a.slug AS artist_slug, a.city AS artist_city, a.country AS artist_country,
  a.profile_status AS artist_profile,
  (SELECT p.id FROM photos p WHERE p.work_id = w.id ORDER BY p.position LIMIT 1) AS cover_id`;

export const ON_GALLERY_SQL = `w.status IN (${IN_LIST})`;

// withPrices = false hides prices and availability (artist pages before the gallery opens to the visitor).
export function publicWork(row, withPrices = true) {
  const out = {
    id: row.id,
    title: row.title,
    year: row.year,
    medium: row.medium,
    size_cm: { height: row.height_cm, width: row.width_cm, depth: row.depth_cm },
    framed: Boolean(row.framed),
    description: row.description,
    artist: {
      name: row.artist_name,
      slug: row.artist_profile === "published" ? row.artist_slug : null,
      city: row.artist_city,
      country: row.artist_country,
    },
    cover: row.cover_id ? `/media/${row.cover_id}` : null,
  };
  if (withPrices) {
    out.price_usd = row.price_usd;
    out.shipping_usd = { india: row.ship_india_usd, international: row.ship_intl_usd };
    out.available = row.status === "published";
    out.sold = ["sold", "shipped", "delivered"].includes(row.status);
  }
  return out;
}

export function publicArtist(row) {
  return {
    slug: row.slug,
    name: row.name,
    city: row.city,
    country: row.country,
    statement: row.statement,
    bio: row.bio,
    website: row.website,
    instagram: row.instagram,
    portrait: row.portrait_photo_id ? `/media/${row.portrait_photo_id}` : null,
  };
}

// "Adil Malik" → "adil-malik". Accents dropped; anything else becomes a hyphen.
export function slugify(name) {
  return (name || "")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, 60) || "artist";
}

export async function uniqueSlug(db, base, artistId) {
  for (let i = 1; i < 100; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    const row = await db.prepare("SELECT id FROM artists WHERE slug = ? AND id != ?").bind(slug, artistId).first();
    if (!row) return slug;
  }
  return `${base}-${artistId.slice(-6)}`;
}
