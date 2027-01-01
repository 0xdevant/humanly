/**
 * Character k-gram shingling + Jaccard similarity.
 *
 * Character shingles rather than word shingles: replies are short, and a
 * 6-word reply yields almost no word-level trigrams to compare. Char-level
 * also survives the typos and single-word swaps that template spinners use.
 */

/** k=5 keeps enough context to be distinctive without over-fragmenting short text. */
export const SHINGLE_K = 5;

export function shingles(text: string, k: number = SHINGLE_K): Set<string> {
  const out = new Set<string>();
  if (text.length === 0) return out;
  if (text.length <= k) {
    out.add(text);
    return out;
  }
  for (let i = 0; i + k <= text.length; i++) {
    out.add(text.slice(i, i + k));
  }
  return out;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  if (a.size === 0 || b.size === 0) return 0;

  // Iterate the smaller set.
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let intersection = 0;
  for (const s of small) {
    if (large.has(s)) intersection++;
  }
  return intersection / (a.size + b.size - intersection);
}

/**
 * Containment: how much of `a` is inside `b`. Catches the case where one
 * reply is a template and another is that template plus a tail, which
 * Jaccard penalizes for the length difference.
 */
export function containment(a: Set<string>, b: Set<string>): number {
  if (a.size === 0) return 0;
  let intersection = 0;
  for (const s of a) {
    if (b.has(s)) intersection++;
  }
  return intersection / a.size;
}
