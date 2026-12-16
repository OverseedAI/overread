import { test } from "node:test";
import assert from "node:assert/strict";
import { reportUsage, summarize } from "../usage.js";
import { generationCost } from "../pricing.js";
import { narrate } from "../realtime.js";

const day = 86_400_000;
const now = Date.UTC(2026, 11, 15, 12);

function entry(age, usd, words, seconds, preview = false) {
  return { at: now - age, usd, words, seconds, preview };
}

test("summarize uses separate rolling windows and includes preview usage", () => {
  const entries = [
    entry(day, 0.25, 20, 4),
    entry(0, 0.5, 30, 6, true),
    entry(0, 0.125, 7, 2),
    entry(7 * day - 1, 1, 40, 8, true),
    entry(7 * day, 2, 50, 10),
    entry(30 * day - 1, 4, 60, 12, true),
    entry(30 * day, 8, 70, 14, true),
    entry(-1, 16, 80, 16, true),
  ];

  assert.deepEqual(summarize(entries, now), [
    { days: 7, usd: 1.875, words: 97, seconds: 20, previews: 2 },
    { days: 30, usd: 7.875, words: 207, seconds: 42, previews: 3 },
  ]);
});

test("summarize returns both windows for empty usage", () => {
  assert.deepEqual(summarize([], now), [
    { days: 7, usd: 0, words: 0, seconds: 0, previews: 0 },
    { days: 30, usd: 0, words: 0, seconds: 0, previews: 0 },
  ]);
});

const mini = "gpt-realtime-2.1-mini";
const full = "gpt-realtime-2.1";
const fallback = { seconds: 0.11, inputChars: 9, outputChars: 5 };

function assertCost(actual, expected) {
  assert.equal(typeof actual, "number");
  assert.ok(
    Math.abs(actual - expected) < 1e-12,
    `Expected ${actual} to be within 1e-12 of ${expected}`,
  );
}

test("generationCost prefers actual usage and accepts both cache detail shapes", () => {
  const usage = {
    input_tokens: 100,
    output_tokens: 60,
    output_token_details: { text_tokens: 20, audio_tokens: 40 },
  };

  assertCost(
    generationCost(
      mini,
      { ...usage, input_token_details: { cached_tokens: 25 } },
      fallback,
    ),
    (75 * 0.6 + 25 * 0.06 + 20 * 2.4 + 40 * 20) / 1e6,
  );
  assertCost(
    generationCost(
      full,
      {
        ...usage,
        input_token_details: { cached_tokens_details: { text_tokens: 25 } },
      },
      fallback,
    ),
    (75 * 4 + 25 * 0.4 + 20 * 24 + 40 * 64) / 1e6,
  );
});

test("generationCost rounds fallback token counts up independently", () => {
  assertCost(
    generationCost(mini, undefined, fallback),
    (3 * 0.6 + 2 * 2.4 + 3 * 20) / 1e6,
  );
  assertCost(
    generationCost(full, undefined, fallback),
    (3 * 4 + 2 * 24 + 3 * 64) / 1e6,
  );
});

test("generationCost returns null for an unknown model", () => {
  assert.equal(generationCost("unknown-model", undefined, fallback), null);
});

test("a Realtime response already includes reasoning in text output", () => {
  const usage = {
    input_tokens: 91,
    output_tokens: 195,
    output_token_details: {
      text_tokens: 86,
      audio_tokens: 109,
      reasoning_tokens: 52,
    },
  };
  assertCost(generationCost(mini, usage, fallback), 0.002441);
});

test("a disconnected usage reporter cannot interrupt playback", async (t) => {
  const previous = globalThis.chrome;
  t.after(() => {
    if (previous === undefined) delete globalThis.chrome;
    else globalThis.chrome = previous;
  });
  globalThis.chrome = {
    runtime: {
      sendMessage() {
        throw Error("Extension context invalidated");
      },
    },
  };
  await reportUsage(entry(0, 0.002, 12, 5));
  globalThis.chrome.runtime.sendMessage = async () => {
    throw Error("Port closed");
  };
  await reportUsage(entry(0, 0.002, 12, 5));
});

test("only generated audio or reported usage counts, even on disconnect", async (t) => {
  let socket;
  const original = globalThis.WebSocket;
  t.after(() => {
    globalThis.WebSocket = original;
  });
  globalThis.WebSocket = class {
    constructor() {
      socket = this;
    }
    emit(type, payload = {}) {
      this.onmessage({ data: JSON.stringify({ type, ...payload }) });
    }
    close() {}
  };
  const entries = [];
  const start = (controller) =>
    narrate("test", { model: mini }, "A short passage.", controller.signal, {
      onUsage: (entry) => entries.push(entry),
    });
  const empty = new AbortController();
  const first = start(empty);
  empty.abort();
  await assert.rejects(first, { name: "AbortError" });
  assert.equal(entries.length, 0);

  const chunk = { delta: Buffer.alloc(24000).toString("base64") };
  const pending = new AbortController();
  const second = start(pending);
  socket.emit("response.output_audio.delta", chunk);
  socket.emit("response.output_audio_transcript.delta", { delta: "A short" });
  pending.abort();
  socket.onclose();
  await assert.rejects(second, { name: "AbortError" });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].words, 2);
  assert.equal(entries[0].seconds, 0.5);
  assert(entries[0].usd > 0);

  const third = start(new AbortController());
  socket.emit("response.output_audio.delta", chunk);
  const usage = {
    input_tokens: 100,
    output_token_details: { audio_tokens: 10, text_tokens: 4 },
  };
  socket.emit("response.done", { response: { status: "completed", usage } });
  socket.onclose();
  await third;
  assert.equal(entries.length, 2);
  assert.deepEqual(entries[1], {
    words: 3,
    seconds: 0.5,
    usd: generationCost(mini, usage, fallback),
  });
});
