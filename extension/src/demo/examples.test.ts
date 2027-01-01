import { test } from "node:test";
import assert from "node:assert/strict";
import { ScoringPipeline } from "../content/pipeline.js";
import { examples } from "./examples.js";
import { DEFAULT_SETTINGS, effectiveWeights } from "../../../shared/src/settings.js";
import { decide } from "../content/ui/decide.js";

const expected = [
  [73,73,73,30,0], [30,0,0,0], [73,73,73,0,0], [66,26,66,0,0],
  [30,30,0,0,0], [0,0,0,16,0,0], [0,0,0,0,0,73,73,73], [30,0,0,30],
];

for (const [i, sample] of examples.entries()) {
  test("launch demo — " + sample.label, () => {
    const posts = [["Jules", sample.parent] as const, ...sample.rows].map(([name, text], index) => ({
      id: String(index), authorId: name, platform: "x" as const, text, author: {},
    }));
    const pipeline = new ScoringPipeline({ web3Mode: DEFAULT_SETTINGS.web3Mode });
    const result = pipeline.run(posts, "thread");
    assert.deepEqual(result.map(r => r.score.value), expected[i]);
    assert.equal(result.filter(r => decide(r.post, r.score, DEFAULT_SETTINGS).kind === "collapse").length,
      [4,1,3,3,2,0,3,2][i]);
    if (i === 0 || i === 1) {
      assert.equal(pipeline.run(posts.slice(1), "feed")[0]!.score.value, 0);
    }
    if (i === 1) {
      pipeline.configure({weights: effectiveWeights({...DEFAULT_SETTINGS, templateMode: false})});
      assert.equal(pipeline.run(posts, "thread")[0]!.score.value, 0);
    }
  });
}
