import { ensureToken, forgetToken } from "./account.js";
import { feedbackHistory, sendFeedback } from "./feedback.js";
import { draftFor } from "../content/feedback.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { getSettings, migrateSettings, patchSettings } from "../storage.js";
import { ENDPOINTS } from "../config.js";
import { contributeEvidence } from "./contribute.js";
import { DEFAULT_SETTINGS } from "../../../shared/src/settings.js";

function storage() {
  const data: Record<string, unknown> = {};
  return {
    data,
    async get(key: string) { return { [key]: data[key] }; },
    async set(values: Record<string, unknown>) { Object.assign(data, values); },
    async remove(key: string) { delete data[key]; },
  };
}

function mockStorage() {
  const areas = { local: storage(), sync: storage() };
  Object.assign(globalThis, { chrome: { storage: areas } });
  return areas;
}

test("migrate mutes locally without inheriting remote consent", async () => {
  const { sync, local } = mockStorage();
  sync.data.settings = { localBlocklist: ["reader"], llmGrading: true, contribute: true, threshold: 31 };
  await migrateSettings();
  assert.deepEqual(sync.data, {});
  assert.deepEqual(await getSettings(), { ...DEFAULT_SETTINGS, localBlocklist: ["reader"], threshold: 31 });
  await Promise.all([patchSettings({ llmGrading: true }), patchSettings({ web3Mode: false })]);
  assert.deepEqual(local.data.settings, { ...DEFAULT_SETTINGS,
    web3Mode: false, localBlocklist: ["reader"], threshold: 31 });
  assert.deepEqual(sync.data, {});
});

test("consent without a saved model revision is ignored without disabling direct models or community tools", async () => {
  const { local } = mockStorage();
  local.data.settings = { ...DEFAULT_SETTINGS, llmGrading: true, contribute: true, threshold: 32 };
  assert.deepEqual(await getSettings(), { ...DEFAULT_SETTINGS, contribute: true, threshold: 32 });
  await patchSettings({ web3Mode: false });
  assert.equal((await getSettings()).llmGrading, false);
  local.data.settings = { ...DEFAULT_SETTINGS, llmGrading: true, analysisTarget: crypto.randomUUID() };
  assert.equal((await getSettings()).llmGrading, true);
});

test("an interrupted upgrade never loses preferences or overwrites newer local settings", async () => {
  const { sync, local } = mockStorage();
  sync.data.settings = { enabled: false };
  local.set = async () => { throw new Error("quota"); };
  await assert.rejects(migrateSettings());
  assert.deepEqual(sync.data.settings, { enabled: false });
  local.data.settings = { threshold: 41 };
  await migrateSettings();
  assert.equal((await getSettings()).threshold, 41);
  assert.deepEqual(sync.data, {});
});

const request = {
  parentId: "1", parentText: "original", replyText: "reply",
  localSignals: ["local reason"], localScore: 45,
};

test("community submissions share one installation token", async () => {
  const {local} = mockStorage();
  const calls: string[] = [];
  const send: typeof fetch = async (url, init) => {
    calls.push(String(url));
    if (url === ENDPOINTS.accounts) return Response.json({token:"device"});
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer device");
    return Response.json({ queued:true });
  };
  const submit = () => contributeEvidence({ ...request, platform:"x", accountId:"1", localScore:72 }, send);
  await Promise.all([submit(), submit()]);
  assert.deepEqual(calls, [ENDPOINTS.accounts, ENDPOINTS.contribute, ENDPOINTS.contribute]);
  assert.deepEqual(local.data, {"auth-token":"device"});
});

