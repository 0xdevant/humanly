import { test } from "node:test";
import assert from "node:assert/strict";
import { resolvePostId } from "./x.js";
import { xAdapter } from "./x.js";
import { threadsAdapter } from "./threads.js";
import { adapterFor } from "./index.js";

test("the timestamp permalink wins over an earlier quoted-tweet link", () => {
  // The bug this guards: when a reply quotes another tweet, the quoted link
  // often appears first in the DOM. Taking it would attribute the reply to the
  // quoted post and group unrelated replies under one parent.
  const id = resolvePostId("/alice/status/222", ["/someoneelse/status/111", "/alice/status/222"]);
  assert.equal(id, "222");
});

test("falls back to any status link when the timestamp anchor is missing", () => {
  assert.equal(resolvePostId(null, ["/alice/status/333"]), "333");
  assert.equal(resolvePostId(undefined, ["/bob/status/444?s=20"]), "444");
});

test("non-numeric and malformed hrefs are rejected", () => {
  assert.equal(resolvePostId("/alice/status/not-a-number", []), null);
  assert.equal(resolvePostId("/alice/photo/1", []), null);
  assert.equal(resolvePostId(null, [null, "", "/x"]), null);
});

test("query strings and fragments are stripped", () => {
  assert.equal(resolvePostId("/alice/status/555?ref_src=twsrc", []), "555");
  assert.equal(resolvePostId("/alice/status/666/photo/1", []), "666");
});

test("adapters claim only their own hosts", () => {
  for (const host of ["x.com", "www.x.com", "twitter.com"]) {
    assert.equal(adapterFor(host), xAdapter, host);
  }
  for (const host of ["threads.com", "www.threads.com", "threads.net"]) {
    assert.equal(adapterFor(host), threadsAdapter, host);
  }
  for (const host of ["example.com", "notx.com", "x.com.evil.net"]) {
    assert.equal(adapterFor(host), null, host);
  }
});
