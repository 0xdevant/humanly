import type { FeedbackStatus } from "../../../shared/src/feedback.js";
import type { BlocklistEntry } from "../../../shared/src/blocklist.js";
import type {
  AccountRecord,
  FeedbackRecord,
  CandidateRecord,
  Observation,
  Removal,
  ReportRecord,
  Store,
  VersionedEntry,
} from "./types.js";

// The Worker and the offline SQLite tests use this subset of the D1 API.
export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch(statements: D1PreparedStatement[]): Promise<unknown[]>;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

export class D1Store implements Store {
  constructor(private readonly db: D1Database) {}

  // --- accounts ---

  async createAccount(record: AccountRecord): Promise<void> {
    await this.db
      .prepare("INSERT INTO accounts (account_key, token_hash, created_at) VALUES (?, ?, ?)")
      .bind(record.accountKey, record.tokenHash, record.createdAt)
      .run();
  }

  async accountByTokenHash(tokenHash: string): Promise<string | null> {
    const row = await this.db
      .prepare("SELECT account_key FROM accounts WHERE token_hash = ?")
      .bind(tokenHash)
      .first<{ account_key: string }>();
    return row?.account_key ?? null;
  }

  // --- blocklist ---

  async version(): Promise<number> {
    const row = await this.db
      .prepare("SELECT value FROM meta WHERE key = 'blocklist_version'")
      .first<{ value: number }>();
    return row ? Number(row.value) : 0;
  }

  /**
   * Increments and returns in one statement.
   *
   * Read-then-write would race: two contributors listing at the same moment
   * would both read N and both write N+1, and two different sets of entries
   * would claim the same version. A client that synced between them would never
   * receive the second set, because the delta filter is `changed_at > since`.
   */
  async bumpVersion(): Promise<number> {
    const row = await this.db
      .prepare(
        `UPDATE meta SET value = value + 1
         WHERE key = 'blocklist_version'
         RETURNING value`,
      )
      .first<{ value: number }>();
    return row ? Number(row.value) : 0;
  }

  async allEntries(): Promise<BlocklistEntry[]> {
    const { results } = await this.db.prepare("SELECT * FROM blocklist").all();
    return results.map(toEntry);
  }

  async entriesChangedAfter(version: number): Promise<BlocklistEntry[]> {
    const { results } = await this.db
      .prepare("SELECT * FROM blocklist WHERE changed_at > ?")
      .bind(version)
      .all();
    return results.map(toEntry);
  }

  async putEntries(entries: BlocklistEntry[], version: number): Promise<void> {
    if (entries.length === 0) return;

    const statements = entries.flatMap((entry) => [
      this.db
        .prepare(
          `INSERT INTO blocklist
             (account_id, platform, reason, added_at, evidence, handle_at_listing, changed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(account_id) DO UPDATE SET
             platform = excluded.platform,
             reason = excluded.reason,
             added_at = excluded.added_at,
             evidence = excluded.evidence,
             handle_at_listing = excluded.handle_at_listing,
             changed_at = excluded.changed_at`,
        )
        .bind(
          entry.accountId,
          entry.platform,
          entry.reason,
          entry.addedAt,
          entry.evidence,
          entry.handleAtListing ?? null,
          version,
        ),
      // Re-listing clears the tombstone, or the client would delete the entry
      // it just received.
      this.db.prepare("DELETE FROM removals WHERE account_id = ?").bind(entry.accountId),
    ]);

    await this.db.batch(statements);
  }

  async deleteEntries(accountIds: string[], version: number, at: string): Promise<void> {
    if (accountIds.length === 0) return;

    await this.db.batch(
      accountIds.flatMap((id) => [
        this.db.prepare("DELETE FROM blocklist WHERE account_id = ?").bind(id),
        this.db
          .prepare(
            `INSERT INTO removals (account_id, version, at) VALUES (?, ?, ?)
             ON CONFLICT(account_id) DO UPDATE SET version = excluded.version, at = excluded.at`,
          )
          .bind(id, version, at),
      ]),
    );
  }

  async removalsAfter(version: number): Promise<Removal[]> {
    const { results } = await this.db
      .prepare("SELECT * FROM removals WHERE version > ?")
      .bind(version)
      .all();
    return results.map((r) => ({
      accountId: String(r.account_id),
      version: Number(r.version),
      at: String(r.at),
    }));
  }

  async entriesAddedBefore(cutoff: string): Promise<string[]> {
    const { results } = await this.db
      .prepare("SELECT account_id FROM blocklist WHERE added_at < ?")
      .bind(cutoff)
      .all<{ account_id: string }>();
    return results.map((r) => String(r.account_id));
  }

  async pruneRemovalsBefore(cutoff: string): Promise<void> {
    await this.db.prepare("DELETE FROM removals WHERE at < ?").bind(cutoff).run();
  }

  // --- contributed evidence ---

