// Admin review of sign-ups. Data comes only from /admin/api/*, which checks the Cloudflare Access token.
// Everything is rendered with textContent: sign-up fields are untrusted input.
(() => {
  const $ = (id) => document.getElementById(id);
  const STATUSES = {
    partners: ["new", "in-conversation", "vetted", "active", "inactive"],
    volunteers: ["new", "contacted", "verified", "standby", "inactive"],
  };
  const FIELDS = {
    partners: [
      ["org_type", "Type"], ["countries", "Countries"], ["regions", "Regions"], ["offers", "Offers"],
      ["capacity", "Capacity"], ["pilot_interest", "Open to a pilot"], ["website", "Website"],
      ["contact_name", "Contact"], ["contact_role", "Role"], ["email", "Email"],
      ["consent_contact", "May contact"], ["source", "Source"],
    ],
    volunteers: [
      ["email", "Email"], ["country", "Country"], ["city", "City or district"], ["skills", "Skills"],
      ["availability", "Availability"], ["languages", "Languages"], ["affiliation", "Volunteers with"],
      ["consent_contact", "May contact"], ["consent_share", "May share with a vetted partner"], ["source", "Source"],
    ],
  };
  const TITLE = { partners: "org_name", volunteers: "name" };
  let type = "partners";
  let records = [];

  const fmtDate = (s) => new Date(s).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const fmt = (k, v) => {
    if (Array.isArray(v)) return v.join(", ");
    if (k.startsWith("consent") || k === "pilot_interest") return v ? "Yes" : "No";
    return String(v);
  };
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

  function safeUrl(v) {
    try { const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`); return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; }
  }

  function card(r) {
    const status = el("select", { ariaLabel: "Status" });
    for (const s of STATUSES[type]) status.append(el("option", { value: s, textContent: s, selected: s === r.status }));
    const saved = el("span", { className: "saved", hidden: true, textContent: "Saved" });
    status.addEventListener("change", async () => {
      status.disabled = true; saved.hidden = true;
      const res = await fetch("/admin/api/status", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type, id: r.id, status: status.value }) }).catch(() => null);
      status.disabled = false;
      if (res && res.ok) { r.status = status.value; saved.hidden = false; renderSummary(); }
      else { status.value = r.status; showError("Couldn't save the status. Your Access session may have expired: reload the page."); }
    });

    const dl = el("dl");
    for (const [k, label] of FIELDS[type]) {
      const v = r[k];
      if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) continue;
      let dd;
      if (k === "email") dd = el("dd", {}, el("a", { href: `mailto:${v}`, textContent: v }));
      else if (k === "website" && safeUrl(v)) dd = el("dd", {}, el("a", { href: safeUrl(v), textContent: v, rel: "noopener noreferrer", target: "_blank" }));
      else dd = el("dd", { textContent: fmt(k, v) });
      dl.append(el("dt", { textContent: label }), dd);
    }
    return el("article", { className: "rec" },
      el("div", { className: "h" },
        el("h2", { textContent: r[TITLE[type]] || "(no name)" }),
        el("span", { className: "when", textContent: fmtDate(r.created_at) }),
        el("span", { className: "st" }, saved, status)),
      dl);
  }

  function filtered() {
    const q = $("q").value.trim().toLowerCase();
    const st = $("status-filter").value;
    return records.filter((r) => (!st || r.status === st) && (!q || Object.entries(r).some(([k, v]) => k !== "id" && v !== null && fmt(k, v).toLowerCase().includes(q))));
  }

  function renderSummary() {
    const by = {};
    for (const r of records) by[r.status] = (by[r.status] || 0) + 1;
    $("summary").textContent = `${records.length} total · ` + STATUSES[type].map((s) => `${s} ${by[s] || 0}`).join(" · ");
  }

  function render() {
    const list = $("list");
    list.textContent = "";
    const rows = filtered();
    if (!rows.length) list.append(el("p", { className: "empty", textContent: records.length ? "Nothing matches that filter." : `No ${type} have signed up yet.` }));
    else for (const r of rows) list.append(card(r));
  }

  function showError(msg) { $("err").textContent = msg; $("err").hidden = !msg; }

  async function load() {
    showError("");
    $("status-filter").textContent = "";
    $("status-filter").append(el("option", { value: "", textContent: "All statuses" }), ...STATUSES[type].map((s) => el("option", { value: s, textContent: s })));
    const res = await fetch(`/admin/api/signups?type=${type}`, { headers: { Accept: "application/json" } }).catch(() => null);
    if (!res || !res.ok) { records = []; render(); showError(res && res.status === 403 ? "Not authorised. Sign in again through Cloudflare Access." : "Couldn't load sign-ups. Try Refresh."); return; }
    const data = await res.json();
    records = data.records;
    $("n-partners").textContent = data.counts.partners;
    $("n-volunteers").textContent = data.counts.volunteers;
    if (records.length >= data.limit) showError(`Showing the newest ${data.limit} only.`);
    renderSummary();
    render();
  }

  document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => {
    type = b.dataset.type;
    document.querySelectorAll(".tabs button").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
    $("q").value = "";
    load();
  }));
  $("q").addEventListener("input", render);
  $("status-filter").addEventListener("change", render);
  $("reload").addEventListener("click", load);
  load();
})();
