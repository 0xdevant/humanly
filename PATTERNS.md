# Humanly pattern library

Version 4 ships with Humanly 0.6.1. It contains **236 phrase variants and 10 structural rules**. The 149 English phrases cover 16 categories. Another 87 Spanish, Chinese and Japanese variants share nine of those categories, including Traditional and Simplified Chinese and written Cantonese examples. The catalogue is in [patterns.ts](shared/src/scoring/patterns.ts). The extension bundles them at build time and never downloads rules, fonts or models.

## Sources and design

- [Michael Ryaboy at Context.dev, Slop Sans](https://github.com/context-dot-dev/slopsans/blob/main/DESIGN.md) informed the whole-word boundary checks, distinction between a match and a verdict, and paired controls. No Slop Sans font, code, model, training data or benchmarks are bundled.
- [Bread, ai-slop-lint core pack](https://github.com/0xBreadguy/ai-slop-lint/blob/main/crates/core/packs/core.toml) provided the starting point for the groups marked `lint`, along with the ideas of bounded pivots and skipping literal examples. Humanly adapts selected variants from pack 0.1.0 under the [MIT option](extension/THIRD_PARTY_NOTICES.txt). This notice is also in the release ZIP. The [launch post](https://x.com/bread_/status/2135840556668670196) provides context for the project.
- [Pew Research Center’s analysis of English webpages](https://www.pewresearch.org/data-labs/2026/08/20/how-much-of-the-internet-is-written-with-ai/) identifies shifts in vocabulary and negative parallelism at corpus scale. It cannot validate a threshold for individual replies. [The Reuters Institute](https://reutersinstitute.politics.ox.ac.uk/news/how-ai-generated-prose-diverges-human-writing-and-why-it-matters) discusses how these habits spread to human speakers. This is why a dash count, one word or someone's English proficiency never triggers this filter by itself.
- Humanly's own entries cover draft handoffs, revision offers, social hooks, engagement requests and keyword-for-message exchanges. They are editorial hypotheses to test against future captures. Manual reports can inform new fictional tests. The scoring code does not train on submitted posts.

## Writing references reviewed for version 4

[Juampi’s list of ten writing skills](https://x.com/juampitech/status/2090834948332655011) provides leads for testing. These tools edit prose, where the writer can decide whether to accept a suggestion. Collapsing another person's reply calls for more evidence. Humanly uses original matching logic and examples. It bundles no prompts, code or word lists from these ten projects.

| Reference | Decision for the feed |
| --- | --- |
| [Hardik Pandya · stop-slop](https://github.com/hardikpandya/stop-slop/blob/main/references/structures.md) | Extend the existing repeated-negation pattern to cover two short sentences beginning with “not” followed by a “just” sentence. Count the whole sequence once. |
| [Peter Yang · no-ai-slop](https://github.com/petergyang/no-ai-slop) | Keep evidence specific to the detected phrase. The existing contrast and attention-hook families already cover much of this advice. |
| [Blader · humanizer](https://github.com/blader/humanizer) | Protect conversational fragments, quoted examples and ordinary comments in the test set. |
| [Cursor · unslop](https://www.skills.sh/cursor/plugins/unslop) | Keep stable signal IDs across releases so saved weights continue working. |
| [Slopkit · slopbeth](https://github.com/ehmo/slopkit) | Test against replies that add concrete information. Genericity is difficult to judge from short text in isolation. |
| [Aboudjem · humanizer-skill](https://github.com/Aboudjem/humanizer-skill) | Test three forms of leftover assistant text. Look for a specific knowledge disclaimer, an unfilled draft field or a raw citation renderer tag. |
| [Stephen Turner · deslop](https://www.skills.sh/stephenturner/skills/deslop) | Keep familiar openers and emphasis cues in the existing capped categories to avoid counting the same clue twice. |
| [Elithrar · anti-slop](https://www.skills.sh/elithrar/dotfiles/anti-slop) | Keep useful comparisons and intentional repetition in the controls. |
| [Aasha · humanize](https://www.skills.sh/aashaexo/soundshuman/humanize) | Preserve concrete details. Avoid classifying a reply by its sentence-length distribution. |
| [Jalaal · anti-ai-slop-writing](https://github.com/jalaalrd/anti-ai-slop-writing) | Keep punctuation, dashes and isolated words out of the default collapse criteria. |

The [paired tests](shared/src/scoring/templates.test.ts) cover raw citation tags, normal references, quoted placeholders, code, multilingual examples and disabling the template filter. Each new clue on its own contributes 3 points. An unfinished draft field, knowledge disclaimer or unrendered citation paired with a stock assistant introduction, offer to revise or offer of further help reaches 30. Quoted examples are stripped before matching.

## How a match changes a score

The matcher examines up to 8,192 UTF-16 code units. It normalizes common typography and compatibility characters, skips common quoted passages, Markdown code and links, and indexes phrases by the first word. Spanish follows the same whole-word checks. Chinese and Japanese phrases use a separate first-character index to handle text without spaces. The matcher ignores common corner quotes and guillemets. Translations share a category, so repeating one idea across languages cannot multiply its score. The longest match wins when phrases overlap. Each group and structure counts once. Quotation handling is heuristic, especially with nested or unmatched quotes.

The existing minimum length and distinctiveness gates apply before template scoring.

| Cue combination | Points at 1× |
| --- | ---: |
| One ordinary category | 3 |
| Two | 10 |
| Three | 17 |
| Four or more | 22 |
| Assistant disclaimer or draft handoff with another category | 30 |
| Draft field, raw assistant citation or knowledge disclaimer plus an assistant introduction, revision offer or signoff | 30 |
| Hook and engagement request with a third category | 30 |
| Preamble and signoff or revision offer with a third category | 30 |
| Keyword request promising a direct message | 30 |
| Agreement, substantial echo of a visible parent and generic closing question | 30 |

A score of 25 triggers the default display action. The template signal alone stays below 35 at its default weight. Other independent signals or custom multipliers can change the outcome. No score is an authorship probability. The preview in **All settings → Try the filter** runs the same local scoring function with no parent, sibling or account history.

## Replies that echo a post

A reader described a common sequence in Traditional Chinese. The reply begins with approval, compresses the original into a sentence or two and ends with a question anyone could ask. The [reply rule](shared/src/scoring/reply-echo.ts) looks for a complete opening and closing question in Chinese or English, then checks the middle against a visible parent. At least eight distinct adjacent Han character pairs must recur and cover 55% of the reply’s pairs, or five distinct English words of at least four letters must recur and cover 70% of the eligible words. Each sentence needs two matches and at least a third of its terms repeated.

The rule abstains for quotes, new numbers, selected expressions of personal experience or disagreement and missing parents. It cannot recognize free paraphrases or know a person's motives. A genuine summary with a generic question can match. One match earns 30 points in the existing template category, with no extra points for other template phrases. Raise the threshold to 35 to keep such a reply visible when it has no other signals.

## Why these examples

The [eight editable threads](extension/src/demo/examples.ts) use original fictional posts and handles. They illustrate behavior, and their scores are regression targets.

- [X's authenticity policy](https://help.x.com/en/rules-and-policies/authenticity) describes duplicate posts and unsolicited promotion. Three fictional accounts pitch the same guide under a ferry question. One pitch scores 0 on its own and 73 in that group.
- [MyCrypto's investigation](https://blog.mycrypto.com/investigating-twitter-reply-scam-rings/) describes apparent support accounts contacting people who mentioned wallet trouble. The wallet example tests repeated wording. The filter cannot verify an account or determine safety.
- [Research on generic and distinctive duplicates](https://arxiv.org/abs/2609.13671) explains why routine repetition can mislead. Three identical thank-yous stay visible at the default threshold.
- The ticker thread exercises the kinds of cues seen in the private captures. The bilingual thread tests stock phrases alongside quoted examples. The Traditional Chinese thread pairs an echo with a concrete question about bus 307.

## Greetings and other wording from the original post

The duplicate detector already discounts common phrases. When replies share one visible parent, it now adds the unquoted parent text to that comparison’s temporary background vocabulary. This lowers the weight of five-character sequences that everyone saw in the post. It leaves other signals and the shared background library unchanged. Without a parent, the filter has less context and can still mistake similar greetings for coordination.

A [public winter solstice post](https://x.com/VitalikButerin/status/2135400691044905348) exposed this failure. We replayed a sample of 114 unique replies from a [public view of the thread](https://teapawt.net/VitalikButerin/status/2135400691044905348). Version 0.3.1 collapsed eight similar greetings. The updated filter left all 114 visible. That observation guided the change, so it cannot serve as independent evidence of accuracy. The bundled **Holiday greetings** example pairs five fictional greetings with three copies of an added tour pitch. No real replies are included in the extension or source archive.

## Repeated praise in a thread

The separate `coordination.shared_praise` signal compares replies from distinct accounts that already matched the generic praise check. It drops words in the parent and compares the remaining vocabulary. At least two other accounts must each share five distinct terms with a reply and overlap at least 40% of the shorter vocabulary. This adds 14 points. A reply in a lexical swarm receives no extra points for shared praise. This signal has its own weight and works independently of the template switch.

## Community reports

Flags appear by default on eligible posts. Only examples that readers confirm with **Send report** enter the manual review queue. Use manual reports to discover wording the filter misses and useful replies it gets wrong. Keep the review database private. Only the reviewed rule changes and fictional examples belong in the repository.

1. Run `npm run feedback -- --local` on local D1, or select `--remote` explicitly for the production database. Work in a private terminal. The oldest 150 pending reports are grouped by platform, normalized excerpt and optional parent. Multiple installations help prioritize review. They may disagree or belong to the same person.
2. Read the excerpt and any original post. Compare the submitted score with today's default score and matched rule IDs. Press **s** for slop, **u** for useful, **d** to dismiss and erase the excerpts, **Enter** to skip or **q** to quit. A decision covers the displayed group. Dismiss personal details, abuse and examples that lack enough context to judge. Review never changes the shared blocklist.
3. Run `npm run feedback -- --local --evaluate` before and after a rule change. Compare misses and false positives on the same batch. Each reviewed example counts once. Conflicting reviews are counted separately and excluded from the totals. An error can have several reported reasons. The command shows aggregate counts for up to 1,500 reviewed reports and prints no excerpts.
4. Add an original, fictional pair to [the public examples](community/examples.json) that reproduces the failure and protects a similar useful reply. For example, compare an empty paraphrase ending in a generic question with one that asks about a specific bus route. Run `npm run examples` and follow the [contribution guide](CONTRIBUTING.md).

The replay uses the current default threshold and the submitted text. It cannot reconstruct missing context, sibling coordination, account metadata, personal mutes, custom weights or AI decisions. People choose which posts to report, so these counts cannot estimate accuracy across a whole feed. The daily cleanup removes reports older than 90 days. Keep durable lessons in tests.

## Maintaining the bundled rules

1. Edit a phrase group or add a uniquely named group in `shared/src/scoring/patterns.ts`. Record its source and update the notice for any third-party material. Use whole lowercase phrases. Bound structural matches and avoid ambiguous nested repetitions.
2. Add a positive example and a similar ordinary sentence to `shared/src/scoring/templates.test.ts`. The integrity checks exercise every phrase, including prefix, suffix, quotation and Unicode boundary controls. Include an ordinary counterexample for each new combination that crosses the default threshold.
3. Run `npm run check`, then `npm run smoke`. Compare with other posts from a different thread before interpreting the results as evidence of accuracy. Increment the pattern version when revising a released library.
4. Keep evaluation data separate from examples used to design the rules. Use independently labelled, consented or redacted samples for accuracy claims. Avoid committing raw captures.

## Current evidence

Five private captures excluded from the repository cover 143 replies. At the default threshold, the full local pipeline flagged 0/76 in the three organic captures, 8/31 in the farm-heavy thread and 3/36 in the mixed thread. No template rule fired in these captures. These are regression counts. The new rules have synthetic coverage only, and recall on real templated posts is unknown. The separate `npm run spike` benchmark evaluates lexical clustering alone and misses four deliberately paraphrased replies. In `npm run captures`, the combined pipeline catches those four and reaches 17/17 positives with 0/48 controls flagged at the default threshold. The shared praise rule was developed with those examples in view. These results do not estimate performance on unseen threads.
