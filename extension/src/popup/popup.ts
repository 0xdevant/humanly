import { API_ORIGIN } from "../config.js";
import { initAppearance } from "../appearance.js";
import { initFeedback } from "./feedback.js";
import { pageLanguage, t } from "../i18n.js";
import { getSettings, onSettingsChanged, patchSettings } from "../storage.js";
import { DEFAULT_SETTINGS, type Settings, type Action } from "../../../shared/src/settings.js";

const translatePage = pageLanguage();
const input = (id: string) => document.getElementById(id) as HTMLInputElement;
const threshold = input("threshold");
const capture = document.getElementById("capture") as HTMLButtonElement;
const samples = document.getElementById("samples")!;
const resetThreshold = document.getElementById("resetThreshold")!;
let histogram: number[] = [];
const saved = document.getElementById("saved")!;
const switches = ["enabled", "web3Mode", "templateMode"] as const;
const radios = document.querySelectorAll<HTMLInputElement>('input[name="action"]');
let settings = DEFAULT_SETTINGS;
let savedTimer: number | undefined;
let refreshTimer: number | undefined;

function say(text: string, error = false): void {
  saved.dataset.message = text;
  saved.textContent = t(text);
  saved.dataset.error = String(error);
  clearTimeout(savedTimer);
  savedTimer = window.setTimeout(() => saved.textContent = "", error ? 5000 : 1800);
}

function showThreshold(): void {
  const value = Number(threshold.value);
  threshold.style.setProperty("--progress", threshold.value + "%");
  document.getElementById("thresholdOut")!.textContent = threshold.value;
  resetThreshold.hidden = value === DEFAULT_SETTINGS.threshold;
  const total = histogram.reduce((a, b) => a + b, 0);
  const matches = histogram.slice(value).reduce((a, b) => a + b, 0);
  const hint = document.getElementById("thresholdHint")!;
  const preview = total && settings.enabled && settings.action !== "off" && value !== settings.threshold;
  hint.textContent = preview ? t("Would flag {0} on this tab", matches + " / " + total) : t(
    value === 0 ? "All posts qualify, including those with no evidence." :
    value < DEFAULT_SETTINGS.threshold ? "Lower scores include more ordinary posts." :
    value === DEFAULT_SETTINGS.threshold ? "Default. Raise the threshold to flag fewer posts." :
    "Only posts at or above this score qualify.");
}

interface Report {
  ready: boolean;
  analysisNotice: string;
  histogram: number[];
  postsExtracted: number;
  flagged: number;
  templates: number;
  borderline: number;
  thread: boolean;
}

async function refreshStatus(): Promise<void> {
  if (location.hash.startsWith("#report/")) return;
  const set = (state: string, text: string) => {
    document.getElementById("statusDot")!.dataset.state = state;
    samples.hidden = state === "active";
    if (state !== "active") capture.disabled = true;
    capture.hidden = capture.disabled;
    if (state !== "active") histogram = [];
    document.getElementById("statusText")!.textContent = t(text);
  };
  if (!settings.enabled) return set("off", "Filtering is paused.");
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return set("idle", "No active tab.");
  try {
    const report = await chrome.tabs.sendMessage(tab.id, { type: "get-report" }) as Report;
    if (!settings.enabled) return;
    if (!report?.ready) return set("idle", "Starting up…");
    capture.disabled = !report.thread;
    if (!report.postsExtracted) return set("idle", "Waiting for posts on this page.");
    histogram = report.histogram ?? [];
    const parts = [t("{0} scored", report.postsExtracted)];
    if (settings.action !== "off") parts.push(t(settings.action === "collapse" ? "{0} collapsed" : "{0} badged", report.flagged));
    if (report.templates) parts.push(t("{0} with cues", report.templates));
    else if (report.borderline) parts.push(t("{0} borderline", report.borderline));
    if (report.analysisNotice) parts.push(t(report.analysisNotice) + " " + t("Using local scores."));
    set("active", parts.join(" · "));
  } catch {
    set("idle", /^https:\/\/(?:www\.)?(?:x\.com|twitter\.com|threads\.(?:com|net))\//.test(tab.url ?? "")
      ? "Reload this tab to start filtering."
      : "Open X or Threads to see this tab’s results.");
  }
}

