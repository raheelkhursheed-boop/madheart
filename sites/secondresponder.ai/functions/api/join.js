// Onboarding for volunteers and partner organisations (Cloudflare Pages Function, D1 binding DB).
// Privacy by design: only the fields a response needs, allow-listed values, explicit consent,
// and a private link (token shown once, stored only as a hash) so people can see or delete their own record.

import { sendConfirmation } from "../_email.js";

const COUNTRIES = ["India", "Canada", "United States", "Nepal", "Somewhere else"];

const VOLUNTEER = {
  skills: ["On-the-ground help", "First aid or medical", "Driving or a vehicle", "Boat or water rescue", "A spare room", "Languages and translation", "Tech, data or mapping", "Communications and social media", "Logistics and supplies", "Counselling and care"],
  availability: ["Within hours, any time", "Evenings and weekends", "Only in my own city", "Remote only"],
};

const PARTNER = {
  org_type: ["Company", "Nonprofit or NGO", "Government or public agency", "Community or faith group", "Hospital or health provider", "University or research"],
  offers: ["Housing or shelter", "Transport and logistics", "Food, water and supplies", "Medical supplies or care", "Connectivity and messaging", "Volunteers or staff", "Data, maps or tech", "Warehousing", "Funding"],
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const text = (d, k, max = 200) => (d.get(k) || "").toString().replace(/\s+/g, " ").trim().slice(0, max);
const pick = (d, k, allowed) => { const v = text(d, k); return allowed.includes(v) ? v : ""; };
const pickMany = (d, k, allowed) => [...new Set(d.getAll(k).map(String).filter((v) => allowed.includes(v)))];
const yes = (d, k) => (d.get(k) || "").toString() === "yes" ? 1 : 0;

async function sha256(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function newToken() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function onRequestPost({ request, env, waitUntil }) {
  const back = (path) => Response.redirect(new URL(path, request.url).toString(), 303);
  let d;
  try { d = await request.formData(); } catch { return back("/"); }

  // Honeypot: people leave this empty, bots fill it in.
  if (text(d, "company-website")) return back("/thanks");

  const kind = text(d, "kind");
  const email = text(d, "email", 254).toLowerCase();
  const fail = (why) => back(`/join?for=${kind === "partner" ? "partner" : "volunteer"}&error=${why}`);
  if (!EMAIL.test(email)) return fail("email");
  if (!yes(d, "consent_contact")) return fail("consent");
  if (!env.DB) return new Response("Sign-ups are briefly unavailable. Please try again in a few minutes.", { status: 503 });

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const token = newToken();
  const tokenHash = await sha256(token);
  const source = text(d, "source", 40) || "web";

  // Send the confirmation email after the redirect, and log only the outcome (no personal data).
  const confirm = (k, name) => waitUntil((async () => {
    const outcome = await sendConfirmation(env, { kind: k, to: email, name, link: new URL(`/me#${token}`, request.url).toString() });
    if (outcome !== "skipped") await env.DB.prepare("INSERT INTO events (at, kind, record_id) VALUES (?, ?, ?)").bind(new Date().toISOString(), `email.${outcome}`.slice(0, 60), id).run();
  })().catch(() => {}));

  if (kind === "volunteer") {
    const v = {
      name: text(d, "name", 120),
      country: pick(d, "country", COUNTRIES),
      city: text(d, "city", 120),
      skills: pickMany(d, "skills", VOLUNTEER.skills),
      availability: pick(d, "availability", VOLUNTEER.availability),
      languages: text(d, "languages", 200),
      affiliation: text(d, "affiliation", 200),
    };
    if (!v.name || !v.country || !v.city || !v.skills.length || !v.availability) return fail("missing");
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO volunteers (id, created_at, name, email, country, city, skills, availability, languages, affiliation, consent_contact, consent_share, source, token_hash)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`)
        .bind(id, now, v.name, email, v.country, v.city, JSON.stringify(v.skills), v.availability, v.languages || null, v.affiliation || null, yes(d, "consent_share"), source, tokenHash),
      env.DB.prepare("INSERT INTO events (at, kind, record_id) VALUES (?, 'volunteer.created', ?)").bind(now, id),
    ]);
    confirm("volunteer", v.name);
    return back(`/thanks?for=volunteer#${token}`);
  }

  if (kind === "partner") {
    const p = {
      org_name: text(d, "org_name", 160),
      org_type: pick(d, "org_type", PARTNER.org_type),
      website: text(d, "website", 200),
      countries: pickMany(d, "countries", COUNTRIES),
      regions: text(d, "regions", 300),
      offers: pickMany(d, "offers", PARTNER.offers),
      capacity: text(d, "capacity", 1000),
      contact_name: text(d, "contact_name", 120),
      contact_role: text(d, "contact_role", 120),
    };
    if (!p.org_name || !p.org_type || !p.countries.length || !p.offers.length || !p.contact_name) return fail("missing");
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO partners (id, created_at, org_name, org_type, website, countries, regions, offers, capacity, pilot_interest, contact_name, contact_role, email, consent_contact, source, token_hash)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`)
        .bind(id, now, p.org_name, p.org_type, p.website || null, JSON.stringify(p.countries), p.regions || null, JSON.stringify(p.offers), p.capacity || null, yes(d, "pilot_interest"), p.contact_name, p.contact_role || null, email, source, tokenHash),
      env.DB.prepare("INSERT INTO events (at, kind, record_id) VALUES (?, 'partner.created', ?)").bind(now, id),
    ]);
    confirm("partner", p.contact_name);
    return back(`/thanks?for=partner#${token}`);
  }

  return back("/");
}

export function onRequest() {
  return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
}
