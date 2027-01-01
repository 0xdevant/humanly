import { test } from "node:test";
import assert from "node:assert/strict";
import { coerceSettings, DEFAULT_SETTINGS } from "../../shared/src/settings.js";
import { examplePost, setLanguage, t, translateReason } from "./i18n.js";
import { messages } from "./messages.js";
import { detectMarkers, templatePoints } from "../../shared/src/scoring/templates.js";

test("Chrome language fallback covers regional variants and keeps a manual override", () => {
  for (const [browser, preferred] of Object.entries({
    "zh-HK": "zh-Hant", "zh-TW": "zh-Hant", "zh-Hant": "zh-Hant", "zh-CN": "zh-Hans",
    "zh-SG": "zh-Hans", "es-MX": "es", "ja-JP": "ja", "fr": "en",
  })) {
    assert.equal(setLanguage("auto", browser), preferred);
    assert.equal(templatePoints(detectMarkers(examplePost())), 30);
  }
  assert.equal(setLanguage("es", "zh-HK"), "es");
  assert.equal(coerceSettings({ language: "unknown" }).language, DEFAULT_SETTINGS.language);
  assert.equal(coerceSettings({ language: "zh-Hant" }).language, "zh-Hant");
});

test("translations preserve all interpolation slots, evidence and literal user text", () => {
  for (const [key, strings] of Object.entries(messages)) {
    assert.equal(strings.length, 4);
    for (const text of strings) {
      assert.ok(text.trim());
      assert.equal(text.includes("{0}"), key.includes("{0}"), key);
    }
  }
  setLanguage("zh-Hant", "en");
  assert.equal(translateReason("Template cues · “記得點讚收藏”"), "範本線索 · “記得點讚收藏”");
  assert.equal(translateReason("Template cues · Unfilled draft field, “I hope this helps”"), "範本線索 · 未填寫的草稿欄位, “I hope this helps”");
  assert.equal(t("Unmute {0}", "$&"), "取消靜音 $&");
  assert.equal(t("__proto__"), "__proto__");
  assert.equal(t("custom reply"), "custom reply");
});
