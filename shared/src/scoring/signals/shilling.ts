import { unquoted } from "../templates.js";
import type { Signal } from "../signal.js";
import { clamp01 } from "../signal.js";
import { ENGAGED_OVERLAP, referentOverlap } from "./referent.js";

/**
 * Short-form ticker shilling.
 *
 * The rest of the content family refuses to judge anything under ~25
 * normalized characters, because at that length ordinary agreement and
 * templated filler are indistinguishable. That guard is right for prose and
 * wrong for this: on real memecoin threads the farming *is* the short form —
 * a bare `$SAMPLE`, a slogan pushing a different token than the post discusses,
 * price hype with no referent. Graded against real captured threads, the local
 * detector scored zero on every one of them while the LLM judge caught them.
 *
 * So these signals deliberately operate below the length gate. What keeps that
 * safe is that shortness is never the evidence — the cashtag, the off-topic
 * promotion, or the milestone-hype pattern is. A short reply with none of
 * those still scores nothing.
 */

const CASHTAG_RE = /\$[A-Za-z][A-Za-z0-9]{1,9}\b/g;

/** Cashtags in a string, upper-cased and deduplicated. */
function cashtags(text: string): string[] {
  return [...new Set((text.match(CASHTAG_RE) ?? []).map((t) => t.slice(1).toUpperCase()))];
}

