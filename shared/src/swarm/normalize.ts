/**
 * Text normalization for near-duplicate reply detection.
 *
 * Farmed replies are templates with the variable bits swapped: a different
 * @handle, a different $TICKER, different emoji, a different number. We
 * collapse exactly those axes to placeholders so two instances of one
 * template land on the same shingle set, while leaving the template's
 * distinctive wording intact.
 */

const URL_RE = /https?:\/\/\S+|\bwww\.\S+/gu;
const MENTION_RE = /@[a-z0-9_]{1,15}/giu;
const CASHTAG_RE = /\$[a-z]{2,10}\b/giu;
const HASHTAG_RE = /#[\p{L}\p{N}_]+/gu;
const EMOJI_RE = /[\p{Extended_Pictographic}\p{Emoji_Presentation}️‍]/gu;
const NUMBER_RE = /\b\d[\d,._]*\b/gu;
const PUNCT_RE = /[^\p{L}\p{N}\s-]/gu;
const WS_RE = /\s+/gu;

// Placeholders use control chars so PUNCT_RE can't eat them and they can't
// collide with anything a human would type.
const P_URL = "";
const P_USER = "";
const P_TICKER = "";
const P_NUM = "";

export interface Normalized {
  /** Canonical form used for shingling and comparison. */
  text: string;
  /** Length of the canonical form — drives the too-short-to-judge gate. */
  length: number;
}

export function normalize(raw: string): Normalized {
  const text = raw
    .normalize("NFKC")
    .toLowerCase()
    .replace(URL_RE, P_URL)
    .replace(MENTION_RE, P_USER)
    .replace(CASHTAG_RE, P_TICKER)
    .replace(HASHTAG_RE, P_TICKER)
    .replace(EMOJI_RE, "")
    .replace(NUMBER_RE, P_NUM)
    .replace(PUNCT_RE, " ")
    .replace(WS_RE, " ")
    .trim();

  return { text, length: text.length };
}
