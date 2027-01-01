import { API_ORIGIN } from "../config.js";
import { initAppearance } from "../appearance.js";
import { pageLanguage, t, translateReason, signalName, examplePost } from "../i18n.js";
import { renderAnalysis, resetSettings } from "./analysis.js";
import { getSettings, onSettingsChanged, patchSettings } from "../storage.js";
import { DEFAULT_SETTINGS, effectiveWeights, type Settings, type Action } from "../../../shared/src/settings.js";
import { SIGNALS } from "../../../shared/src/scoring/registry.js";

import { scorePost } from "../../../shared/src/scoring/score.js";
import { PATTERN_COUNT, PHRASE_GROUPS, REPLY_STRUCTURES, STRUCTURES, TRANSLATED_GROUPS } from "../../../shared/src/scoring/patterns.js";

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing element #${id}`);
  return el as T;
};

const translatePage = pageLanguage();
const language = $<HTMLSelectElement>("language");
language.addEventListener("change", () => void commit({ language: language.value as Settings["language"] }));
const els = {
  enabled: $<HTMLInputElement>("enabled"),
  threshold: $<HTMLInputElement>("threshold"),
  thresholdOut: $<HTMLOutputElement>("thresholdOut"),
  templateMode: $<HTMLInputElement>("templateMode"),
  sample: $<HTMLTextAreaElement>("sample"),
  web3Mode: $<HTMLInputElement>("web3Mode"),
  llmGrading: $<HTMLInputElement>("llmGrading"),
  showReportFlags: $<HTMLInputElement>("showReportFlags"),
  contribute: $<HTMLInputElement>("contribute"),
  useSharedBlocklist: $<HTMLInputElement>("useSharedBlocklist"),
  weights: $<HTMLDivElement>("weights"),
  weightsSection: $<HTMLElement>("weightsSection"),
  muteInput: $<HTMLInputElement>("muteInput"),
  muteError: $<HTMLParagraphElement>("muteError"),
  muteAdd: $<HTMLButtonElement>("muteAdd"),
  muteList: $<HTMLUListElement>("muteList"),
  status: $<HTMLSpanElement>("status"),
  reset: $<HTMLButtonElement>("reset"),
};

let settings: Settings = { ...DEFAULT_SETTINGS };
let statusTimer: number | undefined;

async function commit(patch: Partial<Settings>): Promise<void> {
  try {
    settings = await patchSettings(patch);
    render();
    flash("Saved");
  } catch {
    render();
    flash("Couldn’t save settings. Try again.", true);
  }
}

function flash(message: string, error = false): void {
  els.status.textContent = t(message);
  els.status.dataset.error = String(error);
  clearTimeout(statusTimer);
  if (!error) statusTimer = window.setTimeout(() => (els.status.textContent = ""), 1600);
}

function render(): void {
  translatePage(settings.language);
  $("communityHost").textContent = t("The maintainer reviews reports and manages the shared list at {0}.", new URL(API_ORIGIN).host);
  document.title = "Humanly · " + t("Settings");
  language.value = settings.language;
  renderLibrary();
  $("patternCount").textContent = " · " + t("{0} rules", PATTERN_COUNT);
  els.threshold.style.setProperty("--progress", settings.threshold + "%");
  els.enabled.checked = settings.enabled;
  $("power").textContent = t(settings.enabled ? "On" : "Off");
  els.templateMode.checked = settings.templateMode;
  els.threshold.value = String(settings.threshold);
  els.thresholdOut.value = String(settings.threshold);
  els.web3Mode.checked = settings.web3Mode;
  void renderAnalysis(settings);
  els.showReportFlags.checked = settings.showReportFlags;
  els.contribute.checked = settings.contribute;
  els.useSharedBlocklist.checked = settings.useSharedBlocklist;

  for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="action"]')) {
    radio.checked = radio.value === settings.action;
  }

  renderWeights();
  preview();
  renderMutes();
  els.muteError.textContent = t(muteError);
}

