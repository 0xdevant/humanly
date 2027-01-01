import type { Language } from "../../shared/src/settings.js";
import { messages } from "./messages.js";

const translations = ["zh-Hant", "zh-Hans", "es", "ja"];
let locale = "en";
export function setLanguage(language: Language, browser = navigator.language): string {
  const preferred = browser.toLowerCase();
  locale = language !== "auto" ? language :
    /^(zh|yue)(-|$)/.test(preferred) ? (/hant|hk|tw|mo|yue/.test(preferred) ? "zh-Hant" : "zh-Hans") :
    preferred.startsWith("es") ? "es" : preferred.startsWith("ja") ? "ja" : "en";
  return locale;
}

export function t(source: string, value?: string | number): string {
  const translated = Object.hasOwn(messages, source) ? messages[source]?.[translations.indexOf(locale)] ?? source : source;
  return value === undefined ? translated : translated.replace("{0}", () => String(value));
}

// Keep original text for language changes. Never translate user-entered data.
export function pageLanguage() {
  const nodes: Array<() => void> = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const original = node.textContent!;
    const source = original.trim();
    if (!Object.hasOwn(messages, source)) continue;
    nodes.push(() => { node!.textContent = original.replace(source, () => t(source)); });
  }
  for (const attr of ["aria-label", "placeholder", "title"]) {
    for (const el of document.querySelectorAll("[" + attr + "]")) {
      const source = el.getAttribute(attr)!;
      if (Object.hasOwn(messages, source)) nodes.push(() => el.setAttribute(attr, t(source)));
    }
  }
  return (language: Language) => {
    const next = setLanguage(language, chrome.i18n.getUILanguage());
    document.documentElement.lang = next;
    for (const update of nodes) update();
    return next;
  };
}

export function signalName(id: string): string {
  return t((id.split(".").pop() ?? id).replaceAll("_", " "));
}

export function translateReason(reason: string, id = ""): string {
  if (locale === "en" || id.startsWith("judge.")) return reason;
  if (reason.startsWith("Template cues · ")) return t("Template cues") + " · " +
    reason.slice("Template cues · ".length).split(", ").map(label => t(label)).join(", ");
  if (reason.startsWith("you muted ")) return t("you muted {0}", t(reason.slice(10)));
  if (id === "coordination.reply_swarm") {
    return t("{0} accounts posted near-identical replies under this post", reason.split(" ")[0]);
  }
  if (Object.hasOwn(messages, reason)) return t(reason);
  if (id && id !== "user.muted" && id !== "shared.listed") {
    const label = signalName(id);
    const details = reason.match(/\(([^)]+)\)/)?.[1] ?? reason.match(/\$[\w]+/)?.[0];
    return details ? label + " · " + details : label + " · " + reason;
  }
  return reason;
}

export function examplePost(): string {
  switch (locale) {
    case "zh-Hant": return "沒有人告訴你的真相，請再讀一遍這段文字，記得點讚收藏。";
    case "zh-Hans": return "没有人告诉你的真相，请再读一遍这段文字，记得点赞收藏。";
    case "ja": return "誰も教えてくれない真実。もう一度読んでください。保存して見返してください。";
    case "es": return "Nadie está hablando de esto. Léelo otra vez. Guarda este hilo.";
    default: return "Nobody is talking about this. Here’s the kicker. Read that again. Bookmark this thread.";
  }
}
