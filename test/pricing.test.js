import { test } from "node:test";
import assert from "node:assert/strict";
import { estimate } from "../pricing.js";
const page = { words: 1000, chars: 6000, passages: 20, scope: "full article" };
const prefs = { model: "gpt-realtime-2.1-mini" };
test("estimate includes repeated prompts, transcript and audio at original speed", () => {
  const mini = estimate(page, prefs);
  assert.equal(mini.words, page.words);
  assert.equal(mini.usd, (3100 * 0.6 + 1500 * 2.4 + 7600 * 20) / 1e6);
  assert.deepEqual(estimate(page, { ...prefs, speed: 3 }), mini);
  assert.ok(
    estimate(page, { ...prefs, instructions: "speak softly" }).usd > mini.usd,
  );
  assert.equal(
    estimate(page, { model: "gpt-realtime-2.1" }).usd,
    (3100 * 4 + 1500 * 24 + 7600 * 64) / 1e6,
  );
  // Upgrading with the legacy preference must never add a surcharge.
  assert.deepEqual(estimate(page, { ...prefs, precise: true }), mini);
});
test("no misleading price on empty pages or unknown models", () => {
  assert.equal(estimate({}, prefs), null);
  assert.equal(estimate(page, {}), null);
});
