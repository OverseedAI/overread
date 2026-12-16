import { estimatedSeconds } from "./timing.js";

// Standard USD per million tokens, checked 2026-12-14.
// https://developers.openai.com/api/docs/pricing
const prices = {
  "gpt-realtime-2.1-mini": { input: 0.6, text: 2.4, audio: 20 },
  "gpt-realtime-2.1": { input: 4, text: 24, audio: 64 },
};

export function estimate(stats, { model, precise, instructions = "" }) {
  const rates = prices[model];
  if (!rates || !stats?.words) return null;
  const { words, chars, passages, scope } = stats;
  // Same initial pacing as Playback. Speed is applied locally, after billing.
  const seconds = estimatedSeconds(words);
  const text = Math.ceil(chars / 4);
  const input = text + passages * (80 + Math.ceil(instructions.length / 4));
  // One assistant audio token per 50 ms, plus the transcript.
  const usd =
    (input * rates.input + text * rates.text + seconds * 20 * rates.audio) /
      1e6 +
    (precise ? (seconds / 60) * 0.006 : 0);
  return { usd, words, scope, model, precise };
}
