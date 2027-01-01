import { PHRASE_GROUPS, STRUCTURES, TRANSLATED_GROUPS } from "./patterns.js";

export interface Marker {
  id: string;
  label: string;
  phrase?: string;
}

type Phrase = { phrase: string; group: typeof PHRASE_GROUPS[number] };
const index = new Map<string, Phrase[]>();
const compact = new Map<string, Phrase[]>();
for (const group of PHRASE_GROUPS) {
  const others = TRANSLATED_GROUPS.find(g => g.id === group.id);
  if (others) {
    for (const phrase of [...others.zh, ...others.ja]) {
      const first = phrase[0]!;
      const bucket = compact.get(first) ?? [];
      bucket.push({ phrase, group });
      compact.set(first, bucket);
    }
  }
  for (const phrase of [...group.phrases, ...others?.es ?? []]) {
    const first = phrase.split(" ")[0]!;
    const bucket = index.get(first) ?? [];
    bucket.push({ phrase, group });
    index.set(first, bucket);
  }
}
for (const bucket of [...index.values(), ...compact.values()]) bucket.sort((a, b) => b.phrase.length - a.phrase.length);

// Ignore literal examples. A separator prevents a match from bridging a
// removed passage. Limit work on expanded long-form posts in an infinite feed.
export function unquoted(text: string): string {
  return text.slice(0, 8192).normalize("NFKC")
    .replace(/[\u200B\u00AD\u2060\uFEFF]/gu, "")
    .replace(/`{3}[\s\S]*?(?:`{3}|(?![\s\S]))|`[^`\n]*`|^[ \t]*>[^\n]*/gm, "\n|\n")
    .replace(/「[^」]*」|『[^』]*』|«[^»]*»|“[^”]*”|"[^"]*"|‘[^’]*’|(?<![\p{L}\p{N}])'[^'\n]+'(?![\p{L}\p{N}])/gu, "|")
    .replace(/(?:https?:\/\/|www\.)\S+/giu, "|");
}

export function prose(text: string): string {
  return unquoted(text)
    .replace(/[@#][\p{L}\p{N}_.]+/giu, "|")
    .replace(/[’‘]/g, "'")
    .replace(/[ \t]+/g, " ")
    .trim().toLowerCase();
}

/** The longest phrase wins. The same tokens cannot count for two groups. */
export function detectMarkers(text: string): Marker[] {
  const cleaned = prose(text);
  const markers = new Map<string, Marker>();
  const flat = cleaned.replace(/[,\s\u2010\u2011-]+/g, " ");
  const words = flat.matchAll(/[\p{L}\p{M}\p{N}_]+(?:'[\p{L}\p{M}]+)*/gu);
  let end = 0;
  let first = true;
  for (const word of words) {
    const opening = first;
    first = false;
    if (word.index < end) continue;
    const candidates = index.get(word[0]);
    if (!candidates) continue;
    for (const { phrase, group } of candidates) {
      if (group.opening && !opening) continue;
      if (!flat.startsWith(phrase, word.index)) continue;
      const next = word.index + phrase.length;
      if (/^[\p{L}\p{M}\p{N}_']/u.test(flat.slice(next, next + 2))) continue;
      if (!markers.has(group.id)) markers.set(group.id, { id: group.id, label: group.label, phrase });
      end = next;
      break;
    }
  }

  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(cleaned)) {
    for (let i = 0; i < cleaned.length; i++) {
      const candidates = compact.get(cleaned[i]!);
      if (!candidates) continue;
      for (const { phrase, group } of candidates) {
        if (!cleaned.startsWith(phrase, i)) continue;
        if (!markers.has(group.id)) markers.set(group.id, { id: group.id, label: group.label, phrase });
        i += phrase.length - 1;
        break;
      }
    }
  }

  for (const { id, label, pattern } of STRUCTURES) {
    if (pattern.test(cleaned)) markers.set(id, { id, label });
  }
  return [...markers.values()];
}

export const TEMPLATE_WEIGHT = 30;
export function templatePoints(markers: readonly Marker[]): number {
  const groups = new Set(markers.map(m => m.id));
  const n = groups.size;
  // An exposed draft plus a second marker, or a stack of social hooks
  // ending in an engagement request, is actionable at default settings.
  const residue = groups.has("citation_markup") || groups.has("placeholder") || groups.has("cutoff");
  const handoff = groups.has("revision") || groups.has("signoff") || groups.has("preamble");
  if ((residue && handoff) || groups.has("keyword") || (n >= 2 && (groups.has("draft") || groups.has("assistant"))) ||
      (n >= 3 && groups.has("engagement") && groups.has("hook")) ||
      (n >= 3 && groups.has("preamble") && (groups.has("signoff") || groups.has("revision")))) {
    return TEMPLATE_WEIGHT;
  }
  return [0, 3, 10, 17][n] ?? 22;
}
