import { estimate } from "./pricing.js";
import { createVoicePicker } from "./voice-picker.js";
import { reportUsage } from "./usage.js";

createVoicePicker(document.getElementById("voice"));

const modelChoices = document.querySelectorAll('input[name="model"]');
const models = document.getElementById("form").elements.namedItem("model");

function updatePrices() {
  const precise = document.getElementById("precise").checked;
  const instructions = document.getElementById("instructions").value;
  const article = { words: 1000, chars: 6000, passages: 20 };
  for (const choice of modelChoices) {
    const cost = estimate(article, {
      model: choice.value,
      precise,
      instructions,
    });
    choice.parentElement.querySelector(".price").textContent = cost
      ? "US$" + cost.usd.toFixed(2)
      : "Price unavailable";
  }
  document.getElementById("estimate").textContent =
    (precise
      ? "Estimates include precise tracking. "
      : "Prices are estimates. ") +
    "Both models support all 10 voices and reading instructions.";
}
for (const id of ["precise", "instructions"])
  document.getElementById(id).addEventListener("input", updatePrices);
updatePrices();

function setupUsage() {
  const toggle = document.getElementById("usage-toggle");
  const info = document.getElementById("usage-info");
  const clear = document.getElementById("clear-usage");
  const error = document.getElementById("usage-error");
  const number = new Intl.NumberFormat("en-US");
  const money = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  function duration(seconds) {
    if (seconds > 0 && seconds < 1) return "<1s";
    const s = Math.round(seconds);
    if (s < 60) return s + "s";
    if (s < 3600) return Math.floor(s / 60) + "m " + (s % 60) + "s";
    return Math.floor(s / 3600) + "h " + (Math.floor(s / 60) % 60) + "m";
  }
  function render({ days, usd, words, seconds, previews }) {
    const period = document.getElementById("usage-" + days);
    const cost =
      usd > 0 && usd < 0.01 ? "< US$0.01" : "US$" + money.format(usd);
    period.querySelector("strong").textContent = cost;
    const stats = [
      number.format(words) + (words === 1 ? " word" : " words"),
      duration(seconds) + " audio",
    ];
    if (previews)
      stats.push(
        number.format(previews) + (previews === 1 ? " preview" : " previews"),
      );
    period.querySelector("p").replaceChildren(
      ...stats.map((text) => {
        const stat = document.createElement("span");
        stat.textContent = text;
        return stat;
      }),
    );
  }
  async function refresh() {
    try {
      const { periods } = await chrome.runtime.sendMessage({ action: "usage" });
      periods.forEach(render);
      clear.disabled = !periods.some((p) => p.usd || p.words || p.seconds);
      error.hidden = true;
    } catch {
      error.textContent =
        "Usage history is unavailable. Reopen Settings to retry.";
      error.hidden = false;
    }
  }
  toggle.onclick = () => {
    info.hidden = !info.hidden;
    toggle.setAttribute("aria-expanded", String(!info.hidden));
  };
  clear.onclick = async () => {
    if (
      !confirm("Clear local usage history? This won’t change your OpenAI bill.")
    )
      return;
    try {
      const result = await chrome.runtime.sendMessage({ action: "clearUsage" });
      if (!result?.ok) throw Error();
      await refresh();
    } catch {
      error.textContent = "Couldn’t clear usage history.";
      error.hidden = false;
    }
  };
  chrome.runtime.onMessage.addListener((message) => {
    if (message.action === "usageChanged" && !document.hidden) refresh();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });
  setInterval(() => {
    if (!document.hidden) refresh();
  }, 60_000);
  refresh();
}
setupUsage();

