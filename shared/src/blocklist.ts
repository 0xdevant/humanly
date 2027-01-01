/**
 * The shared list of accounts known to farm engagement or run scams.
 *
 * Two schema decisions here are expensive to reverse, so they are fixed from
 * the start:
 *
 * 1. Entries key on the platform's **numeric account id**, never the @handle.
 *    Handles are recycled — a handle-keyed list eventually punishes whoever
 *    inherits a renamed account, and unwinding that once the list has grown is
 *    genuinely painful.
 *
 * 2. Every entry carries `addedAt` and the evidence that put it there.
 *    Listings are not permanent: accounts get sold, abandoned, or reform. An
 *    entry with no provenance cannot be reviewed or appealed, and an entry
 *    with no age cannot be expired.
 */

export type BlocklistReason = "coordination" | "scam" | "impersonation" | "manual";

export interface BlocklistEntry {
  /** Platform-native numeric account id. Not a handle. */
  accountId: string;
  platform: "x" | "threads";
  reason: BlocklistReason;
  /** ISO 8601. Drives ageing into re-review. */
  addedAt: string;
  /** Why this account was listed — shown to the user and on appeal. */
  evidence: string;
  /** Handle at listing time. Display only; may already be stale. */
  handleAtListing?: string;
}

export interface BlocklistDelta {
  /** Monotonic. The client sends its current version and gets the difference. */
  version: number;
  entries: BlocklistEntry[];
  /** Account ids delisted since the client's version — appeals, expiries. */
  removed?: string[];
  /** True when the server sent the whole list rather than a difference. */
  full?: boolean;
}

export interface BlocklistState {
  version: number;
  entries: Record<string, BlocklistEntry>;
  updatedAt: string;
}

export const EMPTY_BLOCKLIST: BlocklistState = {
  version: 0,
  entries: {},
  updatedAt: new Date(0).toISOString(),
};

/**
 * Entries older than this are stale enough that we stop trusting them.
 *
 * The list must be able to forget. An account listed two years ago may have
 * been sold, abandoned, or cleaned up, and a list that only ever grows becomes
 * a permanent record of accusations nobody re-checked.
 */
export const ENTRY_MAX_AGE_DAYS = 180;

/**
 * Applies a delta to local state.
 *
 * Rejects out-of-order and replayed deltas rather than merging them: applying
 * an older delta over newer state would silently resurrect delisted accounts,
 * which is the failure mode that hurts a wrongly-listed person twice.
 */
export function applyDelta(state: BlocklistState, delta: BlocklistDelta): BlocklistState {
  if (!delta.full && delta.version <= state.version) return state;

  const entries = delta.full ? {} : { ...state.entries };

  for (const entry of delta.entries) {
    if (!isValidEntry(entry)) continue;
    entries[entry.accountId] = entry;
  }
  for (const accountId of delta.removed ?? []) {
    delete entries[accountId];
  }

  return {
    version: delta.version,
    entries,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Drops entries past their age limit. Run on read rather than on write, so a
 * client that has not synced for months still stops acting on stale listings.
 */
export function pruneStale(
  state: BlocklistState,
  now: number = Date.now(),
  maxAgeDays: number = ENTRY_MAX_AGE_DAYS,
): BlocklistState {
  const cutoff = now - maxAgeDays * 86_400_000;
  const entries: Record<string, BlocklistEntry> = {};
  let dropped = 0;

  for (const [id, entry] of Object.entries(state.entries)) {
    if (isValidEntry(entry) && entry.accountId === id && Date.parse(entry.addedAt) >= cutoff) entries[id] = entry;
    else dropped++;
  }

  return dropped === 0 ? state : { ...state, entries };
}

/** Lookup set for the content script's hot path. */
export function toLookupSet(state: BlocklistState): Set<string> {
  return new Set(Object.keys(state.entries));
}

function isValidEntry(entry: unknown): entry is BlocklistEntry {
  if (typeof entry !== "object" || entry === null) return false;
  const e = entry as Record<string, unknown>;
  return (
    typeof e.accountId === "string" &&
    /^\d{1,24}$/.test(e.accountId) &&
    (e.platform === "x" || e.platform === "threads") &&
    typeof e.addedAt === "string" &&
    !Number.isNaN(Date.parse(e.addedAt)) &&
    typeof e.evidence === "string" && e.evidence.trim().length > 0
  );
}
