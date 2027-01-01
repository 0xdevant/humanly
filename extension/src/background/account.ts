import { ENDPOINTS } from "../config.js";

export const TOKEN_KEY = "auth-token";

// Ties private reports and contributions to this installation.
export async function getToken(): Promise<string | null> {
  const stored = await chrome.storage.local.get(TOKEN_KEY);
  const token = stored[TOKEN_KEY] as string | undefined;
  return typeof token === "string" && token ? token : null;
}

/**
 * Returns the existing token, or mints one.
 *
 * Called only from paths the user has already opted into. A failed signup does
 * not throw: the caller decides whether "busy" or "unavailable" is worth showing.
 */
export type TokenResult = { token: string } | { token: null; error: "busy" | "unavailable" };
let pending: Promise<TokenResult> | undefined;

// Storage has no compare-and-delete. Run token changes one at a time so a slow
// removal cannot delete a token that was created after it started.
let queue: Promise<unknown> = Promise.resolve();
function inOrder<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task);
  queue = result.catch(() => {});
  return result;
}

// Concurrent community submissions share one account, even on the first request.
export function ensureToken(fetchImpl: typeof fetch = fetch): Promise<TokenResult> {
  pending ??= inOrder(() => loadOrCreateToken(fetchImpl)).finally(() => { pending = undefined; });
  return pending;
}

// A token the service rejects can never work again. Drop it so the next
// submission gets a fresh one, unless another request already replaced it.
export function forgetToken(rejected: string): Promise<void> {
  return inOrder(async () => {
    if (await getToken() === rejected) await chrome.storage.local.remove(TOKEN_KEY);
  });
}

async function loadOrCreateToken(fetchImpl: typeof fetch): Promise<TokenResult> {
  const unavailable = { token: null, error: "unavailable" } as const;
  const existing = await getToken();
  if (existing) return { token: existing };

  try {
    const response = await fetchImpl(ENDPOINTS.accounts, {
      method: "POST",
      headers: { accept: "application/json" },
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 429) return { token: null, error: "busy" };
    if (!response.ok) return unavailable;

    const body = (await response.json()) as { token?: unknown };
    if (typeof body.token !== "string" || !body.token) return unavailable;

    // Keep the credential and report history separate on each device.
    await chrome.storage.local.set({ [TOKEN_KEY]: body.token });
    return { token: body.token };
  } catch {
    return unavailable;
  }
}
