import { normalize } from "./normalize.js";
import { shingles } from "./shingle.js";
import { BACKGROUND_PHRASES } from "./background.js";

/**
 * Inverse document frequency over the background corpus, used to weight how
 * much evidential value a shared shingle carries.
 *
 * A shingle seen in many background phrases is convention — near-zero weight.
 * A shingle the corpus has never seen is distinctive — full weight.
 */
export class IdfModel {
  private df = new Map<string, number>();

  /**
   * How hard a single corpus appearance discounts a shingle.
   *
   * Note this is deliberately *not* log-IDF. Log-IDF assumes the corpus is a
   * random sample of documents, where appearing in one of N tells you little.
   * Our corpus is a curated list of known conventions, so a single appearance
   * is already strong evidence that the phrasing is conventional, and log-IDF
   * over ~45 curated phrases barely moves the weight at all (df=1 still scores
   * ~0.8). Swap this for true log-IDF at the same time as swapping in a
   * document-frequency table measured over real sampled replies.
   */
  private static readonly PENALTY = 4;

  constructor(corpus: string[] = BACKGROUND_PHRASES) {
    for (const phrase of corpus) {
      const seen = shingles(normalize(phrase).text);
      for (const s of seen) this.df.set(s, (this.df.get(s) ?? 0) + 1);
    }
  }

  /** Weight of a single shingle in [0, 1]. Unseen shingles carry full weight. */
  weight(shingle: string): number {
    const df = this.df.get(shingle) ?? 0;
    return df === 0 ? 1 : 1 / (1 + IdfModel.PENALTY * df);
  }

  private mass(set: Iterable<string>): number {
    let total = 0;
    for (const s of set) total += this.weight(s);
    return total;
  }

  /**
   * IDF-weighted Jaccard. Identical to plain Jaccard when every shingle is
   * novel, and collapses toward zero when the shared text is all convention.
   */
  weightedJaccard(a: Set<string>, b: Set<string>): number {
    if (a.size === 0 || b.size === 0) return 0;
    let inter = 0;
    const [small, large] = a.size <= b.size ? [a, b] : [b, a];
    for (const s of small) if (large.has(s)) inter += this.weight(s);
    const union = this.mass(a) + this.mass(b) - inter;
    return union <= 0 ? 0 : inter / union;
  }

  /** IDF-weighted containment of `a` within `b`. */
  weightedContainment(a: Set<string>, b: Set<string>): number {
    const massA = this.mass(a);
    if (massA <= 0) return 0;
    let inter = 0;
    for (const s of a) if (b.has(s)) inter += this.weight(s);
    return inter / massA;
  }

  /**
   * Share of a reply's shingle mass that is novel against the background.
   * Low distinctiveness means the reply is almost entirely convention, and
   * convention is not evidence of anything.
   */
  distinctiveness(set: Set<string>): number {
    if (set.size === 0) return 0;
    return this.mass(set) / set.size;
  }
}

export const defaultIdf = new IdfModel();
