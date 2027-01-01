import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// Real captures are gitignored, yet their wording has leaked into comments and
// tests before. Compare releases with the captures on the maintainer's machine.
const root = "spike/fixtures";
const fictional = new Set(["threads.json", "adversarial.json"]);
const normalize = text => text.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
// Everyday words the filter looks for, which some captured replies consist of.
const vocabulary = new Set(["awesome", "bullish"]);
// A lost capture would quietly weaken the comparison. Update when adding one.
const CAPTURES = 5;
const ADDRESS = /0x[a-f0-9]{40}|\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/gi;

function privateText() {
  const found = new Set();
  const short = new Set();
  const add = (text, min) => {
    if (text.length >= min) found.add(text);
    else if (text.length >= 3 && !vocabulary.has(text)) short.add(text);
  };
  if (process.env.HUMANLY_NO_CAPTURES === "1") return null;
  const files = existsSync(root)
    ? readdirSync(root).filter(f => f.endsWith(".json") && !f.endsWith(".predictions.json") && !fictional.has(f)) : [];
  assert.equal(files.length, CAPTURES, "Expected " + CAPTURES + " private captures in " + root +
    ". Without them, set HUMANLY_NO_CAPTURES=1 to package without the comparison");
  for (const file of files) {
    for (const { parent, replies } of JSON.parse(readFileSync(join(root, file), "utf8")).threads) {
      for (const reply of replies) if (reply.handle) add(normalize(reply.handle).replace(/^@/, ""), 6);
      for (const raw of [parent, ...replies.map(r => r.text)]) {
        const text = normalize(raw);
        add(text, 16);
        for (const address of raw.match(ADDRESS) ?? []) add(normalize(address), 32);
        // Partial quotes count too. Five words in a row are rarely a coincidence.
        const words = text.split(" ");
        for (let i = 0; i + 5 <= words.length; i++) {
          const phrase = words.slice(i, i + 5).join(" ");
          if (phrase.length >= 20) found.add(phrase);
        }
      }
    }
  }
  return { found: [...found], short };
}

/** Fails when a release file quotes a capture. Names the place, never the text. */
export function assertNoCaptures(paths) {
  const captures = privateText();
  if (!captures) return console.warn("Skipped the capture comparison as requested.");
  const hits = [];
  for (const path of paths) {
    if (/\.(?:png|woff2)$/.test(path)) continue;
    // Comment markers and string joins can split a quote over several lines.
    const source = readFileSync(path, "utf8")
      .replace(/\\u(?:\{(10[0-9a-f]{4}|[0-9a-f]{1,5})\}|([0-9a-f]{4}))/gi,
        (_, long, hex) => String.fromCodePoint(parseInt(long ?? hex, 16)))
      .replace(/\\x([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\[nrt]/g, " ").replace(/\\(["'`])/g, "$1");
    const joined = normalize(source.replace(/["'`]\s*\+\s*["'`]/g, "").replace(/\n\s*(?:\*|\/\/)?\s*/g, " "));
    const match = captures.found.filter(n => joined.includes(n));
    // Short replies and handles are often plain words, so only a whole quoted
    // string or an @mention counts.
    // Try every quote as an opening one, since a regex cannot tell which are.
    for (const [, , text] of source.matchAll(/(["'`])(?=((?:(?!\1)[^\n]){3,40})\1)/g)) {
      if (captures.short.has(normalize(text).replace(/^@/, ""))) match.push(text);
    }
    for (const [, handle] of source.matchAll(/@([a-z0-9_.]{3,30})/gi)) {
      if (captures.short.has(handle.toLowerCase().replace(/\.+$/, ""))) match.push(handle);
    }
    if (match.length) hits.push(path + " (" + match.length + " matches)");
  }
  assert.deepEqual(hits, [], "Private capture text in release files");
  console.log("No capture text in " + paths.length + " files");
}
