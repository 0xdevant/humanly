import { test } from "node:test";
import assert from "node:assert/strict";
import { ReferralQueue } from "./referral.js";
import type { Post } from "../../../shared/src/types/post.js";
import type { Score } from "../../../shared/src/types/score.js";

const post = (id: string, withParent = true): Post => ({
  id,
  platform: "x",
  authorId: `a${id}`,
  text: "some reply",
  author: {},
  ...(withParent ? { parent: { id: "p", authorId: "op", text: "parent" } } : {}),
});

const score = (value: number): Score => ({
  value,
  band: value >= 70 ? "farmed" : value >= 35 ? "uncertain" : "clean",
  hits: [],
});

const noop = async () => {};

test("only the uncertain band is referred", () => {
  // Paying to re-decide something the local pass already resolved is waste.
  const q = new ReferralQueue(noop);
  assert.equal(q.offer(post("1"), score(10)), false, "clean must not be referred");
  assert.equal(q.offer(post("2"), score(50)), true, "uncertain must be referred");
  assert.equal(q.offer(post("3"), score(90)), false, "farmed must not be referred");
});

test("a post without a parent is never referred", () => {
  // The judge's central question is whether the reply engages with what it
  // replies to. With no parent there is nothing to answer.
  assert.equal(new ReferralQueue(noop).offer(post("1", false), score(50)), false);
});

test("the same post is never referred twice", () => {
  const q = new ReferralQueue(noop);
  assert.equal(q.offer(post("1"), score(50)), true);
  assert.equal(q.offer(post("1"), score(50)), false);
});

test("referrals are capped per minute", () => {
  // An infinite feed with an unbounded queue is an unbounded bill.
  const q = new ReferralQueue(noop, { ratePerMinute: 3, concurrency: 1 });
  for (let i = 0; i < 10; i++) q.offer(post(String(i)), score(50));
  assert.ok(q.queued > 0, "excess referrals must queue rather than fire");
});

test("stop clears the queue and refuses further referrals", async () => {
  let calls = 0;
  const q = new ReferralQueue(async () => {
    calls++;
  }, { concurrency: 1, ratePerMinute: 1 });

  for (let i = 0; i < 5; i++) q.offer(post(String(i)), score(50));
  q.stop();

  assert.equal(q.queued, 0);
  assert.equal(q.offer(post("new"), score(50)), false);
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(calls <= 1, `should not keep grading after stop, got ${calls}`);
});

test("a failing grade does not stall the queue", async () => {
  let attempts = 0;
  const q = new ReferralQueue(async () => {
    attempts++;
    throw new Error("upstream down");
  }, { concurrency: 1, ratePerMinute: 60 });

  for (let i = 0; i < 3; i++) q.offer(post(String(i)), score(50));
  await new Promise((r) => setTimeout(r, 30));

  assert.equal(attempts, 3, "every queued referral should still be attempted");
  assert.equal(q.queued, 0);
});

test("concurrency is bounded", async () => {
  let peak = 0;
  let active = 0;
  const q = new ReferralQueue(
    async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
    },
    { concurrency: 2, ratePerMinute: 60 },
  );

  for (let i = 0; i < 6; i++) q.offer(post(String(i)), score(50));
  await new Promise((r) => setTimeout(r, 60));

  assert.ok(peak <= 2, `concurrency exceeded: peak ${peak}`);
});

test("rate-limited work resumes without another mutation and reset cancels pending work", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1 });
  const sent: string[] = [];
  const queue = new ReferralQueue(async p => { sent.push(p.id); }, { ratePerMinute: 1 });
  queue.offer(post("1"), score(50));
  queue.offer(post("2"), score(50));
  assert.equal(queue.offer(post("3"), score(50)), false);
  t.mock.timers.tick(60_000);
  assert.deepEqual(sent, ["1", "2"]);
  queue.offer(post("4"), score(50));
  queue.reset();
  t.mock.timers.tick(60_000);
  assert.deepEqual(sent, ["1", "2"]);
  assert.equal(queue.queued, 0);
});

test("a visible restriction marker on either post blocks both queues", () => {
  const q = new ReferralQueue(noop, { accept: () => true });
  const p = post("1");
  assert.equal(q.offer({ ...p, restricted: true }, score(50)), false);
  assert.equal(q.offer({ ...p, parent: { ...p.parent!, restricted: true } }, score(90)), false);
});
