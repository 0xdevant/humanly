import { prose } from "./templates.js";

// Only a whole opening and a whole, generic closing question qualify. A
// narrower question ("Which bus?") is a reason to leave the reply alone.
const openings = /^(?:(?:你|您)?(?:說|说|講|讲)得(?:太|真|很)?(?:好|對|对|有道理)了?|(?:真的?|非常|很|完全|太|真係|十分)?(?:太有感了|有同感|認同|认同|贊同|赞同|有道理|同意|有共鳴|有共鸣)(?:你(?:的)?(?:觀點|观点|看法|說法|说法)|了)?|確實如此|确实如此|講得啱|(?:i )?(?:totally |completely |absolutely )?agree|well said|so true|great point|couldn't agree more|you(?:'re| are) absolutely right)[!.,。;，、\s]+/u;
const question = /[.!。;，,\s]+(?:(?:你|您|你們|你们|各位|大家)(?:又|也|都|會|会)?(?:怎麼看|怎么看|點睇|覺得呢|觉得呢|認同嗎|认同吗|覺得如何|觉得如何|有同感嗎|有同感吗|有什麼看法|有什么看法)|你說呢|你说呢|對吧|对吧|what do you(?: all)? think|what are your thoughts|what's your take|do you agree|wouldn't you agree|thoughts|how about you)[?]+$/u;

function units(text: string, chinese: boolean): Set<string> {
  if (!chinese) return new Set(text.match(/[a-z]{4,}/g));
  // Adjacent characters preserve some word boundaries without requiring a
  // language model. Never join characters across punctuation or quoted spans.
  const pairs = new Set<string>();
  for (const run of text.match(/\p{Script=Han}{2,}/gu) ?? []) {
    const chars = [...run];
    for (let i = 1; i < chars.length; i++) pairs.add(chars[i - 1]! + chars[i]!);
  }
  return pairs;
}

/** Observable lexical echo only. No claim about intent or authorship. */
export function hasReplyEcho(text: string, parent?: string): boolean {
  if (!parent || text.length > 480) return false;
  const clean = prose(text);
  if (clean.includes("|") || !openings.test(clean) || !question.test(clean)) return false;
  const body = clean.replace(openings, "").replace(question, "");
  if (/(?:我|但是|不過|不过|並非|并非|不是|唔係|\b(?:my|we|i|but|however|not|never)\b)/u.test(body)) return false;
  const original = prose(parent);
  const numbers = new Set(original.match(/\d+/g));
  if (body.match(/\d+/g)?.some(n => !numbers.has(n))) return false;
  const chinese = /\p{Script=Han}/u.test(body);
  const min = chinese ? 8 : 5;
  const source = units(original, chinese);
  if (source.size < min) return false;
  const parts = body.split(/[.!?。;\n]+/).map(p => p.trim()).filter(Boolean);
  if (!parts.length || parts.length > 2) return false;
  const common = new Set<string>();
  const seen = new Set<string>();
  for (const part of parts) {
    const terms = units(part, chinese);
    const matches = [...terms].filter(t => source.has(t));
    if (matches.length < 2 || matches.length * 3 < terms.size) return false;
    for (const term of terms) seen.add(term);
    for (const term of matches) common.add(term);
  }
  return common.size >= min && common.size >= seen.size * (chinese ? 0.55 : 0.7);
}
