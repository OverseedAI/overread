/* Overread floating player. Classic script; exposes globalThis.overreadPlayer. */
(function () {
  "use strict";

  var CSS = [
    ":host{all:initial}",
    "*,*::before,*::after{box-sizing:border-box}",
    ".dock{--ink:#12161d;--ink2:#1b212b;--line:rgba(255,255,255,.09);--text:#ece7dc;--mute:#9aa3b0;--accent:#f2a63b;--accent-ink:#1a1206;--danger:#ff7a6b;",
    "position:fixed;z-index:2147483647;right:min(20px, 3vw);bottom:clamp(8px, calc(100vh - 270px), 88px);width:340px;max-height:calc(100vh - 16px);overflow-y:auto;max-width:calc(100vw - 16px);",
    'font:13px/1.35 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--text);',
    "background:linear-gradient(180deg,rgba(29,35,45,.97),rgba(16,20,27,.97));border:1px solid var(--line);border-radius:16px;",
    "box-shadow:0 18px 48px -12px rgba(0,0,0,.55),0 2px 6px rgba(0,0,0,.3),inset 0 1px 0 rgba(255,255,255,.05);",
    "-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);user-select:none;-webkit-user-select:none;overflow-x:hidden;",
    "transition:width .18s ease,border-radius .18s ease}",
    ".dock.dragging{transition:none;cursor:grabbing;box-shadow:0 24px 60px -10px rgba(0,0,0,.65)}",
    ".dock.collapsed{width:236px;border-radius:999px}",
    "button,select,input{font:inherit;color:inherit}",
    "button{appearance:none;border:0;background:none;cursor:pointer;display:inline-grid;place-items:center;border-radius:10px;color:var(--text);padding:0}",
    "button:focus-visible,select:focus-visible,input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}",
    "svg{width:18px;height:18px;display:block;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}",
    ".icon-btn{width:32px;height:32px;color:var(--mute);transition:background .12s,color .12s}",
    ".icon-btn:hover{background:rgba(255,255,255,.07);color:var(--text)}",
    '.icon-btn[aria-pressed="true"]{color:var(--accent)}',
    ".head{display:flex;align-items:center;gap:6px;padding:8px 8px 4px 12px;cursor:grab}",
    ".brand{width:8px;height:8px;border-radius:50%;background:var(--accent);flex:none;box-shadow:0 0 0 3px rgba(242,166,59,.18)}",
    ".dock.playing .brand{animation:pulse 1.6s ease-in-out infinite}",
    "@keyframes pulse{50%{box-shadow:0 0 0 6px rgba(242,166,59,0)}}",
    ".title{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600;letter-spacing:.01em;padding-left:4px}",
    ".head .icon-btn{width:28px;height:28px}",
    ".body{padding:4px 14px 12px}",
    ".scrub{position:relative;height:22px;display:flex;align-items:center}",
    ".scrub input{appearance:none;-webkit-appearance:none;width:100%;height:22px;background:transparent;margin:0;cursor:pointer}",
    ".scrub input::-webkit-slider-runnable-track{height:4px;border-radius:4px;background:linear-gradient(90deg,var(--accent) var(--p,0%),rgba(255,255,255,.12) var(--p,0%))}",
    ".scrub input::-moz-range-track{height:4px;border-radius:4px;background:rgba(255,255,255,.12)}",
    ".scrub input::-moz-range-progress{height:4px;border-radius:4px;background:var(--accent)}",
    ".scrub input::-webkit-slider-thumb{-webkit-appearance:none;width:12px;height:12px;margin-top:-4px;border-radius:50%;background:var(--text);box-shadow:0 1px 4px rgba(0,0,0,.5);transform:scale(0);transition:transform .12s}",
    ".scrub:hover input::-webkit-slider-thumb,.scrub input:focus-visible::-webkit-slider-thumb,.scrub input:active::-webkit-slider-thumb{transform:scale(1)}",
    ".scrub input::-moz-range-thumb{width:12px;height:12px;border:0;border-radius:50%;background:var(--text)}",
    ".times{display:flex;justify-content:space-between;font-variant-numeric:tabular-nums;font-size:11px;color:var(--mute);margin-top:-2px}",
    ".controls{display:flex;align-items:center;justify-content:center;gap:6px;margin:8px 0 6px}",
    ".play{width:46px;height:46px;border-radius:50%;background:var(--accent);color:var(--accent-ink);box-shadow:0 6px 16px -6px rgba(242,166,59,.7);transition:transform .1s,filter .12s}",
    ".play:hover{filter:brightness(1.08)}.play:active{transform:scale(.95)}",
    ".play svg{width:20px;height:20px;fill:currentColor;stroke:none}",
    ".skip{position:relative}",
    ".skip span{position:absolute;font-size:8px;font-weight:700;top:50%;left:50%;transform:translate(-50%,-38%);letter-spacing:-.02em}",
    ".foot{display:flex;align-items:center;gap:6px;border-top:1px solid var(--line);padding-top:8px}",
    ".speed{appearance:none;-webkit-appearance:none;background:rgba(255,255,255,.06);border:1px solid var(--line);border-radius:8px;padding:4px 22px 4px 8px;font-variant-numeric:tabular-nums;font-weight:600;cursor:pointer;",
    "background-image:linear-gradient(45deg,transparent 50%,var(--mute) 50%),linear-gradient(135deg,var(--mute) 50%,transparent 50%);background-position:calc(100% - 11px) 50%,calc(100% - 7px) 50%;background-size:4px 4px;background-repeat:no-repeat}",
    ".speed option{background:#1b212b;color:#ece7dc}",
    ".pill{display:inline-flex;align-items:center;gap:6px;padding:5px 9px;border-radius:999px;border:1px solid var(--line);color:var(--mute);font-size:12px;font-weight:600}",
    ".pill:hover{color:var(--text);background:rgba(255,255,255,.05)}",
    ".pill svg{width:14px;height:14px}",
    '.pill[aria-pressed="true"]{color:var(--accent);border-color:rgba(242,166,59,.45);background:rgba(242,166,59,.1)}',
    ".foot{flex-wrap:wrap}.cost{font-size:12px;color:var(--mute);margin:6px 0}.cost:empty{display:none}",
    ".ready .scrub,.ready .times,.ready .controls .icon-btn,.ready .pill{display:none}",
    ".ready .controls{margin:12px 0}",
    ".status{font-size:12px;color:var(--mute);min-height:0;margin-top:8px;display:flex;gap:8px;align-items:flex-start}",
    ".status:empty{display:none}",
    ".status.error{color:var(--danger);background:rgba(255,122,107,.08);border:1px solid rgba(255,122,107,.25);border-radius:10px;padding:7px 9px}",
    ".mini{display:none;align-items:center;gap:8px;padding:6px 6px 6px 6px;cursor:grab}",
    ".mini .play{width:34px;height:34px;flex:none}.mini .play svg{width:15px;height:15px}",
    ".mini .meta{flex:1;min-width:0}",
    ".mini .t{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600;font-size:12px}",
    ".mini .bar{height:3px;border-radius:3px;background:rgba(255,255,255,.12);margin-top:4px;overflow:hidden}",
    ".mini .bar i{display:block;height:100%;width:0;background:var(--accent);transition:width .25s linear}",
    ".mini.err .bar i{background:var(--danger)}",
    ".dock.collapsed .head,.dock.collapsed .body{display:none}",
    ".dock.collapsed .mini{display:flex}",
    ".sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}",
    "@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}",
  ].join("\n");

  var I = {
    play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
    pause:
      '<svg viewBox="0 0 24 24"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>',
    back: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4.5h4.5"/></svg>',
    fwd: '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v4.5h-4.5"/></svg>',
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
    dock.setAttribute("role", "region");
    dock.setAttribute("aria-label", "Overread player");
    dock.innerHTML =
      '<div class="head" data-drag>' +
      '<span class="brand" aria-hidden="true"></span>' +
      '<div class="title" data-title>Overread</div>' +
      '<button class="icon-btn" data-act="settings" title="Settings" aria-label="Settings">' +
      I.gear +
      "</button>" +
      '<button class="icon-btn" data-act="collapse" title="Minimize" aria-label="Minimize player">' +
      I.min +
      "</button>" +
      '<button class="icon-btn" data-act="stop" title="Stop and close" aria-label="Stop and close">' +
      I.close +
      "</button>" +
      "</div>" +
      '<div class="body">' +
      '<div class="cost" data-cost></div>' +
      '<div class="scrub"><input type="range" min="0" max="1000" step="1" value="0" aria-label="Playback position" data-scrub></div>' +
      '<div class="times"><span data-elapsed>0:00</span><span data-duration>0:00</span></div>' +
      '<div class="controls">' +
      '<button class="icon-btn" data-act="prev" title="Previous passage" aria-label="Previous passage">' +
      I.prev +
      "</button>" +
      '<button class="icon-btn skip" data-act="back" title="Back 15 seconds" aria-label="Back 15 seconds">' +
      I.back +
      "<span>15</span></button>" +
      '<button class="play" data-act="toggle" aria-label="Play">' +
      I.play +
      "</button>" +
      '<button class="icon-btn skip" data-act="fwd" title="Forward 15 seconds" aria-label="Forward 15 seconds">' +
      I.fwd +
      "<span>15</span></button>" +
      '<button class="icon-btn" data-act="next" title="Next passage" aria-label="Next passage">' +
      I.next +
      "</button>" +
      "</div>" +
      '<div class="foot">' +
      '<label class="sr" for="ovr-speed">Playback speed</label>' +
      '<select class="speed" id="ovr-speed" data-speed title="Playback speed"></select>' +
      '<button class="pill" data-act="follow" aria-pressed="true" title="Scroll and highlight along with the audio">' +
      I.follow +
      "Follow</button>" +
      '<select class="speed" data-voice aria-label="Voice" title="Voice"></select>' +
      "</div>" +
      '<div class="status" data-status role="status" aria-live="polite"></div>' +
      "</div>" +
      '<div class="mini" data-drag>' +
      '<button class="play" data-act="toggle" aria-label="Play">' +
      I.play +
      "</button>" +
      '<div class="meta"><div class="t" data-mini-title>Overread</div><div class="bar"><i data-mini-bar></i></div></div>' +
      '<button class="icon-btn" data-act="collapse" title="Expand" aria-label="Expand player">' +
      I.expand +
      "</button>" +
      '<button class="icon-btn" data-act="stop" title="Stop and close" aria-label="Stop and close">' +
      I.close +
      "</button>" +
      "</div>";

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
      statusEl = q("[data-status]");
    var titleEl = q("[data-title]"),
      miniTitle = q("[data-mini-title]"),
      miniBar = q("[data-mini-bar]");
    var elapsedEl = q("[data-elapsed]"),
      durationEl = q("[data-duration]");
    var followBtn = q('[data-act="follow"]');
    var playBtns = qa('[data-act="toggle"]');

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
      list.forEach(function (v) {
        var o = document.createElement("option");
        o.value = String(v);
        o.textContent = speedLabel(v);
        if (v === cur) o.selected = true;
        speedSel.appendChild(o);
      });
    }
    buildSpeeds(1);

    function setScrubVisual(frac) {
      scrub.style.setProperty("--p", (frac * 100).toFixed(2) + "%");
    }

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
      if (!b || suppressClick) return;
      e.stopPropagation();
      onAct(b.getAttribute("data-act"));
    });

    dock.addEventListener("keydown", function (e) {
      if (e.target === speedSel || e.target === voiceSel) return;
      if (e.key === " " && e.target === scrub) {
        e.preventDefault();
        send("toggle");
      } else if (e.key === "Escape") {
        toggleCollapse(true);
      }
      e.stopPropagation();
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
      if (state.duration) elapsedEl.textContent = fmt(f * state.duration);
    });
    scrub.addEventListener("change", function () {
      var f = clamp(scrub.value / 1000, 0, 1);
      scrubbing = false;
      send("seek", f);
    });
    scrub.addEventListener("pointerup", function () {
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
    update.destroy = () => {
      bounds.disconnect();
      window.removeEventListener("resize", reposition);
    };

    function update(next) {
      if (!next || typeof next !== "object") return;
      for (var k in next)
        if (Object.prototype.hasOwnProperty.call(next, k)) state[k] = next[k];

      if (next.voiceGroups && !voiceSel.options.length) {
        for (const { group, choices } of next.voiceGroups) {
          const section = document.createElement("optgroup");
          section.label = group;
          for (const voice of choices)
            section.append(
              new Option(voice[0].toUpperCase() + voice.slice(1), voice),
            );
          voiceSel.append(section);
        }
      }
      if (state.voice && voiceSel.value !== state.voice)
        voiceSel.value = state.voice;
      dock.classList.toggle("ready", !!state.ready);
      if (state.cost && state.cost !== update.cost) {
        update.cost = state.cost;
        const amount =
          state.cost.usd < 0.01
            ? "< US$0.01"
            : "US$" + state.cost.usd.toFixed(2);
        q("[data-cost]").textContent =
          "Est. " + amount + " · " + state.cost.scope;
      }
      var title = state.title || "Overread";
      titleEl.textContent = title;
      titleEl.title = title;
      miniTitle.textContent = state.error ? "Error" : title;

      dock.classList.toggle("playing", !!state.playing);
      playBtns.forEach(function (b) {
        if (b.dataset.playing === String(state.playing)) return;
        b.dataset.playing = String(state.playing);
        b.innerHTML = state.playing ? I.pause : I.play;
        b.setAttribute("aria-label", state.playing ? "Pause" : "Play");
        b.title = state.playing ? "Pause" : "Play";
      });

      var p = clamp(Number(state.progress) || 0, 0, 1);
      if (!scrubbing) {
        scrub.value = String(Math.round(p * 1000));
        setScrubVisual(p);
        elapsedEl.textContent = fmt(state.elapsed);
      }
      scrub.setAttribute(
        "aria-valuetext",
        fmt(state.elapsed) + " of " + fmt(state.duration),
      );
      durationEl.textContent = state.duration ? fmt(state.duration) : "--:--";
      miniBar.style.width = (p * 100).toFixed(2) + "%";

      var sp = clamp(Number(state.speed) || 1, 0.75, 7);
      if (parseFloat(speedSel.value) !== sp) buildSpeeds(sp);

      followBtn.setAttribute("aria-pressed", String(!!state.follow));

      statusEl.classList.toggle("error", !!state.error);
      q(".mini").classList.toggle("err", !!state.error);
      statusEl.textContent = state.error
        ? String(state.error)
        : state.status && state.status !== "Paused"
          ? String(state.status)
          : "";
      if (state.error && dock.classList.contains("collapsed"))
        toggleCollapse(false);
    }

    return update;
  }

  globalThis.overreadPlayer = create;
})();
