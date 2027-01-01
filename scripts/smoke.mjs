import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

// Full Chromium in a disposable profile. No login, live platform or API needed.
const dist = resolve("dist");
const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
  headless: true,
  args: ["--disable-extensions-except=" + dist, "--load-extension=" + dist],
});
context.setDefaultTimeout(6000);
const errors = [];
context.on("weberror", e => errors.push(e.error().message));
const bait = "Nobody is talking about this. Here’s the kicker. Bookmark this thread.";
const repeated = "We should document when these samples were collected and how the filters changed.";
const tweet = (id, text, author = "writer" + id) => `
  <article data-testid="tweet" id="t${id}">
    <div data-testid="User-Name">
      <a href="/${author}">${author}</a>
      <a href="/${author}/status/${id}"><time>now</time></a>
    </div>
    <div data-testid="tweetText">${text}</div>
  </article>`;
const screenshots = process.argv.includes("--screenshots");
async function checkTypography(page) {
  const status = await page.evaluate(async () => {
    await document.fonts.ready;
    const wordmark = document.querySelector(".brand, .wordmark");
    return {
      brand: getComputedStyle(wordmark).fontFamily.split(",")[0],
      body: getComputedStyle(document.body).fontFamily.split(",")[0].replaceAll('"', ''),
      loaded: Array.from(document.fonts).filter(f => f.status === "loaded")
        .map(f => f.family.replaceAll('"', '')).sort(),
    };
  });
  assert.deepEqual(status, {
    brand: "Fraunces", body: "Source Sans 3", loaded: ["Fraunces", "Source Sans 3"],
  }, "Bundled fonts for " + page.url());
}

// Check inside controls, since a page without overflow can still wrap a label.
async function checkSettingsLayout(page, locale) {
  for (const width of [320, 360, 380, 400, 401, 480, 481, 550, 551, 820, 821, 900, 1280]) {
    await page.setViewportSize({width, height: 800});
    const problems = await page.evaluate(() => {
      const issues = [];
      if (document.documentElement.scrollWidth > innerWidth) issues.push("horizontal scroll");
      // The browser sizes a select to its longest option. It only cuts text off
      // when our CSS makes it narrower than that.
      const language = document.querySelector("#language");
      const width = language.clientWidth;
      const inline = language.style.cssText;
      language.style.cssText += ";width:max-content!important;max-width:none!important;flex:none!important";
      if (language.clientWidth > width) issues.push("language selector");
      language.style.cssText = inline;
      for (const el of document.querySelectorAll("#muteAdd, #power, .choices span")) {
        const label = document.createRange();
        label.selectNodeContents(el);
        if (label.getBoundingClientRect().height > parseFloat(getComputedStyle(el).lineHeight) + 1 ||
            el.scrollWidth > el.clientWidth || el.parentElement.scrollWidth > el.parentElement.clientWidth) {
          issues.push(el.textContent.trim());
        }
      }
      return issues;
    });
    assert.deepEqual(problems, [], locale + " settings at " + width + "px");
  }
}

async function expectTheme(page, preference, effective) {
  await page.waitForFunction(({ preference, effective }) => {
    const control = document.querySelector('#theme, input[name="theme"]:checked');
    const style = getComputedStyle(document.documentElement);
    const background = effective === "light" ? "rgb(250, 250, 246)" : "rgb(23, 36, 31)";
    return (!control || control.value === preference) &&
      style.colorScheme === effective && style.backgroundColor === background;
  }, { preference, effective });
}

async function checkAppearance(options, popup, tour) {
  const pages = [options, popup, tour];
  const simulateOS = colorScheme => Promise.all(pages.map(page => page.emulateMedia({ colorScheme })));
  const check = (choice, effective) => Promise.all(pages.map(page => expectTheme(page, choice, effective)));
  await simulateOS("dark");
  await check("system", "dark");
  await options.focus('input[name="theme"][value="system"]');
  await options.keyboard.press("ArrowRight");
  await check("light", "light");
  await options.reload();
  await popup.reload();
  await check("light", "light");
  await simulateOS("light");
  await popup.selectOption("#theme", "dark");
  await check("dark", "dark");
  await options.click('label:has(input[name="theme"][value="system"])');
  await check("system", "light");
  await simulateOS("dark");
  await check("system", "dark");
  await simulateOS("light");
  await check("system", "light");
}

