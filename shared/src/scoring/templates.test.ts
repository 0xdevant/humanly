import { test } from "node:test";
import assert from "node:assert/strict";
import { PATTERN_COUNT, PHRASE_GROUPS, REPLY_STRUCTURES, STRUCTURES, TRANSLATED_GROUPS } from "./patterns.js";
import { detectMarkers, templatePoints } from "./templates.js";
import { scorePost, scoreThread } from "./score.js";
import { DEFAULT_SETTINGS } from "../settings.js";
import type { Post } from "../types/post.js";

const post = (text: string): Post => ({ id: "1", text, authorId: "a", author: {}, platform: "x" });
const score = (text: string, weight = 1) => scorePost(post(text), { siblings: [] },
  { weights: { "content.template_markers": weight } });
const ids = (text: string) => detectMarkers(text).map(m => m.id);

for (const group of PHRASE_GROUPS) {
  test("all " + group.id + " variants match as complete phrases", () => {
    for (const phrase of group.phrases) {
      assert.ok(ids(phrase.toUpperCase() + "!").includes(group.id), phrase);
      for (const sample of ["“" + phrase + "”", "x" + phrase, phrase + "s", phrase + "學"]) {
        assert.ok(!ids(sample).includes(group.id), sample);
      }
    }
  });
}

test("the catalog has unique ids and no repeated phrases", () => {
  const all = [...PHRASE_GROUPS, ...STRUCTURES, ...REPLY_STRUCTURES];
  assert.equal(new Set(all.map(g => g.id)).size, all.length);
  const variants = TRANSLATED_GROUPS.flatMap(g => [...g.es, ...g.zh, ...g.ja]);
  assert.equal(new Set([...PHRASE_GROUPS.flatMap(g => g.phrases), ...variants]).size + STRUCTURES.length + REPLY_STRUCTURES.length, PATTERN_COUNT);
});

const examples = {
  citation_markup: ["The tickets are sold out. :contentReference[oaicite:2]{index=2}", "The tickets are sold out [2]."],
  placeholder: ["Try the new schedule [insert link here].", "Use [link] or replace the name here."],
  keyword: ['Comment "prompt" and I’ll DM you the full playbook.', "Reply when you have time and I will send you the invoice."],
  contrast: ["It’s not just a spreadsheet. It’s a revolution!", "It's not for me. I didn't like it."],
  parallel: ["Stop guessing. Start building.", "Stop when the clock starts."],
  answer: ["The result? Ten times the reach.", "Did you get the result?"],
  cadence: ["No scripts. No plugins. Just results.", "No scripts. Just scripts."],
  list: ["🚀 Faster\n🔥 Better\n📈 Bigger", "🚀 Faster\n🔥 Better"],
  this: ["This. Absolutely this.", "Where did you get this. Please share the link."],
} as const;

for (const { id } of STRUCTURES) {
  test("structure " + id, () => {
    const [yes, no] = examples[id];
    assert.ok(ids(yes).includes(id));
    assert.ok(!ids(no).includes(id));
    assert.deepEqual(ids("“" + yes + "”"), []);
  });
}

test("quotes, links, block quotes, Markdown code and mentions don't bridge matches", () => {
  for (const sample of [
    "let that sink into the sand", "https://example.org/read-that-again",
    "‘read that again’", "'read that again'", "“read that again”", '"read that again"',
    "`read that again`", "> read that again", "```md\nread that again\n```",
    "read @bob that again", "read `code` that again", "read #that again",
    "read. That again", "the conference ended with a great question",
    "I am a gemologist studying engagement rings and reclaiming old ones.",
  ]) assert.deepEqual(ids(sample), [], sample);
  assert.deepEqual(ids("Read that again! Let that sink in. READ THAT AGAIN"), ["emphasis"]);
  assert.deepEqual(ids("Ｈｅｒｅ’s the ki\u200bcker…"), ["tease"]);
  assert.deepEqual(ids("x".repeat(8192) + " Read that again"), []);
});

test("clusters of drafting residue or engagement bait reach the default, with reasons", () => {
  for (const sample of [
    'Reply with “notes” and I’ll send you the document.',
    "Here’s a more casual version of your post. Feel free to tweak it!",
    "As an AI language model, I cannot view that link. I hope this helps.",
    "Nobody is talking about this. Here’s the kicker. Bookmark this thread.",
    "Great question! Here's a comprehensive breakdown of your options. I hope this helps!",
  ]) {
    const result = score(sample);
    assert.ok(result.value >= DEFAULT_SETTINGS.threshold && result.value < 35, sample);
    assert.match(result.hits[0]!.evidence, /Template cues · (?:“|A comment in exchange for a direct message)/);
    assert.deepEqual(score(sample, 0).hits, []);
  }
});

