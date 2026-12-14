import { authorize, narrate, models } from "../realtime.js";
import assert from "node:assert/strict";
const settings = { model: models[0], voice: "marin" };
const text =
  "The lake was quiet. Why was the gate open? A fox ran across the path.";
const secret = await authorize(process.env.OPENAI_API_KEY, settings);
const { blob, transcript } = await narrate(
  secret,
  settings,
  text,
  new AbortController().signal,
);
console.log(blob.size, transcript);
assert(blob.size > 48000);
const normalize = (s) => s.toLowerCase().replace(/[^a-z]/g, "");
assert.equal(normalize(transcript), normalize(text));
