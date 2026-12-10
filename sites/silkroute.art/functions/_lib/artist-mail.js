// Emails about artists' submissions: the artist's receipt (with their private link), a notice to the
// curator, and a note to the artist after each curatorial decision. Plain text, sent through Resend.
// Replies go to the curator's inbox (NOTIFY_EMAIL), so an artist can simply answer the email.
import { sendEmail, SIGN_OFF } from "./email.js";

const SITE = "https://silkroute.art";
const usd = (n) => "$" + Number(n).toLocaleString("en-US");
const hello = (name) => (name ? `Dear ${String(name).split(/\s+/)[0]},` : "Hello,");
const list = (titles) => titles.map((t) => `  · ${t}`).join("\n");

async function artistShareBps(db) {
  try {
    const row = await db.prepare("SELECT value FROM settings WHERE key = 'artist_share_bps'").first();
    const n = Number(row?.value);
    if (Number.isFinite(n) && n > 0 && n <= 10000) return n;
  } catch { /* settings not readable: use the agreed split */ }
  return 7000;
}

const toArtist = (env, artist, subject, text) =>
  sendEmail(env, { to: artist.email, subject, text, ...(env.NOTIFY_EMAIL ? { reply_to: env.NOTIFY_EMAIL } : {}) });

// After /api/submit. kind: "new" (first submission), "more" (more works from a known artist), "revised".
export async function submissionEmails(env, { artist, titles, kind }) {
  const link = `${SITE}/submission?t=${artist.token}`;
  const many = titles.length > 1;
  const jobs = [];
  if (artist.email) {
    const subject = kind === "revised" ? `Your revision is with the curator: ${titles[0]}`
      : many ? `Your ${titles.length} works are with the curator` : `Your work is with the curator: ${titles[0]}`;
    const lead = kind === "revised"
      ? `Thank you for revising "${titles[0]}". It is back with our curator.`
      : `Thank you for sending your work to SilkRoute. Our curator reads every submission, and we will write to you about ${many ? "each work" : "it"}:\n\n${list(titles)}`;
    jobs.push(toArtist(env, artist, subject, `${hello(artist.name)}

${lead}

Your private link shows where each work stands. It also lets you send more work, or revise a work if the curator asks for changes. Please keep it to yourself:
${link}

If you lose it, sign in at ${SITE}/signin with this email address and you will find it under your account.

If a work is selected, we will confirm its sale price and shipping with you before it goes on show. The sale price is what a custodian pays for the work; you receive 70% of it.

You can reply to this email with any question.

${SIGN_OFF}`));
  }
  if (env.NOTIFY_EMAIL) {
    const where = [artist.city, artist.country].filter(Boolean).join(", ");
    jobs.push(sendEmail(env, {
      to: env.NOTIFY_EMAIL,
      ...(artist.email ? { reply_to: artist.email } : {}),
      subject: `[SilkRoute artists] ${kind === "revised" ? "Revised" : many ? `${titles.length} new works` : "New work"} from ${artist.name || artist.email}`,
      text: `${artist.name || "An artist"}${where ? ` (${where})` : ""} ${kind === "revised" ? "sent back a revised work" : `sent ${many ? `${titles.length} works` : "a work"}`}:

${list(titles)}

Review on the curation desk: ${SITE}/admin/`,
    }));
  }
  const results = await Promise.allSettled(jobs);
  for (const r of results) if (r.status === "rejected") console.error("Submission email failed", r.reason);
}

// After a curator's decision on the desk. action: approve | request_changes | publish | decline.
// → the email that was sent, or null when this action sends none.
export async function decisionEmail(env, db, { action, work, artist }) {
  if (!artist?.email) return null;
  const link = `${SITE}/submission?t=${artist.token}`;
  const title = work.title;
  const note = work.note_to_artist ? `\n\nA note from the curator:\n${work.note_to_artist}` : "";
  let subject, body;
  if (action === "approve") {
    const share = Math.round((work.price_usd * (await artistShareBps(db))) / 10000);
    const ship = work.ship_intl_usd === 0 && work.ship_india_usd === 0 ? "Custodians pay nothing extra for shipping."
      : `Custodians pay shipping on top: ${usd(work.ship_india_usd)} within India and ${usd(work.ship_intl_usd)} elsewhere.`;
    subject = `"${title}" is selected for SilkRoute`;
    body = `We would like to show "${title}" on SilkRoute.

Sale price: ${usd(work.price_usd)}
You receive: ${usd(share)} (70% of the sale price)
${ship}${note}

If anything here is not right, please reply before we put the work on the gallery. Otherwise there is nothing for you to do; we will write again when it is on show.`;
  } else if (action === "request_changes") {
    subject = `A change to "${title}" before we go further`;
    body = `Our curator has looked at "${title}" and would like a change before going further.${note}

Open your private link and choose "Revise this work":
${link}`;
  } else if (action === "publish") {
    subject = `"${title}" is now on the SilkRoute gallery`;
    body = `"${title}" is now on show on the SilkRoute gallery, at ${usd(work.price_usd)}.

When a custodian buys it, we will write to you about packing and shipping. You can follow every work from your private link:
${link}`;
  } else if (action === "decline") {
    subject = `About "${title}"`;
    body = `Thank you for sending "${title}". After careful thought, it is not one we will show this time.${note}

This is about this one work, not your practice. You are welcome to send other work at any time from your private link:
${link}`;
  } else return null;
  const text = `${hello(artist.name)}\n\n${body}\n\n${SIGN_OFF}`;
  await toArtist(env, artist, subject, text);
  return { subject };
}
