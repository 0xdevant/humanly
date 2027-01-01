import { test } from "node:test";
import assert from "node:assert/strict";
import { importThread } from "./import-thread.js";
import { buildCapture } from "../content/capture.js";
import { ScoringPipeline } from "../content/pipeline.js";

test("a real copy round-trips with pseudonyms, deduplicated IDs and distinct accounts", () => {
  const rows = ["a", "b", "b", "c"].map((authorId, i) => ({
    platform: "threads" as const, authorId, authorHandle: "private" + authorId,
    id: String(i), author: {}, text: "Grab my free island guide. The link is in my bio!",
    parent: { id: "p", authorId: "op", text: "When’s the last ferry tonight?" },
  }));
  const result = buildCapture([...rows, rows[0]!], "threads.com");
  assert.ok(result.ok);
  const replay = importThread(JSON.stringify(result.fixture));
  assert.deepEqual(replay.map(p => p.authorId), ["original", "reader1", "reader2", "reader2", "reader3"]);
  assert.doesNotMatch(JSON.stringify(replay), /private/);
  const pipeline = new ScoringPipeline();
  assert.equal(pipeline.run(replay, "thread")[0]!.score.value, 73);
  assert.equal(pipeline.run(replay.slice(0, 4), "thread")[0]!.score.value, 0);
});

test("malformed and oversized copies report an error", () => {
  for (const data of ["{}", "null", "{", "x".repeat(500_001),
    JSON.stringify({threads:[{ parent: "post", replies: [null] }]}),
    JSON.stringify({threads:[{ parent: "post", replies: Array(151).fill({}) }]})]) {
    assert.throws(() => importThread(data));
  }
});
