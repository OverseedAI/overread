import { voiceGroups, voiceName } from "./voice-picker.js";

const $ = (id) => document.getElementById(id);
const clock = (t) =>
  Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const send = async (request) => {
  const r = await chrome.runtime.sendMessage({ ...request, id: tab.id });
  if (r?.error) throw Error(r.error);
  return r;
};
let ready = false,
  current,
  dragging = false,
  pending = false;
function explain(text) {
  $("status").textContent = text;
}
function showCost(cost) {
  $("cost").hidden = !cost;
  if (!cost) return;
  const amount = cost.usd < 0.01 ? "< US$0.01" : "US$" + cost.usd.toFixed(2);
  $("cost").textContent = "Est. " + amount + " · " + cost.scope;
  $("cost").title =
    cost.model +
    (cost.precise ? " with precise tracking" : "") +
    ". One complete reading at standard rates. Cached passages can cost less. Playback speed does not affect API cost.";
}
function render(state) {
  if (state?.cost !== current?.cost && state) showCost(state.cost);
  if (!state && current) measure();
  current = state;
  $("title").textContent = state?.title || tab.title || "Current page";
  $("transport").hidden = !state;
  $("read").hidden = !!state;
  $("read").textContent = ready ? "Read this article" : "Set up Overread";
  explain(
    state?.error ||
      state?.status ||
      (ready
        ? "Ready to read"
        : "Add your API key and review sharing in Settings."),
  );
  if (!state) return;
  $("toggle").dataset.playing = String(state.playing);
  $("toggle").setAttribute("aria-label", state.playing ? "Pause" : "Play");
  $("elapsed").textContent = clock(state.elapsed);
  $("duration").textContent = clock(state.duration);
  if (!dragging) $("seek").value = Math.round(state.progress * 1000);
  if (document.activeElement !== $("speed")) speed(state.speed);
  if (state.voice) setVoice(state.voice);
}
function speed(rate) {
  const select = $("speed");
  if (!Array.from(select.options).some((o) => Number(o.value) === rate))
    select.add(new Option(rate + "×", String(rate)));
  select.value = Array.from(select.options).find(
    (o) => Number(o.value) === rate,
  ).value;
}
async function measure() {
  showCost(null);
  const result = await send({ action: "estimate" }).catch(() => null);
  if (!current) showCost(result?.cost);
}
async function inspect() {
  const p = await send({ action: "inspect" });
  ready = p.ready;
  setVoice(p.voice);
  speed(p.speed);
  render(p.state);
  if (!p.state) measure();
}
async function control(command, value) {
  try {
    const result = await send({ action: "control", command, value });
    if (result?.expired && current) {
      render(null);
      explain("Playback expired. Read again to resume.");
    }
  } catch (e) {
    explain(e.message);
  }
}
$("settings").onclick = () => chrome.runtime.openOptionsPage();
$("read").onclick = async () => {
  if (!ready) return chrome.runtime.openOptionsPage();
  if (pending) return;
  pending = $("read").disabled = true;
  explain("Preparing…");
  try {
    const result = await send({ action: "launch" });
    if (result?.opened) window.close();
    else if (result?.setup) await inspect();
  } catch (e) {
    explain(e.message);
  } finally {
    pending = $("read").disabled = false;
  }
};
$("toggle").onclick = () => control("toggle");
$("stop").onclick = () => control("stop");
$("back").onclick = () => control("jump", -15);
$("forward").onclick = () => control("jump", 15);
$("seek").oninput = () => {
  dragging = true;
};
$("seek").onchange = (e) => {
  dragging = false;
  control("seek", Number(e.target.value) / 1000);
};
$("seek").onpointercancel = () => {
  dragging = false;
};
$("speed").onchange = (e) => control("speed", Number(e.target.value));
function setVoice(voice) {
  const trigger = $("voice");
  if (!voice || voice === trigger.value) return;
  trigger.disabled = false;
  trigger.value = voice;
  trigger.textContent = voiceName(voice);
  for (const button of $("voice-list").querySelectorAll("button"))
    button.setAttribute("aria-pressed", String(button.value === voice));
}

// Keep the list in document flow so the extension window sizes to its contents.
function showVoices(open) {
  $("player").hidden = $("brand-icon").hidden = $("settings").hidden = open;
  $("voice-list").hidden = $("back-to-player").hidden = !open;
  $("heading").textContent = open ? "Choose a voice" : "Overread";
  if (open) $("voice-list").querySelector('[aria-pressed="true"]').focus();
  else $("voice").focus();
}

for (const { group, choices } of voiceGroups) {
  const column = document.createElement("section");
  const heading = document.createElement("h2");
  heading.textContent = group;
  column.append(heading);
  for (const voice of choices) {
    const button = document.createElement("button");
    button.type = "button";
    button.value = voice;
    button.textContent = voiceName(voice);
    button.onclick = () => {
      if (voice !== $("voice").value) {
        setVoice(voice);
        control("voice", voice);
      }
      showVoices(false);
    };
    column.append(button);
  }
  $("voice-list").append(column);
}
$("voice").onclick = () => showVoices(true);
$("back-to-player").onclick = () => showVoices(false);
$("close-popup").onclick = () => window.close();
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || event.defaultPrevented) return;
  event.preventDefault();
  if (!$("voice-list").hidden) showVoices(false);
  else window.close();
});
chrome.runtime.onMessage.addListener((m, s) => {
  if (
    s.url === chrome.runtime.getURL("offscreen.html") &&
    m.action === "state" &&
    m.id === tab.id
  )
    render(m.closed ? null : m.state);
});
await inspect().catch((e) => explain(e.message));
