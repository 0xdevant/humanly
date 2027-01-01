export type { Post, AuthorMetadata, Platform } from "./types/post.js";
export type { Score, SignalHit, SignalFamily, Band } from "./types/score.js";
export { BAND_THRESHOLDS, bandFor, needsJudge } from "./types/score.js";

export type { Signal, SignalResult, ScoringContext } from "./scoring/signal.js";
export { runSignal } from "./scoring/signal.js";
export { SIGNALS, signalById, maxPoints } from "./scoring/registry.js";
export { scorePost, scoreThread } from "./scoring/score.js";
export { COORDINATION_SIGNALS } from "./scoring/signals/coordination.js";
export { BEHAVIORAL_SIGNALS } from "./scoring/signals/behavioral.js";
export { CONTENT_SIGNALS } from "./scoring/signals/content.js";
export { SHILLING_SIGNALS } from "./scoring/signals/shilling.js";

export * from "./swarm/index.js";

export { detectMarkers, templatePoints } from "./scoring/templates.js";
export { PHRASE_GROUPS, PATTERN_COUNT, PATTERN_VERSION, REPLY_STRUCTURES, STRUCTURES } from "./scoring/patterns.js";
