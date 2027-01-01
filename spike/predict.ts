/**
 * Locks in the detector's predictions on a fixture *before* it is labelled.
 *
 *   npx tsx spike/predict.ts spike/fixtures/foo.json
 *
 * Order matters for integrity: predicting first, then labelling blind, then
 * comparing, means the numbers cannot be quietly improved by tuning against
 * answers already seen. The output is written next to the fixture so the
 * prediction is a committed artifact rather than a claim.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { scoreThread } from "../shared/src/scoring/score.js";
import { DEFAULT_SETTINGS } from "../shared/src/settings.js";
import type { Post } from "../shared/src/types/post.js";

interface Reply {
  id: string;
  authorId: string;
  handle?: string | null;
  text: string;
  /** The platform's own section heading, when the capture recorded one. */
  section?: string;
  swarm: boolean | null;
}

/**
 * X's own spam verdict, recognised across interface languages by the section
 * heading it puts replies under. Only used to *compare* — never to score.
 */
const PLATFORM_SPAM = /probable spam|likely spam|垃圾|スパム|스팸|spam probable/i;
interface Thread {
  id: string;
  parent: string;
  replies: Reply[];
}

const file = process.argv[2];
if (!file) {
  console.error("usage: npx tsx spike/predict.ts <fixture.json>");
  process.exit(1);
}

const doc = JSON.parse(readFileSync(file, "utf8")) as { threads: Thread[] };
const rows: Record<string, unknown>[] = [];

for (const thread of doc.threads) {
  const posts: Post[] = thread.replies.map((r) => ({
    id: r.id,
    platform: "x",
    authorId: r.authorId,
    authorHandle: r.handle ?? undefined,
    text: r.text,
    author: {},
    parent: { id: thread.id, authorId: "op", text: thread.parent },
  }));

  const scores = scoreThread(posts, { web3Mode: true });

  console.log(`\n─── ${thread.id}`);
  console.log(`  parent: ${trim(thread.parent, 74)}\n`);

  for (const reply of thread.replies) {
    const score = scores.get(reply.id)!;
    rows.push({
      thread: thread.id,
      id: reply.id,
      handle: reply.handle,
      score: score.value,
      band: score.band,
      signals: score.hits.map((h) => h.id),
      section: reply.section,
    });
    const platformFlag = PLATFORM_SPAM.test(reply.section ?? "") ? " [X:spam]" : "";
    console.log(
      `  ${String(score.value).padStart(3)}  ${score.band.padEnd(9)}` +
        `${platformFlag.padEnd(9)} ` +
        `@${String(reply.handle ?? "?").slice(0, 16).padEnd(16)} ${trim(reply.text, 60)}`,
    );
    for (const hit of score.hits) console.log(`         ↳ ${hit.evidence}`);
  }
}

const tally = rows.reduce<Record<string, number>>((acc, r) => {
  const band = String(r.band);
  acc[band] = (acc[band] ?? 0) + 1;
  return acc;
}, {});

console.log(
  `\n  ${rows.length} replies — ` +
    Object.entries(tally)
      .map(([band, n]) => `${band} ${n}`)
      .join("  "),
);

/**
 * Agreement with the platform's own classifier, when the capture recorded it.
 *
 * The two disagreement cells are the ones worth reading. What X flags and we
 * do not is a gap in our coverage — the screenshot that prompted this showed
 * three accounts opening on the same statistic lifted from the parent post,
 * which defeats the referent test and the lexical clusterer at once. What we
 * flag and X does not is the reason the product exists, or a false positive,
 * and only reading them tells you which.
 */
if (rows.some((r) => PLATFORM_SPAM.test(String(r.section ?? "")))) {
  const cell = (x: boolean, p: boolean): number =>
    rows.filter(
      (r) =>
        Number(r.score) >= DEFAULT_SETTINGS.threshold === x &&
        PLATFORM_SPAM.test(String(r.section ?? "")) === p,
    ).length;

  console.log(
    `\n  vs X's own "probable spam":\n` +
      `    both flagged        ${cell(true, true)}\n` +
      `    X only  (we miss)   ${cell(false, true)}\n` +
      `    us only (X misses)  ${cell(true, false)}\n` +
      `    both clean          ${cell(false, false)}`,
  );
}

const out = file.replace(/\.json$/, ".predictions.json");
writeFileSync(out, JSON.stringify({ generatedAt: new Date().toISOString(), rows }, null, 2) + "\n");
console.log(`  predictions written to ${out}\n`);

function trim(s: string, n: number): string {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length <= n ? flat : flat.slice(0, n - 1) + "…";
}
