import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { openFileStore } from "./store/file.js";
import { D1Store } from "./store/d1.js";
import { wranglerD1 } from "./store/wrangler-d1.js";
import type { Store } from "./store/types.js";
import { approve, evidenceLine, reject, reviewQueue } from "./triage.js";

/**
 * Where the queue lives.
 *
 * Production is D1, reached through the wrangler CLI rather than through an
 * HTTP endpoint: the listing path is the one place here that can harm a real
 * person, and giving it a second network-reachable entrance guarded by a bearer
 * token is a poor trade against running one command with credentials you
 * already have.
 *
 *   npm run triage -- --remote     production D1
 *   npm run triage -- --local      the local miniflare database
 *   HUMANLY_DATA=… npm run triage    the Node dev server's JSON file
 */
const dataPath = process.env.HUMANLY_DATA ?? process.env.STSU_DATA;
const local = process.argv.includes("--local");
const remote = process.argv.includes("--remote");
if (Number(local) + Number(remote) + Number(!!dataPath) !== 1 ||
    process.argv.slice(2).some(arg => !["--local", "--remote"].includes(arg))) {
  console.error("Choose --local or --remote for D1, or set HUMANLY_DATA for Node.");
  process.exit(2);
}

const store: Store = dataPath
  ? await openFileStore(dataPath)
  : new D1Store(wranglerD1({ database: "DB", remote }));
const queue = await reviewQueue(store);

if (queue.length === 0) {
  console.log("Nothing queued for review.");
  process.exit(0);
}

console.log(`${queue.length} accounts queued.\n`);

const rl = createInterface({ input: stdin, output: stdout });

for (const entry of queue) {
  const { candidate } = entry;
  const handle = candidate.handleAtReport ? `@${candidate.handleAtReport}` : candidate.accountId;

  console.log("─".repeat(72));
  console.log(
    `${handle}  (${candidate.platform})  ` +
      `${entry.corroboration} contributors · ${candidate.observations.length} replies · ` +
      `peak local ${entry.peakLocalScore}`,
  );

  for (const observation of candidate.observations.slice(0, 4)) {
    console.log(`\n  reply:  ${trim(observation.replyText, 150)}`);
    console.log(`  under:  ${trim(observation.parentText, 90)}`);
    if (observation.localSignals.length > 0) {
      console.log(`  signals: ${trim(observation.localSignals.join(", "), 240)}`);
    }
  }

  console.log(`\n  would list as: ${evidenceLine(candidate)}`);

  const answer = (await rl.question("\n  [l]ist  [r]eject  [s]kip  [q]uit > ")).trim().toLowerCase();

  if (answer === "q") break;
  if (answer === "l") {
    const { listed, version } = await approve(store, candidate.accountId);
    console.log(listed ? `  listed — blocklist now at version ${version}\n`
      : "  Skipped. Listing requires a queued numeric account ID.\n");
  } else if (answer === "r") {
    await reject(store, candidate.accountId);
    console.log("  rejected — stays off the list\n");
  } else {
    console.log("  skipped\n");
  }
}

rl.close();

function trim(s: string, n: number): string {
  const flat = s.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();
  return flat.length <= n ? flat : flat.slice(0, n - 1) + "…";
}
