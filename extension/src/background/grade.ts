import { bandFor, type Score } from "../../../shared/src/types/score.js";
import type { ModelResult } from "../model.js";

export interface GradeRequest {
  parentText: string;
  replyText: string;
  localScore: number;
}

export interface GradeVerdict {
  verdict: "farmed" | "genuine" | "unclear";
  score: number;
  reasons: string[];
}

export type GradeOutcome = ModelResult | { ok: false; kind: "auth" | "error" };

// Keep local evidence visible. Adding both scores would double-count overlap.
export function mergeVerdict(local: Score, verdict: GradeVerdict): Score {
  return {
    value: verdict.score,
    band: bandFor(verdict.score),
    hits: [
      ...verdict.reasons.map((reason, i) => ({
        id: `judge.reason_${i}`,
        family: "content" as const,
        strength: 1,
        points: 0,
        evidence: reason,
      })),
      ...local.hits,
    ],
  };
}
