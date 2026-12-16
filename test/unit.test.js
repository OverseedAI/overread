import test from "node:test";
import assert from "node:assert/strict";
import { position, timing } from "../timing.js";
import { narrate, wav } from "../realtime.js";
test("seeking clamps and crosses passages", () => {
  assert.deepEqual(position([3, 7], -2), [0, 0]);
  assert.deepEqual(position([3, 7], 3), [1, 0]);
  assert.deepEqual(position([3, 7], 6.5), [1, 0.5]);
  assert.deepEqual(position([3, 7], 50), [1, 1]);
});
test("word timing follows the audio through pauses at different volumes", () => {
  for (const level of [80, 16_000]) {
    const pcm = new Int16Array(4 * 24000);
    pcm.fill(level, 4800, 28800); // 0.2–1.2 seconds
    pcm.fill(-level, 62400, 86400); // 2.6–3.6 seconds
    const starts = timing("One two three four", 4, {
      pcm,
      transcript: "One two. Three four.",
    });
    assert.equal(starts[0], 0);
    assert(starts[1] > 0.2 && starts[1] < 1.2);
    assert.equal(starts[2], 2.6);
    assert(starts[3] > 2.6 && starts[3] < 3.6);
  }
});
test("brief stops inside a phrase do not steal a sentence boundary", () => {
  const pcm = new Int16Array(4 * 24000).fill(1200);
  pcm.fill(0, 19200, 22800);
  pcm.fill(0, 38400, 57600);
  const starts = timing("One two three. Four five six.", 4, { pcm });
  assert.equal(starts[3], 2.4);
  assert(starts.every((t, i) => t < 4 && (!i || t > starts[i - 1])));
});
test("spoken numbers retain a single selectable word on the page", () => {
  const text = "Room 42 is ready.";
  const source = timing(text, 3);
  const spoken = timing(text, 3, { transcript: "Room forty two is ready." });
  assert.equal(spoken.length, 4);
  assert(spoken[2] > source[2]);
  assert.deepEqual(
    timing(text, 3, { transcript: "I read different words." }),
    source,
  );
});
test("absent or silent audio keeps a stable start per source word", () => {
  const pcm = new Int16Array(24000);
  assert.deepEqual(timing("  one   two ", 1, { pcm }), [0, 0.5]);
  assert.deepEqual(timing("one two", 1), [0, 0.5]);
  assert.deepEqual(timing("", 1), []);
  assert.deepEqual(timing("hello", 1), [0]);
  const starts = timing("Olá, 世界. مرحبا بالعالم!", 1, { pcm });
  assert.equal(starts.length, 4);
  assert(starts.every((t, i) => t < 1 && (!i || t > starts[i - 1])));
});
test("24kHz mono PCM envelope", async () => {
  const d = new DataView(await wav([new Uint8Array(16)]).arrayBuffer());
  assert.equal(d.getUint32(24, true), 24000);
  assert.equal(d.getUint32(40, true), 16);
  assert.equal(d.byteLength, 60);
});
test("aborted request does not connect", async () => {
  await assert.rejects(
    narrate("dummy", {}, "never send", AbortSignal.abort()),
    { name: "AbortError" },
  );
});
