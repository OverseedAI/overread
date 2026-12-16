import { chromium } from "playwright";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { mkdtemp, cp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";

// Wait for the result of asynchronous extension messages. This version of
// Playwright treats a returned Promise itself as a truthy waitForFunction result.
async function waitUntil(description, check) {
  const deadline = Date.now() + (process.env.OPENAI_API_KEY ? 25000 : 6000);
  do {
    if (await check()) return;
    await delay(40);
  } while (Date.now() < deadline);
  assert.fail("Timed out waiting for " + description);
}

const dir = await mkdtemp(resolve(tmpdir(), "overread-popup-"));
await cp(resolve("dist"), dir, { recursive: true });
// Exercise the full launch path offline with synthetic PCM in the test copy.
if (!process.env.OPENAI_API_KEY) {
  await cp(dir + "/realtime.js", dir + "/original.js");
  await writeFile(
    dir + "/realtime.js",
    `
    export * from "./original.js";
    import { wav, authorize as originalAuthorize } from "./original.js";
    export async function authorize(...args) {
      if (typeof document !== "undefined") return originalAuthorize(...args);
      globalThis.requests = (globalThis.requests ?? 0) + 1;
      return "fixture";
    }
    export async function narrate(secret, settings, text, signal, {onUsage, onFirstAudio}) {
      signal.throwIfAborted();
      onFirstAudio?.();
      onUsage({ usd: 0.012, words: text.split(" ").length, seconds: 30 });
      const pcm = new Int16Array(24000 * 30);
      if (text === "Quiet evening. Morning returns.") {
        pcm.fill(100, 0, 24000 * 6);
        pcm.fill(100, 24000 * 21, 24000 * 28);
      }
      return {blob: wav([new Uint8Array(pcm.buffer)]), transcript: text};
    }
  `,
  );
}
const manifest = JSON.parse(await readFile(dir + "/manifest.json"));
manifest.host_permissions.push("https://fixture.invalid/*");
await writeFile(dir + "/manifest.json", JSON.stringify(manifest));
assert.equal(manifest.action.default_popup, undefined);
// Capture the actual action listener in the isolated test build.
await writeFile(
  dir + "/worker.js",
  `
  chrome.action.onClicked.addListener = listener => {globalThis.clickIcon = listener};
`,
);
await writeFile(
  dir + "/background.js",
  'import "./worker.js";\n' + (await readFile(dir + "/background.js", "utf8")),
);
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  executablePath: process.env.CHROMIUM,
  headless: true,
  args: [
    "--mute-audio",
    "--disable-extensions-except=" + dir,
    "--load-extension=" + dir,
  ],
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
  const options = await ctx.newPage();
  await options.goto(root + "options.html");
  await options.waitForTimeout(200);
  const usage = () =>
    launcher.evaluate(
      async () =>
        (await chrome.runtime.sendMessage({ action: "usage" })).periods[0],
    );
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
    assert.equal((await usage()).usd, 0, "stopped before generating audio");
    await options.route(endpoint, (route) =>
      route.fulfill({ json: { value: "fixture" } }),
    );
    await sample();
    await options.click("#preview");
    await sample();
    await options.click("#preview");
    await waitUntil(
      "one generated preview",
      async () => (await usage()).previews === 1,
    );
    assert.equal((await usage()).usd, 0.012, "cached sample is free");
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
  assert.equal(await options.locator("#precise").count(), 0);
  assert.match(
    await options.locator("label:has(#follow)").innerText(),
    /on this device/,
  );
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
  const icon = () =>
    sw.evaluate(async () => {
      const [tab] = await chrome.tabs.query({
        url: "https://fixture.invalid/*",
      });
      await globalThis.clickIcon(tab);
    });
  const player = (action = null, value = null) =>
    sw.evaluate(
      async ([action, value]) => {
        const [tab] = await chrome.tabs.query({
          url: "https://fixture.invalid/*",
        });
        const [result] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          args: [action, value],
          func: (action, value) => {
            const hosts = document.querySelectorAll("[data-overread-player]");
            const root = chrome.dom.openOrClosedShadowRoot(hosts[0]);
            const el = action && root.querySelector(action);
            if (value) {
              el.value = value;
              el.dispatchEvent(new Event("change"));
            } else if (action) el.click();
            const range = CSS.highlights
              .get("overread-word")
              ?.values()
              .next().value;
            return {
              count: hosts.length,
              costCount: root.querySelector("[data-cost] [data-count]")
                .textContent,
              status: root.querySelector("[data-status]").textContent,
              voice: root.querySelector("[data-voice]").value,
              speed: root.querySelector("[data-speed]").value,
              follow: root
                .querySelector('[data-act="follow"]')
                .getAttribute("aria-pressed"),
              position: root.querySelector("[data-scrub]").valueAsNumber,
              duration: root.querySelector("[data-duration]").textContent,
              wordBottom: range?.getBoundingClientRect().bottom ?? null,
              playerTop: root.querySelector(".dock").getBoundingClientRect()
                .top,
              play: root.querySelector(".play").title,
              collapsed: root
                .querySelector(".dock")
                .classList.contains("collapsed"),
            };
          },
        });
        return result.result;
      },
      [action, value],
    );
  await icon();
  const initial = await player();
  assert.equal(initial.play, "Play");
  assert.equal(initial.costCount, "23 words in this article");
  assert.equal(initial.duration, "0:08");
  assert.ok((await player('[data-act="next"]')).position > 0);
  assert.equal((await player('[data-act="prev"]')).position, 0);
  await player('[data-act="collapse"]');
  await icon();
  assert.equal((await player()).collapsed, false);
  assert.equal((await player()).count, 1);
  await article.evaluate(() =>
    getSelection().selectAllChildren(document.querySelector("p")),
  );
  await icon();
  assert.equal((await player()).costCount, "12 words selected");
  // Clicking player controls can clear the page selection.
  await article.evaluate(() => getSelection().removeAllRanges());
  await player("[data-voice]", "cedar");
  if (!process.env.OPENAI_API_KEY) {
    await article.emulateMedia({ reducedMotion: "reduce" });
    await article.evaluate(() => {
      // The selected paragraph sits directly underneath the floating player.
      document.querySelector("article").style.cssText =
        "margin:calc(100vh - 180px) 0 0 auto;width:280px;height:150vh";
    });
    await player('[data-act="follow"]');
    await player("[data-speed]", "1.5");
    await player("[data-scrub]", "500");
    const cued = await player();
    assert.equal(cued.follow, "false");
    assert.equal(cued.position, 500);
    assert.equal(cued.voice, "cedar");
    assert.equal(cued.speed, "1.5");
    assert.equal(cued.play, "Play");
  }
  const saved = () =>
    launcher.evaluate(() => chrome.runtime.sendMessage({ action: "options" }));
  const inspect = () =>
    launcher.evaluate(async () => {
      const [tab] = await chrome.tabs.query({
        url: "https://fixture.invalid/*",
      });
      const result = await chrome.runtime
        .sendMessage({
          target: "audio",
          action: "inspect",
          id: tab.id,
        })
        .catch(() => null);
      return result?.state;
    });
  const waitForPlayback = (playing, ended = false) => {
    const button = ended ? "Replay" : playing ? "Pause" : "Play";
    return waitUntil("playback and the " + button + " button", async () => {
      const state = await inspect();
      if (state?.error) throw Error(state.error);
      return (
        state?.elapsed > 0 &&
        state.playing === playing &&
        state.ended === ended &&
        (!playing || state.status === "Reading") &&
        (await player()).play === button
      );
    });
  };
  await waitUntil(
    "voice preference",
    async () => (await saved()).voice === "cedar",
  );
  assert(!(await sw.evaluate(() => chrome.offscreen.hasDocument())));
  if (!process.env.OPENAI_API_KEY)
    assert.equal((await usage()).seconds, 30, "opening and cueing are free");
  await player('[data-act="toggle"]');
  await waitForPlayback(true);
  if (!process.env.OPENAI_API_KEY) {
    await waitUntil(
      "first generated reading",
      async () => (await usage()).seconds === 60,
    );
    assert.equal((await usage()).previews, 1);
  }
  await icon();
  const playing = await player();
  assert.equal(playing.play, "Pause");
  assert.equal(playing.costCount, "12 words selected");
  assert.equal(playing.status, "");
  if (!process.env.OPENAI_API_KEY) {
    assert.ok(playing.position >= 500);
    assert.equal(playing.follow, "false");
    assert.equal(playing.speed, "1.5");
    assert.equal(playing.wordBottom, null);
    assert.equal(await article.evaluate(() => window.scrollY), 0);
    await player('[data-act="follow"]');
    await article.waitForFunction(() => window.scrollY > 0);
    const following = await player();
    assert.ok(
      following.wordBottom > 0 && following.wordBottom < following.playerTop,
    );
    await player('[data-act="follow"]');
    await waitUntil(
      "Follow off",
      async () =>
        !(await inspect()).follow && (await player()).wordBottom === null,
    );
  }
  await player('[data-act="toggle"]');
  await waitForPlayback(false);
  assert.equal((await player()).status, "");
  if (!process.env.OPENAI_API_KEY) {
    await sw.evaluate(() => chrome.offscreen.closeDocument());
    await player("[data-speed]", "1.25");
    await waitUntil(
      "speed preference",
      async () => (await saved()).speed === 1.25,
    );
    await player("[data-scrub]", "250");
    assert.equal((await player()).play, "Play");
    assert(!(await sw.evaluate(() => chrome.offscreen.hasDocument())));
    await player('[data-act="toggle"]');
    await waitForPlayback(true);
    assert.ok((await player()).position >= 250);
    await player("[data-scrub]", "1000");
    await waitForPlayback(false, true);
    assert.equal((await player()).play, "Replay");
    await player('[data-act="toggle"]');
    await waitForPlayback(true);
    assert.ok((await player()).position < 100);
    assert.equal(
      (await usage()).seconds,
      90,
      "regenerating after cache loss counts once, replay is free",
    );
    await player("[data-scrub]", "980");
    await waitForPlayback(false, true);
    assert.equal((await player()).play, "Replay");
  }
  await player('[data-act="stop"]');
  assert.equal(await article.locator("[data-overread-player]").count(), 0);
  if (!process.env.OPENAI_API_KEY) {
    // 7/11 of the estimated audio is just short of the second passage in
    // floating point. Starting here should generate only the requested passage.
    await article.evaluate(() => {
      const body = document.querySelector("article");
      body.removeAttribute("style");
      body.textContent =
        "Magnificent mountains surrounded the shimmering blue lake. We returned before dark.";
    });
    const requests = () => sw.evaluate(() => globalThis.requests);
    const before = await requests();
    await icon();
    await player('[data-act="next"]');
    await player('[data-act="toggle"]');
    await waitForPlayback(true);
    assert.equal((await inspect()).index, 1);
    assert.equal(await requests(), before + 1);
    await player('[data-act="toggle"]');
    await waitForPlayback(false);
    await player("[data-voice]", "coral");
    await player('[data-act="prev"]');
    await waitUntil("paused voice and passage", async () => {
      const state = await inspect();
      return state.voice === "coral" && state.index === 0 && !state.playing;
    });
    assert.equal(await requests(), before + 1);
    await player('[data-act="stop"]');
    // Simulate an upgrade. A click on the first word after a long pause
    // should seek directly to the new phrase with no transcription request.
    await sw.evaluate(async () => {
      const { settings } = await chrome.storage.local.get("settings");
      await chrome.storage.local.set({
        settings: { ...settings, precise: true },
      });
      globalThis.uploads = 0;
      globalThis.fetch = async () => {
        globalThis.uploads++;
        throw Error("Unexpected network request in offline playback");
      };
    });
    assert(!("precise" in (await saved())));
    await article.evaluate(() => {
      document.querySelector("article").innerHTML =
        'Quiet evening. <span id="morning">Morning</span> returns.';
    });
    await icon();
    await article.locator("#morning").dblclick();
    await player('[data-act="toggle"]');
    await waitForPlayback(true);
    const afterPause = await inspect();
    assert.equal(afterPause.word, 2);
    assert(afterPause.elapsed >= 21 && afterPause.elapsed < 23);
    assert.equal(await sw.evaluate(() => globalThis.uploads), 0);
    await player('[data-act="stop"]');
    await article.evaluate(() => getSelection().removeAllRanges());
    // A long reading should charge for the current passage and both
    // generated buffers, even when the listener stops during the first one.
    await article.evaluate(() => {
      document.querySelector("article").textContent = Array.from(
        { length: 50 },
        (_, i) => "An owl sang from tree number " + i + ".",
      ).join(" ");
    });
    const initialUsage = await usage();
    await icon();
    await player('[data-act="toggle"]');
    await waitForPlayback(true);
    await waitUntil(
      "both generated buffers",
      async () => (await usage()).seconds === initialUsage.seconds + 90,
    );
    await player('[data-act="stop"]');
    assert.equal((await usage()).previews, initialUsage.previews);
  }
  console.log(
    "Toolbar, single player, estimates, usage, voice, follow, cue, pause and replay OK",
  );
} finally {
  await ctx.close();
  await rm(dir, { recursive: true, force: true });
}
