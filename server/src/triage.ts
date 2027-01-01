import type { BlocklistEntry } from "../../shared/src/blocklist.js";
import { list } from "./blocklist-service.js";
import { corroboration, reviewQueue } from "./contributions.js";
import type { CandidateRecord, Store } from "./store/types.js";

// A human reviewer compares the observations before deciding whether to list an account.
/** Publishes. The only path onto the shared list. */
export async function approve(
  store: Store,
  accountId: string,
  reason: BlocklistEntry["reason"] = "coordination",
): Promise<{ listed: boolean; version: number }> {
  const candidate = await store.getCandidate(accountId);
  // DOM-derived handles are provisional and can be reassigned.
  if (!candidate || candidate.status !== "queued" || !/^\d+$/.test(candidate.accountId)) {
    return { listed: false, version: await store.version() };
  }

  const entry: BlocklistEntry = {
    accountId: candidate.accountId,
    platform: candidate.platform,
    reason,
    addedAt: new Date().toISOString(),
    evidence: evidenceLine(candidate),
    handleAtListing: candidate.handleAtReport,
  };

  const version = await list(store, [entry]);
  await store.putCandidate({ ...candidate, status: "listed" });
  return { listed: true, version };
}

export async function reject(store: Store, accountId: string): Promise<boolean> {
  const candidate = await store.getCandidate(accountId);
  if (!candidate || candidate.status !== "queued") return false;
  await store.putCandidate({ ...candidate, status: "rejected" });
  return true;
}

// Tokens identify installations. Neither attribution nor the independence
// of reporters can be verified. Keep submitted signals and text private.
export function evidenceLine(candidate: CandidateRecord): string {
  const count = candidate.observations.length;
  const installations = corroboration(candidate);
  return count + (count === 1 ? " observation from " : " observations from ") +
    installations + (installations === 1 ? " installation" : " installations");
}

export { reviewQueue };
