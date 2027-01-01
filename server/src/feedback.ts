import { hashToken } from "./auth.js";
import type { Feedback } from "../../shared/src/feedback.js";
import type { Store } from "./store/types.js";

export const RETENTION_DAYS = 90;
export function pruneFeedback(store: Store, now = Date.now()): Promise<void> {
  return store.pruneFeedback(new Date(now - RETENTION_DAYS * 86_400_000).toISOString());
}

// Keep examples with different conversations separate. A reply may be
// useful in one context and meaningless in another.
export function exampleKey(example: Feedback): string {
  const canonical = (s: string) => s.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();
  return JSON.stringify([example.platform, canonical(example.text), canonical(example.parentText ?? "")]);
}

// Retries, reason changes and upgrades cannot multiply one installation's
// report for the same example or overwrite a reviewer decision.
export async function receiveFeedback(store: Store, contributor: string, example: Feedback) {
  const id = await hashToken(JSON.stringify([contributor, exampleKey(example)]));
  const added = await store.addFeedback({
    id, contributor, example, createdAt: new Date().toISOString(), status: "pending",
  });
  return { receipt: id.slice(0, 12), duplicate: !added };
}
