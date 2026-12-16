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
export function timing(text, duration, words) {
  const tokens = text.split(/\s+/);
  if (
    words?.length === tokens.length &&
    words.every((w, i) => i === 0 || w.start >= words[i - 1].start)
  )
    return words.map((w) => w.start);
  const weights = tokens.map(
    (t) => Math.sqrt(t.length) + (/[.,;!?]$/.test(t) ? 1 : 0),
  );
  const unit = duration / weights.reduce((a, b) => a + b, 0);
  let time = 0;
  return weights.map((w) => {
    const start = time;
    time += unit * w;
    return start;
  });
}
