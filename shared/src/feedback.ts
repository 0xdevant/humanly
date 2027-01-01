import type { Platform } from "./types/post.js";

// An explicit report is an example for the pattern library, never an account
// report. Only the fields in this contract may cross the browser boundary.
export const reasons = {
  general: "Other / no reason",
  generic: "Generic praise",
  echo: "Rephrases the original",
  draft: "Unfinished draft or assistant text",
  bait: "Engagement bait",
  repeated: "Repeated replies",
  promotion: "Unrelated promotion",
  greeting: "Ordinary greeting",
  specific: "Specific or helpful reply",
  quoted: "Quote or discussion",
} as const;

export type Label = "slop" | "useful";
export type FeedbackStatus = "pending" | Label | "dismissed";
export interface FeedbackDraft {
  platform: Platform;
  text: string;
  parentText?: string;
  localScore: number;
}
export interface Feedback extends FeedbackDraft {
  label: Label;
  reason: keyof typeof reasons;
  patternVersion: number;
}

export const MAX_EXCERPT = 2000;

export function excerpt(text: string): string {
  // Best effort only. People can still be named in prose. The sender can edit
  // both excerpts before the separate confirmation.
  const masked = text.replace(/(?:https?:\/\/|www\.)[^\s<>]+/giu, "[link]")
    .replace(/(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu, "[email]")
    .replace(/@[\p{L}\p{N}_.-]+/gu, "[@]")
    .replace(/\r\n?/g, "\n").trim().slice(0, MAX_EXCERPT);
  // The textarea limit counts UTF-16 units. Keep a trailing half-emoji out.
  return masked.replace(/[\uD800-\uDBFF]$/, "");
}

export function parseFeedback(body: unknown): Feedback | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (Object.keys(b).some(k => !["platform", "text", "parentText", "localScore", "label", "reason", "patternVersion"].includes(k))) return null;
  const valid = (v: unknown): v is string =>
    typeof v === "string" && v.length <= MAX_EXCERPT && !!v.trim() && !v.includes("\0");
  if ((b.platform !== "x" && b.platform !== "threads") ||
      (b.label !== "slop" && b.label !== "useful") ||
      typeof b.reason !== "string" || !Object.hasOwn(reasons, b.reason) ||
      !valid(b.text) || (b.parentText !== undefined && !valid(b.parentText)) ||
      typeof b.localScore !== "number" || !Number.isInteger(b.localScore) || b.localScore < 0 || b.localScore > 100 ||
      typeof b.patternVersion !== "number" || !Number.isSafeInteger(b.patternVersion) || b.patternVersion < 1) return null;
  return {
    platform: b.platform, label: b.label, reason: b.reason as keyof typeof reasons,
    localScore: b.localScore, patternVersion: b.patternVersion, text: b.text.trim(),
    ...(b.parentText === undefined ? {} : { parentText: b.parentText.trim() }),
  };
}
