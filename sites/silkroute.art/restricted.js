// Places SilkRoute can't sell to, under Stripe's terms on restricted jurisdictions (Stripe's restricted
// businesses list and its services agreement): Cuba, Iran, North Korea, Syria, and the Crimea (with
// Sevastopol), Donetsk and Luhansk regions of Ukraine.
//
// Checked three times, so no order from these places is ever kept:
//   1. the address typed in the shop: the work page says so as it is typed (this file is served as
//      /restricted.js), and api/checkout.js refuses it before a work is held;
//   2. Stripe's checkout page, whose shipping address list leaves these countries out (stripe.js);
//   3. the shipping AND billing addresses Stripe collected, when the payment is confirmed. Stripe can
//      limit shipping by country only, not by region, and can't limit billing at all, so a payment
//      from a restricted place is refunded at once and the order cancelled (apply-payment.js).
//
// Ukraine's regions are recognised by name (English, Ukrainian and Russian spellings), by city, and by
// postcode: Ukrainian postcodes 83xxx–87xxx (Donetsk), 91xxx–94xxx (Luhansk), 95xxx–98xxx (Crimea),
// 99xxx (Sevastopol), and the six-figure Russian-issued ones 283xxx–287xxx, 291xxx–299xxx. The whole
// of each oblast is blocked, not only the occupied part, which errs on the side of caution. A Ukrainian
// address needs a postcode, so its region can always be checked.

export const RESTRICTED_COUNTRIES = ["CU", "IR", "KP", "SY"];
export const RESTRICTED_PLACES = "Cuba, Iran, North Korea, Syria, or the Crimea, Donetsk and Luhansk regions of Ukraine";

