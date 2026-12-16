/* Overread floating player. Classic script; exposes globalThis.overreadPlayer. */
(function () {
  "use strict";

  const CSS = `
:host {
  all: initial;
  color-scheme: dark;
}
*, *::before, *::after { box-sizing: border-box; }
.dock {
  --text: #f5f4ef;
  --secondary: #b1b8c4;
  --accent: #ffb348;
  --line: rgb(255 255 255 / 10%);
  --track: rgb(255 255 255 / 17%);
  --tint: rgb(255 255 255 / 6%);
  --gap: clamp(8px, 2vw, 18px);
  position: fixed;
  z-index: 2147483647;
  right: var(--gap);
  bottom: min(var(--gap), 3vh);
  width: min(344px, 100vw - 2 * var(--gap));
  max-height: calc(100dvh - 16px);
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  font: 13px/1.35 system-ui, -apple-system, sans-serif;
  font-variant-numeric: tabular-nums;
  color: var(--text);
  text-align: left;
  direction: ltr;
  -webkit-font-smoothing: antialiased;
  user-select: none;
  color-scheme: dark;
  background: linear-gradient(155deg, #242933, #151920 90%);
  border: 1px solid rgb(255 255 255 / 14%);
  border-radius: 18px;
  box-shadow: 0 12px 36px -6px rgb(0 0 0 / 32%), 0 2px 6px rgb(0 0 0 / 20%);
}
button, select, input {
  margin: 0;
  padding: 0;
  appearance: none;
  background: none;
  color: inherit;
  border: 0;
  font: inherit;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
button {
  display: inline-grid;
  place-items: center;
  flex: none;
  border-radius: 50%;
}
:is(button, select, input):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
  pointer-events: none;
}
.icon-btn { width: 30px; height: 30px; color: var(--secondary); }
.icon-btn:enabled:hover { background: rgb(255 255 255 / 10%); color: white; }
button:disabled, input:disabled { opacity: 0.38; cursor: default; }
[data-drag] { cursor: grab; touch-action: none; }
.dragging [data-drag] { cursor: grabbing; }
.head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) repeat(3, 30px);
  grid-template-rows: 28px auto;
  align-items: center;
  padding: 4px 8px 0 15px;
}
.head .title { margin-right: 5px; }
.copy { flex: 1; min-width: 0; }
.title {
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  font-size: 14px; font-weight: 620; letter-spacing: -0.01em;
}
.cost {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 2px 8px;
  padding-right: 6px;
  font-size: clamp(11px, 3.5vw, 12px);
  color: var(--secondary);
}
[data-estimate] { white-space: nowrap; }
.cost[hidden], .status:empty { display: none; }
.body { padding: 0 14px 12px; }
.timeline {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 9px;
  align-items: center;
  font-size: 11.5px;
  color: var(--secondary);
  margin-top: 3px;
}
.scrub { position: relative; display: flex; }
input[type=range] { width: 100%; min-width: 0; height: 26px; border-radius: 4px; }
input::-webkit-slider-runnable-track {
  height: 4px;
  border-radius: 3px;
  background: linear-gradient(90deg, var(--accent) var(--p, 0%), var(--track) var(--p, 0%));
}
input::-webkit-slider-thumb {
  appearance: none;
  width: 10px;
  height: 10px;
  margin-top: -3px;
  background: var(--accent);
  border-radius: 50%;
  transition: transform 120ms ease;
}
input:is(:hover, :focus-visible, :active)::-webkit-slider-thumb { transform: scale(1.3); }
.seek-preview {
  pointer-events: none;
  position: absolute;
  bottom: 100%;
  transform: translateX(-50%);
  background: #080b10;
  color: var(--text);
  border: 1px solid var(--line);
  padding: 2px 7px;
  border-radius: 6px;
}
.seek-preview:empty { display: none; }
.controls {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: clamp(4px, 2vw, 12px);
  margin: 2px 0 10px;
}
.controls .icon-btn { width: 36px; height: 36px; color: #d1d6df; }
.controls svg { width: 21px; height: 21px; }
.controls .skip svg { width: 25px; height: 25px; }
.skip { position: relative; }
.skip span { position: absolute; font-size: 9px; font-weight: 650; transform: translateY(1px); }
.play {
  position: relative;
  width: 44px;
  height: 44px;
  margin: 0 3px;
  color: #211608;
  background: var(--accent);
  box-shadow: 0 2px 8px rgb(0 0 0 / 18%);
}
.play:hover { background: #ffc369; }
.play:active { background: #e99c32; }
.play svg { width: 22px; height: 22px; }
.play:not([data-mode="replay"]) svg { fill: currentColor; stroke: none; }
.loading .play::after {
  content: "";
  position: absolute;
  inset: -4px;
  border-radius: 50%;
  border: 2px solid rgb(255 179 72 / 24%);
  border-top-color: var(--accent);
  animation: spin 0.9s linear infinite;
}
@keyframes spin { to { transform: rotate(1turn); } }
.foot {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 78px 91px;
  gap: 7px;
}
.foot > * {
  border-radius: 9px;
  min-width: 0;
  height: 32px;
  background-color: var(--tint);
  border: 1px solid var(--line);
  color: #dce1e9;
  font-weight: 550;
  font-size: 12.5px;
}
.foot > *:hover { background-color: rgb(255 255 255 / 11%); }
.foot select {
  width: 100%;
  padding: 0 24px 0 10px;
  background: var(--tint) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12'%3E%3Cpath d='m2 4 4 4 4-4' stroke='%23b1b8c4' stroke-width='1.7' fill='none'/%3E%3C/svg%3E") no-repeat right 8px center;
}
/* Keep native keyboard navigation and dismissal, including on older Chromium. */
@supports (appearance: base-select) {
  select, select::picker(select) { appearance: base-select; }
  .foot select {
    align-items: center;
    gap: 2px;
    padding-right: 11px;
    background-image: none;
  }
  select::picker-icon {
    content: "";
    border: solid var(--secondary);
    border-width: 0 1.6px 1.6px 0;
    width: 7px;
    height: 7px;
    margin: 0 0 3px auto;
    transform: rotate(45deg);
  }
  select:open::picker-icon { transform: rotate(225deg); margin-block: 3px 0; }
  select::picker(select) {
    max-width: calc(100vw - 16px);
    margin-block: 6px;
    padding: 5px;
    color: var(--text);
    background: #20252e;
    border: 1px solid rgb(255 255 255 / 16%);
    border-radius: 12px;
    box-shadow: 0 8px 24px rgb(0 0 0 / 30%);
    font: 13px/1.35 system-ui, sans-serif;
    overflow: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
  }
  select:open::picker(select) {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  [data-voice]::picker(select) { width: 254px; }
  [data-speed]::picker(select) {
    width: 166px;
    grid-auto-flow: column;
    grid-template-rows: repeat(var(--rows), auto);
  }
  optgroup { min-width: 0; padding-inline: 4px; }
  optgroup + optgroup { border-left: 1px solid var(--line); }
  legend {
    display: block;
    padding: 5px 8px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--secondary);
  }
  option { padding: 6px 8px; border-radius: 7px; cursor: pointer; font-weight: 450; }
  option::checkmark { order: 1; margin-left: auto; color: var(--accent); }
  option:checked { background: rgb(255 179 72 / 12%); font-weight: 650; }
  option:hover { background-color: rgb(255 255 255 / 10%); }
  option:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
}
.pill { display: flex; align-items: center; justify-content: center; gap: 6px; }
.pill svg { width: 16px; height: 16px; }
.pill[aria-pressed="true"] { color: var(--accent); background-color: rgb(255 179 72 / 10%); border-color: rgb(255 179 72 / 28%); }
.pill[aria-pressed="true"]:hover { background-color: rgb(255 179 72 / 17%); }
.status {
  font-size: 12px;
  color: #ffa39a;
  margin-top: 10px;
  overflow-wrap: anywhere;
}
.unavailable :is(.controls, .timeline, .foot, .cost, [data-act="collapse"]) { display: none; }
.unavailable .head { grid-template-columns: minmax(0, 1fr) repeat(2, 30px); }
.mini { display: none; align-items: center; padding: 6px; gap: 4px; }
.mini .play { width: 34px; height: 34px; margin: 0; }
.mini .play svg { width: 17px; height: 17px; }
.mini .title { font-size: 12px; }
.mini .copy { margin: 0 4px; }
.bar { height: 3px; border-radius: 3px; background: var(--track); margin-top: 4px; overflow: hidden; }
.bar i { display: block; height: 100%; background: var(--accent); }
.collapsed { width: min(238px, 100vw - 2 * var(--gap)); border-radius: 24px; }
.collapsed :is(.head, .body) { display: none; }
.collapsed .mini { display: flex; }
@media (max-width: 330px) {
  .head { padding-left: 10px; }
  .cost { padding-right: 1px; }
  .body { padding-inline: 9px; }
  .foot { grid-template-columns: minmax(0, 1fr) 70px 76px; gap: 5px; }
  .foot select { padding-left: 7px; }
  .controls { gap: 3px; }
}
@media (max-width: 270px) {
  .foot { grid-template-columns: minmax(0, 1fr) 70px 32px; }
  .pill span { display: none; }
  .controls { justify-content: space-between; gap: 0; }
  .controls .icon-btn { width: 28px; }
}
@media (prefers-reduced-motion: reduce) {
  * { transition: none !important; }
  .loading .play::after { animation: none; }
}
`;

  const I = {
    play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
    pause:
      '<svg viewBox="0 0 24 24"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>',
    replay:
      '<svg viewBox="0 0 24 24"><path d="M3 11a9 9 0 1 1 2 7M3 4v7h7"/></svg>',
    back: '<svg viewBox="0 0 24 24"><path d="M3.5 11a8.6 8.6 0 1 0 3.1-5.4"/><path d="M6.4 1.8v4.4h4.4"/></svg>',
    fwd: '<svg viewBox="0 0 24 24"><path d="M20.5 11a8.6 8.6 0 1 1-3.1-5.4"/><path d="M17.6 1.8v4.4h-4.4"/></svg>',
    prev: '<svg viewBox="0 0 24 24"><path d="M6 5v14"/><path d="M18 6l-8 6 8 6z"/></svg>',
    next: '<svg viewBox="0 0 24 24"><path d="M18 5v14"/><path d="M6 6l8 6-8 6z"/></svg>',
    follow:
      '<svg viewBox="0 0 24 24"><path d="M4 7h10M4 12h16M4 17h7"/><circle cx="18" cy="7" r="2"/></svg>',
    gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    min: '<svg viewBox="0 0 24 24"><path d="M6 12h12"/></svg>',
    expand:
      '<svg viewBox="0 0 24 24"><path d="M15 4h5v5M9 20H4v-5M20 4l-6 6M4 20l6-6"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  };

  var SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4, 5, 6, 7];

  const wordCount = new Intl.NumberFormat("en-US");

  function fmt(s) {
    s = Math.max(0, Math.floor(Number(s) || 0));
    var h = Math.floor(s / 3600),
      m = Math.floor((s % 3600) / 60),
      r = s % 60;
    var mm = h ? String(m).padStart(2, "0") : String(m);
    return (h ? h + ":" : "") + mm + ":" + String(r).padStart(2, "0");
  }
  function clamp(v, a, b) {
    return Math.min(b, Math.max(a, v));
  }
  function speedLabel(v) {
    return Math.round(v * 100) / 100 + "×";
  }

  function create(shadowRoot, send) {
    send = typeof send === "function" ? send : function () {};
    var style = document.createElement("style");
    style.textContent = CSS;

    var dock = document.createElement("div");
    dock.className = "dock";
    dock.hidden = true;
    dock.setAttribute("role", "region");
    dock.setAttribute("aria-label", "Overread player");
    const button = (action, label, icon, classes = "icon-btn") =>
      `<button type="button" class="${classes}" data-act="${action}" title="${label}" aria-label="${label}">${icon}</button>`;
    const play = button("toggle", "Play", I.play, "play");
    const close = button("stop", "Stop and close", I.close);
    dock.innerHTML = `
      <div class="head" data-drag>
        <div class="title" data-title>Overread</div>
        ${button("settings", "Open settings", I.gear)}
        ${button("collapse", "Minimize player", I.min)}
        ${close}
        <div class="cost" data-cost hidden><span data-count></span> <span data-estimate></span></div>
      </div>
      <div class="body">
        <div class="status" data-status role="status" aria-live="polite"></div>
        <div class="timeline">
          <span data-elapsed>0:00</span>
          <div class="scrub">
            <input type="range" min="0" max="1000" step="1" value="0" aria-label="Playback position" data-scrub>
            <span class="seek-preview" aria-hidden="true"></span>
          </div>
          <span data-duration>–:––</span>
        </div>
        <div class="controls">
          ${button("prev", "Previous passage", I.prev)}
          ${button("back", "Back 15 seconds", I.back + "<span>15</span>", "icon-btn skip")}
          ${play}
          ${button("fwd", "Forward 15 seconds", I.fwd + "<span>15</span>", "icon-btn skip")}
          ${button("next", "Next passage", I.next)}
        </div>
        <div class="foot">
          <select data-voice aria-label="Voice" title="Voice"></select>
          <select data-speed aria-label="Playback speed" title="Playback speed"></select>
          <button type="button" class="pill" data-act="follow" aria-pressed="true" aria-label="Follow along" title="Highlight words and scroll with narration">
            ${I.follow}<span>Follow</span>
          </button>
        </div>
      </div>
      <div class="mini" data-drag>
        ${play}
        <div class="copy">
          <div class="title" data-mini-title>Overread</div>
          <div class="bar"><i data-mini-bar></i></div>
        </div>
        ${button("collapse", "Expand player", I.expand)}
        ${close}
      </div>`;

    shadowRoot.appendChild(style);
    shadowRoot.appendChild(dock);

    var q = function (s) {
      return dock.querySelector(s);
    };
    var qa = function (s) {
      return Array.prototype.slice.call(dock.querySelectorAll(s));
    };
    var scrub = q("[data-scrub]"),
      voiceSel = q("[data-voice]"),
      speedSel = q("[data-speed]"),
      costEl = q("[data-cost]"),
      countEl = q("[data-count]"),
      estimateEl = q("[data-estimate]"),
      previewEl = q(".seek-preview"),
      statusEl = q("[data-status]");
    var titleEl = q("[data-title]"),
      miniTitle = q("[data-mini-title]"),
      miniBar = q("[data-mini-bar]");
    var elapsedEl = q("[data-elapsed]"),
      durationEl = q("[data-duration]");
    var followBtn = q('[data-act="follow"]');
    var playBtns = qa('[data-act="toggle"]');
    const previous = q('[data-act="prev"]');
    const nextPassage = q('[data-act="next"]');
    const back = q('[data-act="back"]');
    const forward = q('[data-act="fwd"]');

    var state = {
      title: "",
      playing: false,
      progress: 0,
      speed: 1,
      follow: true,
      status: "",
      error: "",
      elapsed: 0,
      duration: 0,
    };
    var scrubbing = false;

    function buildSpeeds(cur) {
      var list = SPEEDS.slice();
      if (list.indexOf(cur) < 0) {
        list.push(cur);
        list.sort(function (a, b) {
          return a - b;
        });
      }
      speedSel.innerHTML = "";
      speedSel.style.setProperty("--rows", Math.ceil(list.length / 2));
      list.forEach(function (v) {
        var o = document.createElement("option");
        o.value = String(v);
        o.textContent = speedLabel(v);
        if (v === cur) o.selected = true;
        speedSel.appendChild(o);
      });
    }
    buildSpeeds(1);

    function setText(el, value) {
      if (el.textContent !== value) el.textContent = value;
    }
    function setScrubVisual(frac) {
      const time = fmt(scrubbing ? frac * state.duration : state.elapsed);
      scrub.style.setProperty("--p", (frac * 100).toFixed(2) + "%");
      setText(elapsedEl, time);
      const value = time + " of " + fmt(state.duration);
      if (scrub.getAttribute("aria-valuetext") !== value)
        scrub.setAttribute("aria-valuetext", value);
    }

    scrub.addEventListener("pointermove", (event) => {
      if (!state.duration || event.pointerType === "touch") return;
      const rect = scrub.getBoundingClientRect();
      const pos = clamp(
        (event.clientX - rect.left - 5) / (rect.width - 10),
        0,
        1,
      );
      previewEl.style.left = pos * 100 + "%";
      setText(previewEl, fmt(pos * state.duration));
    });
    const hidePreview = () => setText(previewEl, "");
    scrub.addEventListener("pointerleave", hidePreview);
    scrub.addEventListener("pointercancel", () => {
      scrubbing = false;
      hidePreview();
    });

    function onAct(act) {
      switch (act) {
        case "toggle":
          send("toggle");
          break;
        case "back":
          send("jump", -15);
          break;
        case "fwd":
          send("jump", 15);
          break;
        case "prev":
          send("passage", -1);
          break;
        case "next":
          send("passage", 1);
          break;
        case "follow":
          state.follow = !state.follow;
          followBtn.setAttribute("aria-pressed", String(state.follow));
          send("follow", state.follow);
          break;
        case "settings":
          send("settings");
          break;
        case "stop":
          send("stop");
          break;
        case "collapse":
          toggleCollapse();
          break;
      }
    }

    dock.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-act]");
      e.stopPropagation();
      if (!b || suppressClick) return;
      onAct(b.getAttribute("data-act"));
    });

    dock.addEventListener("dblclick", (event) => event.stopPropagation());
    dock.addEventListener("keydown", function (e) {
      e.stopPropagation();
      // In a customizable select, Escape is dispatched on the focused option.
      // Let the browser dismiss the picker without also minimizing the dock.
      if (e.target.closest("select")) return;
      if (e.key === " " && e.target === scrub) {
        e.preventDefault();
        send("toggle");
      } else if (e.key === "Escape") {
        toggleCollapse(true);
      }
    });
    ["keyup", "keypress"].forEach(function (t) {
      dock.addEventListener(t, function (e) {
        e.stopPropagation();
      });
    });

    scrub.addEventListener("input", function () {
      scrubbing = true;
      var f = scrub.value / 1000;
      setScrubVisual(f);
    });
    scrub.addEventListener("change", function () {
      var f = clamp(scrub.value / 1000, 0, 1);
      scrubbing = false;
      send("seek", f);
    });
    scrub.addEventListener("pointerup", function () {
      hidePreview();
      setTimeout(function () {
        scrubbing = false;
      }, 0);
    });

    voiceSel.addEventListener("change", function () {
      state.voice = voiceSel.value;
      send("voice", state.voice);
    });
    speedSel.addEventListener("change", function () {
      var v = clamp(parseFloat(speedSel.value) || 1, 0.75, 7);
      state.speed = v;
      send("speed", v);
    });

    // Collapse
    function toggleCollapse(force) {
      var c =
        typeof force === "boolean"
          ? force
          : !dock.classList.contains("collapsed");
      if (state.unavailable || c === dock.classList.contains("collapsed"))
        return;
      var r = dock.getBoundingClientRect();
      dock.classList.toggle("collapsed", c);
      // keep right edge anchored when position was set by dragging
      if (dock.style.left) {
        var nr = dock.getBoundingClientRect();
        place(r.right - nr.width, r.top);
      }
      var focusTarget = q(
        c ? '.mini [data-act="collapse"]' : '.head [data-act="collapse"]',
      );
      if (focusTarget) focusTarget.focus({ preventScroll: true });
    }

    // Drag
    var drag = null,
      suppressClick = false;
    function place(x, y) {
      var w = dock.offsetWidth,
        h = dock.offsetHeight;
      x = clamp(x, 8, Math.max(8, window.innerWidth - w - 8));
      y = clamp(y, 8, Math.max(8, window.innerHeight - h - 8));
      dock.style.left = x + "px";
      dock.style.top = y + "px";
      dock.style.right = "auto";
      dock.style.bottom = "auto";
    }
    qa("[data-drag]").forEach(function (handle) {
      handle.addEventListener("pointerdown", function (e) {
        if (e.button !== 0) return;
        if (e.target.closest("button,select,input")) return;
        var r = dock.getBoundingClientRect();
        drag = {
          id: e.pointerId,
          dx: e.clientX - r.left,
          dy: e.clientY - r.top,
          sx: e.clientX,
          sy: e.clientY,
          moved: false,
        };
        handle.setPointerCapture(e.pointerId);
      });
      handle.addEventListener("pointermove", function (e) {
        if (!drag || drag.id !== e.pointerId) return;
        if (
          !drag.moved &&
          Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) < 4
        )
          return;
        drag.moved = true;
        dock.classList.add("dragging");
        place(e.clientX - drag.dx, e.clientY - drag.dy);
      });
      var end = function (e) {
        if (!drag || drag.id !== e.pointerId) return;
        if (drag.moved) {
          suppressClick = true;
          setTimeout(function () {
            suppressClick = false;
          }, 0);
        }
        drag = null;
        dock.classList.remove("dragging");
      };
      handle.addEventListener("pointerup", end);
      handle.addEventListener("pointercancel", end);
      handle.addEventListener("dblclick", function (e) {
        if (!e.target.closest("button")) toggleCollapse();
      });
    });
    function reposition() {
      if (dock.style.left) {
        var r = dock.getBoundingClientRect();
        place(r.left, r.top);
      }
    }
    const bounds = new ResizeObserver(reposition);
    bounds.observe(dock);
    window.addEventListener("resize", reposition);
    update.expand = () => toggleCollapse(false);
    update.bounds = () => dock.getBoundingClientRect();
    update.destroy = () => {
      bounds.disconnect();
      window.removeEventListener("resize", reposition);
    };

    function update(next) {
      if (!next) return;
      if (dock.hidden) dock.hidden = false;
      Object.assign(state, next);

      if (next.voiceGroups && !voiceSel.options.length) {
        for (const { group, choices } of next.voiceGroups) {
          const section = document.createElement("optgroup");
          section.label = group;
          const heading = document.createElement("legend");
          heading.textContent = group;
          section.append(heading);
          for (const voice of choices) {
            section.append(
              new Option(voice[0].toUpperCase() + voice.slice(1), voice),
            );
          }
          voiceSel.append(section);
        }
      }
      if (state.voice && voiceSel.value !== state.voice)
        voiceSel.value = state.voice;
      const speed = clamp(Number(state.speed) || 1, 0.75, 7);
      if (Number(speedSel.value) !== speed) buildSpeeds(speed);
      if (followBtn.getAttribute("aria-pressed") !== String(!!state.follow))
        followBtn.setAttribute("aria-pressed", String(!!state.follow));

      // Playback ticks arrive several times a second. Leave the header and
      // live region alone unless the displayed information actually changes.
      const title = state.title || "Overread";
      if (titleEl.textContent !== title) {
        titleEl.textContent = miniTitle.textContent = title;
        titleEl.title = miniTitle.title = title;
      }
      const cost = state.cost;
      const hideCost = !cost;
      if (costEl.hidden !== hideCost) costEl.hidden = hideCost;
      if (cost) {
        const words =
          cost.words === 1 ? "1 word" : wordCount.format(cost.words) + " words";
        const context =
          cost.scope === "selection"
            ? "selected"
            : cost.scope === "document"
              ? "in this document"
              : "in this article";
        setText(countEl, words + " " + context);
        setText(
          estimateEl,
          cost.usd < 0.01 ? "Under US$0.01" : "About US$" + cost.usd.toFixed(2),
        );
      }

      // The button already conveys play/pause. Only transient loading needs
      // an additional cue, and only errors need their own line of text.
      const loading =
        state.playing &&
        !state.error &&
        (state.status === "Preparing…" || state.status === "Buffering…");
      dock.classList.toggle("loading", loading);
      dock.classList.toggle("unavailable", !!state.unavailable);
      const mode = state.playing ? "pause" : state.ended ? "replay" : "play";
      const label = state.error
        ? "Retry"
        : { play: "Play", pause: "Pause", replay: "Replay" }[mode];
      for (const b of playBtns) {
        if (b.dataset.mode !== mode) {
          b.dataset.mode = mode;
          b.innerHTML = I[mode];
        }
        if (b.getAttribute("aria-label") !== label)
          b.setAttribute("aria-label", label);
        if (b.title !== label) b.title = label;
        if (loading) b.setAttribute("aria-description", state.status);
        else b.removeAttribute("aria-description");
      }
      const progress = clamp(Number(state.progress) || 0, 0, 1);
      if (!scrubbing) {
        scrub.value = String(Math.round(progress * 1000));
        setScrubVisual(progress);
      }
      scrub.disabled = !state.duration;
      back.disabled = !state.duration || progress <= 0;
      forward.disabled = !state.duration || progress >= 1;
      previous.disabled = !state.index;
      nextPassage.disabled = state.index >= state.passages - 1;
      setText(durationEl, state.duration ? fmt(state.duration) : "–:––");
      miniBar.style.width = (progress * 100).toFixed(2) + "%";
      const error = state.error || "";
      if (error !== statusEl.textContent) {
        statusEl.textContent = error;
        if (error && dock.classList.contains("collapsed"))
          toggleCollapse(false);
      }
    }

    return update;
  }

  globalThis.overreadPlayer = create;
})();
