// Unit checks for the site-wide geo-block (functions/_lib/geo.js). Run: node dev/geo.mjs
import { blockedVisitor, blockedPage, GEO_EXEMPT } from "../functions/_lib/geo.js";
let fails = 0, n = 0;
const check = (name, got, want) => {
  n++;
  if (got !== want) { fails++; console.log(`FAIL ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); }
};
const blocked = [
  [{ country: "IR", city: "Tehran" }, "IR"], [{ country: "ir" }, "IR"], [{ country: "CU" }, "CU"],
  [{ country: "KP" }, "KP"], [{ country: "SY" }, "SY"],
  [{ country: "UA", regionCode: "43", region: "Crimea" }, "UA-43"], [{ country: "UA", regionCode: "40" }, "UA-40"],
  [{ country: "UA", regionCode: "14" }, "UA-14"], [{ country: "UA", regionCode: "09" }, "UA-09"],
  [{ country: "UA", regionCode: "UA-43" }, "UA-43"],
  [{ country: "UA", region: "Donetsk Oblast" }, "region"], [{ country: "UA", region: "Luhansk" }, "region"],
  [{ country: "UA", city: "Mariupol" }, "region"], [{ country: "UA", postalCode: "95000" }, "region"],
  [{ country: "RU", region: "Republic of Crimea", city: "Simferopol" }, "region"],
  [{ country: "RU", region: "Sevastopol" }, "region"], [{ country: "RU", postalCode: "295000" }, "region"],
  [{ country: "RU", region: "Donetsk People's Republic" }, "region"],
];
for (const [cf, want] of blocked) check(`blocks ${JSON.stringify(cf)}`, blockedVisitor(cf), want);
const allowed = [
  { country: "CA", region: "Ontario", city: "Toronto" }, { country: "IN", region: "Jammu and Kashmir", city: "Srinagar" },
  { country: "UA", regionCode: "30", region: "Kyiv City", city: "Kyiv", postalCode: "01001" },
  { country: "UA", regionCode: "46", region: "Lviv" }, { country: "UA" },
  { country: "RU", region: "Moscow", city: "Moscow", postalCode: "101000" },
  { country: "US", region: "California", city: "Sebastopol" }, { country: "GB" }, { country: "T1" }, { country: "XX" }, {}, null, undefined,
];
for (const cf of allowed) check(`allows ${JSON.stringify(cf)}`, blockedVisitor(cf), null);
check("webhook exempt", GEO_EXEMPT("/api/webhooks/stripe"), true);
check("checkout not exempt", GEO_EXEMPT("/api/checkout"), false);
check("home not exempt", GEO_EXEMPT("/"), false);
const page = blockedPage();
check("status 451", page.status, 451);
check("no-store", page.headers.get("Cache-Control"), "no-store");
const body = await page.text();
check("page names places", body.includes("Cuba, Iran, North Korea, Syria, or the Crimea, Donetsk and Luhansk regions of Ukraine"), true);
console.log(`${n - fails}/${n} geo checks passed`);
if (fails) process.exit(1);
