import type { Signal } from "./signal.js";
import { COORDINATION_SIGNALS } from "./signals/coordination.js";
import { BEHAVIORAL_SIGNALS } from "./signals/behavioral.js";
import { CONTENT_SIGNALS } from "./signals/content.js";
import { SHILLING_SIGNALS } from "./signals/shilling.js";

/**
 * The signal registry.
 *
 * Weights across families are calibrated against each other, not tuned
 * individually: coordination alone reaches the farmed band, while content and
 * behavioral signals are sized so that two or three together land a post in
 * the uncertain band for the LLM judge to weigh. That split is deliberate —
 * text-style judgements are where detection tooling is least reliable and
 * least fair, so they refer rather than decide.
 */
export const SIGNALS: readonly Signal[] = [
  ...COORDINATION_SIGNALS,
  ...BEHAVIORAL_SIGNALS,
  ...CONTENT_SIGNALS,
  ...SHILLING_SIGNALS,
];

export function signalById(id: string): Signal | undefined {
  return SIGNALS.find((s) => s.id === id);
}

/** Highest score reachable if every registered signal fired at full strength. */
export function maxPoints(signals: readonly Signal[] = SIGNALS): number {
  return signals.reduce((sum, s) => sum + s.weight, 0);
}
