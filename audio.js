import { narrate } from "./realtime.js";
import { position, timing } from "./timing.js";
const send = (m) => chrome.runtime.sendMessage(m);
const cache = new Map();
let active,
  cacheSize = 0;
const sum = (a) => a.reduce((x, y) => x + y, 0);
function remember(key, clip) {
  cache.set(key, clip);
  cacheSize += clip.blob.size;
  while (cacheSize > 96 * 1024 * 1024) {
    const first = cache.keys().next().value;
    cacheSize -= cache.get(first).blob.size;
    cache.delete(first);
  }
}
async function align(clip, text) {
  const reader = new FileReader();
  reader.onload = async () => {
    const r = await send({
      action: "align",
      data: reader.result.split(",")[1],
    }).catch(() => null);
    if (r?.words) clip.starts = timing(text, clip.duration, r.words);
  };
  reader.readAsDataURL(clip.blob);
}
class Playback {
  constructor({ client, id, title, parts, settings }) {
    Object.assign(this, {
      client,
      id,
      title,
      parts,
      settings,
      index: 0,
      offset: 0,
      playing: true,
      error: "",
      jobs: new Map(),
    });
    this.lengths = parts.map((p) => p.split(" ").length * 0.38);
    this.timer = setInterval(() => this.emit(), 150);
  }
  emit() {
    if (active !== this) return;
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
      : 0;
    const status = error
      ? "Paused"
      : !playing
        ? "Paused"
        : !element
          ? "Buffering…"
          : "Reading";
    send({
      action: "state",
      client: this.client,
      id,
      state: {
        title,
        index,
        word,
        playing,
        error,
        elapsed,
        duration,
        progress: elapsed / duration,
        speed,
        follow,
        status,
      },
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
    clearInterval(this.timer);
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
    const { model, voice, instructions, precise } = this.settings;
    const key = JSON.stringify([text, model, voice, instructions, precise]);
    let clip = cache.get(key);
    if (!clip) {
      const { secret, error } = await send({ action: "authorize" });
      signal.throwIfAborted();
      if (!secret) throw Error(error || "Authorization failed");
      const { blob } = await narrate(secret, this.settings, text, signal);
      const duration = (blob.size - 44) / 48000;
      clip = { blob, duration, starts: timing(text, duration) };
      remember(key, clip);
      if (precise) align(clip, text);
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
    this.offset = offset;
    this.error = "";
    for (const [j, job] of this.jobs)
      if (j < i || j > i + 2) {
        job.ctrl.abort();
        this.jobs.delete(j);
      }
    this.emit();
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
      if (this.token === token && active === this && this.playing)
        this.prefetch();
    } catch (e) {
      if (this.token === token && active === this) this.fail(e);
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
      else if (el?.ended) return this.go(0);
      else if (!el || this.error) return this.go(this.index, this.offset);
      else {
        el.play().catch((e) => this.fail(e));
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
  if (m.action === "clear") {
    cache.clear();
    cacheSize = 0;
  } else if (m.action === "start") {
    active?.stop(active.client !== m.client);
    active = new Playback(m);
    active.go(
      ...position(active.lengths, (m.progress || 0) * sum(active.lengths)),
    );
  } else if (m.action === "reset") {
    active?.stop();
    cache.clear();
    cacheSize = 0;
  } else if (m.action === "faster" || m.action === "slower")
    active?.control(m.action);
  else if (active?.id !== m.id) {
    reply({ expired: true });
    return;
  } else if (m.action === "closed") active.stop();
  else active.control(m.command, m.value);
  reply({ ok: true });
});
