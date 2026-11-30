// Vocabulary for matching custodians with artists (plan: custodian-artist-matching-plan.md).
// Internal labels only: none of these words are shown to custodians or artists as a ranking.
import { text } from "./util.js";

export const STAGES = ["first-time", "returning", "seasoned"];
export const MOTIVATIONS = ["love", "heritage", "investment", "space", "gift"];
export const BUDGETS = ["under-1k", "1k-5k", "5k-20k", "20k-plus", "prefer-not"];

// The sign-up form's older "where are you starting from" answer, read as a stage.
export const STAGE_FROM_INTEREST = { "first-work": "first-time", "a-few": "returning", collector: "seasoned" };

// The seven rubric lines, each 0 to 3 points.
export const RUBRIC = ["exhibitions", "sales", "price", "recognition", "critical", "collections", "representation"];
export const TIERS = ["emerging", "developing", "established"];
export const tierFor = (score) => (score >= 15 ? "established" : score >= 8 ? "developing" : "emerging");

// Validates profile answers. Missing keys stay as they were; null clears.
// → { value } or { error }.
export function readProfile(body, current = {}) {
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k);
  const out = {
    stage: current.stage ?? null,
    motivations: current.motivations ?? [],
    budget_band: current.budget_band ?? null,
  };
  if (has("stage")) {
    if (body.stage !== null && !STAGES.includes(body.stage)) return { error: `stage must be one of: ${STAGES.join(", ")}` };
    out.stage = body.stage;
  }
  if (has("motivations")) {
    const list = Array.isArray(body.motivations) ? body.motivations : [];
    if (list.some((m) => !MOTIVATIONS.includes(m))) return { error: `motivations may include: ${MOTIVATIONS.join(", ")}` };
    out.motivations = [...new Set(list)];
  }
  if (has("budget_band")) {
    if (body.budget_band !== null && !BUDGETS.includes(body.budget_band)) return { error: `budget_band must be one of: ${BUDGETS.join(", ")}` };
    out.budget_band = body.budget_band;
  }
  if (has("curator_note")) out.curator_note = text(body.curator_note, 2000);
  return { value: out };
}

export async function loadProfile(db, member) {
  const row = await db.prepare("SELECT * FROM member_profiles WHERE member_id = ?").bind(member.id).first();
  if (!row) {
    return { stage: STAGE_FROM_INTEREST[member.interest] || null, motivations: [], budget_band: null, set_by: null, updated_at: null, curator_note: null };
  }
  let motivations = [];
  try { motivations = JSON.parse(row.motivations || "[]"); } catch { /* keep empty */ }
  return { stage: row.stage, motivations, budget_band: row.budget_band, set_by: row.set_by, updated_at: row.updated_at, curator_note: row.curator_note };
}

// Saves answers. The curator's note changes only when p carries a curator_note key (null clears it).
export async function saveProfile(db, memberId, p, setBy, now) {
  const noteSent = Object.prototype.hasOwnProperty.call(p, "curator_note");
  await db.prepare(
    `INSERT INTO member_profiles (member_id, stage, motivations, budget_band, set_by, curator_note, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(member_id) DO UPDATE SET stage = excluded.stage, motivations = excluded.motivations,
       budget_band = excluded.budget_band, set_by = excluded.set_by,
       curator_note = CASE WHEN ? THEN excluded.curator_note ELSE member_profiles.curator_note END,
       updated_at = excluded.updated_at`
  ).bind(memberId, p.stage, JSON.stringify(p.motivations), p.budget_band, setBy, noteSent ? p.curator_note : null, now, noteSent ? 1 : 0).run();
}

// The artist's current tier (newest scoring) and the last 20 scorings.
export async function scores(db, artistId) {
  const rows = (await db.prepare(
    "SELECT score, tier, overridden, rising, residency_alumni, rubric, note, scored_by, scored_at FROM artist_scores WHERE artist_id = ? ORDER BY id DESC LIMIT 20"
  ).bind(artistId).all()).results.map((r) => ({ ...r, rubric: JSON.parse(r.rubric), overridden: Boolean(r.overridden),
    rising: Boolean(r.rising), residency_alumni: Boolean(r.residency_alumni) }));
  return { current: rows[0] || null, history: rows };
}
