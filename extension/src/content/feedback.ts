import type { Post } from "../../../shared/src/types/post.js";
import { excerpt, type FeedbackDraft } from "../../../shared/src/feedback.js";
import { t } from "../i18n.js";

export function privateRoute(): boolean {
  return /^\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?(?:i\/)?(?:messages|chat|direct|inbox)(?:\/|$)/i.test(location.pathname);
}

export function draftFor(post: Post, localScore: number): FeedbackDraft | null {
  if (post.restricted || post.parent?.restricted || !post.text.trim()) return null;
  return {
    platform: post.platform, localScore, text: excerpt(post.text),
    ...(post.parent?.text ? { parentText: excerpt(post.parent.text) } : {}),
  };
}

// A short-lived, single-use handoff from the original tab to the extension
// window. No text, handles, post IDs or credentials in URLs or browser storage.
export function feedbackActions(list: () => FeedbackDraft[]) {
  const pending = new Map<string, { url: string; draft: FeedbackDraft }>();
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.url?.split("#")[0] !== chrome.runtime.getURL("popup.html")) return;
    if (message?.type === "feedback-picker") respond(privateRoute() ? [] : list());
    if (message?.type === "take-feedback") {
      const item = pending.get(message.nonce);
      pending.delete(message.nonce);
      respond(!privateRoute() && item?.url === location.href ? item.draft : null);
    }
  });
  return {
    clear: () => pending.clear(),
    async open(draft: FeedbackDraft) {
      if (privateRoute()) return false;
      const nonce = crypto.randomUUID();
      pending.set(nonce, { url: location.href, draft });
      window.setTimeout(() => pending.delete(nonce), 30_000);
      return chrome.runtime.sendMessage({ type: "open-feedback", nonce }).catch(() => false);
    },
  };
}

export function reportButton(open: () => Promise<boolean>): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "humanly-report";
  button.title = t("Report to Humanly");
  button.setAttribute("aria-label", button.title);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", "M4 17V3c4-3 7 3 12 0v9c-5 3-8-3-12 0");
  svg.append(path);
  button.append(svg);
  button.addEventListener("click", async event => {
    event.preventDefault();
    event.stopPropagation();
    if (!event.isTrusted || button.disabled) return;
    button.disabled = true;
    try {
      if (!await open()) {
        button.title = t("Open the extension to report a post.");
        button.setAttribute("aria-label", button.title);
      }
    } finally { button.disabled = false; }
  });
  return button;
}