function render(next: Settings): void {
  const languageChanged = settings.language !== next.language;
  settings = next;
  translatePage(next.language);
  document.getElementById("reportHost")!.textContent = t("Send to reviewers at {0}", new URL(API_ORIGIN).host);
  if (languageChanged && saved.textContent && saved.dataset.message) {
    saved.textContent = t(saved.dataset.message);
  }
  for (const key of switches) input(key).checked = next[key];
  for (const radio of radios) radio.checked = radio.value === next.action;
  threshold.value = String(next.threshold);
  showThreshold();
  document.getElementById("power")!.textContent = t(next.enabled ? "On" : "Off");
  document.getElementById("modelState")!.textContent = t(next.llmGrading ? "On" : "Off");
  const services = [next.llmGrading && t("your AI model"),
    next.contribute && t("review contributions")].filter(Boolean);
  document.getElementById("privacy")!.textContent = !next.enabled ? t("No posts are being processed.") :
    services.length ? t("Sending eligible replies for {0}.", services.join(" + ")) : t("Posts stay local unless you report one.");
  clearTimeout(refreshTimer);
  if (languageChanged) void refreshStatus();
  else refreshTimer = window.setTimeout(() => void refreshStatus(), 240);
}

async function commit(patch: Partial<Settings>): Promise<void> {
  try {
    render(await patchSettings(patch));
    say("Saved");
  } catch {
    render(settings);
    say("Couldn’t save. Try again.", true);
  }
}

for (const key of switches) {
  input(key).addEventListener("change", () => void commit({ [key]: input(key).checked }));
}
resetThreshold.addEventListener("click", () => {
  threshold.focus();
  void commit({ threshold: DEFAULT_SETTINGS.threshold });
});
threshold.addEventListener("input", showThreshold);
threshold.addEventListener("change", () => void commit({ threshold: Number(threshold.value) }));
for (const radio of radios) {
  radio.addEventListener("change", () => void commit({ action: radio.value as Action }));
}
document.getElementById("options")!.addEventListener("click", () => chrome.runtime.openOptionsPage());

document.getElementById("openModel")!.addEventListener("click", () => {
  void chrome.tabs.create({ url: chrome.runtime.getURL("options.html#analysis") });
});

capture.addEventListener("click", async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return say("No active tab.", true);
    const result = await chrome.tabs.sendMessage(tab.id, { type: "capture" });
    if (!result?.ok) return say("Open a thread with visible replies.", true);
    await navigator.clipboard.writeText(JSON.stringify(result.fixture, null, 2));
    say("Copied the thread to your clipboard.");
  } catch {
    say("Couldn’t copy this thread. Reload the tab and try again.", true);
  }
});

initAppearance(() => say("Couldn’t save. Try again.", true));
onSettingsChanged(render);
void getSettings().then(settings => {
  render(settings);
  const direct = location.hash.match(/^#report\/(\d+)\/([a-f0-9-]{36})$/);
  initFeedback({
    async drafts() {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      return tab?.id ? chrome.tabs.sendMessage(tab.id, { type: "feedback-picker" }) : [];
    },
    history: () => chrome.runtime.sendMessage({ type: "feedback-history" }),
    send: example => chrome.runtime.sendMessage({ type: "submit-feedback", example }),
    handoff: direct ? () => chrome.tabs.sendMessage(Number(direct[1]),
      { type: "take-feedback", nonce: direct[2] }) : undefined,
  });
}).catch(() => say("Couldn’t load settings. Reopen Humanly.", true));
window.setInterval(() => void refreshStatus(), 1800);
