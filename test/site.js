import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const siteUrl = new URL("../site/index.html", import.meta.url).href;
const projectUrl = "https://github.com/OverseedAI/overread";
const storeUrl =
  "https://chromewebstore.google.com/detail/overread/nolcpkcebbjddbpdompppbmojdfflegl";

test("landing page", async (t) => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM,
  });
  t.after(() => browser.close());

  await t.test(
    "seek in a clip served without HTTP range support",
    async (t) => {
      const page = await browser.newPage({ offline: true });
      t.after(() => page.close());
      page.setDefaultTimeout(3500);
      const origin = "https://overread.test/";
      let downloads = 0;
      await page.route(origin + "**", (route) => {
        const file = route.request().url().slice(origin.length) || "index.html";
        if (file === "lookout.mp3") downloads++;
        return route.fulfill({
          status: 200,
          path: fileURLToPath(new URL(file, siteUrl)),
        });
      });
      await page.goto(origin);
      await page.waitForFunction(
        () => document.querySelector("audio").readyState >= 1,
      );
      const sample = page.locator("figure.demo");
      assert.match(
        await sample.locator("figcaption").innerText(),
        /AI narration by Marin/,
      );
      assert.match(
        await sample.locator("audio").getAttribute("aria-label"),
        /Marin/,
      );
      const slider = page.getByRole("slider", { name: "Sample position" });
      await slider.press("ArrowRight");
      await page.waitForFunction(() => {
        const audio = document.querySelector("audio");
        return audio.paused && !audio.seeking && audio.currentTime > 0.15;
      });
      // Leave the last word highlighted through Marin's sentence breaks.
      for (const [at, word] of [
        [4.4, "gold."],
        [4.7, "A"],
        [9.4, "something."],
        [9.7, "For"],
      ]) {
        await slider.fill(String(at));
        assert.equal(
          await page.locator("#passage .current").textContent(),
          word,
        );
      }
      await page.getByText("nothing", { exact: true }).click();
      await page.waitForFunction(() => {
        const audio = document.querySelector("audio");
        return !audio.paused && !audio.seeking && audio.currentTime > 10;
      });
      assert.equal(downloads, 1);
    },
  );

  for (const [width, height] of [
    [320, 720],
    [360, 800],
    [846, 768],
    [1366, 900],
  ]) {
    await t.test(`${width}×${height} viewport`, async (t) => {
      const page = await browser.newPage({
        viewport: { width, height },
        reducedMotion: "reduce",
        offline: true,
      });
      t.after(() => page.close());
      page.setDefaultTimeout(4000);
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("request", (request) => {
        if (request.url().startsWith("http")) errors.push(request.url());
      });
      await page.goto(siteUrl);
      await page.evaluate(() => document.fonts.ready);

      const heading = page.getByRole("heading", { level: 1, name: /\S/ });
      assert.ok(await heading.isVisible(), "a named heading is visible");
      assert.match(await heading.innerText(), /\S/);

      for (const selector of [".hero .download", "#install .release"]) {
        const link = page.locator(selector);
        assert.ok(await link.isVisible());
        assert.equal(await link.getAttribute("href"), storeUrl);
      }
      for (const href of ["#install", projectUrl]) {
        const link = page
          .getByRole("link")
          .and(page.locator(`a[href="${href}"]:visible`))
          .first();
        assert.ok(await link.isVisible(), `a link to ${href} is visible`);
      }
      assert.equal(await page.locator("#install").count(), 1);
      assert.equal(
        await page.locator('link[rel="canonical"]').getAttribute("href"),
        "https://overread.overseed.ai/",
      );

      const images = await page.locator("img").evaluateAll(async (elements) => {
        return Promise.all(
          elements.map(async (image) => {
            image.loading = "eager";
            const decoded = await image.decode().then(
              () => image.naturalWidth > 0 && image.naturalHeight > 0,
              () => false,
            );
            return { src: image.currentSrc || image.src, decoded };
          }),
        );
      });
      const localImages = images.filter(({ src }) => src.startsWith("file:"));
      assert.ok(localImages.length > 0, "the page has local images");
      for (const { src, decoded } of localImages) {
        assert.ok(decoded, `image loads: ${src}`);
      }

      const button = page.getByRole("button", { name: /sample/i });
      const slider = page.getByRole("slider", { name: "Sample position" });
      const audio = page.locator("audio");
      await page.waitForFunction(
        () => document.querySelector("audio").readyState >= 1,
      );
      await button.scrollIntoViewIfNeeded();
      const initial = await button.boundingBox();
      await button.click();
      await page.waitForFunction(
        () => document.querySelector("audio").currentTime > 0.25,
      );
      await button.click();
      assert.equal(await audio.evaluate((el) => el.paused), true);
      assert.deepEqual(await button.boundingBox(), initial);
      await page
        .getByRole("combobox", { name: "Playback speed" })
        .selectOption("1.5");
      assert.equal(await audio.evaluate((el) => el.playbackRate), 1.5);
      await page.getByText("raven", { exact: true }).click();
      await page.waitForFunction(() => {
        const audio = document.querySelector("audio");
        return audio.currentTime > 4 && !audio.paused;
      });
      await button.click();
      await slider.press("Home");
      await slider.press("ArrowRight");
      assert.equal(
        await page.locator("#passage .current").textContent(),
        "the",
      );
      await page.getByRole("link", { name: /usage fees/i }).click();
      assert.equal(await page.locator("#cost").evaluate((el) => el.open), true);
      await page.locator("#cost summary").click();
      assert.equal(
        await page.locator("#cost").evaluate((el) => el.open),
        false,
      );

      const { clientWidth, scrollWidth } = await page.evaluate(() => ({
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
      }));
      assert.ok(
        scrollWidth <= clientWidth,
        `page scroll width ${scrollWidth} exceeds viewport width ${clientWidth}`,
      );

      await page.getByRole("link", { name: "Privacy", exact: true }).click();
      assert.equal(page.url(), new URL("privacy/", siteUrl).href);
      // file:// shows a directory listing instead of serving its index.
      await page.goto(new URL("index.html", page.url()).href);
      await page.evaluate(() => document.fonts.ready);
      assert.equal(
        await page.locator('link[rel="canonical"]').getAttribute("href"),
        "https://overread.overseed.ai/privacy/",
      );
      assert.equal(await page.locator("h1").innerText(), "Privacy policy");
      assert.ok(
        await page.getByRole("link", { name: "hal@overseed.ai" }).isVisible(),
      );
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        "privacy policy fits the viewport",
      );
      assert.deepEqual(errors, []);
    });
  }
});
