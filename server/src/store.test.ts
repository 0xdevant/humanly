import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openFileStore } from "./store/file.js";
import { createAccount, makeAuthenticate } from "./auth.js";
import { list } from "./blocklist-service.js";

async function tempPath(): Promise<string> {
  return join(await mkdtemp(join(tmpdir(), "humanly-")), "db.json");
}

test("tokens survive a restart", async () => {
  const path = await tempPath();

  const first = await openFileStore(path);
  const account = await createAccount(first);

  const reopened = await openFileStore(path);
  assert.equal(await makeAuthenticate(reopened)(`Bearer ${account.token}`), account.accountKey);
});

test("the blocklist version survives a restart, so clients are not resynced in full", async () => {
  const path = await tempPath();

  const first = await openFileStore(path);
  const version = await list(first, [
    {
      accountId: "1",
      platform: "x",
      reason: "coordination",
      addedAt: new Date().toISOString(),
      evidence: "swarm",
    },
  ]);

  const reopened = await openFileStore(path);
  assert.equal(await reopened.version(), version);
});

/**
 * Refusing to boot over a damaged file would take the service down for
 * everyone, including users who need no stored state at all.
 */
test("a corrupt file starts empty rather than throwing", async () => {
  const path = await tempPath();
  await writeFile(path, "{not json", "utf8");

  const store = await openFileStore(path);
  assert.deepEqual(store.data.accounts, {});
  assert.equal(await store.version(), 0);
});

test("concurrent writes leave a readable file", async () => {
  const path = await tempPath();
  const store = await openFileStore(path);

  await Promise.all(
    Array.from({ length: 40 }, () => createAccount(store)),
  );

  // Parsing is the assertion: interleaved writes to one path are exactly how a
  // snapshot gets truncated, and a truncated snapshot here is a lost account.
  const parsed = JSON.parse(await readFile(path, "utf8")) as { accounts: object };
  assert.equal(Object.keys(parsed.accounts).length, 40);
});