async function checkMuteFlow(options) {
  await options.setViewportSize({ width: 320, height: 700 });
  await options.locator("#analysis").evaluate(el => el.scrollIntoView());
  await options.waitForSelector('a[aria-current][href="#analysis"]');
  assert.ok(await options.locator("nav [aria-current]").evaluate(link => {
    const rect = link.getBoundingClientRect();
    const nav = link.parentElement.getBoundingClientRect();
    return nav.left <= rect.left && rect.right <= nav.right;
  }), "Keep the current section visible inside the narrow navigation");
  await options.fill("#muteInput", "@invalid!");
  await options.click("#muteAdd");
  assert.equal(await options.getAttribute("#muteInput", "aria-invalid"), "true");
  assert.match(await options.innerText("#muteError"), /valid handle/);
  await options.fill("#muteInput", "@example");
  assert.equal(await options.innerText("#muteError"), "");
  await options.press("#muteInput", "Enter");
  await options.waitForSelector("#muteList button");
  await options.fill("#muteInput", "EXAMPLE");
  await options.click("#muteAdd");
  assert.equal(await options.innerText("#muteError"), "Already muted");
  assert.equal(await options.locator("#muteList button").count(), 1);
  await options.click("#muteList button");
  await options.waitForSelector("#muteList button", {state: "detached"});
  assert.equal(await options.evaluate(() => document.activeElement.id), "muteInput");
  assert.equal(await options.innerText("#muteError"), "");
  await options.fill("#muteInput", "");
}

async function checkFlags(page, expected) {
  await page.mouse.move(0, 0);
  await page.waitForFunction(n => document.querySelectorAll(".humanly-report").length === n, expected);
  const flags = page.locator(".humanly-report");
  assert.ok(await flags.evaluateAll(buttons => buttons.every(button => {
    const style = getComputedStyle(button);
    const rect = button.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return !button.closest("a") && button.contains(hit) && style.opacity === "1" &&
      style.pointerEvents !== "none" && rect.width >= 24 && rect.height >= 24;
  })), "Flags are visible and clickable without hover");
}

async function waitForCall(path, n = 1) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const count = await context.serviceWorkers()[0].evaluate(
      path => globalThis.calls.filter(call => call === path).length, path);
    if (count >= n) return;
    await new Promise(resolve => setTimeout(resolve, 75));
  }
  assert.fail("Missing call to " + path);
}

