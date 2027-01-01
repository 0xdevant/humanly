import { readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { mkdirSync } from "node:fs";
import { emptySnapshot, MemoryStore, type Snapshot } from "./memory.js";

/**
 * `MemoryStore` with a JSON file behind it, for local development.
 *
 * Node-only, and imported only by the Node entry point — the Worker never sees
 * this file, which is why the filesystem import lives here rather than in
 * `memory.ts`.
 */
export async function openFileStore(path: string): Promise<MemoryStore> {
  mkdirSync(dirname(path), { recursive: true });

  let snapshot: Snapshot;
  try {
    snapshot = { ...emptySnapshot(), ...(JSON.parse(await readFile(path, "utf8")) as Snapshot) };
  } catch {
    // Missing or unreadable: an empty store is the right start, and refusing to
    // boot over a corrupt file would take the service down for everyone.
    snapshot = emptySnapshot();
  }

  // Writes are serialised through one promise chain: two concurrent writeFile
  // calls on the same path can interleave and truncate the snapshot.
  let queue: Promise<void> = Promise.resolve();

  return new MemoryStore(snapshot, (data) => {
    queue = queue.then(async () => {
      // Write-then-rename, so a crash mid-write cannot leave a half-written
      // snapshot in place of a good one.
      const temp = `${path}.tmp`;
      await writeFile(temp, JSON.stringify(data), "utf8");
      await rename(temp, path);
    });
    return queue;
  });
}
