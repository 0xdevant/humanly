import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCapture } from "./capture.js";
import type { Post } from "../../../shared/src/types/post.js";

const PARENT = { id: "p1", authorId: "h:op", text: "the original post" };

function reply(id: string, over: Partial<Post> = {}): Post {
  return {
    id,
    platform: "threads",
    authorId: `h:user${id}`,
    authorHandle: `user${id}`,
    text: `reply ${id}`,
    author: {},
    parent: PARENT,
    ...over,
  };
}

test("a captured thread carries the parent and every reply", () => {
  const result = buildCapture([reply("a"), reply("b")], "threads.com");
  assert.equal(result.ok, true);
  if (!result.ok) return;

  const thread = result.fixture.threads[0];
  assert.equal(thread.parent, "the original post");
  assert.deepEqual(
    thread.replies.map((r) => r.id),
    ["a", "b"],
  );
});

test("labels start empty so the fixture can be labelled blind", () => {
  const result = buildCapture([reply("a")], "x.com");
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.fixture.threads[0].replies[0]?.swarm, null);
});

/**
 * X appends a "Discover more" block of unrelated recommended posts below the
 * real replies, and there is no stable marker for the boundary. The limit is
 * how a human cuts them off after eyeballing the printed table.
 */
test("limit truncates from the top, keeping document order", () => {
  const result = buildCapture([reply("a"), reply("b"), reply("c")], "x.com", { limit: 2 });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(
    result.fixture.threads[0].replies.map((r) => r.id),
    ["a", "b"],
  );
});

/**
 * X's own verdict, recorded for measurement and kept out of the score. Where it
 * disagrees with us is where the interesting reading is: what the platform
 * catches that we miss is a gap, and what we catch that it misses is the reason
 * the product exists.
 */
test("the platform's section is recorded verbatim", () => {
  const posts = [
    reply("a"),
    reply("b", { section: "Probable spam" }),
    reply("c", { section: "Probable spam" }),
  ];

  const result = buildCapture(posts, "x.com");
  assert.equal(result.ok, true);
  if (!result.ok) return;

  const replies = result.fixture.threads[0].replies;
  assert.equal(replies[0]?.section, undefined);
  assert.equal(replies[1]?.section, "Probable spam");
  assert.deepEqual(result.sections, [
    { name: "replies", count: 1 },
    { name: "Probable spam", count: 2 },
  ]);
});

/**
 * The section breakdown is how the "Discover more" boundary becomes a number
 * rather than something to eyeball — X appends unrelated recommended posts
 * below the real replies and nothing in their text says where the conversation
 * stopped.
 */
test("section counts follow document order, including a repeated heading", () => {
  const posts = [
    reply("a"),
    reply("b", { section: "Probable spam" }),
    reply("c", { section: "Discover more" }),
    reply("d", { section: "Discover more" }),
  ];

  const result = buildCapture(posts, "x.com");
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.sections, [
    { name: "replies", count: 1 },
    { name: "Probable spam", count: 1 },
    { name: "Discover more", count: 2 },
  ]);
});

test("distinct authors are counted, not replies", () => {
  const posts = [reply("a"), reply("b", { authorId: "h:usera" }), reply("c")];
  const result = buildCapture(posts, "x.com");
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.distinctAuthors, 2);
});

/**
 * A reply set without the post it replies to cannot be labelled and cannot be
 * scored for coordination, so refusing is correct — a feed capture would look
 * like a fixture and silently measure nothing.
 */
test("a feed refuses rather than producing a parentless fixture", () => {
  const orphan = reply("a");
  delete orphan.parent;

  const result = buildCapture([orphan], "x.com");
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, "no-parent");
});

test("an empty page refuses", () => {
  const result = buildCapture([], "x.com");
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, "no-posts");
});

/**
 * The captured shape has to be exactly what the labelling and spike harnesses
 * read, or a capture is only discovered to be unusable after the thread has
 * scrolled away.
 */
test("the fixture matches the shape the harnesses consume", () => {
  const result = buildCapture([reply("a")], "threads.com");
  assert.equal(result.ok, true);
  if (!result.ok) return;

  const parsed = JSON.parse(JSON.stringify(result.fixture)) as {
    _note: string;
    threads: { id: string; parent: string; replies: Record<string, unknown>[] }[];
  };

  assert.equal(typeof parsed._note, "string");
  assert.equal(parsed.threads.length, 1);
  assert.ok(parsed.threads[0]!.id.startsWith("capture-"));
  assert.deepEqual(Object.keys(parsed.threads[0]!.replies[0]!).sort(), [
    "authorId",
    "handle",
    "id",
    "swarm",
    "text",
  ]);
});
