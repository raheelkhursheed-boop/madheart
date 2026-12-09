// Site-wide geo-block. Every request to silkroute.art (pages, images, API) passes through
// functions/_middleware.js, which asks blockedVisitor() first, so visitors in places SilkRoute can't
// serve under Stripe's terms on restricted jurisdictions get the page below and nothing else.
//
// Cloudflare tells us where each visitor is (request.cf: country, regionCode, region, city, postalCode).
// The places are the same as the shop's (restricted.js): Cuba, Iran, North Korea and Syria by country,
// and the Crimea (with Sevastopol), Donetsk and Luhansk regions by ISO 3166-2 region code, region name,
// city and postcode, whether the visitor's IP is placed in Ukraine or in Russia.
//
// A firewall rule in Cloudflare (Security → WAF → Custom rules) also blocks the four countries before a
// request reaches the site. This code is the second layer, and the only one for the three regions, as
// region rules need a Cloudflare Business plan. It also covers silkroute-art.pages.dev.
import { RESTRICTED_COUNTRIES, RESTRICTED_PLACES, restrictedAddress } from "./restricted.js";

// ISO 3166-2:UA codes: 43 Crimea, 40 Sevastopol, 14 Donetsk, 09 Luhansk.
const UA_REGIONS = ["43", "40", "14", "09"];

// cf → null when the visitor may see the site, or a short label ("IR", "UA-43", "region") when not.
export function blockedVisitor(cf) {
  if (!cf) return null;
  const country = String(cf.country || "").toUpperCase();
  if (RESTRICTED_COUNTRIES.includes(country)) return country;
  if (country !== "UA" && country !== "RU") return null;
  const regionCode = String(cf.regionCode || "").toUpperCase().replace(/^UA-/, "");
  if (country === "UA" && UA_REGIONS.includes(regionCode)) return `UA-${regionCode}`;
  const r = restrictedAddress({ country, region: cf.region, city: cf.city, postcode: cf.postalCode });
  return r && r.why === "region" ? "region" : null;
}

// Paths that must answer whoever asks: Stripe's webhook (Stripe's servers, never a shopper).
export const GEO_EXEMPT = (path) => path.startsWith("/api/webhooks/");

export function blockedPage() {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Not available in your region · SilkRoute</title>
<style>
  html, body { margin: 0; height: 100%; background: #0b0b0b; color: #efe6d6; }
  body { display: flex; align-items: center; justify-content: center; padding: 24px; box-sizing: border-box;
    font: 17px/1.6 Georgia, "Times New Roman", serif; }
  main { max-width: 34rem; text-align: center; }
  .mark { letter-spacing: .32em; font-size: 13px; text-transform: uppercase; color: #c9a45c; margin-bottom: 28px; }
  h1 { font-weight: normal; font-size: 28px; line-height: 1.3; margin: 0 0 18px; }
  p { margin: 0 0 14px; color: #cfc5b4; }
  .code { margin-top: 28px; font: 12px/1.4 ui-monospace, Menlo, monospace; color: #8a8173; }
</style>
</head>
<body>
<main>
  <div class="mark">SilkRoute</div>
  <h1>SilkRoute isn't available in your region</h1>
  <p>We're sorry. Under our payment provider's terms on restricted jurisdictions, silkroute.art can't be
  offered to visitors in ${RESTRICTED_PLACES}.</p>
  <p>We don't sell, ship or provide any service to these places.</p>
  <div class="code">HTTP 451 · Unavailable for legal reasons</div>
</main>
</body>
</html>`;
  return new Response(html, {
    status: 451,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
      "X-Geo-Block": "restricted-jurisdiction",
    },
  });
}
