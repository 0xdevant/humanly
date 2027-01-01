import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryStore } from "./store/memory.js";
import { currentVersion, delist, delta, expire, list } from "./blocklist-service.js";
import { applyDelta, EMPTY_BLOCKLIST, ENTRY_MAX_AGE_DAYS } from "../../shared/src/blocklist.js";
import type { BlocklistEntry } from "../../shared/src/blocklist.js";

const DAY = 86_400_000;

function entry(accountId: string, over: Partial<BlocklistEntry> = {}): BlocklistEntry {
  return {
    accountId,
    platform: "x",
    reason: "coordination",
    addedAt: new Date().toISOString(),
    evidence: "near-identical replies across 6 accounts under one post",
    ...over,
  };
}

test("a client at version 0 gets the full list", async () => {
  const store = new MemoryStore();
  await list(store, [entry("1"), entry("2")]);

  const result = await delta(store, 0);
  assert.equal(result.full, true);
  assert.equal(result.entries.length, 2);
});

test("a client at the current version gets nothing", async () => {
  const store = new MemoryStore();
  const version = await list(store, [entry("1")]);

  const result = await delta(store, version);
  assert.deepEqual(result.entries, []);
  assert.equal(result.full, undefined);
  assert.equal(result.version, version);
});

test("a delta carries only what changed since the client's version", async () => {
  const store = new MemoryStore();
  const first = await list(store, [entry("1")]);
  await list(store, [entry("2")]);

  const result = await delta(store, first);
  assert.deepEqual(
    result.entries.map((e) => e.accountId),
    ["2"],
  );
});

test("delisting reaches a client that already had the entry", async () => {
  const store = new MemoryStore();
  const listed = await list(store, [entry("1"), entry("2")]);
  await delist(store, ["1"]);

  const result = await delta(store, listed);
  assert.deepEqual(result.removed, ["1"]);
});

/**
 * The failure this guards against is specific: applying a stale delta over
 * newer state silently resurrects a delisted account, which harms a wrongly
 * listed person twice.
 */
test("a client ahead of the server is resynced in full rather than patched", async () => {
  const store = new MemoryStore();
  await list(store, [entry("1")]);

  const result = await delta(store, 999);
  assert.equal(result.full, true);
});

test("relisting clears the tombstone so the client does not delete what it just received", async () => {
  const store = new MemoryStore();
  const start = await list(store, [entry("1")]);
  await delist(store, ["1"]);
  await list(store, [entry("1")]);

  const result = await delta(store, start);
  assert.deepEqual(
    result.entries.map((e) => e.accountId),
    ["1"],
  );
  assert.equal(result.removed, undefined);
});

test("the client's merge of a real delta chain matches the server's state", async () => {
  const store = new MemoryStore();
  await list(store, [entry("1"), entry("2"), entry("3")]);

  // Sync once in full, then apply successive deltas the way the extension does.
  let client = applyDelta(EMPTY_BLOCKLIST, await delta(store, 0));
  await delist(store, ["2"]);
  client = applyDelta(client, await delta(store, client.version));
  await list(store, [entry("4")]);
  client = applyDelta(client, await delta(store, client.version));

  assert.deepEqual(Object.keys(client.entries).sort(), ["1", "3", "4"]);
  assert.equal(client.version, await currentVersion(store));
});

test("entries age off the list", async () => {
  const store = new MemoryStore();
  const old = new Date(Date.now() - (ENTRY_MAX_AGE_DAYS + 1) * DAY).toISOString();
  await list(store, [entry("old", { addedAt: old }), entry("fresh")]);

  await expire(store);

  assert.deepEqual(Object.keys(store.data.blocklist), ["fresh"]);
});

test("expiry is idempotent — a second run does not bump the version", async () => {
  const store = new MemoryStore();
  await list(store, [entry("fresh")]);

  const before = await expire(store);
  const after = await expire(store);
  assert.equal(before, after);
});

test("public sync excludes free-form evidence from old listings and preserves review counts", async () => {
  const store = new MemoryStore();
  await list(store, [entry("1")]);
  await list(store, [entry("2", { evidence: "private signal" }), entry("3", { evidence: "2 observations from 1 installation" })]);
  for (const since of [0, 1]) {
    const result = await delta(store, since);
    assert.equal(result.entries.find(e => e.accountId === "2")?.evidence, "Reviewed listing");
    assert.equal(result.entries.find(e => e.accountId === "3")?.evidence, "2 observations from 1 installation");
  }
});
