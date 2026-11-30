// Shared helpers for silkroute.art Functions. No route handlers live here.

export const now = () => new Date().toISOString();
export const newId = (prefix) => `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
export const newToken = () =>
  [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });

export const fail = (message, status = 400) => json({ error: message }, status);

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Trimmed text or null, cut to max characters.
export const text = (v, max = 300) => {
  const s = (v ?? "").toString().trim();
  return s ? s.slice(0, max) : null;
};

// Websites and Instagram handles: one shared reader for the pages and the server (see /links.js).
export { webUrl, instagramHandle, profileLink } from "../../links.js";

// Numbers as people type them, for forms where a wrong guess costs money or misdescribes a work.
// Each returns { value } (null when blank) or { error }, and never silently drops what was typed.

// A US-dollar amount: "2400", "2,400", "$2,400.00", "US$ 2400", "2400 USD", "2.4k".
// Rupees and other currencies are refused rather than read as dollars.
export function usdAmount(v, { min = 1, max = 10_000_000 } = {}) {
  const raw = (v ?? "").toString().trim();
  if (!raw) return { value: null };
  if (/₹|\brs\b\.?|\binr\b|rupee|€|\beur\b|£|\bgbp\b|lakh|crore/i.test(raw)) return { error: "Please give the price in US dollars." };
  let s = raw.replace(/^(us\s*\$|usd|\$)\s*/i, "").replace(/\s*(usd|us\s*dollars?|dollars?)$/i, "").replace(/[,\s]/g, "");
  let mult = 1;
  if (/k$/i.test(s)) { mult = 1000; s = s.slice(0, -1); }
  if (!/^\d+(\.\d+)?$/.test(s) || (mult === 1 && /\.\d{3,}$/.test(s))) {
    return { error: "Please enter the price as a number of US dollars, like 2,400." };
  }
  const n = Math.round(Number(s) * mult);
  if (n < min || n > max) return { error: `Please enter a price between $${min.toLocaleString("en-US")} and $${max.toLocaleString("en-US")}.` };
  return { value: n };
}

// Centimetres: "60", "60 cm", "60cm", "23.5", "23,5" (decimal comma), "600 mm". Inches are refused.
export function centimetres(v, max = 2000) {
  const raw = (v ?? "").toString().trim().toLowerCase();
  if (!raw) return { value: null };
  if (/(\d|\s)(in|inch|inches|")\.?$|″/.test(raw)) return { error: "Please give sizes in centimetres (1 inch is 2.54 cm)." };
  const mm = /\d\s*mm$/.test(raw);
  const s = raw.replace(/\s*(cm|mm|centimet(er|re)s?)\.?$/, "").replace(/^(\d{1,3}),(\d{3})$/, "$1$2").replace(/^(\d+),(\d{1,2})$/, "$1.$2");
  if (!/^\d+(\.\d+)?$/.test(s)) return { error: "Please enter each size as a number of centimetres, like 60 or 23.5." };
  const n = Math.round((mm ? Number(s) / 10 : Number(s)) * 10) / 10;
  if (n <= 0 || n > max) return { error: `Sizes must be between 0.1 and ${max} cm.` };
  return { value: n };
}

// A year: "2019", "c. 2019", "circa 2019", "2019–2021" (stored as the year it was finished).
export function yearMade(v, latest = new Date().getUTCFullYear() + 1) {
  const raw = (v ?? "").toString().trim();
  if (!raw) return { value: null };
  const years = raw.match(/\b\d{4}\b/g);
  const leftover = raw.replace(/\b\d{4}\b/g, "").replace(/circa|c\.|\bc\b|about|around|\bto\b|[-–—/,\s]/gi, "");
  if (!years || leftover) return { error: "Please enter the year as four digits, like 2019." };
  const n = Number(years[years.length - 1]);
  if (n < 1900 || n > latest) return { error: `Please enter a year between 1900 and ${latest}.` };
  return { value: n };
}

// Whole number within [min, max], or null.
export const int = (v, min = 0, max = 10_000_000) => {
  const s = (v ?? "").toString().replace(/[,\s$]/g, "");
  if (s === "") return null;
  const n = Math.round(Number(s));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};

export const num = (v, min = 0, max = 10_000) => {
  const s = (v ?? "").toString().trim();
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 10) / 10 : null;
};

export const STATUSES = [
  "submitted", "changes_requested", "approved", "published", "declined", "held", "sold", "shipped", "delivered",
];

// Words shown to artists for each status.
export const STATUS_FOR_ARTIST = {
  submitted: "With the curator",
  changes_requested: "Changes requested",
  approved: "Accepted",
  published: "On the gallery",
  declined: "Not selected this time",
  held: "On the gallery",
  sold: "Sold",
  shipped: "Sold · shipped",
  delivered: "Sold · delivered",
};

export async function logEvent(db, workId, action, detail, actor) {
  await db
    .prepare("INSERT INTO events (work_id, action, detail, actor, at) VALUES (?, ?, ?, ?, ?)")
    .bind(workId, action, detail ? JSON.stringify(detail) : null, actor || null, now())
    .run();
}
