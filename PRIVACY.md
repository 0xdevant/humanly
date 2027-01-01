# Humanly privacy policy

Updated January 1, 2027 for version 0.6.1

Humanly reads posts on X and Threads to help you filter repetitive replies, engagement bait and promotional spam. **By default, post text stays in your browser.** On a fresh install, AI analysis, review contributions and public blocklist downloads are off. Existing preferences can carry over when you update. AI analysis requires a saved model connection.

## On your device

The extension reads post text, links, account details and the focused post ID from supported pages. It scores the posts currently on the page, compares replies in a conversation and displays filter controls. The multilingual pattern library ships with the extension. The sample in Try the filter is processed in the settings page. Humanly does not save the sample or send it to a service.

Humanly uses Chrome's local extension storage for preferences, personal mutes, the public blocklist and an optional random account token. Earlier versions used Chrome Sync for preferences and mutes. On migration, Humanly saves the legacy settings locally, switches both text sharing options off and removes the old settings key from sync. This cannot recall copies already transferred to other devices. Check your preferences on each device.

**Try sample threads** runs locally with built-in fictional conversations or text you enter. If you paste a copied thread, the demo replaces account labels with aliases and keeps post text in page memory. Names can still appear in that text. The extension does not save it or send it to any provider. Clear the copied thread or close the demo to finish.

**Show report flags** is on by default. Displaying flags makes no network requests. Selecting a flag or choosing **Report a post** in the popup opens a local, editable draft. The extension tries to mask links, email addresses and @mentions. Names and other details can remain. Only report public material you are comfortable sharing. Check the draft, remove private details and include the original post only when needed. Opening or cancelling the draft sends no report. Drafts are held in memory. The separate offline reporting demo uses fictional examples and never uploads them.

**Copy thread** writes a JSON snapshot of the currently scored replies, parent text, handles, IDs and section labels to your system clipboard when you press the button. Clipboard history and synchronization depend on your operating system. Treat the copy as potentially sensitive.

## Connecting your own model

**Save model** asks Chrome for site access to your chosen host. The extension declares optional HTTPS hosts for configurable APIs, plus HTTP on localhost and 127.0.0.1. [Chrome host permissions](https://developer.chrome.com/docs/extensions/reference/api/permissions) apply to the host. The client restricts saved key reuse to the same provider preset and API base, including port and path. It refuses redirects and omits cookies.

The provider, base URL, model ID, any custom instructions and API key are saved in [local extension storage](https://developer.chrome.com/docs/extensions/reference/api/storage). Access is restricted to trusted extension contexts. Keys are never synced or returned to content scripts. There is no additional encryption. Anyone with access to your browser profile may be able to recover a key. Use a restricted key with a spending limit.

**Test connection** sends a built-in conversation with scoring instructions, including yours. **Analyze eligible replies** sends the parent and reply text for qualifying replies scoring 35–69 plus those instructions. Your endpoint receives the model ID and any required key. Author fields, post IDs, account tokens and local signals are excluded from direct requests. Text may still identify people. Reasons and scores may be displayed in the page and visible to site scripts. Never put secrets in the instructions.

Direct model traffic goes to the saved server. Humanly does not proxy these requests. A local endpoint may forward requests elsewhere depending on its configuration. Check the provider’s retention, logging, pricing and model policies. Failed requests leave local scores in place and never switch providers. **Forget model and key** removes the saved connection, disables analysis and requests removal of optional site access. You can also review site access in Chrome and revoke your key with the provider.

## Connections to Humanly

The Humanly maintainer operates the official community service. Its code is public. The review database is private. Requests use HTTPS at `deslop.clawify.dev` without platform cookies. Our hosting provider, Cloudflare, handles these connections and can see ordinary network information such as the requesting IP address. The service uses request information for rate limiting. Humanly does not sell data, profile readers for advertising, or request platform credentials.

| Request | When it runs | What is sent |
| --- | --- | --- |
| Public blocklist, `GET /v1/delta` | Hourly while enabled with Shared blocklist on | The current list version. No account token or post content. |
| Account creation, `POST /v1/accounts` | On the first manual report or review contribution, or on the next one after the service rejects the stored token | An empty request. The service issues a random token and stores its hash with a random account ID and creation time. After a replacement, earlier reports stay with the old account and no longer appear in My reports. |
| Manual reports, `POST /v1/feedback` | Only after you choose **Send report** | Token, edited text and optional original post (up to 2,000 characters each), classification, reason, platform, local score and pattern version. No separate author, handle, post ID, page URL or model key fields. |
| My reports, `GET /v1/feedback` | When you open My reports and a token exists | Token. The service returns up to 20 recent receipts, dates, labels, platforms and review statuses without excerpts. |
| Review contributions, `POST /v1/contribute` | With Automatically contribute evidence enabled, for eligible replies scoring at least 70 | Installation token, reply and parent text, parent ID, platform, reply author ID or handle, local score and supporting signals. |

**AI analysis and Automatically contribute evidence are independent, off by default and controlled per device.** Enabling either can disclose what you are reading. A token links reports and review contributions to the same installation. Your chosen model never receives this token. Text or handles may identify you or other people. The extension skips known messaging routes and replies with recognized restriction markers. It cannot reliably determine visibility or authorship from the page. Shared text may include your own posts or limited-audience material. Keep both options off if this would be a concern.

## Processing and retention

**Manual reports** are stored with a random installation account ID, a timestamp, a duplicate detection identifier and a review decision. Human reviewers use the examples to improve the local filter and test for false positives. This queue is private. It has no AI assessment, automatic training or account listing. Dismissing a report removes its excerpts. A daily cleanup deletes reports and receipts older than 90 days. Changes to the bundled rules and original fictional test cases may remain in future releases.

**Review contributions** are stored in the review database with account and platform details, the contributor's random account ID and timestamps. The service operator can read them and decides which accounts to list. Each candidate keeps up to 20 observations. Review records currently have no automatic deletion date. Contributions never automatically list an account. A reviewed listing can disclose the numeric account ID, platform, handle at listing, date, reason and summary counts to everyone downloading the list. Entries age out after 180 days. Review records and public listings have separate lifetimes.

**Installation accounts** hold a random account ID, a token hash and a creation time. They currently have no automatic deletion date. The service also accepts an older account report format that this version never sends. Those records hold a platform, account ID, optional handle, report count, dates and status, and also have no automatic deletion date.

**Deletion applies to the active database.** Cloudflare, our hosting provider, keeps recovery copies for up to 30 days, so deleted records can remain recoverable for that long.

## Controls and contact

- Turn off Humanly to stop processing and scheduled downloads. Turning off sharing stops new submissions. Requests already sent cannot be recalled.
- Turn off Shared blocklist, AI analysis and Automatically contribute evidence to prevent routine network requests. A manual connection test still contacts your chosen model. Sending a report or looking up a receipt can still contact our service.
- Uninstall the extension to remove local data. This does not delete server records.
- For a privacy request, deletion request or listing appeal, contact **contact@clawify.dev**. For a manual report, include its receipt from **My reports**. For other requests include the platform and relevant post or account ID where applicable. Never send API keys or bearer tokens. Anonymous accounts can be difficult to identify after uninstallation.

The extension uses storage for local preferences and data, alarms for blocklist refresh, host access to X and Threads for filtering and access to the Humanly host for the requests above. Data use is limited to providing and maintaining these functions.
