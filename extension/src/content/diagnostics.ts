import type { Post } from "../../../shared/src/types/post.js";
import type { Score } from "../../../shared/src/types/score.js";
import { buildCapture, type CaptureFixture, type CaptureOptions } from "./capture.js";

/**
 * Makes the extension's behaviour observable from the page console.
 *
 * Without this there is no way to distinguish "working correctly and finding
 * nothing" from "not running at all" — and on most threads finding nothing is
 * the correct outcome, so the two look identical. That ambiguity cost real
 * debugging time, hence a first-class diagnostic rather than a stray log line.
 *
 * `console.info` deliberately, not `console.debug`: DevTools hides Verbose at
 * its default level, so debug-level startup messages are invisible unless the
 * user already knows to go looking for them.
 */

const TAG = "[humanly]";

export interface ScanReport {
  platform: string;
  elementsMatched: number;
  postsExtracted: number;
  scored: number;
  flagged: number;
  pageKind: string;
}

let lastReport: ScanReport | null = null;

/**
 * Empty scans are normal, and treating them as faults was a mistake.
 *
 * Both platforms render their timeline after the content script starts, and
 * SPA navigation empties the DOM before refilling it, so every page load passes
 * through a state where zero posts match. Warning on the first one filled
 * Chrome's extension-manager error list with "the selectors have probably
 * drifted" on pages where they had not — noise that trains you to ignore the
 * one time it is real.
 *
 * Drift is a *sustained* absence, so the warning waits for one, and fires once.
 */
const EMPTY_SCANS_BEFORE_WARNING = 4;
let consecutiveEmpty = 0;
let warnedAboutEmpty = false;

/** Called on navigation: the next route gets a fresh benefit of the doubt. */
export function resetDiagnostics(): void {
  consecutiveEmpty = 0;
  warnedAboutEmpty = false;
  lastReport = null;
}

export function announce(platform: string): void {
  console.info(
    `${TAG} active on ${platform}. To inspect it, switch the console's JavaScript ` +
      `context (the dropdown next to the filter box) from "top" to "Humanly", then ` +
      `run __humanly.report() for the last scan, __humanly.explain() for every ` +
      `post and score, or __humanly.capture() to save a thread for labelling.`,
  );
}

/**
 * Reports only when the numbers change, so a scrolling feed does not flood the
 * console — but always reports the first scan and any scan that finds nothing,
 * because "found 0 posts" is the single most useful signal when selectors have
 * drifted.
 */
export function reportScan(report: ScanReport): void {
  const changed =
    !lastReport ||
    lastReport.postsExtracted !== report.postsExtracted ||
    lastReport.flagged !== report.flagged;

  lastReport = report;

  if (report.postsExtracted > 0) consecutiveEmpty = 0;
  else if (++consecutiveEmpty === EMPTY_SCANS_BEFORE_WARNING && !warnedAboutEmpty) {
    warnedAboutEmpty = true;
    // Which half broke is the useful part: a container selector that no longer
    // matches is a different fix from one that matches shells we cannot read.
    console.warn(
      report.elementsMatched === 0
        ? `${TAG} no posts found on ${report.platform} after ${consecutiveEmpty} scans. ` +
            `If the page has replies on it, the container selector has drifted — ` +
            `extraction lives in extension/src/content/adapters/.`
        : `${TAG} matched ${report.elementsMatched} elements but extracted 0 posts ` +
            `after ${consecutiveEmpty} scans. The container selector still works; ` +
            `the text/handle/id selectors do not.`,
    );
  }

  if (!changed || report.postsExtracted === 0) return;

  console.info(
    `${TAG} ${report.pageKind}: ${report.postsExtracted} posts scored, ` +
      `${report.flagged} flagged.` +
      (report.flagged === 0 ? " Nothing here scored above the threshold." : ""),
  );
}

/**
 * Exposes an inspection handle for DevTools.
 *
 * Content scripts run in an isolated world, and that world's `window` is *not*
 * the page's — so this handle is invisible from the console's default "top"
 * context and only appears once the context dropdown is switched to the
 * extension. `announce()` says so explicitly, because a handle you are told
 * about and then cannot find reads as the extension being broken.
 */
export function installHandle(
  getState: () => { posts: Post[]; scores: Map<string, Score> },
): void {
  Object.defineProperty(window, "__humanly", {
    configurable: true,
    value: {
      report: () => lastReport,

      /** Every post seen in the last scan, with its score and reasons. */
      explain: () => {
        const { posts, scores } = getState();
        return posts.map((post) => {
          const score = scores.get(post.id);
          return {
            handle: post.authorHandle,
            text: post.text.slice(0, 80),
            score: score?.value ?? null,
            band: score?.band ?? null,
            reasons: score?.hits.map((h) => h.evidence) ?? [],
          };
        });
      },

      /**
       * Saves the current thread as a labelling fixture.
       *
       * Returns the object rather than writing to the clipboard: clipboard
       * access needs a user gesture, and a console call is not one. DevTools'
       * own `copy()` works from any context, so the log below says to use it.
       */
      capture: (options: CaptureOptions = {}): CaptureFixture | undefined => {
        const { posts } = getState();
        const result = buildCapture(posts, location.hostname, options);

        if (!result.ok) {
          console.error(
            result.reason === "no-posts"
              ? `${TAG} nothing extracted yet — scroll the replies into view and try again.`
              : `${TAG} no parent post. Capture needs a thread page, not a feed.`,
          );
          return undefined;
        }

        const replies = result.fixture.threads[0].replies;
        const breakdown = result.sections
          .map((s) => `${s.count} ${s.name}`)
          .join(" · ");

        console.info(
          `${TAG} ${replies.length} replies from ${result.distinctAuthors} accounts.\n` +
            `Sections: ${breakdown}\n\n` +
            `Run copy(__humanly.capture()) to put the JSON on your clipboard, then save\n` +
            `it into spike/fixtures/ and run: npm run label -- spike/fixtures/<file>.json\n\n` +
            `Only the conversation belongs in a fixture. X appends unrelated posts\n` +
            `under "Discover more" — if the sections above show one, cut it with\n` +
            `__humanly.capture({limit: n}). "Probable spam" is X's own verdict on real\n` +
            `replies, so keep it: it is the baseline worth measuring against.`,
        );
        console.table(
          replies.map((r, i) => ({
            "#": i + 1,
            handle: r.handle,
            "X section": r.section ?? "",
            text: r.text.slice(0, 60),
          })),
        );

        return result.fixture;
      },

      version: chrome.runtime.getManifest().version,
    },
  });
}
