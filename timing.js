// Before audio arrives, use the same pace for the timeline and price estimate.
export function estimatedSeconds(words) {
  return words * 0.38;
}

export function position(lengths, seconds) {
  for (let i = 0; i < lengths.length; i++) {
    if (seconds < lengths[i] || i === lengths.length - 1)
      return [i, Math.max(0, Math.min(1, seconds / lengths[i]))];
    seconds -= lengths[i];
  }
}

// Measure energy in 10 ms frames of 24 kHz PCM. Keep brief gaps inside
// words, but leave longer pauses out of the time distributed across words.
function speechClock(pcm) {
  if (!pcm?.length) return;
  const levels = [];
  let peak = 0;
  for (let i = 0; i + 240 <= pcm.length; i += 240) {
    let energy = 0;
    for (let j = i; j < i + 240; j++) energy += pcm[j] ** 2;
    levels.push(energy);
    peak = Math.max(peak, energy);
  }
  const frames = [],
    pauses = [];
  let next = 0;
  for (const [i, energy] of levels.entries()) {
    if (energy <= peak * 0.025 ** 2) continue;
    if (frames.length && i - next >= 10) {
      pauses.push({ at: frames.length, gap: i - next });
    } else if (frames.length) {
      for (let j = next; j < i; j++) frames.push(j);
    }
    frames.push(i);
    next = i + 1;
  }
  if (frames.length) return { frames, pauses };
}

const punctuation = /[.,;:!?…。！？、，][”’"')\]]*$/u;
const letters = (word) => word.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();

// Transcript deltas arrive in bursts, not at word boundaries. Use their
// text for punctuation and expansions ("42" → "forty two") when it lines
// up with the page. Never change the indices used for clicks and highlights.
function spokenWords(source, transcript) {
  if (!transcript) return source;
  const spoken = transcript.trim().split(/\s+/);
  const words = [];
  let j = 0;
  for (const [i, word] of source.entries()) {
    if (j >= spoken.length) return source;
    if (letters(word) === letters(spoken[j])) {
      words.push(punctuation.test(spoken[j]) ? spoken[j] : word);
      j++;
      continue;
    }
    if (!/\d/.test(word)) return source;
    const start = j;
    const next = source[i + 1];
    while (j < spoken.length && (!next || letters(spoken[j]) !== letters(next)))
      j++;
    if (j === start || j - start > 12) return source;
    words.push(spoken.slice(start, j).join(" "));
  }
  return j === spoken.length ? words : source;
}

function weight(word) {
  const text = letters(word);
  // Common unstressed words occupy less time than their spelling suggests.
  const short =
    /^(the|of|a|an|to|in|and|or|for|at|on|with|as|is|was|it|that)$/.test(text);
  return (
    (1 + 0.6 * text.length) * (short ? 0.6 : 1) +
    (punctuation.test(word) ? 1.3 : 0)
  );
}

// Anchor phrase boundaries at nearby pauses. Prefer longer silences, and
// reject matches that would squeeze a whole phrase into a few frames.
function alignPauses(words, starts, pauses) {
  const result = [0];
  const end = starts.at(-1);
  let last = 0;
  for (let i = 1; i <= words.length; i++) {
    let target = end;
    if (i < words.length) {
      if (!punctuation.test(words[i - 1])) continue;
      let best = Math.min(75, end * 0.16 + 10);
      for (const { at, gap } of pauses) {
        const score = Math.abs(at - starts[i]) + Math.max(0, 30 - gap);
        if (
          score >= best ||
          at - result[last] < (starts[i] - starts[last]) * 0.45 ||
          end - at < (end - starts[i]) * 0.45
        )
          continue;
        target = at;
        best = score;
      }
      if (target === end) continue;
    }
    const scale = (target - result[last]) / (starts[i] - starts[last]);
    for (let j = last + 1; j < i; j++)
      result[j] = result[last] + (starts[j] - starts[last]) * scale;
    result[i] = target;
    last = i;
  }
  return result;
}

export function timing(text, duration, { pcm, transcript } = {}) {
  const source = text.match(/\S+/gu);
  if (!source) return [];
  const words = spokenWords(source, transcript);
  const clock = speechClock(pcm);
  const weights = words.map(weight);
  const length = clock?.frames.length ?? duration;
  const unit = length / weights.reduce((a, b) => a + b, 0);
  const starts = [0];
  for (const w of weights) starts.push(starts.at(-1) + w * unit);
  if (!clock) return starts.slice(0, -1);

  const positions = alignPauses(words, starts, clock.pauses);
  return positions.slice(0, -1).map((pos, i) => {
    if (!i) return 0;
    const frame = Math.floor(pos);
    return (clock.frames[frame] + (pos - frame)) / 100;
  });
}
