import { initAppearance } from "../appearance.js";
import { initFeedback, type FeedbackSource } from "../popup/feedback.js";
import { draftFor } from "../content/feedback.js";
import { DEFAULT_SETTINGS, effectiveWeights } from "../../../shared/src/settings.js";
import { ScoringPipeline } from "../content/pipeline.js";
import { examples } from "./examples.js";

// Standalone browser demo only. Use the production form with fictional
// examples and an in-memory transport. No storage, tokens or requests.
initAppearance();
const reports: Awaited<ReturnType<FeedbackSource["history"]>>["reports"] = [];
const pipeline = new ScoringPipeline({
  web3Mode: DEFAULT_SETTINGS.web3Mode, weights: effectiveWeights(DEFAULT_SETTINGS),
});
const drafts = [examples[1]!, examples[0]!].flatMap((thread, i) => {
  const posts = [thread.parent, ...thread.rows.map(([, text]) => text)].map((text, n) => ({
    platform: i ? "x" as const : "threads" as const, id: String(n), authorId: String(n), text, author: {},
  }));
  const replies = pipeline.run(posts, "thread");
  return [replies[0]!, replies[i ? replies.length - 1 : 1]!].map(row => draftFor(row.post, row.score.value)!);
});
const payload = document.getElementById("payload")!;
initFeedback({
  async drafts() { return drafts; },
  async history() { return { reports }; },
  async send(example) {
    const receipt = "demo-" + (reports.length + 1);
    reports.unshift({ receipt, status: "pending", platform: example.platform,
      label: example.label, createdAt: new Date().toISOString() });
    payload.textContent = JSON.stringify(example, null, 2);
    payload.parentElement!.hidden = false;
    return { ok: true, receipt, duplicate: false };
  },
  confirmation: "Demo complete. Nothing was sent. See the report contents below.",
});
document.getElementById("cancelReport")!.addEventListener("click", () => {
  payload.textContent = "";
  payload.parentElement!.hidden = true;
});
document.getElementById("reportPost")!.click();