function renderWeights(): void {
  // The registry is the source of truth: signals added later show up here with
  // no change to this file, and nothing lists a signal that doesn't exist.
  els.weightsSection.hidden = SIGNALS.length === 0;
  if (els.weights.dataset.language === document.documentElement.lang) {
    [...els.weights.querySelectorAll("input")].forEach((slider, i) => {
      const value = settings.signalWeights[SIGNALS[i]!.id] ?? 1;
      slider.value = String(value);
      slider.nextElementSibling!.textContent = value.toFixed(1) + "×";
    });
    return;
  }
  els.weights.dataset.language = document.documentElement.lang;
  els.weights.replaceChildren(
    ...SIGNALS.map((signal) => {
      const value = settings.signalWeights[signal.id] ?? 1;

      const row = document.createElement("div");
      row.className = "weight";

      const name = document.createElement("div");
      name.className = "weight-name";
      name.append(signalName(signal.id));
      const family = document.createElement("small");
      family.textContent = t(signal.family) + " · " + t("{0} pts at full strength", signal.weight);
      name.append(family);

      const slider = document.createElement("input");
      slider.type = "range";
      slider.min = "0";
      slider.max = "3";
      slider.step = "0.1";
      slider.value = String(value);
      slider.setAttribute("aria-label", t("{0} weight multiplier", signalName(signal.id)));

      const out = document.createElement("output");
      out.textContent = value.toFixed(1) + "×";

      slider.addEventListener("input", () => {
        out.textContent = Number(slider.value).toFixed(1) + "×";
      });
      slider.addEventListener("change", () => {
        void commit({
          signalWeights: { ...settings.signalWeights, [signal.id]: Number(slider.value) },
        });
      });

      row.append(name, slider, out);
      return row;
    }),
  );
}

function renderMutes(): void {
  els.muteList.replaceChildren(
    ...settings.localBlocklist.map((entry) => {
      const li = document.createElement("li");
      li.append(entry);

      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "×";
      remove.setAttribute("aria-label", t("Unmute {0}", entry));
      remove.addEventListener("click", () => {
        showMuteError("");
        els.muteInput.focus();
        void commit({
          localBlocklist: settings.localBlocklist.filter((x) => x !== entry),
        });
      });

      li.append(remove);
      return li;
    }),
  );
}

let muteError = "";
function showMuteError(message: string): void {
  muteError = message;
  els.muteError.textContent = t(message);
  if (message) {
    els.muteInput.setAttribute("aria-invalid", "true");
    els.muteInput.focus();
  } else {
    els.muteInput.removeAttribute("aria-invalid");
  }
}

function addMute(): void {
  const raw = els.muteInput.value.trim().replace(/^@/, "");
  if (!/^[a-z0-9_.]{1,30}$/i.test(raw)) return showMuteError("Enter a valid handle or numeric ID.");
  if (settings.localBlocklist.some(id => id.toLowerCase() === raw.toLowerCase())) {
    return showMuteError("Already muted");
  }
  showMuteError("");
  els.muteInput.value = "";
  void commit({ localBlocklist: [...settings.localBlocklist, raw] });
}

els.templateMode.addEventListener("change", () => void commit({ templateMode: els.templateMode.checked }));
els.enabled.addEventListener("change", () => void commit({ enabled: els.enabled.checked }));
els.web3Mode.addEventListener("change", () => void commit({ web3Mode: els.web3Mode.checked }));
els.llmGrading.addEventListener("change", () =>
  void commit({ llmGrading: els.llmGrading.checked }),
);
els.showReportFlags.addEventListener("change", () =>
  void commit({ showReportFlags: els.showReportFlags.checked }),
);
els.contribute.addEventListener("change", () =>
  void commit({ contribute: els.contribute.checked }),
);
els.useSharedBlocklist.addEventListener("change", () =>
  void commit({ useSharedBlocklist: els.useSharedBlocklist.checked }),
);

// Live label while dragging; persist only on release, so a drag across the
// range doesn't write a dozen times to synced storage.
els.threshold.addEventListener("input", () => {
  els.threshold.style.setProperty("--progress", els.threshold.value + "%");
  els.thresholdOut.value = els.threshold.value;
  preview();
});
els.threshold.addEventListener("change", () =>
  void commit({ threshold: Number(els.threshold.value) }),
);

