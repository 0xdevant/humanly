import type { BlocklistEntry } from "../../shared/src/blocklist.js";
import type { CandidateRecord, Observation, Store } from "./store/types.js";

/**
 * Contributed evidence: how the shared list grows.
 *
 * The design is constrained by something discovered after the original plan was
 * written. The server cannot fetch reply content — X blocks automated fetching,
 * and Threads serves the parent post to crawlers but never the replies. Only a
 * client, inside the user's own authenticated session, can see a thread.
 *
 * That removes more than the ability to re-score an account. It removes the
 * server's ability to verify **attribution**: nothing binds submitted text to
 * the account it is submitted under. A contributor can send invented
 * farmed-sounding text against a real person's numeric id, and no scheme fixes
 * it — not a client-computed verdict, not a content hash, not N-of-M agreement
 * across anonymous install tokens, which are client-generated and therefore
 * free to mint.
 *
 * Contributions rank the queue. A human reviews the text and matching
 * signals in triage.ts before deciding whether to list an account.
 *
 * Corroboration is counted the way `reports.ts` counts reports, and with the
 * same caveat: it ranks the work, it never decides it.
 */

export interface ContributionInput {
  platform: BlocklistEntry["platform"];
  accountId: string;
  handle?: string;
  replyText: string;
  parentText: string;
  parentId: string;
  localSignals: string[];
  localScore: number;
}

/** Beyond this a submission is not a reply, and storing it is storing an essay. */
const MAX_TEXT = 2_000;

/** Below this, the client had no business submitting: only confident calls contribute. */
export const MIN_CONTRIBUTED_SCORE = 70;

export function validateContribution(body: unknown): ContributionInput | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;

  if (b.platform !== "x" && b.platform !== "threads") return null;
  if (typeof b.accountId !== "string" || !/^[A-Za-z0-9_:.-]{1,64}$/.test(b.accountId)) return null;

  const text = (key: string): string | null => {
    const value = b[key];
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed && trimmed.length <= MAX_TEXT ? trimmed : null;
  };

  const replyText = text("replyText");
  const parentText = text("parentText");
  if (!replyText || !parentText) return null;
  if (typeof b.parentId !== "string" || !b.parentId) return null;

  const localScore =
    typeof b.localScore === "number" && Number.isFinite(b.localScore)
      ? Math.min(100, Math.max(0, Math.round(b.localScore)))
      : 0;
  // The client claiming a low score has told us this is not a candidate.
  if (localScore < MIN_CONTRIBUTED_SCORE) return null;

  return {
    platform: b.platform,
    accountId: b.accountId,
    handle:
      typeof b.handle === "string" && /^[A-Za-z0-9_.]{1,30}$/.test(b.handle) ? b.handle : undefined,
    replyText,
    parentText,
    parentId: b.parentId,
    localSignals: Array.isArray(b.localSignals)
      ? b.localSignals.filter((s): s is string => typeof s === "string").slice(0, 8)
      : [],
    localScore,
  };
}

/**
 * Distinct contributors among the retained observations.
 *
 * Saturates at `MAX_OBSERVATIONS`, and that is deliberate rather than a leak of
 * the storage cap into the meaning. This number only orders a queue: an account
 * twenty people's scorers agree on is at the top of the list, and the
 * twenty-first tells a reviewer nothing they were not already going to act on.
 * Treating it as a strength-of-evidence measure is exactly the mistake the
 * design refuses to make.
 */
export function corroboration(candidate: CandidateRecord): number {
  return new Set(candidate.observations.map((o) => o.contributor)).size;
}

/** Cap per account so one contributor cannot grow the record without limit. */
const MAX_OBSERVATIONS = 20;

export async function contribute(
  store: Store,
  contributor: string,
  input: ContributionInput,
): Promise<{ recorded: boolean; corroboration: number }> {
  const existing = await store.getCandidate(input.accountId);

  // Already adjudicated. A listed account needs no more evidence, and a
  // rejected one should not be re-queued by the same evidence arriving again —
  // that would be a pile-on with extra steps.
  if (existing && existing.status !== "queued") {
    return { recorded: false, corroboration: corroboration(existing) };
  }

  const now = new Date().toISOString();
  const observation: Observation = {
    contributor,
    replyText: input.replyText,
    parentText: input.parentText,
    parentId: input.parentId,
    localSignals: input.localSignals,
    localScore: input.localScore,
    at: now,
  };

  const record: CandidateRecord = existing ?? {
    accountId: input.accountId,
    platform: input.platform,
    handleAtReport: input.handle,
    observations: [],
    status: "queued",
    firstSeenAt: now,
    lastSeenAt: now,
  };

  // One contributor reporting the same reply twice is one observation. Distinct
  // replies from the same contributor are kept: an account farming across
  // several threads is exactly the pattern worth seeing.
  const duplicate = record.observations.some(
    (o) => o.contributor === contributor && o.replyText === input.replyText,
  );
  if (!duplicate) {
    record.observations = [...record.observations, observation].slice(-MAX_OBSERVATIONS);
  }

  record.lastSeenAt = now;
  record.handleAtReport = input.handle ?? record.handleAtReport;
  await store.putCandidate(record);

  return { recorded: !duplicate, corroboration: corroboration(record) };
}

export interface QueueEntry {
  candidate: CandidateRecord;
  corroboration: number;
  /** Highest local score any contributor reported. */
  peakLocalScore: number;
}

/**
 * The review queue, most corroborated first.
 *
 * Ranking is by distinct contributors, then by the strongest local score. It is
 * ordering work for a human, not deciding anything — an account at the top of
 * this list has had several people's scorers agree, which is a reason to look
 * first and nothing more.
 */
export async function reviewQueue(store: Store, limit = 50): Promise<QueueEntry[]> {
  const queued = await store.queuedCandidates(limit);
  return queued
    .map((candidate) => ({
      candidate,
      corroboration: corroboration(candidate),
      peakLocalScore: Math.max(...candidate.observations.map((o) => o.localScore), 0),
    }))
    .sort((a, b) => b.corroboration - a.corroboration || b.peakLocalScore - a.peakLocalScore)
    .slice(0, limit);
}
