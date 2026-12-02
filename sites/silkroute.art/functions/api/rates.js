// GET /api/rates → { base: "USD", rates: { INR: 83.2, … }, updated, suggested: "INR" }
// For showing "about ₹2,00,000" beside US-dollar prices. Prices are always charged in US dollars.
// rates is {} when no rates can be had; pages then show dollars only.
import { json } from "../_lib/util.js";
import { usdRates, currencyFor, CURRENCIES } from "../_lib/rates.js";

export async function onRequestGet({ request, env }) {
  const r = await usdRates(env);
  return json({
    base: "USD",
    rates: r ? r.rates : {},
    updated: r ? r.updated : null,
    currencies: CURRENCIES.filter((c) => r && r.rates[c]),
    suggested: currencyFor(request.cf?.country),
  }, 200, { "cache-control": "private, max-age=3600" });
}
