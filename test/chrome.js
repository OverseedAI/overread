import { chromium } from "playwright";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { mkdtemp, cp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
const dir = await mkdtemp(resolve(tmpdir(), "overread-test-"));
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
try {
  const sw =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 8000 }));
  const root =
    new URL(sw.url()).origin === "null"
      ? sw.url().replace("background.js", "")
      : new URL(sw.url()).origin + "/";
  const p = await ctx.newPage();
  ctx.on("page", (page) =>
    page.on("pageerror", (e) => console.error(e.message)),
  );
  await p.goto(root + "options.html");
  await p.waitForTimeout(300);
  const issuesUrl = "https://github.com/OverseedAI/overread/issues";
  await ctx.route(/^https?:\/\/(?:[^/]+\.)?github\.com\//, (route) =>
    route.fulfill({ contentType: "text/html", body: "GitHub issues fixture" }),
  );
  const feedback = p.getByRole("link", {
    name: "Feedback & issues on GitHub",
    exact: true,
  });
  await feedback.waitFor({ state: "visible", timeout: 3500 });
  assert.equal(await feedback.getAttribute("href"), issuesUrl);
  assert.equal(await feedback.getAttribute("target"), "_blank");
  assert.equal(await feedback.getAttribute("rel"), "noopener noreferrer");
  const key = p.locator("#key");
  const originalKey = await key.inputValue();
  await key.fill("sk-unsaved-feedback-test");
  const [issuesTab] = await Promise.all([
    ctx.waitForEvent("page", { timeout: 3500 }),
    feedback.click({ timeout: 3500 }),
  ]);
  await issuesTab.waitForURL(issuesUrl, { timeout: 3500 });
  assert.equal(p.url(), root + "options.html");
  assert.equal(await key.inputValue(), "sk-unsaved-feedback-test");
  await issuesTab.close();
  await key.fill(originalKey);
  console.log("Settings feedback link opens separately and preserves edits OK");
  if (await p.evaluate(() => CSS.supports("appearance", "base-select"))) {
    const voice = p.locator("#voice");
    const original = await voice.inputValue();
    const next = original === "cedar" ? "marin" : "cedar";
    const assertPicker = async (open, gesture) => {
      // CSS can leave all the options painted even when :open is false.
      const state = await voice.evaluate((select) => ({
        open: select.matches(":open"),
        visible: [...select.options].filter((o) => o.getClientRects().length)
          .length,
      }));
      assert.deepEqual(state, { open, visible: open ? 10 : 0 }, gesture);
    };
    const clickVoice = () => voice.click({ timeout: 2500 });
    await assertPicker(false, "on settings load");
    await clickVoice();
    await assertPicker(true, "on first click");
    await p.keyboard.press("Escape");
    await assertPicker(false, "after Escape");
    await clickVoice();
    await p.mouse.click(1, 1);
    await assertPicker(false, "after outside click");
    await clickVoice();
    await clickVoice();
    await assertPicker(false, "after clicking the field again");
    assert.equal(await voice.inputValue(), original);
    await clickVoice();
    await voice
      .locator('option[value="' + next + '"]')
      .click({ timeout: 2500 });
    await assertPicker(false, "after selecting a voice");
    assert.equal(await voice.inputValue(), next);
    await voice.selectOption(original);
    console.log("Settings voice picker opening, selection and dismissal OK");
  }
  await p.fill("#key", process.env.OPENAI_API_KEY || "sk-test-only");
  await p.check("#consent");
  await p.check("#remember");
  await p.click("#save");
  await p.waitForFunction(
    () => document.querySelector("#msg").textContent.includes("Saved"),
    null,
    { timeout: 3500 },
  );
  assert(
    await p.evaluate(async () => {
      await chrome.storage.session.remove("token");
      return (await chrome.runtime.sendMessage({ action: "options" }))
        .keyPresent;
    }),
  );
  console.log("Options and encrypted key round trip OK");
  const totals = () =>
    p.evaluate(
      async () =>
        (await chrome.runtime.sendMessage({ action: "usage" })).periods,
    );
  assert.deepEqual(
    (await totals()).map((row) => row.usd),
    [0, 0],
  );
  // Seed the isolated browser only. Charge one reading inside each window
  // and a pair of simultaneous previews, then check display and persistence.
  await p.evaluate(async () => {
    const { recordUsage } = await import("./usage.js");
    const clock = Date.now;
    const day = 86400000;
    try {
      for (const age of [31, 8, 1]) {
        Date.now = () => clock() - age * day;
        await recordUsage({ usd: 0.25, words: 1000, seconds: 380 }, false);
      }
    } finally {
      Date.now = clock;
    }
    await Promise.all(
      Array.from({ length: 2 }, () =>
        chrome.runtime.sendMessage({
          action: "recordUsage",
          clip: { usd: 0.005, words: 12, seconds: 4 },
        }),
      ),
    );
  });
  const waitForCost = (value) =>
    p.waitForFunction(
      (value) =>
        document.querySelector("#usage-7 strong").textContent === value,
      value,
      { timeout: 3500 },
    );
  await waitForCost("US$0.26");
  const history = p.getByRole("table", { name: "Usage and spending" });
  assert.deepEqual(await history.getByRole("columnheader").allTextContents(), [
    "Period",
    "Cost",
    "Words",
    "Audio",
    "Previews",
  ]);
  assert.deepEqual(await history.getByRole("rowheader").allTextContents(), [
    "Last 7 days",
    "Last 30 days",
  ]);
  assert.deepEqual(await history.getByRole("cell").allTextContents(), [
    "US$0.26",
    "1,024",
    "6m 28s",
    "2",
    "US$0.51",
    "2,024",
    "12m 48s",
    "2",
  ]);
  for (const width of [320, 560, 561, 801, 1280]) {
    await p.setViewportSize({ width, height: 880 });
    assert(
      await history.evaluate((table) => {
        const [head, week, month] = Array.from(table.rows, (row) =>
          Array.from(row.cells, (cell) => cell.getBoundingClientRect()),
        );
        const narrow = innerWidth <= 560;
        return (
          table.scrollWidth <= table.clientWidth &&
          head.every((label, i) => {
            const a = week[i],
              b = month[i];
            return narrow
              ? label.right <= a.left &&
                  a.right <= b.left &&
                  Math.abs(a.y - b.y) < 1
              : label.bottom <= a.top &&
                  a.bottom <= b.top &&
                  a.right === b.right;
          })
        );
      }),
      "Usage labels align with both periods at " + width,
    );
  }
  await p.reload();
  await waitForCost("US$0.26");
  assert.deepEqual(
    (await totals()).map((row) => row.words),
    [1024, 2024],
  );
  await p.click("#usage-toggle");
  p.once("dialog", (d) => d.dismiss());
  await p.click("#clear-usage");
  assert.equal((await totals())[0].words, 1024);
  p.once("dialog", (d) => d.accept());
  await p.click("#clear-usage");
  await waitForCost("US$0.00");
  assert.equal((await totals())[1].words, 0);
  assert(await p.isVisible("#key-badge"));
  console.log("Rolling usage, simultaneous previews, reload and clear OK");
  const article = await ctx.newPage();
  await article.route("https://fixture.invalid/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<nav>Skip navigation</nav><article><h1>Chapter one</h1><p>The lake was quiet.</p><aside>Ignore this</aside><p>We walked home.</p></article>",
    }),
  );
  await article.goto("https://fixture.invalid/");
  const texts = await sw.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: "https://fixture.invalid/*" });
    const target = { tabId: tab.id };
    await chrome.scripting.executeScript({
      target,
      files: ["player.js", "article.js", "content.js"],
    });
    const [result] = await chrome.scripting.executeScript({
      target,
      func: async () => {
        const parts = [];
        chrome.runtime.sendMessage = async (m) => {
          if (m.action === "start") parts.push(m.parts.join(" "));
          return { ok: true };
        };
        await globalThis.startOverread();
        const p = document.querySelector("p");
        getSelection().selectAllChildren(p);
        document.documentElement.lastElementChild.remove();
        await globalThis.startOverread();
        return parts;
      },
    });
    return result.result;
  });
  assert.deepEqual(texts, [
    "Chapter one The lake was quiet. We walked home.",
    "The lake was quiet.",
  ]);
  console.log("Web article and selection extraction OK");
  const r = await ctx.newPage();
  await r.goto(root + "reader.html");
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText("A short sentence on the first page.");
  await r.setInputFiles("#file", {
    name: "sample.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  });
  await r.waitForSelector("[data-read]", { timeout: 6000 }).catch(async (e) => {
    console.log(await r.innerText("#status"));
    throw e;
  });
  assert.equal(
    await r.innerText("#status"),
    "Select text or use the pen to annotate this single-page PDF.",
  );
  const documentEstimate = () =>
    r.evaluate(async () => {
      await globalThis.startOverread(true);
      const host = document.querySelector("[data-overread-player]");
      const root = chrome.dom.openOrClosedShadowRoot(host);
      const line = root.querySelector("[data-cost]").textContent;
      root.querySelector('[data-act="stop"]').click();
      return line;
    });
  assert.match(
    await documentEstimate(),
    /7 words in this document\s+Under US\$0\.01/,
  );
  await r.click("#pen");
  const box = await r.locator("canvas").first().boundingBox();
  await r.mouse.move(box.x + 100, box.y + 100);
  await r.mouse.down();
  await r.mouse.move(box.x + 180, box.y + 160);
  await r.mouse.up();
  assert(await r.isEnabled("#undo"));
  await r.click("#undo");
  await r.click("#redo");
  const downloading = r.waitForEvent("download", { timeout: 6000 });
  await r.click("#download");
  const file = await downloading;
  assert.equal(await file.failure(), null);
  await r.goto(root + "reader.html?text");
  await r.fill(
    "#paste",
    "A short first paragraph.\n\nAnother paragraph below.",
  );
  await r.click("#show-text");
  assert.match(
    await documentEstimate(),
    /7 words in this document\s+Under US\$0\.01/,
  );
  console.log("PDF and pasted text counts, pen, undo, redo and export OK");
  if (process.env.OPENAI_API_KEY) {
    const tab = ctx.waitForEvent("page", { timeout: 5000 });
    await p.fill(
      "#paste",
      "The lake was quiet. Why was the gate open? A fox ran across the path.\n\nThe sun came out and the sky turned blue.",
    );
    await p.click("#read-paste");
    const reader = await tab;
    await reader.waitForLoadState();
    const state = () =>
      reader.evaluate(
        () =>
          new Promise((resolve) => {
            const listener = (m) => {
              if (m.state) {
                chrome.runtime.onMessage.removeListener(listener);
                resolve(m.state);
              }
            };
            chrome.runtime.onMessage.addListener(listener);
            setTimeout(() => resolve(null), 2500);
          }),
      );
    let next;
    for (let i = 0; i < 30; i++) {
      next = await state();
      if (!next || next.error || next.elapsed > 0.15) break;
    }
    console.log("Playback", next?.status, next?.elapsed, next?.error);
    assert(next?.elapsed > 0);
    assert(await reader.evaluate(() => CSS.highlights.has("overread-word")));
    const control = (command, value) =>
      reader.evaluate(
        ([command, value]) =>
          chrome.runtime.sendMessage({ action: "control", command, value }),
        [command, value],
      );
    await control("toggle");
    await control("speed", 1.5);
    await control("seek", 0.5);
    await reader.waitForTimeout(300);
    next = await state();
    assert(
      !next.playing &&
        next.speed === 1.5 &&
        Math.abs(next.progress - 0.5) < 0.03,
    );
    await control("toggle");
    await reader.waitForTimeout(400);
    assert((await state()).progress > 0.5);
    await control("passage", 1);
    for (let i = 0; i < 20; i++) {
      next = await state();
      if (next?.index === 1 && next.elapsed && next.status === "Reading") break;
    }
    assert(next.index === 1 && next.status === "Reading");
    await control("jump", -15);
    await reader.waitForTimeout(200);
    assert.equal((await state()).index, 0);
    await control("stop");
    console.log("Realtime play, pause, speed, seek, resume and stop OK");
  }
} finally {
  await ctx.close();
  await rm(dir, { recursive: true, force: true });
}
