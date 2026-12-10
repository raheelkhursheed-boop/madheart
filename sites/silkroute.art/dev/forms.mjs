// Every form and path, in a real browser, with the messy input real people type.
// Run by dev/test.sh after the API checks (needs Playwright). Each check names what a person did.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const { chromium, devices } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE || "http://localhost:8799";
const LOG = process.env.LOG;
let passes = 0, failures = 0;
const check = (name, ok, detail) => {
  if (ok) { passes++; console.log(`  ok   ${name}`); }
  else { failures++; console.log(`  FAIL ${name}${detail !== undefined ? `\n       ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}` : ""}`); }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = Date.now().toString(36);

async function codeFor(email) {
  for (let i = 0; i < 60; i++) {
    const log = readFileSync(LOG, "utf8");
    const at = log.lastIndexOf(`To: ${email}`);
    const m = at >= 0 && /Your SilkRoute code: (\d{6})/.exec(log.slice(at));
    if (m) return m[1];
    await sleep(250);
  }
  throw new Error(`No code for ${email}`);
}
const admin = async (path, body) => {
  const r = await fetch(BASE + path, { method: body ? "POST" : "GET", headers: { origin: BASE, "content-type": "application/json" }, body: body && JSON.stringify(body) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};

// Fails the check if the page has script errors or scrolls sideways.
async function pageHealth(page, label, errors) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(`${label}: no sideways scroll`, wide <= 1, `${wide}px too wide`);
  check(`${label}: no script errors`, errors.length === 0, errors.join(" | "));
  errors.length = 0;
}
const visible = (page, sel) => page.locator(sel).isVisible().catch(() => false);
const textOf = (page, sel) => page.locator(sel).first().textContent({ timeout: 3000 }).catch(() => "");

async function main() {
  const browser = await chromium.launch();
  const errors = [];
  const newPage = async (ctx) => {
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    // Our own files must load; outside ones (Google Fonts, artists' images) can't be reached from the test machine.
    p.on("console", (m) => m.type() === "error" && !/status of 40[0-9]|Failed to load resource/.test(m.text()) && errors.push(m.text()));
    p.on("requestfailed", (r) => r.url().startsWith(BASE) && errors.push(`failed to load ${r.url()}`));
    p.on("response", (r) => r.url().startsWith(BASE) && r.status() >= 500 && errors.push(`${r.status()} from ${r.url()}`));
    return p;
  };

  // A big phone photo (4000×3000 JPEG), made in the browser.
  const scratch = await browser.newPage();
  const bigJpeg = Buffer.from(await scratch.evaluate(async () => {
    const c = document.createElement("canvas"); c.width = 4000; c.height = 3000;
    const g = c.getContext("2d");
    for (let i = 0; i < 400; i++) { g.fillStyle = `hsl(${i * 37 % 360},60%,${30 + i % 40}%)`; g.fillRect((i * 97) % 4000, (i * 53) % 3000, 300, 200); }
    const b = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.95));
    return [...new Uint8Array(await b.arrayBuffer())];
  }));
  await scratch.close();

  // Raheel's spec: the "Portfolio or Instagram" box takes a handle or a website in any common form.
  console.log("Portfolio or Instagram box, every variant (homepage)");
  const VARIANTS = [
    ["@raheelk", "@raheelk"], ["raheelk", "@raheelk"], ["@RaheelK", "@raheelk"], ["@ raheelk", "@raheelk"],
    ["instagram.com/raheelk", "@raheelk"], ["www.instagram.com/raheelk", "@raheelk"],
    ["https://www.instagram.com/raheelk/", "@raheelk"], ["https://instagram.com/raheelk?igsh=MXd2", "@raheelk"],
    ["raheel.khursheed", "@raheel.khursheed"], ["zoe_paints", "@zoe_paints"],
    ["raheelkhursheed.com", "https://raheelkhursheed.com"], ["www.raheelkhursheed.com", "https://www.raheelkhursheed.com"],
    ["WWW.RaheelKhursheed.COM", "https://www.raheelkhursheed.com"], ["  www.raheelkhursheed.com  ", "https://www.raheelkhursheed.com"],
    ["https://www.raheelkhursheed.com/", "https://www.raheelkhursheed.com"], ["http://raheelkhursheed.com", "http://raheelkhursheed.com"],
    ["raheelkhursheed.com/work", "https://raheelkhursheed.com/work"], ["raheelkhursheed.co.in", "https://raheelkhursheed.co.in"],
    ["www.raheelkhursheed.com.", "https://www.raheelkhursheed.com"], ["behance.net/raheel", "https://behance.net/raheel"],
  ];
  const GARBAGE = ["not a link", "raheel k", "javascript:alert(1)", "a@b.com", "@", "www."];
  {
    const ctx = await browser.newContext();
    const page = await newPage(ctx);
    await page.goto(BASE + "/");
    await page.waitForFunction(() => window.SRLinks, null, { timeout: 10000 }).catch(() => {});
    for (const [typed, shown] of VARIANTS) {
      await page.fill("#a-link", "");
      await page.locator("#a-link").pressSequentially(typed, { delay: 0 });
      const ok = await page.locator("#a-link").evaluate((e) => e.checkValidity());
      await page.locator("#a-name").focus();
      const after = await page.inputValue("#a-link");
      check(`accepts "${typed}" and shows ${shown}`, ok && after === shown, { ok, after });
    }
    for (const typed of GARBAGE) {
      await page.fill("#a-link", typed);
      const msg = await page.locator("#a-link").evaluate((e) => (e.checkValidity() ? "" : e.validationMessage));
      check(`refuses "${typed}" with a clear message`, /Instagram handle.*website/i.test(msg), msg);
    }
    await page.fill("#a-link", "raheel k");
    await page.locator("#a-name").focus();
    check("leaving a refused box shows the message under it and doesn't pull focus back",
      (await page.locator("#a-link + .link-msg").isVisible()) && (await page.evaluate(() => document.activeElement.id)) === "a-name");
    await page.screenshot({ path: process.env.SHOTS ? process.env.SHOTS + "/home-link-error.png" : "/dev/null" }).catch(() => {});
    await page.fill("#a-link", "@raheelk");
    check("fixing it hides the message", !(await page.locator("#a-link + .link-msg").isVisible()));
    // A refused link blocks sending and says why; a good one goes through and is stored as a full link.
    await page.fill("#a-name", "Link Tester"); await page.fill("#a-city", "Srinagar");
    await page.fill("#a-email", `links.${run}@example.com`); await page.check("#a-consent");
    await page.fill("#a-link", "raheel k");
    await page.click("#artists button[type=submit]");
    await sleep(500);
    check("sending with a refused link stays on the page", !/thanks/.test(page.url()), page.url());
    await page.fill("#a-link", "www.raheelkhursheed.com");
    await Promise.all([page.waitForURL(/thanks/, { timeout: 10000 }).catch(() => {}), page.click("#artists button[type=submit]")]);
    check("sending www.raheelkhursheed.com reaches the thank-you page", /thanks/.test(page.url()), page.url());
    await pageHealth(page, "homepage links", errors);
    await ctx.close();
  }

  for (const [label, ctxOpts] of [["desktop", { viewport: { width: 1280, height: 900 } }], ["phone", { ...devices["iPhone 13"] }]]) {
    console.log(`\nHomepage forms (${label})`);
    const ctx = await browser.newContext(ctxOpts);
    const page = await newPage(ctx);
    await page.goto(BASE + "/");
    await page.fill("#a-name", "  Zoë Ā'bdullah-Khan ");
    await page.fill("#a-city", "Srinagar, J&K");
    await page.fill("#a-email", `  Artist.${label}.${run}@Example.COM `);
    await page.fill("#a-link", "www.raheelkhursheed.com");
    check(`${label}: artist sign-up accepts www.… as a portfolio`, await page.locator("#a-link").evaluate((e) => e.checkValidity()));
    await page.fill("#a-link", "@zoe.paints");
    check(`${label}: artist sign-up accepts an @instagram handle`, await page.locator("#a-link").evaluate((e) => e.checkValidity()));
    check(`${label}: artist sign-up accepts an email with spaces and capitals`, await page.locator("#a-email").evaluate((e) => e.checkValidity()));
    await page.check("#a-consent");
    await Promise.all([page.waitForURL(/thanks/, { timeout: 10000 }).catch(() => {}), page.click("#artists button[type=submit]")]);
    check(`${label}: artist sign-up lands on the thank-you page`, /\/thanks(\.html)?\?for=artists/.test(page.url()), page.url());
    await pageHealth(page, `${label} homepage + thanks`, errors);

    // Custodian joins from the homepage and pastes the code straight from the email line.
    await page.goto(BASE + "/#first-access");
    const email = `Custodian.${label}.${run}@Example.COM`;
    await page.fill("#c-email", `  ${email}  `);
    await page.fill("#c-country", "india");
    await page.check("#c-consent");
    await page.click("#first-access button[type=submit]");
    await page.waitForSelector("#first-access .step2:not([hidden])", { timeout: 10000 }).catch(() => {});
    check(`${label}: joining asks for the code`, await visible(page, "#c-code"));
    const code = await codeFor(email.toLowerCase());
    await page.locator("#c-code").focus();
    await page.keyboard.insertText(`Your SilkRoute code: ${code.slice(0, 3)} ${code.slice(3)}`);
    await page.waitForURL(/\/account/, { timeout: 10000 }).catch(() => {});
    check(`${label}: a pasted code line with a space signs you in`, /\/account/.test(page.url()), page.url());
    await page.waitForSelector("#email:not(:empty)", { timeout: 10000 }).catch(() => {});
    check(`${label}: account shows the email in lower case`, (await textOf(page, "#email")) === email.toLowerCase(), await textOf(page, "#email"));
    check(`${label}: waitlisted custodian sees the waitlist note`, await visible(page, "#waitlist"));
    await pageHealth(page, `${label} account (waitlist)`, errors);

    // Details with accents and punctuation save and come back the same.
    await page.fill("#profile #name", "Zoë O'Brien-Ā");
    await page.fill("#profile #country", "Côte d'Ivoire");
    await page.click("#profile button[type=submit]");
    await page.waitForSelector("#saved:not([hidden])", { timeout: 5000 }).catch(() => {});
    await page.reload();
    await page.waitForSelector("#profile:not([hidden])", { timeout: 10000 }).catch(() => {});
    check(`${label}: accented name and country save`, (await page.inputValue("#profile #name")) === "Zoë O'Brien-Ā" && (await page.inputValue("#profile #country")) === "Côte d'Ivoire");
    check(`${label}: greeting uses the first name`, (await textOf(page, "#h")).includes("Zoë"));

    // Signing out and back in with a different capitalisation reaches the same account.
    await page.click("#out");
    await page.waitForURL(BASE + "/", { timeout: 10000 }).catch(() => {});
    await page.goto(BASE + "/account");
    await page.waitForURL(/\/signin/, { timeout: 10000 }).catch(() => {});
    check(`${label}: signed-out /account goes to sign in`, /\/signin/.test(page.url()), page.url());
    await page.fill("#email", email.toUpperCase());
    await page.click("form[data-auth] button[type=submit]");
    await page.waitForSelector(".step2:not([hidden])", { timeout: 10000 }).catch(() => {});
    await sleep(300);
    const code2 = await codeFor(email.toLowerCase());
    await page.fill("#code", ` ${code2} `);
    await page.waitForURL(/\/account/, { timeout: 10000 }).catch(() => {});
    await page.waitForSelector("#profile:not([hidden])", { timeout: 10000 }).catch(() => {});
    check(`${label}: signing in in CAPITALS reaches the same account`, (await page.inputValue("#profile #name").catch(() => "")) === "Zoë O'Brien-Ā");
    await pageHealth(page, `${label} sign in`, errors);

    // A wrong code says so, and the right one still works after it.
    await page.click("#out"); await page.waitForURL(BASE + "/", { timeout: 10000 }).catch(() => {});
    await page.goto(BASE + "/signin?next=%2Fgallery");
    await page.fill("#email", email);
    await page.click("form[data-auth] button[type=submit]");
    await page.waitForSelector(".step2:not([hidden])", { timeout: 10000 }).catch(() => {});
    await sleep(300);
    const code3 = await codeFor(email.toLowerCase());
    const wrong = String((Number(code3) + 1) % 1e6).padStart(6, "0");
    await page.fill("#code", wrong);
    await page.waitForSelector(".auth-err:not([hidden])", { timeout: 5000 }).catch(() => {});
    check(`${label}: a wrong code shows an error`, (await textOf(page, ".auth-err")).length > 0, await textOf(page, ".auth-err"));
    await page.fill("#code", code3);
    await page.waitForURL(/\/(gallery|account)/, { timeout: 10000 }).catch(() => {});
    check(`${label}: after sign-in, ?next= sends a waitlisted custodian on (gallery → account)`, /\/(gallery|account)/.test(page.url()), page.url());
    await ctx.close();
  }

  console.log("\nArtist submission form");
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await newPage(ctx);
  const artistEmail = `Painter.${run}@Example.com`;
  const fillArtist = async () => {
    await page.goto(BASE + "/submit");
    await page.fill("[name=name]", " Adil  Test ");
    await page.fill("[name=email]", ` ${artistEmail} `);
    await page.fill("[name=city]", "Srinagar");
    await page.fill("[name=country]", "India");
    await page.fill("[name=website]", "adil-test.example.com/portfolio");
    await page.fill("[name=instagram]", "https://www.instagram.com/adil.test/");
    await page.fill("[name=bio]", "Paints chinar leaves.\nWorks in Old City.");
    await page.check("[name=consent]");
  };
  const fillWork = async (vals) => {
    for (const [k, v] of Object.entries(vals)) await page.fill(`[data-f=${k}]`, v);
  };
  const send = async () => {
    await page.click("#send");
    await page.waitForFunction(() => !document.querySelector("#err").hidden || !document.querySelector("#done").hidden, null, { timeout: 30000 }).catch(() => {});
    return (await visible(page, "#done")) ? "done" : await textOf(page, "#err");
  };
  const work = { title: `Chinar ${run}`, year: "c. 2019", medium: "Oil on linen", height_cm: "60 cm", width_cm: "45,5", depth_cm: "", price: "$2,400.00", description: "Autumn on the Jhelum." };

  await page.goto(BASE + "/submit");
  await page.waitForFunction(() => window.SRLinks, null, { timeout: 10000 }).catch(() => {});
  for (const [field, typed, shown] of [["instagram", "raheelk", "@raheelk"], ["instagram", "@RaheelK", "@raheelk"], ["instagram", "https://www.instagram.com/raheelk/", "@raheelk"],
    ["website", "raheelkhursheed.com", "https://raheelkhursheed.com"], ["website", "www.raheelkhursheed.com", "https://www.raheelkhursheed.com"], ["website", "https://www.raheelkhursheed.com/", "https://www.raheelkhursheed.com"]]) {
    await page.fill(`[name=${field}]`, typed);
    await page.locator("[name=bio]").focus();
    check(`artist form ${field}: "${typed}" → ${shown}`, (await page.inputValue(`[name=${field}]`)) === shown, await page.inputValue(`[name=${field}]`));
  }
  // An artist sees their US-dollar price in their own currency as they type.
  await page.evaluate(() => localStorage.setItem("sr-currency", "INR"));
  await page.reload();
  await page.waitForSelector("[data-f=price]");
  const hint = page.locator("[data-f=price] ~ .local, label:has([data-f=price]) .local").first();
  for (const [typed, want] of [["$2,400", "That's about ₹2,00,000"], ["2.4k", "That's about ₹2,00,000"], ["2400 USD", "That's about ₹2,00,000"], ["15", "That's about ₹1,250"]]) {
    await page.fill("[data-f=price]", typed);
    await page.waitForFunction((w) => { const e = document.querySelector("label:has([data-f=price]) .local"); return e && !e.hidden && e.textContent === w; }, want, { timeout: 3000 }).catch(() => {});
    check(`artist price "${typed}" shows "${want}"`, (await hint.textContent()) === want && await hint.isVisible(), await hint.textContent());
  }
  await page.fill("[data-f=price]", "$2,400"); await page.locator("[data-f=medium]").focus();
  check("artist price \"$2,400\" is tidied to 2,400 (the box shows the $)", (await page.inputValue("[data-f=price]")) === "2,400", await page.inputValue("[data-f=price]"));
  for (const typed of ["", "abc", "₹2,00,000"]) {
    await page.fill("[data-f=price]", typed);
    await sleep(150);
    check(`artist price "${typed}" shows no conversion`, !(await hint.isVisible()));
  }
  await page.evaluate(() => localStorage.removeItem("sr-currency"));

  await fillArtist();
  await page.fill("[name=website]", "raheel k");
  await fillWork(work);
  await page.setInputFiles("input[type=file]", [{ name: "a.jpg", mimeType: "image/jpeg", buffer: bigJpeg }]);
  await page.waitForSelector(".thumb", { timeout: 15000 }).catch(() => {});
  await page.check("[data-f=human_made]");
  let res0 = await send();
  check("artist form: a broken website stops sending with a clear message", /website address/i.test(res0), res0);

  // Places our payment provider can't serve are named at once, before any photo is uploaded.
  await fillArtist();
  await page.fill("[name=country]", "Iran"); await page.locator("[name=bio]").focus();
  await page.waitForFunction(() => !document.querySelector("#place-err").hidden, null, { timeout: 3000 }).catch(() => {});
  check("typing Iran as the country shows the reason at once", /payment provider/i.test(await textOf(page, "#place-err")) && await visible(page, "#place-err"), await textOf(page, "#place-err"));
  await page.fill("[name=country]", "Canada"); await page.fill("[name=city]", "Tabriz, Iran"); await page.locator("[name=bio]").focus();
  await sleep(200);
  check("'Tabriz, Iran' in the city box is caught too", await visible(page, "#place-err"));
  await page.fill("[name=city]", "Toronto"); await page.locator("[name=bio]").focus();
  await sleep(200);
  check("the reason goes away for Toronto, Canada", !(await visible(page, "#place-err")));
  await page.fill("[name=country]", "Iran"); await page.fill("[name=city]", "");
  await fillWork(work);
  res0 = await send();
  check("sending with Iran as the country is refused with the reason", /payment provider/i.test(res0), res0);
  await page.fill("[name=country]", "");
  res0 = await send();
  check("sending with no country asks for it", /country/i.test(res0), res0);

  // The artist sees what a sale price means for them.
  await page.fill("[data-f=price]", "$2,400"); await page.locator("[data-f=medium]").focus();
  check("price box explains the sale price and the 70%", /What a custodian pays, before shipping\. You receive 70% of it\./.test(await textOf(page, ".price-note")));
  check("'$2,400' shows 'You receive about $1,680'", (await textOf(page, ".share")) === "You receive about $1,680" && await visible(page, ".share"), await textOf(page, ".share"));
  await page.fill("[data-f=price]", "2.4k");
  check("'2.4k' shows the same", (await textOf(page, ".share")) === "You receive about $1,680");
  await page.fill("[data-f=price]", "₹2,00,000");
  check("a price in rupees shows no 70% figure", !(await visible(page, ".share")));

  await fillArtist();
  await fillWork({ ...work, price: "₹2,00,000" });
  await page.setInputFiles("input[type=file]", [{ name: "IMG_0001.JPG", mimeType: "image/jpeg", buffer: bigJpeg }]);
  await page.waitForSelector(".thumb", { timeout: 15000 }).catch(() => {});
  check("a 4000×3000 phone photo is accepted and shown", await page.locator(".thumb").count() === 1);
  await page.check("[data-f=human_made]");
  let res = await send();
  check("a price in rupees is refused with a clear message", /US dollars/i.test(res), res);
  await fillWork({ price: "$2,400.00", height_cm: "24 in" });
  res = await send();
  check("a size in inches is refused with a clear message", /centimetres/i.test(res), res);
  await fillWork({ height_cm: "60 cm", year: "'19" });
  res = await send();
  check("a two-digit year is refused with a clear message", /four digits/i.test(res), res);
  await fillWork({ year: "c. 2019" });
  await page.evaluate(() => { document.querySelector("#err").hidden = true; });
  await page.setInputFiles("input[type=file]", [{ name: "IMG_0002.HEIC", mimeType: "image/heic", buffer: Buffer.from("not really heic") }]);
  await page.waitForFunction(() => !document.querySelector("#err").hidden, null, { timeout: 5000 }).catch(() => {});
  check("a photo the browser can't open is explained, not uploaded", /couldn't open/i.test(await textOf(page, "#err")) && await page.locator(".thumb").count() === 1, await textOf(page, "#err"));
  res = await send();
  check("messy but readable input is accepted", res === "done", res);
  const statusUrl = await textOf(page, "#link");
  check("the artist gets a private status link", /\/submission\?t=/.test(statusUrl), statusUrl);
  await pageHealth(page, "submit", errors);

  const list = (await admin("/admin/api/works")).data.works || [];
  const w = list.find((x) => x.title === `Chinar ${run}`);
  const full = w && (await admin(`/admin/api/works/${w.id}`)).data;
  const fw = full?.work || {};
  check("stored: c. 2019 → 2019, 60 cm → 60, 45,5 → 45.5, $2,400.00 → 2400",
    fw.year === 2019 && fw.height_cm === 60 && fw.width_cm === 45.5 && fw.asking_price_usd === 2400, fw);
  const artist = full?.artist || {};
  check("stored: website gets https://, Instagram URL becomes @handle, email in lower case, name trimmed",
    artist.website === "https://adil-test.example.com/portfolio" && artist.instagram === "@adil.test" && artist.email === artistEmail.toLowerCase() && artist.name === "Adil  Test".trim(), artist);
  const photo = full?.photos?.[0];
  check("the big photo was shrunk to 2400px JPEG before upload", photo && photo.content_type === "image/jpeg" && photo.bytes < 3e6, photo);

  if (statusUrl) {
    await page.goto(statusUrl);
    await page.waitForLoadState("networkidle");
    check("status page lists the work", (await page.textContent("body")).includes(`Chinar ${run}`));
    await pageHealth(page, "submission status", errors);
  }

  console.log("\nCurator desk");
  await page.goto(BASE + "/admin/");
  await page.waitForSelector(`.card:has-text("Chinar ${run}")`, { timeout: 10000 }).catch(() => {});
  await page.click(`.card:has-text("Chinar ${run}")`);
  await page.waitForSelector("#price_usd", { timeout: 10000 }).catch(() => {});
  check("curator sees the artist's price prefilled", (await page.inputValue("#price_usd").catch(() => "")) === "2400");
  check("'Email the artist' is ticked by default", await page.isChecked("#notify").catch(() => false));
  await page.fill("#price_usd", "2,500 USD");
  await page.fill("#ship_india_usd", "0");
  await page.fill("#ship_intl_usd", "$150");
  await page.click('[data-act="approve"]');
  await sleep(1500);
  let cur = (await admin(`/admin/api/works/${w?.id}`)).data.work || {};
  check("curator: '2,500 USD', '0' and '$150' are read correctly", cur.status === "approved" && cur.price_usd === 2500 && cur.ship_india_usd === 0 && cur.ship_intl_usd === 150, cur);
  await page.fill("#price_usd", "about 3000");
  await page.click('[data-act="publish"]');
  await sleep(1500);
  cur = (await admin(`/admin/api/works/${w?.id}`)).data.work || {};
  check("curator: an unreadable price is refused, not saved as blank", cur.status === "approved" && cur.price_usd === 2500, cur);
  check("curator: the refusal is shown", (await page.textContent("body")).match(/Gallery price/i) !== null);
  await page.fill("#price_usd", "2500");
  await page.click('[data-act="publish"]');
  await sleep(1500);
  cur = (await admin(`/admin/api/works/${w?.id}`)).data.work || {};
  check("curator publishes", cur.status === "published", cur);
  await pageHealth(page, "curator desk", errors);
  const art = ((await admin("/admin/api/artists")).data.artists || []).find((a) => a.email === artistEmail.toLowerCase());
  const pub = art && (await admin(`/admin/api/artists/${art.id}`, { statement: "Leaves fall; the river keeps them.", website: "adil-test.example.com", profile: "publish" })).data;
  check("curator publishes the artist page with a bare-domain website", pub?.artist?.website === "https://adil-test.example.com", pub);

  console.log("\nArtists desk");
  await page.goto(BASE + "/admin/artists");
  await page.waitForSelector(`.card:has-text("Adil Test")`, { timeout: 10000 }).catch(() => {});
  check("the artist is listed with their page live", /Page live/.test(await textOf(page, `.card:has-text("Adil Test")`)));
  await page.fill("#q", "srinag");
  check("search finds them by city", await page.locator(".card").count() >= 1 && await visible(page, `.card:has-text("Adil Test")`));
  await page.fill("#q", "nobody-by-this-name");
  check("a search with no match says so", /No artist matches/.test(await textOf(page, "#list")));
  await page.fill("#q", "");
  await page.click(`.card:has-text("Adil Test")`);
  await page.waitForSelector("#f-statement", { timeout: 10000 }).catch(() => {});
  check("their statement is loaded for editing", (await page.inputValue("#f-statement")) === "Leaves fall; the river keeps them.");
  check("the readiness list shows what's missing (no portrait yet)", await page.locator(".ready li:not(.done)").count() === 1 && /portrait/i.test(await textOf(page, ".ready li:not(.done)")));
  check("their work on the gallery is listed, linking to the works desk", await page.locator(`.wl a[href^="/admin/#work="]`).count() >= 1);
  await page.setInputFiles("#pic-file", [{ name: "IMG_4012.JPG", mimeType: "image/jpeg", buffer: bigJpeg }]);
  await page.waitForSelector("img.pic", { timeout: 15000 }).catch(() => {});
  check("a 4000×3000 phone portrait uploads and shows", await visible(page, "img.pic"));
  const picOk = await page.locator("img.pic").evaluate((i) => i.complete && i.naturalWidth > 0 && Math.max(i.naturalWidth, i.naturalHeight) <= 1600).catch(() => false);
  check("the portrait was shrunk to 1600px before upload", picOk);
  await page.fill("#f-website", "WWW.Adil-Test.example.com/");
  await page.fill("#f-instagram", "instagram.com/Adil.Test?igsh=xyz");
  await page.fill("#f-bio", "Born in Srinagar, 1988.\nTrained at the Institute of Music and Fine Arts.");
  await page.fill("#f-statement", "Leaves fall; the river keeps them.\n\nI paint what stays.");
  await page.click("#save");
  await sleep(1200);
  let ad = (await admin(`/admin/api/artists/${art?.id}`)).data.artist || {};
  check("saved: messy website and Instagram tidied, line breaks kept", ad.website === "https://www.adil-test.example.com" && ad.instagram === "@adil.test" && ad.statement.includes("\n\nI paint what stays."), ad);
  await page.fill("#f-slug", "Adil Test!");
  await page.click("#save");
  await sleep(1200);
  check("a page address with spaces is refused with a clear message", /lower-case letters/.test(await textOf(page, "#toast")), await textOf(page, "#toast"));
  await page.fill("#f-slug", ad.slug);
  await page.fill("#f-country", "Iran");
  await page.click("#save");
  await sleep(1200);
  check("changing the country to Iran warns", await page.locator(".notice.bad.warn").count() === 1, await textOf(page, "#detail"));
  check("and hides the live page, saying why", /now hidden/.test(await textOf(page, "#toast")) && (await admin(`/admin/api/artists/${art?.id}`)).data.artist?.profile_status === "hidden", await textOf(page, "#toast"));
  check("and Publish can't be pressed", await page.locator("#publish").isDisabled().catch(() => false));
  await page.fill("#f-country", "India");
  await page.click("#save");
  await sleep(1200);
  check("setting it back clears the warning", await page.locator(".notice.bad.warn").count() === 0);
  await page.click("#publish");
  await sleep(1200);
  check("Save and publish puts the page back live (portrait, biography and statement all there, so no question)", (await admin(`/admin/api/artists/${art?.id}`)).data.artist?.profile_status === "published" && /live/.test(await textOf(page, "#toast")), await textOf(page, "#toast"));
  await pageHealth(page, "artists desk", errors);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.waitForSelector("#f-name", { timeout: 10000 }).catch(() => {});
  check("on a phone the artist opens from the address (#id)", await visible(page, "#f-name"));
  await pageHealth(page, "artists desk on a phone", errors);
  await page.click("#back");
  check("and Back returns to the list", await visible(page, `.card:has-text("Adil Test")`));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE}/admin/#work=${w?.id}`);
  await page.waitForSelector("#price_usd", { timeout: 10000 }).catch(() => {});
  check("a work link from the Artists desk opens that work", (await textOf(page, "#detail h2")) === `Chinar ${run}`, await textOf(page, "#detail h2"));
  await page.goto(BASE + "/admin/members.html");
  await page.waitForLoadState("networkidle");
  await pageHealth(page, "members desk", errors);

  console.log("\nCustodian buys");
  const buyer = `buyer.${run}@example.com`;
  await page.goto(BASE + "/signin?next=" + encodeURIComponent("/gallery"));
  await page.goto(BASE + "/join");
  await page.fill("#email", buyer);
  await page.click("form[data-auth] button[type=submit]");
  await page.waitForSelector(".step2:not([hidden])", { timeout: 10000 }).catch(() => {});
  await sleep(300);
  await page.fill("#code", await codeFor(buyer));
  await page.waitForURL(/\/account/, { timeout: 10000 }).catch(() => {});
  const mem = ((await admin("/admin/api/members")).data.members || []).find((m) => m.email === buyer);
  await admin(`/admin/api/members/${mem?.id}`, { status: "approved", notify: false });

  await page.goto(BASE + "/gallery");
  await page.waitForSelector("#filters:not([hidden])", { timeout: 10000 }).catch(() => {});
  await page.fill("#filters [name=q]", `  chinar ${run.toUpperCase()}  `);
  await page.keyboard.press("Enter");
  await page.waitForSelector(`.w:has-text("Chinar ${run}")`, { timeout: 10000 }).catch(() => {});
  check("gallery search ignores spaces and capitals", await page.locator(`.w:has-text("Chinar ${run}")`).count() === 1);

  // Local currency: shown beside the dollar price, chosen once, remembered; dollars are what's charged.
  const rates = await (await fetch(BASE + "/api/rates")).json();
  check("rates API lists INR and suggests a currency", rates.rates.INR === 83.2 && rates.currencies.includes("INR") && typeof rates.suggested === "string", rates);
  const cardLocal = page.locator(`.w:has-text("Chinar ${run}") .local`);
  await page.waitForSelector("select[data-currency]:visible", { timeout: 5000 }).catch(() => {});
  await page.selectOption("select[data-currency]", "INR");
  await sleep(200);
  check("choosing rupees shows About ₹2,08,000 under $2,500", (await cardLocal.textContent()) === "About ₹2,08,000" && await cardLocal.isVisible(), await cardLocal.textContent());
  await page.selectOption("select[data-currency]", "EUR");
  await sleep(200);
  check("choosing euros shows About €2,300", /About €2,300/.test(await cardLocal.textContent()), await cardLocal.textContent());
  await page.selectOption("select[data-currency]", "USD");
  await sleep(200);
  check("choosing US dollars hides the extra line", !(await cardLocal.isVisible()));
  await page.selectOption("select[data-currency]", "INR");
  await page.reload();
  await page.waitForSelector(`.w:has-text("Chinar ${run}") .local:visible`, { timeout: 8000 }).catch(() => {});
  check("the choice is remembered after reload", (await cardLocal.textContent().catch(() => "")) === "About ₹2,08,000");
  await page.fill("#filters [name=q]", `chinar ${run}`);
  await page.keyboard.press("Enter");
  await page.waitForSelector(`.w:has-text("Chinar ${run}")`, { timeout: 10000 }).catch(() => {});
  await pageHealth(page, "gallery", errors);
  await page.click(`.w:has-text("Chinar ${run}") .pic`);
  await page.waitForSelector("#piece:not([hidden])", { timeout: 10000 }).catch(() => {});
  check("work page shows size from the messy input", (await textOf(page, "#facts")).includes("60 × 45.5 cm"), await textOf(page, "#facts"));
  await page.waitForSelector("#cost .local:visible", { timeout: 5000 }).catch(() => {});
  check("work page shows the price in rupees under the dollar price", (await textOf(page, "#cost")).includes("$2,500") && (await textOf(page, "#cost .local")) === "About ₹2,08,000", await textOf(page, "#cost"));
  check("work page has the currency picker set to rupees", (await page.inputValue("select[data-currency]").catch(() => "")) === "INR");
  await page.click("#buy");
  const ship = async (country) => {
    await page.fill("#ship [name=name]", "Zoë Buyer");
    await page.fill("#ship [name=line1]", "House 12, Lane 3, Rajbagh");
    await page.fill("#ship [name=city]", "Srinagar");
    await page.fill("#ship [name=postcode]", "190 008");
    await page.fill("#ship [name=phone]", "+91 98765 43210");
    await page.fill("#ship [name=country]", country);
  };
  for (const [typed, india] of [["india.", true], [" INDIA ", true], ["Republic of India", true], ["Bharat", true], ["IN", true], ["Indonesia", false], ["United States", false]]) {
    await ship(typed);
    const q = await textOf(page, "#quote");
    check(`quote for "${typed}" is ${india ? "within India ($0)" : "international ($150)"}`, india ? q.includes("within India") && q.includes("$2,500") && !q.includes("$2,650") : q.includes("$2,650"), q);
  }
  await ship("india.");
  await page.click("#ship button[type=submit]");
  await page.waitForSelector("#pay:not([hidden])", { timeout: 10000 }).catch(() => {});
  check("checkout shows the rupee estimate and says you pay in US dollars",
    (await textOf(page, "#order-sum")).includes("About ₹2,08,000") && /You pay in US dollars/.test(await textOf(page, "#order-sum")), await textOf(page, "#order-sum"));
  check("order total for 'india.' matches the quote ($2,500)", (await textOf(page, "#order-sum")).includes("$2,500") && !(await textOf(page, "#order-sum")).includes("$2,650"), await textOf(page, "#order-sum"));
  await page.click("#pay-x");
  await sleep(800);
  await page.click("#buy");
  await ship("United States");
  await page.click("#ship button[type=submit]");
  await page.waitForSelector("#pay:not([hidden])", { timeout: 10000 }).catch(() => {});
  check("let go, then hold again abroad: total includes $150 shipping", (await textOf(page, "#order-sum")).includes("$2,650"), await textOf(page, "#order-sum"));
  await page.click("#pay-go");
  await page.waitForSelector("#done:not([hidden])", { timeout: 10000 }).catch(() => {});
  check("payment completes", await visible(page, "#done"));
  await pageHealth(page, "work + checkout", errors);

  await page.goto(BASE + "/account");
  await page.waitForSelector("#orders-s:not([hidden])", { timeout: 10000 }).catch(() => {});
  const orders = await textOf(page, "#orders");
  check("account shows the paid order and the let-go hold", orders.includes("Paid, being prepared") && orders.includes("Let go"), orders);
  check("account shows order totals in rupees too", orders.includes("About ₹2,20,000"), orders);
  await pageHealth(page, "account (custodian)", errors);

  await page.goto(`${BASE}/artist?s=${pub?.artist?.slug}`);
  await page.waitForSelector("#who:not([hidden])", { timeout: 10000 }).catch(() => {});
  check("artist page links Instagram from a full URL", await page.locator('a[href="https://instagram.com/adil.test"]').count() === 1);
  check("artist page shows the portrait uploaded on the Artists desk", await page.locator("#pic").evaluate((i) => !i.hidden && i.complete && i.naturalWidth > 0).catch(() => false));
  check("artist page keeps the statement's paragraph break", (await textOf(page, "#statement")).includes("\n\nI paint what stays."));
  check("artist page shows the sold work as found its custodian", (await textOf(page, "#grid")).includes("Found its custodian"));
  await pageHealth(page, "artist page", errors);

  // Phone width for the buying pages too.
  const phone = await browser.newContext({ ...devices["iPhone 13"], storageState: await ctx.storageState() });
  const pp = await newPage(phone);
  for (const path of ["/gallery", `/work?id=${w?.id}`, "/account", `/artist?s=${pub?.artist?.slug}`, "/submit", "/signin", "/join", "/admin/"]) {
    await pp.goto(BASE + path);
    await pp.waitForLoadState("networkidle");
    if (process.env.SHOTS && path === "/gallery") await pp.locator(".cur").screenshot({ path: `${process.env.SHOTS}/phone-picker.png` }).catch(() => {});
    if (path.startsWith("/work")) check("sold work: no currency picker", !(await pp.locator("[data-currency-wrap]").isVisible()));
    if (process.env.SHOTS && path.startsWith("/work")) await pp.locator(".info").screenshot({ path: `${process.env.SHOTS}/phone-work-info.png` }).catch(() => {});
    await pageHealth(pp, `phone ${path}`, errors);
  }

  await browser.close();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
