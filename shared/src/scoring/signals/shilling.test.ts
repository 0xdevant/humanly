import { test } from "node:test";
import assert from "node:assert/strict";
import { bareAddress, bareTicker, offTopicToken, priceHypeNoReferent } from "./shilling.js";
import { runSignal, type ScoringContext } from "../signal.js";
import { scorePost } from "../score.js";
import type { Post } from "../../types/post.js";

const ctx: ScoringContext = { siblings: [] };

/**
 * A fictional parent, long enough to refer to. A three-word one falls below the
 * floor the referent test applies, so these tests would pass by abstention
 * rather than by detection.
 */
const PARENT =
  "Strange that the network still sits under 1B. The whole roadmap is public " +
  "and people keep overlooking the details.";

const reply = (text: string, parentText = PARENT): Post => ({
  id: "1",
  platform: "x",
  authorId: "a",
  text,
  author: {},
  parent: { id: "p", authorId: "op", text: parentText },
});

const fire = (signal: Parameters<typeof runSignal>[0], post: Post) =>
  runSignal(signal, post, ctx);

// --- bare ticker ----------------------------------------------------------

test("a reply that is only a ticker fires", () => {
  const hit = fire(bareTicker, reply("$SAMPLE"));
  assert.ok(hit);
  assert.match(hit.evidence, /only a token symbol/);
});

test("a ticker with real content around it does not fire", () => {
  assert.equal(
    fire(
      bareTicker,
      reply("$SAMPLE is interesting but the supply schedule worries me, have you looked at it"),
    ),
    null,
  );
});

test("a short reply with no ticker fires nothing", () => {
  // Shortness is never the evidence. These signals go below the length gate
  // the rest of the content family uses, so this is the guard that keeps that
  // safe — a terse human reply must stay silent.
  for (const text of ["this", "+1", "well said", "gm", "lol", "Canvas"]) {
    assert.equal(fire(bareTicker, reply(text)), null, text);
    assert.equal(fire(offTopicToken, reply(text)), null, text);
    assert.equal(fire(priceHypeNoReferent, reply(text)), null, text);
  }
});

// --- off-topic token ------------------------------------------------------

test("promoting a token the post never mentions fires", () => {
  const hit = fire(offTopicToken, reply("$SAMPLE to the moon", "Thoughts on the new DA layer?"));
  assert.ok(hit);
  assert.match(hit.evidence, /never mentions/);
});

test("discussing the token the post is about does not fire", () => {
  assert.equal(
    fire(offTopicToken, reply("$TIA looks undervalued here", "Why $TIA is underpriced right now")),
    null,
  );
});

test("a token named in the parent's prose counts as on-topic", () => {
  // Posts often name a token without a cashtag. Without this, on-topic replies
  // would fire constantly.
  assert.equal(
    fire(offTopicToken, reply("$SAMPLE looks strong", "the sample ecosystem is heating up")),
    null,
  );
});

test("one foreign token is the whole pattern, not half of it", () => {
  const one = fire(offTopicToken, reply("$SAMPLE", "unrelated post about governance"));
  assert.ok(one && one.strength >= 0.7, `one token scored ${one?.strength}`);
});

// --- price hype -----------------------------------------------------------

test("milestone chanting with no referent fires", () => {
  assert.ok(fire(priceHypeNoReferent, reply("200,000 coming soon and every cat is invited")));
});

test("word-form quantities count as figures", () => {
  // "road to a million holders" is the same pattern as "road to 1M holders";
  // a digits-only test misses half of how people write milestones.
  assert.ok(fire(priceHypeNoReferent, reply("Road to a million holders")));
});

test("engaging with a number the post itself raised does not fire", () => {
  assert.equal(fire(priceHypeNoReferent, reply("Almost at 1B, bullish")), null);
});

test("hype without any figure does not fire", () => {
  assert.equal(fire(priceHypeNoReferent, reply("bullish honestly, great project")), null);
});

// --- false positives on ordinary crypto talk ------------------------------

test("substantive crypto discussion stays clean", () => {
  // The failure that would make this extension unusable on the feeds it
  // targets: flagging people for talking about tokens at all.
  const texts = [
    "The supply argument only holds if restaking demand absorbs new issuance.",
    "Why does the checker need a wallet connect just to read eligibility?",
    "didn't qualify despite being in since the testnet, kind of gutted",
    "$TIA looks undervalued but the unlock schedule is brutal, check the docs",
    "Claim page throws a nonce error on Firefox but works on Chrome.",
  ];
  for (const text of texts) {
    const score = scorePost(reply(text), ctx);
    assert.equal(score.band, "clean", `"${text}" scored ${score.value}`);
  }
});

test("a bare ticker reaches the uncertain band but not the farmed one", () => {
  // Referral, not conviction. A bare ticker is suspicious and not proof — the
  // judge weighs it with context the local pass does not have.
  const score = scorePost(reply("$SAMPLE"), ctx);
  assert.equal(score.band, "uncertain", `scored ${score.value}`);
});

// --- bare address ---------------------------------------------------------

/**
 * An address alone carries no cashtag, no hype vocabulary and no praise, so
 * every other signal is blind to it. The sample is the public wrapped SOL mint.
 */
test("a reply that is only a wallet address fires", () => {
  const hit = fire(bareAddress, reply("So11111111111111111111111111111111111111112"));
  assert.ok(hit, "expected a hit");
  assert.match(hit.evidence, /bare address/);
});

test("an EVM address fires too", () => {
  assert.ok(fire(bareAddress, reply("0x742d35Cc6634C0532925a3b844Bc9e7595f0bEb7")));
});

test("an address inside a real sentence does not fire", () => {
  assert.equal(
    fire(
      bareAddress,
      reply("I checked So11111111111111111111111111111111111111112 and it has no liquidity at all"),
    ),
    null,
  );
});

/** Answering a request for an address looks identical to dropping one. */
test("an address the post itself named is an answer, not a drop", () => {
  const address = "So11111111111111111111111111111111111111112";
  assert.equal(
    fire(bareAddress, reply(address, `the contract is ${address}, verify before you buy anything`)),
    null,
  );
});

test("ordinary long words are not addresses", () => {
  for (const text of [
    "absolutelyincrediblylongwordthatisnotanaddress",
    "Thankyouverymuchforsharingthisdetailedinformation",
  ]) {
    assert.equal(fire(bareAddress, reply(text)), null, text);
  }
});
