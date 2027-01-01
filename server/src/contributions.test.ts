import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryStore } from "./store/memory.js";
import {
  contribute,
  corroboration,
  reviewQueue,
  validateContribution,
  MIN_CONTRIBUTED_SCORE,
  type ContributionInput,
} from "./contributions.js";
import { approve, evidenceLine, reject } from "./triage.js";

function input(over: Partial<ContributionInput> = {}): ContributionInput {
  return {
    platform: "x",
    accountId: "1",
    handle: "farmer",
    replyText: "great alpha bro, this project keeps delivering for early supporters",
    parentText: "Season 1 rewards are claimable now.",
    parentId: "p1",
    localSignals: ["near-identical replies across 6 accounts"],
    localScore: 90,
    ...over,
  };
}

/**
 * The property the whole design turns on. The server cannot fetch a thread, so
 * it cannot verify that submitted text was really posted by the account it is
 * attributed to — an attacker can write farmed-sounding text against a real
 * person's id. No volume of contributions may therefore list anyone.
 */
test("no volume of contributions can list an account", async () => {
  const store = new MemoryStore();

  for (let i = 0; i < 200; i++) {
    await contribute(store, `attacker-${i}`, input({ replyText: `fabricated reply ${i}` }));
  }

  assert.deepEqual(store.data.blocklist, {}, "the list is written only by a human");
  assert.equal(store.data.candidates["1"]?.status, "queued");

  // The count saturates rather than climbing forever: it orders a queue, and
  // beyond a couple of dozen it is not telling a reviewer anything new.
  assert.ok(corroboration(store.data.candidates["1"]!) <= 20);
});

test("a contribution records the evidence, not a verdict", async () => {
  const store = new MemoryStore();
  await contribute(store, "acct_a", input());

  const observation = store.data.candidates["1"]?.observations[0];
  assert.equal(observation?.replyText, input().replyText);
  assert.equal(observation?.parentText, input().parentText);
  assert.equal(observation?.contributor, "acct_a");
});

test("the same contributor resubmitting the same reply is one observation", async () => {
  const store = new MemoryStore();
  const first = await contribute(store, "acct_a", input());
  const second = await contribute(store, "acct_a", input());

  assert.equal(first.recorded, true);
  assert.equal(second.recorded, false);
  assert.equal(store.data.candidates["1"]?.observations.length, 1);
});

/** An account farming across several threads is the pattern worth seeing. */
test("the same contributor submitting a different reply is a new observation", async () => {
  const store = new MemoryStore();
  await contribute(store, "acct_a", input());
  await contribute(store, "acct_a", input({ replyText: "different reply, same farmer" }));

  assert.equal(store.data.candidates["1"]?.observations.length, 2);
  assert.equal(corroboration(store.data.candidates["1"]!), 1, "still one contributor");
});

test("corroboration counts contributors, not submissions", async () => {
  const store = new MemoryStore();
  await contribute(store, "acct_a", input());
  await contribute(store, "acct_a", input({ replyText: "another" }));
  await contribute(store, "acct_b", input());

  assert.equal(corroboration(store.data.candidates["1"]!), 2);
});

test("an adjudicated account takes no further evidence", async () => {
  const store = new MemoryStore();
  await contribute(store, "acct_a", input());
  await reject(store, "1");

  const result = await contribute(store, "acct_b", input());
  assert.equal(result.recorded, false, "a rejection is not undone by a pile-on");
  assert.equal(store.data.candidates["1"]?.status, "rejected");
});

test("the queue ranks by contributors, then by strongest local score", async () => {
  const store = new MemoryStore();
  await contribute(store, "a", input({ accountId: "lonely", localScore: 100 }));
  await contribute(store, "a", input({ accountId: "popular" }));
  await contribute(store, "b", input({ accountId: "popular" }));

  assert.deepEqual(
    (await reviewQueue(store)).map((e) => e.candidate.accountId),
    ["popular", "lonely"],
  );
});

test("approving is the only thing that writes to the list", async () => {
  const store = new MemoryStore();
  await contribute(store, "acct_a", input());
  await contribute(store, "acct_b", input());

  const result = await approve(store, "1");
  assert.equal(result.listed, true);

  const entry = store.data.blocklist["1"]?.entry;
  assert.equal(entry?.accountId, "1");
  assert.equal(entry?.handleAtListing, "farmer");
  assert.match(entry?.evidence ?? "", /2 observations from 2 installations/);
});

test("approving an account that was never queued does nothing", async () => {
  const store = new MemoryStore();
  assert.equal((await approve(store, "ghost")).listed, false);
});

test("published counts exclude submitted text and free-form signals", async () => {
  const store = new MemoryStore();
  await contribute(store, "acct_a", input({ localSignals: ["private excerpt"] }));
  const line = evidenceLine(store.data.candidates["1"]!);
  assert.equal(line, "1 observation from 1 installation");
});

// --- validation -----------------------------------------------------------

test("only confident local calls are accepted", () => {
  assert.equal(validateContribution({ ...input(), localScore: MIN_CONTRIBUTED_SCORE - 1 }), null);
  assert.ok(validateContribution({ ...input(), localScore: MIN_CONTRIBUTED_SCORE }));
});

test("malformed contributions are rejected", () => {
  assert.equal(validateContribution(null), null);
  assert.equal(validateContribution({ ...input(), platform: "reddit" }), null);
  assert.equal(validateContribution({ ...input(), accountId: "" }), null);
  assert.equal(validateContribution({ ...input(), replyText: "" }), null);
  assert.equal(validateContribution({ ...input(), parentText: "  " }), null);
  assert.equal(validateContribution({ ...input(), replyText: "x".repeat(2_001) }), null);
});

/** Without the parent there is nothing to judge the reply against. */
test("a contribution with no parent is rejected", () => {
  const { parentText: _drop, ...noParent } = input();
  assert.equal(validateContribution(noParent), null);
});

test("a provisional handle cannot be published as a permanent identity", async () => {
  const store = new MemoryStore();
  await contribute(store, "a", input({ accountId: "h:alice" }));
  assert.equal((await approve(store, "h:alice")).listed, false);
  assert.deepEqual(store.data.blocklist, {});
});
