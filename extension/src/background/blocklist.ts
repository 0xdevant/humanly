import {
  applyDelta,
  pruneStale,
  EMPTY_BLOCKLIST,
  type BlocklistDelta,
  type BlocklistState,
} from "../../../shared/src/blocklist.js";
import { ENDPOINTS } from "../config.js";

const KEY = "blocklist";

/**
 * MV3 allows fetching remote *data* freely and would forbid fetching remote
 * *logic* — the scoring rules ship inside the package and nothing fetched here
 * is executable.
 */
const ENDPOINT = ENDPOINTS.blocklistDelta;

/** Local, not sync: the list can grow past sync's ~100KB quota. */
export async function loadBlocklist(): Promise<BlocklistState> {
  try {
    const stored = await chrome.storage.local.get(KEY);
    const state = stored[KEY] as BlocklistState | undefined;
    if (!state || typeof state.version !== "number" || typeof state.entries !== "object") {
      return EMPTY_BLOCKLIST;
    }
    // Pruning on read means a client that has not synced for months still
    // stops acting on listings that have aged out.
    return pruneStale(state);
  } catch {
    return EMPTY_BLOCKLIST;
  }
}

/**
 * Fetches the delta since our current version and merges it.
 *
 * Failure is normal and non-fatal — the endpoint may be down, the user may be
 * offline, the response may be malformed. In every case the existing list
 * keeps working; a blocklist that cannot refresh is far better than one that
 * throws inside an alarm handler and takes the sync schedule down with it.
 */
export async function syncBlocklist(
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; version: number; error?: string }> {
  const current = await loadBlocklist();

  try {
    const response = await fetchImpl(`${ENDPOINT}?since=${current.version}`, {
      method: "GET",
      headers: { accept: "application/json" },
      // No credentials, no cookies: the community service must not be able to identify
      // a user, and the request carries nothing but a version number.
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
      cache: "no-cache",
    });

    if (!response.ok) {
      return { ok: false, version: current.version, error: `HTTP ${response.status}` };
    }

    const delta = (await response.json()) as BlocklistDelta;
    if (!Number.isSafeInteger(delta?.version) || delta.version < 0 || !Array.isArray(delta.entries) ||
        (delta.full !== undefined && typeof delta.full !== "boolean") ||
        (delta.removed !== undefined && (!Array.isArray(delta.removed) ||
          !delta.removed.every(id => typeof id === "string")))) {
      return { ok: false, version: current.version, error: "malformed delta" };
    }

    const next = applyDelta(current, delta);
    if (next !== current) await chrome.storage.local.set({ [KEY]: next });

    return { ok: true, version: next.version };
  } catch (error) {
    return {
      ok: false,
      version: current.version,
      error: error instanceof Error ? error.message : "fetch failed",
    };
  }
}
