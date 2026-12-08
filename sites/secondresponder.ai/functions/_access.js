// Verifies the Cloudflare Access token on admin requests. Defence in depth: Access already blocks
// unauthenticated visitors at the edge, but this check means a missing or misconfigured Access rule
// (for example on a *.pages.dev hostname) fails closed instead of exposing sign-ups.
//
// Settings on the Pages project (Production and Preview), never committed:
//   ACCESS_TEAM_DOMAIN  https://<team>.cloudflareaccess.com
//   ACCESS_AUD          the Access application's Application Audience (AUD) tag
//   ADMIN_EMAILS        optional, comma-separated: a second allow-list on top of the Access policy
// Without ACCESS_TEAM_DOMAIN and ACCESS_AUD every admin request is refused.

const KEY_TTL_MS = 10 * 60 * 1000;
let keyCache = { team: "", at: 0, keys: new Map() };

const b64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
const decodeJson = (s) => JSON.parse(new TextDecoder().decode(b64url(s)));

async function signingKey(team, kid) {
  const fresh = keyCache.team === team && Date.now() - keyCache.at < KEY_TTL_MS;
  if (!fresh || !keyCache.keys.has(kid)) {
    // The key URL comes from our own setting, never from the token.
    const r = await fetch(`${team}/cdn-cgi/access/certs`, { cf: { cacheTtl: 300 } });
    if (!r.ok) throw new Error("certs unavailable");
    const { keys = [] } = await r.json();
    const map = new Map();
    for (const jwk of keys) {
      if (jwk.kty !== "RSA" || !jwk.kid) continue;
      map.set(jwk.kid, await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]));
    }
    keyCache = { team, at: Date.now(), keys: map };
  }
  return keyCache.keys.get(kid);
}

// Returns { email } for a valid admin, or null.
export async function verifyAdmin(request, env) {
  const url = new URL(request.url);
  // Local development only: `wrangler pages dev` with ADMIN_DEV_BYPASS=1 in .dev.vars (git-ignored).
  if (env.ADMIN_DEV_BYPASS === "1" && ["localhost", "127.0.0.1"].includes(url.hostname)) return { email: "local-dev" };

  const team = (env.ACCESS_TEAM_DOMAIN || "").replace(/\/+$/, "");
  const aud = env.ACCESS_AUD || "";
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) || !aud) return null;

  const token = request.headers.get("Cf-Access-Jwt-Assertion") || "";
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const header = decodeJson(parts[0]);
    if (header.alg !== "RS256" || !header.kid) return null;
    const key = await signingKey(team, header.kid);
    if (!key) return null;
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    if (!ok) return null;

    const claims = decodeJson(parts[1]);
    const now = Math.floor(Date.now() / 1000);
    const skew = 60;
    if (claims.iss !== team) return null;
    if (!(Array.isArray(claims.aud) ? claims.aud : [claims.aud]).includes(aud)) return null;
    if (typeof claims.exp !== "number" || claims.exp < now - skew) return null;
    if (typeof claims.nbf === "number" && claims.nbf > now + skew) return null;

    const email = (claims.email || "").toLowerCase();
    const allow = (env.ADMIN_EMAILS || "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
    if (allow.length && !allow.includes(email)) return null;
    return { email };
  } catch {
    return null;
  }
}
