# Humanly 0.6.1 release checklist

## What to submit

Build with Node 22.22 or later, a full Playwright Chromium install, and zip and unzip. Run `npm ci`, `npx playwright-core install chromium`, then `npm run release`. Packaging compares the files with the maintainer's private captures. Without them, set `HUMANLY_NO_CAPTURES=1`. The verified archive is `artifacts/humanly-0.6.1.zip`. It contains the manifest at the root and the third-party notices for the MIT-licensed rule adaptations and the bundled fonts. See Google's [packaging instructions](https://developer.chrome.com/docs/webstore/prepare).

## Before public release

- [ ] Review both ZIPs for secrets and personal data. Publish only the source archive contents in a fresh repository. Verify the selected license and attribution. Never upload the source ZIP as the extension.
- [ ] Verify native host permission approval, denial and revocation. Check a real local server and each supported protocol using test accounts and synthetic input. Confirm that only the selected provider receives the request.
- [ ] In **All settings → Appearance**, choose **Light** on a dark system and reopen the popup. Check **Dark** and **System** in the popup menu. Verify that **靜音** stays on one line at narrow widths.
- [ ] Check a fresh installation and an upgrade. Without a saved model, the provider selector should be empty and analysis disabled. Verify manual reporting works without a configured model.
- [ ] Review all five interface languages with native speakers, including right-sized controls at increased zoom and language-specific false positives.
- [ ] Verify the support and appeal mailbox, the review and deletion process, and the actual retention arrangements with the hosting provider. Publish [PRIVACY.md](PRIVACY.md) at a public URL and enter it in the dashboard.
- [ ] Review and deploy the Worker changes separately. Verify D1, contribution review and a delisting in a controlled environment with test data. Configure service-wide limits for public write routes. In-process rate limits are scoped to an isolate.
- [ ] Apply `npm run cf:schema` before deploying the Worker with `npm run cf:deploy`. Confirm the daily trigger runs. Using synthetic posts and a test installation, submit a zero-score miss and a useful correction, inspect the private queue, decide each and verify **My reports** on two installations. Check that no excerpts cross installations. Review [the operating procedure](PATTERNS.md#community-reports) with maintainers.
- [ ] Confirm the production API origin belongs to the operator and matches both `extension/src/config.ts` and the manifest. A healthy public endpoint alone cannot verify the private routes.
- [ ] Load `dist/` unpacked and test logged-in X and Threads with real markup, multilingual replies, dark and light themes, keyboard controls, narrow columns, edited posts, virtualized lists and restricted posts. Test that a quote cannot cause a false attribution. Check a shared listing only against a verified numeric identity.
- [ ] Check flags on the original post, a reply scored zero and a collapsed reply. Confirm that clicking a flag opens a draft and cancelling sends nothing. Hide flags under **Community tools** and try **Report a post** in the popup. Check for overlap with native controls on both platforms.
- [ ] With all three network settings off, verify by network inspection that browsing sends no post text. Exercise each option independently on controlled posts. Verify cancelling a manual report sends nothing. Only **Send report** should submit an excerpt. **My reports** can request receipt status.
- [ ] Evaluate new pattern matches on independently reviewed examples, including enthusiastic communities and writers using English as a second language. The current captures exercise no new rules.
- [ ] Open the popup outside X and Threads and launch **Try sample threads**. On an active thread, drag the threshold, check the predicted count and try **Reset to 25**. In **Draft leftovers**, two replies should collapse and the reader quoting a broken placeholder should remain visible.
- [ ] Open **All settings → Try the filter → Try sample threads**. At 25, verify four of five ferry replies collapse, one of four Chinese echo replies collapses, and all six everyday replies stay visible. In **Holiday greetings**, confirm the five greetings stay visible and all three tour pitches collapse. Test **Show**, **Before** and the copied-thread preview. Keep private clipboard contents out of recordings.
- [ ] Prepare listing screenshots with permission to show any visible content. Complete the privacy declarations against the release build.

## Permission justifications

| Permission | Reason |
| --- | --- |
| `storage` | Local preferences, mutes, optional direct model settings and key, account token and cached blocklist. One-time migration reads and removes the old synced settings key |
| `alarms` | Hourly refresh of the public blocklist |
| Host access to X, Twitter and Threads | Read visible posts and show scores, explanations and reversible filter controls |
| Host access to deslop.clawify.dev | Download the public list. With consent, send eligible replies for account review. Deliver manual reports and retrieve their review status |
| Optional HTTPS host access, HTTP localhost and 127.0.0.1 | Connect to a user-chosen model endpoint. Request only the selected host at save time. Users can remove access and erase credentials. |

All matching logic ships in the package. The service returns JSON data. No downloaded content is executed. Copy thread writes to the clipboard only following a click.

## Privacy disclosures

Use the [Chrome privacy fields guide](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) and [User Data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) to review the current dashboard. Make the policy, store listing and consent text consistent. Review the full data inventory, including these categories.

- Website content includes reply and parent text for optional analysis and review. Direct models receive instructions, both texts and the user’s API key when configured. The key stays in local storage and goes only to the selected endpoint. Post IDs can reveal the thread being read.
- Identifiers include author handles and IDs, a random installation account and the associated authentication token. The service receives ordinary network metadata.
- Manual reports include only the reviewed excerpts, user selections, platform, score, version and token. Daily cleanup deletes reports older than 90 days. Reviewers can use examples to evaluate local rules. The automatic contribution queue has a separate retention policy.
- The maintainer reviews account evidence in a private queue. Published entries may contain account details, a review reason and observation counts.
- Humanly has no advertising, data sale or credit decisions. Specify the filtering purpose and review the Limited Use certification before submission.

## Suggested listing

Humanly helps you filter repetitive replies, engagement bait and crypto spam on X and Threads. It looks for patterns such as several accounts repeating a message or a post asking for a keyword in exchange for a DM.

Choose a score threshold, keep posts visible with a badge or collapse them to a line. Select Show to read the full post and see why it matched. Try the built-in sample threads locally or drag the threshold to see how many posts would be flagged on your current tab.

The local filter is free, with English, Spanish, Chinese and Japanese rules. Connect Ollama, LM Studio or your preferred compatible AI service if you want a second opinion. You can use your own API key without paying us. Your provider may charge for usage.

Flags appear by default beside eligible posts and replies. Select a flag to review a missed example or a useful reply. You can edit the text before selecting Send report to share it with our reviewers. AI analysis, automatic review contributions and shared list downloads start off. Analysis sends qualifying replies and their parent to the selected model. Contributions send evidence to our reviewers separately. Writing patterns alone cannot establish who wrote a post.
