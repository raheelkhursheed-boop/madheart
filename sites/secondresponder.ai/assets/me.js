// See or delete your own record with your private link. The code is sent in a POST body, never a URL.
(() => {
  const $ = (id) => document.getElementById(id);
  const labels = {
    created_at: "Joined", name: "Name", org_name: "Organisation", org_type: "Type", website: "Website",
    reg_type: "Registered as", reg_number: "Registration number", darpan_id: "NGO Darpan ID", registrations: "Certificates",
    email: "Email", phone: "Mobile number", contact_phone: "Work phone", whatsapp: "Reachable on WhatsApp",
    country: "Country", countries: "Countries", state: "State or province", states: "States served",
    city: "District or city", regions: "Districts, cities or regions",
    skills: "Skills", certifications: "Training or certificates", resources: "Things you could lend",
    offers: "What you could offer", capacity: "What and how much", lead_time: "How fast you can mobilise",
    phases: "Response phases", hazards: "Disasters you respond to",
    availability: "How soon you could respond", travel: "How far you could travel", duration: "How long you could stay out",
    languages: "Languages", affiliation: "Organisation you volunteer with",
    contact_name: "Contact", contact_role: "Role", alt_contact_name: "Activation contact", alt_contact_phone: "Activation contact phone",
    adult: "18 or older", pilot_interest: "Open to a pilot",
    consent_contact: "May we contact you", consent_share: "May we share with a vetted partner during an activation",
    consent_public: "May we name you publicly as a partner",
    status: "Status",
  };
  const yesNo = (k) => k.startsWith("consent") || ["pilot_interest", "whatsapp", "adult"].includes(k);
  let token = "";

  async function call(action) {
    const r = await fetch("/api/me", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, action }) });
    return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) };
  }

  function show(rec) {
    const dl = $("fields");
    dl.textContent = "";
    for (const [k, label] of Object.entries(labels)) {
      if (!(k in rec) || rec[k] === null || rec[k] === "") continue;
      let v = rec[k];
      if (Array.isArray(v)) v = v.join(", ");
      else if (yesNo(k)) v = v ? "Yes" : "No";
      else if (k === "created_at") v = new Date(v).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
      const dt = document.createElement("dt"); dt.textContent = label;
      const dd = document.createElement("dd"); dd.textContent = v;
      dl.append(dt, dd);
    }
    $("record").hidden = false;
    $("lookup").hidden = true;
    $("me-lede").textContent = "This is everything we hold about you. Nothing else is kept.";
  }

  async function load(t) {
    token = (t.split("#").pop() || "").trim();
    $("me-error").hidden = true;
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) { $("me-error").textContent = "That link doesn't look complete. Please paste the whole thing."; $("me-error").hidden = false; return; }
    const r = await call("view");
    if (r.ok) { history.replaceState(null, "", location.pathname); show(r.data.record); }
    else { $("me-error").textContent = r.status === 404 ? "We couldn't find a record for that link. It may already have been deleted." : "Something went wrong. Please try again in a moment."; $("me-error").hidden = false; }
  }

  $("lookup").addEventListener("submit", (e) => { e.preventDefault(); load($("code").value); });
  $("del").addEventListener("click", () => { $("del-confirm").hidden = false; $("del-note").hidden = false; $("del").hidden = true; });
  $("del-confirm").addEventListener("click", async () => {
    const r = await call("delete");
    if (r.ok && r.data.deleted) {
      $("record").hidden = true;
      $("me-lede").textContent = "Your record has been deleted. We hold nothing more about you. Thank you for your time with us.";
    }
  });
  if (location.hash.length > 1) load(location.hash.slice(1));
})();
