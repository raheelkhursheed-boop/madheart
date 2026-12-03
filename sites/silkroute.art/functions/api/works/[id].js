// GET /api/works/:id → { work, photos, shortlisted, my_order } — one work on the gallery.
// my_order: the signed-in custodian's own unpaid order holding this work, so the page can pick it up.
import { json, fail } from "../../_lib/util.js";
import { currentMember } from "../../_lib/auth.js";
import { launchStage, canSeeGallery } from "../../_lib/stage.js";
import { publicWork, WORK_COLUMNS, ON_GALLERY_SQL } from "../../_lib/catalogue.js";

export async function onRequestGet({ params, request, env }) {
  const m = await currentMember(request, env);
  const stage = await launchStage(env);
  if (!canSeeGallery(stage, m)) return fail(m ? "The gallery opens to you once your place is confirmed." : "Not signed in", m ? 403 : 401);
  const row = await env.DB.prepare(
    `SELECT ${WORK_COLUMNS} FROM works w JOIN artists a ON a.id = w.artist_id WHERE w.id = ? AND ${ON_GALLERY_SQL}`
  ).bind(String(params.id || "")).first();
  if (!row) return fail("Not found", 404);
  const photos = (await env.DB.prepare("SELECT id FROM photos WHERE work_id = ? ORDER BY position").bind(row.id).all()).results;
  const shortlisted = m
    ? Boolean(await env.DB.prepare("SELECT 1 AS y FROM shortlist WHERE member_id = ? AND work_id = ?").bind(m.id, row.id).first())
    : false;
  const mine = m && row.status === "held"
    ? await env.DB.prepare(
        `SELECT o.id FROM orders o JOIN order_items i ON i.order_id = o.id
         WHERE i.work_id = ? AND o.member_id = ? AND o.status = 'pending_payment' ORDER BY o.created_at DESC LIMIT 1`
      ).bind(row.id, m.id).first()
    : null;
  return json({ work: publicWork(row), photos: photos.map((p) => `/media/${p.id}`), shortlisted, my_order: mine ? mine.id : null },
    200, { "cache-control": "private, no-store" });
}
