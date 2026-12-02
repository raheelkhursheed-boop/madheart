// Shows the private manage link once, then removes the code from the address bar and history.
(() => {
  const who = new URLSearchParams(location.search).get("for");
  const token = location.hash.slice(1);
  if (who === "partner") {
    document.getElementById("t-label").textContent = "Partner";
    document.getElementById("t-h1").innerHTML = "Thank you. We'll be <em>in touch</em>";
    document.getElementById("t-lede").textContent = "Someone from Second Responder will reply personally to set up a short call about how your organisation could take part.";
  } else if (who === "volunteer") {
    document.getElementById("t-label").textContent = "Volunteer";
    document.getElementById("t-h1").innerHTML = "You're on the <em>roster</em>";
  }
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return;
  const link = `${location.origin}/me#${token}`;
  const input = document.getElementById("mylink");
  input.value = link;
  document.getElementById("linkbox").hidden = false;
  history.replaceState(null, "", location.pathname + location.search);
  input.addEventListener("focus", () => input.select());
  document.getElementById("copy").addEventListener("click", async (e) => {
    try { await navigator.clipboard.writeText(link); } catch { input.select(); document.execCommand && document.execCommand("copy"); }
    e.currentTarget.textContent = "Copied";
  });
})();
