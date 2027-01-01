import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./app.js";
import { MemoryStore } from "./store/memory.js";
import { createAccount, makeAuthenticate } from "./auth.js";
import { list } from "./blocklist-service.js";
import type { BlocklistEntry } from "../../shared/src/blocklist.js";

function realApp() {
  const store = new MemoryStore();
  return {
    store,
    app: createApp({
      authenticate: makeAuthenticate(store),
      store,
      createAccount: () => createAccount(store),
    }),
  };
}

function entry(accountId: string): BlocklistEntry {
  return {
    accountId,
    platform: "x",
    reason: "coordination",
    addedAt: new Date().toISOString(),
    evidence: "swarm",
  };
}

test("GET /v1/delta needs no credentials and returns the list", async () => {
  const { app, store } = realApp();
  await list(store, [entry("1")]);

  const response = await app.request("/v1/delta?since=0");
  assert.equal(response.status, 200);

  const body = (await response.json()) as { entries: unknown[]; full?: boolean };
  assert.equal(body.full, true);
  assert.equal(body.entries.length, 1);
});

test("a garbage since parameter is treated as a first sync, not an error", async () => {
  const { app, store } = realApp();
  await list(store, [entry("1")]);

  const response = await app.request("/v1/delta?since=banana");
  assert.equal(response.status, 200);
  assert.equal(((await response.json()) as { full?: boolean }).full, true);
});

test("the blocklist response is cacheable and open, since it carries nothing private", async () => {
  const { app } = realApp();
  const response = await app.request("/v1/delta?since=0");

  assert.match(response.headers.get("cache-control") ?? "", /max-age=\d+/);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
});

test("public service only exposes health and community endpoints", async () => {
  const { app } = realApp();
  const routes = new Set(app.routes.map(r => r.path).filter(p => !p.includes("*")));
  assert.deepEqual(routes, new Set([
    "/health", "/v1/accounts", "/v1/delta", "/v1/feedback", "/v1/contribute", "/v1/reports",
  ]));
  assert.equal((await app.request("/health")).status, 200);
});

test("community signup issues an installation token for private report history", async () => {
  const { app } = realApp();
  const created = await app.request("/v1/accounts", { method: "POST" });
  assert.equal(created.status, 201);
  assert.equal(created.headers.get("cache-control"), "no-store");
  const {token} = await created.json();
  assert.ok(token);
  const history = await app.request("/v1/feedback", {headers: {authorization: "Bearer " + token}});
  assert.equal(history.status, 200);
  assert.deepEqual(await history.json(), { reports: [] });
});

test("oversized community requests are rejected before storage", async () => {
  const {app, store} = realApp();
  const response = await app.request("/v1/reports", {
    method:"POST", headers:{"content-type":"application/json"},
    body:JSON.stringify({accountId:"1", platform:"x", extra:"x".repeat(33_000)}),
  });
  assert.equal(response.status, 413);
  assert.deepEqual(store.data.reports, {});
});

test("POST /v1/reports queues without listing", async () => {
  const { app, store } = realApp();

  const response = await app.request("/v1/reports", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ platform: "x", accountId: "999" }),
  });

  assert.equal(response.status, 202);
  assert.equal(store.data.reports["999"]?.status, "queued");
  assert.deepEqual(store.data.blocklist, {});
});

test("a malformed report is rejected", async () => {
  const { app } = realApp();
  const response = await app.request("/v1/reports", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ platform: "myspace", accountId: "1" }),
  });
  assert.equal(response.status, 400);
});

test("report intake is rate limited", async () => {
  const { app } = realApp();
  const send = () =>
    app.request("/v1/reports", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "1.2.3.4" },
      body: JSON.stringify({ platform: "x", accountId: "1" }),
    });

  const statuses: number[] = [];
  for (let i = 0; i < 25; i++) statuses.push((await send()).status);

  assert.ok(statuses.includes(429), "a public write path must not be unbounded");
});

test("the blocklist syncs with no authorization header at all", async () => {
  const { app } = realApp();
  const response = await app.request("/v1/delta?since=3");
  assert.equal(response.status, 200);
});