test("manual reports minimize the draft and send only an approved example and credential", async () => {
  const { local, sync } = mockStorage();
  assert.deepEqual(await feedbackHistory(), { reports: [] });
  const post = { id: "private-id", authorId: "id", authorHandle: "person", author: {},
    platform: "x" as const, text: "Hi @user https://example.org?secret=1 contact@example.org",
    parent: { id: "parent", authorId: "them", text: "Hey @reply" } };
  assert.equal(draftFor({ ...post, text: "x".repeat(1999) + "🙂" }, 5)?.text, "x".repeat(1999));
  assert.equal(draftFor({ ...post, restricted: true }, 10), null);
  assert.equal(draftFor({ ...post, parent: { ...post.parent, restricted: true } }, 10), null);
  const draft = draftFor(post, 0);
  assert.deepEqual(draft, { platform: "x", localScore: 0, text: "Hi [@] [link] [email]", parentText: "Hey [@]" });
  const example = { ...draft, label: "slop", reason: "generic", patternVersion: 3 };
  const calls: string[] = [];
  const send: typeof fetch = async (url, init) => {
    calls.push(String(url));
    if (url === ENDPOINTS.accounts) return Response.json({ token: "new-device" });
    assert.equal(init?.credentials, "omit");
    assert.equal(init?.cache, "no-store");
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer new-device");
    assert.deepEqual(JSON.parse(String(init?.body)), example);
    return Response.json({ receipt: "0123456789ab", duplicate: false }, { status: 202 });
  };
  assert.deepEqual(await sendFeedback({ ...example, url: "bad" }, send), { ok: false, error: "invalid" });
  assert.deepEqual(calls, []);
  assert.deepEqual(await sendFeedback(example, send), { ok: true, receipt: "0123456789ab", duplicate: false });
  assert.deepEqual(calls, [ENDPOINTS.accounts, ENDPOINTS.feedback]);
  assert.deepEqual(sync.data, {});
  assert.deepEqual(local.data, { "auth-token": "new-device" });
  assert.equal((await getSettings()).contribute, false);
});

const report = { platform: "x", localScore: 5, text: "Sample reply", parentText: "Sample post",
  label: "slop", reason: "generic", patternVersion: 3 };

test("a rejected token is replaced on the next submission", async () => {
  for (const submit of [
    (send: typeof fetch) => sendFeedback(report, send),
    (send: typeof fetch) => contributeEvidence({ ...request, platform: "x", accountId: "1" }, send),
  ]) {
    const { local } = mockStorage();
    local.data["auth-token"] = "stale";
    const send: typeof fetch = async (url, init) => {
      if (url === ENDPOINTS.accounts) return Response.json({ token: "fresh" });
      if (new Headers(init?.headers).get("authorization") !== "Bearer fresh") return new Response(null, { status: 401 });
      return Response.json({ receipt: "0123456789ab", duplicate: false }, { status: 202 });
    };
    assert.equal((await submit(send)).ok, false);
    assert.deepEqual(local.data, {});
    assert.equal((await submit(send)).ok, true);
    assert.deepEqual(local.data, { "auth-token": "fresh" });
  }
});

test("a late rejection keeps a token that was already replaced", async () => {
  const { local } = mockStorage();
  local.data["auth-token"] = "stale";
  await sendFeedback(report, async () => {
    local.data["auth-token"] = "fresh";
    return new Response(null, { status: 401 });
  });
  assert.deepEqual(local.data, { "auth-token": "fresh" });
});

test("a slow removal cannot delete a token created after it", async () => {
  const { local } = mockStorage();
  local.data["auth-token"] = "stale";
  const read = local.get.bind(local);
  let release = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  let first = true;
  local.get = async key => {
    const value = await read(key);
    if (first) { first = false; await held; }
    return value;
  };
  const removal = forgetToken("stale");
  const signup = ensureToken(async () => Response.json({ token: "fresh" }));
  await new Promise(resolve => setImmediate(resolve));
  release();
  await removal;
  assert.deepEqual(await signup, { token: "fresh" });
  assert.deepEqual(local.data, { "auth-token": "fresh" });
});

test("history drops a rejected token without creating an account", async t => {
  const { local } = mockStorage();
  local.data["auth-token"] = "stale";
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    calls.push(url);
    return new Response(null, { status: 401 });
  });
  await assert.rejects(feedbackHistory());
  assert.deepEqual(calls, [ENDPOINTS.feedback]);
  assert.deepEqual(local.data, {});
  assert.deepEqual(await feedbackHistory(), { reports: [] });
  assert.equal(calls.length, 1);
});

test("a busy signup is reported as busy, and other failures as unavailable", async () => {
  for (const [status, error] of [[429, "busy"], [503, "unavailable"]] as const) {
    const { local } = mockStorage();
    assert.deepEqual(await sendFeedback(report, async () => new Response(null, { status })), { ok: false, error });
    assert.deepEqual(local.data, {});
  }
});
