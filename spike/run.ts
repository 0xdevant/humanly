/**
 * Step 0 spike: does near-duplicate clustering separate farmed reply swarms
 * from organic reply sets — without catching ordinary short agreement?
 *
 *   npx tsx spike/run.ts            # default config
 *   npx tsx spike/run.ts --sweep    # parameter sweep
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { detectSwarms, DEFAULT_CONFIG } from "../shared/src/swarm/index.js";
import type { Reply, SwarmConfig } from "../shared/src/swarm/index.js";
import { scoreThread } from "../shared/src/scoring/score.js";
import type { Post } from "../shared/src/types/post.js";

const here = dirname(fileURLToPath(import.meta.url));

interface FixtureReply extends Reply {
  swarm: boolean;
  /** Set when a label came from the judge rather than a person. */
  labelSource?: string;
}
interface Thread {
  id: string;
  parent: string;
  replies: FixtureReply[];
  set: string;
}

function load(file: string, set: string): Thread[] {
  const parsed = JSON.parse(readFileSync(join(here, "fixtures", file), "utf8")) as {
    threads: Omit<Thread, "set">[];
  };
  return parsed.threads.map((t) => ({ ...t, set }));
}

const threads = [
  ...load("threads.json", "baseline"),
  ...load("adversarial.json", "adversarial"),
];

/**
 * Draft labels written by the judge are excluded from every accuracy number.
 *
 * Scoring the local detector against judge-generated labels measures whether
 * two of our own components agree, not whether either is right — and tuning
 * against them would be circular. They are useful for triage and nothing else,
 * so the harness counts them and refuses to score them.
 */
const draftCount = threads
  .flatMap((t) => t.replies)
  .filter((r) => r.labelSource !== undefined && r.labelSource !== "human").length;

for (const thread of threads) {
  thread.replies = thread.replies.filter((r) => r.labelSource === undefined || r.labelSource === "human");
}

interface Counts {
  tp: number;
  fp: number;
  fn: number;
  tn: number;
}

function evaluate(config: SwarmConfig, verbose: boolean, set?: string): Counts {
  const totals: Counts = { tp: 0, fp: 0, fn: 0, tn: 0 };

  for (const thread of threads) {
    if (set && thread.set !== set) continue;
    const result = detectSwarms(thread.replies, config);

    if (verbose) {
      console.log(`\n─── ${thread.id} ───`);
      console.log(`  parent: ${truncate(thread.parent, 70)}`);
      console.log(
        `  ${result.clusters.length} cluster(s), ${result.tooShort.length} below length gate`,
      );
      for (const c of result.clusters) {
        console.log(
          `   • ${c.distinctAuthors} accounts, cohesion ${c.cohesion.toFixed(2)}` +
            `  "${truncate(c.representative, 52)}"`,
        );
      }
    }

    for (const reply of thread.replies) {
      const flagged = result.assignment.has(reply.id);
      if (flagged && reply.swarm) totals.tp++;
      else if (flagged && !reply.swarm) {
        totals.fp++;
        if (verbose) console.log(`   ✗ FALSE POSITIVE  "${truncate(reply.text, 60)}"`);
      } else if (!flagged && reply.swarm) {
        totals.fn++;
        if (verbose) console.log(`   ✗ MISSED          "${truncate(reply.text, 60)}"`);
      } else totals.tn++;
    }
  }

  return totals;
}

function metrics(c: Counts) {
  const precision = c.tp + c.fp === 0 ? 1 : c.tp / (c.tp + c.fp);
  const recall = c.tp + c.fn === 0 ? 1 : c.tp / (c.tp + c.fn);
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  return { precision, recall, f1 };
}

function truncate(s: string, n: number): string {
  const flat = s.replace(/\s+/g, " ");
  return flat.length <= n ? flat : flat.slice(0, n - 1) + "…";
}

function pct(x: number): string {
  return (x * 100).toFixed(1).padStart(5) + "%";
}

