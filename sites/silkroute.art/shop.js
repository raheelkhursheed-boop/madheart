// silkroute.art: small helpers shared by the gallery, work, artist and account pages.
window.SR = (() => {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const usd = (n) => (n == null ? "" : "$" + Number(n).toLocaleString("en-US"));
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
        ${"price_usd" in w ? (w.available ? `<p class="price">${w.price_usd ? usd(w.price_usd) : "Price on request"}</p>` : `<p class="price gone">${w.sold ? "Found its custodian" : "Being acquired by a custodian"}</p>`) : ""}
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

  return { esc, usd, size, api, say, card, wireSave, isIndia };
})();
