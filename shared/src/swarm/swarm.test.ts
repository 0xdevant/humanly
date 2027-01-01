import { test } from "node:test";
import assert from "node:assert/strict";
import { detectSwarms, DEFAULT_CONFIG } from "./cluster.js";
import { normalize } from "./normalize.js";
import { defaultIdf } from "./idf.js";
import { shingles } from "./shingle.js";
import type { Reply } from "./cluster.js";

const reply = (id: string, authorId: string, text: string): Reply => ({ id, authorId, text });

test("normalize collapses the axes farmers vary", () => {
  const a = normalize("This is HUGE for $TIA 🚀 @alice — up 42% today! https://t.co/x");
  const b = normalize("this is huge for $EIGEN 💎 @bob up 1,337% today https://example.com");
  assert.equal(a.text, b.text, "ticker/handle/emoji/number/url swaps must collapse");
});

test("distinct wording survives normalization", () => {
  const a = normalize("The supply argument only holds if demand absorbs issuance");
  const b = normalize("Disagree on pricing, blob demand does not scale linearly");
  assert.notEqual(a.text, b.text);
});

test("token-swapped template swarm is detected", () => {
  const replies = [
    reply("1", "a", "This is exactly the kind of alpha that separates real builders from tourists. $TIA changes everything."),
    reply("2", "b", "This is exactly the type of alpha that separates real builders from tourists. $AVAIL changes everything."),
    reply("3", "c", "this is exactly the kind of alpha that separates the real builders from tourists. $EIGEN changes everything"),
  ];
  const { clusters } = detectSwarms(replies);
  assert.equal(clusters.length, 1);
  assert.equal(clusters[0]?.distinctAuthors, 3);
});

test("one account repeating itself is not a swarm", () => {
  const replies = [
    reply("1", "same", "This is exactly the kind of alpha that separates real builders from tourists here."),
    reply("2", "same", "This is exactly the kind of alpha that separates real builders from tourists here."),
    reply("3", "same", "This is exactly the kind of alpha that separates real builders from tourists here."),
  ];
  assert.equal(detectSwarms(replies).clusters.length, 0, "needs distinct accounts");
});

test("short agreement never clusters", () => {
  const replies = [
    reply("1", "a", "this"),
    reply("2", "b", "+1"),
    reply("3", "c", "well said"),
    reply("4", "d", "great post"),
    reply("5", "e", "facts"),
  ];
  const result = detectSwarms(replies);
  assert.equal(result.clusters.length, 0);
  assert.equal(result.tooShort.length, 5);
});

// The regressions that matter: independently-authored convention must never
// read as coordination. The second case is the demographic-bias failure mode.
test("stock disclaimers are convention, not coordination", () => {
  const replies = [
    reply("1", "a", "Not financial advice, always do your own research before investing in anything."),
    reply("2", "b", "Not financial advice — always do your own research before investing in anything!"),
    reply("3", "c", "not financial advice, always do your own research before you invest in anything"),
    reply("4", "d", "NFA but always do your own research before investing in any of this"),
  ];
  assert.equal(detectSwarms(replies).clusters.length, 0);
});

test("shared second-language courtesy formulas are not coordination", () => {
  const replies = [
    reply("1", "a", "Thank you so much sir for this information, it is very helpful for us beginners."),
    reply("2", "b", "Thank you sir for this information, it is very helpful for beginners like us."),
    reply("3", "c", "thank you so much sir, this information is very helpful for us the beginners"),
  ];
  assert.equal(detectSwarms(replies).clusters.length, 0);
});

test("convention scores lower distinctiveness than distinctive text", () => {
  const convention = defaultIdf.distinctiveness(
    shingles(normalize("Not financial advice, always do your own research before investing.").text),
  );
  const distinctive = defaultIdf.distinctiveness(
    shingles(normalize("Blob demand does not scale linearly with rollup count.").text),
  );
  assert.ok(
    convention < distinctive,
    `convention ${convention.toFixed(2)} should score below distinctive ${distinctive.toFixed(2)}`,
  );
  assert.ok(convention < DEFAULT_CONFIG.minDistinctiveness, "convention must fall below the gate");
  assert.ok(distinctive > DEFAULT_CONFIG.minDistinctiveness, "distinctive text must clear the gate");
});

// Documented limit, asserted so we notice if it ever changes.
//
// Note what this does NOT yet mean: with only coordination signals registered
// these replies score 0 and land in `clean`, so they are missed outright, not
// referred to the judge. Referral requires a partial score from the behavioral
// and content families (step 4). Until those exist, paraphrase evades us.
test("paraphrased swarms are NOT caught by lexical clustering", () => {
  const replies = [
    reply("1", "a", "Been here since day one and the team has never once failed to deliver on a promise."),
    reply("2", "b", "Here since the very beginning and this team has never failed to deliver what they promised."),
    reply("3", "c", "I have been here from day one and not once has the team failed to deliver on a promise."),
  ];
  assert.equal(
    detectSwarms(replies).clusters.length,
    0,
    "lexical clustering cannot see paraphrase; stage 2 owns this case",
  );
});
