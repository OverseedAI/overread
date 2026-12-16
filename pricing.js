import { estimatedSeconds } from "./timing.js";

// Standard USD per million tokens, checked 2026-12-15.
// https://developers.openai.com/api/docs/pricing
const prices = {
  "gpt-realtime-2.1-mini": { input: 0.6, cached: 0.06, text: 2.4, audio: 20 },
  "gpt-realtime-2.1": { input: 4, cached: 0.4, text: 24, audio: 64 },
};

// Overread sends only text. Cached input is already included in input_tokens.
// A disconnected stream may have audio but no final token counts.
export function generationCost(
  model,
  usage,
  { seconds, inputChars, outputChars },
) {
  if (!Object.hasOwn(prices, model)) return null;
  const rates = prices[model];
  const input = usage?.input_tokens ?? Math.ceil(inputChars / 4);
  const details = usage?.input_token_details;
  const cached = Math.min(
    input,
    details?.cached_tokens ?? details?.cached_tokens_details?.text_tokens ?? 0,
  );
  const output = usage?.output_token_details;
  const audio = output?.audio_tokens ?? Math.ceil(seconds * 20);
  const text =
    output?.text_tokens ??
    (usage?.output_tokens != null
      ? Math.max(0, usage.output_tokens - audio)
      : Math.ceil(outputChars / 4));
  return (
    ((input - cached) * rates.input +
      cached * rates.cached +
      text * rates.text +
      audio * rates.audio) /
    1e6
  );
}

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
