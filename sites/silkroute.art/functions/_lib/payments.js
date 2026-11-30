// The payment-provider slot. Payment providers are parked (leaning Stripe abroad, Razorpay in India).
// Each provider implements:
//   start(env, order, request)   → { redirect_url } to send the custodian to the hosted checkout
//   webhook(env, request)        → { order_id, ref, amount_usd, status: 'succeeded'|'failed' } or null if not genuine
// Until one is added and PAYMENT_PROVIDER names it, live payments answer "not switched on yet".
// At the private stage every order is a test order and the built-in test provider confirms it.
import { livePayments } from "./stage.js";

export const LIVE_PROVIDERS = {
  // stripe: { start, webhook },   added when Raheel chooses
  // razorpay: { start, webhook },
};

// → { name, test: true } at the private stage; { name, test: false, ...impl } when live and configured; null otherwise.
export function paymentProvider(env, stage) {
  if (!livePayments(stage)) return { name: "test", test: true };
  const name = env.PAYMENT_PROVIDER;
  const impl = name && LIVE_PROVIDERS[name];
  return impl ? { name, test: false, ...impl } : null;
}
