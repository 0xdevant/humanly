import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { reasons } from "../../shared/src/feedback.js";
import { PATTERN_VERSION } from "../../shared/src/scoring/patterns.js";
import { DEFAULT_SETTINGS } from "../../shared/src/settings.js";
import { D1Store } from "./store/d1.js";
import { openFileStore } from "./store/file.js";
import { wranglerD1 } from "./store/wrangler-d1.js";
import { evaluateFeedback, groupExamples, rescore } from "./feedback-review.js";

// Reports are untrusted. Keep control characters, terminal escape sequences
// and bidirectional overrides out of the operator's terminal.
function display(value: string) {
  return JSON.stringify(value.replace(/[\p{Cc}\p{Cf}]/gu, " "));
}

const args = process.argv.slice(2);
const file = process.env.HUMANLY_DATA ?? process.env.STSU_DATA;
const local = args.includes("--local");
const remote = args.includes("--remote");
const evaluate = args.includes("--evaluate");
if (Number(local) + Number(remote) + Number(!!file) !== 1 ||
    args.some(a => !["--local", "--remote", "--evaluate"].includes(a))) {
  console.error("Choose --local or --remote for D1, or set HUMANLY_DATA for Node. Add --evaluate to compare reviewed examples.");
  process.exit(2);
}

const store = file ? await openFileStore(file) : new D1Store(wranglerD1({ database: "DB", remote }));
const limit = evaluate ? 1500 : 150;
const records = await store.feedbackQueue(evaluate, limit);
if (records.length === limit) console.warn("Batch limit reached. Showing the oldest " + limit + " reports.");
if (evaluate) {
  console.log("Rules v" + PATTERN_VERSION + " at " + DEFAULT_SETTINGS.threshold + "/100 · text and optional context only");
  console.log(JSON.stringify(evaluateFeedback(records), null, 2));
} else if (!records.length) {
  console.log("No pending examples.");
} else {
  const rl = createInterface({ input: stdin, output: stdout });
  const choices = { s: "slop", u: "useful", d: "dismissed" } as const;
  try {
    for (const { reports, installations } of groupExamples(records)) {
      const example = reports[0]!.example;
      const score = rescore(example);
      console.log("\n" + example.platform + " · " + installations + " separate installations · now scores " + score.value);
      if (example.parentText) console.log("Original", display(example.parentText));
      console.log("Example", display(example.text));
      console.log("Matched rules", score.hits.map(hit => hit.id).join(", ") || "none");
      for (const { example: e } of reports) {
        console.log("  " + e.label + " · " + reasons[e.reason] + " · " + e.localScore + "/100 on v" + e.patternVersion);
      }
      const answer = (await rl.question("For this group [s]lop / [u]seful / [d]ismiss and erase excerpts / [Enter] skip / [q]uit  ")).trim().toLowerCase();
      if (answer === "q") break;
      if (!Object.hasOwn(choices, answer)) continue;
      for (const report of reports) {
        const saved = await store.reviewFeedback(report.id, choices[answer as keyof typeof choices]);
        if (!saved) console.warn("Skipped an expired or already reviewed report.");
      }
    }
  } finally { rl.close(); }
}
