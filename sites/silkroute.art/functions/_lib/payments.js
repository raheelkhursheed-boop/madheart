// The payment-provider slot. Payment providers are parked (leaning Stripe abroad, Razorpay in India).
// Each provider implements:
//   start(env, order, request)   → { redirect_url } to send the custodian to the hosted checkout
//   webhook(env, request)        → { order_id, ref, amount_usd, status: 'succeeded'|'failed' } or null if not genuine
// Until one is added and PAYMENT_PROVIDER names it, live payments answer "not switched on yet".
// At the private stage nothing is sold for real. Where TEST_PAYMENTS = "1" (branch previews and local
// tests only, never silkroute.art) the built-in test provider confirms orders so the flow can be tried;
// elsewhere buying stays closed until the preview stage and a live provider.
import { livePayments } from "./stage.js";

export const LIVE_PROVIDERS = {
  // stripe: { start, webhook },   added when Raheel chooses
  // razorpay: { start, webhook },
};

// → { name: "test", test: true } | { name, test: false, ...impl } | null when buying is closed.
export function paymentProvider(env, stage) {
  if (!livePayments(stage)) return env.TEST_PAYMENTS === "1" ? { name: "test", test: true } : null;
  const name = env.PAYMENT_PROVIDER;
  const impl = name && Object.prototype.hasOwnProperty.call(LIVE_PROVIDERS, name) ? LIVE_PROVIDERS[name] : null;
  return impl ? { name, test: false, ...impl } : null;
}
