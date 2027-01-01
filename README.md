# Humanly

A Chrome extension for filtering templated posts, engagement bait and repetitive replies on X and Threads. Your feed is scored locally. You can show any collapsed post and read the reasons behind its score.

[How the filter works](#how-humanly-detects-slop) · [Try a sample](#try-a-thread-in-under-a-minute) · [Report a mistake](#help-improve-the-filter)

**Humanly is free and open source.** The filter runs without an account, API key or Humanly server. You can connect your own model. Your provider may charge for usage.

## Who controls the filter?

| Part | Who decides | What you can do |
| --- | --- | --- |
| [Detection rules](shared/src/scoring) and [example pairs](community/examples.json) | Anyone can propose a change. The maintainer reviews and merges it. The extension ships the rules in each release. | Inspect, test or fork the rules. Adjust sensitivity, mute accounts or disable filters locally. |
| Private reports | The maintainer operates the review service and can read submitted examples. Reports never change the rules automatically. | Edit a draft, send it voluntarily and check its status. Keep real posts out of GitHub. |
| Optional shared blocklist | The maintainer decides which accounts appear on the official list. Downloads are public and the list can change between releases. | Leave downloads off, inspect the [list](https://deslop.clawify.dev/v1/delta?since=0) or [run your own service](#optional-community-server). |

**Contribute without database access.** After installing dependencies, run `npm run examples` to see a score and matched rules for each fictional post and its useful counterpart. Propose a pair or a rule in a pull request. See [Contributing](CONTRIBUTING.md) for the review process. If the community server goes offline, local filtering and direct model connections keep working.

## Install from source

Use Chrome 116+ and Node.js 22.22+.

```sh
git clone https://github.com/0xdevant/humanly.git
cd humanly
npm ci
npm run build
```

In `chrome://extensions`, enable Developer mode, select **Load unpacked** and choose `dist/`. Reload open X and Threads tabs. You can also unpack a built extension ZIP and select the extracted folder.

Select the toolbar icon to pause filtering, change the threshold or switch between **Collapse**, **Badge** and **Score only**. Drag the score threshold to preview how many posts on this tab would be flagged. Release to apply it, or choose **Reset to 25** to restore the default. Select **Show** to restore a post or focus a badge to see its evidence. Scores measure signs of spam and repetition. They cannot prove who wrote a post.

Choose **Light**, **Dark** or **System** in the popup’s appearance menu or under **All settings → Appearance**. Humanly follows your system by default and remembers your choice on this device. X and Threads keep their own themes.

Open **All settings** for personal mutes, signal weights and an offline sample tester. The interface follows Chrome or your selection of English, Traditional Chinese, Simplified Chinese, Spanish or Japanese. The bundled [pattern library](PATTERNS.md) checks all languages together, including some written Cantonese. Some advanced signal descriptions and AI responses may appear in English.

## How Humanly detects slop

Humanly looks for replies that repeat a script, chase engagement or promote something unrelated. **The score measures those patterns. It cannot tell you who wrote a post or whether they used AI.**

In the **Holiday greetings** demo, five people repeat the holiday greeting and score **0**. Three accounts add nearly identical walking-tour ads and score **73** each. The original post explains why people share a greeting. It gives them little reason to share the same sales pitch.

| What Humanly checks | Why it matters | Points at default weights |
| --- | --- | ---: |
| [Near-identical replies](shared/src/scoring/signals/coordination.ts) from at least three accounts in one thread | Repeated, distinctive wording is stronger evidence of copying than a stock greeting. Humanly discounts common phrases and wording from the original post. | Up to 95 |
| [Generic praise](shared/src/scoring/signals/content.ts) with little overlap with the original | A compliment that fits almost any post is weak evidence. It carries more weight when three or more accounts reuse the same unusual vocabulary. | Up to 25, plus 14 for shared praise |
| [Template language](PATTERNS.md#how-a-match-changes-a-score) and engagement bait | One stock phrase is common. An unfinished draft field paired with an assistant signoff, or a request to comment a keyword for a DM, is more specific. | 3 for one ordinary category, up to 30 |
| [Agreement followed by an echo](PATTERNS.md#replies-that-echo-a-post) and a generic question | A reply can repeat the original without adding anything. In the Chinese demo, asking about bus 307 adds a concrete detail and avoids this match. | 30, within the same template cap |
| [Reward farming](shared/src/scoring/signals/content.ts) | Several distinct reward terms together can suggest a bid for attention. A single mention of an airdrop earns no points here. | Up to 20 |
| [Bare tickers or wallet addresses](shared/src/scoring/signals/shilling.ts) | A symbol or address with little else can be an ad. It can also be a genuine answer if someone asked for it. | Up to 40 each |
| Unrelated token promotion | A reply can use someone else’s audience to promote a token the original post never mentioned. | Up to 35 |
| Price hype and loyalty chants | Price predictions or slogans with little connection to the post can drown out discussion. Genuine fans can sound similar. | Up to 25 for hype and 22 for chants |
| [Numbered handles](shared/src/scoring/signals/behavioral.ts) | Six or more trailing digits can come from an automatically suggested username. Real people use those too, so this alone stays below the default threshold. | Up to 15 |

Humanly adds the weighted matches, rounds once and caps the local score at 100. **At 25 or above, the default action is to collapse the post.** Choose **Show** to restore it and inspect the reasons. Adjust the threshold in the popup or set a signal’s weight to zero in **All settings → Signal weights**.

**Which account checks are inactive?** The [account checks](shared/src/scoring/signals/behavioral.ts) for unusually high posting volume on a new account and following far more people than follow back require profile data. Humanly’s X and Threads readers don’t collect those counts or account ages, so both checks contribute zero.

Personal mutes and optional shared blocklist matches override the score when filtering is active. [Optional AI analysis](#choose-an-ai-model) can replace a local score of 35–69 for eligible replies. The [pattern library](PATTERNS.md) lists the writing references, exceptions and test results.

## Try a thread in under a minute

Select **Try sample threads** in the popup when you're away from X and Threads. You can also open `artifacts/try-humanly.html` after `npm run build`, or use **All settings → Try the filter → Try sample threads** in the extension. The examples use the local rules, default weights and real Show controls. You can edit the conversations without changing your settings.

1. Choose **Reply copies**. Compare **Before** and **Filtered** to find the ferry time. Turn off **Compare replies in this thread** to see which signals depend on other accounts.
2. Choose **Echo replies · 繁中**. Compare a generic closing question with one about bus 307. Raise the threshold from 25 to 35 and see which reply returns.
3. Try **Everyday replies**. Repeated thank-yous should stay visible at 25. Lower the threshold to 15 to see why an ordinary reply can be flagged.
4. Choose **Holiday greetings** to check that shared words from the original greeting stay visible while repeated tour ads collapse.
5. Open **Draft leftovers**. Compare the unfinished timetable link and model disclaimer with the reader quoting the broken link. The default filter should collapse two of the four replies.
6. To test your own feed, open an X or Threads post, load the replies you care about and select **Copy thread** in the popup. Open **Try a copied thread** in the demo, paste and choose **Preview locally**. Use **Clear copied thread** when finished. Clipboard history may retain the copy. Avoid sharing it.

The demo is in English with multilingual examples. Copied replies get aliases and use local default rules. Scores can differ from a live tab with custom weights, mutes, AI or more replies loaded. For a live comparison, switch to **Badge** and inspect flagged posts without collapsing them.

## Help improve the filter

**Report a post** is free. You can use it without signing in, connecting an AI model or turning on automatic contributions.

1. With Humanly enabled, select the flag next to a public post or reply on X or Threads. Flags appear by default, including on collapsed replies. You can also open **Report a post** in the extension popup and pick a post.
2. Choose **Looks like slop** for a miss, even at 0/100. Choose **Useful** when the filter got it wrong. A reason is optional.
3. Edit the excerpt to remove private details. Include the original post only if it helps explain the reply. **Send report** shares just that example with our reviewers. Cancel discards the draft.
4. Check **My reports** for the latest 20 receipts and review decisions on this installation.

To hide the flags, turn off **All settings → Community tools → Show report flags**. The popup still lets you report posts. Showing flags never sends a report on its own.

Reviewers compare examples against the current rules and use fictional test cases to improve future releases. Reports never automatically change anyone's score or put an account on the shared list. Use **Automatically contribute evidence** only if you also want to share eligible replies automatically for account review.

Try the same form offline after building. Open `artifacts/try-community-reports.html`, pick the first Traditional Chinese reply and include the original post to see the repeated wording. **Preview report contents** shows what the form collects. The demo keeps its fictional reports in page memory until you reload.

## Choose an AI model

Automatic network features start **off** on a fresh install. No account or key is needed for the local filter.

1. Open **AI analysis** in the popup. Pick a provider, enter its exact model ID and confirm the API base URL. For a local model, start its server first.
2. Add a restricted API key if needed. You can provide instructions such as “Give reasons in Japanese and focus on promotions unrelated to the parent post.”
3. Select **Save model** and grant Chrome access to that host. Saving switches off automatic analysis. **Test connection** sends a built-in example and your instructions to the saved model. It may cost one request.
4. Enable **Analyze eligible replies** to use that connection. One profile can be active at a time. **Forget model and key** clears it and turns analysis off.

| Provider | Default base URL | API |
| --- | --- | --- |
| [Ollama](https://docs.ollama.com/api/chat) | `http://localhost:11434` | Native chat |
| [LM Studio](https://lmstudio.ai/docs/developer/openai-compat) | `http://localhost:1234/v1` | Chat Completions |
| OpenAI | `https://api.openai.com/v1` | Chat Completions or Responses |
| [OpenRouter](https://openrouter.ai/docs/quickstart) | `https://openrouter.ai/api/v1` | Chat Completions |
| [Anthropic](https://platform.claude.com/docs/en/api/messages/create) | `https://api.anthropic.com/v1` | Messages |
| [Google Gemini](https://ai.google.dev/api/generate-content) | `https://generativelanguage.googleapis.com/v1beta` | generateContent |
| OpenAI compatible | Your server or gateway, including the API prefix | Chat Completions |

Base URLs are editable. HTTPS is required except on localhost and 127.0.0.1. Use the base URL without query strings, credentials or fragments. For Ollama, allow the exact `chrome-extension://YOUR_EXTENSION_ID` origin in `OLLAMA_ORIGINS` and restart the server if access is denied. See [Ollama’s browser extension guidance](https://docs.ollama.com/faq). You can find the ID on `chrome://extensions`. Keep the local server bound to loopback.

Models must support one of the [included adapters](extension/src/model.ts) and return JSON with an integer score from 0 to 100 and one to three short reasons. An example is `{"score":12,"reasons":["Answers the question directly"]}`. Proprietary protocols may require a compatible gateway. Errors leave the local score in place. Direct requests go only to your configured endpoint. A connection failure never switches providers.

## What leaves your browser

| Optional feature | What happens when enabled |
| --- | --- |
| Your model | Sends parent and reply text plus the scoring instructions directly to your chosen server. No installation token, author fields or local evidence are attached. |
| Shared blocklist | Fetches a public list hourly. Matches require a numeric account ID on the same platform. |
| Report a post | Sends the edited excerpt, optional parent, label, reason, platform, local score, rules version and a random installation token. My reports uses that token to retrieve review status. |
| Automatically contribute evidence | Sends qualifying replies scoring 70 or above, the parent and evidence for human review. This setting is independent of AI analysis. |

Model analysis covers visible replies scoring 35–69 locally with a readable parent. Each text is limited to 2,000 characters. The queue allows two concurrent requests and 30 per minute per page. The display threshold is independent. Messages and recognized restricted posts are skipped, but page markup cannot reliably indicate visibility. See the [privacy policy](PRIVACY.md) before sharing content.

## Develop and verify

```sh
npm run check                       # types, tests, fixtures and browser build
npx playwright-core install chromium # once, or set CHROMIUM_EXECUTABLE_PATH
npm run smoke                       # browser tests on synthetic feeds
npm run smoke -- --screenshots       # optional local previews
npm run release                     # check, smoke and verify both ZIPs
```

The release command needs `zip` and `unzip`. It writes a loadable extension and a separate source archive under `artifacts/`. Chrome tests mock provider requests and native permission prompts. The [release checklist](STORE.md) covers manual validation. Run `npm run icons` to regenerate the four PNG sizes.

- [Scoring](shared/src/scoring) contains the rule registry, signal weights and phrase library. [Clustering](shared/src/swarm) compares replies across accounts.
- [Content scripts](extension/src/content) extract posts and render reversible controls. [The worker](extension/src/background) routes requests and checks consent. [Translations](extension/src/messages.ts) are bundled with the extension.
- `npm run spike` runs the lexical benchmark. `npm run captures` tests the combined filter on synthetic fixtures plus any matching private captures present locally. Keep raw posts, API credentials, personal data and logs out of issues and commits.
- Review the [pattern methodology and source credits](PATTERNS.md) before contributing phrases. Include examples and ordinary counterexamples. Use [GitHub issues](https://github.com/0xdevant/humanly/issues) for reproducible bugs with synthetic data.

## Optional community server

The [server source](server/src) and [empty schema](server/schema.sql) are public. Each operator controls a separate database, installation tokens, private review queues and shared list. Humanly ships with `deslop.clawify.dev` as its community server. There is no synchronization between operators.

**Try a local fork** in a fresh browser profile with fictional posts.

1. Run `npm run serve` for a local Node server on port 8787. It uses memory by default. To persist, set `HUMANLY_DATA` to a private JSON path outside the repository. Stop the server before running review commands against that file.
2. Set `API_ORIGIN` in [config.ts](extension/src/config.ts) to `http://127.0.0.1:8787`. Replace the community permission in [manifest.json](extension/manifest.json) with `http://127.0.0.1/*`. Chrome host permissions omit the port. Run `npm run build`, load `dist/` and check the server displayed in **Community tools** and in a report preview.
3. For a distributed fork, use a dedicated HTTPS origin in both files. Use your own extension identity, disclose who receives reports and publish your own retention and appeal policy. Avoid reusing profiles or tokens between services.

**Cloudflare Workers.** Copy `wrangler.example.toml` to the ignored `wrangler.toml`, create your own D1 database and fill in its ID. Keep the binding named `DB`. Use `npm run cf:schema:local` and `npm run cf:dev` for local development. For deployment, apply `npm run cf:schema` before `npm run cf:deploy`. Configure service-wide rate limits and verify daily cleanup. Application limits apply within a Worker isolate.

Review local D1 reports with `npm run feedback -- --local` and compare reviewed examples with `npm run feedback -- --local --evaluate`. Review account evidence separately with `npm run triage -- --local`. For production D1, explicitly replace `--local` with `--remote`. For a Node database, set `HUMANLY_DATA` and omit either D1 flag. See [the review procedure](PATTERNS.md#community-reports).

## License

The extension bundles the Latin versions of [Fraunces](https://fontsource.org/fonts/fraunces) and [Source Sans 3](https://fontsource.org/fonts/source-sans-3) under the [SIL Open Font License](extension/THIRD_PARTY_NOTICES.txt). Other scripts use system fonts. No font requests leave the device.

[MIT](LICENSE). Selected English phrase variants from ai-slop-lint carry their own [MIT notice](extension/THIRD_PARTY_NOTICES.txt). [Slop Sans](https://github.com/context-dot-dev/slopsans) informed matching and evaluation.
