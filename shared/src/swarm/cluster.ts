import { normalize } from "./normalize.js";
import { shingles } from "./shingle.js";
import { IdfModel, defaultIdf } from "./idf.js";

export interface Reply {
  id: string;
  /** Stable numeric account id. Never the @handle — handles get recycled. */
  authorId: string;
  text: string;
}

export interface SwarmConfig {
  /**
   * Replies shorter than this (after normalization) are never clustered.
   * This is the guard that keeps ordinary short agreement — "this", "+1",
   * "well said" — from reading as coordination. Below this length there is
   * genuinely not enough signal to tell a template from a common phrase,
   * so we decline to guess rather than flag a real person.
   */
  minLength: number;
  /** Jaccard above which two replies are near-duplicates. */
  jaccardThreshold: number;
  /** Containment above which two replies are near-duplicates (template + tail). */
  containmentThreshold: number;
  /** Containment only counts if the shorter reply is at least this fraction
   *  of the longer one — stops a short reply being trivially "contained". */
  minLengthRatio: number;
  /** A cluster is only a swarm if it spans at least this many distinct accounts. */
  minDistinctAuthors: number;
  /**
   * Minimum share of a reply's shingle mass that must be novel against the
   * background corpus. A reply built almost entirely from convention —
   * a stock disclaimer, a courtesy formula, a ritual greeting — carries no
   * evidence of coordination no matter how closely it matches its neighbours,
   * so it never enters clustering at all.
   */
  minDistinctiveness: number;
}

export const DEFAULT_CONFIG: SwarmConfig = {
  minLength: 25,
  jaccardThreshold: 0.5,
  containmentThreshold: 0.8,
  minLengthRatio: 0.5,
  minDistinctAuthors: 3,
  // Centred in the 0.35–0.55 plateau where precision holds at 100%. Recall
  // falls off a cliff above 0.65 (real swarms start being excluded as
  // convention), so the margin below that edge is deliberate.
  minDistinctiveness: 0.45,
};

export interface Cluster {
  replyIds: string[];
  authorIds: string[];
  /** Distinct accounts in the cluster — the number that makes it coordination. */
  distinctAuthors: number;
  /** Mean pairwise similarity within the cluster. */
  cohesion: number;
  representative: string;
}

export interface SwarmResult {
  clusters: Cluster[];
  /** Reply id -> cluster index, for replies that landed in a swarm. */
  assignment: Map<string, number>;
  /** Replies excluded for being too short to judge. */
  tooShort: string[];
  /** Replies excluded as near-pure convention rather than distinctive text. */
  boilerplate: string[];
}

class UnionFind {
  private parent: number[];
  constructor(n: number) {
    this.parent = Array.from({ length: n }, (_, i) => i);
  }
  find(x: number): number {
    let root = x;
    while (this.parent[root] !== root) root = this.parent[root]!;
    while (this.parent[x] !== root) {
      const next = this.parent[x]!;
      this.parent[x] = root;
      x = next;
    }
    return root;
  }
  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent[rb] = ra;
  }
}

/**
 * Cluster near-duplicate replies under a single parent post.
 *
 * Exact Jaccard over shingle sets rather than MinHash: a visible reply set is
 * tens to low hundreds of items, so O(n^2) exact comparison is both faster in
 * practice and free of approximation error. MinHash is the swap-in if we ever
 * cluster across threads server-side, where n is large enough to need it.
 */
export function detectSwarms(
  replies: Reply[],
  config: SwarmConfig = DEFAULT_CONFIG,
  idf: IdfModel = defaultIdf,
): SwarmResult {
  const tooShort: string[] = [];
  const boilerplate: string[] = [];
  const candidates: Candidate[] = [];

  for (const reply of replies) {
    const norm = normalize(reply.text);
    if (norm.length < config.minLength) {
      tooShort.push(reply.id);
      continue;
    }
    const sh = shingles(norm.text);
    if (idf.distinctiveness(sh) < config.minDistinctiveness) {
      boilerplate.push(reply.id);
      continue;
    }
    candidates.push({ reply, shingles: sh, len: norm.length });
  }

  const n = candidates.length;
  const uf = new UnionFind(n);
  const simCache = new Map<string, number>();

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = candidates[i]!;
      const b = candidates[j]!;
      const sim = pairSimilarity(a, b, config, idf);
      if (sim > 0) {
        simCache.set(`${i}:${j}`, sim);
        uf.union(i, j);
      }
    }
  }

  // Collect components.
  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const root = uf.find(i);
    const g = groups.get(root);
    if (g) g.push(i);
    else groups.set(root, [i]);
  }

  const clusters: Cluster[] = [];
  const assignment = new Map<string, number>();

  for (const members of groups.values()) {
    if (members.length < 2) continue;

    const authorIds = [...new Set(members.map((i) => candidates[i]!.reply.authorId))];
    if (authorIds.length < config.minDistinctAuthors) continue;

    // Mean pairwise similarity across the component. Pairs joined transitively
    // may not have been directly compared above threshold, so recompute.
    let total = 0;
    let pairs = 0;
    for (let x = 0; x < members.length; x++) {
      for (let y = x + 1; y < members.length; y++) {
        const i = members[x]!;
        const j = members[y]!;
        const cached = simCache.get(`${Math.min(i, j)}:${Math.max(i, j)}`);
        total += cached ?? rawSimilarity(candidates[i]!, candidates[j]!, idf);
        pairs++;
      }
    }

    const index = clusters.length;
    for (const i of members) assignment.set(candidates[i]!.reply.id, index);

    clusters.push({
      replyIds: members.map((i) => candidates[i]!.reply.id),
      authorIds,
      distinctAuthors: authorIds.length,
      cohesion: pairs > 0 ? total / pairs : 1,
      representative: candidates[members[0]!]!.reply.text,
    });
  }

  clusters.sort((a, b) => b.distinctAuthors - a.distinctAuthors);
  // Re-index assignment after the sort.
  assignment.clear();
  clusters.forEach((c, idx) => c.replyIds.forEach((id) => assignment.set(id, idx)));

  return { clusters, assignment, tooShort, boilerplate };
}

type Candidate = { reply: Reply; shingles: Set<string>; len: number };

function rawSimilarity(a: Candidate, b: Candidate, idf: IdfModel): number {
  return Math.max(
    idf.weightedJaccard(a.shingles, b.shingles),
    Math.max(
      idf.weightedContainment(a.shingles, b.shingles),
      idf.weightedContainment(b.shingles, a.shingles),
    ),
  );
}

/** Returns the similarity if the pair clears threshold, else 0. */
function pairSimilarity(
  a: Candidate,
  b: Candidate,
  config: SwarmConfig,
  idf: IdfModel,
): number {
  const j = idf.weightedJaccard(a.shingles, b.shingles);
  if (j >= config.jaccardThreshold) return j;

  const ratio = Math.min(a.len, b.len) / Math.max(a.len, b.len);
  if (ratio < config.minLengthRatio) return 0;

  const c = Math.max(
    idf.weightedContainment(a.shingles, b.shingles),
    idf.weightedContainment(b.shingles, a.shingles),
  );
  return c >= config.containmentThreshold ? c : 0;
}
