import type { Post } from "../types/post.js";
import { bandFor, type Score } from "../types/score.js";
import { detectSwarms, type SwarmConfig, IdfModel } from "../swarm/index.js";
import { BACKGROUND_PHRASES } from "../swarm/background.js";
import { unquoted } from "./templates.js";
import { repeatedPraise } from "./signals/content.js";
import { SIGNALS } from "./registry.js";
import { runSignal, type ScoringContext, type Signal } from "./signal.js";

export interface ScoreOptions {
  signals?: readonly Signal[];
  /** Per-signal multipliers from user settings, keyed by signal id. */
  weights?: Record<string, number>;
  swarmConfig?: SwarmConfig;
}

/**
 * Stage 1: local heuristic scoring. Runs on every post, in-page, at zero cost
 * and zero latency, with nothing leaving the browser. Most posts resolve here;
 * only the uncertain band is worth paying an LLM to adjudicate.
 */
export function scorePost(
  post: Post,
  ctx: ScoringContext,
  options: ScoreOptions = {},
): Score {
  const signals = options.signals ?? SIGNALS;
  const weights = options.weights ?? {};

  const hits = signals
    .map((signal) => runSignal(signal, post, ctx, weights[signal.id] ?? 1))
    .filter((hit): hit is NonNullable<typeof hit> => hit !== null)
    // Strongest evidence first — the collapse bar shows the top reasons.
    .sort((a, b) => b.points - a.points);

  const total = hits.reduce((sum, hit) => sum + hit.points, 0);
  const value = Math.min(100, Math.round(total));

  return { value, band: bandFor(value), hits };
}

/**
 * Score a whole reply set at once.
 *
 * Coordination is a property of the set, not of any single reply, so the
 * clustering runs once here and is shared across every post rather than
 * recomputed per post — which would be O(n^3) over a thread.
 */
export function scoreThread(
  replies: Post[],
  options: ScoreOptions & { web3Mode?: boolean } = {},
): Map<string, Score> {
  // Wording supplied by the original post is common ground. In a holiday
  // thread, even unrelated readers may repeat the whole greeting. Count it
  // once as background for this comparison, leaving added pitches visible.
  const parent = replies[0]?.parent;
  const sharedText = parent?.text && replies.every(r =>
    r.parent?.id === parent.id && r.parent.text === parent.text)
    ? unquoted(parent.text).trim() : "";
  const swarm = detectSwarms(
    replies.map((p) => ({ id: p.id, authorId: p.authorId, text: unquoted(p.text) })),
    options.swarmConfig,
    sharedText ? new IdfModel([...BACKGROUND_PHRASES, sharedText]) : undefined,
  );

  const recurring = options.weights?.["coordination.shared_praise"] === 0 ||
    (options.signals && !options.signals.some(s => s.id === "coordination.shared_praise"))
    ? undefined : repeatedPraise(replies);
  const scores = new Map<string, Score>();
  for (const post of replies) {
    const siblings = replies.filter((r) => r.id !== post.id);
    scores.set(
      post.id,
      scorePost(post, { siblings, swarm, repeatedPraise: recurring, web3Mode: options.web3Mode }, options),
    );
  }
  return scores;
}
