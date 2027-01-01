import type { Signal } from "../signal.js";
import { clamp01 } from "../signal.js";

/**
 * The wedge signal, and the only family validated end-to-end so far
 * (see PATTERNS.md).
 *
 * A wall of near-identical replies from separate accounts under one post is
 * the hardest thing on this list to fake cheaply, and it is the pattern
 * ZachXBT-style reports are actually built on. It also costs nothing: no
 * model, no network, no API key.
 *
 * The clustering behind it refuses to fire on convention — stock disclaimers,
 * ritual greetings, shared second-language courtesy formulas — because those
 * are independently authored by real people. See swarm/idf.ts.
 */
export const replySwarm: Signal = {
  id: "coordination.reply_swarm",
  family: "coordination",
  weight: 95,
  rationale:
    "Near-identical replies from multiple distinct accounts under one post is " +
    "coordination by definition. Weighted so a clear swarm reaches the farmed " +
    "band on this evidence alone — it is stronger than any stack of content " +
    "heuristics, and under-scoring it would push the cheapest, most certain " +
    "case we have into the optional model review band for no benefit.",

  detect(post, ctx) {
    const cluster = findCluster(post.id, ctx);
    if (!cluster) return null;

    // Membership already means the reply cleared the distinctiveness gate and
    // the minimum-distinct-accounts floor, so the base case starts high; more
    // accounts and tighter cohesion raise confidence from there.
    // 3 accounts is the floor, 5+ saturates.
    const scale = clamp01((cluster.distinctAuthors - 2) / 3);
    // Cohesion below ~0.5 means a loose cluster; don't claim certainty.
    const confidence = clamp01((cluster.cohesion - 0.4) / 0.4);
    const strength = clamp01(0.3 + 0.35 * scale + 0.35 * confidence);

    return {
      strength,
      evidence:
        `${cluster.distinctAuthors} accounts posted near-identical replies ` +
        `under this post`,
    };
  },
};

function findCluster(postId: string, ctx: { swarm?: { clusters: readonly { distinctAuthors: number; cohesion: number }[]; assignment: Map<string, number> } }) {
  const index = ctx.swarm?.assignment.get(postId);
  if (index === undefined) return null;
  return ctx.swarm?.clusters[index] ?? null;
}

export const sharedPraise: Signal = {
  id: "coordination.shared_praise",
  family: "coordination",
  weight: 14,
  rationale: "Several accounts reuse praise vocabulary absent from the parent. Adds weak evidence only when lexical clustering missed it.",
  detect(post, ctx) {
    if (ctx.swarm?.assignment.has(post.id)) return null;
    const count = ctx.repeatedPraise?.get(post.id);
    if (!count) return null;
    return {
      strength: 1,
      evidence: "shares 5+ words absent from the post with praise from " + (count - 1) + " other accounts",
    };
  },
};

export const COORDINATION_SIGNALS: Signal[] = [replySwarm, sharedPraise];
