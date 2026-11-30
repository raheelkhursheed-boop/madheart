// silkroute.art: reads a website or Instagram handle the way people type it.
// One copy, used by the pages (<script type="module">) and by the server (functions import it),
// so what the form accepts is exactly what gets stored.
//
//   profileLink("@raheelk")                    → { kind: "instagram", handle: "raheelk", value: "https://instagram.com/raheelk" }
//   profileLink("instagram.com/raheelk/")      → the same
//   profileLink("www.raheelkhursheed.com")     → { kind: "website", value: "https://www.raheelkhursheed.com" }
//   profileLink("not a link")                  → { error: "…" }
//   profileLink("   ")                         → { value: null }

const LINK_ERROR = "Please enter your Instagram handle, like @yourname, or a website, like www.example.com.";
const WEB_ERROR = "Please enter a website address, like www.example.com.";
const HANDLE_ERROR = "Please enter your Instagram handle, like @yourname.";

// Endings that make "name.xyz" a website rather than an Instagram handle with a dot in it.
const TLDS = new Set(("com net org edu gov art arts io in co uk me info gallery studio design xyz app dev us ca au de fr it es nl " +
  "pk ae ir af kz uz tj kg tm az ge am tr ru ch se no dk fi pl pt be at ie nz sg jp cn hk tw kr id my ph th lk np bd mv " +
  "biz online site website store shop blog portfolio space world live page photo photography pics ink work works ltd " +
  "global media tv fm one pro digital agency academy center club news email foundation fund black red blue green").split(" "));

// Spaces, invisible characters and stray punctuation that come along when people copy a link.
const tidy = (v) => String(v ?? "").replace(/[​-‍﻿]/g, "").trim()
  .replace(/^[<("'‘“]+|[>)"'’”.,;:!]+$/g, "").trim();

const HANDLE = /^(?!\.)(?!.*\.\.)[a-z0-9._]{1,30}(?<!\.)$/;
const INSTAGRAM_URL = /^(?:https?:\/\/)?(?:www\.|m\.)?(?:instagram\.com|instagr\.am)\/([^/?#\s]+)\/?(?:[?#].*)?$/i;
const NOT_PROFILES = new Set(["p", "reel", "reels", "stories", "explore", "tv", "accounts", "direct"]);

export function instagramHandle(v) {
  const s = tidy(v);
  if (!s) return { value: null };
  let h = s;
  const m = INSTAGRAM_URL.exec(s);
  if (m) h = m[1];
  else if (/[/:]/.test(s)) return { error: HANDLE_ERROR };
  h = h.replace(/^@\s*/, "").toLowerCase();
  if (!HANDLE.test(h) || NOT_PROFILES.has(h)) return { error: HANDLE_ERROR };
  return { kind: "instagram", handle: h, value: `https://instagram.com/${h}` };
}

export function webUrl(v, max = 300) {
  let s = tidy(v);
  if (!s) return { value: null };
  if (/\s/.test(s)) return { error: WEB_ERROR };
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^:/]+:\d/.test(s)) return { error: WEB_ERROR }; // javascript:, mailto: …
    s = "https://" + s.replace(/^\/+/, "");
  }
  let u;
  try { u = new URL(s); } catch { return { error: WEB_ERROR }; }
  const host = u.hostname;
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password ||
      !/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(host) || host.split(".").some((p) => !p || p.startsWith("-") || p.endsWith("-"))) {
    return { error: WEB_ERROR };
  }
  const out = u.href.replace(/\/$/, u.pathname === "/" && !u.search && !u.hash ? "" : "/");
  return out.length > max ? { error: "That website address is too long." } : { kind: "website", value: out };
}

// Either one, for a single "Portfolio or Instagram" box.
export function profileLink(v) {
  const s = tidy(v);
  if (!s) return { value: null };
  if (/^(https?:\/\/)?(www\.?)?$/i.test(s)) return { error: LINK_ERROR };
  if (s.startsWith("@") || INSTAGRAM_URL.test(s)) {
    const r = instagramHandle(s);
    return r.error ? { error: LINK_ERROR } : r;
  }
  const looksLikeUrl = /[/:]/.test(s) || /^www\./i.test(s);
  if (!looksLikeUrl) {
    const last = s.includes(".") ? s.split(".").pop().toLowerCase() : "";
    if (!TLDS.has(last)) {
      const r = instagramHandle(s);
      if (!r.error) return r;
    }
  }
  const r = webUrl(s);
  return r.error ? { error: LINK_ERROR } : r;
}

// Pages: <input data-link="profile|website|instagram"> get a clear message as people type, and the
// normalised value when they leave the box, so they see exactly what will be saved.
if (typeof document !== "undefined") {
  const READERS = { profile: profileLink, website: webUrl, instagram: instagramHandle };
  const wire = (el) => {
    const read = READERS[el.dataset.link];
    if (!read || el.dataset.linkWired) return;
    el.dataset.linkWired = "1";
    // The message sits under the box (never a pop-up that pulls focus back while people fill other fields).
    const note = document.createElement("small");
    note.className = "link-msg"; note.setAttribute("role", "alert");
    note.style.cssText = "display:none;margin-top:6px;font-size:13px;line-height:1.4;color:#9b2c2c;font-weight:400;letter-spacing:0;text-transform:none";
    el.insertAdjacentElement("afterend", note);
    const show = (msg) => { note.textContent = msg || ""; note.style.display = msg ? "block" : "none"; };
    const check = () => { const r = read(el.value); el.setCustomValidity(r.error || ""); if (!r.error) show(""); return r; };
    el.addEventListener("input", check);
    el.addEventListener("blur", () => {
      const r = check();
      if (r.error) show(r.error);
      else if (r.value) el.value = r.kind === "instagram" ? "@" + r.handle : r.value;
    });
    el.addEventListener("invalid", () => show(el.validationMessage));
    check();
  };
  const all = () => document.querySelectorAll("input[data-link]").forEach(wire);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", all); else all();
  window.SRLinks = { profileLink, webUrl, instagramHandle, wire };
}
