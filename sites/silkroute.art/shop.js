// silkroute.art: small helpers shared by the gallery, work, artist and account pages.
window.SR = (() => {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const usd = (n) => (n == null ? "" : "$" + Number(n).toLocaleString("en-US", { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 }));
  const size = (s) => {
    const v = [s?.height, s?.width, s?.depth].filter((x) => x != null);
    return v.length ? v.join(" × ") + " cm" : "";
  };

  // JSON API call. 401 sends people to sign in and comes back here afterwards.
  async function api(path, { method = "GET", body, signin = true } = {}) {
    const r = await fetch(path, {
      method,
      credentials: "same-origin",
      ...(body !== undefined ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
    const d = await r.json().catch(() => ({}));
    if (r.status === 401 && signin) {
      location.replace("/signin?next=" + encodeURIComponent(location.pathname + location.search));
      throw Object.assign(new Error("signed out"), { quiet: true });
    }
    if (!r.ok) throw Object.assign(new Error(d.error || "Something went wrong. Please try again."), { status: r.status });
    return d;
  }

  const say = (el, msg, kind = "") => {
    el.className = "notice" + (kind ? " " + kind : "");
    el.textContent = msg;
    el.hidden = !msg;
  };

  // A work card for grids. w = a work from the API. Without prices (artist pages before the
  // gallery opens to the visitor) the card doesn't link to the work page, which they can't open yet.
  const card = (w, { saved = false, reason = "" } = {}) => {
    const href = "price_usd" in w ? `/work?id=${encodeURIComponent(w.id)}` : "";
    const wrap = (inner, cls = "") => (href ? `<a${cls ? ` class="${cls}"` : ""} href="${href}">${inner}</a>` : cls ? `<span class="${cls}">${inner}</span>` : inner);
    return `
    <article class="w">
      ${wrap(w.cover ? `<img loading="lazy" src="${esc(w.cover)}" alt="${esc(w.title)} by ${esc(w.artist.name)}">` : '<span class="ph"></span>', "pic")}
      ${reason ? `<p class="why">${esc(reason)}</p>` : ""}
      <h3>${wrap(`<i>${esc(w.title)}</i>${w.year ? ", " + esc(w.year) : ""}`)}</h3>
      <p>${w.artist.slug ? `<a href="/artist?s=${encodeURIComponent(w.artist.slug)}">${esc(w.artist.name)}</a>` : esc(w.artist.name)}${w.artist.city ? " · " + esc(w.artist.city) : ""}</p>
      <p>${[esc(w.medium), size(w.size_cm)].filter(Boolean).join(" · ")}</p>
      <div class="row">
        ${"price_usd" in w ? (w.available ? `<p class="price">${w.price_usd ? usd(w.price_usd) + `<small class="local" data-usd="${w.price_usd}" hidden></small>` : "Price on request"}</p>` : `<p class="price gone">${w.sold ? "Found its custodian" : "Being acquired by a custodian"}</p>`) : ""}
        ${"price_usd" in w ? `<button class="save${saved ? " on" : ""}" data-save="${esc(w.id)}" aria-pressed="${saved}">${saved ? "Saved" : "Save"}</button>` : ""}
      </div>
    </article>`;
  };

  // Wires every [data-save] button inside root to the shortlist. ids = Set of saved work ids.
  function wireSave(root, ids, onError) {
    root.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-save]");
      if (!b) return;
      const id = b.dataset.save;
      const on = !ids.has(id);
      b.disabled = true;
      try {
        if (on) await api("/api/shortlist", { method: "POST", body: { work_id: id } });
        else await api("/api/shortlist?work_id=" + encodeURIComponent(id), { method: "DELETE" });
        on ? ids.add(id) : ids.delete(id);
        root.querySelectorAll(`[data-save="${CSS.escape(id)}"]`).forEach((x) => {
          x.classList.toggle("on", on); x.textContent = on ? "Saved" : "Save"; x.setAttribute("aria-pressed", on);
        });
      } catch (x) { if (!x.quiet) onError?.(x.message); }
      b.disabled = false;
    });
  }

  // Same rule as functions/_lib/checkout.js isIndia, so the quote shown is the price charged.
  const INDIA_NAMES = ["india", "in", "ind", "bharat", "bharath", "hindustan", "भारत", "bharat ganarajya"];
  const isIndia = (country) => INDIA_NAMES.includes(String(country || "").normalize("NFKC").toLowerCase()
    .replace(/[.,;:()'"!]/g, " ").replace(/\s+/g, " ").trim().replace(/^(the )?republic of /, ""));

  // Approximate local prices. Prices are set and charged in US dollars; this only shows
  // "about ₹2,00,000" beside them. Any element with data-usd="2400" gets the local amount;
  // any <select data-currency> becomes the currency picker. The choice is remembered on this device.
  const local = (() => {
    let data = null, cur = "USD", loading = null;
    const NAMES = { USD: "US dollar", INR: "Indian rupee", PKR: "Pakistani rupee", AED: "UAE dirham", SAR: "Saudi riyal",
      QAR: "Qatari riyal", KWD: "Kuwaiti dinar", GBP: "British pound", EUR: "Euro", CHF: "Swiss franc", CAD: "Canadian dollar",
      AUD: "Australian dollar", SGD: "Singapore dollar", HKD: "Hong Kong dollar", JPY: "Japanese yen", TRY: "Turkish lira",
      KZT: "Kazakh tenge", UZS: "Uzbek som", KGS: "Kyrgyz som", TJS: "Tajik somoni", AFN: "Afghan afghani",
      AZN: "Azerbaijani manat", GEL: "Georgian lari", AMD: "Armenian dram", BDT: "Bangladeshi taka", LKR: "Sri Lankan rupee", NPR: "Nepalese rupee" };
    const store = { get: () => { try { return localStorage.getItem("sr-currency"); } catch { return null; } },
      set: (v) => { try { localStorage.setItem("sr-currency", v); } catch { /* private mode: fine */ } } };
    // Rounded to three significant figures: it's an estimate, and ₹1,99,680 reads as more exact than it is.
    const round = (n) => { if (n < 100) return Math.round(n); const p = 10 ** (Math.floor(Math.log10(n)) - 2); return Math.round(n / p) * p; };
    const format = (usdAmount, c = cur) => {
      if (!data || c === "USD" || !data.rates[c] || usdAmount == null || !(Number(usdAmount) > 0)) return "";
      const n = round(Number(usdAmount) * data.rates[c]);
      try {
        return new Intl.NumberFormat(c === "INR" ? "en-IN" : undefined, { style: "currency", currency: c, maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(n);
      } catch { return `${c} ${n.toLocaleString()}`; }
    };
    const paint = (root = document) => {
      root.querySelectorAll("[data-usd]").forEach((el) => {
        const key = `${cur}:${el.dataset.usd}`;
        if (el.dataset.painted === key) return; // already right; also stops the observer below from looping
        el.dataset.painted = key;
        const t = format(el.dataset.usd);
        el.textContent = t ? (el.dataset.prefix ?? "About ") + t : "";
        el.hidden = !t;
      });
      root.querySelectorAll("select[data-currency]").forEach((s) => {
        const wrap = s.closest("[data-currency-wrap]") || s;
        if (!data || data.currencies.length < 2 || wrap.dataset.off) { wrap.hidden = true; return; }
        if (!s.options.length) s.innerHTML = data.currencies.map((c) => `<option value="${c}">${c} · ${NAMES[c] || c}</option>`).join("");
        s.value = cur;
        (s.closest("[data-currency-wrap]") || s).hidden = false;
        if (!s.dataset.wired) { s.dataset.wired = "1"; s.addEventListener("change", () => { set(s.value); }); }
      });
    };
    const set = (c) => { if (data?.rates[c]) { cur = c; store.set(c); paint(); } };
    const load = () => loading || (loading = fetch("/api/rates", { credentials: "same-origin" }).then((r) => r.json()).then((d) => {
      if (!d || !d.rates || !Object.keys(d.rates).length) return null;
      data = d;
      const saved = store.get();
      cur = d.rates[saved] ? saved : d.rates[d.suggested] ? d.suggested : "USD";
      paint();
      return d;
    }).catch(() => null));
    // Pages render prices after their own API calls; new prices are painted as they appear.
    if (typeof document !== "undefined") {
      const start = () => {
        if (!document.querySelector("[data-usd], select[data-currency]") && !document.querySelector("main")) return;
        load();
        let queued = false;
        new MutationObserver(() => {
          if (queued || !data) return;
          queued = true;
          requestAnimationFrame(() => { queued = false; paint(); });
        }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-usd"] });
      };
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
    }
    return { load, paint, format, set, current: () => cur };
  })();

  return { esc, usd, size, api, say, card, wireSave, isIndia, local };
})();
