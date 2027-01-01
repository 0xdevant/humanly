import type { Feedback, Label } from "../../shared/src/feedback.js";
import { DEFAULT_SETTINGS, effectiveWeights } from "../../shared/src/settings.js";
import { scorePost } from "../../shared/src/scoring/score.js";
import { exampleKey } from "./feedback.js";
import type { FeedbackRecord } from "./store/types.js";

// Group repeated examples for review without treating popularity as truth.
export function groupExamples(records: FeedbackRecord[]) {
  const groups = new Map<string, FeedbackRecord[]>();
  for (const record of records) {
    const key = exampleKey(record.example);
    const group = groups.get(key) ?? [];
    group.push(record);
    groups.set(key, group);
  }
  return Array.from(groups.values(), reports => ({
    reports, installations: new Set(reports.map(r => r.contributor)).size,
  })).sort((a, b) => b.installations - a.installations);
}

// No identity, custom weights, sibling replies or provider verdicts are
// available here. Replay the excerpts through the shipped local text rules.
export function rescore(example: Feedback) {
  return scorePost({
    id: "excerpt", platform: example.platform, text: example.text,
    authorId: "unknown", author: {},
    parent: example.parentText
      ? { id: "original", text: example.parentText, authorId: "other" } : undefined,
  }, { siblings: [], web3Mode: DEFAULT_SETTINGS.web3Mode }, { weights: effectiveWeights(DEFAULT_SETTINGS) });
}

export function evaluateFeedback(records: FeedbackRecord[]) {
  const reviewed = records.filter(r => r.status === "slop" || r.status === "useful");
  const totals = { caught: 0, missed: 0, kept: 0, falsePositives: 0, conflicting: 0 };
  const errorsByReason: Record<string, number> = {};
  for (const { reports } of groupExamples(reviewed)) {
    const first = reports[0]!;
    const verdict = first.status as Label;
    if (reports.some(r => r.status !== verdict)) {
      totals.conflicting++;
      continue;
    }
    const flagged = rescore(first.example).value >= DEFAULT_SETTINGS.threshold;
    const metric = verdict === "slop"
      ? (flagged ? "caught" : "missed")
      : (flagged ? "falsePositives" : "kept");
    totals[metric]++;
    if ((verdict === "slop") !== flagged) {
      for (const reason of new Set(reports.map(r => r.example.reason))) {
        errorsByReason[reason] = (errorsByReason[reason] ?? 0) + 1;
      }
    }
  }
  return { totals, errorsByReason };
}
