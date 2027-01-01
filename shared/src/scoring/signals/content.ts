import { REPLY_ECHO } from "../patterns.js";
import { hasReplyEcho } from "../reply-echo.js";
import { detectMarkers, templatePoints, TEMPLATE_WEIGHT, prose } from "../templates.js";
import type { Post } from "../../types/post.js";
import type { Signal } from "../signal.js";
import { clamp01 } from "../signal.js";
import { ENGAGED_OVERLAP, referentOverlap } from "./referent.js";
import { normalize } from "../../swarm/normalize.js";
import { shingles } from "../../swarm/shingle.js";
import { defaultIdf } from "../../swarm/idf.js";
import { DEFAULT_CONFIG } from "../../swarm/cluster.js";

/**
 * Content signals are deliberately weak — 12–30 points each, where a clear
 * coordination hit is 95.
 *
 * That ratio is the design. A single reply that reads like a template is
 * genuinely ambiguous: real people write generic praise, and short-text style
 * judgements are exactly where AI-detection tooling fails and where it fails
 * unevenly across writers. So content signals are calibrated to land an
 * ambiguous reply in the *uncertain* band, where the LLM judge can weigh it
 * with full context — not to convict on their own.
 *
 * Every signal here first requires the text to be distinctive against the
 * background convention corpus, for the same reason clustering does: penalising
 * someone for reaching for a common phrase is the failure mode to avoid.
 */

/** Shared guard: too short, or near-pure convention, means no content judgement. */
const evaluated = new WeakMap<Post, { source: string; result: { normalized: string } | null }>();
function scoreable(post: Post): { normalized: string } | null {
  const cached = evaluated.get(post);
  if (cached && cached.source === post.text) return cached.result;
  const result = evaluate(post.text);
  evaluated.set(post, { source: post.text, result });
  return result;
}

function evaluate(text: string): { normalized: string } | null {
  const norm = normalize(prose(text));
  if (norm.length < DEFAULT_CONFIG.minLength) return null;
  if (defaultIdf.distinctiveness(shingles(norm.text)) < DEFAULT_CONFIG.minDistinctiveness) {
    return null;
  }
  return { normalized: norm.text };
}

// Count whole, distinct phrases. "engagement" contains "gem" and
// "wen airdrop" used to count a second time as "airdrop".
function termsIn(text: string, terms: string[]): string[] {
  const padded = " " + text + " ";
  const matches = terms.filter(term => padded.includes(" " + term + " "));
  return matches.filter(term => !matches.some(longer =>
    longer !== term && (" " + longer + " ").includes(" " + term + " ")));
}

const STOPWORDS = new Set(
  ("the a an and or but if then than that this these those is are was were be been being have has " +
    "had do does did will would shall should can could may might must of in on at to for with from " +
    "by about as into over after before you your yours it its they them their we our us i me my not " +
    "no so very just really more most much many out up down what which who whom when where why how")
    .split(" "),
);

const words = (text: string): string[] =>
  text.split(/\s+/).filter((w) => w.length > 2 && !STOPWORDS.has(w));

/**
 * Affirmation markers, including the loyalty-claim phrasing that farmed
 * replies lean on ("never failed to deliver", "one of the strongest").
 *
 * Breadth here is safe because of the weighting: this signal tops out at 25
 * points, so an enthusiastic real reply reaches the uncertain band at worst
 * and gets weighed with context rather than collapsed.
 */
const PRAISE = [
  "great", "amazing", "incredible", "excellent", "brilliant", "fantastic", "awesome",
  "underrated", "bullish", "gem", "alpha", "insightful", "valuable", "goated", "massive",
  "love this", "well said", "spot on", "nailed it", "so true", "facts", "impressive",
  // Loyalty and reliability claims — the shape of a reply written to flatter.
  "never failed", "never once failed", "never broken", "keeps delivering",
  "always delivers", "delivering value", "one of the strongest", "strongest",
  "top tier", "solid team", "real builders", "conviction", "since day one",
  "since the beginning", "from day one", "since day 1",
];

/**
 * Praise that never refers to anything in the post it replies to.
 *
 * A person responding to a specific post generally echoes something from it —
 * a term, a name, a claim. Farmed replies are written to fit any parent, so
 * they praise without referring. Neither half alone is evidence: substantive
 * disagreement also shares little vocabulary, and specific praise is normal.
 */
