import { parseFeedback } from "../../../shared/src/feedback.js";
import { ENDPOINTS } from "../config.js";
import { ensureToken, forgetToken, getToken } from "./account.js";

export type FeedbackResult = {
  ok: true; receipt: string; duplicate: boolean;
} | { ok: false; error: "invalid" | "busy" | "unavailable" };

export async function sendFeedback(raw: unknown, fetchImpl: typeof fetch = fetch): Promise<FeedbackResult> {
  const payload = parseFeedback(raw);
  if (!payload) return { ok: false, error: "invalid" };
  const account = await ensureToken(fetchImpl);
  if (account.token === null) return { ok: false, error: account.error };
  const { token } = account;
  const response = await fetchImpl(ENDPOINTS.feedback, {
    method: "POST", body: JSON.stringify(payload),
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    signal: AbortSignal.timeout(12_000), credentials: "omit", redirect: "error", cache: "no-store",
  });
  if (response.status === 401) await forgetToken(token);
  if (response.status === 429) return { ok: false, error: "busy" };
  if (response.status === 400) return { ok: false, error: "invalid" };
  if (response.status !== 202 && response.status !== 200) return { ok: false, error: "unavailable" };
  const { receipt, duplicate } = await response.json() as Record<string, unknown>;
  if (typeof receipt !== "string" || !/^[a-f0-9]{12}$/.test(receipt) ||
      typeof duplicate !== "boolean") return { ok: false, error: "unavailable" };
  return { ok: true, receipt, duplicate };
}

// A status check must never create an account.
export async function feedbackHistory() {
  const token = await getToken();
  if (!token) return { reports: [] };
  const response = await fetch(ENDPOINTS.feedback, {
    headers: { authorization: "Bearer " + token },
    signal: AbortSignal.timeout(10_000), credentials: "omit", redirect: "error", cache: "no-store",
  });
  if (response.status === 401) await forgetToken(token);
  if (!response.ok) throw new Error("History unavailable");
  return response.json();
}
