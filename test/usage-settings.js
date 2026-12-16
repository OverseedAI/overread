import assert from "node:assert/strict";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const dir = await mkdtemp(join(tmpdir(), "overread-usage-settings-"));
let ctx;

try {
  await cp(resolve("dist"), dir, { recursive: true });
  // The 0.3 background acknowledged unknown actions without handling them.
  await writeFile(
    join(dir, "background.js"),
    `chrome.runtime.onMessage.addListener(({ action }, sender, reply) => {
      reply(action === "options"
        ? { keyPresent: false, remember: false, consent: false, speed: 1 }
        : { ok: true });
    });`,
  );

  ctx = await chromium.launchPersistentContext("", {
    channel: "chromium",
    executablePath: process.env.CHROMIUM,
    headless: true,
    args: ["--disable-extensions-except=" + dir, "--load-extension=" + dir],
    timeout: 8000,
  });
  const worker =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 8000 }));
  const settings = await ctx.newPage();
  settings.setDefaultTimeout(3500);
  await settings.goto(new URL("options.html", worker.url()).href);
  await settings.bringToFront();

  const expectTotals = async (stage, row) => {
    const expected = [...row, ...row];
    const result = await settings
      .waitForFunction(
        (expected) => {
          const error = document.querySelector("#usage-error");
          if (!error.hidden) return error.textContent;
          const cells = [...document.querySelectorAll("#usage tbody td")];
          if (
            cells.length === expected.length &&
            cells.every((cell, i) => cell.textContent === expected[i])
          )
            return true;
        },
        expected,
        { timeout: 3500 },
      )
      .catch(async (error) => {
        const actual = await settings
          .locator("#usage tbody td")
          .allTextContents();
        throw new Error(
          `${stage}: expected ${JSON.stringify(expected)}, saw ${JSON.stringify(actual)}`,
          { cause: error },
        );
      });
    assert.equal(await result.jsonValue(), true, stage);
  };

  const empty = ["US$0.00", "0", "0s", "0"];
  const preview = ["US$0.25", "1,024", "1m 5s", "1"];
  await expectTotals("Initial usage with the 0.3 background", empty);
  await settings.evaluate(async () => {
    if (document.hidden) throw new Error("Settings must stay visible");
    const { reportUsage } = await import("./usage.js");
    await reportUsage({ usd: 0.25, words: 1024, seconds: 65 }, true);
  });
  await expectTotals("Automatic refresh after a preview", preview);
  await settings.reload();
  await expectTotals("Persisted preview after reloading Settings", preview);

  // A narration is produced in a different document. Its commit should
  // refresh the visible table without a visibility change or a timer tick.
  const player = await ctx.newPage();
  await player.goto(new URL("offscreen.html", worker.url()).href);
  await settings.bringToFront();
  await settings.waitForFunction(() => !document.hidden);
  await player.evaluate(async () => {
    const { reportUsage } = await import("./usage.js");
    await reportUsage({ usd: 0.1, words: 24, seconds: 5 });
  });
  const combined = ["US$0.35", "1,048", "1m 10s", "1"];
  await expectTotals("Narration from another document", combined);
  await player.evaluate(async () => {
    const { reportUsage } = await import("./usage.js");
    IDBFactory.prototype.open = () => {
      throw new DOMException("Write failed", "QuotaExceededError");
    };
    await reportUsage({ usd: 1, words: 100, seconds: 30 });
  });
  await settings.getByText(/Totals may be incomplete/).waitFor();
  await player.close();

  // Simulate a real storage error separately from a stale worker. Retrying
  // must recover the existing rows without reloading away unsaved settings.
  await settings.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args) {
      if (args[0] === "overread-usage" && !sessionStorage.allowUsage) {
        throw new DOMException("Storage blocked", "SecurityError");
      }
      return open.apply(this, args);
    };
  });
  await settings.reload();
  const retry = settings.getByRole("button", { name: "Retry", exact: true });
  await retry.waitFor();
  assert(await settings.locator("#clear-usage").isDisabled());
  await settings.fill("#instructions", "Pause after headings");
  await settings.evaluate(() => (sessionStorage.allowUsage = "yes"));
  await retry.click();
  await retry.waitFor({ state: "hidden" });
  await expectTotals("Recovery from an unavailable database", combined);
  assert.equal(
    await settings.inputValue("#instructions"),
    "Pause after headings",
  );

  await settings.locator("#usage-toggle").click();
  settings.once("dialog", (dialog) => dialog.accept());
  await settings.getByRole("button", { name: "Clear usage history" }).click();
  await expectTotals("Cleared usage in Settings", empty);
  await settings.reload();
  await expectTotals("Cleared usage after reloading Settings", empty);
  console.log("Usage settings work with the 0.3 background");
} finally {
  try {
    await ctx?.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
