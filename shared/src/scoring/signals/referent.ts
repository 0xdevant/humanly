/**
 * "Does this reply engage with the post it replies to?"
 *
 * Three signals ask this — generic praise, price hype, conviction chanting —
 * and each had its own copy of the test, which is how they came to disagree
 * about what counts as a word and how they came to share a defect.
 *
 * The defect: they abstained only when the parent had *no* words at all. Under
 * a post reading, in full, "dark mode shipped", the reply "absolutely bullish on this, been holding since day one
 * and never leaving" scored 47 and would have been collapsed at the default
 * threshold — a genuine long-time holder, flagged.
 *
 * Nothing was wrong with the overlap arithmetic. The problem is that against a
 * three-word post, almost no reply *can* overlap, so "fails to refer to the
 * parent" is unfalsifiable and the signal fires on everyone. A claim that
 * cannot fail is not evidence, so these signals now abstain when the parent is
 * too thin to be referred to.
 */

/**
 * Below this many meaningful words in the parent, the referent test is refused.
 *
 * Set from the failing case rather than picked: "dark mode shipped" yields
 * three, and terse announcements like it are common precisely on the launch and
 * milestone threads where enthusiastic replies gather. Five leaves room above
 * that without demanding an essay.
 */
export const MIN_PARENT_WORDS = 5;

/**
 * Words that carry meaning. Short tokens are dropped as noise, except figures —
 * a reply answering "not at 1B yet" with "almost at 1B" is engaging with the
 * exact number the post raised, and a plain length filter would throw away the
 * very token that proves it.
 */
export function meaningfulWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 3 || /\d/.test(w));
}

/**
 * How much of the reply echoes the parent, or `null` when the question cannot
 * fairly be asked.
 *
 * Callers must treat `null` as "abstain", never as "no overlap" — that
 * substitution is exactly the bug this module exists to prevent.
 */
export function referentOverlap(replyText: string, parentText: string): number | null {
  const parentWords = new Set(meaningfulWords(parentText));
  if (parentWords.size < MIN_PARENT_WORDS) return null;

  const replyWords = meaningfulWords(replyText);
  if (replyWords.length === 0) return null;

  return replyWords.filter((w) => parentWords.has(w)).length / replyWords.length;
}

/** Above this, the reply is engaging with something specific in the parent. */
export const ENGAGED_OVERLAP = 0.15;

/** True when the reply demonstrably engages with the parent. */
export function engagesWithParent(replyText: string, parentText: string): boolean {
  const overlap = referentOverlap(replyText, parentText);
  return overlap !== null && overlap > ENGAGED_OVERLAP;
}
