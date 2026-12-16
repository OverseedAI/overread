import { narrate } from "./realtime.js";
import { reportUsage } from "./usage.js";
import { estimatedSeconds, position, timing } from "./timing.js";
const send = (m) => chrome.runtime.sendMessage(m);
const cache = new Map();
let active,
  cacheSize = 0;
const sum = (a) => a.reduce((x, y) => x + y, 0);
function remember(key, clip) {
  cacheSize -= cache.get(key)?.blob.size ?? 0;
  cache.set(key, clip);
  cacheSize += clip.blob.size;
  while (cacheSize > 96 * 1024 * 1024) {
    const first = cache.keys().next().value;
    cacheSize -= cache.get(first).blob.size;
    cache.delete(first);
  }
}
class Playback {
  constructor({ client, id, title, parts, settings, cost }) {
    Object.assign(this, {
      client,
      id,
      title,
      parts,
      settings,
      cost,
      index: 0,
      offset: 0,
      playing: true,
      error: "",
      jobs: new Map(),
    });
    this.counts = parts.map((p) => p.split(" ").length);
    this.lengths = this.counts.map(estimatedSeconds);
  }
  get ended() {
    return (
      this.index === this.parts.length - 1 &&
      (this.element ? this.element.ended : this.offset === 1)
    );
  }
  snapshot() {
    const {
      id,
      title,
      index,
      settings: { speed, follow },
      playing,
      error,
      element,
      clip,
    } = this;
    const local = element?.currentTime ?? this.offset * this.lengths[index];
    const elapsed = sum(this.lengths.slice(0, index)) + local,
      duration = sum(this.lengths);
    const word = clip
      ? Math.max(
          0,
          clip.starts.findLastIndex((t) => t <= local),
        )
      : (this.cuedWord ?? Math.floor(this.offset * this.counts[index]));
    const status = error
      ? "Paused"
      : !playing
        ? "Paused"
        : !element
          ? "Buffering…"
          : "Reading";
    return {
      voice: this.settings.voice,
      cost: this.cost,
      title,
      index,
      word,
      playing,
      ended: this.ended,
      error,
      elapsed,
      duration,
      progress: elapsed / duration,
      speed,
      follow,
      status,
    };
  }
  emit() {
    if (active !== this) return;
    clearTimeout(this.timer);
    const state = this.snapshot();
    if (this.playing && this.element) {
      // Keep the timeline moving and wake up at the next word, even on
      // faster playback. Paused and buffering states need no polling.
      const next = this.clip.starts[state.word + 1];
      const remaining = (next - this.element.currentTime) / state.speed;
      const delay =
        state.follow && next != null
          ? Math.max(16, Math.min(150, remaining * 1000 + 1))
          : 150;
      this.timer = setTimeout(() => this.emit(), delay);
    }
    send({
      action: "state",
      client: this.client,
      id: this.id,
      state,
    }).catch(() => {});
  }
  unload() {
    if (this.element) {
      this.element.onended = null;
      this.element.pause();
      URL.revokeObjectURL(this.element.src);
      this.element = this.clip = null;
    }
  }
  stop(notify = true) {
    clearTimeout(this.timer);
    this.unload();
    for (const job of this.jobs.values()) job.ctrl.abort();
    active = null;
    if (notify)
      send({
        action: "state",
        client: this.client,
        id: this.id,
        closed: true,
      }).catch(() => {});
  }
  async fetch(i, signal) {
    const text = this.parts[i];
    const { model, voice, instructions } = this.settings;
    const key = JSON.stringify([text, model, voice, instructions]);
    let clip = cache.get(key);
    if (!clip) {
      const { secret, error } = await send({ action: "authorize", voice });
      signal.throwIfAborted();
      if (!secret) throw Error(error || "Authorization failed");
      const { blob, transcript } = await narrate(
        secret,
        this.settings,
        text,
        signal,
        {
          onUsage: reportUsage,
          onFirstAudio: () => {
            if (
              active === this &&
              this.playing &&
              this.index === i &&
              i + 1 < this.parts.length
            )
              this.load(i + 1);
          },
        },
      );
      const pcm = new Int16Array(await blob.slice(44).arrayBuffer());
      signal.throwIfAborted();
      const duration = pcm.length / 24000;
      clip = {
        blob,
        duration,
        starts: timing(text, duration, { pcm, transcript }),
      };
      remember(key, clip);
    }
    this.lengths[i] = clip.duration;
    return clip;
  }
  load(i) {
    if (!this.jobs.has(i)) {
      const ctrl = new AbortController();
      const promise = this.fetch(i, ctrl.signal);
      this.jobs.set(i, { ctrl, promise });
      promise.catch(() => {
        if (this.jobs.get(i)?.ctrl === ctrl) this.jobs.delete(i);
      });
    }
    return this.jobs.get(i).promise;
  }
  fail(e) {
    this.playing = false;
    this.error = e.message;
    this.emit();
  }
  async go(i, offset = 0, word) {
    const token = (this.token = Symbol());
    this.unload();
    this.index = i;
    this.cuedWord = word;
    this.offset = word === undefined ? offset : word / this.counts[i];
    if (this.ended) this.playing = false;
    this.error = "";
    for (const [j, job] of this.jobs)
      if (j < i || j > i + 2) {
        job.ctrl.abort();
        this.jobs.delete(j);
      }
    this.emit();
    // Scrubbing or changing voice while paused should not request new audio.
    if (!this.playing) return;
    try {
      const clip = await this.load(i);
      if (this.token !== token || active !== this) return;
      this.clip = clip;
      const el = (this.element = new Audio(URL.createObjectURL(clip.blob)));
      el.playbackRate = this.settings.speed;
      el.currentTime = clip.starts[word] ?? offset * clip.duration;
      el.onended = () => {
        if (i + 1 < this.parts.length) this.go(i + 1);
        else {
          this.playing = false;
          this.emit();
        }
      };
      if (this.playing) await el.play();
      if (this.token !== token || active !== this) return;
      this.emit();
      if (this.playing) this.prefetch();
    } catch (e) {
      if (
        this.token === token &&
        active === this &&
        (this.playing || e.name !== "AbortError")
      )
        this.fail(e);
    }
  }
  prefetch() {
    for (
      let j = this.index + 1;
      j <= this.index + 2 && j < this.parts.length;
      j++
    )
      this.load(j);
  }
  control(action, value) {
    const el = this.element;
    if (action === "voice" && this.settings.voice !== value) {
      const offset = el
        ? el.currentTime / this.lengths[this.index]
        : this.offset;
      for (const job of this.jobs.values()) job.ctrl.abort();
      this.jobs.clear();
      this.settings.voice = value;
      return this.go(this.index, offset, el ? undefined : this.cuedWord);
    }
    if (action === "stop") return this.stop();
    if (action === "follow") this.settings.follow = !!value;
    if (["speed", "faster", "slower"].includes(action)) {
      const speed =
        action === "speed"
          ? Number(value)
          : this.settings.speed + (action === "faster" ? 0.05 : -0.05);
      this.settings.speed = Math.min(
        7,
        Math.max(0.75, Math.round(speed * 100) / 100),
      );
      if (el) el.playbackRate = this.settings.speed;
    }
    if (action === "toggle") {
      this.playing = !this.playing;
      if (!this.playing) el?.pause();
      else if (this.ended) return this.go(0);
      else if (!el || this.error)
        return this.go(this.index, this.offset, this.cuedWord);
      else {
        el.play().catch((e) => {
          if (this.element === el && this.playing) this.fail(e);
        });
        this.prefetch();
      }
    }
    if (action === "word") return this.go(value.index, 0, value.word);
    if (action === "passage")
      return this.go(
        Math.max(0, Math.min(this.parts.length - 1, this.index + value)),
      );
    if (action === "seek" || action === "jump") {
      const now =
        sum(this.lengths.slice(0, this.index)) +
        (el?.currentTime ?? this.offset * this.lengths[this.index]);
      return this.go(
        ...position(
          this.lengths,
          action === "seek" ? sum(this.lengths) * value : now + value,
        ),
      );
    }
    this.emit();
  }
}
chrome.runtime.onMessage.addListener((m, s, reply) => {
  if (m.target !== "audio") return;
  if (m.action === "inspect") {
    reply({ state: active?.id === m.id ? active.snapshot() : null });
    return;
  }
  if (m.action === "clear") {
    cache.clear();
    cacheSize = 0;
  } else if (m.action === "start") {
    active?.stop(active.client !== m.client);
    active = new Playback(m);
    if (m.startAt) active.go(m.startAt.index, 0, m.startAt.word);
    else
      active.go(
        ...position(active.lengths, (m.progress || 0) * sum(active.lengths)),
      );
  } else if (m.action === "reset") {
    active?.stop();
    cache.clear();
    cacheSize = 0;
  } else if (m.action === "faster" || m.action === "slower")
    active?.control(m.action);
  else if (active?.id !== m.id || (m.client && active?.client !== m.client)) {
    reply({ expired: true });
    return;
  } else if (m.action === "closed") active.stop();
  else active.control(m.command, m.value);
  reply({ ok: true });
});
