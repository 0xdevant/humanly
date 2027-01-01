import { test } from "node:test";
import assert from "node:assert/strict";
import { hasReplyEcho } from "./reply-echo.js";

const parent = "The library opens earlier on Saturday so commuters can return books before work.";
const echo = "Well said! The library opens earlier on Saturday so commuters can return books. What do you think?";

test("matches complete, grounded echoes in English and Simplified Chinese", () => {
  assert.ok(hasReplyEcho(echo, parent));
  assert.ok(hasReplyEcho("非常認同你的觀點。圖書館提早開門，方便上班族在上班前歸還圖書。你覺得呢？",
    "讓圖書館提早開門，方便上班族在上班前還書。"));
  assert.ok(hasReplyEcho("说得太好了！上班时间延后半小时，就能避开早上的人潮。大家怎么看？",
    "公司把上班时间延后半小时，我终于可以避开早上的人潮。"));
});
test("abstains on missing context, thin parents and unrelated topics", () => {
  for (const source of [undefined, "library opens", "The committee just changed the price of apples and oranges."]) {
    assert.equal(hasReplyEcho(echo, source), false);
  }
});
test("abstains for missing steps, quoted examples, new information and specific questions", () => {
  for (const reply of [
    echo.replace("opens", "never opens"), echo.slice(11), echo.replace("What do you think?", ""),
    echo.replace("What do you think?", "Is it open this Saturday?"),
    echo.replace("books.", "books at 7."), echo.replace("books.", "books. I work next door."),
    "“" + echo + "”", "> " + echo, "Well said! Good idea. Thoughts?",
    "Well said! The library opens earlier on Saturday. We still need ramps. Thoughts?",
  ]) assert.equal(hasReplyEcho(reply, parent), false, reply);
});
