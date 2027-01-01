import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryStore } from "./store/memory.js";
import { createAccount, hashToken, makeAuthenticate } from "./auth.js";
import { RateLimiter } from "./ratelimit.js";

test("a token issued by createAccount authenticates to its own account", async () => {
  const store = new MemoryStore();
  const account = await createAccount(store);
  const authenticate = makeAuthenticate(store);

  assert.equal(await authenticate(`Bearer ${account.token}`), account.accountKey);
});

test("the raw token is never stored", async () => {
  const store = new MemoryStore();
  const account = await createAccount(store);

  const dump = JSON.stringify(store.data);
  assert.ok(!dump.includes(account.token), "a store dump must not yield a working credential");
  assert.ok(dump.includes(await hashToken(account.token)));
});

test("accounts are distinct and tokens do not cross over", async () => {
  const store = new MemoryStore();
  const a = await createAccount(store);
  const b = await createAccount(store);
  const authenticate = makeAuthenticate(store);

  assert.notEqual(a.accountKey, b.accountKey);
  assert.equal(await authenticate(`Bearer ${b.token}`), b.accountKey);
});

test("bad authorization headers resolve to null rather than throwing", async () => {
  const store = new MemoryStore();
  const account = await createAccount(store);
  const authenticate = makeAuthenticate(store);

  assert.equal(await authenticate(undefined), null);
  assert.equal(await authenticate(""), null);
  assert.equal(await authenticate("Basic abc"), null);
  assert.equal(await authenticate(account.token), null, "bare token, no scheme");
  assert.equal(await authenticate("Bearer wrong"), null);
});

test("the bearer scheme is matched case-insensitively", async () => {
  const store = new MemoryStore();
  const account = await createAccount(store);
  const authenticate = makeAuthenticate(store);

  assert.equal(await authenticate(`bearer ${account.token}`), account.accountKey);
});

test("the rate limiter allows up to the limit then refuses", () => {
  const limiter = new RateLimiter(3, 1000);
  assert.deepEqual(
    [0, 0, 0, 0].map(() => limiter.allow("ip")),
    [true, true, true, false],
  );
});

test("the rate limit window resets", () => {
  const limiter = new RateLimiter(1, 1000);
  assert.equal(limiter.allow("ip", 0), true);
  assert.equal(limiter.allow("ip", 500), false);
  assert.equal(limiter.allow("ip", 1001), true);
});

test("rate limits are per key", () => {
  const limiter = new RateLimiter(1, 1000);
  assert.equal(limiter.allow("a"), true);
  assert.equal(limiter.allow("b"), true);
  assert.equal(limiter.allow("a"), false);
});
