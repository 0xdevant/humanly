import { test } from "node:test";
import assert from "node:assert/strict";
import { decide } from "./decide.js";
import { coerceSettings, DEFAULT_SETTINGS, type Settings } from "../../../../shared/src/settings.js";
import type { Post } from "../../../../shared/src/types/post.js";
import type { Score } from "../../../../shared/src/types/score.js";

const post: Post = {
  id: "1",
  platform: "x",
  authorId: "h:farmer",
  authorHandle: "farmer",
  text: "some reply",
  author: {},
};

const score = (value: number): Score => ({
  value,
  band: value >= 70 ? "farmed" : value >= 35 ? "uncertain" : "clean",
  hits: [],
});

const settings = (over: Partial<Settings> = {}): Settings => ({
  ...DEFAULT_SETTINGS,
  ...over,
});

test("a post below threshold is left alone", () => {
  assert.deepEqual(decide(post, score(40), settings({ threshold: 70 })), { kind: "none" });
});

test("a post at threshold is acted on", () => {
  assert.equal(decide(post, score(70), settings({ threshold: 70 })).kind, "collapse");
});

test("action off does nothing regardless of score", () => {
  assert.deepEqual(decide(post, score(100), settings({ action: "off" })), { kind: "none" });
});

test("disabling the extension overrides everything", () => {
  assert.deepEqual(
    decide(post, score(100), settings({ enabled: false, localBlocklist: ["farmer"] })),
    { kind: "none" },
  );
});

test("badge mode badges instead of collapsing", () => {
  assert.equal(decide(post, score(90), settings({ action: "badge" })).kind, "badge");
});

test("a muted account is acted on regardless of score", () => {
  const outcome = decide(post, score(0), settings({ localBlocklist: ["farmer"] }));
  assert.equal(outcome.kind, "collapse");
  assert.equal(outcome.kind === "collapse" && outcome.score.hits[0]?.id, "user.muted");
});

test("muting matches on account id as well as handle", () => {
  assert.equal(decide(post, score(0), settings({ localBlocklist: ["h:farmer"] })).kind, "collapse");
});

test("muting still respects badge mode", () => {
  // Someone running in badge mode asked not to have posts collapsed. Overriding
  // that for muted accounts would be us deciding we know better than they do.
  const outcome = decide(post, score(0), settings({ action: "badge", localBlocklist: ["farmer"] }));
  assert.equal(outcome.kind, "badge");
});

test("the shared blocklist applies only when enabled", () => {
  const list = new Set(["12345"]);
  const numeric = { ...post, authorId: "12345" };
  assert.equal(
    decide(numeric, score(0), settings({ useSharedBlocklist: true }), list).kind,
    "collapse",
  );
  assert.deepEqual(decide(numeric, score(0), settings({ useSharedBlocklist: false }), list), {
    kind: "none",
  });
});

test("a local mute works even with the shared list turned off", () => {
  // The local list is the user's own and has nothing to do with the shared one.
  assert.equal(
    decide(post, score(0), settings({ useSharedBlocklist: false, localBlocklist: ["farmer"] }))
      .kind,
    "collapse",
  );
});

test("an unmuted clean post is untouched", () => {
  assert.deepEqual(decide(post, score(5), settings()), { kind: "none" });
});

test("the shared list cannot mute a provisional identity or recycled handle", () => {
  assert.equal(decide(post, score(0), settings({ useSharedBlocklist: true }), new Set(["h:farmer", "farmer"])).kind, "none");
  const listed = decide({ ...post, authorId: "42" }, score(0), settings({ useSharedBlocklist: true }), new Set(["42"]));
  assert.ok(listed.kind === "collapse" && listed.score.hits[0]?.id === "shared.listed");
  assert.equal(decide(post, score(0), settings({ localBlocklist: ["@Farmer"] })).kind, "collapse");
});

test("flags default to visible without authorizing automatic contributions", () => {
  for (const raw of [undefined, {}, {showReportFlags:"yes"}, {threshold:40}]) {
    assert.equal(coerceSettings(raw).showReportFlags, true);
    assert.equal(coerceSettings(raw).contribute, false);
  }
  assert.equal(coerceSettings({showReportFlags:false}).showReportFlags, false);
  assert.equal(coerceSettings({contribute:true,showReportFlags:false}).contribute, true);
});

test("new installations start with all optional connections disabled", () => {
  assert.equal(settings().useSharedBlocklist, false);
  assert.equal(settings().llmGrading, false);
  assert.equal(settings().contribute, false);
  assert.equal(decide({ ...post, authorId: "42" }, score(0), settings(), new Set(["42"])).kind, "none");
});
