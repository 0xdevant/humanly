import { PATTERN_VERSION } from "../../../shared/src/scoring/patterns.js";
import { MAX_EXCERPT, parseFeedback, reasons, type Feedback, type FeedbackDraft, type FeedbackStatus } from "../../../shared/src/feedback.js";
import { t } from "../i18n.js";
import type { FeedbackResult } from "../background/feedback.js";

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const review = el("review");
const list = el("reviewList");
const form = el<HTMLFormElement>("reportForm");
const cancel = el<HTMLButtonElement>("cancelReport");
const send = el<HTMLButtonElement>("sendReport");
const context = el<HTMLInputElement>("includeParent");
const text = el<HTMLTextAreaElement>("reportText");
const parent = el<HTMLTextAreaElement>("reportParent");
const reason = el<HTMLSelectElement>("reportReason");
const result = el("reportResult");
export interface FeedbackSource {
  drafts(): Promise<FeedbackDraft[]>;
  history(): Promise<{ reports: {
    platform: string; receipt: string; status: FeedbackStatus; label: string; createdAt: string;
  }[] }>;
  send(example: Feedback): Promise<FeedbackResult>;
  handoff?: () => Promise<FeedbackDraft | null>;
  confirmation?: string;
}
let source: FeedbackSource;
let generation = 0;
let selected: FeedbackDraft | undefined;
let returnTo: HTMLElement;
let sending = false;

function platform(name: string) {
  return name === "x" ? "X" : "Threads";
}

function message(value: string, error = false) {
  result.textContent = value;
  result.dataset.error = String(error);
  if (value) result.scrollIntoView({ block: "nearest" });
}

function reset() {
  generation++;
  selected = undefined;
  list.replaceChildren();
  form.hidden = true;
  form.reset();
  text.value = parent.value = "";
  parent.hidden = parent.disabled = true;
  message("");
}

function screen(title: string, hint = "") {
  reset();
  el("controls").hidden = true;
  review.hidden = false;
  review.scrollTop = 0;
  cancel.textContent = t("Cancel");
  el("reviewHint").textContent = hint;
  el("reviewTitle").textContent = t(title);
  el("reviewTitle").focus();
  return generation;
}

function close() {
  if (sending) return;
  reset();
  if (source.handoff) return window.close();
  review.hidden = true;
  el("controls").hidden = false;
  returnTo.focus();
}

function details(d: FeedbackDraft) {
  return platform(d.platform) + " · " + t("Local score") + " " + d.localScore + "/100";
}

function preview(draft: FeedbackDraft) {
  screen("Report a post", details(draft) + " · " + t("Rules") + " v" + PATTERN_VERSION);
  selected = draft;
  text.value = draft.text;
  parent.value = draft.parentText ?? "";
  el("parentOption").hidden = !draft.parentText;
  context.checked = false;
  reason.replaceChildren(...Object.entries(reasons).map(([key, name]) => new Option(t(name), key)));
  form.hidden = false;
}

async function choosePost() {
  returnTo = el("reportPost");
  const seq = screen("Report a post", t("Loading…"));
  const drafts = await source.drafts().catch(() => []);
  if (seq !== generation) return;
  el("reviewHint").textContent = drafts?.length ? t("Choose a post to preview. Nothing is sent yet.") : "";
  if (!drafts?.length) return message(t("Open a public post on X or Threads with filtering on."));
  for (const draft of drafts) {
    const button = document.createElement("button");
    button.type = "button";
    const body = document.createElement("span");
    body.dir = "auto";
    body.textContent = draft.text;
    const info = document.createElement("small");
    info.textContent = details(draft);
    button.append(body, info);
    button.onclick = () => preview(draft);
    list.append(button);
  }
}

const states: Record<FeedbackStatus, string> = {
  pending: "Awaiting review", slop: "Reviewed as slop", useful: "Reviewed as useful", dismissed: "Dismissed",
};

async function historyView() {
  returnTo = el("myReports");
  const seq = screen("My reports", t("Latest 20 reports from this installation."));
  cancel.textContent = t("Done");
  message(t("Loading…"));
  const data = await source.history().catch(() => null);
  if (seq !== generation) return;
  if (!Array.isArray(data?.reports)) return message(t("Couldn’t load reports."), true);
  message(data.reports.length ? "" : t("No reports yet."));
  for (const report of data.reports.slice(0, 20)) {
    if (!report || !Object.hasOwn(states, report.status)) continue;
    const row = document.createElement("article");
    const info = document.createElement("small");
    row.textContent = t(states[report.status]);
    info.textContent = [platform(report.platform), t(report.label === "slop" ? "Looks like slop" : "Useful"),
      new Date(report.createdAt).toLocaleDateString(), "#" + report.receipt].join(" · ");
    row.append(info);
    list.append(row);
  }
}

async function submit(event: SubmitEvent) {
  event.preventDefault();
  if (!event.isTrusted || !selected || sending) return;
  const example = parseFeedback({
    platform: selected.platform, localScore: selected.localScore,
    label: new FormData(form).get("feedbackLabel"), reason: reason.value,
    text: text.value.trim(), patternVersion: PATTERN_VERSION,
    ...(context.checked ? { parentText: parent.value.trim() } : {}),
  });
  if (!example) return message(t("Check your excerpts and try again."), true);
  sending = cancel.disabled = send.disabled = form.inert = true;
  message(t("Sending…"));
  const response = await source.send(example).catch(() => null);
  sending = cancel.disabled = send.disabled = form.inert = false;
  if (response?.ok) {
    screen("My reports");
    cancel.textContent = t("Done");
    message(source.confirmation ?? t(response.duplicate ? "Already received." : "Thanks. Queued for human review.") + " #" + response.receipt);
    cancel.focus();
  } else {
    message(t(response?.error === "busy" ? "Too many reports. Try again later." :
      response?.error === "invalid" ? "Check your excerpts and try again." :
      "Delivery unconfirmed. Retry when connected."), true);
  }
}

export function initFeedback(transport: FeedbackSource) {
  source = transport;
  el("reportPost").onclick = choosePost;
  el("myReports").onclick = historyView;
  cancel.onclick = close;
  text.maxLength = parent.maxLength = MAX_EXCERPT;
  context.onchange = () => {
    parent.hidden = parent.disabled = !context.checked;
    if (context.checked) parent.focus();
  };
  form.onsubmit = submit;
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !review.hidden) close();
  });
  if (source.handoff) {
    document.body.classList.add("detached");
    const seq = screen("Report a post", t("Loading…"));
    void source.handoff()
      .catch(() => null).then(draft => {
        if (seq !== generation) return;
        if (draft) preview(draft);
        else screen("Report a post", t("This preview expired. Open the post again."));
      });
  }
}
