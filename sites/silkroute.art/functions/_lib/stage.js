// The launch stage decides who sees what. Raheel changes it from the admin desk
// (settings table, key launch_stage); LAUNCH_STAGE in wrangler.toml is only the fallback.
//   private  gallery and artist profiles for approved custodians; test payments only
//   preview  artist profiles public; approved custodians buy with live payments
//   public   everyone sees the gallery; anyone with an account can buy
export const STAGES = ["private", "preview", "public"];

export async function launchStage(env) {
  try {
    const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'launch_stage'").first();
    if (row && STAGES.includes(row.value)) return row.value;
  } catch {
    // settings table not there yet: fall through to the fallback
  }
  return STAGES.includes(env.LAUNCH_STAGE) ? env.LAUNCH_STAGE : "private";
}

const approved = (m) => Boolean(m) && m.status === "approved";

// Works with prices: approved custodians, or everyone once public.
export const canSeeGallery = (stage, member) => stage === "public" || approved(member);

// Artist profiles: public from the preview stage on.
export const canSeeArtists = (stage, member) => stage !== "private" || approved(member);

// Holding and buying a work. Paused accounts never can.
export const canBuy = (stage, member) =>
  Boolean(member) && member.status !== "paused" && (stage === "public" || approved(member));

// Real money moves only from the preview stage on.
export const livePayments = (stage) => stage !== "private";
