import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./app.js";
import { pruneFeedback, receiveFeedback } from "./feedback.js";
import { groupExamples, evaluateFeedback } from "./feedback-review.js";
import { MemoryStore } from "./store/memory.js";
import type { Feedback } from "../../shared/src/feedback.js";

const example: Feedback = {
  platform: "threads", label: "slop", reason: "echo", text: "Check the measurements again.",
  localScore: 0, patternVersion: 3,
};

function fixture() {
  const store = new MemoryStore();
  const app = createApp({
    store, authenticate: async header => header?.match(/^Bearer (.+)$/)?.[1] ?? null,
  });
  const request = (token?: string, body?: unknown) => app.request("/v1/feedback", {
    method: body ? "POST" : "GET",
    headers: { authorization: token ? "Bearer " + token : "", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { store, request };
}

test("feedback accepts a zero-score miss, deduplicates retries and keeps history private", async () => {
  const { store, request } = fixture();
  assert.equal((await request()).status, 401);
  assert.equal((await request(undefined, example)).status, 401);
  const response = await request("one", example);
  assert.equal(response.status, 202);
  const { receipt, duplicate } = await response.json();
  assert.match(receipt, /^[a-f0-9]{12}$/);
  assert.equal(duplicate, false);
  const resubmission = await request("one", {
    ...example, label: "useful", reason: "specific", text: " CHECK  THE measurements again. ", patternVersion: 4,
  });
  assert.equal(resubmission.status, 200);
  assert.deepEqual(await resubmission.json(), { receipt, duplicate: true });
  const [pending] = await store.feedbackQueue(false, 2);
  assert.deepEqual(pending!.example, example);
  assert.deepEqual(await (await request("two")).json(), { reports: [] });
  assert.ok(await store.reviewFeedback(pending!.id, "useful"));
  assert.equal(await store.reviewFeedback(pending!.id, "slop"), false);
  const history = await request("one");
  assert.equal(history.headers.get("cache-control"), "no-store");
  assert.deepEqual(await history.json(), { reports: [{
    receipt, createdAt: pending!.createdAt, platform: "threads", label: "slop", status: "useful",
  }] });
  assert.deepEqual(await store.queuedCandidates(1), []);
  assert.equal(await store.version(), 0);
  assert.deepEqual(await store.allEntries(), []);
});

test("reject invalid fields and cap submissions and history", async () => {
  const { request } = fixture();
  for (const extra of [{ handle: "@someone" }, { accountId: "1" }, { platform: "web" }, { text: " " },
    { parentText: null }, { parentText: "x".repeat(2001) }, { text: "a\0b" }, { reason: "constructor" },
    { localScore: -1 }, { localScore: 101 }, { localScore: 0.1 }, { patternVersion: 0 }, { label: "listed" }]) {
    assert.equal((await request("invalid", { ...example, ...extra })).status, 400);
  }
  for (let i = 0; i < 30; i++) {
    assert.equal((await request("test", { ...example, text: "example " + i })).status, 202);
  }
  assert.equal((await request("test", example)).status, 429);
  assert.equal((await (await request("test")).json()).reports.length, 20);
});

test("independent installations can disagree, and the human labels drive replay only once per context", async () => {
  const store = new MemoryStore();
  const bait = "Nobody is talking about this. Here’s the kicker. Bookmark this thread.";
  await receiveFeedback(store, "a", example);
  await receiveFeedback(store, "b", { ...example, label: "useful", localScore: 100 });
  await receiveFeedback(store, "c", { ...example, text: bait, reason: "bait" });
  await receiveFeedback(store, "a", { ...example, text: bait, parentText: "A different post.", reason: "quoted" });
  const rows = await store.feedbackQueue(false, 10);
  const groups = groupExamples(rows);
  assert.equal(groups.length, 3);
  assert.equal(groups[0]!.installations, 2);
  assert.equal(evaluateFeedback(rows).totals.missed, 0);
  for (const row of rows) await store.reviewFeedback(row.id, row.example.parentText ? "useful" : "slop");
  const reviewed = await store.feedbackQueue(true, 10);
  assert.deepEqual(evaluateFeedback(reviewed), {
    totals: { caught: 1, missed: 1, kept: 0, falsePositives: 1, conflicting: 0 },
    errorsByReason: { echo: 1, quoted: 1 },
  });
  assert.equal(evaluateFeedback([...reviewed, { ...rows[0]!, status: "useful" }]).totals.conflicting, 1);
});

test("dismissal erases excerpts and expiry deletes receipts as well as pending reports", async () => {
  const store = new MemoryStore();
  await receiveFeedback(store, "one", { ...example, parentText: "Context" });
  await receiveFeedback(store, "two", example);
  const [record] = await store.feedbackFor("one", 1);
  assert.ok(await store.reviewFeedback(record!.id, "dismissed"));
  const [dismissed] = await store.feedbackFor("one", 1);
  assert.equal(dismissed!.example.text, "");
  assert.equal(dismissed!.example.parentText, undefined);
  assert.deepEqual(await store.feedbackQueue(true, 5), []);
  await pruneFeedback(store, Date.now() + 91 * 86_400_000);
  assert.deepEqual(await store.feedbackFor("one", 1), []);
  assert.deepEqual(await store.feedbackQueue(false, 1), []);
});
