import { sendFeedback, feedbackHistory } from "./feedback.js";
import { getSettings, migrateSettings, restrictStorage } from "../storage.js";
import { BAND_THRESHOLDS } from "../../../shared/src/types/score.js";
import { loadBlocklist, syncBlocklist } from "./blocklist.js";
import { routeGrade } from "./analysis.js";
import { contributeEvidence } from "./contribute.js";

// Content scripts receive only validated public preferences. In particular they
// cannot read provider credentials, account tokens or storage change payloads.
void restrictStorage().catch(() => console.warn("[humanly] Couldn’t restrict storage access."));

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || (!changes.settings && !changes.blocklist)) return;
  const url = chrome.runtime.getManifest().content_scripts!.flatMap(script => script.matches ?? []);
  void chrome.tabs.query({ url }).then(tabs => {
    for (const tab of tabs) {
      if (tab.id === undefined) continue;
      void chrome.tabs.sendMessage(tab.id, {
        type: "preferences-changed", settings: !!changes.settings, list: !!changes.blocklist,
      }).catch(() => {}); // tab may be navigating or not yet injected
    }
  });
});

const BLOCKLIST_ALARM = "blocklist-sync";
/** Credential-free and cheap. Hourly is plenty for an append-mostly list. */
const BLOCKLIST_PERIOD_MINUTES = 60;

async function initialize(): Promise<void> {
  await migrateSettings().catch(() => console.warn("[humanly] settings migration will retry on startup"));
  if (await chrome.alarms.get(BLOCKLIST_ALARM)) return;
  await chrome.alarms.create(BLOCKLIST_ALARM, {
    periodInMinutes: BLOCKLIST_PERIOD_MINUTES,
    delayInMinutes: 1,
  });
}

chrome.runtime.onInstalled.addListener(initialize);
chrome.runtime.onStartup.addListener(initialize);

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== BLOCKLIST_ALARM) return;
  const settings = await getSettings();
  if (!settings.enabled || !settings.useSharedBlocklist) return;

  const result = await syncBlocklist();
  if (!result.ok) {
    // Non-fatal by design: the existing list keeps working. Logged rather than
    // thrown so a failing endpoint cannot take down the alarm schedule.
    console.debug("[humanly] blocklist sync failed:", result.error);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // The site can only request a local preview. Only the trusted extension
  // popup, with an explicit confirmation, may submit text or read receipts.
  if (message?.type === "open-feedback") {
    if (!sender.tab?.id || sender.frameId !== 0 || !sender.url?.startsWith("https://") ||
        typeof message.nonce !== "string" || !/^[a-f0-9-]{36}$/.test(message.nonce)) return false;
    const path = "popup.html#report/" + sender.tab.id + "/" + message.nonce;
    chrome.windows.create({ url: chrome.runtime.getURL(path), type: "popup", width: 412, height: 672 })
      .then(() => sendResponse(true)).catch(() => sendResponse(false));
    return true;
  }
  if (message?.type === "submit-feedback" || message?.type === "feedback-history") {
    if (sender.id !== chrome.runtime.id || sender.url?.split("#")[0] !== chrome.runtime.getURL("popup.html")) {
      sendResponse({ ok: false, error: "invalid" });
      return false;
    }
    const result = message.type === "submit-feedback" ? sendFeedback(message.example) : feedbackHistory();
    result.then(sendResponse).catch(() => sendResponse({ ok: false, error: "unavailable" }));
    return true;
  }
  if (message?.type === "get-settings") {
    getSettings().then(sendResponse).catch(() => sendResponse(null));
    return true;
  }

  if (message?.type === "get-blocklist") {
    loadBlocklist()
      .then(({ entries }) => sendResponse(Object.values(entries)
        .filter(entry => entry.platform === message.platform && /^\d+$/.test(entry.accountId))
        .map(entry => entry.accountId)))
      .catch(() => sendResponse([]));
    return true;
  }

  if (message?.type === "contribute") {
    // Gated here for the same reason grading is: page context must not be able
    // to make this browser accuse an account the user never saw.
    getSettings()
      .then((settings) =>
        settings.enabled && settings.contribute &&
        message.contribution?.localScore >= BAND_THRESHOLDS.farmed
          ? contributeEvidence(message.contribution)
          : Promise.resolve({ ok: false, kind: "auth" } as const),
      )
      .then(sendResponse)
      .catch(() => sendResponse({ ok: false, kind: "error" }));
    return true;
  }

  if (message?.type === "grade") {
    routeGrade(message.target, message.request)
      .then(sendResponse)
      .catch(() => sendResponse({ ok: false, kind: "error" }));
    return true;
  }

  return false;
});
