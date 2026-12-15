import { estimate } from "./pricing.js";
import { authorize, models, voices } from "./realtime.js";
const { session, local } = chrome.storage;
local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
const defaults = {
  model: models[0],
  voice: "marin",
  speed: 1,
  follow: true,
  precise: false,
  remember: false,
  consent: false,
};
const url = (path) => chrome.runtime.getURL(path);
const tabSend = (id, message) =>
  chrome.tabs.sendMessage(id, message).catch(() => {});
const audio = (message) =>
  chrome.runtime.sendMessage({ ...message, target: "audio" });
async function prefs() {
  const { settings } = await local.get("settings");
  const { instructions = "" } = await session.get("instructions");
  return { ...defaults, ...settings, instructions };
}
// Profile encryption protects against accidental disclosure, not access to the whole profile.
async function vaultKey() {
  let { material } = await local.get("material");
  if (!material) {
    material = Array.from(crypto.getRandomValues(new Uint8Array(32)));
    await local.set({ material });
  }
  return crypto.subtle.importKey(
    "raw",
    new Uint8Array(material),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}
async function key() {
  const { token } = await session.get("token");
  if (token) return token;
  const { sealed } = await local.get("sealed");
  if (!sealed) return "";
  const data = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: new Uint8Array(sealed.iv) },
    await vaultKey(),
    new Uint8Array(sealed.data),
  );
  return new TextDecoder().decode(data);
}
async function save(v) {
  const token = v.key?.trim() || (await key());
  if (!voices.includes(v.voice) || !models.includes(v.model))
    throw Error("Choose a supported voice and model.");
  const settings = {
    voice: v.voice,
    model: v.model,
    speed: Math.min(7, Math.max(0.75, +v.speed || 1)),
  };
  for (const k of ["consent", "follow", "precise", "remember"])
    settings[k] = !!v[k];
  await audio({ action: "reset" }).catch(() => {});

  if (settings.remember && token) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      await vaultKey(),
      new TextEncoder().encode(token),
    );
    await local.set({
      sealed: { iv: [...iv], data: [...new Uint8Array(data)] },
    });
  } else await local.remove(["sealed", "material"]);
  await session.set({
    token,
    instructions: String(v.instructions || "").slice(0, 1000),
  });
  await local.set({ settings });
}
let creating;
async function ensureAudio() {
  if (!creating)
    creating = (async () => {
      if (!(await chrome.offscreen.hasDocument()))
        await chrome.offscreen.createDocument({
          url: "offscreen.html",
          reasons: ["AUDIO_PLAYBACK"],
          justification:
            "Play narration while the article tab is in the background.",
        });
    })().finally(() => (creating = null));
  await creating;
}
async function launch(tab, fromPopup = false) {
  if (!tab?.id) throw Error("Open an article first.");
  if (!(await prefs()).consent || !(await key())) {
    if (!fromPopup) await chrome.runtime.openOptionsPage();
    return { setup: true };
  }
  if (tab.url?.startsWith(url("reader.html")))
    return chrome.runtime
      .sendMessage({ action: "readerLaunch", tabId: tab.id })
      .catch(() => {});
  if (
    /^https?:.*\.pdf(?:$|[?#])/i.test(tab.url) ||
    tab.url?.startsWith("file:")
  ) {
    await chrome.tabs.create({
      url:
        url("reader.html") +
        (tab.url.startsWith("file:")
          ? ""
          : "?url=" + encodeURIComponent(tab.url)),
    });
    return { opened: true };
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["player.js", "content.js"],
    });
    return await chrome.tabs.sendMessage(
      tab.id,
      { action: "launch" },
      { frameId: 0 },
    );
  } catch {
    return {
      error:
        "Dia can’t read this page. Open an article or paste text in Settings.",
    };
  }
}
chrome.runtime.onInstalled.addListener(() =>
  chrome.contextMenus.create({
    id: "read",
    title: "Read with Overread",
    contexts: ["selection", "page"],
  }),
);
chrome.contextMenus.onClicked.addListener((info, tab) => launch(tab));
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command === "read")
    return launch(
      tab ||
        (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0],
    );
  await audio({ action: command }).catch(() => {});
});
chrome.tabs.onRemoved.addListener((id) =>
  audio({ action: "closed", id }).catch(() => {}),
);
async function route(m, s) {
  const options = s.url === url("options.html");
  const reader = s.url?.startsWith(url("reader.html"));
  const engine = s.url === url("offscreen.html");
  if (s.url === url("popup.html")) {
    const [tab] = await chrome.tabs.query({
      active: true,
      lastFocusedWindow: true,
    });
    if (!tab || tab.id !== m.id)
      throw Error("Active tab changed. Reopen Overread.");
    if (m.action === "inspect") {
      const { voice, speed, consent } = await prefs();
      const current = await audio({ action: "inspect", id: tab.id }).catch(
        () => null,
      );
      return {
        voice,
        speed,
        ready: consent && !!(await key()),
        state: current?.state,
      };
    }
    if (m.action === "estimate") {
      let stats;
      if (tab.url?.startsWith(url("reader.html"))) {
        stats = await chrome.runtime.sendMessage({
          action: "measure",
          tabId: tab.id,
        });
      } else {
        if (!/^https?:/i.test(tab.url) || /\.pdf(?:$|[?#])/i.test(tab.url))
          return {};
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ["content.js"],
        });
        stats = await chrome.tabs.sendMessage(
          tab.id,
          { action: "measure" },
          { frameId: 0 },
        );
      }
      return { cost: estimate(stats, await prefs()) };
    }
    if (m.action === "launch") return launch(tab, true);
    if (m.action === "control") {
      const { command, value } = m;
      if (command === "voice" || command === "speed") {
        if (
          command === "voice"
            ? !voices.includes(value)
            : !Number.isFinite(value) || value < 0.75 || value > 7
        )
          throw Error("Invalid setting");
        const { settings } = await local.get("settings");
        await local.set({ settings: { ...settings, [command]: value } });
      }
      return audio({ action: "control", id: tab.id, command, value }).catch(
        () => ({ expired: true }),
      );
    }
    return;
  }
  if (engine) {
    if (m.action === "state") {
      await tabSend(m.id, m);
      return;
    }
    if (m.action === "authorize") {
      const p = await prefs();
      if (!p.consent) throw Error("Enable narration in settings.");
      return {
        secret: await authorize(await key(), {
          ...p,
          voice: m.voice ?? p.voice,
        }),
      };
    }
    if (m.action === "align") {
      const p = await prefs();
      if (!p.consent || !p.precise) return {};
      const form = new FormData();
      form.append(
        "file",
        new Blob([Uint8Array.from(atob(m.data), (x) => x.charCodeAt(0))], {
          type: "audio/wav",
        }),
        "clip.wav",
      );
      form.append("model", "whisper-1");
      form.append("response_format", "verbose_json");
      form.append("timestamp_granularities[]", "word");
      const res = await fetch(
        "https://api.openai.com/v1/audio/transcriptions",
        {
          method: "POST",
          headers: { Authorization: "Bearer " + (await key()) },
          body: form,
        },
      );
      if (res.ok) return { words: (await res.json()).words };
    }
    return {};
  }
  if (options) {
    if (m.action === "preview") {
      if (!m.consent) throw Error("Review sharing before previewing.");
      const token = await key();
      if (!token) throw Error("Enter an API key to preview a voice.");
      return { secret: await authorize(token, m) };
    }
    if (m.action === "options")
      return { ...(await prefs()), keyPresent: !!(await key()) };
    if (m.action === "clear") await audio({ action: "clear" }).catch(() => {});
    if (m.action === "save") await save(m.value);
    if (m.action === "forget") {
      await audio({ action: "reset" }).catch(() => {});
      await local.remove(["sealed", "material", "settings"]);
      await session.clear();
    }
    if (m.action === "paste") {
      await session.set({ paste: m.value });
      await chrome.tabs.create({ url: url("reader.html?paste=1") });
    }
    return { ok: true };
  }
  if (reader && m.action === "consumePaste") {
    const { paste } = await session.get("paste");
    await session.remove("paste");
    return { text: paste };
  }
  const id = s.tab?.id;
  if (!id) return;
  if (m.action === "settings") return chrome.runtime.openOptionsPage();
  if (m.action === "start") {
    const settings = await prefs();
    if (!settings.consent || !(await key())) {
      await chrome.runtime.openOptionsPage();
      return { setup: true };
    }
    await ensureAudio();
    return audio({ ...m, id, settings, cost: estimate(m.stats, settings) });
  }
  if (m.action === "control") {
    if (!(await chrome.offscreen.hasDocument())) return { expired: true };
    return audio({ ...m, id });
  }
}
chrome.runtime.onMessage.addListener((m, s, reply) => {
  if (m.target === "audio") return;
  route(m, s).then(
    (r) => reply(r ?? { ok: true }),
    (e) => reply({ error: e.message }),
  );
  return true;
});
