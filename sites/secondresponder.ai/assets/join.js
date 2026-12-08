// Volunteer and partner sign-up: explain errors, require a choice in key chip groups,
// and switch between Indian states and free-text provinces as the country changes.
(() => {
  const q = new URLSearchParams(location.search);

  // Old links (/join?for=partner) go to the new pages.
  if (document.body.dataset.page === "join" && q.get("for")) {
    const to = q.get("for") === "partner" ? "/partner" : "/volunteer";
    const err = q.get("error");
    location.replace(to + (err ? `?error=${encodeURIComponent(err)}` : "") + "#form");
    return;
  }

  const form = document.querySelector("form[data-form]");
  if (!form) return;
  const box = document.getElementById("error");
  const say = (msg, el) => {
    box.textContent = msg;
    box.hidden = false;
    (el || box).scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const errors = {
    email: "That email address doesn't look right. Please check it and try again.",
    consent: "Please tick the box that lets us contact you. We can't follow up without it.",
    phone: "That phone number doesn't look right. Use digits only, with the country code if you're outside India.",
    adult: "Please confirm you are 18 or older. Under 18? You can help through your school or college NSS or NCC unit.",
    missing: "A few required details were missing. Please fill in every field that isn't marked optional.",
  };
  if (errors[q.get("error")]) say(errors[q.get("error")], document.getElementById("form"));

  const show = (el, on) => {
    el.hidden = !on;
    el.querySelectorAll("input,select,textarea").forEach((i) => { i.disabled = !on; });
  };

  // Volunteer: one country. India gets the state list; elsewhere a free-text province or state.
  const country = form.querySelector("[data-country]");
  if (country) {
    const sync = () => {
      const india = country.value === "India";
      form.querySelectorAll("[data-for-india]").forEach((el) => show(el, india));
      form.querySelectorAll("[data-for-elsewhere]").forEach((el) => show(el, !india));
    };
    country.addEventListener("change", sync);
    sync();
  }

  // Partner: several countries. Indian states appear only when India is ticked.
  const countries = form.querySelectorAll('input[name="countries"]');
  if (countries.length) {
    const sync = () => {
      const india = [...countries].some((c) => c.checked && c.value === "India");
      form.querySelectorAll("[data-for-india]").forEach((el) => show(el, india));
    };
    countries.forEach((c) => c.addEventListener("change", sync));
    sync();
  }

  // "All of India" and individual states are either/or.
  const all = form.querySelector('input[name="states"][value="All of India"]');
  if (all) {
    const states = form.querySelectorAll('input[name="states"]:not([value="All of India"])');
    all.addEventListener("change", () => { if (all.checked) states.forEach((s) => { s.checked = false; }); });
    states.forEach((s) => s.addEventListener("change", () => { if (s.checked) all.checked = false; }));
  }

  // WhatsApp only makes sense once there's a number.
  form.querySelectorAll("[data-needs]").forEach((cb) => {
    const src = form.querySelector(`[name="${cb.dataset.needs}"]`);
    const sync = () => { cb.disabled = !src.value.trim(); if (cb.disabled) cb.checked = false; };
    src.addEventListener("input", sync);
    sync();
  });

  form.addEventListener("submit", (e) => {
    for (const set of form.querySelectorAll("fieldset[data-required]")) {
      if (set.hidden) continue;
      const boxes = set.querySelectorAll('input[type="checkbox"]');
      if (![...boxes].some((b) => b.checked)) {
        e.preventDefault();
        say(`Please choose at least one option under "${set.querySelector("legend").firstChild.textContent.trim()}".`, set);
        return;
      }
    }
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    btn.firstChild.textContent = "Sending ";
  });
})();
