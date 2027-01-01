import { ensureToken, forgetToken } from "./account.js";
import { ENDPOINTS } from "../config.js";

/**
 * Sends evidence about an account to the shared review queue.
 *
 * What goes is the reply itself, not a verdict. A verdict — "I scored this 90"
 * — is a claim the server has no way to check, since it cannot fetch the thread
 * to confirm it. Sending the text means a human reviewer forms an independent
 * opinion instead of ratifying ours, which is the whole point: nothing here
 * lists an account, it only queues one for a person to look at.
 *
 * Separate from grading and separately opted into, because it is a different
 * act. Grading sends a reply so the user gets a better verdict on their own
 * feed; contributing sends it so a stranger can be reviewed for a list everyone
 * downloads.
 */

export interface Contribution {
  platform: "x" | "threads";
  accountId: string;
  handle?: string;
  replyText: string;
  parentText: string;
  parentId: string;
  localSignals: string[];
  localScore: number;
}

export type ContributeOutcome =
  | { ok: true; corroboration: number }
  | { ok: false; kind: "auth" | "rejected" | "error" };

export async function contributeEvidence(
  contribution: Contribution,
  fetchImpl: typeof fetch = fetch,
): Promise<ContributeOutcome> {
  const { token } = await ensureToken(fetchImpl);
  if (!token) return { ok: false, kind: "auth" };

  try {
    const response = await fetchImpl(ENDPOINTS.contribute, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify(contribution),
    });

    if (response.status === 401) {
      await forgetToken(token);
      return { ok: false, kind: "auth" };
    }
    if (response.status === 400) return { ok: false, kind: "rejected" };
    if (!response.ok) return { ok: false, kind: "error" };

    const body = (await response.json()) as { corroboration?: number };
    return { ok: true, corroboration: body.corroboration ?? 1 };
  } catch {
    return { ok: false, kind: "error" };
  }
}
