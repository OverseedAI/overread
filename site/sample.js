// Start times in seconds for the words in the bundled recording.
const starts = [
  0, 0.2, 0.36, 0.56, 0.78, 1.1, 1.28, 1.98, 2.22, 2.48, 2.7, 3.02, 3.2, 3.96,
  4.48, 5, 5.42, 5.66, 5.78, 6.58, 6.88, 7.04, 7.5, 7.82, 8.16, 8.42, 8.56,
  8.74, 8.98, 9.8, 10.3, 10.82, 11, 11.2, 11.5, 11.72,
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
  hint.textContent = "Couldn’t play the recording. Please reload to retry.";
  hint.hidden = false;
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
  slider.max = audio.duration;
  duration.textContent = clock(audio.duration);
  paint();
}

audio.addEventListener("loadedmetadata", metadata);
audio.addEventListener("error", unavailable);
for (const event of ["play", "pause", "ended", "seeked"]) {
  audio.addEventListener(event, update);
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
  passage.replaceChildren(
    ...words.flatMap((word, i) => (i ? [" ", word] : [word])),
  );
  audio.controls = false;
  audio.hidden = true;
  player.hidden = false;
  hint.hidden = false;
  if (audio.readyState >= 1) metadata();
  else paint();
  if (audio.error) unavailable();
}

const cost = document.getElementById("cost");
if (location.hash === "#cost") cost.open = true;
document.querySelector('a[href="#cost"]').addEventListener("click", () => {
  cost.open = true;
});
