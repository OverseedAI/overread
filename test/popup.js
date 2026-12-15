import { chromium } from "playwright";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { mkdtemp, cp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
const dir = await mkdtemp(resolve(tmpdir(), "overread-popup-"));
await cp(resolve("dist"), dir, { recursive: true });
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
      () => document.querySelector("#status")?.textContent,
    );
    return page;
  }
  let p = await popup();
  assert.match(await p.innerText("#read"), /Set up/i);
  if (process.env.OVERREAD_CAPTURE)
    await p
      .locator("body")
      .screenshot({ path: resolve(process.env.OVERREAD_CAPTURE, "popup.png") });
  assert(await p.isHidden("#transport"));
  await p.close();
  const options = await ctx.newPage();
  await options.goto(root + "options.html");
  await options.waitForTimeout(200);
  await options.fill("#key", process.env.OPENAI_API_KEY || "offline");
  await options.check("#consent");
  await options.click("#save");
  await options.waitForFunction(() =>
    document.querySelector("#msg").textContent.includes("Saved"),
  );
  await options.close();
  await article.bringToFront();
  p = await popup();
  assert.equal(await p.innerText("#title"), "Morning on the lake");
  assert.match(await p.innerText("#read"), /Read this article/i);
  await p.selectOption("#speed", "1.5");
  await p.selectOption("#voice", "cedar");
  await p.waitForTimeout(200);
  await p.close();
  p = await popup();
  assert.equal(await p.inputValue("#speed"), "1.5");
  assert.equal(await p.inputValue("#voice"), "cedar");
  console.log("Popup setup, active tab, persisted voice and speed OK");
  if (process.env.OPENAI_API_KEY) {
    await p.selectOption("#voice", "marin");
    await p.selectOption("#speed", "1");
    const start = Date.now();
    await p.click("#read");
    await p
      .waitForFunction(
        () => document.querySelector("#status").textContent === "Reading",
        null,
        { timeout: 25000 },
      )
      .catch(async (e) => {
        console.log(await p.innerText("#status"));
        throw e;
      });
    console.log("First playback in ms:", Date.now() - start);
    await p.click("#toggle");
    await p.waitForFunction(
      () => document.querySelector("#status").textContent === "Paused",
    );
    await p.close();
    p = await popup();
    assert(await p.isVisible("#transport"));
    await p.click("#forward");
    await p.waitForFunction(
      () => document.querySelector("#elapsed").textContent !== "0:00",
    );
    await p.click("#back");
    await p.waitForFunction(
      () => document.querySelector("#elapsed").textContent === "0:00",
    );
    await p.click("#stop");
    await p.waitForSelector("#read");
    console.log("Live popup playback, pause, reopen, skip and stop OK");
  }
} finally {
  await ctx.close();
  await rm(dir, { recursive: true, force: true });
}