/** Text with cashtags, mentions, urls and punctuation removed — what is *left* after the shilling. */
function residue(text: string): string {
  return text
    .replace(CASHTAG_RE, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/@[A-Za-z0-9_]+/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A reply that is a ticker and almost nothing else.
 *
 * `$SAMPLE` on its own carries no conversational content at all — it exists to
 * put a symbol in front of readers. The measure is how little remains once the
 * cashtag is removed, so `$SAMPLE unlocks tokens on Friday because...` does
 * not fire while a bare ticker does.
 */
export const bareTicker: Signal = {
  id: "content.bare_ticker",
  family: "content",
  weight: 40,
  rationale:
    "A reply consisting of a token symbol and little else is promotion, not " +
    "participation. Weighted to reach the uncertain band alone and the farmed " +
    "band alongside a second signal.",

  detect(post, _ctx) {
    const text = unquoted(post.text);
    const tags = cashtags(text);
    if (tags.length === 0) return null;

    const left = residue(text);
    // Above roughly a dozen characters of actual content, the reply is saying
    // something and the cashtag is incidental to it.
    if (left.length > 24) return null;

    const strength = clamp01((24 - left.length) / 24);
    return {
      strength,
      evidence:
        left.length === 0
          ? `reply is only a token symbol ($${tags[0]})`
          : `reply is a token symbol ($${tags[0]}) with almost no other content`,
    };
  },
};

/**
 * Promotes a token the post was not about.
 *
 * Replying about the token under discussion is ordinary participation.
 * Answering a post about one token by pushing a different one is using
 * somebody else's audience, which is the defining move of reply-farming.
 */
export const offTopicToken: Signal = {
  id: "content.offtopic_token_push",
  family: "content",
  weight: 35,
  rationale:
    "Pushing a token the parent post never mentions is using another " +
    "account's audience rather than joining its conversation.",

  detect(post, _ctx) {
    if (!post.parent) return null;

    const replyTags = cashtags(unquoted(post.text));
    if (replyTags.length === 0) return null;

    const parentTags = new Set(cashtags(post.parent.text));
    // The parent may name a token in prose without a cashtag, so its plain
    // words count too — otherwise on-topic replies would fire constantly.
    const parentWords = new Set(post.parent.text.toLowerCase().split(/[^\p{L}\p{N}]+/u));

    const foreign = replyTags.filter(
      (tag) => !parentTags.has(tag) && !parentWords.has(tag.toLowerCase()),
    );
    if (foreign.length === 0) return null;

    // One foreign token is the whole pattern, not half of it — scaling
    // linearly from zero would mean a reply had to push two unrelated tokens
    // before the signal took itself seriously.
    return {
      strength: clamp01(0.75 + 0.25 * (foreign.length - 1)),
      evidence: `promotes $${foreign[0]}, which the post never mentions`,
    };
  },
};

const HYPE = [
  "coming soon", "road to", "to the moon", "lfg", "bullish", "wen", "pump",
  "moon", "next stop", "incoming", "gonna eat", "finna eat", "we eat", "send it",
  "hold forever", "holding forever", "never selling", "diamond hands", "100x", "10x",
];

/**
 * Price or milestone hype with no connection to the post.
 *
 * The referent check is what separates this from ordinary excitement: a reply
 * engaging with a number the post itself raised is participating in the
 * conversation, while one asserting an unrelated milestone is chanting.
 */
export const priceHypeNoReferent: Signal = {
  id: "content.price_hype_no_referent",
  family: "content",
  weight: 25,
  rationale:
    "Milestone chanting that never touches the post. Deliberately weaker " +
    "than the other two — genuine holders talk about price constantly, and " +
    "enthusiasm is not farming.",

  detect(post, _ctx) {
    if (!post.parent) return null;

    const text = unquoted(post.text).toLowerCase();
    const hypeHits = HYPE.filter((h) => text.includes(h));
    // A bare number is not hype; it needs the chanting vocabulary with it.
    // Word-form quantities count: "road to a million holders" is the same
    // pattern as "road to 1M holders", and a digits-only test misses half of
    // how people actually write milestones.
    const hasFigure =
      /\b\d[\d,.]*\s*(k|m|b|x)?\b/i.test(text) ||
      /\b(hundred|thousand|million|billion|trillion)\b/i.test(text);
    if (hypeHits.length === 0 || !hasFigure) return null;

    // Abstains when the parent is too thin to be referred to: against a
    // three-word post, "no reference to the post" is unfalsifiable.
    const overlap = referentOverlap(post.text, post.parent.text);
    if (overlap === null || overlap > ENGAGED_OVERLAP) return null;

    return {
      strength: clamp01(hypeHits.length / 2),
      evidence: `price hype with no reference to the post (${hypeHits.slice(0, 2).join(", ")})`,
    };
  },
};

const CONVICTION = [
  "hold", "holding", "holdin", "hodl", "never sell", "not selling", "forever",
  "till the end", "to the end", "not leaving", "never leaving", "believe in",
  "conviction", "we all gonna make it", "wagmi", "fomo", "send it", "locked in",
  "bullish", "moving fast", "we eat", "we win", "early",
];

/**
 * Conviction chanting: a loyalty declaration with nothing in it.
 *
 * "never selling, we win together", "HOLDING NO MATTER WHAT" — no claim, no question,
 * no reference to the post, just a signal of allegiance. This is the bulk of
 * what makes a farmed memecoin thread unreadable, and it is invisible to every
 * other signal here because it carries no ticker and no figure.
 *
 * **This is the weakest and most contestable signal in the system**, and it is
 * weighted accordingly. A real holder shouting that they will never sell is
 * writing exactly this, and the rubric is explicit that enthusiasm is not
 * farming. Nothing in the text separates the two — which is why this can only
 * ever push a reply toward review, never past the line on its own, and why it
 * demands both an empty-of-substance test and a no-referent test before firing.
 */
export const convictionChant: Signal = {
  id: "content.conviction_chant",
  family: "content",
  weight: 22,
  rationale:
    "Allegiance signalling with no content and no referent. Deliberately weak: " +
    "a genuinely excited holder writes the same words, and nothing observable " +
    "in the text tells them apart.",

  detect(post, _ctx) {
    if (!post.parent) return null;

    const text = unquoted(post.text).toLowerCase();
    const hits = CONVICTION.filter((c) => text.includes(c));
    if (hits.length === 0) return null;

    const words = text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    // Long enough to be a statement rather than an interjection, short enough
    // that it cannot be carrying an actual argument.
    if (words.length < 4 || words.length > 30) return null;

    const overlap = referentOverlap(post.text, post.parent.text);
    if (overlap === null || overlap > ENGAGED_OVERLAP) return null;

    // A question or a specific claim is participation, however brief.
    if (/[?]/.test(post.text)) return null;

    return {
      strength: clamp01(hits.length / 2),
      evidence: `allegiance signalling with no substance (${hits.slice(0, 2).join(", ")})`,
    };
  },
};

/**
 * Solana base58 (32–44 chars) and EVM hex addresses.
 *
 * Deliberately anchored, not a substring search: a base58 pattern loose enough
 * to find addresses inside prose also matches ordinary long words, and the
 * signal is only about replies that *are* an address.
 */
const ADDRESS_RE =
  /^(?:[1-9A-HJ-NP-Za-km-z]{32,44}|0x[0-9a-fA-F]{40})$/;

/**
 * A reply that is a wallet or contract address and nothing else.
 *
 * The address carries no cashtag, no hype vocabulary and no praise, so every
 * other signal is blind to it.
 *
 * Weighted like `bare_ticker` and for the same reason: answering "what's the
 * CA?" with the address is a legitimate thing to do, so this has to reach the
 * uncertain band and stop there rather than convict. If the post itself named
 * the address, the reply is answering it and nothing fires.
 */
export const bareAddress: Signal = {
  id: "content.bare_address",
  family: "content",
  weight: 40,
  rationale:
    "A reply consisting of a wallet or contract address and nothing else is a " +
    "drop, not participation. Weighted to reach the uncertain band alone, " +
    "because answering a request for an address looks identical.",

  detect(post, _ctx) {
    const tokens = unquoted(post.text).trim().split(/\s+/).filter(Boolean);
    const addresses = tokens.filter((t) => ADDRESS_RE.test(t));
    if (addresses.length === 0) return null;

    // Anything beyond the address itself means the reply is saying something.
    const rest = tokens.filter((t) => !ADDRESS_RE.test(t)).join(" ");
    if (rest.replace(/[^\p{L}\p{N}]/gu, "").length > 12) return null;

    // The post asked for it, or already contains it — that is an answer.
    if (post.parent && addresses.some((a) => post.parent!.text.includes(a))) return null;

    return {
      strength: 1,
      evidence: `reply is a bare address (${addresses[0]!.slice(0, 10)}…)`,
    };
  },
};

export const SHILLING_SIGNALS: Signal[] = [
  bareTicker,
  bareAddress,
  offTopicToken,
  priceHypeNoReferent,
  convictionChant,
];
