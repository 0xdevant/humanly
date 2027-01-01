import { draftFor, feedbackActions, privateRoute } from "./feedback.js";
import { scorePost } from "../../../shared/src/scoring/score.js";
import type { FeedbackDraft } from "../../../shared/src/feedback.js";
import { setLanguage } from "../i18n.js";
import { DEFAULT_SETTINGS, effectiveWeights, type Settings } from "../../../shared/src/settings.js";
import type { Post } from "../../../shared/src/types/post.js";
import { BAND_THRESHOLDS, type Score } from "../../../shared/src/types/score.js";
import { adapterFor } from "./adapters/index.js";
import { detectPageKind, ScoringPipeline, type ScoredPost } from "./pipeline.js";
import { observePage } from "./observer.js";
import { applyDecision, clearDecision, isMounted, syncReportFlag } from "./ui/collapse.js";
import { decide } from "./ui/decide.js";
import { ReferralQueue } from "./referral.js";
import { mergeVerdict, type GradeOutcome } from "../background/grade.js";
import { announce, installHandle, reportScan, resetDiagnostics } from "./diagnostics.js";
import { buildCapture } from "./capture.js";

const state = {
  ready: false,
  analysisNotice: "",
  posts: [] as Post[],
  scores: new Map<string, Score>(),
  threshold: DEFAULT_SETTINGS.threshold,
  flagged: 0,
};

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "capture") {
    sendResponse(buildCapture(state.posts, location.hostname, { limit: message.limit }));
  } else if (message?.type === "get-report") {
    const scores = [...state.scores.values()];
    // Preview slider changes without shipping text or per-post scores into the popup.
    const histogram = Array<number>(101).fill(0);
    for (const { value } of scores) histogram[value]!++;
    sendResponse({
      ready: state.ready,
      analysisNotice: state.analysisNotice,
      histogram,
      postsExtracted: scores.length,
      flagged: state.flagged,
      borderline: scores.filter(s => s.value < state.threshold && s.value >= BAND_THRESHOLDS.uncertain).length,
      templates: scores.filter(s => s.hits.some(h => h.id === "content.template_markers")).length,
      thread: state.posts.some(p => p.parent),
    });
  }
  return false;
});

function sameRequest(result: ScoredPost | undefined, post: Post, score: Score): boolean {
  return !!result && !result.post.restricted && !result.post.parent?.restricted &&
    result.post.authorId === post.authorId && result.post.text === post.text &&
    result.post.parent?.id === post.parent?.id && result.post.parent?.text === post.parent?.text &&
    result.score.value === score.value && JSON.stringify(result.score.hits) === JSON.stringify(score.hits);
}

