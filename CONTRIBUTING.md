# Contributing to Humanly

You can improve the bundled detector without a Humanly account or access to a server. A small, well-explained example is useful even when you have no code change in mind.

## Choose where to send feedback

- **A real mistake in your feed** belongs in the extension. Select the flag, edit out personal details, include the parent only if needed and confirm **Send report**. The service operator can read the submission. Use **My reports** to check the decision.
- **A reproducible pattern** belongs in a public issue or pull request. Write two new, fictional examples in your own words. Explain which one should be filtered and which should stay visible. Anyone can read the discussion.
- **A listing appeal or deletion request** goes privately to [the official operator](mailto:contact@clawify.dev). See the [privacy policy](PRIVACY.md#controls-and-contact). Contact your fork's operator if it runs a different service.

Keep real excerpts, links to posts, screenshots of feeds, account identifiers, receipts, credentials and database exports out of public issues, pull requests and test logs. Removing a username alone may leave a searchable quotation.

## Add a test case

1. Fork the repository. With Node 22.22 or newer, run `npm ci` and `npm run examples`. The command prints local scores and rule IDs without a model or database.
2. Add a pair to [community/examples.json](community/examples.json). Give it a unique lowercase `id`, a `language` tag and a brief `why`. Use `flag` for the example that should cross the default threshold and `keep` for a useful near match. Both can share an optional `parent`. Write in the language you know best.
3. Change one detail when possible. For example, end a repeated library announcement with a generic invitation to comment, then replace it with a specific question about accessible entrances. A rule that catches both needs more work.
4. Run `npm run examples` again. A failed expectation can be a helpful finding. Open an issue or draft pull request with the mismatch if you need help. Keep the expected result honest.
5. For a fix, check [PATTERNS.md](PATTERNS.md) and [the scoring code](shared/src/scoring). Add focused tests for the change and credit any outside sources. Run `npm run check`. Share the before and after scores for the fictional pair.

These pairs check text and optional parent context at default settings. Add tests under [shared/src/swarm](shared/src/swarm) or [shared/src/scoring](shared/src/scoring) for patterns that depend on several accounts or sibling replies. Passing the cases says little about accuracy in a whole feed.

## How decisions are made

The project is maintainer-led. Anyone can propose, review or challenge a rule in public. The maintainer decides what to merge and release. A review should explain how the change catches an unwanted pattern, which useful replies might be affected and how to reproduce the evidence. For unfamiliar languages, ask a speaker to review. If you disagree, propose a counterexample in the discussion. The official extension gets rule changes through releases.

The official service is operated separately. Its maintainer can read private queues and decide account listings. A manual flag never lists an account or edits a rule. Reviewers can turn a recurring issue into a fresh fictional pair and propose it through the same public process. No report, vote count or model output automatically becomes a rule.

Account evidence arrives only through a separate, optional contribution setting. Reports can be mistaken or fabricated. Installation counts do not establish independent authorship. Verify attribution before listing, skip uncertain cases and handle disputes privately. The public list can change independently of extension releases. Readers choose whether to use it.

Forks can use all local features independently and [run a separate community service](README.md#optional-community-server) with an empty database and their own review process.
