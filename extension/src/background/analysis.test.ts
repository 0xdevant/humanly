import { test } from "node:test";
import assert from "node:assert/strict";
import { routeGrade } from "./analysis.js";
import { getSettings, patchSettings, PROFILE_KEY } from "../storage.js";
import { analyze, normalizeBase, permissionFor, PRESETS, validateModel, type Profile, type Preset } from "../model.js";
import type { GradeRequest } from "./grade.js";

const request: GradeRequest = {
  parentText: "When does the library open?", replyText: "Nine.",
  localScore: 47,
};
const profile: Profile = {
  revision: "12345678-1234-1234-1234-123456789abc", preset: "custom",
  model: "test-model", base: "https://api.example.org:443/v1", key: "sample-private-key",
  instructions: "Mention relevance.",
};
const sample = JSON.stringify({ score: 12, reasons: ["Answered the question"] });

function setup(allowed = true) {
  const store: Record<string, unknown> = {};
  let locked = false;
  const local = {
    async get(keys: string | string[]) {
      return Object.fromEntries([keys].flat().map(k => [k, store[k]]));
    },
    async setAccessLevel(opts: { accessLevel: string }) { locked = opts.accessLevel === "TRUSTED_CONTEXTS"; },
    async set(values: Record<string, unknown>) {
      if (values[PROFILE_KEY]) assert.ok(locked);
      Object.assign(store, values);
    },
  };
  Object.assign(globalThis, { chrome: { storage: { local }, permissions: { contains: async () => allowed } } });
  return store;
}

test("custom endpoints require HTTPS except explicit loopback hosts", () => {
  for (const base of ["http://example.org", "http://localhost.example.org", "http://192.168.1.2:8080",
    "ftp://localhost", "https://host/path?token=a", "https://host#x", "https://user:pass@host",
    "https://*.example.org", "https://example.org/\\example", "file:///tmp/file", "data:text/plain,hello"]) {
    assert.throws(() => normalizeBase(base), base);
  }
  assert.equal(normalizeBase(" https://Example.org:443/v1/ "), "https://example.org/v1");
  assert.equal(permissionFor("http://127.0.0.1:1234/v1"), "http://127.0.0.1/*");
  assert.equal(permissionFor("https://other.example.org:444/abc"), "https://other.example.org/*");
});

test("saved API keys are never reused for a different protocol, path, host or port", () => {
  const saved = { ...profile, base: normalizeBase(profile.base) };
  const draft = { ...profile, key: "", model: "new" };
  assert.equal(validateModel(draft, saved).key, profile.key);
  for (const base of ["https://other.example.org/v1", "https://api.example.org/v2", "https://api.example.org:444/v1"]) {
    assert.equal(validateModel({ ...draft, base }, saved).key, "");
  }
  assert.equal(validateModel({ ...draft, preset: "ollama" }, saved).key, "");
  assert.throws(() => validateModel({ ...draft, preset: "openai", base: PRESETS.openai.base }, saved));
  assert.throws(() => validateModel({ ...draft, model: " " }));
  assert.throws(() => validateModel({ ...draft, key: "ab\ncd" }));
  assert.throws(() => validateModel({ ...draft, instructions: "a".repeat(1501) }));
  assert.throws(() => validateModel({ ...draft, preset: "gemini", model: "../../other" }));
});

const protocols: Record<Preset, [string, string, unknown]> = {
  ollama: ["/api/chat", "authorization", { message: { content: sample } }],
  studio: ["/chat/completions", "authorization", { choices: [{message: {content: sample}}] }],
  openai: ["/chat/completions", "authorization", { choices: [{message: {content: sample}}] }],
  custom: ["/chat/completions", "authorization", { choices: [{message: {content: sample}}] }],
  openrouter: ["/chat/completions", "authorization", { choices: [{message: {content: sample}}] }],
  responses: ["/responses", "authorization", { output: [{type: "reasoning"}, {type: "message", content: [{text: sample}]}] }],
  anthropic: ["/messages", "x-api-key", { content: [{type: "thinking"}, { type: "text", text: sample }] }],
  gemini: ["/models/test-model:generateContent", "x-goog-api-key", { candidates: [{content: {parts: [{text: sample}]}}] }],
};

for (const preset of Object.keys(protocols) as Preset[]) {
  test(preset + " uses its own request, auth and response shape and omits service and account data", async () => {
    setup();
    const [suffix, header, body] = protocols[preset];
    const base = PRESETS[preset].base || normalizeBase(profile.base);
    const result = await analyze({ ...profile, preset, base }, request, async (url, init) => {
      assert.equal(String(url), base + suffix);
      assert.equal(init?.redirect, "error");
      assert.equal(init?.credentials, "omit");
      assert.equal(init?.cache, "no-store");
      const headers = new Headers(init?.headers);
      assert.equal(headers.get(header), (header === "authorization" ? "Bearer " : "") + profile.key);
      assert.equal(headers.has("authorization"), header === "authorization");
      const sent = String(init?.body);
      for (const field of [request.parentText, request.replyText, profile.instructions]) assert.ok(sent.includes(field));
      assert.doesNotMatch(sent, /private-|localScore|localSignals/);
      if (preset === "responses") assert.equal(JSON.parse(sent).store, false);
      return Response.json(body);
    });
    assert.ok(result.ok);
    assert.equal(result.verdict.score, 12);
    assert.equal(result.verdict.verdict, "genuine");
    assert.deepEqual(result.verdict.reasons, ["Answered the question"]);
  });
}

