// Scores an artist on the seven-line rubric (each 0-3). Internal only; never shown to the artist.
// POST { rubric: { exhibitions, sales, price, recognition, critical, collections, representation },
//        tier?: override, rising?: bool, residency_alumni?: bool, note? } → { current, history }
import { now, json, fail, text, logEvent } from "../../../../_lib/util.js";
import { RUBRIC, TIERS, tierFor, scores } from "../../../../_lib/matching.js";

export async function onRequestGet({ params, env }) {
  const a = await env.DB.prepare("SELECT id FROM artists WHERE id = ?").bind(String(params.id || "")).first();
  if (!a) return fail("Not found", 404);
  return json({ ...(await scores(env.DB, a.id)), rubric_lines: RUBRIC, tiers: TIERS });
}

export async function onRequestPost({ params, request, env, data }) {
  const a = await env.DB.prepare("SELECT id FROM artists WHERE id = ?").bind(String(params.id || "")).first();
  if (!a) return fail("Not found", 404);
  let b;
  try { b = await request.json(); } catch { return fail("Bad request"); }
  const r = b.rubric || {};
  const rubric = {};
  for (const k of RUBRIC) {
    const v = r[k];
    if (!Number.isInteger(v) || v < 0 || v > 3) return fail(`Score "${k}" from 0 to 3.`);
    rubric[k] = v;
  }
  const score = RUBRIC.reduce((s, k) => s + rubric[k], 0);
  const computed = tierFor(score);
  if (b.tier != null && !TIERS.includes(b.tier)) return fail(`tier must be one of: ${TIERS.join(", ")}`);
  const tier = b.tier || computed;
  await env.DB.prepare(
    `INSERT INTO artist_scores (artist_id, rubric, score, tier, overridden, rising, residency_alumni, note, scored_by, scored_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(a.id, JSON.stringify(rubric), score, tier, tier !== computed ? 1 : 0, b.rising ? 1 : 0, b.residency_alumni ? 1 : 0,
         text(b.note, 2000), data.user?.email || null, now()).run();
  await logEvent(env.DB, null, "artist:scored", { artist: a.id, score, tier }, data.user?.email);
  return json(await scores(env.DB, a.id));
}
