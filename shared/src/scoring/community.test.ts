import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DEFAULT_SETTINGS, effectiveWeights } from "../settings.js";
import { scorePost } from "./score.js";

interface Pair {
  id: string;
  language: string;
  why: string;
  parent?: string;
  flag: string;
  keep: string;
}

const examples = JSON.parse(readFileSync(new URL("../../../community/examples.json", import.meta.url), "utf8")) as Pair[];
const { threshold, web3Mode } = DEFAULT_SETTINGS;
const weights = effectiveWeights(DEFAULT_SETTINGS);

test("public examples have unique names, explanations and fictional text only", () => {
  assert.ok(Array.isArray(examples) && examples.length > 0);
  assert.equal(new Set(examples.map(pair => pair.id)).size, examples.length);
  for (const pair of examples) {
    assert.match(pair.id, /^[a-z0-9-]+$/);
    assert.notEqual(pair.flag, pair.keep);
    for (const key of ["id", "language", "why", "flag", "keep"] as const) {
      assert.ok(Object.hasOwn(pair, key), pair.id + " needs " + key);
    }
    for (const [key, value] of Object.entries(pair)) {
      assert.ok(["id", "language", "why", "parent", "flag", "keep"].includes(key), "Unexpected field " + key);
      assert.ok(typeof value === "string" && value.trim() && value.length <= 2000);
      // Basic guardrails only. A reviewer must still check for personal details.
      assert.doesNotMatch(value, /@|https?:\/\/|\d{10,}/iu, "Remove identifiers and links from " + pair.id);
    }
  }
});

for (const pair of examples) {
  for (const expected of ["flag", "keep"] as const) {
    test(pair.id + " · " + expected, t => {
      const result = scorePost({
        platform: "x", id: "reply", authorId: "writer", author: {}, text: pair[expected],
        parent: pair.parent ? { id: "parent", authorId: "other", text: pair.parent } : undefined,
      }, { siblings: [], web3Mode }, { weights });
      const hits = result.hits.map(hit => hit.id).join(", ") || "no matches";
      t.diagnostic(result.value + "/100 at threshold " + threshold + " · " + hits);
      assert.equal(result.value >= threshold, expected === "flag", pair.why);
    });
  }
}
