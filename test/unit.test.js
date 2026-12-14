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
test("optional alignment and local fallback", () => {
  assert.deepEqual(
    timing("one two", 1, [{ start: 0 }, { start: 0.6 }]),
    [0, 0.6],
  );
  assert.deepEqual(timing("one two", 1, []), [0, 0.5]);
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
