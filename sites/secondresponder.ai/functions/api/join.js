// Onboarding for volunteers and partner organisations (Cloudflare Pages Function, D1 binding DB).
// Privacy by design: only the fields a response needs, allow-listed values, explicit consent,
// and a private link (token shown once, stored only as a hash) so people can see or delete their own record.

import { COUNTRIES, INDIA_STATES, LANGUAGES, VOLUNTEER, PARTNER, flat } from "../_options.js";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const text = (d, k, max = 200) => (d.get(k) || "").toString().replace(/\s+/g, " ").trim().slice(0, max);
const pick = (d, k, allowed) => { const v = text(d, k); return allowed.includes(v) ? v : ""; };
const pickMany = (d, k, allowed) => [...new Set(d.getAll(k).map(String).filter((v) => allowed.includes(v)))];
const yes = (d, k) => (d.get(k) || "").toString() === "yes" ? 1 : 0;
// Phone numbers: digits, spaces, dashes and a leading +, 8 to 15 digits. Indian numbers without a code get +91.
const phone = (d, k, country) => {
  const raw = text(d, k, 24);
  if (!raw) return "";
  if (!/^\+?[0-9 ()-]+$/.test(raw)) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  if (raw.startsWith("+")) return `+${digits}`;
  if (country === "India" && digits.length === 10) return `+91${digits}`;
  if (country === "India" && digits.length === 11 && digits.startsWith("0")) return `+91${digits.slice(1)}`;
  return digits;
};
// India: a state from the list. Elsewhere: a province or state in the person's own words.
const state = (d, country) => country === "India" ? pick(d, "state", INDIA_STATES) : text(d, "state_other", 120);
const json = (a) => a.length ? JSON.stringify(a) : null;

async function sha256(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function newToken() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function onRequestPost({ request, env }) {
  const back = (path) => Response.redirect(new URL(path, request.url).toString(), 303);
  let d;
  try { d = await request.formData(); } catch { return back("/"); }

  // Honeypot: people leave this empty, bots fill it in.
  if (text(d, "company-website")) return back("/thanks");

  const kind = text(d, "kind");
  const email = text(d, "email", 254).toLowerCase();
  const fail = (why) => back(`/${kind === "partner" ? "partner" : "volunteer"}?error=${why}`);
  if (!EMAIL.test(email)) return fail("email");
  if (!yes(d, "consent_contact")) return fail("consent");
  if (!env.DB) return new Response("Sign-ups are briefly unavailable. Please try again in a few minutes.", { status: 503 });

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const token = newToken();
  const tokenHash = await sha256(token);
  const source = text(d, "source", 40) || "web";

  if (kind === "volunteer") {
    const country = pick(d, "country", COUNTRIES);
    const langs = pickMany(d, "languages", LANGUAGES);
    const otherLangs = text(d, "languages_other", 120);
    const v = {
      name: text(d, "name", 120),
      phone: phone(d, "phone", country),
      country,
      state: state(d, country),
      city: text(d, "city", 120),
      skills: pickMany(d, "skills", flat(VOLUNTEER.skills)),
      certifications: pickMany(d, "certifications", VOLUNTEER.certifications),
      resources: pickMany(d, "resources", VOLUNTEER.resources),
      availability: pick(d, "availability", VOLUNTEER.availability),
      travel: pick(d, "travel", VOLUNTEER.travel),
      duration: pick(d, "duration", VOLUNTEER.duration),
      languages: [...langs, ...(otherLangs ? [otherLangs] : [])].join(", "),
      affiliation: text(d, "affiliation", 200),
    };
    if (v.phone === null) return fail("phone");
    if (!yes(d, "adult")) return fail("adult");
    if (!v.name || !v.country || !v.state || !v.city || !v.skills.length || !v.availability || !v.travel) return fail("missing");
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO volunteers (id, created_at, name, email, phone, whatsapp, country, state, city, skills, certifications, resources,
          availability, travel, duration, languages, affiliation, adult, consent_contact, consent_share, source, token_hash)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`)
        .bind(id, now, v.name, email, v.phone || null, v.phone ? yes(d, "whatsapp") : 0, v.country, v.state, v.city,
          JSON.stringify(v.skills), json(v.certifications), json(v.resources), v.availability, v.travel, v.duration || null,
          v.languages || null, v.affiliation || null, yes(d, "consent_share"), source, tokenHash),
      env.DB.prepare("INSERT INTO events (at, kind, record_id) VALUES (?, 'volunteer.created', ?)").bind(now, id),
    ]);
    return back(`/thanks?for=volunteer#${token}`);
  }

  if (kind === "partner") {
    const countries = pickMany(d, "countries", COUNTRIES);
    const home = countries.includes("India") ? "India" : countries[0];
    const p = {
      org_name: text(d, "org_name", 160),
      org_type: pick(d, "org_type", PARTNER.org_type),
      website: text(d, "website", 200),
      reg_type: pick(d, "reg_type", PARTNER.reg_type),
      reg_number: text(d, "reg_number", 60),
      darpan_id: text(d, "darpan_id", 30),
      registrations: pickMany(d, "registrations", PARTNER.registrations),
      countries,
      states: countries.includes("India") ? pickMany(d, "states", ["All of India", ...INDIA_STATES]) : [],
      regions: text(d, "regions", 300),
      offers: pickMany(d, "offers", flat(PARTNER.offers)),
      phases: pickMany(d, "phases", PARTNER.phases),
      hazards: pickMany(d, "hazards", PARTNER.hazards),
      capacity: text(d, "capacity", 1000),
      lead_time: pick(d, "lead_time", PARTNER.lead_time),
      contact_name: text(d, "contact_name", 120),
      contact_role: text(d, "contact_role", 120),
      contact_phone: phone(d, "contact_phone", home),
      alt_contact_name: text(d, "alt_contact_name", 120),
      alt_contact_phone: phone(d, "alt_contact_phone", home),
    };
    if (p.contact_phone === null || p.alt_contact_phone === null) return fail("phone");
    if (!p.org_name || !p.org_type || !p.countries.length || !p.offers.length || !p.contact_name || !p.contact_phone) return fail("missing");
    if (p.countries.includes("India") && !p.states.length) return fail("missing");
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO partners (id, created_at, org_name, org_type, website, reg_type, reg_number, darpan_id, registrations,
          countries, states, regions, offers, phases, hazards, capacity, lead_time, pilot_interest,
          contact_name, contact_role, email, contact_phone, whatsapp, alt_contact_name, alt_contact_phone,
          consent_contact, consent_public, source, token_hash)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`)
        .bind(id, now, p.org_name, p.org_type, p.website || null, p.reg_type || null, p.reg_number || null, p.darpan_id || null,
          json(p.registrations), JSON.stringify(p.countries), json(p.states), p.regions || null, JSON.stringify(p.offers),
          json(p.phases), json(p.hazards), p.capacity || null, p.lead_time || null, yes(d, "pilot_interest"),
          p.contact_name, p.contact_role || null, email, p.contact_phone, yes(d, "whatsapp"),
          p.alt_contact_name || null, p.alt_contact_phone || null, yes(d, "consent_public"), source, tokenHash),
      env.DB.prepare("INSERT INTO events (at, kind, record_id) VALUES (?, 'partner.created', ?)").bind(now, id),
    ]);
    return back(`/thanks?for=partner#${token}`);
  }

  return back("/");
}

export function onRequest() {
  return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
}