try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const origin = new URL(worker.url()).host;
  const reviewerHost = await worker.evaluate(() => {
    const manifest = chrome.runtime.getManifest();
    const sites = manifest.content_scripts.flatMap(cs => cs.matches);
    return new URL(manifest.host_permissions.find(host => !sites.includes(host))).hostname;
  });
  await worker.evaluate(() => {
    globalThis.calls = [];
    globalThis.fetch = async (url, init) => {
      const path = new URL(url).pathname;
      globalThis.calls.push(path);
      if (path === "/api/chat") {
        const payload = JSON.parse(init.body);
        if (globalThis.holdModel) await new Promise(resolve => { globalThis.finishModel = resolve; });
        globalThis.direct = { url, key: new Headers(init.headers).get("authorization"), payload };
        return Response.json({ message: { content: JSON.stringify({score: 5, reasons: ["Specific reply"]}) } });
      }
      if (path === "/v1/accounts") return Response.json({ token: "test-only" });
      if (path === "/v1/feedback") {
        const receipt = "0123456789ab";
        if (init.method !== "POST") return Response.json({ reports: [{
          receipt, platform: "x", label: "useful", status: "useful", createdAt: "2026-12-28T00:00:00Z",
        }] });
        globalThis.example = JSON.parse(init.body);
        if (globalThis.busy) return new Response(null, { status: 429 });
        const duplicate = !!globalThis.duplicate;
        return Response.json({ receipt, duplicate }, { status: duplicate ? 200 : 202 });
      }
      if (path === "/v1/contribute") return Response.json({ queued: true, corroboration: 1 });
      throw new Error("Offline test");
    };
  });
  const calls = () => worker.evaluate(() => globalThis.calls);
  const previewURL = pathToFileURL(resolve("artifacts/try-community-reports.html")).href;
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.protocol === "chrome-extension:" || url.href === previewURL || url.href === pathToFileURL(resolve("artifacts/try-humanly.html")).href) return route.continue();
    if (!["x.com", "www.threads.com"].includes(url.host)) return route.abort();
    const body = url.host === "x.com"
      ? tweet(1, "A report on snow measurements in remote parts of northern California.") +
        tweet(2, bait) + tweet(3, repeated) + tweet(4, repeated) +
        tweet(5, 'A quote <div role="link"><div data-testid="tweetText">' + bait + '</div></div>')
      : `<div data-pressable-container="true">
          <div><a href="/@river">river</a><a href="/@river/post/xyz"><time>now</time></a></div>
          <div><span>${bait}</span></div><div><svg></svg>1345</div>
        </div>`;
    return route.fulfill({ contentType: "text/html", body:
      '<!doctype html><meta charset="utf-8"><style>body{font:16px sans-serif;max-width:580px}article{padding:14px}</style>' + body });
  });
  const options = await context.newPage();
  await options.goto("chrome-extension://" + origin + "/options.html");
  await checkTypography(options);
  await options.waitForFunction(() => document.querySelector("#threshold").value === "25");
  assert.equal(await options.locator("#llmGrading").isChecked(), false);
  assert.equal(await options.locator("#contribute").isChecked(), false);
  assert.equal(await options.isChecked("#showReportFlags"), true);
  assert.equal(await options.isChecked("#useSharedBlocklist"), false);
  for (const locale of ["zh-Hant", "zh-Hans", "es", "ja", "en"]) {
    await options.selectOption("#language", locale);
    await options.waitForFunction(l => document.documentElement.lang === l, locale);
    await checkSettingsLayout(options, locale);
    assert.ok((await options.innerText("#communityHost")).includes(reviewerHost));
    assert.equal(await options.inputValue("#provider"), "none");
    assert.equal(await options.locator("#provider option").count(), 9);
    assert.equal(await options.innerText("#provider option:first-child"), {
      en: "Choose a provider", "zh-Hant": "選擇供應商", "zh-Hans": "选择供应商",
      es: "Elige un proveedor", ja: "プロバイダーを選択",
    }[locale]);
    assert.ok(await options.isDisabled("#llmGrading"));
    assert.ok(await options.isHidden("#analysisToggle"));
    if (screenshots && locale === "zh-Hant") {
      await options.emulateMedia({colorScheme: "dark"});
      await expectTheme(options, "system", "dark");
      await options.waitForFunction(() => !document.querySelector("#status").textContent);
      await options.locator("#community").screenshot({path: "artifacts/humanly-flags-zh.png"});
      await options.locator("#analysis").screenshot({path: "artifacts/humanly-models-zh.png"});
      await options.locator("#mutes").screenshot({path: "artifacts/humanly-mute-zh.png"});
      await options.click('label:has(input[name="theme"][value="light"])');
      await expectTheme(options, "light", "light");
      await options.evaluate(() => scrollTo(0, 0));
      await options.mouse.move(0, 0);
      await options.screenshot({path: "artifacts/humanly-light-zh.png"});
      await options.click('label:has(input[name="theme"][value="system"])');
      await options.emulateMedia({colorScheme: "light"});
      await expectTheme(options, "system", "light");
    }
    await options.click("#example");
    assert.match(await options.innerText("#sampleScore"), /30\/100/);
    if (locale === "en") break;
    assert.notEqual(await options.innerText("h1"), "Settings");
    assert.doesNotMatch(await options.innerText("#analysisDetails"), /random token/);
    await options.click("#example");
  }
  assert.match(await options.innerText("#sampleScore"), /30\/100/);
  assert.match(await options.innerText("#sampleReasons"), /Bookmark this thread/i);
  await checkMuteFlow(options);
  await options.setViewportSize({ width: 380, height: 800 });
  await options.click("#library summary");
  await options.click("#weightsSection summary");
  assert.ok(await options.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await options.click("#library summary");
  await options.setViewportSize({ width: 900, height: 880 });
  await options.evaluate(() => scrollTo(0, 0));
  if (screenshots) {
    await options.waitForFunction(() => !document.querySelector("#status").textContent);
    await options.screenshot({ path: "artifacts/options.png" });
    await options.setViewportSize({ width:1280, height:800 });
    await options.screenshot({ path: "artifacts/humanly-settings.png" });
    await options.setViewportSize({ width:900, height:880 });
  }

  const popup = await context.newPage();
  await popup.setViewportSize({ width: 374, height: 600 });
  await popup.goto("chrome-extension://" + origin + "/popup.html");
  await popup.waitForFunction(() => document.querySelector("#power").textContent === "On");
  assert.equal(await popup.title(), "Humanly");
  await popup.waitForSelector("#samples");
  await checkTypography(popup);
  assert.equal(await popup.getAttribute("#samples","href"), "demo.html");
  if (screenshots) await popup.locator("body").screenshot({ path: "artifacts/humanly-start.png" });
  const [tour] = await Promise.all([context.waitForEvent("page"), popup.click("#samples")]);
  await tour.waitForSelector("#thread .humanly-hidden", { state: "attached" });
  assert.equal(await tour.locator("header b").textContent(), "Humanly");
  await checkAppearance(options, popup, tour);
  await tour.close();
  await popup.waitForSelector("#samples");
  await popup.uncheck("#enabled");
  await popup.waitForFunction(() => document.querySelector("#statusText").textContent === "Filtering is paused.");
  await popup.check("#enabled");
  await popup.waitForSelector("#saved:not(:empty)");
  await popup.waitForSelector("#samples");
  assert.ok(await popup.evaluate(() => document.body.offsetHeight <= 600), "Saved state fits the popup");
  await popup.click("#reportPost");
  await popup.waitForSelector("#reportResult:not(:empty)");
  assert.equal(await popup.innerText("#reviewHint"), "");
  await popup.keyboard.press("Escape");
  assert.equal(await popup.evaluate(() => document.activeElement.id), "reportPost");
  await popup.reload();
  await popup.waitForSelector("#samples");
  const page = await context.newPage();
  await page.goto("https://x.com/writer1/status/1");
  await page.waitForSelector("#t2.humanly-hidden", { state: "attached" });
  assert.equal(await page.locator(".humanly-bar").count(), 1);
  assert.equal(await page.locator("#t1").getAttribute("data-humanly-id"), null);
  await checkFlags(page, 5);
  const originalFlag = page.locator("#t1 .humanly-report");
  assert.equal(await originalFlag.getAttribute("aria-label"), "Report to Humanly");
  assert.equal(await page.locator(".humanly-bar .humanly-report").count(), 1);
  await originalFlag.focus();
  const [originalReview] = await Promise.all([context.waitForEvent("page"), originalFlag.press("Enter")]);
  await originalReview.waitForSelector("#reportText");
  assert.match(await originalReview.inputValue("#reportText"), /snow measurements/);
  assert.equal(await originalReview.isVisible("#includeParent"), false);
  await Promise.all([originalReview.waitForEvent("close"), originalReview.click("#cancelReport")]);
  await page.bringToFront();
  assert.deepEqual(await calls(), [], "Opening a flag and cancelling never contacts Humanly");
  await originalFlag.evaluate(el => el.closest(".humanly-flag").remove());
  await checkFlags(page, 5);
  await page.setViewportSize({width: 360, height: 800});
  await checkFlags(page, 5);
  await page.setViewportSize({width: 1280, height: 800});
  await popup.waitForFunction(() => document.querySelector("#statusText").textContent.includes("1 collapsed"));
  if (screenshots) {
    await popup.locator("body").screenshot({ path: "artifacts/popup.png" });
    await popup.emulateMedia({ colorScheme: "dark" });
    await popup.locator("body").screenshot({ path: "artifacts/popup-dark.png" });
    await page.screenshot({ path: "artifacts/thread.png", clip: { x: 0, y: 0, width: 600, height: 480 } });
  }
  for (const locale of ["zh-Hant", "zh-Hans", "es", "ja", "en"]) {
    await options.selectOption("#language", locale);
    await popup.waitForFunction(l => document.documentElement.lang === l, locale);
    await page.waitForFunction(l => document.querySelector(".humanly-show")?.textContent === l,
      { "zh-Hant": "顯示", "zh-Hans": "显示", es: "Mostrar", ja: "表示", en: "Show" }[locale]);
    assert.ok(await popup.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.body.offsetHeight < 600));
    if (locale === "zh-Hant") {
      await popup.waitForFunction(() => document.querySelector("#statusText").textContent.includes("已評分"));
      if (screenshots) await popup.locator("body").screenshot({path: "artifacts/popup-zh.png"});
    }
    await page.bringToFront();
    await popup.click("#reportPost");
    await popup.locator("#reviewList button").filter({ hasText: "Bookmark this thread" }).first().click();
    assert.equal(await popup.inputValue("#reportText"), bait);
    assert.ok((await popup.innerText("#reportHost")).includes(reviewerHost));
    if (locale !== "en") assert.doesNotMatch(await popup.innerText("#reportForm"), /Send report|Remove private details|Looks like slop/);
    await popup.check("#includeParent");
    assert.ok(await popup.evaluate(() => {
      const review = document.getElementById("review");
      return review.scrollWidth <= review.clientWidth && document.body.offsetHeight <= 600;
    }), locale + " report fits Chrome");
    await popup.click("#cancelReport");
  }
  assert.deepEqual(await calls(), []);
  await popup.waitForFunction(() => document.querySelector("#statusText").textContent.includes("4 scored"));
  assert.equal(await popup.isVisible("#samples"), false);
  assert.equal(await popup.isEnabled("#capture"), true);
  await popup.locator("#threshold").evaluate(input => {
    input.value = "35";
    input.dispatchEvent(new Event("input"));
  });
  assert.equal(await popup.innerText("#thresholdHint"), "Would flag 0 / 4 on this tab");
  assert.equal(await page.locator(".humanly-bar").count(), 1);
  if (screenshots) {
    await popup.mouse.move(0,0);
    await popup.locator("body").screenshot({ path:"artifacts/humanly-threshold.png" });
  }
  await popup.locator("#threshold").dispatchEvent("change");
  await page.waitForSelector(".humanly-bar", {state:"detached"});
  await popup.click("#resetThreshold");
  await page.waitForSelector(".humanly-bar");
  assert.equal(await popup.inputValue("#threshold"), "25");
  assert.equal(await popup.isVisible("#resetThreshold"), false);
  await page.click(".humanly-toggle");
  assert.ok(await page.isVisible("#t2"));
  await options.uncheck("#showReportFlags");
  await checkFlags(page, 0);
  await options.reload();
  await options.waitForFunction(() => document.querySelector("#threshold").value === "25");
  assert.equal(await options.isChecked("#showReportFlags"), false);
  assert.ok(await page.isVisible("#t2"), "Hiding report controls preserves Show");
  await page.bringToFront();
  await popup.click("#reportPost");
  await popup.waitForSelector("#reviewList button");
  await popup.click("#cancelReport");
  await options.check("#showReportFlags");
  await checkFlags(page, 5);
  assert.ok(await page.isVisible("#t2"));
  assert.deepEqual(await calls(), [], "Flag visibility never turns on network features");
  await page.evaluate(html => document.body.insertAdjacentHTML("beforeend", html), tweet(6, repeated));
  await page.waitForFunction(() => document.querySelectorAll(".humanly-hidden").length === 3);
  assert.ok(await page.isVisible("#t2"), "a rescan preserves Show");
  await page.evaluate(() => document.querySelector("#t6").remove());
  await page.waitForFunction(() => document.querySelectorAll(".humanly-bar").length === 1);
  await page.evaluate(() => document.querySelector("#t2 [data-testid=tweetText]").firstChild.data = "An ordinary edit.");
  await page.waitForSelector(".humanly-bar", { state: "detached" });
  // A protected original also disqualifies the surrounding replies.
  await page.locator("#t1").evaluate(el => el.insertAdjacentHTML("beforeend", '<i data-testid="icon-lock"></i>'));
  await checkFlags(page, 0);
  await page.locator("#t1 [data-testid=icon-lock]").evaluate(el => el.remove());
  await checkFlags(page, 5);
  await page.evaluate(() => history.pushState({}, "", "/home"));
  await page.waitForSelector("#t1[data-humanly-id]");
  await options.fill("#muteInput", "@WrItEr3");
  await options.click("#muteAdd");
  await page.waitForSelector("#t3.humanly-hidden", { state: "attached" });
  await options.locator('label:has([value="badge"])').click();
  await page.waitForSelector(".humanly-badge");
  assert.match(await page.getAttribute(".humanly-badge", "aria-label"), /you muted/);
  await options.locator("#enabled").uncheck();
  await page.waitForSelector("[data-humanly-id]", { state: "detached" });
  assert.equal(await page.locator(".humanly-badge,.humanly-hidden,.humanly-report").count(), 0);
  assert.deepEqual(await calls(), []);
  assert.equal(await worker.evaluate(async () => (await chrome.storage.sync.get("settings")).settings), undefined);

  await options.locator("#enabled").check();
  await page.goto("https://www.threads.com/");
  await page.waitForSelector(".humanly-badge");
  await checkFlags(page, 1);
  await options.click('label:has([name="action"][value="off"])');
  await page.waitForSelector(".humanly-badge", {state: "detached"});
  await checkFlags(page, 1);
  await page.evaluate(() => document.querySelector("time").remove());
  await page.waitForSelector(".humanly-flag--standalone .humanly-report");
  await checkFlags(page, 1);
  await options.click('label:has([name="action"][value="badge"])');
  await page.waitForSelector(".humanly-badge");
  await checkFlags(page, 1);
  await popup.click("#myReports");
  await popup.waitForFunction(() => document.querySelector("#reportResult").textContent.includes("No reports yet"));
  await popup.click("#cancelReport");
  await page.bringToFront();
  await popup.click("#reportPost");
  await popup.click("#reviewList button");
  assert.match(await popup.inputValue("#reportText"), /Bookmark this thread/);
  await popup.click("#cancelReport");
  await options.locator("#templateMode").uncheck();
  await page.waitForSelector(".humanly-badge", { state: "detached" });
  await options.locator("#templateMode").check();
  await page.waitForSelector(".humanly-badge");
  assert.deepEqual(await calls(), []);

  await page.goto("https://x.com/writer1/status/1");
  await page.evaluate(html => document.body.insertAdjacentHTML("beforeend", html), tweet(7, "$TEST"));
  await page.waitForSelector("#t7[data-humanly-score]");
  assert.deepEqual(await calls(), []);

  // Save, test and activate a local model. No real providers or keys are used.
  // Headless Chromium cannot answer its own native permission prompts.
  await options.evaluate(() => {
    chrome.permissions.request = async perms => {
      globalThis.requested = perms.origins;
      return true;
    };
  });
  await worker.evaluate(() => {
    chrome.permissions.contains = async perms => perms.origins.join() === "http://localhost/*";
  });
  await options.selectOption("#provider", "ollama");
  await options.fill("#modelId", "test-local");
  await options.fill("#instructions", "Check for unrelated promotions.");
  await options.fill("#modelKey", "fake-local-key");
  assert.ok(await options.isDisabled("#llmGrading"));
  await options.click("#saveModel");
  await options.waitForFunction(() => document.querySelector("#modelStatus").textContent.length > 0);
  assert.match(await options.innerText("#modelStatus"), /Saved/);
  assert.equal(await options.inputValue("#modelKey"), "");
  assert.equal(await options.isChecked("#llmGrading"), false);
  assert.equal(await options.evaluate(async () => JSON.stringify(await chrome.runtime.sendMessage({type:"get-settings"})).includes("fake-local-key")), false);
  assert.deepEqual(await options.evaluate(() => globalThis.requested), ["http://localhost/*"]);
  await options.reload();
  await options.evaluate(() => {
    chrome.permissions.contains = async perms => perms.origins.join() === "http://localhost/*";
    chrome.permissions.remove = async perms => {
      globalThis.removed = perms.origins;
      return true;
    };
  });
  await options.waitForSelector("#testModel");
  assert.equal(await options.inputValue("#modelKey"), "");
  assert.match(await options.getAttribute("#modelKey", "placeholder"), /Saved/);
  await options.evaluate(() => {
    globalThis.fetch = async (url, init) => {
      globalThis.sample = JSON.parse(init.body);
      return Response.json({message: {content: '{"score":10,"reasons":["A question"]}'}});
    };
  });
  await options.click("#testModel");
  await options.waitForFunction(() => document.querySelector("#modelStatus").textContent.includes("Connected"));
  assert.match(await options.evaluate(() => JSON.stringify(globalThis.sample)), /library now opens/);
  assert.deepEqual(await calls(), []);
  if (screenshots) await options.locator("#analysis").screenshot({path: "artifacts/analysis.png"});
  await options.setViewportSize({ width: 350, height: 800 });
  assert.ok(await options.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  // Simulate an in-flight model response after a feed node has been recycled.
  await worker.evaluate(() => { globalThis.holdModel = true; });
  await options.locator("#llmGrading").check();
  await waitForCall("/api/chat");
  await page.evaluate(() => {
    const el = document.querySelector("#t7");
    el.querySelector("a[href*='/status/']").href = "/writer7/status/8";
    el.querySelector("[data-testid=tweetText]").textContent = "A new post on a recycled node.";
  });
  await page.waitForSelector('#t7[data-humanly-id="8"]');
  await worker.evaluate(() => { globalThis.holdModel = false; globalThis.finishModel(); });
  await page.waitForTimeout(350);
  assert.equal(await page.getAttribute("#t7", "data-humanly-score"), "0");
  await page.evaluate(html => document.body.insertAdjacentHTML("beforeend", html), tweet(9, "$TEST"));
  await page.waitForSelector('#t9[data-humanly-score="5"]');
  await page.evaluate(() => document.body.append(document.createElement("div")));
  await page.waitForTimeout(300);
  assert.equal(await page.getAttribute("#t9", "data-humanly-score"), "5", "verdict survives rescans");
  assert.equal(await options.isChecked("#contribute"), false);
  const direct = await worker.evaluate(() => globalThis.direct);
  assert.equal(direct.url, "http://localhost:11434/api/chat");
  assert.equal(direct.key, "Bearer fake-local-key");
  assert.equal(direct.payload.model, "test-local");
  assert.match(direct.payload.messages[0].content, /unrelated promotions/);
  assert.deepEqual(Object.keys(JSON.parse(direct.payload.messages[1].content)), ["parent", "reply"]);
  assert.deepEqual(await calls(), ["/api/chat", "/api/chat"]);
  await options.fill("#modelBase", "http://127.0.0.1:1234");
  assert.doesNotMatch(await options.getAttribute("#modelKey", "placeholder"), /Saved/);
  await options.evaluate(() => { chrome.permissions.request = async () => false; });
  await options.click("#saveModel");
  await options.waitForFunction(() => document.querySelector("#modelStatus").textContent.includes("declined"));
  assert.ok(await options.isChecked("#llmGrading"));
  options.once("dialog", dialog => dialog.accept());
  await options.click("#forgetModel");
  await page.waitForSelector('#t9[data-humanly-score="66"]');
  assert.equal(await options.isChecked("#llmGrading"), false);
  assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get("private-model"))["private-model"]), null);
  assert.deepEqual(await worker.evaluate(() => chrome.storage.sync.get(null)), {});
  assert.deepEqual(await options.evaluate(() => globalThis.removed), ["http://localhost/*"]);
  await options.locator("#contribute").check();
  await page.evaluate(html => document.body.insertAdjacentHTML("beforeend", html), tweet(10, repeated));
  await waitForCall("/v1/contribute", 3);
  assert.equal((await calls()).filter(p => p === "/v1/accounts").length, 1);
  await options.locator("#contribute").uncheck();
  // Manual feedback works at score zero. Preview, cancellation and calls from
  // other extension pages cannot deliver a report or start automatic sharing.
  await page.bringToFront();
  await page.evaluate(html => document.body.insertAdjacentHTML("beforeend", html),
    tweet(11, "I checked the readings with @river on Tuesday.") +
    tweet(12, 'Locked text <i data-testid="icon-lock"></i>'));
  await page.waitForSelector('#t11[data-humanly-score="0"]');
  await page.waitForSelector('#t12[data-humanly-id]');
  assert.equal(await page.locator('[data-humanly-for="12"] .humanly-report').count(), 0);
  await popup.click("#reportPost");
  const pick = popup.locator("#reviewList button");
  await pick.filter({ hasText: "I checked the readings" }).click();
  assert.equal(await popup.inputValue("#reportText"), "I checked the readings with [@] on Tuesday.");
  assert.equal(await popup.isChecked("#includeParent"), false);
  await popup.click("#cancelReport");
  assert.equal(await options.evaluate(async () =>
    (await chrome.runtime.sendMessage({ type: "feedback-history" })).error), "invalid");
  const flag = page.locator('[data-humanly-for="11"] .humanly-report');
  const before = context.pages().length;
  await flag.evaluate(el => el.click());
  await page.mouse.move(0, 0);
  assert.equal(context.pages().length, before);
  const [review] = await Promise.all([context.waitForEvent("page"), flag.click()]);
  await review.waitForURL(/popup\.html#report\//);
  await review.waitForSelector("#reportText");
  assert.equal(await review.inputValue("#reportText"), "I checked the readings with [@] on Tuesday.");
  await review.selectOption("#reportReason", "echo");
  await review.fill("#reportText", "I checked the readings on Tuesday.");
  assert.equal(await review.isChecked("#includeParent"), false);
  assert.ok(!(await calls()).includes("/v1/feedback"));
  if (screenshots) await review.locator("body").screenshot({ path: "artifacts/report-preview.png" });
  await worker.evaluate(() => { globalThis.busy = true; });
  await review.click("#sendReport");
  await review.waitForFunction(() => document.querySelector("#reportResult").textContent.includes("Too many"));
  assert.equal(await review.inputValue("#reportText"), "I checked the readings on Tuesday.");
  await worker.evaluate(() => { globalThis.busy = false; });
  await review.click("#sendReport");
  await review.waitForFunction(() => document.querySelector("#reportResult").textContent.includes("Queued"));
  const report = await worker.evaluate(() => globalThis.example);
  assert.ok(report.patternVersion > 0);
  assert.deepEqual(report, { platform: "x", label: "slop", reason: "echo", localScore: 0,
    patternVersion: report.patternVersion, text: "I checked the readings on Tuesday." });
  await review.close();
  await page.bringToFront();
  await popup.click("#reportPost");
  await pick.filter({ hasText: "Bookmark this thread" }).first().click();
  await popup.click('label:has([name="feedbackLabel"][value="useful"])');
  await popup.selectOption("#reportReason", "quoted");
  await popup.check("#includeParent");
  assert.match(await popup.inputValue("#reportParent"), /snow measurements/);
  await popup.fill("#reportParent", "An edited original.");
  if (screenshots) await popup.locator("body").screenshot({ path: "artifacts/report-correction.png" });
  await worker.evaluate(() => { globalThis.duplicate = true; });
  await popup.click("#sendReport");
  await popup.waitForFunction(() => document.querySelector("#reportResult").textContent.includes("Already received"));
  const correction = await worker.evaluate(() => globalThis.example);
  assert.equal(correction.label, "useful");
  assert.equal(correction.parentText, "An edited original.");
  await popup.click("#cancelReport");
  await popup.click("#myReports");
  await popup.waitForSelector("#reviewList article");
  assert.match(await popup.innerText("#reviewList"), /Reviewed as useful/);
  assert.match(await popup.innerText("#reviewList"), /#0123456789ab/);
  await popup.click("#cancelReport");
  await page.evaluate(() => history.pushState({}, "", "/messages"));
  await page.waitForSelector("[data-humanly-id]", { state: "detached" });
  assert.equal(await page.locator(".humanly-report").count(), 0);
  await popup.click("#reportPost");
  await popup.waitForFunction(() => document.querySelector("#reportResult").textContent.includes("Open a public post"));
  await popup.click("#cancelReport");
  const preview = await context.newPage();
  const traffic = [];
  preview.on("request", request => { if (/^https?:/.test(request.url())) traffic.push(request.url()); });
  await preview.setViewportSize({width: 420, height: 820});
  await preview.goto(previewURL);
  await checkTypography(preview);
  await preview.waitForSelector("#reviewList button");
  assert.equal(await preview.locator("#reviewList button").count(), 4);
  await preview.locator("#reviewList button").first().click();
  await preview.selectOption("#reportReason", "echo");
  await preview.check("#includeParent");
  assert.match(await preview.inputValue("#reportText"), /大家怎麼看/);
  if (screenshots) await preview.locator("body").screenshot({ path: "artifacts/report-demo.png" });
  await preview.click("#sendReport");
  await preview.waitForSelector("#payload");
  const sample = JSON.parse(await preview.innerText("#payload"));
  assert.match(sample.parentText, /延後半小時/);
  assert.equal(sample.reason, "echo");
  await preview.click("#cancelReport");
  await preview.click("#myReports");
  await preview.waitForSelector("#reviewList article");
  assert.match(await preview.innerText("#reviewList"), /demo-1/);
  assert.deepEqual(traffic, []);
  await preview.close();
  // Both the packaged page and the single offline HTML should work on their own.
  for (const url of ["chrome-extension://" + origin + "/demo.html",
    pathToFileURL(resolve("artifacts/try-humanly.html")).href]) {
    const demo = await context.newPage();
    const remote = [];
    demo.on("request", r => { if (/^https?:/.test(r.url())) remote.push(r.url()); });
    await demo.goto(url);
    await checkTypography(demo);
    if (screenshots && url.startsWith("chrome-extension:")) {
      await demo.setViewportSize({width:1280,height:800});
      for (const [index, name] of [[0,"demo"], [1,"echo"], [7,"drafts"]]) {
        await demo.selectOption("#case", {index});
        await demo.screenshot({ path: "artifacts/humanly-" + name + ".png" });
      }
      await demo.selectOption("#case", {index:0});
    }
    const hidden = demo.locator(".humanly-hidden");
    assert.equal(await hidden.count(), 4);
    await demo.click("#before");
    assert.equal(await hidden.count(), 0);
    await demo.click("#after");
    await demo.click(".humanly-toggle >> nth=0");
    assert.equal(await hidden.count(), 3);
    await demo.fill("#cutoff", "35");
    assert.equal(await hidden.count(), 3);
    await demo.uncheck("#context");
    assert.equal(await hidden.count(), 0);
    await demo.selectOption("#case", { index: 1 });
    assert.equal(await hidden.count(), 1);
    assert.match(await demo.innerText("#thread"), /307/);
    await demo.click("summary");
    await demo.fill("#replyText", "<img src=x>\nThank you!");
    await demo.click("#apply");
    assert.equal(await hidden.count(), 0);
    assert.equal(await demo.locator("#thread img").count(), 0);
    await demo.click("#reset");
    assert.equal(await hidden.count(), 1);
    await demo.setViewportSize({ width: 360, height: 800 });
    for (const [index, count] of [4, 1, 3, 3, 2, 0, 3].entries()) {
      await demo.selectOption("#case", { index });
      assert.equal(await hidden.count(), count);
      assert.ok(await demo.evaluate(() => document.body.scrollWidth <= innerWidth));
    }
    assert.match(await demo.innerText("#thread"), /Happy Lantern Festival, friend/);
    assert.equal(await demo.locator("article.humanly-hidden").filter({ hasText: "private walking tour" }).count(), 3);
    await demo.selectOption("#case", { index: 7 });
    assert.equal(await hidden.count(), 2);
    assert.equal(await demo.locator("article.humanly-hidden").filter({ hasText: "site still says" }).count(), 0);
    assert.ok(await demo.evaluate(() => document.body.scrollWidth <= innerWidth));
    await demo.click("#import summary");
    await demo.fill("#capture", "invalid");
    await demo.click("#load");
    assert.match(await demo.innerText("#error"), /Copy thread/);
    await demo.fill("#capture", JSON.stringify({threads:[{parent:"<b>Example</b>",replies:
      ["a","b","c"].map(id => ({id, authorId:id, handle: "private", text:repeated}))}]}));
    await demo.click("#load");
    assert.equal(await hidden.count(), 3);
    assert.match(await demo.innerText("#thread"), /<b>Example<\/b>/);
    assert.doesNotMatch(await demo.innerText("#thread"), /private/);
    assert.equal(await demo.inputValue("#capture"), "");
    await demo.uncheck("#context");
    assert.equal(await hidden.count(), 0);
    await demo.click("#reset");
    assert.doesNotMatch(await demo.innerText("#thread"), /<b>Example/);
    assert.equal(await demo.locator("#case option").count(), 8);
    assert.deepEqual(remote, []);
    await demo.close();
  }
  assert.deepEqual(errors, []);
  console.log("Chromium smoke passed: Humanly, default manual flags, five languages, theme overrides, narrow settings, mutes, offline fonts, threshold preview, options, popup, X, Threads, live updates, consent, manual reports, provider permissions, local analysis and recycled nodes.");
} finally {
  await context.close();
}
