import { coerceSettings } from "../../../shared/src/settings.js";
import { BAND_THRESHOLDS } from "../../../shared/src/types/score.js";
import { analyze, type Profile } from "../model.js";
import { PROFILE_KEY } from "../storage.js";
import { type GradeRequest, type GradeOutcome } from "./grade.js";

// Only the worker chooses the destination. The requesting tab can neither
// supply an endpoint nor redirect an old request to a newly saved model.
export async function routeGrade(target: unknown, request: GradeRequest, fetchImpl = fetch): Promise<GradeOutcome> {
  const stored = await chrome.storage.local.get(["settings", PROFILE_KEY]);
  const settings = coerceSettings(stored.settings);
  const profile = stored[PROFILE_KEY] as Profile | undefined;
  if (!settings.enabled || !settings.llmGrading || target !== settings.analysisTarget ||
      !Number.isInteger(request?.localScore) ||
      request.localScore < BAND_THRESHOLDS.uncertain || request.localScore >= BAND_THRESHOLDS.farmed ||
      ![request.parentText, request.replyText].every(t => typeof t === "string" && t.trim() && t.length <= 2000)) {
    return { ok: false, kind: "auth" };
  }
  if (!profile || profile.revision !== target) {
    return { ok: false, kind: "model", message: "Save your model connection again." };
  }
  return analyze(profile, request, fetchImpl);
}
