// Confirmation emails through Cloudflare Email Service (REST API).
// Pages Functions have no send_email binding, so this calls the REST API with a scoped token.
// Needs two settings on the Pages project: CF_ACCOUNT_ID (variable) and EMAIL_API_TOKEN (secret).
// If either is missing, nothing is sent and sign-ups still work.

const FROM = "Second Responder <hello@secondresponder.ai>";
const REPLY_TO = "privacy@secondresponder.ai";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function content(kind, name, link) {
  const hello = name ? `Hi ${name},` : "Hello,";
  const intro = kind === "partner"
    ? "Thank you for offering your organisation to Second Responder. Someone from our team will reply personally to set up a short call."
    : "Thank you for joining the Second Responder volunteer roster. We'll be in touch as we launch where you are, so you're ready before the next disaster, not after it.";
  const subject = kind === "partner" ? "Thanks for joining Second Responder" : "You're on the Second Responder roster";
  const text = [
    hello, "", intro, "",
    "Your private link lets you see or delete everything you shared, at any time:", link, "",
    "It works without a password, so keep this email safe and don't forward it.",
    "To stop hearing from us, open the link and delete your record, or reply to this email.", "",
    "If a life is in danger right now, call your local emergency number.", "",
    "Second Responder · secondresponder.ai",
  ].join("\n");
  const html = `<!doctype html><html><body style="margin:0;background:#f4f6fa;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#0f1b33">
<div style="max-width:560px;margin:0 auto;padding:32px 24px">
<p style="font-weight:600;margin:0 0 24px">Second Responder</p>
<div style="background:#fff;border:1px solid #dfe4ee;border-radius:14px;padding:28px">
<p style="margin:0 0 14px">${esc(hello)}</p>
<p style="margin:0 0 20px;line-height:1.55">${esc(intro)}</p>
<p style="margin:0 0 12px;line-height:1.55">Your private link lets you see or delete everything you shared, at any time:</p>
<p style="margin:0 0 20px"><a href="${esc(link)}" style="display:inline-block;background:#2f5bea;color:#fff;text-decoration:none;padding:11px 20px;border-radius:999px;font-weight:600">See or delete my details</a></p>
<p style="margin:0;color:#4a5670;font-size:14px;line-height:1.5">It works without a password, so keep this email safe and don't forward it. To stop hearing from us, open the link and delete your record, or reply to this email.</p>
</div>
<p style="color:#4a5670;font-size:13px;margin:20px 0 0">If a life is in danger right now, call your local emergency number.</p>
</div></body></html>`;
  return { subject, text, html };
}

export async function sendConfirmation(env, { kind, to, name, link }) {
  if (!env.EMAIL_API_TOKEN || !env.CF_ACCOUNT_ID) return "skipped";
  const { subject, text, html } = content(kind, name, link);
  try {
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/email/sending/send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.EMAIL_API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, to, subject, text, html, headers: { "Reply-To": REPLY_TO } }),
    });
    const j = await r.json().catch(() => ({}));
    return j.success ? "sent" : `failed:${(j.errors && j.errors[0] && j.errors[0].code) || r.status}`;
  } catch {
    return "failed:network";
  }
}
