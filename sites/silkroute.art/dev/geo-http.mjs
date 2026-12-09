// The geo-block over HTTP, on the running local wrangler (needs --binding GEO_TEST=1). BASE=http://localhost:8799
const BASE = process.env.BASE;
let fails = 0, n = 0;
const check = (name, ok) => { n++; if (!ok) { fails++; console.log(`FAIL ${name}`); } };
const get = (p) => fetch(BASE + p, { redirect: "manual" });
for (const geo of ["IR", "CU", "KP", "SY", "UA-43", "UA-40", "UA-14", "UA-09"]) {
  for (const p of ["/", "/index.html", "/gallery.html", "/shop.css", "/favicon.svg", "/api/stage", "/admin/"]) {
    const r = await get(`${p}?geo=${geo}`);
    check(`${geo} ${p} → 451 (got ${r.status})`, r.status === 451 && (await r.text()).includes("isn't available in your region"));
  }
}
for (const geo of ["CA", "IN", "UA-30", "RU", "US"]) {
  const r = await get(`/?geo=${geo}`);
  check(`${geo} / → 200 (got ${r.status})`, r.status === 200);
}
check("home without geo → 200", (await get("/")).status === 200);
check("shop.css → 200", (await get("/shop.css")).status === 200);
check("api/stage → 200", (await get("/api/stage")).status === 200);
const wh = await fetch(BASE + "/api/webhooks/stripe?geo=IR", { method: "POST", body: "{}" });
check(`stripe webhook not geo-blocked (got ${wh.status})`, wh.status !== 451);
check("wrangler.toml hidden", (await get("/wrangler.toml")).status === 404);
check("functions source hidden", (await get("/functions/_middleware.js")).status === 404);
console.log(`${n - fails}/${n} geo HTTP checks passed`);
if (fails) process.exit(1);
