import type { FeedbackStatus } from "../../../shared/src/feedback.js";
import type { BlocklistEntry } from "../../../shared/src/blocklist.js";
import type {
  AccountRecord,
  FeedbackRecord,
  CandidateRecord,
  Removal,
  ReportRecord,
  Store,
  VersionedEntry,
} from "./types.js";

/**
 * In-memory store, with optional write-through to a JSON file.
 *
 * Kept after the move to D1 rather than deleted, because every test in the
 * suite runs against it: the alternative is either mocking D1 or requiring a
 * database to run `npm test`, and both make the tests worse. It is also what
 * `npm run serve` uses for local work against the extension.
 *
 * Not a production store — one process only, and two instances would diverge
 * silently. Production is D1.
 */

export interface Snapshot {
  accounts: Record<string, AccountRecord>;
  tokens: Record<string, string>;
  blocklist: Record<string, VersionedEntry>;
  removals: Record<string, Removal>;
  candidates: Record<string, CandidateRecord>;
  feedback: Record<string, FeedbackRecord>;
  reports: Record<string, ReportRecord>;
  version: number;
}

export function emptySnapshot(): Snapshot {
  return {
    accounts: {},
    tokens: {},
    blocklist: {},
    removals: {},
    candidates: {},
    reports: {},
    feedback: {},
    version: 0,
  };
}

export class MemoryStore implements Store {
  constructor(
    readonly data: Snapshot = emptySnapshot(),
    private readonly persist: (data: Snapshot) => Promise<void> = async () => {},
  ) {}

  private save(): Promise<void> {
    return this.persist(this.data);
  }

  async createAccount(record: AccountRecord): Promise<void> {
    this.data.accounts[record.accountKey] = record;
    this.data.tokens[record.tokenHash] = record.accountKey;
    await this.save();
  }

  async accountByTokenHash(tokenHash: string): Promise<string | null> {
    return this.data.tokens[tokenHash] ?? null;
  }

  async version(): Promise<number> {
    return this.data.version;
  }

  async bumpVersion(): Promise<number> {
    return ++this.data.version;
  }

  async allEntries(): Promise<BlocklistEntry[]> {
    return Object.values(this.data.blocklist).map((v) => v.entry);
  }

  async entriesChangedAfter(version: number): Promise<BlocklistEntry[]> {
    return Object.values(this.data.blocklist)
      .filter((v) => v.changedAt > version)
      .map((v) => v.entry);
  }

  async putEntries(entries: BlocklistEntry[], version: number): Promise<void> {
    for (const entry of entries) {
      this.data.blocklist[entry.accountId] = { entry, changedAt: version };
      // A re-listed account is no longer removed; leaving the tombstone would
      // have the client delete the entry it just received.
      delete this.data.removals[entry.accountId];
    }
    await this.save();
  }

  async deleteEntries(accountIds: string[], version: number, at: string): Promise<void> {
    for (const id of accountIds) {
      delete this.data.blocklist[id];
      this.data.removals[id] = { accountId: id, version, at };
    }
    await this.save();
  }

  async removalsAfter(version: number): Promise<Removal[]> {
    return Object.values(this.data.removals).filter((r) => r.version > version);
  }

  async entriesAddedBefore(cutoff: string): Promise<string[]> {
    return Object.values(this.data.blocklist)
      .filter((v) => v.entry.addedAt < cutoff)
      .map((v) => v.entry.accountId);
  }

  async pruneRemovalsBefore(cutoff: string): Promise<void> {
    let dropped = false;
    for (const [id, removal] of Object.entries(this.data.removals)) {
      if (removal.at < cutoff) {
        delete this.data.removals[id];
        dropped = true;
      }
    }
    if (dropped) await this.save();
  }

  async getCandidate(accountId: string): Promise<CandidateRecord | null> {
    return this.data.candidates[accountId] ?? null;
  }

  async putCandidate(candidate: CandidateRecord): Promise<void> {
    this.data.candidates[candidate.accountId] = candidate;
    await this.save();
  }

  async queuedCandidates(limit: number): Promise<CandidateRecord[]> {
    return Object.values(this.data.candidates)
      .filter((c) => c.status === "queued")
      .slice(0, limit);
  }

  async addFeedback(record: FeedbackRecord): Promise<boolean> {
    if (Object.hasOwn(this.data.feedback, record.id)) return false;
    this.data.feedback[record.id] = record;
    await this.save();
    return true;
  }

  async feedbackFor(contributor: string, limit: number): Promise<FeedbackRecord[]> {
    return Object.values(this.data.feedback).filter(r => r.contributor === contributor)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  }

  async feedbackQueue(reviewed: boolean, limit: number): Promise<FeedbackRecord[]> {
    return Object.values(this.data.feedback).filter(r => reviewed
      ? r.status === "slop" || r.status === "useful" : r.status === "pending")
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(0, limit);
  }

  async reviewFeedback(id: string, status: Exclude<FeedbackStatus, "pending">): Promise<boolean> {
    const item = this.data.feedback[id];
    if (!item || item.status !== "pending") return false;
    item.status = status;
    if (status === "dismissed") item.example = { ...item.example, text: "", parentText: undefined };
    await this.save();
    return true;
  }

  async pruneFeedback(cutoff: string): Promise<void> {
    let changed = false;
    for (const [id, entry] of Object.entries(this.data.feedback)) {
      if (entry.createdAt >= cutoff) continue;
      delete this.data.feedback[id];
      changed = true;
    }
    if (changed) await this.save();
  }

  async getReport(accountId: string): Promise<ReportRecord | null> {
    return this.data.reports[accountId] ?? null;
  }

  async putReport(report: ReportRecord): Promise<void> {
    this.data.reports[report.accountId] = report;
    await this.save();
  }

  async queuedReports(limit: number): Promise<ReportRecord[]> {
    return Object.values(this.data.reports)
      .filter((r) => r.status === "queued")
      .sort((a, b) => b.count - a.count)
      .slice(0, limit);
  }
}