test("ordinary writing, enthusiastic fans, punctuation and language are insufficient", () => {
  for (const sample of [
    "Great question! I'm glad you asked. We fixed it in the March patch.",
    "It’s not about the fee, it’s about the receipt — they lost mine last Thursday.",
    "This changes everything. Read that again. Read that again.",
    "Here’s the thing. A seamless experience is a game changer.",
    "多謝你！我一直都係用轉盤諗食乜，今晚試吓用你個網站先。",
    "Thank you so much sir for this information, it is very helpful for us beginners.",
    "The storm was wild — I went back — the door was gone — then the lights failed.",
  ]) assert.ok(score(sample).value < DEFAULT_SETTINGS.threshold, sample);
  assert.equal(templatePoints(detectMarkers("Read that again! Read that again!")), 3);
  assert.equal(score("Studying how engagement differs between gemstone merchants.").value, 0);
  assert.equal(score("Can you tell me wen airdrop happens this week?").value, 0);
});

test("quoted examples do not become ticker promotions or coordinated copy", () => {
  const replies = ["a", "b", "c"].map(id => ({
    ...post("“Nobody is talking about this. Here's the thing. Follow for more. $USD”"),
    id, authorId: id, parent: { id: "p", authorId: "op", text: "Read this quote." },
  }));
  for (const result of scoreThread(replies).values()) assert.equal(result.value, 0);
  assert.ok(ids("The real constraint isn't speed. It's distribution.").includes("contrast"));
});

test("all localized variants share categories, ignore quoted examples and keep Spanish word boundaries", () => {
  for (const group of TRANSLATED_GROUPS) {
    for (const phrase of [...group.es, ...group.zh, ...group.ja]) {
      assert.ok(ids(phrase).includes(group.id), phrase);
      for (const quote of ["«" + phrase + "»", "「" + phrase + "」", "『" + phrase + "』"]) {
        assert.deepEqual(ids(quote), [], quote);
      }
      assert.ok(score(phrase).value < 25, phrase);
    }
    for (const phrase of group.es) assert.deepEqual(ids("x" + phrase + "s"), []);
  }
  assert.equal(ids("I hope this helps. 希望幫到你。Espero que esto te ayude.").length, 1);
});

for (const [language, positive, control] of [
  ["es", "Nadie está hablando de esto. Léelo otra vez. Guarda este hilo.", "Guarda este hilo para cuando volvamos de vacaciones el jueves."],
  ["zh-Hans", "没有人告诉你的真相，请再读一遍这段文字，记得点赞收藏。", "上次你问我的那本书已经放在图书馆服务台了，希望这对你有帮助。"],
  ["zh-Hant", "沒有人告訴你的真相，請再讀一遍這段文字，記得點讚收藏。", "上次你問我的那本書已經放在圖書館服務台了，希望這對你有幫助。"],
  ["yue", "以下係改寫後嘅版本，語氣照返你平時講嘢咁，可以再幫你改得口語啲。", "我尋日搭車經過嗰度都見到間舖仲開緊，聽日再幫你問下，希望幫到你。"],
  ["ja", "誰も教えてくれない真実。もう一度読んでください。保存して見返してください。", "図書館は土曜日の朝九時から開いています。お役に立てれば幸いです。"],
] as const) {
  test(language + " recognizes combinations and leaves ordinary replies visible", () => {
    assert.equal(score(positive).value, 30);
    assert.ok(score(control).value < 25);
    assert.equal(score(positive, 0).value, 0);
  });
}

test("draft residue needs corroboration and respects quoted or technical examples", () => {
  const hiddenCitation = "\ue200cite\ue202turn0search1\ue202turn0view2\ue201";
  const rawCitation = ":contentReference[oaicite:2]{index=2}";
  for (const token of [hiddenCitation, rawCitation, "[insert your name here]"]) {
    assert.equal(templatePoints(detectMarkers("The ferry leaves at six. " + token)), 3);
    assert.deepEqual(ids("Check this syntax: `" + token + "`"), []);
    assert.deepEqual(ids("Our parser rejects “" + token + "”."), []);
    const combined = "The last ferry leaves at six. " + token + " I hope this helps.";
    assert.equal(score(combined).value, 30);
    assert.equal(score(combined, 0).value, 0);
  }
  assert.deepEqual(ids("https://example.test/" + rawCitation), []);
  assert.deepEqual(ids("Our citation example uses turn0search1 and [1]."), []);
  assert.deepEqual(ids("Not a trend. Not a fad. Just momentum."), ["cadence"]);
  assert.equal(score("Not this week. Not next week. Just after Christmas.").value, 3);
});

test("localized drafting clues stay weak alone and pair with assistant signoffs", () => {
  for (const [clue, outro] of [
    ["我的知識截止日期是 2024 年 6 月。", "希望這對你有幫助！"],
    ["请访问 [在此插入链接] 查询班次。", "希望这对你有帮助。"],
    ["Mi fecha de corte de conocimiento es junio de 2024.", "Espero que esto te ayude."],
    ["購入先はこちらです。[ここにリンクを挿入]", "お役に立てれば幸いです。"],
  ] as const) {
    assert.equal(templatePoints(detectMarkers(clue)), 3);
    assert.equal(templatePoints(detectMarkers(clue + " " + outro)), 30);
  }
  assert.equal(templatePoints(detectMarkers("My knowledge cutoff is June. 我的知識截止日期是六月。")), 3);
});