async function main(): Promise<void> {
  const adapter = adapterFor(location.hostname);
  if (!adapter) return;
  const { platform } = adapter;
  announce(platform);
  installHandle(() => state);

  const readSettings = () => chrome.runtime.sendMessage({ type: "get-settings" }) as Promise<Settings>;
  let settings = await readSettings();
  setLanguage(settings.language, chrome.i18n.getUILanguage());
  state.threshold = settings.threshold;
  const pipeline = new ScoringPipeline({
    web3Mode: settings.web3Mode, weights: effectiveWeights(settings),
  });

  let sharedBlocklist = new Set<string>();
  let listRequest = 0;
  async function refreshList(): Promise<void> {
    const request = ++listRequest;
    sharedBlocklist.clear();
    if (!settings.enabled || !settings.useSharedBlocklist) return;
    const ids = await chrome.runtime.sendMessage({ type: "get-blocklist", platform })
      .catch(() => []);
    if (request !== listRequest || !Array.isArray(ids)) return;
    sharedBlocklist = new Set(ids);
    observer.refresh();
  }

  // Only the current scan owns DOM references. A verdict is associated with
  // the exact text, parent and local evidence submitted, never a recycled row.
  let visible = new Map<string, ScoredPost>();
  let reportable = new Map<Element, { post: Post; localScore?: number }>();
  function draft(anchor: Element): FeedbackDraft | null {
    const row = reportable.get(anchor);
    if (!settings.enabled || !row || !anchor.isConnected || privateRoute()) return null;
    // Recheck the actual node before opening. A virtualized feed can reuse it
    // between the scan and click, or add a restriction marker after loading.
    const now = adapter!.extract(anchor);
    if (!now || now.id !== row.post.id || now.authorId !== row.post.authorId ||
        now.text !== row.post.text || now.restricted) return null;
    if (row.post.parent) {
      const entry = Array.from(reportable).find(([, v]) => v.post.id === row.post.parent!.id);
      if (!entry?.[0].isConnected) return null;
      const parent = adapter!.extract(entry[0]);
      if (!parent || parent.id !== row.post.parent.id || parent.restricted || parent.text !== row.post.parent.text) return null;
    }
    return draftFor(row.post, row.localScore ?? scorePost(row.post,
      { siblings: [], web3Mode: settings.web3Mode }, { weights: effectiveWeights(settings) }).value);
  }
  const feedback = feedbackActions(() => {
    const screen: Element[] = [], rest: Element[] = [];
    for (const anchor of reportable.keys()) {
      const el = anchor.classList.contains("humanly-hidden") ? anchor.previousElementSibling : anchor;
      const rect = el?.getBoundingClientRect();
      (rect && rect.top < innerHeight && rect.bottom > 0 ? screen : rest).push(anchor);
    }
    return [...screen, ...rest].slice(0, 100).map(draft).filter((d): d is FeedbackDraft => !!d);
  });
  const painted = new Map<Element, string>();
  const grades = new Map<string, { request: ScoredPost; score: Score }>();
  let generation = 0;

  const referrals = new ReferralQueue(async (post, score) => {
    if (!settings.llmGrading || !sameRequest(visible.get(post.id), post, score)) return;
    const started = generation;
    const outcome = await chrome.runtime.sendMessage({
      type: "grade", target: settings.analysisTarget,
      request: {
        parentText: post.parent!.text, replyText: post.text, localScore: score.value,
      },
    }) as GradeOutcome;
    if (started !== generation || !settings.llmGrading) return;
    if (!outcome.ok) {
      if (outcome.kind !== "error") {
        referrals.stop();
        state.analysisNotice = "Check your model in settings.";
      }
      return;
    }
    if (!sameRequest(visible.get(post.id), post, score)) return;
    grades.set(post.id, { request: { post, score }, score: mergeVerdict(score, outcome.verdict) });
    observer.refresh();
  });

  const contributions = new ReferralQueue(async (post, score) => {
    if (!settings.contribute || !sameRequest(visible.get(post.id), post, score)) return;
    await chrome.runtime.sendMessage({
      type: "contribute",
      contribution: {
        platform: post.platform, accountId: post.authorId, handle: post.authorHandle,
        replyText: post.text, parentText: post.parent!.text, parentId: post.parent!.id,
        localSignals: score.hits.map(h => h.evidence), localScore: score.value,
      },
    });
  }, {
    // Custom weights alone must never turn style cues into an accusation.
    accept: score => score.band === "farmed" && score.hits.some(h => h.id !== "content.template_markers"),
    concurrency: 1, ratePerMinute: 10,
  });

  function reset(): void {
    generation++;
    referrals.reset();
    contributions.reset();
    pipeline.reset();
    grades.clear();
    visible.clear();
    reportable.clear();
    feedback.clear();
    for (const anchor of painted.keys()) clearDecision(anchor);
    painted.clear();
    state.analysisNotice = "";
    state.posts = [];
    state.scores.clear();
    state.flagged = 0;
    resetDiagnostics();
  }

  function scan(): void {
    if (!settings.enabled || privateRoute()) return;
    const pageKind = detectPageKind(location.href);
    const elements = adapter!.findPostElements(document);
    const pairs: { anchor: Element; post: Post }[] = [];
    for (const el of elements) {
      const post = adapter!.extract(el);
      if (!post) continue;
      // X appends a separate timeline beneath the conversation.
      if (pageKind === "thread" && /^(discover more|more posts|探索更多|發現更多|发现更多)$/i.test(post.section ?? "")) break;
      pairs.push({ anchor: adapter!.anchor(el), post });
    }
    const scored = pipeline.run(pairs.map(p => p.post), pageKind, location.href);
    visible = new Map(scored.map(result => [result.post.id, result]));
    state.posts = scored.map(s => s.post);
    state.scores.clear();
    state.flagged = 0;
    for (const id of grades.keys()) if (!visible.has(id)) grades.delete(id);

    const outcomes = new Map<string, ReturnType<typeof decide>>();
    for (const { post, score } of scored) {
      const grade = grades.get(post.id);
      if (grade && !sameRequest(grade.request, post, score)) grades.delete(post.id);
      const final = grades.get(post.id)?.score ?? score;
      const outcome = decide(post, final, settings, sharedBlocklist);
      outcomes.set(post.id, outcome);
      state.scores.set(post.id, outcome.kind === "none" ? final : outcome.score);
      if (outcome.kind !== "none") state.flagged++;
      if (settings.llmGrading && !grades.has(post.id)) referrals.offer(post, score);
      if (settings.contribute) contributions.offer(post, score);
    }

    reportable = new Map(pairs.map(({ anchor, post }) => {
      const result = visible.get(post.id);
      return [anchor, { post: result?.post ?? post, localScore: result?.score.value }];
    }));
    const current = new Set<Element>();
    for (const { anchor, post } of pairs) {
      // Original posts are reportable too. Do not count them as scored replies.
      const outcome = outcomes.get(post.id) ?? { kind: "none" };
      const score = state.scores.get(post.id);
      const canReport = settings.showReportFlags && !post.restricted &&
        !visible.get(post.id)?.post.parent?.restricted;
      if (!score && !canReport) continue;
      current.add(anchor);
      const key = JSON.stringify([settings.language, post.id, post.authorHandle, outcome.kind, score]);
      if (painted.get(anchor) !== key || !isMounted(anchor, outcome)) {
        applyDecision(anchor, post, outcome);
        if (score) {
          anchor.setAttribute("data-humanly-id", post.id);
          anchor.setAttribute("data-humanly-score", String(score.value));
          anchor.setAttribute("data-humanly-band", score.band);
        }
        painted.set(anchor, key);
      }
      syncReportFlag(anchor, post.id, canReport ? async () => {
        const selected = draft(anchor);
        return selected ? feedback.open(selected) : false;
      } : undefined);
    }
    for (const anchor of painted.keys()) {
      if (current.has(anchor)) continue;
      clearDecision(anchor);
      painted.delete(anchor);
    }

    reportScan({
      platform, elementsMatched: elements.length, postsExtracted: pairs.length,
      scored: scored.length, flagged: state.flagged, pageKind,
    });
  }

  const observer = observePage({ onScan: scan, onNavigate: reset });
  let update = 0;
  async function refreshSettings(): Promise<void> {
    const seq = ++update;
    const next = await readSettings();
    if (!next || seq !== update) return;
    const listChanged = settings.enabled !== next.enabled ||
      settings.useSharedBlocklist !== next.useSharedBlocklist;
    if (!next.enabled) reset();
    if (settings.llmGrading !== next.llmGrading || settings.analysisTarget !== next.analysisTarget) {
      state.analysisNotice = "";
      generation++;
      referrals.reset();
      grades.clear();
    }
    if (settings.contribute !== next.contribute) contributions.reset();
    setLanguage(next.language, chrome.i18n.getUILanguage());
    settings = next;
    state.threshold = next.threshold;
    pipeline.configure({ web3Mode: next.web3Mode, weights: effectiveWeights(next) });
    if (listChanged) void refreshList();
    observer.refresh();
  }
  chrome.runtime.onMessage.addListener(message => {
    if (message?.type !== "preferences-changed") return;
    if (message.settings) void refreshSettings().catch(() => {});
    if (message.list) void refreshList();
  });
  void refreshList();
  state.ready = true;
}

void main().catch(() => console.warn("[humanly] Unable to load settings. Reload this page to retry."));
