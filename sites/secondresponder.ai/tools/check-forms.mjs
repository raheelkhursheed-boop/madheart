// Checks that every choice offered in volunteer.html and partner.html is on the server's allow-list
// (functions/_options.js), and that every allow-listed value is offered. Run: node tools/check-forms.mjs
import { readFileSync } from "node:fs";
import { COUNTRIES, INDIA_STATES, LANGUAGES, VOLUNTEER, PARTNER, flat } from "../functions/_options.js";

const root = new URL("..", import.meta.url);
const want = {
  volunteer: {
    country: COUNTRIES, state: INDIA_STATES, travel: VOLUNTEER.travel, skills: flat(VOLUNTEER.skills),
    certifications: VOLUNTEER.certifications, resources: VOLUNTEER.resources, languages: LANGUAGES,
    availability: VOLUNTEER.availability, duration: VOLUNTEER.duration,
  },
  partner: {
    org_type: PARTNER.org_type, reg_type: PARTNER.reg_type, registrations: PARTNER.registrations,
    offers: flat(PARTNER.offers), lead_time: PARTNER.lead_time, phases: PARTNER.phases, hazards: PARTNER.hazards,
    countries: COUNTRIES, states: ["All of India", ...INDIA_STATES],
  },
};
const unesc = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
let bad = 0;
for (const [page, fields] of Object.entries(want)) {
  const html = readFileSync(new URL(`${page}.html`, root), "utf8");
  for (const [name, allowed] of Object.entries(fields)) {
    const boxes = [...html.matchAll(new RegExp(`name="${name}" value="([^"]*)"`, "g"))].map((m) => unesc(m[1]));
    const sel = html.match(new RegExp(`<select name="${name}"[^>]*>(.*?)</select>`));
    const opts = sel ? [...sel[1].matchAll(/<option(?: [^>]*)?>([^<]*)<\/option>/g)].map((m) => unesc(m[1])).filter((v) => v !== "Choose") : [];
    const offered = [...boxes, ...opts];
    const missing = allowed.filter((v) => !offered.includes(v));
    const extra = offered.filter((v) => !allowed.includes(v));
    if (missing.length || extra.length) { bad++; console.log(`${page}.html ${name}: missing ${JSON.stringify(missing)} extra ${JSON.stringify(extra)}`); }
  }
}
console.log(bad ? `${bad} field(s) out of step` : "Forms match the allow-lists.");
process.exit(bad ? 1 : 0);
