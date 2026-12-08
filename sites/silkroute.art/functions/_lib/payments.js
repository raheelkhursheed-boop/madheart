// The payment-provider slot. Raheel chose Stripe (2026-12-03): sales are received by a business outside India.
// Each provider implements:
//   mode(env)                          → "live" | "test" | null, from the keys it was given
//   start(env, order, request, member) → { redirect_url } to send the custodian to the hosted checkout
//   webhook(env, request)              → { order_id, ref, amount_usd (before tax), tax_usd?, currency, status, test,
//                                        ship_to? }, { ignore: true },
//                                        or null when the request isn't genuinely from the provider
//   confirm(env, order)                → the payment as webhook() gives it, asked of the provider directly, or null
//   abandon(env, order)                → closes an open checkout page (best effort)
//   refund(env, ref, reason)           → refunds a payment in full, → the refund's id (used for payments from
//                                        restricted places, _lib/restricted.js)
// PAYMENT_PROVIDER names the provider in use.
//
// Real money moves only from the preview launch stage on, and only with live keys.
// At the private stage nothing is sold for real. Where TEST_PAYMENTS = "1" (branch previews and local
// tests only, never silkroute.art) a provider with test keys shows its real checkout page in test mode,
// and without one the built-in test provider confirms orders at once so the flow can be tried.
import { livePayments } from "./stage.js";
import * as stripe from "./stripe.js";

export const LIVE_PROVIDERS = { stripe };

function configured(env) {
  const name = env.PAYMENT_PROVIDER;
  const impl = name && Object.prototype.hasOwnProperty.call(LIVE_PROVIDERS, name) ? LIVE_PROVIDERS[name] : null;
  return impl ? { name, impl, mode: impl.mode(env) } : null;
}

// → { name, test, start?, webhook?, abandon? } | null when buying is closed.
export function paymentProvider(env, stage) {
  const p = configured(env);
  if (!livePayments(stage)) {
    if (env.TEST_PAYMENTS !== "1") return null;
    if (p && p.mode === "test") return { ...p.impl, name: p.name, test: true };
    return { name: "test", test: true };
  }
  return p && p.mode === "live" ? { ...p.impl, name: p.name, test: false } : null;
}

// The provider whose webhook may confirm payments here, with the mode its keys allow.
export function webhookProvider(env, name) {
  const p = configured(env);
  if (!p || p.name !== name || !p.mode) return null;
  if (p.mode === "test" && env.TEST_PAYMENTS !== "1") return null;
  return { ...p.impl, name, mode: p.mode };
}

// The provider that opened this order's checkout page, to close it when the order ends.
export function providerFor(order) {
  const name = order.payment_provider;
  return name && Object.prototype.hasOwnProperty.call(LIVE_PROVIDERS, name) ? LIVE_PROVIDERS[name] : null;
}