// "Donets'k Oblast", "ДОНЕЦЬК", "Crimée" → "donetsk oblast", "донецьк", "crimee".
export function norm(s) {
  return String(s || "").normalize("NFKC").toLowerCase()
    .normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/['’ʼ`´]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/^the /, "");
}
const words = (s) => ` ${norm(s)} `;
const hasWord = (text, w) => words(text).includes(` ${w} `);
const hasStem = (text, stem) => words(text).includes(` ${stem}`);

// Names people type for each country, besides its ISO codes. Longer names match as words, so
// "Tehran, Iran" counts; two- and three-letter codes must be the whole field.
const COUNTRY_NAMES = {
  CU: { codes: ["cu", "cub"], names: ["cuba", "republic of cuba", "كوبا"] },
  IR: { codes: ["ir", "irn"], names: ["iran", "persia", "islamic republic of iran", "ایران", "إيران"] },
  KP: { codes: ["kp", "prk"], names: ["north korea", "dprk", "korea dpr", "democratic peoples republic of korea",
    "democratic people s republic of korea", "korea democratic peoples republic of", "조선", "북한", "조선민주주의인민공화국"] },
  SY: { codes: ["sy", "syr"], names: ["syria", "syrian arab republic", "سوريا", "سورية"] },
  UA: { codes: ["ua", "ukr"], names: ["ukraine", "ukraina", "україна", "украина"] },
  RU: { codes: ["ru", "rus"], names: ["russia", "russian federation", "rossiya", "россия", "российская федерация"] },
};
// → "IR", "UA", … or null for any other country.
export function countryCode(country) {
  const s = norm(country);
  if (!s) return null;
  for (const [code, { codes, names }] of Object.entries(COUNTRY_NAMES)) {
    if (codes.includes(s) || names.some((n) => s === norm(n) || hasWord(s, norm(n)))) return code;
  }
  return null;
}

// Region names, as word beginnings ("donetsk" also covers "Donetska", "Donetskaya"), in any country's
// region, city or country field. Short or ambiguous words must be whole words.
const REGION_STEMS = ["crimea", "crimee", "krym", "крым", "кримськ", "donetsk", "donezk", "донецк", "донецьк",
  "luhansk", "lugansk", "luhanska", "луганск", "луганськ", "sevastopol", "севастопол", "simferopol", "симферопол", "сімферопол"];
const REGION_WORDS = ["krim", "крим", "dnr", "lnr", "днр", "лнр"];
// ISO 3166-2 codes of the regions (UA-43 Crimea, UA-40 Sevastopol, UA-14 Donetsk, UA-09 Luhansk).
const UA_REGION_CODES = /^(ua )?(43|40|14|09)$/;
// Cities of the three regions, checked only for Ukrainian and Russian addresses (Sebastopol, California is fine).
const UA_CITIES = ["sebastopol", "mariupol", "маріуполь", "мариуполь", "horlivka", "gorlovka", "makiivka", "makeevka",
  "kramatorsk", "sloviansk", "slavyansk", "bakhmut", "artemivsk", "yenakiieve", "enakievo", "sievierodonetsk",
  "severodonetsk", "lysychansk", "lisichansk", "alchevsk", "kadiivka", "stakhanov", "rovenky", "antratsyt",
  "khrustalnyi", "krasnyi luch", "kerch", "керч", "yalta", "ялта", "yevpatoriia", "yevpatoria", "evpatoria", "feodosia",
  "feodosiia", "dzhankoi", "alushta", "sudak", "bakhchysarai", "bakhchisaray", "armiansk", "krasnoperekopsk",
  "volnovakha", "debaltseve", "toretsk", "druzhkivka", "kostiantynivka", "konstantinovka", "avdiivka", "myrnohrad",
  "dobropillia", "pokrovsk", "starobilsk", "svatove", "kreminna", "rubizhne", "shchastia", "sorokyne", "krasnodon"];

function regionByPostcode(code, postcode) {
  const digits = String(postcode || "").replace(/\s+/g, "");
  if (code === "UA" && /^\d{5}$/.test(digits)) {
    const p = Number(digits.slice(0, 2));
    return (p >= 83 && p <= 87) || (p >= 91 && p <= 99);
  }
  if ((code === "UA" || code === "RU") && /^\d{6}$/.test(digits)) {
    const p = Number(digits.slice(0, 3));
    return (p >= 283 && p <= 287) || (p >= 291 && p <= 299);
  }
  return false;
}

// address: { country (name or ISO code), region?, city?, postcode? }
// → null when SilkRoute may sell there, or { code, why } when it may not.
// why: "country" | "region" | "postcode-needed" (a Ukrainian address without a postcode).
export function restrictedAddress(address) {
  if (!address) return null;
  const { country, region, city, postcode } = address;
  const code = countryCode(country);
  if (RESTRICTED_COUNTRIES.includes(code)) return { code, why: "country" };
  const fields = [country, region, city];
  const named = fields.some((f) => REGION_STEMS.some((s) => hasStem(f, norm(s))) || REGION_WORDS.some((w) => hasWord(f, norm(w))));
  if (named) return { code: code || "UA", why: "region" };
  if (code === "UA" || code === "RU") {
    if (regionByPostcode(code, postcode)) return { code, why: "region" };
    if (code === "UA" && UA_REGION_CODES.test(norm(region))) return { code, why: "region" };
    if (code === "UA" && UA_CITIES.some((c) => hasWord(city, norm(c)) || hasWord(region, norm(c)))) return { code, why: "region" };
    if (code === "UA" && !String(postcode || "").trim()) return { code, why: "postcode-needed" };
  }
  return null;
}

// What the custodian is told when the shop refuses an address.
export function refusal(r) {
  if (r.why === "postcode-needed") return "Please add the postcode, which we need for every address in Ukraine.";
  return `We're sorry, we can't sell or ship to this address. Under our payment provider's terms, SilkRoute can't accept orders from ${RESTRICTED_PLACES}.`;
}

// Artists: SilkRoute can't show or sell work from artists based in these places either.
// artist: { country, city } as the artist typed them. → true when the artist can't be onboarded.
// (Ukraine and Russia without a postcode are fine here: an artist's profile has no postcode.)
// Cities only in restricted countries, for an artist who names the city and not the country.
const ARTIST_CITIES = ["tehran", "tabriz", "isfahan", "esfahan", "shiraz", "mashhad", "qom", "karaj", "تهران", "تبریز",
  "pyongyang", "aleppo", "homs", "latakia", "damascus syria", "havana cuba"];
export function restrictedArtist(artist) {
  if (!artist) return false;
  const r = restrictedAddress({ country: artist.country, city: artist.city, postcode: "-" });
  if (r && r.why !== "postcode-needed") return true;
  // "Tabriz, Iran" typed in the city box, or a city that is only in a restricted country.
  if (RESTRICTED_COUNTRIES.includes(countryCode(artist.city))) return true;
  return ARTIST_CITIES.some((c) => hasWord(artist.city, norm(c)) || hasWord(artist.country, norm(c)));
}
export const ARTIST_REFUSAL = `We're sorry. Under our payment provider's terms, SilkRoute can't show or sell work by artists based in ${RESTRICTED_PLACES}.`;
