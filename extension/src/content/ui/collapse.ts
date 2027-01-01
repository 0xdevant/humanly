import { reportPosition } from "../adapters/types.js";
import { reportButton } from "../feedback.js";
import { t, translateReason } from "../../i18n.js";
import type { Score } from "../../../../shared/src/types/score.js";
import type { Post } from "../../../../shared/src/types/post.js";
import type { Outcome } from "./decide.js";

const BAR_CLASS = "humanly-bar";
const MARK_CLASS = "humanly-mark";
const HIDDEN_CLASS = "humanly-hidden";
const BADGE_CLASS = "humanly-badge";
const mounted = new WeakMap<Element, Element>();
const OWNER_ATTR = "data-humanly-for";
const flags = new WeakMap<Element, HTMLElement>();

function clearFlag(anchor: Element): void {
  flags.get(anchor)?.remove();
  flags.delete(anchor);
}

// Keep flag visibility independent from filtering. Hiding flags should not
// re-collapse a post that the reader has already expanded.
export function syncReportFlag(anchor: Element, id: string, open?: () => Promise<boolean>): void {
  if (!open) return clearFlag(anchor);
  const previous = flags.get(anchor);

  const ui = mounted.get(anchor);
  const bar = ui?.classList.contains(BAR_CLASS) ? ui : null;
  const after = bar ? null : reportPosition(anchor);
  const before = ui ?? anchor;
  if (previous?.isConnected && previous.firstElementChild &&
      (bar ? previous.parentElement === bar : after ? previous.previousElementSibling === after :
        previous.nextElementSibling === before)) return;

  previous?.remove();
  const slot = document.createElement("span");
  slot.append(reportButton(open));
  if (bar) {
    slot.className = "humanly-flag";
    bar.append(slot);
  } else {
    slot.setAttribute(OWNER_ATTR, id);
    if (after) {
      slot.className = "humanly-flag humanly-flag--inline";
      after.after(slot);
    } else {
      slot.className = "humanly-flag humanly-flag--standalone";
      before.before(slot);
    }
  }
  flags.set(anchor, slot);
}

/**
 * Nothing is ever hidden outright.
 *
 * False positives are certain — the scoring is heuristic and the cost of a
 * wrong call lands on a real person's post. So a flagged reply collapses to a
 * bar stating the score and the specific evidence, and one click puts it back.
 *
 * The collapse bar and badge stay outside the post. A child at the root
 * of X's row-flex article would squeeze the post into a narrow column.
 */
export function applyDecision(anchor: Element, post: Post, outcome: Outcome): void {
  // Virtualized lists recycle nodes, so an element may still carry the UI from
  // whichever post it displayed before. Always clear before rendering.
  clearDecision(anchor);

  if (outcome.kind === "none") return;

  // Detached or shadow-hosted. Rendering into the post is what broke the
  // layout, so the honest answer is to render nothing; the data attributes on
  // the post still record the score.
  const parent = anchor.parentElement;
  if (!parent) return;

  const ui = outcome.kind === "badge" ? buildMark(outcome.score) : buildBar(anchor, post, outcome.score);
  ui.setAttribute(OWNER_ATTR, post.id);
  parent.insertBefore(ui, anchor);
  mounted.set(anchor, ui);
  if (outcome.kind === "collapse") anchor.classList.add(HIDDEN_CLASS);
}

export function isMounted(anchor: Element, outcome: Outcome): boolean {
  const ui = mounted.get(anchor);
  if (outcome.kind === "none") return (!ui || ui.nextElementSibling === anchor) && !anchor.classList.contains(HIDDEN_CLASS);
  return !!ui && ui.nextElementSibling === anchor &&
    (outcome.kind === "badge" || anchor.classList.contains(HIDDEN_CLASS) !== ui.classList.contains("humanly-bar--expanded"));
}

export function clearDecision(anchor: Element): void {
  anchor.classList.remove(HIDDEN_CLASS);
  clearFlag(anchor);
  mounted.get(anchor)?.remove();
  mounted.delete(anchor);
  for (const attr of ["id", "score", "band"]) anchor.removeAttribute("data-humanly-" + attr);
}

/**
 * Zero-height wrapper carrying the score pill.
 *
 * The wrapper exists purely to give the absolutely positioned pill a
 * containing block that belongs to us — positioning against the post itself
 * would mean setting `position` on an element the platform owns.
 */
function buildMark(score: Score): Element {
  const mark = document.createElement("div");
  mark.className = MARK_CLASS;
  mark.dataset.band = score.band;

  const badge = document.createElement("span");
  badge.className = BADGE_CLASS;
  badge.dataset.band = score.band;
  badge.textContent = String(score.value);
  badge.tabIndex = 0;
  badge.setAttribute("role", "note");
  badge.setAttribute("aria-label", reasonText(score));
  const tooltip = document.createElement("span");
  tooltip.className = "humanly-details";
  tooltip.textContent = reasonText(score);
  badge.append(tooltip);

  mark.append(badge);
  return mark;
}

function buildBar(anchor: Element, post: Post, score: Score): Element {
  const bar = document.createElement("div");
  bar.className = BAR_CLASS;
  bar.dataset.band = score.band;

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "humanly-toggle";
  toggle.setAttribute("aria-expanded", "false");

  const points = document.createElement("span");
  points.className = "humanly-points";
  points.textContent = String(score.value);
  const label = document.createElement("span");
  label.className = "humanly-label";
  label.textContent = (post.authorHandle ? "@" + post.authorHandle : t("Filtered post"));
  toggle.title = reasonText(score);
  toggle.setAttribute("aria-label", t("Show") + " " + label.textContent + ". " + reasonText(score));

  const why = document.createElement("span");
  why.className = "humanly-why";
  why.textContent = topReasons(score) || t("At your filter threshold");

  const show = document.createElement("span");
  show.className = "humanly-show";
  show.textContent = t("Show");

  toggle.append(points, label, why, show);

  toggle.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const expanded = anchor.classList.toggle(HIDDEN_CLASS) === false;
    toggle.setAttribute("aria-expanded", String(expanded));
    show.textContent = t(expanded ? "Hide" : "Show");
    toggle.setAttribute("aria-label", show.textContent + " " + label.textContent + ". " + reasonText(score));
    why.textContent = expanded ? reasonText(score) : topReasons(score) || t("At your filter threshold");
    bar.classList.toggle("humanly-bar--expanded", expanded);
  });

  bar.append(toggle);
  return bar;
}

/** The two strongest reasons — enough to justify the call without a wall of text. */
function topReasons(score: Score): string {
  return score.hits.slice(0, 2).map((hit) => translateReason(hit.evidence, hit.id)).join(" · ");
}

function reasonText(score: Score): string {
  const reasons = score.hits.map((hit) => `• ${translateReason(hit.evidence, hit.id)}`).join("\n");
  return `Humanly · ${t("Score")} ${score.value}/100\n${reasons}`;
}
