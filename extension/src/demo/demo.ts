import { initAppearance } from "../appearance.js";
import { importThread } from "./import-thread.js";
import { DEFAULT_SETTINGS, effectiveWeights } from "../../../shared/src/settings.js";
import type { Post } from "../../../shared/src/types/post.js";
import { ScoringPipeline } from "../content/pipeline.js";
import { applyDecision } from "../content/ui/collapse.js";
import { decide } from "../content/ui/decide.js";
import { examples } from "./examples.js";

// Only the installed page reads the theme. Sample posts stay in memory.
initAppearance();
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const selector = el<HTMLSelectElement>("case");
const cutoff = el<HTMLInputElement>("cutoff");
const context = el<HTMLInputElement>("context");
const parentText = el<HTMLTextAreaElement>("parentText");
const replyText = el<HTMLTextAreaElement>("replyText");
const capture = el<HTMLTextAreaElement>("capture");
const pipeline = new ScoringPipeline({
  web3Mode: DEFAULT_SETTINGS.web3Mode,
  weights: effectiveWeights(DEFAULT_SETTINGS),
});
let posts: Post[] = [];
let enabled = true;

function article(post: Post, score?: number) {
  const row = document.createElement("article");
  const by = document.createElement("div");
  by.className = "by";
  by.textContent = "@" + post.authorHandle;
  const label = document.createElement("span");
  label.textContent = score === undefined ? "Original post" : score + "/100";
  by.append(label);
  const body = document.createElement("p");
  body.dir = "auto";
  body.textContent = post.text;
  row.append(by, body);
  return row;
}

function render() {
  const settings = { ...DEFAULT_SETTINGS, enabled, threshold: cutoff.valueAsNumber };
  el("value").textContent = settings.threshold + "/100";
  el("before").setAttribute("aria-pressed", String(!enabled));
  el("after").setAttribute("aria-pressed", String(enabled));
  const thread = el("thread");
  thread.replaceChildren(article(posts[0]!));
  const result = context.checked ? pipeline.run(posts, "thread") : pipeline.run(posts.slice(1), "feed");
  let count = 0;
  for (const { post, score } of result) {
    const row = article(post, score.value);
    thread.append(row);
    const outcome = decide(post, score, settings);
    if (outcome.kind === "collapse") count++;
    applyDecision(row, post, outcome);
  }
  el("stats").textContent = enabled ? count + " of " + result.length + " flagged" : result.length + " replies";
}

function apply() {
  const sample = examples[selector.selectedIndex]!;
  const replies = replyText.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 12);
  posts = [parentText.value.trim(), ...replies].map((text, i) => {
    const name = i === 0 ? "Jules" : sample.rows[i - 1]?.[0] ?? "reader" + i;
    return { text, id: String(i), platform: "x", author: {}, authorId: name, authorHandle: name };
  });
  render();
}

function reset() {
  if (selector.selectedIndex >= examples.length) selector.selectedIndex = 0;
  while (selector.options.length > examples.length) selector.remove(examples.length);
  capture.value = el("error").textContent = "";
  el("editor").hidden = false;
  el("reset").textContent = "Reset example";
  const sample = examples[selector.selectedIndex]!;
  el("note").textContent = sample.note;
  parentText.value = sample.parent;
  replyText.value = sample.rows.map(([, text]) => text).join("\n");
  context.checked = enabled = true;
  cutoff.value = String(DEFAULT_SETTINGS.threshold);
  apply();
}

for (const example of examples) selector.add(new Option(example.label));
selector.selectedIndex = location.hash === "#echo" ? 1 :
  location.hash === "#greetings" ? examples.findIndex(e => e.label === "Holiday greetings") : 0;
el("load").onclick = () => {
  try {
    posts = importThread(capture.value);
  } catch (error) {
    el("error").textContent = error instanceof Error ? error.message : "Invalid copy";
    return;
  }
  if (selector.options.length === examples.length) selector.add(new Option("Copied thread"));
  selector.selectedIndex = examples.length;
  el("note").textContent = "Names are replaced with aliases. Post text may still identify people. Scores use default local rules. Choose a sample to clear this thread.";
  capture.value = el("error").textContent = "";
  el<HTMLDetailsElement>("import").open = false;
  el("editor").hidden = true;
  el("reset").textContent = "Clear copied thread";
  context.checked = enabled = true;
  cutoff.value = String(DEFAULT_SETTINGS.threshold);
  render();
};
selector.onchange = reset;
cutoff.oninput = context.onchange = render;
el("before").onclick = () => { enabled = false; render(); };
el("after").onclick = () => { enabled = true; render(); };
el("apply").onclick = apply;
el("reset").onclick = reset;
reset();
