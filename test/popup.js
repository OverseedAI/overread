import { chromium } from "playwright";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { mkdtemp, cp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
const dir = await mkdtemp(resolve(tmpdir(), "overread-popup-"));
await cp(resolve("dist"), dir, { recursive: true });
// Exercise the full launch path offline with a silent clip in the test copy.
if (!process.env.OPENAI_API_KEY) {
  await cp(dir + "/realtime.js", dir + "/original.js");
  await writeFile(
    dir + "/realtime.js",
    `
    export * from "./original.js";
    import { wav, authorize as originalAuthorize } from "./original.js";
    export async function authorize(...args) { return typeof document === "undefined" ? "fixture" : originalAuthorize(...args); }
    export async function narrate() { return {blob: wav([new Uint8Array(48000 * 30)])}; }
  `,
  );
}
const manifest = JSON.parse(await readFile(dir + "/manifest.json"));
manifest.host_permissions.push("https://fixture.invalid/*");
await writeFile(dir + "/manifest.json", JSON.stringify(manifest));
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  executablePath: process.env.CHROMIUM,
  headless: true,
  args: ["--disable-extensions-except=" + dir, "--load-extension=" + dir],
});
ctx.setDefaultTimeout(8000);
try {
  const sw =
    ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
  const root = sw.url().replace("background.js", "");
  const launcher = await ctx.newPage();
  await launcher.goto(root + "options.html");
  if (process.env.OVERREAD_CAPTURE) {
    await launcher.setViewportSize({ width: 1120, height: 840 });
    await launcher.screenshot({ path: dir + "/settings.png", fullPage: true });
    await cp(
      dir + "/settings.png",
      resolve(process.env.OVERREAD_CAPTURE, "settings.png"),
    );
  }
  const article = await ctx.newPage();
  await article.route("https://fixture.invalid/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Morning on the lake</title><article><p>On a cold morning in October, I walked down to the lake.</p><p>The sky was clear and the air smelled of pine trees.</p></article>",
    }),
  );
  await article.goto("https://fixture.invalid/");
  async function popup() {
    const created = ctx.waitForEvent("page").catch(() => null);
    await launcher.evaluate(
      (url) => chrome.tabs.create({ active: false, url }),
      root + manifest.action.default_popup,
    );
    const page = await created;
    page.on("pageerror", (e) => console.log(e.message));
    await page.waitForFunction(
      () =>
        document.querySelector("#title")?.textContent !== "This page" &&
        !!document.querySelector("#title"),
    );
    return page;
  }
  let p = await popup();
  assert.match(await p.innerText("#read"), /Set up/i);
  if (process.env.OVERREAD_CAPTURE)
    await p
      .locator("body")
      .screenshot({ path: resolve(process.env.OVERREAD_CAPTURE, "popup.png") });
  assert.equal(await p.locator("#transport").count(), 0);
  await p.close();
  const options = await ctx.newPage();
  await options.goto(root + "options.html");
  await options.waitForTimeout(200);
  const picker = options.locator("#voice");
  await picker.click();
  assert.deepEqual(await picker.locator("legend").allTextContents(), [
    "Female",
    "Male",
  ]);
  assert.equal(await picker.locator("option:visible").count(), 10);
  await options.keyboard.press("Escape");
  assert.equal(await picker.inputValue(), "marin");
  await picker.click();
  await picker.locator('option[value="ballad"]').click();
  assert.equal(await picker.inputValue(), "ballad");
  await picker.click();
  await picker.locator('option[value="marin"]').click();
  await options.fill("#key", process.env.OPENAI_API_KEY || "offline");
  await options.click("#preview");
  assert.match(await options.innerText("#preview-msg"), /sharing/);
  await options.check("#consent");
  if (!process.env.OPENAI_API_KEY) {
    // Hold authorization open so the real Stop action can be tested offline.
    const endpoint = "https://api.openai.com/v1/realtime/client_secrets";
    const pending = [];
    await options.route(endpoint, (route) => {
      pending.push(route);
    });
    const controls = () =>
      Promise.all(
        ["#voice", "#preview"].map((id) => options.locator(id).boundingBox()),
      );
    for (const width of [390, 320, 1120]) {
      await options.setViewportSize({ width, height: 840 });
      await options.locator("#preview").scrollIntoViewIfNeeded();
      const before = await controls();
      await options.getByRole("button", { name: "Preview voice" }).click();
      await options
        .getByRole("button", { name: "Stop", exact: true })
        .waitFor();
      assert.deepEqual(await controls(), before);
      await options.click("#preview");
      assert.equal(await options.innerText("#preview"), "Preview voice");
      assert.deepEqual(await controls(), before);
    }
    await Promise.all(pending.map((route) => route.abort()));
    await options.unroute(endpoint);
  }
  async function sample() {
    await options.click("#preview");
    await options.waitForFunction(
      () =>
        document
          .querySelector("#preview-msg")
          .textContent.startsWith("Playing"),
      null,
      { timeout: 25000 },
    );
  }
  if (process.env.OPENAI_API_KEY) {
    await sample();
    assert.equal(
      await options.evaluate(
        async () =>
          (await chrome.runtime.sendMessage({ action: "options" })).keyPresent,
      ),
      false,
    );
    await options.click("#preview");
    await sample();
    await options.selectOption("#voice", "cedar");
    assert.equal(await options.innerText("#preview"), "Preview voice");
    await options.selectOption("#voice", "marin");
  }
  await options.click("#save");
  await options.waitForFunction(() =>
    document.querySelector("#msg").textContent.includes("Saved"),
  );
  await options.reload();
  await options.waitForSelector("#key-badge");
  assert.equal(await options.inputValue("#key"), "");
  assert.match(await options.getAttribute("#key", "placeholder"), /^•+$/);
  const prices = options.locator(".price");
  assert.deepEqual(await prices.allTextContents(), ["US$0.16", "US$0.53"]);
  assert.deepEqual(await options.locator(".rate").allInnerTexts(), [
    "US$0.16\n/ 1,000 words",
    "US$0.53\n/ 1,000 words",
  ]);
  await options.check("#precise");
  assert.deepEqual(await prices.allTextContents(), ["US$0.20", "US$0.57"]);
  await options.uncheck("#precise");
  if (!process.env.OPENAI_API_KEY) {
    assert.equal(await options.innerText("#key-badge"), "This session");
    for (const width of [320, 390, 861, 1120]) {
      await options.setViewportSize({ width, height: 840 });
      assert(
        await options.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        "overflow at " + width,
      );
    }
    const full = options.locator('[value="gpt-realtime-2.1"]');
    await full.check();
    await options.check("#remember");
    await options.click("#save");
    await options.waitForSelector("#msg.ok");
    await options.reload();
    await options.waitForSelector("#key-badge");
    assert(await full.isChecked());
    assert.equal(await options.innerText("#key-badge"), "Saved");
    await options.click("#forget");
    await options.waitForSelector("#key-badge", { state: "hidden" });
    assert.equal(await options.getAttribute("#key", "placeholder"), "sk-…");
    await options.reload();
    await options.waitForSelector("#setup");
    await options.fill("#key", "offline");
    await options.check("#consent");
    await options.check('[value="gpt-realtime-2.1-mini"]');
    await options.click("#save");
    await options.waitForSelector("#msg.ok");
  }
  if (process.env.OPENAI_API_KEY) {
    await options.selectOption("#voice", "cedar");
    await sample();
    assert.equal(
      await options.evaluate(
        async () =>
          (await chrome.runtime.sendMessage({ action: "options" })).voice,
      ),
      "marin",
    );
    console.log(
      "New and stored key previews, playback, cancellation and unsaved settings OK",
    );
  }
  await options.close();
  await article.bringToFront();
  p = await popup();
  assert.equal(await p.innerText("#title"), "Morning on the lake");
  assert.match(await p.innerText("#read"), /Read this article/i);
  await p.waitForSelector("#cost");
  assert.match(await p.innerText("#cost"), /US\$0.01 · full article/);
  await p.close();
  await article.evaluate(() =>
    getSelection().selectAllChildren(document.querySelector("p")),
  );
  p = await popup();
  await p.waitForSelector("#cost");
  assert.match(await p.innerText("#cost"), /selection/);
  await article.evaluate(() => getSelection().removeAllRanges());
  console.log("Page and selection estimates OK");
  await p.selectOption("#speed", "1.5");
  await p.setViewportSize({ width: 320, height: 240 });
  await p.click("#voice");
  assert.equal(await p.locator("#voice-list button:visible").count(), 10);
  assert(
    await p.evaluate(
      () =>
        document.documentElement.scrollHeight <= innerHeight &&
        document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await p.keyboard.press("Escape");
  assert(await p.isHidden("#voice-list"));
  assert(await p.locator("#voice:focus").count());
  await p.click("#voice");
  await p.click("#back-to-player");
  assert.equal(await p.innerText("#voice"), "Marin");
  await p.click("#voice");
  await p.click('#voice-list button[value="cedar"]');
  assert(await p.isHidden("#voice-list"));
  await p.waitForTimeout(200);
  await Promise.all([p.waitForEvent("close"), p.click("#close-popup")]);
  p = await popup();
  assert.equal(await p.inputValue("#speed"), "1.5");
  assert.equal(await p.innerText("#voice"), "Cedar");
  console.log("Popup setup, active tab, persisted voice and speed OK");
  if (process.env.OPENAI_API_KEY) {
    await p.click("#voice");
    await p.click('#voice-list button[value="marin"]');
    await p.selectOption("#speed", "1");
  }
  await Promise.all([p.waitForEvent("close"), p.click("#read")]);
  await article.waitForSelector("[data-overread-player]", {
    state: "attached",
  });
  assert.equal(await article.locator("[data-overread-player]").count(), 1);
  p = await popup();
  assert(await p.isHidden("#read"));
  assert.equal(await p.locator("#transport, #toggle, #seek").count(), 0);
  assert.match(await p.innerText("#cost"), /full article/);
  await p.waitForFunction(
    async () => {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      const { state } = await chrome.runtime.sendMessage({
        action: "inspect",
        id: tab.id,
      });
      if (state?.error) throw Error(state.error);
      return state?.elapsed > 0;
    },
    null,
    { timeout: 25000 },
  );
  const player = (action) =>
    sw.evaluate(async (action) => {
      const [tab] = await chrome.tabs.query({
        url: "https://fixture.invalid/*",
      });
      const [result] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: [action],
        func: (action) => {
          const root = chrome.dom.openOrClosedShadowRoot(
            document.querySelector("[data-overread-player]"),
          );
          if (action) root.querySelector('[data-act="' + action + '"]').click();
          return root.querySelector("[data-status]").textContent;
        },
      });
      return result.result;
    }, action);
  await player("toggle");
  await p.waitForFunction(async () => {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    const { state } = await chrome.runtime.sendMessage({
      action: "inspect",
      id: tab.id,
    });
    return state?.playing === false;
  });
  assert.equal(await player(null), "");
  assert.equal(await p.innerText("#status"), "");
  await player("stop");
  await p.waitForSelector("#read");
  console.log(
    "Launch closes toolbar, floating controls only, pause and stop OK",
  );
} finally {
  await ctx.close();
  await rm(dir, { recursive: true, force: true });
}
