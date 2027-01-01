/**
 * Interactive labeller for captured reply sets.
 *
 *   npm run label -- spike/fixtures/capture-1234.json
 *
 * Shows each reply in thread context and asks: farmed or organic. Writes
 * labels back in place, so it is safe to stop and resume — already-labelled
 * replies are skipped unless you pass --relabel.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { detectSwarms } from "../shared/src/swarm/index.js";

interface LabelledReply {
  id: string;
  authorId: string;
  handle?: string | null;
  text: string;
  swarm: boolean | null;
}
interface Thread {
  id: string;
  parent: string;
  replies: LabelledReply[];
}

const file = process.argv[2];
const relabel = process.argv.includes("--relabel");
// Off by default: see the note at the render site below.
const showDetector = process.argv.includes("--show-detector");

if (!file) {
  console.error("usage: npm run label -- <fixture.json> [--relabel]");
  process.exit(1);
}

const doc = JSON.parse(readFileSync(file, "utf8")) as { threads: Thread[] };
const rl = createInterface({ input: stdin, output: stdout });

const save = () => writeFileSync(file, JSON.stringify(doc, null, 2) + "\n");

let done = 0;
let labelled = 0;
const pending = doc.threads.flatMap((t) =>
  t.replies.filter((r) => relabel || r.swarm === null).map((r) => ({ thread: t, reply: r })),
);

if (pending.length === 0) {
  console.log("Nothing to label. Pass --relabel to revisit existing labels.");
  rl.close();
} else {
  console.log(`\n${pending.length} replies to label.`);
  console.log("  [f] farmed / coordinated    [o] organic / real");
  console.log("  [s] skip    [q] save and quit\n");
  console.log("Judge the behaviour, not the writing quality. Clumsy, generic, or");
  console.log("second-language phrasing on its own is organic — coordination is\n");

  for (const { thread, reply } of pending) {
    console.log("─".repeat(72));
    console.log(`  parent: ${trim(thread.parent, 68)}`);
    console.log(`\n  ${reply.handle ? "@" + reply.handle : reply.authorId}`);
    console.log(`  ${wrap(reply.text, 68, "  ")}`);

    // Blind by default. Showing the detector's opinion here would anchor the
    // label toward agreeing with it, and labels produced that way cannot
    // measure the detector — they measure how persuasive its output is.
    // --show-detector exists for reviewing its behaviour, never for building
    // an eval set.
    if (showDetector) {
      const swarm = detectSwarms(
        thread.replies.map((r) => ({ id: r.id, authorId: r.authorId, text: r.text })),
      );
      console.log(
        `\n  detector: ${swarm.assignment.has(reply.id) ? "IN a cluster" : "no cluster"}`,
      );
    }
    console.log(`\n  (${done + 1}/${pending.length})`);

    const answer = (await rl.question("  > ")).trim().toLowerCase();
    if (answer === "q") break;
    if (answer === "s") {
      done++;
      continue;
    }
    if (answer === "f" || answer === "o") {
      reply.swarm = answer === "f";
      labelled++;
      save();
    } else {
      console.log("  (unrecognised — skipping)");
    }
    done++;
  }

  save();
  const remaining = doc.threads.flatMap((t) => t.replies).filter((r) => r.swarm === null).length;
  console.log(`\nLabelled ${labelled}. ${remaining} still unlabelled. Saved to ${file}\n`);
  rl.close();
}

function trim(s: string, n: number): string {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length <= n ? flat : flat.slice(0, n - 1) + "…";
}

function wrap(s: string, width: number, indent: string): string {
  const words = s.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > width) {
      lines.push(line.trim());
      line = w;
    } else line += " " + w;
  }
  if (line.trim()) lines.push(line.trim());
  return lines.join("\n" + indent);
}
