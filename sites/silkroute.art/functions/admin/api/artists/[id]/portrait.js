// The artist's portrait for their public page. POST multipart { photo } replaces it; DELETE removes it.
import { now, newId, json, fail, logEvent } from "../../../../_lib/util.js";
import { putPhoto, deletePhoto, PHOTO_TYPES, MAX_PHOTO_BYTES } from "../../../../_lib/photos.js";

async function artist(env, id) {
  return env.DB.prepare("SELECT id, portrait_photo_id FROM artists WHERE id = ?").bind(String(id || "")).first();
}

export async function onRequestPost({ params, request, env, data, waitUntil }) {
  const a = await artist(env, params.id);
  if (!a) return fail("Not found", 404);
  let form;
  try { form = await request.formData(); } catch { return fail("Send the photo as a form upload."); }
  const file = form.get("photo");
  if (!file || typeof file !== "object" || !file.size) return fail("Choose a photo.");
  if (!PHOTO_TYPES.includes(file.type)) return fail("Photos must be JPEG, PNG or WebP.");
  if (file.size > MAX_PHOTO_BYTES) return fail("The photo must be under 12 MB.");
  const id = newId("ph");
  await putPhoto(env, id, file);
  await env.DB.prepare("UPDATE artists SET portrait_photo_id = ?, portrait_content_type = ?, updated_at = ? WHERE id = ?")
    .bind(id, file.type, now(), a.id).run();
  if (a.portrait_photo_id) waitUntil(deletePhoto(env, a.portrait_photo_id).catch((e) => console.error("old portrait", e)));
  await logEvent(env.DB, null, "artist:portrait", { artist: a.id }, data.user?.email);
  return json({ portrait: `/media/${id}` });
}

export async function onRequestDelete({ params, env, data, waitUntil }) {
  const a = await artist(env, params.id);
  if (!a) return fail("Not found", 404);
  await env.DB.prepare("UPDATE artists SET portrait_photo_id = NULL, portrait_content_type = NULL, updated_at = ? WHERE id = ?")
    .bind(now(), a.id).run();
  if (a.portrait_photo_id) waitUntil(deletePhoto(env, a.portrait_photo_id).catch((e) => console.error("old portrait", e)));
  await logEvent(env.DB, null, "artist:portrait-removed", { artist: a.id }, data.user?.email);
  return json({ portrait: null });
}
