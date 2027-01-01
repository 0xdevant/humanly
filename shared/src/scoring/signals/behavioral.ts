import type { Signal } from "../signal.js";
import { clamp01 } from "../signal.js";

/**
 * Behavioral signals read account shape rather than text, which makes them the
 * least biased family — they say nothing about how a person writes.
 *
 * Most of them need metadata the DOM does not expose (account age, post
 * counts, follower ratios). Those return `null` rather than guessing, so they
 * sit inert until XHR interception or server-side enrichment supplies the
 * fields, at which point they start contributing with no other change. A
 * signal that guessed from missing data would be worse than one that abstains.
 */

/**
 * Machine-issued handle shapes — the long digit tail a signup form hands out
 * when every name you wanted was taken.
 *
 * In a sample of 82 replies, ten of the eleven handles flagged by the
 * earlier rule had ordinary short numeric suffixes.
 *
 * Two things were wrong. The trailing-digit curve started at two digits, where
 * essentially every hit is human; a platform's generated handles run to eight
 * or more. And a digit-density term fired on any short name with a number in
 * it, which is the same false positive by another route — it is gone rather
 * than retuned, because auto-generated handles put their digits at the end and
 * the trailing test already covers them.
 *
 * This is also a fairness fix, not only an accuracy one: a numbered handle
 * means someone found their preferred name taken, which is more common the
 * further you are from the platform's earliest users.
 */
export const handlePattern: Signal = {
  id: "behavioral.handle_pattern",
  family: "behavioral",
  weight: 15,
  rationale:
    "Bulk-registered accounts accept the handle the signup form offers, which " +
    "carries a long digit tail. Short numbers are ordinary and score nothing.",

  detect(post, _ctx) {
    const handle = post.authorHandle;
    if (!handle) return null;

    const trailing = handle.match(/\d+$/)?.[0]?.length ?? 0;
    // Nothing below six digits registers at all. Six is already generous —
    // every human handle in the captured sample topped out at four.
    const strength = clamp01((trailing - 5) / 5);
    if (strength <= 0) return null;

    return { strength, evidence: `handle looks auto-generated (@${handle})` };
  },
};

/**
 * Account created recently but already posting at volume.
 *
 * The strongest behavioral signal when the data exists, because it is
 * expensive for a farmer to fake: aged accounts cost money, and volume is the
 * whole point of the operation.
 */
export const newAccountHighVolume: Signal = {
  id: "behavioral.new_account_high_volume",
  family: "behavioral",
  weight: 30,
  rationale:
    "A young account posting at volume is the shape of a farming account. " +
    "Hard to fake — aged accounts cost money and volume is the point.",

  detect(post, _ctx) {
    const { createdAt, postCount } = post.author;
    // Inert until enrichment supplies these. Abstaining is correct; guessing
    // from a missing field would invent evidence.
    if (!createdAt || postCount === undefined) return null;

    const ageDays = (Date.now() - createdAt.getTime()) / 86_400_000;
    if (ageDays <= 0 || ageDays > 365) return null;

    const perDay = postCount / Math.max(ageDays, 1);
    // ~20 posts/day sustained is well beyond ordinary use.
    const strength = clamp01((perDay - 5) / 20) * clamp01((365 - ageDays) / 365);
    if (strength <= 0) return null;

    return {
      strength,
      evidence:
        `account is ${Math.round(ageDays)} days old with ` +
        `${postCount} posts (~${perDay.toFixed(0)}/day)`,
    };
  },
};

/**
 * Follows far more accounts than follow back.
 *
 * A farming account follows aggressively to harvest follow-backs; the ratio
 * stays lopsided because nobody follows a reply-spam account on purpose.
 */
export const lopsidedFollowRatio: Signal = {
  id: "behavioral.lopsided_follow_ratio",
  family: "behavioral",
  weight: 18,
  rationale:
    "Aggressive following with little follow-back. Only meaningful above a " +
    "volume floor, since new real accounts look identical.",

  detect(post, _ctx) {
    const { followerCount, followingCount } = post.author;
    if (followerCount === undefined || followingCount === undefined) return null;
    // Below this, a genuine new user is indistinguishable from a farmer.
    if (followingCount < 500) return null;

    const ratio = followerCount / Math.max(followingCount, 1);
    if (ratio > 0.5) return null;

    return {
      strength: clamp01((0.5 - ratio) / 0.45),
      evidence: `follows ${followingCount} accounts with ${followerCount} followers back`,
    };
  },
};

export const BEHAVIORAL_SIGNALS: Signal[] = [
  handlePattern,
  newAccountHighVolume,
  lopsidedFollowRatio,
];