export const noReferentPraise: Signal = {
  id: "content.no_referent_praise",
  family: "content",
  weight: 25,
  rationale:
    "Praise with no lexical connection to the parent post is a reply written " +
    "to fit any parent. Weak on its own — plenty of real replies are generic — " +
    "so it is weighted to reach the uncertain band, not to convict.",

  detect(post, _ctx) {
    if (!post.parent) return null;
    const ok = scoreable(post);
    if (!ok) return null;

    const replyWords = words(ok.normalized);
    if (replyWords.length < 4) return null;

    const praiseHits = termsIn(ok.normalized, PRAISE).length;
    if (praiseHits === 0) return null;

    // Null means the parent is too thin to be referred to — abstain rather than
    // read it as "no overlap", which would fire on every reply to a terse post.
    const overlap = referentOverlap(post.text, post.parent.text);
    if (overlap === null || overlap > ENGAGED_OVERLAP) return null;

    return {
      strength: clamp01((ENGAGED_OVERLAP - overlap) / ENGAGED_OVERLAP) * clamp01(praiseHits / 2),
      evidence: "praises the post without referring to anything in it",
    };
  },
};

/**
 * A paraphrase can break nearly every character shingle while reusing
 * distinctive vocabulary. Compare only praise that already failed the
 * referent check, and remove words supplied by the parent. Count each
 * other account once. The sets are prepared once per thread, outside the
 * pairwise loop.
 */
export function repeatedPraise(replies: Post[]): Map<string, number> {
  const candidates: { post: Post; terms: Set<string> }[] = [];
  for (const post of replies) {
    if (!post.parent || !noReferentPraise.detect(post, { siblings: [] })) continue;
    const parent = new Set(words(normalize(post.parent.text).text));
    const body = scoreable(post);
    if (!body) continue;
    const terms = new Set(words(body.normalized).filter(word =>
      word.length >= 4 && !parent.has(word)));
    if (terms.size >= 5) candidates.push({ post, terms });
  }

  const result = new Map<string, number>();
  for (const { post, terms } of candidates) {
    const authors = new Set([post.authorId]);
    for (const other of candidates) {
      if (authors.has(other.post.authorId) || other.post.parent?.id !== post.parent?.id) continue;
      let common = 0;
      for (const word of terms) if (other.terms.has(word)) common++;
      if (common >= 5 && common >= 0.4 * Math.min(terms.size, other.terms.size)) {
        authors.add(other.post.authorId);
      }
    }
    if (authors.size >= 3) result.set(post.id, authors.size);
  }
  return result;
}

const FARMING_TERMS = [
  "airdrop", "wen airdrop", "eligible", "qualified", "claim", "snapshot", "testnet",
  "early supporters", "diamond hands", "to the moon", "lfg", "wagmi", "ngmi",
  "bullish on", "gem", "100x", "next 100x", "dyor", "presale", "whitelist", "wl spot",
  "engagement", "yap", "yapper", "mindshare", "leaderboard", "points program",
];

/**
 * Vocabulary specific to reward-farming rather than to crypto generally.
 *
 * Deliberately not a "crypto words" list — talking about airdrops is not
 * farming, and flagging it would make the extension useless on the feeds it
 * targets. These are terms that cluster around reward-chasing behaviour, and
 * the signal needs several before it says anything.
 */
export const farmingVocabulary: Signal = {
  id: "content.farming_vocabulary",
  family: "content",
  weight: 20,
  rationale:
    "Reward-farming vocabulary in volume. Requires several distinct terms " +
    "because any one of them is ordinary usage in these communities.",

  detect(post, ctx) {
    const ok = scoreable(post);
    if (!ok) return null;

    const hits = termsIn(ok.normalized, FARMING_TERMS);
    if (hits.length < 2) return null;

    // Web3 mode is the primary audience; without it the signal still fires but
    // contributes less, so general-purpose users see fewer crypto flags.
    const multiplier = ctx.web3Mode ? 1 : 0.6;
    return {
      strength: clamp01((hits.length / 4) * multiplier),
      evidence: `reward-farming phrasing (${hits.slice(0, 3).join(", ")})`,
    };
  },
};

/** Keep the original id so existing signal weight preferences survive. */
export const templateMarkers: Signal = {
  id: "content.template_markers",
  family: "content",
  weight: TEMPLATE_WEIGHT,
  rationale: "Checks unquoted prose for distinct cues and compares reply templates with the original post.",
  detect(post) {
    if (!scoreable(post)) return null;
    // Same toggle, multiplier and cap as other templates. Never stack two
    // judgements about the style of a single template.
    if (hasReplyEcho(post.text, post.parent?.text)) {
      return {
        strength: 1,
        evidence: REPLY_ECHO.label,
      };
    }
    const markers = detectMarkers(post.text);
    if (!markers.length) return null;
    const details = markers.slice(0, 4).map(m => m.phrase ? "“" + m.phrase + "”" : m.label);
    return {
      strength: templatePoints(markers) / TEMPLATE_WEIGHT,
      evidence: "Template cues · " + details.join(", "),
    };
  },
};

export const CONTENT_SIGNALS: Signal[] = [
  noReferentPraise,
  farmingVocabulary,
  templateMarkers,
];
