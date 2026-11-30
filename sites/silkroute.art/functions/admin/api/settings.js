// Site settings for the admin desk. GET → { settings, launch_stage, stages }
// POST { launch_stage?, residency_bps? } changes them.
import { now, json, fail, logEvent } from "../../_lib/util.js";
import { STAGES, launchStage } from "../../_lib/stage.js";

async function view(env) {
  const rows = (await env.DB.prepare("SELECT key, value, updated_at, updated_by FROM settings ORDER BY key").all()).results;
  return { settings: rows, launch_stage: await launchStage(env), stages: STAGES };
}

export const onRequestGet = async ({ env }) => json(await view(env));

// The residency share may rise but never fall below the 2.5% in the artist agreement.
const MIN_RESIDENCY_BPS = 250;
const MAX_RESIDENCY_BPS = 3000; // it comes out of SilkRoute's 30%, never the artist's 70%

async function put(env, key, value, who) {
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`
  ).bind(key, String(value), now(), who || null).run();
}

export async function onRequestPost({ request, env, data }) {
  let b;
  try { b = await request.json(); } catch { return fail("Bad request"); }
  if ("residency_bps" in b) {
    const v = b.residency_bps;
    if (!Number.isInteger(v) || v < MIN_RESIDENCY_BPS || v > MAX_RESIDENCY_BPS) {
      return fail(`residency_bps must be a whole number from ${MIN_RESIDENCY_BPS} (2.5%) to ${MAX_RESIDENCY_BPS} (30%).`);
    }
    await put(env, "residency_bps", v, data.user?.email);
    await logEvent(env.DB, null, "settings:residency_bps", { to: v }, data.user?.email);
    if (!("launch_stage" in b)) return json(await view(env));
  }
  if (!STAGES.includes(b.launch_stage)) return fail(`launch_stage must be one of: ${STAGES.join(", ")}`);
  const before = await launchStage(env);
  await put(env, "launch_stage", b.launch_stage, data.user?.email);
  if (before !== b.launch_stage) {
    await logEvent(env.DB, null, "settings:launch_stage", { from: before, to: b.launch_stage }, data.user?.email);
  }
  return json(await view(env));
}
