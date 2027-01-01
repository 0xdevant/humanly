import { test } from "node:test";
import assert from "node:assert/strict";
import { detectPageKind, buildThreadView, signatureOf, ScoringPipeline } from "./pipeline.js";
import type { Post } from "../../../shared/src/types/post.js";

const post = (id: string, authorId: string, text: string): Post => ({
  id,
  platform: "x",
  authorId,
  text,
  author: {},
});

test("thread pages are distinguished from feeds", () => {
  assert.equal(detectPageKind("https://x.com/alice/status/1234567890"), "thread");
  assert.equal(detectPageKind("https://www.threads.com/@alice/post/abc123"), "thread");
  assert.equal(detectPageKind("https://x.com/home"), "feed");
  assert.equal(detectPageKind("https://x.com/alice"), "feed");
  assert.equal(detectPageKind("not a url"), "feed");
});

test("on a thread the first post is the parent", () => {
  const posts = [post("1", "op", "original"), post("2", "a", "reply"), post("3", "b", "reply")];
  const view = buildThreadView(posts, "thread");
  assert.equal(view.parent?.id, "1");
  assert.deepEqual(view.replies.map((r) => r.id), ["2", "3"]);
});

test("on a feed there is no parent and nothing is treated as a reply set", () => {
  const posts = [post("1", "a", "one"), post("2", "b", "two")];
  const view = buildThreadView(posts, "feed");
  assert.equal(view.parent, undefined);
  assert.equal(view.replies.length, 2);
});

const TEMPLATE = "This is exactly the kind of alpha that separates real builders from tourists";

test("identical text across a feed is not scored as coordination", () => {
  // Two accounts using the same stock phrase in unrelated conversations is a
  // coincidence, not a swarm. Only a shared parent makes it evidence.
  const posts = [
    post("1", "a", `${TEMPLATE}. $TIA changes everything.`),
    post("2", "b", `${TEMPLATE}. $AVAIL changes everything.`),
    post("3", "c", `${TEMPLATE}. $EIGEN changes everything.`),
  ];
  for (const { score } of new ScoringPipeline().run(posts, "feed")) {
    assert.equal(score.band, "clean");
  }
});

test("the same posts under one parent are scored as coordination", () => {
  const posts = [
    post("0", "op", "Season 1 rewards are claimable."),
    post("1", "a", `${TEMPLATE}. $TIA changes everything.`),
    post("2", "b", `${TEMPLATE}. $AVAIL changes everything.`),
    post("3", "c", `${TEMPLATE}. $EIGEN changes everything.`),
  ];
  const scored = new ScoringPipeline().run(posts, "thread");
  assert.ok(scored.every((s) => s.score.band === "farmed"), "replies should all flag");
});

test("replies are given their parent for context", () => {
  const posts = [post("0", "op", "parent text"), post("1", "a", "a reply")];
  const [reply] = new ScoringPipeline().run(posts, "thread");
  assert.equal(reply?.post.parent?.text, "parent text");
  assert.equal(reply?.post.parent?.authorId, "op");
});

test("an unchanged visible set is not re-scored", () => {
  const pipeline = new ScoringPipeline();
  const posts = [post("0", "op", "parent"), post("1", "a", "reply one")];
  const first = pipeline.run(posts, "thread");
  assert.equal(pipeline.run(posts, "thread"), first, "should return the cached array");
});

test("a changed visible set is re-scored", () => {
  const pipeline = new ScoringPipeline();
  const base = [post("0", "op", "parent"), post("1", "a", "reply one")];
  const first = pipeline.run(base, "thread");
  const grown = [...base, post("2", "b", "reply two")];
  assert.notEqual(pipeline.run(grown, "thread"), first);
});

test("reset drops the cache across SPA navigation", () => {
  const pipeline = new ScoringPipeline();
  const posts = [post("0", "op", "parent"), post("1", "a", "reply")];
  const first = pipeline.run(posts, "thread");
  pipeline.reset();
  assert.notEqual(pipeline.run(posts, "thread"), first);
});

test("signature changes when the visible set changes", () => {
  const a = [post("1", "a", "x"), post("2", "b", "y")];
  assert.equal(signatureOf(a), signatureOf([...a]));
  assert.notEqual(signatureOf(a), signatureOf([...a, post("3", "c", "z")]));
});

/**
 * A regression found in a captured thread. The
 * original post is a video with no text, so extraction returns null for it —
 * there is nothing to score. Taking the first post in document order then made
 * the top *reply* the parent, and every other reply was measured against a
 * reply instead of against the post.
 */
test("the parent is the post the URL points at, not the first one rendered", () => {
  const posts: Post[] = [
    post("111", "a", "a reply that happens to render first"),
    post("999", "op", "the actual original post"),
    post("222", "b", "another reply"),
  ];

  const view = buildThreadView(posts, "thread", "https://x.com/someone/status/999");
  assert.equal(view.parent?.id, "999");
  assert.deepEqual(
    view.replies.map((p) => p.id),
    ["111", "222"],
  );
});

test("a media-only original post yields no parent rather than a wrong one", () => {
  // The OP was not extracted because it has no text. Guessing would attribute
  // a reply's words to the post being replied to.
  const posts: Post[] = [post("111", "a", "first reply"), post("222", "b", "second reply")];

  const view = buildThreadView(posts, "thread", "https://x.com/someone/status/999");
  assert.equal(view.parent, undefined);
  assert.equal(view.replies.length, 2);
});

test("threads permalinks resolve the same way", () => {
  const posts: Post[] = [post("aaa", "a", "reply"), post("DbQyynkjr_g", "op", "the post")];
  const view = buildThreadView(posts, "thread", "https://www.threads.com/@x/post/DbQyynkjr_g");
  assert.equal(view.parent?.id, "DbQyynkjr_g");
});

test("a changed text, author, or focused post invalidates the same ids", () => {
  const pipeline = new ScoringPipeline();
  const posts = [post("10","a","An ordinary post."), post("20","b","Another one.")];
  const initial = pipeline.run(posts, "feed");
  posts[0]!.text = "Nobody is talking about this. Read that again. Follow for more.";
  assert.notEqual(pipeline.run(posts, "feed")[0]!.score.value, initial[0]!.score.value);
  const first = pipeline.run(posts, "thread", "https://x.com/a/status/10");
  const second = pipeline.run(posts, "thread", "https://x.com/b/status/20");
  assert.equal(first[0]!.post.parent?.id, "10");
  assert.equal(second[0]!.post.parent?.id, "20");
  posts[0]!.authorId = "changed";
  assert.equal(pipeline.run(posts, "thread", "https://x.com/b/status/20")[0]!.post.authorId, "changed");
});

test("a textless parent still permits clustering and no fabricated parent", () => {
  const posts = ["1","2","3"].map(id => post(id, id, TEMPLATE));
  const scored = new ScoringPipeline().run([...posts, posts[0]!], "thread", "https://x.com/a/status/4");
  assert.equal(scored.length, 3);
  assert.ok(scored.every(s => !s.post.parent && s.score.band === "farmed"));
});