(function () {
  var $ = function (id) {
    return document.getElementById(id);
  };
  var els = {
    form: $("form"),
    key: $("key"),
    keyBadge: $("key-badge"),
    keyHint: $("key-hint"),
    remember: $("remember"),
    forget: $("forget"),
    voice: $("voice"),
    instructions: $("instructions"),
    speed: $("speed"),
    speedOut: $("speed-out"),
    follow: $("follow"),
    precise: $("precise"),
    consent: $("consent"),
    save: $("save"),
    msg: $("msg"),
    paste: $("paste"),
    readPaste: $("read-paste"),
    openPdf: $("open-pdf"),
    pasteMsg: $("paste-msg"),
    setup: $("setup"),
    stepKey: $("step-key"),
    stepConsent: $("step-consent"),
  };
  var state = { keyPresent: false, consent: false };

  // Show the getting-started steps until a key is saved and consent given.
  function renderSetup() {
    if (!els.setup) return;
    els.stepKey.classList.toggle("done", state.keyPresent);
    els.stepConsent.classList.toggle("done", state.consent);
    els.setup.hidden = state.keyPresent && state.consent;
  }

  function rpc(msg) {
    return new Promise(function (resolve) {
      try {
        chrome.runtime.sendMessage(msg, function (res) {
          var err = chrome.runtime.lastError;
          resolve(
            err
              ? { ok: false, error: err.message }
              : res || { ok: false, error: "No response" },
          );
        });
      } catch (e) {
        resolve({ ok: false, error: String((e && e.message) || e) });
      }
    });
  }

  var msgTimer;
  function say(el, text, kind) {
    el.textContent = text || "";
    el.className = "msg" + (kind ? " " + kind : "");
    clearTimeout(msgTimer);
    if (text && kind === "ok")
      msgTimer = setTimeout(function () {
        el.textContent = "";
      }, 3000);
  }

  function setSpeedOut() {
    els.speedOut.textContent =
      Math.round(parseFloat(els.speed.value) * 100) / 100 + "×";
  }

  function setKeyPresent(present, remembered) {
    state.keyPresent = present;
    renderSetup();
    // A placeholder can never be submitted as a replacement credential.
    els.key.placeholder = present ? "••••••••••••••••" : "sk-…";
    els.key.classList.toggle("has-key", present);
    els.keyBadge.textContent = remembered ? "Saved" : "This session";
    els.keyBadge.hidden = !present;
    els.forget.disabled = !present;
    els.keyHint.textContent = present
      ? "Paste a new key here to replace the current one."
      : "Required to read aloud. Starts with sk-.";
  }

  function setOption(select, value) {
    if (
      value &&
      Array.prototype.some.call(select.options, function (o) {
        return o.value === value;
      })
    )
      select.value = value;
  }

  function load() {
    return rpc({ action: "options" }).then(function (o) {
      if (!o || o.error) {
        say(els.msg, (o && o.error) || "Could not load settings.", "err");
        return;
      }
      setKeyPresent(!!o.keyPresent, o.remember);
      els.remember.checked = !!o.remember;
      els.consent.checked = !!o.consent;
      state.consent = !!o.consent;
      renderSetup();
      setOption(els.voice, o.voice);
      if (o.model) models.value = o.model;
      els.instructions.value = o.instructions || "";
      var sp = Math.min(7, Math.max(0.75, Number(o.speed) || 1));
      els.speed.value = String(sp);
      setSpeedOut();
      els.follow.checked = o.follow !== false;
      els.precise.checked = !!o.precise;
      updatePrices();
    });
  }

  els.speed.addEventListener("input", setSpeedOut);

  els.form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (!els.key.value.trim() && !state.keyPresent) {
      say(els.msg, "Add an OpenAI API key first.", "err");
      els.key.focus();
      return;
    }
    // Unticking a previously given consent is allowed: it turns narration off.
    if (!els.consent.checked && !state.consent) {
      say(
        els.msg,
        "Please review and accept the privacy and cost terms.",
        "err",
      );
      els.consent.focus();
      return;
    }
    els.save.disabled = true;
    say(els.msg, "Saving…");
    var value = {
      key: els.key.value.trim(),
      remember: els.remember.checked,
      consent: els.consent.checked,
      voice: els.voice.value,
      model: models.value,
      instructions: els.instructions.value.trim(),
      speed: parseFloat(els.speed.value) || 1,
      follow: els.follow.checked,
      precise: els.precise.checked,
    };
    rpc({ action: "save", value: value }).then(function (r) {
      els.save.disabled = false;
      if (r && r.ok) {
        setKeyPresent(true, value.remember);
        els.key.value = "";
        state.consent = value.consent;
        renderSetup();
        say(
          els.msg,
          value.consent
            ? "Saved."
            : "Saved. Narration is off until you agree again.",
          "ok",
        );
      } else say(els.msg, (r && r.error) || "Could not save.", "err");
    });
  });

  $("clear-cache").onclick = async () => {
    const result = await rpc({ action: "clear" });
    say(
      els.msg,
      result.ok ? "Audio cache cleared." : "Could not clear cache.",
      result.ok ? "ok" : "err",
    );
  };
  els.forget.addEventListener("click", function () {
    els.forget.disabled = true;
    rpc({ action: "forget" }).then(function (r) {
      if (r && r.ok) {
        state.consent = false;
        setKeyPresent(false);
        load();
        els.key.value = "";
        say(els.msg, "Key removed.", "ok");
      } else {
        els.forget.disabled = false;
        say(els.msg, (r && r.error) || "Could not remove key.", "err");
      }
    });
  });

  els.readPaste.addEventListener("click", function () {
    var text = els.paste.value.trim();
    if (!text) {
      say(els.pasteMsg, "Paste some text first.", "err");
      els.paste.focus();
      return;
    }
    if (!state.consent || !state.keyPresent) {
      say(els.pasteMsg, "Save your key and consent above first.", "err");
      return;
    }
    els.readPaste.disabled = true;
    say(els.pasteMsg, "Starting…");
    rpc({ action: "paste", value: text }).then(function (r) {
      els.readPaste.disabled = false;
      if (r && r.ok === false)
        say(els.pasteMsg, r.error || "Could not start reading.", "err");
      else say(els.pasteMsg, "Reading.", "ok");
    });
  });

  els.openPdf.addEventListener("click", function () {
    var url = chrome.runtime.getURL("reader.html");
    if (chrome.tabs && chrome.tabs.create) chrome.tabs.create({ url: url });
    else window.open(url, "_blank", "noopener");
  });

  if (navigator.platform.startsWith("Mac"))
    for (const k of document.querySelectorAll("kbd"))
      if (k.textContent === "Alt") k.textContent = "Option";
  load();
})();

