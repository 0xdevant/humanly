import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryStore } from "./store/memory.js";
import { queue, report, review, validateReport } from "./reports.js";
import { LISTING_THRESHOLD } from "./blocklist-service.js";

test("a report queues an account without listing it", async () => {
  const store = new MemoryStore();
  const record = await report(store, { platform: "x", accountId: "1" });

  assert.equal(record.status, "queued");
  assert.deepEqual(store.data.blocklist, {});
});

/**
 * The anti-brigading property, asserted directly. Report count ranks the queue;
 * it must never be able to put an account on the shared list, or the list
 * becomes a false-accusation machine.
 */
test("no number of reports can list an account", async () => {
  const store = new MemoryStore();
  for (let i = 0; i < 500; i++) await report(store, { platform: "x", accountId: "1" });

  assert.equal(store.data.reports["1"]?.count, 500);
  assert.deepEqual(store.data.blocklist, {});
});

test("a pipeline verdict below the bar rejects rather than lists", async () => {
  const store = new MemoryStore();
  await report(store, { platform: "x", accountId: "1" });

  const result = await review(store, {
    accountId: "1",
    score: LISTING_THRESHOLD - 1,
    evidence: "nothing conclusive",
  });

  assert.equal(result.listed, false);
  assert.equal(store.data.reports["1"]?.status, "rejected");
  assert.deepEqual(store.data.blocklist, {});
});

test("a verdict at the bar lists, with its evidence attached", async () => {
  const store = new MemoryStore();
  await report(store, { platform: "x", accountId: "1", handle: "spammer" });

  const result = await review(store, {
    accountId: "1",
    score: LISTING_THRESHOLD,
    evidence: "identical replies across 9 accounts",
  });

  assert.equal(result.listed, true);
  const entry = store.data.blocklist["1"]?.entry;
  assert.equal(entry?.evidence, "identical replies across 9 accounts");
  assert.equal(entry?.handleAtListing, "spammer");
  assert.equal(store.data.reports["1"]?.status, "listed");
});

test("a rejected account can be re-queued but a listed one stays listed", async () => {
  const store = new MemoryStore();
  await report(store, { platform: "x", accountId: "1" });
  await review(store, { accountId: "1", score: 10, evidence: "clean" });

  const requeued = await report(store, { platform: "x", accountId: "1" });
  assert.equal(requeued.status, "queued");

  await review(store, { accountId: "1", score: 95, evidence: "swarm" });
  const afterListing = await report(store, { platform: "x", accountId: "1" });
  assert.equal(afterListing.status, "listed");
});

test("the queue is ranked by report count", async () => {
  const store = new MemoryStore();
  await report(store, { platform: "x", accountId: "quiet" });
  for (let i = 0; i < 3; i++) await report(store, { platform: "x", accountId: "loud" });

  assert.deepEqual(
    (await queue(store)).map((r) => r.accountId),
    ["loud", "quiet"],
  );
});

test("reviewing an account nobody reported is a no-op", async () => {
  const store = new MemoryStore();
  const result = await review(store, { accountId: "ghost", score: 100, evidence: "x" });
  assert.equal(result.listed, false);
});

test("report validation rejects malformed input", () => {
  assert.equal(validateReport(null), null);
  assert.equal(validateReport({ platform: "reddit", accountId: "1" }), null);
  assert.equal(validateReport({ platform: "x" }), null);
  assert.equal(validateReport({ platform: "x", accountId: "" }), null);
  assert.equal(validateReport({ platform: "x", accountId: "a".repeat(65) }), null);

  assert.deepEqual(validateReport({ platform: "x", accountId: "123", handle: "ok_name" }), {
    platform: "x",
    accountId: "123",
    handle: "ok_name",
  });
});

test("a malformed handle is dropped rather than failing the report", () => {
  const input = validateReport({ platform: "x", accountId: "123", handle: "not a handle!" });
  assert.equal(input?.handle, undefined);
  assert.equal(input?.accountId, "123");
});
