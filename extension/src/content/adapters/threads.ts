import type { Post } from "../../../../shared/src/types/post.js";
import { accountId, bodyText, allMatches, type PlatformAdapter } from "./types.js";

const POST = ['[data-pressable-container="true"]', "div[role=article]", "article"];

/**
 * Threads (threads.com, formerly threads.net).
 *
 * Harder to extract than X: there are no stable test ids on post text, so text
 * is recovered by taking the largest text block inside the post container and
 * discarding the author and metadata lines around it. That heuristic is the
 * weakest part of this file and the first thing to check when Threads
 * extraction goes wrong.
 */
export const threadsAdapter: PlatformAdapter = {
  platform: "threads",

  matches(hostname) {
    return /(^|\.)threads\.(com|net)$/.test(hostname.replace(/^www\./, ""));
  },

  findPostElements(root) {
    return allMatches(root, POST).filter(el =>
      !el.parentElement?.closest('[data-pressable-container="true"]'));
  },

  anchor(el) {
    return el;
  },

  extract(el) {
    const handle = extractHandle(el);
    if (!handle) return null;

    const text = extractText(el, handle);
    if (!text) return null;

    const id = extractId(el) ?? `${handle}:${hash(text)}`;
    const time = el.querySelector("time")?.getAttribute("datetime");

    return {
      id,
      platform: "threads",
      authorId: accountId(el.querySelector('a[href^="/@"]'), handle),
      authorHandle: handle,
      restricted: !!el.querySelector('[aria-label*="private" i]'),
      text,
      createdAt: time ? new Date(time) : undefined,
      author: {},
    } satisfies Post;
  },
};

function extractHandle(el: Element): string | null {
  const anchor = el.querySelector('a[href^="/@"]');
  if (!anchor) return null;
  const handle = (anchor.getAttribute("href") ?? "").replace(/^\/@/, "").split(/[/?#]/)[0];
  return handle || null;
}

function extractId(el: Element): string | null {
  const anchor = el.querySelector("time")?.closest('a[href*="/post/"]') ??
    el.querySelector('a[href*="/post/"]');
  if (!anchor) return null;
  const id = (anchor.getAttribute("href") ?? "").split("/post/")[1]?.split(/[/?#]/)[0];
  return id || null;
}

/**
 * The post body, with the chrome around it excluded structurally.
 *
 * Threads puts no test id on post text, so the original version took the
 * longest text block anywhere inside the container. On real captures that block
 * is the container itself, and the extracted "text" came out as
 * `sample_reader 2026-1-1 Thanks, this helped 12 3 4` — handle, date, body,
 * then the like and reply counts.
 *
 * That is not cosmetic. The trailing counts are digits on the end of every
 * single post, and `price_hype_no_referent` gates on the presence of a figure,
 * so the chrome would supply the evidence for a signal about the content. The
 * shared date string does the same to the near-duplicate clustering.
 *
 * The fix is structural rather than a cleanup pass: the header carries the
 * `<time>` element and the action bar carries the icons, so any block
 * containing a `time` or an `svg` is chrome by construction. What is left is
 * the body, and the rule holds regardless of how Threads renames its classes.
 */
function extractText(el: Element, handle: string): string {
  // Use outermost text blocks so multi-span and short replies survive,
  // without repeatedly traversing the entire subtree for every span.
  let longest = "";
  function visit(container: Element): void {
    for (const child of container.children) {
      if (!child.matches("div, span, p")) continue;
      if (child.matches('[role="button"], [role="link"], [data-pressable-container="true"]')) continue;
      if (child.querySelector("time, svg, button, [role=button], [data-pressable-container]")) {
        visit(child);
        continue;
      }
      const text = bodyText(child);
      if (text === handle || text.startsWith("@" + handle) || /^[\d,. ]+$/.test(text)) continue;
      if (text.length > longest.length) longest = text;
    }
  }
  visit(el);
  return longest;
}

/**
 * Synthetic id for posts without a permalink in the DOM. Stable for the same
 * text so a recycled node re-identifies as the same post rather than being
 * scored twice.
 */
function hash(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}
