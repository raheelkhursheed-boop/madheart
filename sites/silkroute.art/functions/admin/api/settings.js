// Site settings for the admin desk. GET → { settings, stages }; POST { launch_stage } changes it.
import { now, json, fail, logEvent } from "../../_lib/util.js";
import { STAGES, launchStage } from "../../_lib/stage.js";

async function view(env) {
  const rows = (await env.DB.prepare("SELECT key, value, updated_at, updated_by FROM settings ORDER BY key").all()).results;
  return { settings: rows, launch_stage: await launchStage(env), stages: STAGES };
}

export const onRequestGet = async ({ env }) => json(await view(env));

export async function onRequestPost({ request, env, data }) {
  let b;
  try { b = await request.json(); } catch { return fail("Bad request"); }
  if (!STAGES.includes(b.launch_stage)) return fail(`launch_stage must be one of: ${STAGES.join(", ")}`);
  const before = await launchStage(env);
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('launch_stage', ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`
  ).bind(b.launch_stage, now(), data.user?.email || null).run();
  if (before !== b.launch_stage) {
    await logEvent(env.DB, null, "settings:launch_stage", { from: before, to: b.launch_stage }, data.user?.email);
  }
  return json(await view(env));
}