test("private model storage is separate from public settings and new connections require fresh consent", async () => {
  const store = setup();
  const first = await patchSettings({ llmGrading: true }, profile);
  assert.equal(first.llmGrading, false);
  assert.equal((store[PROFILE_KEY] as Profile).revision, first.analysisTarget);
  assert.equal(JSON.stringify(await getSettings()).includes(profile.key), false);
  await patchSettings({ llmGrading: true });
  const changed = await patchSettings({}, { ...profile, key: "next" });
  assert.notEqual(first.analysisTarget, changed.analysisTarget);
  assert.equal(changed.llmGrading, false);
  const reset = await patchSettings({}, null);
  assert.equal(reset.analysisTarget, "none");
  assert.equal(reset.llmGrading, false);
  assert.equal(store[PROFILE_KEY], null);
});

test("legacy settings cannot send a request from an already-open feed", async () => {
  const store = setup();
  store.settings = {llmGrading: true, analysisTarget: "legacy"};
  store["auth-token"] = "legacy-device";
  const result = await routeGrade("legacy", request, async () => assert.fail("unexpected upload"));
  assert.deepEqual(result, {ok:false, kind:"auth"});
});

test("invalid, stale, unconsented and out-of-band requests never reach a provider", async () => {
  const store = setup();
  const settings = await patchSettings({}, profile);
  let calls = 0;
  const send = async () => { calls++; return Response.json({}); };
  const grade = (patch: Partial<GradeRequest> = {}) => routeGrade(settings.analysisTarget, { ...request, ...patch }, send);
  await grade();
  await patchSettings({ llmGrading: true });
  for (const localScore of [34, 70, 50.5, NaN]) await grade({ localScore });
  await grade({ parentText: "" });
  await grade({ replyText: "x".repeat(2001) });
  await routeGrade("legacy", request, send);
  await patchSettings({ enabled: false });
  await grade();
  await patchSettings({ enabled: true });
  delete store[PROFILE_KEY];
  await grade();
  assert.equal(calls, 0);
});

test("revocation, provider errors and outages cannot redirect model requests", async () => {
  for (const status of [0, 401, 402, 403, 429, 500, 503]) {
    const store = setup(status !== 0);
    const settings = await patchSettings({}, profile);
    await patchSettings({ llmGrading: true });
    const calls: string[] = [];
    const result = await routeGrade(settings.analysisTarget, request, async url => {
      calls.push(String(url));
      if (status === 503) throw new Error(profile.key);
      return new Response(profile.key, { status });
    });
    assert.deepEqual(calls, status === 0 ? [] : ["https://api.example.org/v1/chat/completions"]);
    assert.ok(!result.ok && result.kind === "model");
    assert.ok(!result.message.includes(profile.key));
    assert.equal(store["auth-token"], undefined);
  }
});

test("local servers can omit credentials and return a fenced result", async () => {
  setup();
  const result = await analyze({ ...profile, base: "http://localhost:1234/v1/chat/completions", key: "" }, request, async (url, init) => {
    assert.equal(url, "http://localhost:1234/v1/chat/completions");
    assert.equal(new Headers(init?.headers).has("authorization"), false);
    return Response.json({choices:[{message:{content:"\x60\x60\x60json\n" + sample + "\n\x60\x60\x60"}}]});
  });
  assert.ok(result.ok);
});

test("reject malformed model scores, excess content and leaked credentials", async () => {
  setup();
  for (const value of [null, "explanation", {}, {score: 150}, {score: "20"}, {score: -1}, {score: 2.3},
    {reasons: []}, {reasons: [profile.key]}, {reasons: [" "]}, {reasons: ["a".repeat(301)]}, {reasons: [null]},
    {reasons: ["a","b","c","d"]}]) {
    const content = value && typeof value === "object" && Object.keys(value).length
      ? JSON.stringify({score: 50, reasons: ["reason"], ...value}) : JSON.stringify(value);
    const result = await analyze(profile, request, async () => Response.json({choices:[{message:{content}}]}));
    assert.equal(result.ok, false, content);
  }
});

test("a provider cannot hide a valid-looking answer in an oversized response", async () => {
  setup();
  const result = await analyze(profile, request, async () => Response.json({
    choices: [{ message: { content: sample } }], padding: "a".repeat(256 * 1024),
  }));
  assert.equal(result.ok, false);
});
