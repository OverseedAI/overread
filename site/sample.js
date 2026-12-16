// Word starts in seconds for Marin’s recording of “The Lookout”.
const starts = [
  0, 0.31, 0.42, 0.74, 0.94, 1.32, 1.42, 2.25, 2.38, 2.73, 2.91, 3.32, 3.55,
  4.62, 4.74, 5.12, 5.45, 5.55, 5.66, 6.47, 6.65, 6.84, 7.54, 7.7, 7.99, 8.14,
  8.26, 8.34, 8.58, 9.61, 9.8, 10.57, 10.78, 11.02, 11.54, 11.66,
];

const audio = document.querySelector("#audio");
const passage = document.querySelector("#passage");
const player = document.querySelector(".player");
const play = player.querySelector(".play");
const label = player.querySelector(".label");
const slider = player.querySelector("input");
const speed = player.querySelector("select");
const elapsed = player.querySelector("#position");
const duration = player.querySelector("#duration");
const stops = player.querySelectorAll("stop");
const hint = document.querySelector(".hint");

const words = passage.textContent
  .trim()
  .split(/\s+/)
  .map((text, i) => {
    const word = document.createElement("span");
    word.textContent = text;
    word.addEventListener("click", () => {
      if (!window.getSelection().isCollapsed) return;
      seek(starts[i]);
      start();
    });
    return word;
  });

function clock(seconds) {
  return "0:" + String(Math.floor(seconds)).padStart(2, "0");
}

let current;
let frame;
function paint() {
  const time = audio.currentTime;
  const length = audio.duration || Number(slider.max);
  slider.value = time;
  for (const stop of stops) stop.setAttribute("offset", time / length);
  if (
    elapsed.textContent !== clock(time) ||
    !slider.hasAttribute("aria-valuetext")
  ) {
    elapsed.textContent = clock(time);
    slider.setAttribute("aria-valuetext", clock(time) + " of " + clock(length));
  }
  const index = starts.findLastIndex((start) => start <= time);
  const next = words[index];
  if (current !== next) {
    current?.classList.remove("current");
    next?.classList.add("current");
    current = next;
  }
}

function animate() {
  paint();
  if (!audio.paused) frame = requestAnimationFrame(animate);
}

function seek(time) {
  audio.currentTime = time;
  paint();
}

function update() {
  cancelAnimationFrame(frame);
  const playing = !audio.paused;
  const action = playing
    ? "Pause"
    : audio.ended
      ? "Replay"
      : audio.currentTime
        ? "Resume"
        : "Play";
  label.textContent = action + " sample";
  play.setAttribute("aria-label", label.textContent);
  play.classList.toggle("playing", playing);
  animate();
}

function unavailable() {
  label.textContent = "Unavailable";
  hint.textContent = "Couldn’t play the recording. Please reload to retry.";
  hint.hidden = false;
}

async function prepareSample() {
  // The static host can return the entire clip for a range request. A local
  // blob lets the browser seek to any word without fetching the clip again.
  if (location.protocol !== "file:") {
    const response = await fetch(audio.src);
    if (!response.ok) throw new Error("Could not load sample");
    audio.src = URL.createObjectURL(await response.blob());
  }
  audio.preload = "auto";
  audio.load();
}

async function start() {
  try {
    await audio.play();
  } catch (error) {
    if (error.name !== "AbortError") unavailable();
  }
}

function metadata() {
  if (!Number.isFinite(audio.duration)) return;
  passage.replaceChildren(
    ...words.flatMap((word, i) => (i ? [" ", word] : [word])),
  );
  play.disabled = slider.disabled = speed.disabled = false;
  label.textContent = "Play sample";
  hint.hidden = false;
  slider.max = audio.duration;
  duration.textContent = clock(audio.duration);
  paint();
}

play.addEventListener("click", () => (audio.paused ? start() : audio.pause()));
speed.addEventListener("change", () => {
  audio.playbackRate = Number(speed.value);
});
slider.addEventListener("input", () => seek(slider.valueAsNumber));
slider.addEventListener("keydown", (event) => {
  if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
  event.preventDefault();
  const index = starts.findLastIndex((t) => t <= audio.currentTime);
  const neighbor = index + (event.key === "ArrowLeft" ? -1 : 1);
  seek(starts[neighbor] ?? (neighbor < 0 ? 0 : Number(slider.max)));
});

if (words.length === starts.length && audio.canPlayType("audio/mpeg")) {
  audio.addEventListener("loadedmetadata", metadata, { once: true });
  audio.addEventListener("error", unavailable);
  for (const event of ["play", "pause", "ended", "seeked"]) {
    audio.addEventListener(event, update);
  }
  audio.controls = false;
  audio.hidden = true;
  player.hidden = false;
  play.disabled = slider.disabled = speed.disabled = true;
  label.textContent = "Loading…";
  prepareSample().catch(unavailable);
}

const cost = document.getElementById("cost");
if (location.hash === "#cost") cost.open = true;
document.querySelector('a[href="#cost"]').addEventListener("click", () => {
  cost.open = true;
});
