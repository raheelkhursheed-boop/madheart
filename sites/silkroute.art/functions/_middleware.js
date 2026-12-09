// Runs on every request to the site (/_routes.json includes "/*"), before any page, file or API.
//  1. Site-wide geo-block for restricted jurisdictions (functions/_lib/geo.js).
//  2. Keeps server source and configuration from being served as static files.
import { blockedVisitor, blockedPage, GEO_EXEMPT } from "./_lib/geo.js";

// Previews only (GEO_TEST = "1" in [env.preview.vars], never at the top level): ?geo=IR or ?geo=UA-43
// pretends the visitor is there, so the block can be checked and shown without travelling.
function visitorLocation(request, env, url) {
  const test = env.GEO_TEST === "1" && url.searchParams.get("geo");
  if (!test) return request.cf;
  const [country, regionCode = ""] = test.toUpperCase().split("-");
  return { country, regionCode };
}

export async function onRequest({ request, env, next }) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!GEO_EXEMPT(path) && blockedVisitor(visitorLocation(request, env, url))) return blockedPage();
  if (
    path.startsWith("/functions/") || path.startsWith("/migrations/") || path.startsWith("/dev/") ||
    path === "/wrangler.toml" || path === "/_routes.json"
  ) {
    return new Response("Not found", { status: 404 });
  }
  return next();
}
