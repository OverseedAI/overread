(() => {
  if (globalThis.startOverread) return;
  const rpc = (m) => chrome.runtime.sendMessage(m);
  let client,
    selectionText,
    ready = false;
  let host,
    style,
    parts,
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
    for (const group of groups) {
      words += group.length;
      for (const word of group) chars += word.text.length + 1;
    }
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
  async function start(progress = 0) {
    const result = await rpc({
      action: "start",
      stats: stats(parts),
      client,
      title: document.title,
      parts: parts.map((p) => p.map((w) => w.text).join(" ")),
      progress,
    });
    if (result?.setup) {
      close();
      return result;
    }
    if (result?.error) {
      show({ ...last, playing: false, error: result.error });
      return result;
    }
  }
  async function control(command, value) {
    if (command === "settings") return rpc({ action: "settings" });
    if (command === "stop") close();
    if (ready && command === "toggle") {
      ready = false;
      update({ ready: false, playing: true, status: "Preparing…" });
      return start();
    }
    if (ready && command !== "voice" && command !== "speed") return;
    const preparing = ready;
    const response = await rpc({ action: "control", command, value, client });
    if (!preparing && response?.expired && command !== "stop" && parts.length) {
      const resume = await start(last.progress);
      if (resume?.setup || resume?.error) return resume;
      if (command !== "toggle")
        await rpc({ action: "control", command, value });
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
    const info = await rpc({ action: "playerInfo", stats: stats(parts) });
    if (current !== client || !host) return;
    ready = prepare && !!parts.length;
    show({
      ...info,
      ready,
      title: document.title,
      playing: !ready && !!parts.length,
      status: ready ? "" : "Preparing…",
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
