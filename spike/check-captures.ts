import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { ScoringPipeline } from "../extension/src/content/pipeline.js";
import { DEFAULT_SETTINGS, effectiveWeights } from "../shared/src/settings.js";
import type { Post } from "../shared/src/types/post.js";

const fixtures = new URL("./fixtures/", import.meta.url);
type Reply = Pick<Post, "id" | "authorId" | "text"> & { handle?: string; swarm?: boolean | null; labelSource?: string };
type Capture = { threads: { id: string; parent: string; replies: Reply[] }[] };
const options = { web3Mode: DEFAULT_SETTINGS.web3Mode, weights: effectiveWeights(DEFAULT_SETTINGS) };
let tp = 0, tn = 0, fp = 0, fn = 0;

// Observational checks. The file names describe threads, not labels for each reply.
for (const file of readdirSync(fixtures).sort()) {
  const synthetic = file === "threads.json" || file === "adversarial.json";
  if (!synthetic && !/^(organic|farmed|mixed)-.*(?<!\.predictions)\.json$/.test(file)) continue;
  const fixture: Capture = JSON.parse(readFileSync(new URL(file, fixtures), "utf8"));
  for (const thread of fixture.threads) {
    const platform = file.includes("threads") ? "threads" : "x";
    const posts: Post[] = thread.replies.map(({ id, text, authorId, handle }) => ({
      id, text, authorId, authorHandle: handle, platform, author: {},
    }));
    const focus = platform === "x" ? "9999999999999999999" : thread.id;
    if (thread.parent) posts.unshift({
      id: focus, authorId: "op", text: thread.parent, platform, author: {},
    });
    const url = platform === "x" ? "https://x.com/op/status/" + focus : "https://threads.com/@op/post/" + focus;
    const results = new ScoringPipeline(options).run(posts, "thread", url);
    assert.equal(results.length, thread.replies.length, thread.id);
    if (synthetic) {
      const labels = new Map(thread.replies.filter(r => r.labelSource === undefined || r.labelSource === "human").map(r => [r.id, r.swarm]));
      for (const { post, score } of results) {
        const positive = labels.get(post.id);
        if (typeof positive !== "boolean") continue;
        const detected = score.value >= DEFAULT_SETTINGS.threshold;
        if (positive) detected ? tp++ : fn++;
        else detected ? fp++ : tn++;
      }
      continue;
    }
    const flagged = results.filter(r => r.score.value >= DEFAULT_SETTINGS.threshold);
    const templates = results.filter(r => r.score.hits.some(h => h.id === "content.template_markers"));
    console.log(file, flagged.length + "/" + results.length, "flagged,", templates.length, "with template markers");
    if (file.startsWith("organic-")) assert.equal(flagged.length, 0, file);
  }
}

console.log("Synthetic development cases at the default display threshold", { tp, tn, fp, fn });
assert.equal(fp, 0, "synthetic control was flagged");
assert.ok(tp >= 17, "synthetic detection regressed");