(() => {
  const field = (id) => document.getElementById(id);
  const button = field("preview"),
    message = field("preview-msg");
  const hint = message.textContent.trim();
  const samples = new Map();
  let active;
  function stop(text = hint, error = false) {
    if (active) {
      active.controller.abort();
      active.audio.pause();
      if (active.url) URL.revokeObjectURL(active.url);
      active = null;
    }
    button.classList.remove("previewing");
    message.textContent = text;
    message.classList.toggle("err", error);
  }
  button.onclick = async () => {
    if (active) return stop();
    const key = field("key").value.trim();
    if (!field("consent").checked)
      return stop("Check the sharing agreement before previewing.", true);
    const voice = field("voice").value,
      model = models.value;
    const instructions = field("instructions").value.trim().slice(0, 1000);
    const id = JSON.stringify([model, voice, instructions]);
    const job = (active = {
      controller: new AbortController(),
      audio: new Audio(),
    });
    button.classList.add("previewing");
    message.classList.remove("err");
    message.textContent = "Preparing sample…";
    try {
      let blob = samples.get(id);
      if (!blob) {
        const { authorize, narrate } = await import("./realtime.js");
        const result = key
          ? { secret: await authorize(key, { model, voice }) }
          : await chrome.runtime.sendMessage({
              action: "preview",
              model,
              voice,
              consent: true,
            });
        if (job !== active) return;
        if (!result?.secret)
          throw Error(result?.error || "Could not authorize the preview.");
        ({ blob } = await narrate(
          result.secret,
          { model, instructions },
          "As the sun rose over the lake, the first ferry slipped quietly away from the dock.",
          job.controller.signal,
          { onUsage: reportUsage },
        ));
        if (job !== active) return;
        if (samples.size >= 20) samples.delete(samples.keys().next().value);
        samples.set(id, blob);
      }
      job.url = URL.createObjectURL(blob);
      job.audio.src = job.url;
      job.audio.playbackRate = Number(field("speed").value);
      job.audio.onended = () => {
        if (job === active) stop("Replay this sample at no extra cost.");
      };
      await job.audio.play();
      if (job === active)
        message.textContent =
          "Playing " +
          field("voice").selectedOptions[0].textContent.trim() +
          "…";
    } catch (e) {
      if (job === active) stop(e.message, true);
    }
  };
  for (const choice of modelChoices)
    choice.addEventListener("input", () => stop());
  for (const id of ["voice", "instructions", "key", "consent"])
    field(id).addEventListener("input", () => {
      if (id === "key" || id === "consent") samples.clear();
      stop();
    });
  field("speed").addEventListener("input", () => {
    if (active) active.audio.playbackRate = Number(field("speed").value);
  });
  for (const id of ["forget", "clear-cache", "save", "read-paste"])
    field(id).addEventListener("click", () => {
      if (id === "forget" || id === "clear-cache") samples.clear();
      stop();
    });
  window.addEventListener("pagehide", () => stop());
})();
