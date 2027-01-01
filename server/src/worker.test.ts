import { receiveFeedback } from "./feedback.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker from "./worker.js";
import { D1Store, type D1Database } from "./store/d1.js";

// Exercise the production SQL on SQLite, including conditional RETURNING.
function database() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const DB: D1Database = {
    prepare(query) {
      const statement = db.prepare(query);
      let args: SQLInputValue[] = [];
      return {
        bind(...values) { args = values as SQLInputValue[]; return this; },
        async first<T>() { return (statement.get(...args) as T | undefined) ?? null; },
        async all<T>() { return { results: statement.all(...args) as T[] }; },
        async run() { return statement.run(...args); },
      };
    },
    async batch(statements) { return Promise.all(statements.map(s => s.run())); },
  };
  return { DB, db };
}

test("D1 stores observations and human review decisions", async t => {
  const { DB, db } = database();
  t.after(() => db.close());
  const store = new D1Store(DB);
  const now = new Date().toISOString();
  const entry = {
    accountId: "1001", platform: "x" as const, status: "queued" as const,
    firstSeenAt: now, lastSeenAt: now,
    observations: [{contributor:"reader", replyText:"Example", parentText:"Topic",
      parentId:"1002", localSignals:["sample"], localScore:72, at:now}],
  };
  await store.putCandidate(entry);
  assert.deepEqual(await store.getCandidate(entry.accountId), entry);
  await store.putCandidate({...entry, status:"rejected"});
  assert.equal((await store.getCandidate(entry.accountId))?.status, "rejected");
});

test("the Worker preserves public signup rate limits across requests in one isolate", async t => {
  const { DB, db } = database();
  t.after(() => db.close());
  const env = { DB };
  const statuses = [];
  for (let i = 0; i < 6; i++) {
    const result = await worker.fetch(new Request("https://example.test/v1/accounts", {
      method: "POST",
      headers: { "cf-connecting-ip": "192.0.2.1", "x-forwarded-for": "192.0.2." + i },
    }), env, {});
    statuses.push(result.status);
  }
  assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429]);
});

test("D1 persists a single report across retries, records a verdict once and purges expired reports", async t => {
  const { DB, db } = database();
  t.after(() => db.close());
  const store = new D1Store(DB);
  const submit = (contributor: string) => receiveFeedback(store, contributor, {
    text: "A specific tip.", parentText: "Where?", label: "useful", reason: "specific",
    patternVersion: 3, localScore: 88, platform: "x",
  });
  const results = await Promise.all([submit("a"), submit("a"), submit("b")]);
  assert.equal(results.filter(r => r.duplicate).length, 1);
  assert.equal((await store.feedbackQueue(false, 10)).length, 2);
  const [first] = await store.feedbackFor("a", 1);
  const [second] = await store.feedbackFor("b", 1);
  assert.equal(await store.reviewFeedback(first!.id, "useful"), true);
  assert.equal(await store.reviewFeedback(first!.id, "dismissed"), false);
  assert.equal(await store.reviewFeedback(second!.id, "dismissed"), true);
  assert.deepEqual(await store.feedbackQueue(false, 10), []);
  assert.deepEqual(await store.feedbackQueue(true, 10), [{ ...first!, status: "useful" }]);
  const [dismissed] = await store.feedbackFor("b", 1);
  assert.equal(dismissed!.example.text, "");
  assert.equal(dismissed!.example.parentText, undefined);
  db.exec("UPDATE pattern_feedback SET created_at='2020-01-01T00:00:00.000Z'");
  await worker.scheduled(null, { DB });
  assert.equal((await store.feedbackFor("a", 1)).length, 0);
  assert.equal((await store.feedbackFor("b", 1)).length, 0);
});

test("a fresh install can submit and check a review on the community Worker", async t => {
  const { DB, db } = database();
  t.after(() => db.close());
  const env = { DB };
  const store = new D1Store(DB);
  const request = (path: string, init: RequestInit) =>
    worker.fetch(new Request("https://example.test/v1/" + path, init), env, {});
  const signup = async () => {
    const response = await request("accounts", { method: "POST" });
    assert.equal(response.status, 201);
    return "Bearer " + (await response.json()).token;
  };
  const owner = await signup();
  const other = await signup();
  const submission = await request("feedback", {
    method: "POST", headers: { authorization: owner, "content-type": "application/json" },
    body: JSON.stringify({ platform: "threads", text: "A new ferry time", label: "slop",
      reason: "general", localScore: 0, patternVersion: 3 }),
  });
  assert.equal(submission.status, 202);
  const { receipt } = await submission.json();
  const [record] = await store.feedbackQueue(false, 1);
  assert.ok(record);
  assert.ok(await store.reviewFeedback(record.id, "useful"));
  const history = async (authorization: string) =>
    (await request("feedback", { headers: { authorization } })).json();
  assert.deepEqual(await history(other), { reports: [] });
  assert.deepEqual(await history(owner), { reports: [{
    receipt, createdAt: record.createdAt, platform: "threads", status: "useful", label: "slop",
  }] });
  assert.equal((await request("feedback", { headers: { authorization: "Bearer missing" } })).status, 401);
  assert.equal(await store.version(), 0);
});

test("the shared limit rejects a busy address before touching the database", async () => {
  const keys: string[] = [];
  const DB = { prepare() { throw new Error("database used"); } } as unknown as D1Database;
  const env = { DB, API_LIMIT: { async limit({ key }: { key: string }) { keys.push(key); return { success: false }; } } };
  const call = (path: string) => worker.fetch(new Request("https://example.test" + path,
    { headers: { "cf-connecting-ip": "192.0.2.1" } }), env, {});
  const limited = await call("/v1/delta?since=0");
  assert.equal(limited.status, 429);
  assert.deepEqual(await limited.json(), { error: "rate_limited" });
  assert.equal((await call("/health")).status, 200);
  assert.deepEqual(keys, ["192.0.2.1"]);
});
