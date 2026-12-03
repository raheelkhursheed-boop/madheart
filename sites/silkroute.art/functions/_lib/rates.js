// Exchange rates for showing an approximate local price beside the US-dollar price.
// Display only: every price is set, stored and charged in US dollars.
//
// Rates come from open.er-api.com (free, no key, updated daily) and are kept in Cloudflare's edge
// cache for 12 hours, so it is about two fetches a day per data centre and nothing is written to D1 or KV.
// Tests and local runs can pass TEST_RATES='{"INR":83.2,…}' instead.

const SOURCE = "https://open.er-api.com/v6/latest/USD";
const CACHE_KEY = "https://rates.silkroute.internal/usd-v1";
const KEEP_SECONDS = 12 * 3600;

// Currencies a visitor can choose, in the order the picker shows them.
export const CURRENCIES = [
  "USD", "INR", "PKR", "AED", "SAR", "QAR", "KWD", "GBP", "EUR", "CHF", "CAD", "AUD", "SGD", "HKD", "JPY",
  "TRY", "KZT", "UZS", "KGS", "TJS", "AFN", "AZN", "GEL", "AMD", "BDT", "LKR", "NPR",
];

const EURO = "AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK".split(" ");
const BY_COUNTRY = {
  US: "USD", IN: "INR", PK: "PKR", AE: "AED", SA: "SAR", QA: "QAR", KW: "KWD", GB: "GBP", CH: "CHF", CA: "CAD",
  AU: "AUD", SG: "SGD", HK: "HKD", JP: "JPY", TR: "TRY", KZ: "KZT", UZ: "UZS", KG: "KGS", TJ: "TJS", AF: "AFN",
  AZ: "AZN", GE: "GEL", AM: "AMD", BD: "BDT", LK: "LKR", NP: "NPR",
  ...Object.fromEntries(EURO.map((c) => [c, "EUR"])),
};

// The visitor's likely currency from Cloudflare's country guess; US dollars when unsure.
export const currencyFor = (country) => BY_COUNTRY[String(country || "").toUpperCase()] || "USD";

// → { rates: { INR: 83.2, … }, updated } or null when no rates can be had (pages then show dollars only).
export async function usdRates(env) {
  if (env.TEST_RATES) {
    try { return { rates: pick(JSON.parse(env.TEST_RATES)), updated: "test" }; } catch { return null; }
  }
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const hit = cache && await cache.match(CACHE_KEY).catch(() => null);
  if (hit) return hit.json();
  try {
    const r = await fetch(SOURCE, { cf: { cacheTtl: KEEP_SECONDS } });
    const d = await r.json();
    if (!r.ok || d.result !== "success" || !d.rates) throw new Error(`rates: ${r.status} ${d.result}`);
    const out = { rates: pick(d.rates), updated: new Date((d.time_last_update_unix || 0) * 1000).toISOString() };
    await cache?.put(CACHE_KEY, new Response(JSON.stringify(out), {
      headers: { "content-type": "application/json", "cache-control": `max-age=${KEEP_SECONDS}` },
    })).catch(() => {});
    return out;
  } catch (e) {
    console.error("exchange rates unavailable", e);
    return null;
  }
}

// Only the currencies we offer, and only sensible numbers.
function pick(all) {
  const out = { USD: 1 };
  for (const c of CURRENCIES) {
    const v = Number(all?.[c]);
    if (c !== "USD" && Number.isFinite(v) && v > 0) out[c] = v;
  }
  return out;
}