if (process.argv.includes("--bands")) {
  // Band distribution is an economic question, not just an accuracy one:
  // anything landing in `uncertain` is eligible for optional model review, so a
  // wide uncertain band means paying to adjudicate cases we could resolve free.
  console.log("\nBand distribution — `uncertain` is the band that costs money\n");

  const tally = { clean: 0, uncertain: 0, farmed: 0 };
  const misplaced: string[] = [];

  for (const thread of threads) {
    const posts: Post[] = thread.replies.map((r) => ({
      id: r.id,
      platform: "x" as const,
      authorId: r.authorId,
      text: r.text,
      author: {},
      parent: { id: thread.id, authorId: "op", text: thread.parent },
    }));
    const scores = scoreThread(posts);

    console.log(`─── ${thread.id}`);
    for (const reply of thread.replies) {
      const score = scores.get(reply.id)!;
      tally[score.band]++;
      const mark = reply.swarm ? "farmed " : "organic";
      console.log(
        `  ${mark}  ${String(score.value).padStart(3)}  ${score.band.padEnd(9)}  ` +
          `${truncate(reply.text, 46)}`,
      );
      // A farmed reply left clean, or an organic reply collapsed, is the
      // failure that matters. Uncertain is a referral, not an error.
      if (reply.swarm && score.band === "clean") misplaced.push(`missed:   ${reply.id}`);
      if (!reply.swarm && score.band === "farmed") misplaced.push(`collapsed: ${reply.id}`);
    }
  }

  const total = tally.clean + tally.uncertain + tally.farmed;
  console.log(
    `\n  clean ${tally.clean}  uncertain ${tally.uncertain}  farmed ${tally.farmed}` +
      `   (${((tally.uncertain / total) * 100).toFixed(1)}% eligible for model review)`,
  );
  console.log(
    misplaced.length === 0
      ? "  No organic post collapsed, no farmed post left clean.\n"
      : `  ${misplaced.length} misplaced: ${misplaced.join(", ")}\n`,
  );
} else if (process.argv.includes("--sweep")) {
  console.log("\nParameter sweep (precision is the metric that matters —");
  console.log("a false positive collapses a real person's post)\n");
  console.log("  minLen  jaccard  distinct    prec    recall      F1");
  console.log("  ─────────────────────────────────────────────────");

  const rows: { label: string; m: ReturnType<typeof metrics> }[] = [];
  for (const minLength of [15, 25, 35]) {
    for (const jaccardThreshold of [0.4, 0.5, 0.6]) {
      for (const minDistinctiveness of [0.0, 0.35, 0.45, 0.55, 0.65, 0.75]) {
        const config = {
          ...DEFAULT_CONFIG,
          minLength,
          jaccardThreshold,
          minDistinctiveness,
        };
        const m = metrics(evaluate(config, false));
        const label =
          `  ${String(minLength).padStart(6)}  ${jaccardThreshold.toFixed(2).padStart(7)}` +
          `  ${minDistinctiveness.toFixed(2).padStart(8)}  ${pct(m.precision)}  ${pct(m.recall)}  ${pct(m.f1)}`;
        rows.push({ label, m });
      }
    }
  }
  for (const r of rows) console.log(r.label);

  const clean = rows.filter((r) => r.m.precision === 1);
  console.log(
    `\n  ${clean.length}/${rows.length} configs hold 100% precision — ` +
      (clean.length > rows.length / 3
        ? "a broad plateau, not a knife edge."
        : "NARROW. Precision is sensitive to tuning; treat with suspicion."),
  );
} else {
  const counts = evaluate(DEFAULT_CONFIG, true);
  const m = metrics(counts);

  console.log("\n═══ Results (default config) ═══");
  for (const set of ["baseline", "adversarial"]) {
    const c = evaluate(DEFAULT_CONFIG, false, set);
    const sm = metrics(c);
    console.log(
      `  ${set.padEnd(12)} prec ${pct(sm.precision)}  recall ${pct(sm.recall)}` +
        `   (tp ${c.tp} fp ${c.fp} fn ${c.fn} tn ${c.tn})`,
    );
  }
  console.log(`  ${"overall".padEnd(12)} prec ${pct(m.precision)}  recall ${pct(m.recall)}` +
              `   F1 ${pct(m.f1)}`);
  console.log(
    `\n  Gate: ${counts.fp === 0 ? "PASS" : "FAIL"} — ` +
      `${counts.fp} organic repl${counts.fp === 1 ? "y" : "ies"} wrongly flagged as coordinated`,
  );
  if (draftCount > 0) {
    console.log(
      `\n  ${draftCount} judge-drafted label${draftCount === 1 ? "" : "s"} excluded from the` +
        `\n  numbers above. Confirm them with \`npm run label -- <file> --relabel\`` +
        `\n  to have them counted.`,
    );
  }
  console.log("");
}
