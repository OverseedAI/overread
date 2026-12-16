(() => {
  if (globalThis.startOverread) return;
  const rpc = (m) => chrome.runtime.sendMessage(m);
  // Keep a quick Play / Pause / Close in order while the audio document opens.
  let pending = Promise.resolve();
  function send(message) {
    const result = pending.then(() => rpc(message));
    pending = result.catch(() => {});
    return result;
  }
  let client,
    selectionText,
    ready = false;
  let host,
    style,
    parts,
    summary,
    starts,
    update,
    last = {},
    highlighted,
    scroller,
    heldUntil = 0;
  const reader = location.protocol === "chrome-extension:";
  function extract() {
    const selection = getSelection();
    const selected =
      selection.rangeCount && !selection.isCollapsed
        ? selection.getRangeAt(0)
        : null;
    const root = selected
      ? document.body
      : reader
        ? document.querySelector("#document")
        : document.querySelector('article,[itemprop="articleBody"]') ||
          document.querySelector('main,[role="main"]') ||
          document.body;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const result = [];
    let node,
      part = [],
      size = 0;
    const flush = () => {
      if (part.length) result.push(part);
      part = [];
      size = 0;
    };
    while ((node = walker.nextNode())) {
      const parent = node.parentElement;
      if (reader && parent?.matches("p[data-read]") && size > 60) flush();
      if (
        !node.data.trim() ||
        !parent ||
        !parent.checkVisibility({ visibilityProperty: true }) ||
        parent.closest(
          "script,style,textarea,input,button,select,noscript,[hidden]",
        )
      )
        continue;
      if (
        selected
          ? !selected.intersectsNode(node)
          : reader
            ? !parent.closest("[data-read]")
            : parent.closest(
                "nav,footer,aside,figcaption,dialog,[aria-hidden=true],[role=navigation],form,[contenteditable=true],.advertisement,.newsletter,.cookie-banner",
              )
      )
        continue;
      const start =
        selected?.startContainer === node ? selected.startOffset : 0;
      const end =
        selected?.endContainer === node ? selected.endOffset : node.length;
      for (const m of node.data.slice(start, end).matchAll(/\S+/gu)) {
        if (
          size > 440 ||
          (!result.length &&
            (size > 145 ||
              (size > 45 && /[.!?]["’”)]?$/.test(part.at(-1).text)))) ||
          (size > 220 && /[.!?]["’”)]?$/.test(part.at(-1).text))
        )
          flush();
        part.push({ node, start: m.index + start, text: m[0] });
        size += m[0].length + 1;
      }
    }
    flush();
    return result;
  }
  function stats(groups) {
    let words = 0,
      chars = 0;
    const offsets = [];
    for (const group of groups) {
      offsets.push(words);
      words += group.length;
      for (const word of group) chars += word.text.length + 1;
    }
    starts = offsets.map((n) => n / words);
    return {
      words,
      chars,
      passages: groups.length,
      scope: !getSelection().isCollapsed
        ? "selection"
        : reader
          ? "document"
          : "full article",
    };
  }
  function wordRange(w) {
    const range = new Range();
    range.setStart(w.node, w.start);
    range.setEnd(w.node, w.start + w.text.length);
    return range;
  }
  function scrollParent(node) {
    for (
      let el = node.parentElement;
      el && el !== document.body;
      el = el.parentElement
    ) {
      if (
        el.scrollHeight > el.clientHeight &&
        /^(auto|scroll)$/.test(getComputedStyle(el).overflowY)
      )
        return el;
    }
    return window;
  }
  function followWord(range) {
    const word = range.getBoundingClientRect();
    const player = update.bounds();
    let top = reader
      ? document.querySelector("header").getBoundingClientRect().bottom + 12
      : Math.min(64, innerHeight * 0.12);
    let bottom = innerHeight - 32;
    if (scroller !== window) {
      const frame = scroller.getBoundingClientRect();
      top = Math.max(top, frame.top + 12);
      bottom = Math.min(bottom, frame.bottom - 12);
      if (bottom <= top) {
        scroller.scrollIntoView({ block: "center" });
        return;
      }
    }
    // A word beside the player is still readable. If the player is in the
    // way, aim for the larger clear space above or below its current position.
    const overlaps =
      word.right > player.left - 8 && word.left < player.right + 8;
    if (
      word.top >= top &&
      word.bottom <= bottom &&
      (!overlaps ||
        word.bottom < player.top - 8 ||
        word.top > player.bottom + 8)
    )
      return;
    if (overlaps) {
      if (player.top - top > bottom - player.bottom)
        bottom = Math.min(bottom, player.top - 8);
      else top = Math.max(top, player.bottom + 8);
    }
    if (bottom - top < word.height) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    scroller.scrollBy({
      top: (word.top + word.bottom - top - bottom) / 2,
      behavior: reduced ? "instant" : "smooth",
    });
    if (!reduced) heldUntil = Date.now() + 350;
  }
  function show(state) {
    last = state;
    update(state);
    const w = parts[state.index]?.[state.word];
    if (
      !state.follow ||
      state.ended ||
      state.error ||
      !w ||
      !w.node.isConnected ||
      w.start + w.text.length > w.node.length
    ) {
      if (highlighted) CSS.highlights.delete("overread-word");
      highlighted = null;
      return;
    }
    if (highlighted === w) return;
    if (highlighted?.node !== w.node) scroller = scrollParent(w.node);
    highlighted = w;
    const range = wordRange(w);
    CSS.highlights.set("overread-word", new Highlight(range));
    if (state.playing && Date.now() > heldUntil) followWord(range);
  }
  function seekWord(e) {
    const point = document.caretRangeFromPoint(e.clientX, e.clientY);
    if (!point) return;
    for (const [index, group] of parts.entries()) {
      const word = group.findIndex(
        (w) =>
          w.node === point.startContainer &&
          point.startOffset >= w.start &&
          point.startOffset <= w.start + w.text.length,
      );
      if (word !== -1) {
        control("word", { index, word });
        break;
      }
    }
  }
  function hold() {
    heldUntil = Date.now() + 5000;
  }
  function close() {
    ready = false;
    update?.destroy?.();
    host?.remove();
    style?.remove();
    host = highlighted = scroller = null;
    heldUntil = 0;
    CSS.highlights.delete("overread-word");
    document.removeEventListener("dblclick", seekWord);
    document.removeEventListener("wheel", hold);
    document.removeEventListener("touchmove", hold);
  }
  // Set a starting point locally. Moving the slider or choosing a passage
  // before Play must never start narration or send the article to the API.
  function cue(command, value) {
    if (["voice", "speed", "follow"].includes(command)) {
      show({ ...last, [command]: value });
      return;
    }
    let progress = last.progress || 0;
    let word;
    if (command === "seek") progress = value;
    if (command === "jump") progress += value / last.duration;
    if (command === "passage") {
      const index = (last.index || 0) + value;
      progress = starts[Math.max(0, Math.min(starts.length - 1, index))];
      word = 0;
    }
    if (command === "word") {
      progress = starts[value.index] + value.word / summary.words;
      word = value.word;
    }
    progress = Math.max(0, Math.min(1, progress));
    show({
      ...last,
      progress,
      elapsed: last.duration * progress,
      index: starts.findLastIndex((start) => start <= progress),
      word,
      ended: progress === 1,
    });
  }
  async function start() {
    const current = client;
    const progress = last.ended ? 0 : last.progress || 0;
    // Preserve an exact passage or word cue, including when a paused audio
    // document has expired. A rounded timeline fraction can land one passage early.
    const startAt =
      !last.ended && Number.isInteger(last.word)
        ? { index: last.index, word: last.word }
        : undefined;
    ready = false;
    show({
      ...last,
      playing: true,
      ended: false,
      status: "Preparing…",
      error: "",
    });
    const result = await send({
      action: "start",
      stats: summary,
      client,
      title: document.title,
      parts: parts.map((p) => p.map((w) => w.text).join(" ")),
      progress,
      startAt,
      follow: last.follow,
    });
    if (client !== current || !host) return;
    if (result?.setup) {
      close();
      return result;
    }
    if (result?.error) {
      ready = true;
      show({ ...last, playing: false, error: result.error });
      return result;
    }
  }
  async function control(command, value) {
    if (command === "settings") return rpc({ action: "settings" });
    const message = { action: "control", command, value, client };
    if (command === "stop") {
      close();
      return send(message);
    }
    if (!parts.length) return;
    if (command === "follow" && value) heldUntil = 0;
    if (ready) {
      if (command === "toggle") return start();
      cue(command, value);
      if (command === "voice" || command === "speed") return send(message);
      return;
    }
    const response = await send(message);
    if (response?.expired && host && client === message.client) {
      // Chromium can reclaim a paused audio document after 30 seconds.
      // Only an explicit Play should restart it.
      ready = true;
      if (command === "toggle") return start();
      cue(command, value);
    }
  }
  globalThis.startOverread = async (prepare = false) => {
    if (
      host?.isConnected &&
      parts?.length &&
      parts[0][0].node.isConnected &&
      (getSelection().isCollapsed ||
        getSelection().toString() === selectionText)
    )
      return prepare ? update.expand() : control("toggle");
    if (host) await control("stop");
    close();
    client = crypto.randomUUID();
    selectionText = getSelection().toString();
    last = {};
    parts = extract();
    summary = stats(parts);
    // An extension reload can leave the old isolated world's inert dock behind.
    document
      .querySelectorAll("html > [data-overread-player]")
      .forEach((node) => node.remove());
    host = document.createElement("div");
    host.dataset.overreadPlayer = "";
    document.documentElement.append(host);
    style = document.createElement("style");
    style.textContent =
      "::highlight(overread-word){background:#ffc15a;color:#15171a}";
    document.head.append(style);
    update = globalThis.overreadPlayer(
      host.attachShadow({ mode: "closed" }),
      control,
    );
    document.addEventListener("dblclick", seekWord);
    document.addEventListener("wheel", hold, { passive: true });
    document.addEventListener("touchmove", hold, { passive: true });
    const current = client;
    const info = await rpc({ action: "playerInfo", stats: summary });
    if (current !== client || !host) return;
    ready = prepare && !!parts.length;
    show({
      ...info,
      title: document.title,
      index: 0,
      passages: parts.length,
      progress: 0,
      elapsed: 0,
      playing: false,
      unavailable: !parts.length,
      error: parts.length
        ? ""
        : "No readable text. Select a passage or open Settings to paste text.",
    });
    if (ready) return;
    if (parts.length) return start();
    return {
      displayed: true,
      error: "No readable text. Select a passage or paste text in Settings.",
    };
  };
  window.addEventListener("pagehide", () => {
    if (host) control("stop").catch(() => {});
  });
  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (reader && m.action === "readerLaunch")
      chrome.tabs.getCurrent().then((tab) => {
        if (tab.id === m.tabId) globalThis.startOverread(m.prepare);
      });
    if (m.action === "launch" && !reader) {
      globalThis.startOverread(m.prepare).then(
        (result) => reply(result ?? { ok: true }),
        () =>
          reply({ error: "Unable to start. Reload this page and try again." }),
      );
      return true;
    }
    if (m.action === "state" && host && m.client === client)
      m.closed ? close() : show(m.state);
  });
})();
