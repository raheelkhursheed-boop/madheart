// POST /api/checkout { work_id, address: { name, line1, line2?, city, region?, postcode?, country, phone? } }
// Holds the work for 30 minutes and opens an order. Shipping is India or international by country.
// → { order, payment: { provider, test, tax } }. Next step: POST /api/orders/:id/pay
import { json, fail, text } from "../_lib/util.js";
import { currentMember, sameOrigin } from "../_lib/auth.js";
import { launchStage, canBuy } from "../_lib/stage.js";
import { releaseExpiredHolds, startCheckout } from "../_lib/checkout.js";
import { paymentProvider } from "../_lib/payments.js";
import { restrictedAddress, refusal } from "../_lib/restricted.js";

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return fail("Forbidden", 403);
  const m = await currentMember(request, env);
  if (!m) return fail("Please sign in to buy a work.", 401);
  const stage = await launchStage(env);
  if (!canBuy(stage, m)) return fail("Buying opens to you once your place is confirmed.", 403);
  const provider = paymentProvider(env, stage);
  if (!provider) return fail("Buying online opens soon. Please check back.", 503);

  let b;
  try { b = await request.json(); } catch { return fail("Please try again."); }
  const a = b.address || {};
  const address = {
    name: text(a.name, 120), line1: text(a.line1, 200), line2: text(a.line2, 200), city: text(a.city, 120),
    region: text(a.region, 120), postcode: text(a.postcode, 20), country: text(a.country, 80), phone: text(a.phone, 40),
  };
  for (const [k, label] of [["name", "the name to ship to"], ["line1", "the street address"], ["city", "the city"], ["country", "the country"]]) {
    if (!address[k]) return fail(`Please add ${label}.`);
  }
  // Stripe's terms: no sales to Cuba, Iran, North Korea, Syria, or Crimea, Donetsk and Luhansk (_lib/restricted.js).
  const restricted = restrictedAddress(address);
  if (restricted) return fail(refusal(restricted), restricted.why === "postcode-needed" ? 400 : 422);

  await releaseExpiredHolds(env.DB);
  const work = await env.DB.prepare("SELECT * FROM works WHERE id = ?").bind(text(b.work_id, 64) || "").first();
  if (!work || !["published", "held", "sold", "shipped", "delivered"].includes(work.status)) return fail("That work isn't on the gallery.", 404);
  if (work.status !== "published") return fail("Someone else is checking out this work right now, or it has just been sold.", 409);
  if (!work.price_usd || work.ship_india_usd == null || work.ship_intl_usd == null) return fail("This work can't be bought online yet.", 409);

  const res = await startCheckout(env, m, work, address, provider.test);
  if (res.error) return fail(res.error, res.status);
  const tax = provider.name === "stripe" && env.STRIPE_TAX === "1";
  return json({ order: res.order, payment: { provider: provider.name, test: provider.test, tax } }, 201);
}
