import type { Post } from "../../../../shared/src/types/post.js";
import { accountId, bodyText, allMatches, cleanText, firstMatch, type PlatformAdapter } from "./types.js";

const POST = ['article[data-testid="tweet"]', "article[role=article]"];
const TEXT = ['[data-testid="tweetText"]'];
const USER = ['[data-testid="User-Name"]'];

/**
 * X / Twitter.
 *
 * Known limitation: the DOM does not expose the numeric account id, only the
 * handle. Handles are recycled, so a handle is not a safe key for anything
 * durable — the blocklist keys on numeric id and treats these as provisional,
 * to be resolved server-side before an account is ever listed. Within a single
 * page view a handle is stable enough to group a reply set, which is all the
 * coordination signal needs.
 */
export const xAdapter: PlatformAdapter = {
  platform: "x",

  matches(hostname) {
    return /(^|\.)(x|twitter)\.com$/.test(hostname.replace(/^www\./, ""));
  },

  findPostElements(root) {
    return allMatches(root, POST).filter(el => !el.parentElement?.closest("article"));
  },

  anchor(el) {
    return el;
  },

  extract(el) {
    // Quoted cards have their own tweetText. Do not attribute it to the
    // poster, including on quotes with no commentary of their own.
    const body = allMatches(el, TEXT).find(n => {
      const card = n.closest('[role="link"]');
      return n.closest("article") === el && (!card || card === el || !el.contains(card));
    });
    const text = body ? bodyText(body) : "";
    // Media-only posts are legitimate and simply not scoreable by text signals.
    if (!text) return null;

    const handle = extractHandle(el);
    if (!handle) return null;

    const id = extractId(el);
    if (!id) return null;

    const time = el.querySelector("time")?.getAttribute("datetime");

    return {
      id,
      platform: "x",
      // Provisional identity — see the note above.
      authorId: accountId(el.querySelector(`[data-testid="User-Name"] a[href="/${handle}"]`), handle),
      authorHandle: handle,
      authorDisplayName: extractDisplayName(el),
      restricted: !!el.querySelector('[data-testid="icon-lock"], [aria-label*="protected" i]'),
      text,
      createdAt: time ? new Date(time) : undefined,
      section: sectionOf(el),
      author: {
        verified: Boolean(
          firstMatch(el, ['[data-testid="icon-verified"]', 'svg[aria-label*="Verified"]']),
        ),
      },
    } satisfies Post;
  },
};

/**
 * The heading of the timeline section this post sits under.
 *
 * X's reply timeline is a flat list of cells, and section headings are cells
 * too — "Probable spam", "Discover more", "Show more replies". So the section a
 * post belongs to is the nearest preceding cell that carries text but no post.
 *
 * The heading text is captured verbatim rather than matched against a known
 * list, which is what keeps this working in any interface language: we do not
 * need to know that "可能是垃圾內容" means probable spam in order to record that
 * X sorted these replies into a section of their own and those into another.
 */
export function sectionOf(el: Element): string | undefined {
  const cell = el.closest('[data-testid="cellInnerDiv"]');
  if (!cell) return undefined;

  for (let node = cell.previousElementSibling; node; node = node.previousElementSibling) {
    if (node.querySelector("article")) return undefined; // a post, not a heading
    const text = cleanText(node.textContent);
    // Headings are short. Anything long is a cell we failed to recognise, and
    // guessing from it would attach a sentence of someone's post as a label.
    if (text && text.length <= 40) return text;
  }
  return undefined;
}

function extractId(el: Element): string | null {
  const timeAnchor = el.querySelector("time")?.closest("a[href*='/status/']");
  const others = [...el.querySelectorAll('a[href*="/status/"]')].map((a) =>
    a.getAttribute("href"),
  );
  return resolvePostId(timeAnchor?.getAttribute("href"), others);
}

/**
 * Post id lives only in the permalink; there is no id attribute to read.
 *
 * The timestamp's anchor is the canonical permalink for *this* post, and it is
 * tried first for a specific reason: when a reply quotes another tweet, the
 * quoted tweet's link often appears earlier in the DOM. Taking the first
 * `/status/` link would then attribute the reply to the quoted post — which
 * both mislabels it and groups unrelated replies together under one parent.
 *
 * Pure and exported so this priority is testable without a DOM.
 */
export function resolvePostId(
  timestampHref: string | null | undefined,
  otherHrefs: readonly (string | null)[] = [],
): string | null {
  return idFromHref(timestampHref) ?? otherHrefs.map(idFromHref).find(Boolean) ?? null;
}

function idFromHref(href: string | null | undefined): string | null {
  const id = (href ?? "").split("/status/")[1]?.split(/[/?#]/)[0];
  return id && /^\d+$/.test(id) ? id : null;
}

function extractHandle(el: Element): string | null {
  const scope = firstMatch(el, USER) ?? el;
  for (const anchor of scope.querySelectorAll('a[href^="/"]')) {
    const segments = (anchor.getAttribute("href") ?? "").split("/").filter(Boolean);
    // A profile link is exactly one segment: /handle. Anything longer is a
    // status, photo or tab link that happens to sit inside the name block.
    if (segments.length === 1 && segments[0] && /^[A-Za-z0-9_]{1,15}$/.test(segments[0])) {
      return segments[0];
    }
  }
  return null;
}

function extractDisplayName(el: Element): string | undefined {
  const scope = firstMatch(el, USER);
  if (!scope) return undefined;
  const name = cleanText(scope.textContent).split("\n")[0];
  return name ? name.split("@")[0]?.trim() || undefined : undefined;
}
