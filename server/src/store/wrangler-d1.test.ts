import { test } from "node:test";
import assert from "node:assert/strict";
import { inline, literal } from "./wrangler-d1.js";

/**
 * Wrangler's CLI has no parameter binding, so triage inlines values into SQL —
 * and some of those values are contributor-supplied reply text. This is the one
 * place in the project where a quoting mistake is an injection, so the rule is
 * pinned rather than trusted.
 */

test("a quote in contributed text is escaped, not terminated", () => {
  assert.equal(literal("it's fine"), "'it''s fine'");
});

test("an injection attempt in reply text stays a string", () => {
  const hostile = "'); DROP TABLE blocklist; --";
  const sql = inline("INSERT INTO t (x) VALUES (?)", [hostile]);

  assert.equal(sql, "INSERT INTO t (x) VALUES ('''); DROP TABLE blocklist; --')");
  // Everything after the opening quote is inside one literal: the payload's own
  // quote was doubled, so it never closes the string it is trying to escape.
  assert.equal(sql.split("'").length % 2, 1, "quotes must balance");
});

test("backslashes are not special in SQLite literals and are left alone", () => {
  // Escaping them, as one would for MySQL, would corrupt the stored text.
  assert.equal(literal("a\\'b"), "'a\\''b'");
});

test("null and undefined become NULL rather than the string 'null'", () => {
  assert.equal(literal(null), "NULL");
  assert.equal(literal(undefined), "NULL");
});

test("numbers are inlined bare, and non-finite ones are refused", () => {
  assert.equal(literal(42), "42");
  assert.equal(literal(-1.5), "-1.5");
  assert.throws(() => literal(Number.NaN));
  assert.throws(() => literal(Number.POSITIVE_INFINITY));
});

test("placeholders are filled left to right", () => {
  assert.equal(
    inline("SELECT * FROM t WHERE a = ? AND b = ?", ["x", 2]),
    "SELECT * FROM t WHERE a = 'x' AND b = 2",
  );
});

/**
 * A count mismatch means the query and its values have drifted apart. Silently
 * filling what it can would produce a valid statement against the wrong data,
 * which on the listing path means listing the wrong account.
 */
test("a placeholder/value mismatch throws rather than guessing", () => {
  assert.throws(() => inline("SELECT ?", []));
  assert.throws(() => inline("SELECT ?", ["a", "b"]));
});

test("JSON columns survive a round trip through escaping", () => {
  const observations = JSON.stringify([{ replyText: "he said 'gm' twice", localScore: 90 }]);
  const sql = inline("UPDATE candidates SET observations = ?", [observations]);

  const inner = sql.slice(sql.indexOf("'") + 1, sql.lastIndexOf("'"));
  assert.deepEqual(JSON.parse(inner.replace(/''/g, "'")), JSON.parse(observations));
});
