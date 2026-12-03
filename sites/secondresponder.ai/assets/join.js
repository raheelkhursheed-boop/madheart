// Join page: show one form at a time, explain errors, and require at least one choice in each chip group.
(() => {
  const q = new URLSearchParams(location.search);
  const want = q.get("for") === "partner" ? "partner" : "volunteer";
  document.querySelectorAll("form[data-form]").forEach((f) => { f.hidden = f.dataset.form !== want; });
  document.querySelectorAll("[data-tab]").forEach((a) => {
    if (a.dataset.tab === want) a.setAttribute("aria-current", "page");
  });

  const errors = {
    email: "That email address doesn't look right. Please check it and try again.",
    consent: "Please tick the box that lets us contact you. We can't follow up without it.",
    missing: "A few required details were missing. Please fill in every field that isn't marked optional.",
  };
  const box = document.getElementById("error");
  if (errors[q.get("error")]) { box.textContent = errors[q.get("error")]; box.hidden = false; }

  document.querySelectorAll("form[data-form]").forEach((form) => {
    form.addEventListener("submit", (e) => {
      for (const set of form.querySelectorAll("fieldset")) {
        const boxes = set.querySelectorAll('input[type="checkbox"]');
        if (boxes.length && ![...boxes].some((b) => b.checked)) {
          e.preventDefault();
          box.textContent = `Please choose at least one option under "${set.querySelector("legend").firstChild.textContent.trim()}".`;
          box.hidden = false;
          box.scrollIntoView({ behavior: "smooth", block: "center" });
          return;
        }
      }
      const btn = form.querySelector("button[type=submit]");
      btn.disabled = true;
      btn.firstChild.textContent = "Sending ";
    });
  });
})();
