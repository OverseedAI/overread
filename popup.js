import { createVoicePicker } from "./voice-picker.js";

createVoicePicker(document.getElementById("voice"));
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
  if (!$("voice").matches(":focus-within")) $("voice").value = state.voice;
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
  $("voice").value = p.voice;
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
$("voice").onchange = (e) => control("voice", e.target.value);
chrome.runtime.onMessage.addListener((m, s) => {
  if (
    s.url === chrome.runtime.getURL("offscreen.html") &&
    m.action === "state" &&
    m.id === tab.id
  )
    render(m.closed ? null : m.state);
});
await inspect().catch((e) => explain(e.message));
