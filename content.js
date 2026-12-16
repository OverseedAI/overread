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
  function show(state) {
    last = state;
    update(state);
    const w = parts[state.index]?.[state.word];
    if (
      !w ||
      highlighted === w ||
      !w.node.isConnected ||
      w.start + w.text.length > w.node.length
    )
      return;
    highlighted = w;
    const range = wordRange(w);
    CSS.highlights.set("overread-word", new Highlight(range));
    const rect = range.getBoundingClientRect();
    if (
      state.follow &&
      state.playing &&
      Date.now() > heldUntil &&
      (rect.top < 65 || rect.bottom > innerHeight - 145)
    )
      w.node.parentElement.scrollIntoView({
        block: "center",
        behavior: "smooth",
      });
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
    host = highlighted = null;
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
    if (command === "seek") progress = value;
    if (command === "jump") progress += value / last.duration;
    if (command === "passage") {
      const index = (last.index || 0) + value;
      progress = starts[Math.max(0, Math.min(starts.length - 1, index))];
    }
    if (command === "word")
      progress = starts[value.index] + value.word / summary.words;
    progress = Math.max(0, Math.min(1, progress));
    show({
      ...last,
      progress,
      elapsed: last.duration * progress,
      index: starts.findLastIndex((start) => start <= progress),
      word: undefined,
      ended: progress === 1,
    });
  }
  async function start() {
    const current = client;
    const progress = last.ended ? 0 : last.progress || 0;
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
