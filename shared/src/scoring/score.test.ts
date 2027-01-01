import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreThread } from "./score.js";
import { maxPoints, SIGNALS } from "./registry.js";
import { BAND_THRESHOLDS, needsJudge } from "../types/score.js";
import type { Post } from "../types/post.js";

const post = (id: string, authorId: string, text: string): Post => ({
  id,
  platform: "x",
  authorId,
  text,
  author: {},
  parent: { id: "p1", authorId: "op", text: "Season 1 rewards are claimable." },
});

const TEMPLATE = "This is exactly the kind of alpha that separates real builders from tourists";

test("a token-swapped swarm scores into the farmed band", () => {
  const replies = [
    post("1", "a", `${TEMPLATE}. $TIA changes everything.`),
    post("2", "b", `${TEMPLATE}. $AVAIL changes everything.`),
    post("3", "c", `${TEMPLATE}. $EIGEN changes everything!`),
    post("4", "d", `${TEMPLATE}. $CELE changes everything.`),
  ];
  const scores = scoreThread(replies);

  for (const reply of replies) {
    const score = scores.get(reply.id)!;
    assert.equal(score.band, "farmed", `${reply.id} scored ${score.value}`);
    assert.ok(score.hits.length > 0, "a score must always carry its reasons");
  }
});

test("substantive disagreement in the same thread stays clean", () => {
  const replies = [
    post("1", "a", `${TEMPLATE}. $TIA changes everything.`),
    post("2", "b", `${TEMPLATE}. $AVAIL changes everything.`),
    post("3", "c", `${TEMPLATE}. $EIGEN changes everything!`),
    post("9", "z", "Claim page throws a nonce error on Firefox but works on Chrome. Anyone else?"),
  ];
  const scores = scoreThread(replies);

  assert.equal(scores.get("9")!.band, "clean");
  assert.equal(scores.get("9")!.value, 0);
  assert.equal(scores.get("1")!.band, "farmed");
});

test("every hit carries user-facing evidence", () => {
  const replies = [
    post("1", "a", `${TEMPLATE}. $TIA changes everything.`),
    post("2", "b", `${TEMPLATE}. $AVAIL changes everything.`),
    post("3", "c", `${TEMPLATE}. $EIGEN changes everything!`),
  ];
  for (const hit of scoreThread(replies).get("1")!.hits) {
    assert.ok(hit.evidence.length > 10, `evidence too thin: "${hit.evidence}"`);
    assert.doesNotMatch(
      hit.evidence,
      /\bAI\b|GPT|ChatGPT/i,
      "evidence must describe observed behaviour, not claim authorship",
    );
  }
});

test("hits are ordered strongest first", () => {
  const replies = [
    post("1", "a", `${TEMPLATE}. $TIA changes everything.`),
    post("2", "b", `${TEMPLATE}. $AVAIL changes everything.`),
    post("3", "c", `${TEMPLATE}. $EIGEN changes everything!`),
  ];
  const { hits } = scoreThread(replies).get("1")!;
  const points = hits.map((h) => h.points);
  assert.deepEqual(points, [...points].sort((a, b) => b - a));
});

test("only the uncertain band is referred to the judge", () => {
  assert.equal(needsJudge({ value: 10, band: "clean", hits: [] }), false);
  assert.equal(needsJudge({ value: 50, band: "uncertain", hits: [] }), true);
  assert.equal(needsJudge({ value: 90, band: "farmed", hits: [] }), false);
});

test("coordination alone can reach the farmed band", () => {
  const coordination = SIGNALS.filter((s) => s.family === "coordination");
  assert.ok(
    maxPoints(coordination) >= BAND_THRESHOLDS.farmed,
    "the validated family must be able to stand on its own evidence",
  );
});

test("reordered praise requires distinct accounts and vocabulary absent from the parent", () => {
  const parent = { id: "topic", authorId: "op", text: "Visiting coastal towns near Boston this spring" };
  const messages = [
    "Excellent planning, wonderful results and brilliant support for local musicians every weekend.",
    "Great musicians played every weekend with wonderful planning and brilliant results from local support.",
    "Brilliant results for local musicians every weekend, thanks for the wonderful support and planning.",
  ];
  const replies = messages.map((text, i) => ({ ...post(String(i), String(i), text), parent }));
  const hits = (posts: Post[]) => [...scoreThread(posts).values()].filter(
    s => s.hits.some(h => h.id === "coordination.shared_praise"));
  assert.equal(hits(replies).length, 3);
  assert.equal(hits(replies.slice(1)).length, 0);
  assert.equal(hits(replies.map(p => ({ ...p, authorId: "one" }))).length, 0);
  assert.equal(hits(replies.map(p => ({ ...p, parent: { ...parent, text: messages[0]! } }))).length, 0);
  assert.equal(hits(replies.map(p => ({ ...p, text: messages[0]! }))).length, 0, "a lexical swarm counts once");
});

test("an occasion in the parent only discounts shared wording in its own thread", () => {
  const occasion = "Happy community garden anniversary!";
  const parent = { id: "garden", text: occasion, authorId: "op" };
  const greetings = ["my friends", "neighbours", "everyone"].map((name, i) =>
    ({ ...post(String(i), String(i), occasion + " " + name), parent }));
  const copied = greetings.map(reply => ({ ...reply, parent: undefined }));
  const swarms = (rows: Post[]) => Array.from(scoreThread(rows).values())
    .filter(s => s.hits.some(h => h.id === "coordination.reply_swarm")).length;
  assert.equal(swarms(copied), 3);
  assert.equal(swarms(greetings), 0);
  assert.equal(swarms(copied), 3, "no parent wording leaks across page changes");
  assert.equal(swarms(greetings.map((r, i) => i ? r : { ...r, parent: undefined })), 3);
  assert.equal(swarms(greetings.map(r => ({
    ...r, text: occasion + " See my page to reserve a private tour for your school group today.",
  }))), 3, "added duplicate advertising still counts");
});
