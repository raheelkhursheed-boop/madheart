// The custodian's own answers that help us suggest works. All optional.
// GET → { profile, choices }   POST { stage?, motivations?, budget_band? } → { profile }
//   stage: first-time | returning | seasoned
//   motivations: any of love, heritage, investment, space, gift
//   budget_band: under-1k | 1k-5k | 5k-20k | 20k-plus | prefer-not
import { now, json, fail } from "../../_lib/util.js";
import { currentMember, sameOrigin } from "../../_lib/auth.js";
import { STAGES, MOTIVATIONS, BUDGETS, readProfile, loadProfile, saveProfile } from "../../_lib/matching.js";

const view = (p) => ({ stage: p.stage, motivations: p.motivations, budget_band: p.budget_band });
const choices = { stage: STAGES, motivations: MOTIVATIONS, budget_band: BUDGETS };

export async function onRequestGet({ request, env }) {
  const m = await currentMember(request, env);
  if (!m) return fail("Not signed in", 401);
  return json({ profile: view(await loadProfile(env.DB, m)), choices });
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return fail("Forbidden", 403);
  const m = await currentMember(request, env);
  if (!m) return fail("Not signed in", 401);
  let b;
  try { b = await request.json(); } catch { return fail("Please try again."); }
  delete b.curator_note; // the curator's note is never the custodian's to change
  const { value, error } = readProfile(b, await loadProfile(env.DB, m));
  if (error) return fail(error);
  await saveProfile(env.DB, m.id, value, "custodian", now());
  return json({ profile: view(await loadProfile(env.DB, m)), choices });
}
