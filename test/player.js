import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { voiceGroups } from "../voice-picker.js";

const playerPath = fileURLToPath(new URL("../player.js", import.meta.url));
const ready = {
  title: "A very long title ".repeat(10),
  duration: 90,
  elapsed: 0,
  progress: 0,
  index: 0,
  passages: 3,
  cost: { usd: 0.2, words: 1234, scope: "full article" },
  voiceGroups,
  voice: "shimmer",
  speed: 1.75,
  follow: true,
  playing: false,
};
const reading = {
  playing: true,
  status: "Reading",
  elapsed: 18,
  progress: 0.2,
};
const states = [
  ["ready", ready],
  ["preparing", { playing: true, status: "Preparing…" }],
  ["buffering", { status: "Buffering…" }],
  ["playing", reading],
  ["paused", { playing: false, status: "Paused" }],
  ["finished", { ended: true, progress: 1, elapsed: 90, index: 2 }],
];

test("floating player", async (t) => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM,
  });
  t.after(() => browser.close());

  for (const [width, height] of [
    [320, 568],
    [480, 260],
    [1280, 800],
  ]) {
    await t.test(`${width}×${height} viewport`, async (t) => {
      const page = await browser.newPage({
        viewport: { width, height },
        reducedMotion: "reduce",
        offline: true,
      });
      t.after(() => page.close());
      page.setDefaultTimeout(4000);
      await page.setContent("<!doctype html><div data-overread-player></div>");
      await page.addScriptTag({ path: playerPath });
      await page.evaluate(() => {
        const host = document.querySelector("[data-overread-player]");
        const root = host.attachShadow({ mode: "open" });
        globalThis.commands = [];
        globalThis.updatePlayer = globalThis.overreadPlayer(root, (...args) => {
          globalThis.commands.push(args);
        });
      });
      const update = (state) =>
        page.evaluate((next) => updatePlayer(next), state);
      const player = page.getByRole("region", { name: "Overread player" });
      const status = player.locator("[data-status]");
      const control = (selector) => player.locator(`${selector}:visible`);
      const play = control('[data-act="toggle"]');
      const collapse = control('[data-act="collapse"]');
      const speed = control("[data-speed]");
      const voice = control("[data-voice]");
      const follow = control('[data-act="follow"]');
      const scrub = control("[data-scrub]");
      const cost = player.locator("[data-cost]");
      const assertCost = async (count, estimate) => {
        assert.equal(await cost.locator("[data-count]").textContent(), count);
        assert.equal(
          await cost.locator("[data-estimate]").textContent(),
          estimate,
        );
        assert.doesNotMatch(await cost.textContent(), /·/);
        await fits(cost, "cost row");
        assert.ok(
          await cost.evaluate((row) => {
            const bounds = row.getBoundingClientRect();
            const [count, estimate] = ["[data-count]", "[data-estimate]"].map(
              (selector) => {
                const range = document.createRange();
                range.selectNodeContents(row.querySelector(selector));
                return [...range.getClientRects()];
              },
            );
            return (
              count.length === 1 &&
              estimate.length === 1 &&
              count[0].right <= estimate[0].left &&
              Math.abs(count[0].top - estimate[0].top) <= 1 &&
              [...count, ...estimate].every(
                (rect) =>
                  rect.left >= bounds.left &&
                  rect.right <= bounds.right &&
                  rect.top >= bounds.top &&
                  rect.bottom <= bounds.bottom,
              ) &&
              row.scrollWidth <= row.clientWidth
            );
          }),
          "count precedes the estimate on one line without clipping",
        );
      };
      const fits = async (element, label) => {
        const box = await element.boundingBox();
        const viewport = page.viewportSize();
        assert.ok(
          box && box.width > 0 && box.height > 0,
          `${label} is visible`,
        );
        assert.ok(
          box.x >= 0 &&
            box.y >= 0 &&
            box.x + box.width <= viewport.width &&
            box.y + box.height <= viewport.height,
          `${label} outside viewport: ${JSON.stringify(box)}`,
        );
        return box;
      };

      await t.test("steady controls and no redundant status text", async () => {
        let baseline;
        for (const [name, state] of states) {
          await update(state);
          const box = await fits(player, name);
          assert.ok(box.height <= 185, "keep the dock compact");
          assert.ok(await status.isHidden(), name);
          await assertCost("1,234 words in this article", "About US$0.20");
          assert.equal(
            await player.getByText(/^(Reading|Paused)$/i).count(),
            0,
          );
          const boxes = await Promise.all(
            [play, voice, speed, follow, scrub].map((el) => fits(el, name)),
          );
          baseline ??= boxes;
          assert.deepEqual(boxes, baseline, name);
          assert.equal(
            await player.evaluate((el) => el.classList.contains("loading")),
            ["preparing", "buffering"].includes(name),
          );
        }
        assert.equal(await play.getAttribute("aria-label"), "Replay");
        await update({ cost: { usd: 0.001, words: 1, scope: "selection" } });
        await assertCost("1 word selected", "Under US$0.01");
        await update({
          cost: { usd: 24.58, words: 157234, scope: "document" },
        });
        await assertCost("157,234 words in this document", "About US$24.58");
        await update({ cost: null });
        assert.ok(
          await cost.isHidden(),
          "hide both fields without an estimate",
        );
        await update({ cost: ready.cost });
        await assertCost("1,234 words in this article", "About US$0.20");
      });

      await t.test("Escape dismisses only the open picker", async () => {
        for (const picker of [voice, speed]) {
          await picker.click();
          const first = picker.locator("option").first();
          const last = picker.locator("option").last();
          await fits(first, "first choice");
          await fits(last, "last choice");
          await page.keyboard.press("Escape");
          assert.ok(await first.isHidden());
          assert.ok(await picker.isVisible());
        }
        await voice.click();
        assert.deepEqual(await voice.locator("legend").allTextContents(), [
          "Female",
          "Male",
        ]);
        await voice.locator('[value="cedar"]').click();
        await speed.click();
        await speed.locator('[value="1.5"]').click();
        assert.deepEqual(await page.evaluate(() => commands.splice(0)), [
          ["voice", "cedar"],
          ["speed", 1.5],
        ]);
      });

      await t.test(
        "preview a seek position and commit only on release",
        async () => {
          await update({ ...reading, ended: false });
          const box = await scrub.boundingBox();
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          assert.match(
            await player.locator(".seek-preview").textContent(),
            /0:4[45]/,
          );
          await page.mouse.down();
          await update({ progress: 0.3, elapsed: 27 });
          assert.deepEqual(await page.evaluate(() => commands), []);
          assert.ok(Math.abs(Number(await scrub.inputValue()) - 500) < 10);
          await page.mouse.up();
          const actions = await page.evaluate(() => commands.splice(0));
          assert.equal(actions.length, 1);
          assert.equal(actions[0][0], "seek");
          assert.ok(Math.abs(actions[0][1] - 0.5) < 0.01);
        },
      );

      await t.test("minimize, expand and recover from an error", async () => {
        await collapse.click();
        assert.ok(await speed.isHidden());
        assert.equal(await play.count(), 1);
        assert.ok((await fits(player, "mini")).height <= 50);
        await collapse.press("Enter");
        const before = await play.boundingBox();
        await collapse.click();
        const error = "Could not start narration. Try again.";
        await update({ error, playing: false, status: "Paused" });
        assert.ok(await speed.isVisible(), "error expands the player");
        assert.equal(await status.innerText(), error);
        assert.deepEqual(await play.boundingBox(), before);
        await fits(player, "error");
        await play.click();
        assert.deepEqual(await page.evaluate(() => commands.splice(0)), [
          ["toggle"],
        ]);
        await update({ ...reading, error: "" });
        assert.ok(await status.isHidden());
        assert.equal(await play.getAttribute("aria-label"), "Pause");
      });

      if (width === 1280)
        await t.test("drag and resize keep the player reachable", async () => {
          const title = await player.locator(".head .title").boundingBox();
          await page.mouse.move(title.x + 20, title.y + 10);
          await page.mouse.down();
          await page.mouse.move(735, 400, { steps: 3 });
          await page.mouse.up();
          assert.ok((await fits(player, "dragged")).x < 735);
          await page.setViewportSize({ width: 320, height: 260 });
          // The viewport changes before Chromium delivers resize and lays out
          // the dock. Sample the first painted frame after that resize.
          await page.evaluate(
            () =>
              new Promise((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(resolve)),
              ),
          );
          await fits(player, "resized");
          await collapse.click();
          await fits(player, "resized mini");
          await collapse.click();
          await fits(player, "expanded after resize");
        });

      await update({ unavailable: true, error: "No readable text." });
      assert.ok(await play.isHidden());
      assert.ok(await collapse.isHidden());
      assert.ok(await control('[data-act="settings"]').isVisible());
      assert.ok(await control('[data-act="stop"]').isVisible());
    });
  }
});