for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="action"]')) {
  radio.addEventListener("change", () => {
    if (radio.checked) void commit({ action: radio.value as Action });
  });
}

els.muteAdd.addEventListener("click", addMute);
els.muteInput.addEventListener("input", () => showMuteError(""));
els.muteInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") addMute();
});

els.reset.addEventListener("click", resetSettings);

function preview(): void {
  const text = els.sample.value.trim();
  const reasons = $("sampleReasons");
  reasons.replaceChildren();
  $("example").textContent = t(text ? "Clear" : "Try example");
  if (!text) {
    $("sampleScore").textContent = "";
    return;
  }
  const score = scorePost(
    { id: "sample", text, authorId: "sample", platform: "x", author: {} },
    { siblings: [], web3Mode: settings.web3Mode }, { weights: effectiveWeights(settings) },
  );
  $("sampleScore").textContent = score.value + "/100 · " +
    t(score.value >= Number(els.threshold.value) ? "Meets threshold" : "Below threshold");
  for (const hit of score.hits) {
    const li = document.createElement("li");
    li.textContent = translateReason(hit.evidence, hit.id);
    reasons.append(li);
  }
}

els.sample.addEventListener("input", preview);
$("example").addEventListener("click", () => {
  els.sample.value = els.sample.value.trim() ? "" :
    examplePost();
  preview();
});

let catalogLanguage = "";
function renderLibrary(): void {
  if (catalogLanguage === document.documentElement.lang) return;
  catalogLanguage = document.documentElement.lang;
  $("categories").replaceChildren();
  for (const group of PHRASE_GROUPS) {
    const row = document.createElement("p");
    row.className = "note";
    const label = document.createElement("strong");
    label.textContent = t(group.label) + (group.opening ? " · " + t("Opening") : "");
    const translations = TRANSLATED_GROUPS.find(g => g.id === group.id);
    row.append(label, [...group.phrases, ...translations?.es ?? [], ...translations?.zh ?? [],
      ...translations?.ja ?? []].join(" · "));
    $("categories").append(row);
  }
  const structures = document.createElement("p");
  structures.className = "note";
  structures.textContent = [...STRUCTURES, ...REPLY_STRUCTURES].map(s => t(s.label)).join(" · ");
  $("categories").append(structures);
}

function load(next: Settings): void {
  settings = next;
  render();
}

initAppearance(() => flash("Couldn’t save settings. Try again.", true));
onSettingsChanged(load);
void getSettings().then(load).catch(() => flash("Couldn’t load settings. Reload to retry.", true));


const links = [...document.querySelectorAll<HTMLAnchorElement>("nav a")];
let currentLink: HTMLAnchorElement | undefined;
function trackSection(): void {
  const active = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2
    ? links.at(-1) : links.filter(link => $(link.hash.slice(1)).getBoundingClientRect().top <= 140).at(-1) ?? links[0];
  if (!active || currentLink === active) return;
  currentLink?.removeAttribute("aria-current");
  currentLink = active;
  active.setAttribute("aria-current", "location");
  revealCurrentLink();
}

// Scroll only the horizontal navigation, never the settings document.
function revealCurrentLink(): void {
  if (!currentLink) return;
  const nav = currentLink.parentElement!;
  if (nav.scrollWidth <= nav.clientWidth) return;
  const bounds = nav.getBoundingClientRect();
  const item = currentLink.getBoundingClientRect();
  if (item.left < bounds.left || item.right > bounds.right) {
    nav.scrollLeft += (item.left + item.right - bounds.left - bounds.right) / 2;
  }
}
document.querySelector('a[href="#weightsSection"]')!.addEventListener("click", () => {
  $<HTMLDetailsElement>("weightsSection").open = true;
});
window.addEventListener("scroll", trackSection, {passive: true});
window.addEventListener("resize", revealCurrentLink);
trackSection();
