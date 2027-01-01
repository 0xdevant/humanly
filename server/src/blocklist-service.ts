import {
  ENTRY_MAX_AGE_DAYS,
  type BlocklistDelta,
  type BlocklistEntry,
} from "../../shared/src/blocklist.js";
import type { Store } from "./store/types.js";

/**
 * Serves the shared list as a versioned delta.
 *
 * The version is a plain monotonic counter, bumped once per mutation batch.
 * Every entry records the version it last changed at, so a delta is a filter
 * rather than a diff computation — which is what makes the read path cheap
 * enough to sit behind a CDN and keeps the client's merge rule (reject anything
 * not newer) trivially correct.
 */

/** Listing bar. A report cannot reach this; only the scoring pipeline can. */
export const LISTING_THRESHOLD = 85;

export function currentVersion(store: Store): Promise<number> {
  return store.version();
}

/**
 * The difference since the client's version.
 *
 * A client at 0, or somehow ahead of us — a restored backup, a rolled-back
 * deploy — gets the whole list instead. Sending a partial delta to a client
 * whose state we cannot reason about is how delisted accounts get resurrected.
 */
export async function delta(store: Store, since: number): Promise<BlocklistDelta> {
  const version = await store.version();

  if (!Number.isFinite(since) || since <= 0 || since > version) {
    return { version, entries: (await store.allEntries()).map(publicEntry), full: true };
  }

  const entries = (await store.entriesChangedAfter(since)).map(publicEntry);
  const removed = (await store.removalsAfter(since)).map((r) => r.accountId);

  return removed.length > 0 ? { version, entries, removed } : { version, entries };
}

// Older records may include text supplied by contributors. Only return
// the fixed count format produced by triage, even on full resync.
function publicEntry(entry: BlocklistEntry): BlocklistEntry {
  const { accountId, platform, reason, addedAt, handleAtListing } = entry;
  const evidence = /^\d+ observations? from \d+ installations?$/.test(entry.evidence)
    ? entry.evidence : "Reviewed listing";
  return { accountId, platform, reason, addedAt, handleAtListing, evidence };
}

/** Adds or updates entries, all at one new version. */
export async function list(store: Store, entries: BlocklistEntry[]): Promise<number> {
  if (entries.length === 0) return store.version();

  const version = await store.bumpVersion();
  await store.putEntries(entries, version);
  return version;
}

/** Delists accounts — appeals, expiries, false positives found on review. */
export async function delist(store: Store, accountIds: string[]): Promise<number> {
  if (accountIds.length === 0) return store.version();

  const version = await store.bumpVersion();
  await store.deleteEntries(accountIds, version, new Date().toISOString());
  return version;
}

/**
 * Ages entries out of the list and drops tombstones nobody needs any more.
 *
 * The list must be able to forget: an account listed six months ago may have
 * been sold, abandoned or cleaned up, and a list that only grows is a permanent
 * record of accusations nobody re-checked.
 *
 * Tombstones expire on the same clock, and that is safe rather than merely
 * convenient — a client stale enough to have missed a removal older than
 * `ENTRY_MAX_AGE_DAYS` has already pruned the entry itself on age.
 */
export async function expire(store: Store, now: number = Date.now()): Promise<number> {
  const cutoff = new Date(now - ENTRY_MAX_AGE_DAYS * 86_400_000).toISOString();

  const stale = await store.entriesAddedBefore(cutoff);
  await store.pruneRemovalsBefore(cutoff);

  return stale.length > 0 ? delist(store, stale) : store.version();
}
