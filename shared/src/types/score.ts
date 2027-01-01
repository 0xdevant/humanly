/**
 * What the system measures is **farmed / inauthentic engagement**, not
 * "written by an AI". Those are different questions and only the first is
 * tractable: much farming is low-effort human copy-paste, and short-text
 * AI-authorship detection is unreliable and biased against non-native
 * speakers. "Reads like templated text" is one input signal here, never the
 * conclusion. Keep this distinction in the naming — it is load-bearing.
 */

export type SignalFamily = "coordination" | "behavioral" | "content";

export interface SignalHit {
  id: string;
  family: SignalFamily;
  /** 0–1. How strongly this signal fired, not how much it matters. */
  strength: number;
  /** Points contributed: weight × strength. */
  points: number;
  /** Shown to the user. Must state observable fact, not inference. */
  evidence: string;
}

export type Band = "clean" | "uncertain" | "farmed";

export interface Score {
  /** 0–100 farmed-engagement score. */
  value: number;
  band: Band;
  /**
   * Never present a score without these. A number alone is unaccountable, and
   * the user needs to be able to see and disagree with the reasoning.
   */
  hits: SignalHit[];
}

export const BAND_THRESHOLDS = {
  /** Below this, resolve locally as clean and never call out. */
  uncertain: 35,
  /** At or above this, collapse. Between the two, refer to the LLM judge. */
  farmed: 70,
} as const;

export function bandFor(value: number): Band {
  if (value >= BAND_THRESHOLDS.farmed) return "farmed";
  if (value >= BAND_THRESHOLDS.uncertain) return "uncertain";
  return "clean";
}

/** The uncertain band is the only thing worth paying an LLM to adjudicate. */
export function needsJudge(score: Score): boolean {
  return score.band === "uncertain";
}
