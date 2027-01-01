import type { Post } from "../types/post.js";
import type { SignalFamily, SignalHit } from "../types/score.js";
import type { SwarmResult } from "../swarm/index.js";

/** Everything a signal may look at beyond the post itself. */
export interface ScoringContext {
  /** Other replies under the same parent, as visible in the DOM right now. */
  siblings: Post[];
  /** Clustering over `siblings`, computed once per thread and shared. */
  swarm?: SwarmResult;
  /** Number of distinct accounts sharing off-topic praise vocabulary. */
  repeatedPraise?: ReadonlyMap<string, number>;
  /** Weights crypto/InfoFi farming vocabulary higher. User setting. */
  web3Mode?: boolean;
}

export interface SignalResult {
  /** 0–1. Return null instead of 0 when the signal could not be evaluated. */
  strength: number;
  /** User-facing, observable, specific. "4 accounts posted near-identical
   *  replies here" — not "this looks like AI". */
  evidence: string;
}

export interface Signal {
  id: string;
  family: SignalFamily;
  /**
   * Points at full strength. Weights are deliberately not normalized to sum
   * to 100: a single strong coordination hit should be able to reach the
   * farmed band alone, while any number of weak content hits should not.
   */
  weight: number;
  /** Why this signal is evidence of farming. Kept next to the weight so the
   *  justification and the magnitude can't drift apart. */
  rationale: string;
  /** Return null when not applicable or not evaluable — never a zero guess. */
  detect(post: Post, ctx: ScoringContext): SignalResult | null;
}

export function runSignal(
  signal: Signal,
  post: Post,
  ctx: ScoringContext,
  /** User weight multiplier from settings. 1 = registry default. */
  multiplier = 1,
): SignalHit | null {
  if (!Number.isFinite(multiplier) || multiplier <= 0) return null;
  const result = signal.detect(post, ctx);
  if (result === null) return null;

  const strength = clamp01(result.strength);
  if (strength <= 0) return null;

  return {
    id: signal.id,
    family: signal.family,
    strength,
    points: signal.weight * strength * multiplier,
    evidence: result.evidence,
  };
}

export function clamp01(x: number): number {
  if (Number.isNaN(x)) return 0;
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