  async getCandidate(accountId: string): Promise<CandidateRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM candidates WHERE account_id = ?")
      .bind(accountId)
      .first();
    return row ? toCandidate(row) : null;
  }

  async putCandidate(candidate: CandidateRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO candidates
           (account_id, platform, handle_at_report, observations, status,
            first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(account_id) DO UPDATE SET
           platform = excluded.platform,
           handle_at_report = excluded.handle_at_report,
           observations = excluded.observations,
           status = excluded.status,
           last_seen_at = excluded.last_seen_at`,
      )
      .bind(
        candidate.accountId,
        candidate.platform,
        candidate.handleAtReport ?? null,
        JSON.stringify(candidate.observations),
        candidate.status,
        candidate.firstSeenAt,
        candidate.lastSeenAt,
      )
      .run();
  }

  async queuedCandidates(limit: number): Promise<CandidateRecord[]> {
    const { results } = await this.db
      .prepare("SELECT * FROM candidates WHERE status = 'queued' LIMIT ?")
      .bind(limit)
      .all();
    return results.map(toCandidate);
  }

  // --- private pattern examples ---

  async addFeedback(record: FeedbackRecord): Promise<boolean> {
    const inserted = await this.db.prepare(
      "INSERT INTO pattern_feedback(id,contributor,example,status,created_at) VALUES (?,?,?,?,?) " +
      "ON CONFLICT(id) DO NOTHING RETURNING id",
    ).bind(record.id, record.contributor, JSON.stringify(record.example), record.status, record.createdAt).first();
    return !!inserted;
  }

  async feedbackFor(contributor: string, limit: number): Promise<FeedbackRecord[]> {
    const rows = await this.db.prepare(
      "SELECT * FROM pattern_feedback WHERE contributor = ? ORDER BY created_at DESC LIMIT ?",
    ).bind(contributor, limit).all();
    return rows.results.map(toFeedback);
  }

  async feedbackQueue(reviewed: boolean, limit: number): Promise<FeedbackRecord[]> {
    const where = reviewed ? "status IN ('slop','useful')" : "status = 'pending'";
    const rows = await this.db.prepare(
      "SELECT * FROM pattern_feedback WHERE " + where + " ORDER BY created_at LIMIT ?",
    ).bind(limit).all();
    return rows.results.map(toFeedback);
  }

  async reviewFeedback(id: string, status: Exclude<FeedbackStatus, "pending">): Promise<boolean> {
    const row = await this.db.prepare(
      "UPDATE pattern_feedback SET status = ?, example = CASE WHEN ? = 'dismissed' " +
      "THEN json_set(json_remove(example, '$.parentText'), '$.text', '') ELSE example END " +
      "WHERE id = ? AND status = 'pending' RETURNING id",
    ).bind(status, status, id).first();
    return !!row;
  }

  async pruneFeedback(cutoff: string): Promise<void> {
    await this.db.prepare("DELETE FROM pattern_feedback WHERE created_at < ?").bind(cutoff).run();
  }

  // --- account reports ---

  async getReport(accountId: string): Promise<ReportRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM reports WHERE account_id = ?")
      .bind(accountId)
      .first();
    return row ? toReport(row) : null;
  }

  async putReport(report: ReportRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO reports
           (account_id, platform, handle_at_report, count,
            first_reported_at, last_reported_at, status)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(account_id) DO UPDATE SET
           handle_at_report = excluded.handle_at_report,
           count = excluded.count,
           last_reported_at = excluded.last_reported_at,
           status = excluded.status`,
      )
      .bind(
        report.accountId,
        report.platform,
        report.handleAtReport ?? null,
        report.count,
        report.firstReportedAt,
        report.lastReportedAt,
        report.status,
      )
      .run();
  }

  async queuedReports(limit: number): Promise<ReportRecord[]> {
    const { results } = await this.db
      .prepare("SELECT * FROM reports WHERE status = 'queued' ORDER BY count DESC LIMIT ?")
      .bind(limit)
      .all();
    return results.map(toReport);
  }
}

function toEntry(row: Record<string, unknown>): BlocklistEntry {
  return {
    accountId: String(row.account_id),
    platform: row.platform as BlocklistEntry["platform"],
    reason: row.reason as BlocklistEntry["reason"],
    addedAt: String(row.added_at),
    evidence: String(row.evidence),
    ...(row.handle_at_listing ? { handleAtListing: String(row.handle_at_listing) } : {}),
  };
}

function toCandidate(row: Record<string, unknown>): CandidateRecord {
  return {
    accountId: String(row.account_id),
    platform: row.platform as BlocklistEntry["platform"],
    ...(row.handle_at_report ? { handleAtReport: String(row.handle_at_report) } : {}),
    observations: parseJson<Observation[]>(row.observations, []),
    status: row.status as CandidateRecord["status"],
    firstSeenAt: String(row.first_seen_at),
    lastSeenAt: String(row.last_seen_at),
  };
}

function toFeedback(row: Record<string, unknown>): FeedbackRecord {
  return {
    id: String(row.id), contributor: String(row.contributor), createdAt: String(row.created_at),
    status: row.status as FeedbackStatus, example: JSON.parse(String(row.example)),
  };
}

function toReport(row: Record<string, unknown>): ReportRecord {
  return {
    accountId: String(row.account_id),
    platform: row.platform as BlocklistEntry["platform"],
    ...(row.handle_at_report ? { handleAtReport: String(row.handle_at_report) } : {}),
    count: Number(row.count),
    firstReportedAt: String(row.first_reported_at),
    lastReportedAt: String(row.last_reported_at),
    status: row.status as ReportRecord["status"],
  };
}

/**
 * A row we cannot parse is a row written by a version we do not understand.
 * Falling back beats throwing inside a request that could otherwise succeed.
 */
function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string") return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export type { VersionedEntry };
