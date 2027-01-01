import { test } from "node:test";
import assert from "node:assert/strict";
import { meaningfulWords, referentOverlap, MIN_PARENT_WORDS } from "./referent.js";
import { noReferentPraise } from "./content.js";
import { priceHypeNoReferent, convictionChant } from "./shilling.js";
import { runSignal, type ScoringContext } from "../signal.js";
import type { Post } from "../../types/post.js";

const ctx: ScoringContext = { siblings: [] };

const reply = (text: string, parentText: string): Post => ({
  id: "1",
  platform: "x",
  authorId: "a",
  text,
  author: {},
  parent: { id: "p", authorId: "op", text: parentText },
});

/**
 * The case that forced this module to exist.
 *
 * Take a launch post reading, in full, "dark mode shipped". Under it, this
 * reply, which is what a long-time holder writes, scored 47 and would have been collapsed at the default threshold of
 * 25.
 *
 * Nothing is wrong with the overlap arithmetic. Against a three-word post,
 * almost no reply *can* overlap, so "fails to refer to the parent" is
 * unfalsifiable, and a claim that cannot fail is not evidence.
 */
test("a parent too thin to be referred to silences every referent signal", () => {
  const thin = "dark mode shipped";
  const enthusiastic = "absolutely bullish on this, been holding since day one and never leaving";

  for (const signal of [noReferentPraise, priceHypeNoReferent, convictionChant]) {
    assert.equal(
      runSignal(signal, reply(enthusiastic, thin), ctx),
      null,
      `${signal.id} must abstain against a ${meaningfulWords(thin).length}-word parent`,
    );
  }
});

test("the same reply under a substantive parent is still judged", () => {
  const substantive =
    "Season 1 rewards are now claimable for everyone who staked before the March snapshot.";
  const hit = runSignal(
    convictionChant,
    reply("absolutely bullish on this, been holding since day one and never leaving", substantive),
    ctx,
  );
  assert.ok(hit, "abstaining on thin parents must not disable the signal outright");
});

test("overlap is null below the floor and a number above it", () => {
  assert.equal(referentOverlap("anything at all here", "dark mode shipped"), null);

  const overlap = referentOverlap(
    "the snapshot was fair",
    "Season 1 rewards are now claimable for everyone who staked before the March snapshot.",
  );
  assert.ok(overlap !== null && overlap > 0, "a shared distinctive word should register");
});

/**
 * Callers must treat null as "abstain", never as "no overlap" — substituting
 * one for the other is precisely the bug.
 */
test("the floor is measured in meaningful words, not raw ones", () => {
  // Nine tokens, but only "dark", "mode" and "shipped" carry meaning.
  assert.ok(meaningfulWords("it is a bit of dark mode shipped").length < MIN_PARENT_WORDS);
});

test("figures count as meaningful however short", () => {
  assert.deepEqual(meaningfulWords("almost at 1B now"), ["almost", "1b"]);
});
