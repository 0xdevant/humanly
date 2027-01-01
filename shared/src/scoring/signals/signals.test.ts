import { test } from "node:test";
import assert from "node:assert/strict";
import { scorePost } from "../score.js";
import { handlePattern, newAccountHighVolume, lopsidedFollowRatio } from "./behavioral.js";
import { noReferentPraise, farmingVocabulary, templateMarkers } from "./content.js";
import { runSignal, type ScoringContext } from "../signal.js";
import type { Post } from "../../types/post.js";

/** Substantive enough to be referred to — see referent.ts for why that matters. */
const PARENT =
  "Season 1 rewards are now claimable for everyone who staked before the " +
  "snapshot in March.";

const base = (text: string, over: Partial<Post> = {}): Post => ({
  id: "1",
  platform: "x",
  authorId: "a",
  text,
  author: {},
  parent: { id: "p", authorId: "op", text: PARENT },
  ...over,
});

const ctx: ScoringContext = { siblings: [] };
const fire = (signal: Parameters<typeof runSignal>[0], post: Post, c: ScoringContext = ctx) =>
  runSignal(signal, post, c);

// --- content --------------------------------------------------------------

test("praise with no referent to the parent fires", () => {
  const hit = fire(
    noReferentPraise,
    base("Been here since day one and the team has never once failed to deliver."),
  );
  assert.ok(hit, "expected a hit");
  assert.match(hit.evidence, /without referring/);
});

test("praise that engages with the parent does not fire", () => {
  const hit = fire(
    noReferentPraise,
    base("Great that season rewards are finally claimable, the snapshot was fair."),
  );
  assert.equal(hit, null);
});

test("substantive disagreement does not fire as praise", () => {
  const hit = fire(
    noReferentPraise,
    base("The claim page throws a nonce error on Firefox but works fine on Chrome."),
  );
  assert.equal(hit, null);
});

test("second-language courtesy formulas do not fire", () => {
  // The bias failure mode. Convention is filtered before any content
  // judgement, so this must stay silent.
  for (const text of [
    "Thank you so much sir for this information, it is very helpful for us beginners.",
    "Very helpful information sir, thank you so much for sharing with us.",
  ]) {
    assert.equal(fire(noReferentPraise, base(text)), null, text);
    assert.equal(fire(farmingVocabulary, base(text)), null, text);
    assert.equal(fire(templateMarkers, base(text)), null, text);
  }
});

test("stock disclaimers do not fire on any content signal", () => {
  const text = "Not financial advice, always do your own research before investing in anything.";
  for (const signal of [noReferentPraise, farmingVocabulary, templateMarkers]) {
    assert.equal(fire(signal, base(text)), null, signal.id);
  }
});

test("a single farming term is not enough", () => {
  const hit = fire(
    farmingVocabulary,
    base("Curious whether the airdrop snapshot accounted for delegated stake positions."),
  );
  // "airdrop" and "snapshot" both appear, but this is a substantive question —
  // the guard is that the signal only reaches the uncertain band, never farmed.
  if (hit) assert.ok(hit.points < 35, `too strong for a genuine question: ${hit.points}`);
});

test("web3 mode raises farming vocabulary weight", () => {
  const post = base("wen airdrop ser, already claimed my whitelist spot, 100x incoming lfg");
  const off = fire(farmingVocabulary, post, { siblings: [], web3Mode: false });
  const on = fire(farmingVocabulary, post, { siblings: [], web3Mode: true });
  assert.ok(off && on);
  assert.ok(on.points > off.points, "web3 mode should weight this higher");
});

// --- behavioral -----------------------------------------------------------

test("machine-issued handle shapes fire", () => {
  assert.ok(fire(handlePattern, base("some text here", { authorHandle: "cryptoalex8472913" })));
  assert.ok(fire(handlePattern, base("some text here", { authorHandle: "user100000000001" })));
  assert.equal(fire(handlePattern, base("some text here", { authorHandle: "alice" })), null);
});

// Synthetic handles cover the short suffixes seen in false positives.
test("ordinary handles with numbers in them are not evidence of anything", () => {
  const humans = [
    "sample31", "example988", "ABC_Sample93", "Name3671", "ExampleUser5577",
    "Trail625", "Example29", "Sample444", "NumberedExample20", "Sample1023", "dave92",
  ];

  for (const authorHandle of humans) {
    assert.equal(
      fire(handlePattern, base("some text here", { authorHandle })),
      null,
      `@${authorHandle} is an ordinary handle and must not fire`,
    );
  }
});

test("behavioral signals abstain when metadata is absent", () => {
  // Abstaining is the correct behaviour: guessing from a missing field would
  // invent evidence. These stay inert until enrichment supplies the data.
  const post = base("some text here");
  assert.equal(fire(newAccountHighVolume, post), null);
  assert.equal(fire(lopsidedFollowRatio, post), null);
});

test("a young high-volume account fires", () => {
  const hit = fire(
    newAccountHighVolume,
    base("some text here", {
      author: { createdAt: new Date(Date.now() - 30 * 86_400_000), postCount: 1800 },
    }),
  );
  assert.ok(hit);
  assert.match(hit.evidence, /days old/);
});

test("an established account does not fire on volume", () => {
  assert.equal(
    fire(
      newAccountHighVolume,
      base("some text here", {
        author: { createdAt: new Date(Date.now() - 8 * 365 * 86_400_000), postCount: 9000 },
      }),
    ),
    null,
  );
});

test("lopsided follow ratio needs a volume floor", () => {
  // A genuinely new user follows a few accounts and has none back. That is
  // indistinguishable from a farmer, so the signal declines to judge.
  assert.equal(
    fire(lopsidedFollowRatio, base("text", { author: { followerCount: 2, followingCount: 40 } })),
    null,
  );
  assert.ok(
    fire(lopsidedFollowRatio, base("text", { author: { followerCount: 30, followingCount: 4800 } })),
  );
});

// --- calibration ----------------------------------------------------------

test("account metadata is what lifts paraphrased farming into the uncertain band", () => {
  // The architectural claim: lexical clustering cannot see paraphrase, and
  // content signals alone leave it below the referral threshold. Behavioral
  // evidence is what closes the gap — which is why enrichment matters.
  const text =
    "Been here since day one and the team has never once failed to deliver on a promise. " +
    "Genuinely one of the strongest communities in the space right now.";

  const textOnly = scorePost(base(text), ctx);
  assert.equal(textOnly.band, "clean", `text alone scored ${textOnly.value}`);

  const withMetadata = scorePost(
    base(text, {
      authorHandle: "defi_maxi88214",
      author: {
        createdAt: new Date(Date.now() - 45 * 86_400_000),
        postCount: 2400,
        followerCount: 40,
        followingCount: 3900,
      },
    }),
    ctx,
  );
  assert.equal(
    withMetadata.band,
    "uncertain",
    `with metadata scored ${withMetadata.value}, expected the uncertain band`,
  );
});

test("a real person with a numeric handle is not convicted by it", () => {
  const score = scorePost(
    base("The claim page throws a nonce error on Firefox but works on Chrome.", {
      authorHandle: "dave1987",
    }),
    ctx,
  );
  assert.equal(score.band, "clean", `scored ${score.value}`);
});
