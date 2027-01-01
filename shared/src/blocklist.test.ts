import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyDelta,
  pruneStale,
  toLookupSet,
  EMPTY_BLOCKLIST,
  type BlocklistEntry,
  type BlocklistState,
} from "./blocklist.js";

const entry = (accountId: string, over: Partial<BlocklistEntry> = {}): BlocklistEntry => ({
  accountId,
  platform: "x",
  reason: "coordination",
  addedAt: new Date().toISOString(),
  evidence: "posted in a 12-account near-identical reply swarm",
  ...over,
});

test("a delta adds entries and advances the version", () => {
  const state = applyDelta(EMPTY_BLOCKLIST, { version: 3, entries: [entry("1"), entry("2")] });
  assert.equal(state.version, 3);
  assert.deepEqual(Object.keys(state.entries).sort(), ["1", "2"]);
});

test("a delta can delist accounts", () => {
  let state = applyDelta(EMPTY_BLOCKLIST, { version: 1, entries: [entry("1"), entry("2")] });
  state = applyDelta(state, { version: 2, entries: [], removed: ["1"] });
  assert.deepEqual(Object.keys(state.entries), ["2"]);
});

test("a replayed or out-of-order delta is rejected", () => {
  // Applying an older delta over newer state would resurrect delisted
  // accounts — which harms a wrongly-listed person twice.
  let state = applyDelta(EMPTY_BLOCKLIST, { version: 5, entries: [entry("1")] });
  state = applyDelta(state, { version: 5, entries: [], removed: ["1"] });
  assert.ok(state.entries["1"], "same-version delta must not apply");

  state = applyDelta(state, { version: 2, entries: [], removed: ["1"] });
  assert.ok(state.entries["1"], "older delta must not apply");
});

test("a full snapshot replaces rather than merges", () => {
  let state = applyDelta(EMPTY_BLOCKLIST, { version: 1, entries: [entry("1"), entry("2")] });
  state = applyDelta(state, { version: 2, entries: [entry("3")], full: true });
  assert.deepEqual(Object.keys(state.entries), ["3"]);
});

test("a full snapshot applies even at the same version", () => {
  const state = applyDelta(
    { version: 9, entries: { "1": entry("1") }, updatedAt: new Date().toISOString() },
    { version: 9, entries: [entry("7")], full: true },
  );
  assert.deepEqual(Object.keys(state.entries), ["7"]);
});

test("malformed entries are dropped, valid ones in the same delta survive", () => {
  const state = applyDelta(EMPTY_BLOCKLIST, {
    version: 1,
    entries: [
      entry("42"),
      entry("h:provisional"),
      entry("__proto__"),
      { accountId: "", platform: "x", reason: "manual", addedAt: "x", evidence: "" } as never,
      { accountId: "nodate", platform: "x", reason: "manual", evidence: "e" } as never,
      { accountId: "badplatform", platform: "reddit", addedAt: new Date().toISOString(), evidence: "e" } as never,
    ],
  });
  assert.deepEqual(Object.keys(state.entries), ["42"]);
});

test("stale entries are pruned on read", () => {
  // A list that only ever grows becomes a permanent record of accusations
  // nobody re-checked. It has to be able to forget.
  const old = new Date(Date.now() - 400 * 86_400_000).toISOString();
  const state: BlocklistState = {
    version: 1,
    updatedAt: new Date().toISOString(),
    entries: { "1": entry("1", { addedAt: old }), "2": entry("2") },
  };
  assert.deepEqual(Object.keys(pruneStale(state).entries), ["2"]);
});

test("pruning returns the same object when nothing is stale", () => {
  const state = applyDelta(EMPTY_BLOCKLIST, { version: 1, entries: [entry("1")] });
  assert.equal(pruneStale(state), state, "should avoid a needless copy on the hot path");
});

test("every entry carries evidence for review and appeal", () => {
  const state = applyDelta(EMPTY_BLOCKLIST, { version: 1, entries: [entry("1")] });
  const listed = state.entries["1"];
  assert.ok(listed && listed.evidence.length > 0);
  assert.ok(listed && Date.parse(listed.addedAt) > 0);
});

test("lookup set exposes account ids", () => {
  const state = applyDelta(EMPTY_BLOCKLIST, { version: 1, entries: [entry("111"), entry("222")] });
  const set = toLookupSet(state);
  assert.ok(set.has("111"));
  assert.equal(set.has("333"), false);
});
