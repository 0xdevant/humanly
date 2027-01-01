import type { Feedback, FeedbackStatus } from "../../../shared/src/feedback.js";
import type { BlocklistEntry } from "../../../shared/src/blocklist.js";

/**
 * The storage contract.
 *
 * This exists because the previous design had six modules reaching into a
 * single in-memory snapshot (`db.data.candidates`, `db.data.blocklist`, …).
 * That is fine for one process and impossible on Workers, where there is no
 * filesystem and no shared memory between requests — so the storage model was
 * leaking into every module that had an opinion about farming.
 *
 * The methods are deliberately shaped around what callers actually do rather
 * than around the tables. `entriesChangedAfter` is a delta query, not a scan;
 * `bumpVersion` is the one operation the delta contract depends on being
 * monotonic. Anything that looks like a general-purpose ORM here would be a
 * mistake — there are two implementations and they only need to agree on this.
 */

export interface AccountRecord {
  accountKey: string;
  tokenHash: string;
  createdAt: string;
}

/** One observation of one reply, submitted by one contributor. */
export interface Observation {
  contributor: string;
  replyText: string;
  parentText: string;
  parentId: string;
  localSignals: string[];
  localScore: number;
  at: string;
}

export interface CandidateRecord {
  accountId: string;
  platform: BlocklistEntry["platform"];
  handleAtReport?: string;
  observations: Observation[];
  status: "queued" | "listed" | "rejected";
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface FeedbackRecord {
  id: string;
  contributor: string;
  example: Feedback;
  status: FeedbackStatus;
  createdAt: string;
}

export interface ReportRecord {
  accountId: string;
  platform: BlocklistEntry["platform"];
  handleAtReport?: string;
  count: number;
  firstReportedAt: string;
  lastReportedAt: string;
  status: "queued" | "reviewed" | "listed" | "rejected";
}

export interface VersionedEntry {
  entry: BlocklistEntry;
  changedAt: number;
}

export interface Removal {
  accountId: string;
  version: number;
  at: string;
}

export interface Store {
  // --- accounts ---
  createAccount(record: AccountRecord): Promise<void>;
  accountByTokenHash(tokenHash: string): Promise<string | null>;

  // --- blocklist ---
  version(): Promise<number>;
  /** Returns the new version. Must be monotonic; the delta contract rests on it. */
  bumpVersion(): Promise<number>;
  allEntries(): Promise<BlocklistEntry[]>;
  entriesChangedAfter(version: number): Promise<BlocklistEntry[]>;
  putEntries(entries: BlocklistEntry[], version: number): Promise<void>;
  deleteEntries(accountIds: string[], version: number, at: string): Promise<void>;
  removalsAfter(version: number): Promise<Removal[]>;
  /** Entries whose `addedAt` is older than the cutoff, for ageing. */
  entriesAddedBefore(cutoff: string): Promise<string[]>;
  pruneRemovalsBefore(cutoff: string): Promise<void>;

  // --- contributed evidence ---
  getCandidate(accountId: string): Promise<CandidateRecord | null>;
  putCandidate(candidate: CandidateRecord): Promise<void>;
  queuedCandidates(limit: number): Promise<CandidateRecord[]>;

  // Private pattern examples. Decisions never call the listing pipeline.
  addFeedback(record: FeedbackRecord): Promise<boolean>;
  feedbackFor(contributor: string, limit: number): Promise<FeedbackRecord[]>;
  feedbackQueue(reviewed: boolean, limit: number): Promise<FeedbackRecord[]>;
  reviewFeedback(id: string, status: Exclude<FeedbackStatus, "pending">): Promise<boolean>;
  pruneFeedback(cutoff: string): Promise<void>;

  // --- reports ---
  getReport(accountId: string): Promise<ReportRecord | null>;
  putReport(report: ReportRecord): Promise<void>;
  queuedReports(limit: number): Promise<ReportRecord[]>;
}
