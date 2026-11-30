// The curator's view of a custodian's matching profile. GET → { profile, choices }
// POST { stage?, motivations?, budget_band?, curator_note? } — set or correct it after a call or a dinner.
import { now, json, fail, logEvent } from "../../../../_lib/util.js";
import { STAGES, MOTIVATIONS, BUDGETS, readProfile, loadProfile, saveProfile } from "../../../../_lib/matching.js";

const choices = { stage: STAGES, motivations: MOTIVATIONS, budget_band: BUDGETS };

async function member(env, id) {
  return env.DB.prepare("SELECT id, email, interest FROM members WHERE id = ?").bind(String(id || "")).first();
}

export async function onRequestGet({ params, env }) {
  const m = await member(env, params.id);
  if (!m) return fail("No such account.", 404);
  return json({ profile: await loadProfile(env.DB, m), choices });
}

export async function onRequestPost({ params, request, env, data }) {
  const m = await member(env, params.id);
  if (!m) return fail("No such account.", 404);
  let b;
  try { b = await request.json(); } catch { return fail("Bad request"); }
  const { value, error } = readProfile(b, await loadProfile(env.DB, m));
  if (error) return fail(error);
  await saveProfile(env.DB, m.id, value, "curator", now());
  await logEvent(env.DB, null, "member:profile", { member: m.id }, data.user?.email);
  return json({ profile: await loadProfile(env.DB, m), choices });
}
