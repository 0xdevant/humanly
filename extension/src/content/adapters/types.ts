import type { Post } from "../../../../shared/src/types/post.js";

/**
 * One adapter per platform. Everything downstream sees only `Post`, so adding
 * Reddit or Bluesky later is a new file implementing this and nothing else.
 *
 * Adapters are the only place platform DOM knowledge is allowed to live.
 * Both platforms reship markup regularly, so when extraction breaks the fix is
 * confined to one file — that containment is the point of the interface.
 */
export interface PlatformAdapter {
  readonly platform: Post["platform"];

  /** True when this adapter handles the current page. */
  matches(hostname: string): boolean;

  /** Every post element currently in the DOM, in document order. */
  findPostElements(root: ParentNode): Element[];

  /** Null when the element isn't a usable post (ad, placeholder, mid-render). */
  extract(el: Element): Post | null;

  /**
   * Where UI attaches for a post. Usually the post element itself, but a
   * platform may need the bar mounted on a specific inner container to avoid
   * fighting the site's own layout.
   */
  anchor(el: Element): Element;
}

// Use the post's own timestamp as an inline position. Keep the button
// outside links, quoted cards and the post body. Fall back to a sibling
// when the platform omits its header or makes it interactive.
export function reportPosition(post: Element): Element | null {
  const time = post.querySelector("time");
  const target = time?.closest("a") ?? time;
  const row = target?.parentElement;
  if (!target || !row || row === post || !post.contains(row)) return null;
  const nested = row.closest('a, button, [role="link"], [role="button"], [data-testid="tweetText"], article, [role="article"], [data-pressable-container="true"]');
  return nested && nested !== post && post.contains(nested) ? null : target;
}

/** Text with whitespace collapsed — every adapter needs this. */
export function cleanText(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

/**
 * Tries selectors in order and returns the first that matches anything.
 *
 * Platform markup changes; keeping a short fallback chain per element means a
 * single selector change degrades extraction rather than breaking it outright.
 */
export function firstMatch(root: ParentNode, selectors: string[]): Element | null {
  for (const selector of selectors) {
    const found = root.querySelector(selector);
    if (found) return found;
  }
  return null;
}

export function allMatches(root: ParentNode, selectors: string[]): Element[] {
  for (const selector of selectors) {
    const found = root.querySelectorAll(selector);
    if (found.length) return [...found];
  }
  return [];
}


// Read the same body before and after collapsing. innerText depends on
// visibility and forces layout. Preserve line breaks and X's emoji images.
export function bodyText(node: Element): string {
  function read(n: Node): string {
    if (n.nodeType === Node.TEXT_NODE) return n.nodeValue ?? "";
    if (!(n instanceof Element)) return "";
    if (n.tagName === "BR") return "\n";
    if (n.tagName === "IMG") return n.getAttribute("alt") ?? "";
    if (n !== node && n.matches('article,[data-testid="tweetText"],[data-pressable-container]')) return "";
    if (n.matches("script,style,button,[aria-hidden=true],.humanly-bar,.humanly-mark")) return "";
    const text = [...n.childNodes].map(read).join("");
    return n.tagName === "DIV" || n.tagName === "P" ? text + "\n" : text;
  }
  return read(node).replace(/[ \t\u00a0]+/g, " ").replace(/ *\n+ */g, "\n").trim();
}

export function accountId(profile: Element | null, handle: string): string {
  const id = profile?.getAttribute("data-user-id");
  return id && /^\d{1,24}$/.test(id) ? id : "h:" + handle.toLowerCase();
}
