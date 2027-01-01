import type { BlocklistEntry } from "../../shared/src/blocklist.js";
import { LISTING_THRESHOLD, list } from "./blocklist-service.js";
import type { ReportRecord, Store } from "./store/types.js";

/**
 * User reports.
 *
 * **A report is a trigger for re-review, never a vote.** This is the whole
 * design and the reason there is no reputation system here: sybil-resistant
 * reputation is about as hard as the detection problem itself, and a list
 * anyone can write to by piling on is a false-accusation machine.
 *
 * So `count` ranks the queue and nothing else. The only path onto the shared
 * list runs through `review()`, which takes a score produced by the same
 * scoring pipeline the extension runs and refuses anything below the listing
 * bar. A thousand coordinated reports move an account up the queue; they cannot
 * make a real person's replies score as a coordinated swarm.
 */

export interface ReportInput {
  platform: BlocklistEntry["platform"];
  accountId: string;
  handle?: string;
}

export function validateReport(body: unknown): ReportInput | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;

  if (b.platform !== "x" && b.platform !== "threads") return null;
  if (typeof b.accountId !== "string" || !/^[A-Za-z0-9_:-]{1,64}$/.test(b.accountId)) return null;

  const handle =
    typeof b.handle === "string" && /^[A-Za-z0-9_.]{1,30}$/.test(b.handle) ? b.handle : undefined;

  return { platform: b.platform, accountId: b.accountId, handle };
}

/** Queues an account for re-scoring. Idempotent per account, not per reporter. */
export async function report(store: Store, input: ReportInput): Promise<ReportRecord> {
  const now = new Date().toISOString();
  const existing = await store.getReport(input.accountId);

  const record: ReportRecord = existing
    ? {
        ...existing,
        count: existing.count + 1,
        lastReportedAt: now,
        handleAtReport: input.handle ?? existing.handleAtReport,
        // A previously rejected account can be re-queued — accounts do change
        // hands and behaviour — but a listed one is already where it belongs.
        status: existing.status === "listed" ? "listed" : "queued",
      }
    : {
        accountId: input.accountId,
        platform: input.platform,
        handleAtReport: input.handle,
        count: 1,
        firstReportedAt: now,
        lastReportedAt: now,
        status: "queued",
      };

  await store.putReport(record);
  return record;
}

/** The queue, most-reported first. Report count ranks the work; it never decides it. */
export function queue(store: Store, limit = 100): Promise<ReportRecord[]> {
  return store.queuedReports(limit);
}

export interface ReviewVerdict {
  accountId: string;
  /** From the scoring pipeline — not from the report count. */
  score: number;
  evidence: string;
  reason?: BlocklistEntry["reason"];
}

/**
 * Applies a pipeline verdict to a queued account.
 *
 * Below the bar the account is marked reviewed and *stays off the list*. That
 * is the common outcome and it is the correct one: most reported accounts are
 * people someone disliked.
 */
export async function review(
  store: Store,
  verdict: ReviewVerdict,
): Promise<{ listed: boolean; version: number }> {
  const record = await store.getReport(verdict.accountId);
  if (!record) return { listed: false, version: await store.version() };

  if (verdict.score < LISTING_THRESHOLD) {
    await store.putReport({ ...record, status: "rejected" });
    return { listed: false, version: await store.version() };
  }

  const entry: BlocklistEntry = {
    accountId: record.accountId,
    platform: record.platform,
    reason: verdict.reason ?? "coordination",
    addedAt: new Date().toISOString(),
    evidence: verdict.evidence,
    handleAtListing: record.handleAtReport,
  };

  const version = await list(store, [entry]);
  await store.putReport({ ...record, status: "listed" });

  return { listed: true, version };
}
