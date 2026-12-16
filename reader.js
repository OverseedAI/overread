import * as pdfjs from "./vendor/pdf.mjs";
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "./vendor/pdf.worker.mjs",
  import.meta.url,
).href;
const $ = (id) => document.getElementById(id);
let sourceBytes,
  pdf,
  key,
  strokes = [],
  mode = "select",
  active,
  generation = 0;
const pages = new Map();
const status = (message) => {
  $("status").textContent = message;
};
function read() {
  if (typeof globalThis.startOverread === "function")
    globalThis.startOverread();
  else status("Reader controls are not available yet. Try Read again.");
}
$("read").onclick = read;
function historyButtons() {
  $("undo").disabled = !undoSnapshots.length;
  $("redo").disabled = !redoSnapshots.length;
}
function persist() {
  historyButtons();
  if (key)
    chrome.storage.local
      .set({ [key]: strokes })
      .catch(() => status("Annotations could not be saved locally."));
}
function paint(pageNumber) {
  const entry = pages.get(pageNumber);
  if (!entry) return;
  const ctx = entry.ink.getContext("2d");
  ctx.clearRect(0, 0, entry.ink.width, entry.ink.height);
  for (const stroke of [
    ...strokes,
    ...(active?.page === pageNumber ? [active] : []),
  ]) {
    if (stroke.page !== pageNumber) continue;
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.width * entry.viewport.scale;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.beginPath();
    stroke.points.forEach((point, index) => {
      const [x, y] = entry.viewport.convertToViewportPoint(...point);
      if (index) ctx.lineTo(x, y);
      else {
        ctx.moveTo(x, y);
        ctx.lineTo(x + 0.01, y);
      }
    });
    ctx.stroke();
  }
}
function paintAll() {
  pages.forEach((_, number) => paint(number));
  historyButtons();
}
for (const tool of ["pen", "eraser", "select"])
  $(tool).onclick = () => {
    mode = tool;
    for (const name of ["pen", "eraser", "select"])
      $(name).setAttribute("aria-pressed", String(name === tool));
    pages.forEach((entry) =>
      entry.section.classList.toggle("drawing", mode !== "select"),
    );
  };
function attachInk(entry, number) {
  const point = (event) => {
    const rect = entry.ink.getBoundingClientRect();
    return entry.viewport.convertToPdfPoint(
      ((event.clientX - rect.left) * entry.ink.width) / rect.width,
      ((event.clientY - rect.top) * entry.ink.height) / rect.height,
    );
  };
  entry.ink.onpointerdown = (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    entry.ink.setPointerCapture(event.pointerId);
    const p = point(event);
    if (mode === "eraser") {
      // Erasing is reversible through the same history as pen strokes.
      const index = strokes.findLastIndex(
        (s) =>
          s.page === number &&
          s.points.some((q, i) => {
            const a = s.points[Math.max(0, i - 1)];
            const dx = q[0] - a[0],
              dy = q[1] - a[1];
            const t = Math.max(
              0,
              Math.min(
                1,
                ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) /
                  (dx * dx + dy * dy || 1),
              ),
            );
            return (
              Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) <
              14 / entry.viewport.scale
            );
          }),
      );
      if (index >= 0) {
        pushChange(strokes.filter((_, i) => i !== index));
        paint(number);
      }
      return;
    }
    active = {
      page: number,
      color: $("color").value,
      width: Number($("width").value) / entry.viewport.scale,
      points: [p],
    };
    paint(number);
  };
  entry.ink.onpointermove = (event) => {
    if (
      active?.page === number &&
      entry.ink.hasPointerCapture(event.pointerId)
    ) {
      active.points.push(point(event));
      paint(number);
    }
  };
  const finish = () => {
    if (active?.page === number) {
      pushChange([...strokes, active]);
      active = null;
      paint(number);
    }
  };
  entry.ink.onpointerup = finish;
  entry.ink.onpointercancel = finish;
}
// Snapshots let undo/redo restore both pen strokes and erased strokes.
let undoSnapshots = [],
  redoSnapshots = [];
function pushChange(next) {
  undoSnapshots.push(strokes);
  strokes = next;
  redoSnapshots = [];
  persist();
}
$("undo").onclick = () => {
  if (undoSnapshots.length) {
    redoSnapshots.push(strokes);
    strokes = undoSnapshots.pop();
    persist();
    paintAll();
  }
};
$("redo").onclick = () => {
  if (redoSnapshots.length) {
    undoSnapshots.push(strokes);
    strokes = redoSnapshots.pop();
    persist();
    paintAll();
  }
};
async function openPDF(bytes) {
  const token = ++generation;
  status("Loading PDF…");
  $("read").disabled = $("download").disabled = true;
  sourceBytes = new Uint8Array(bytes).slice();
  const hash = await crypto.subtle.digest("SHA-256", sourceBytes);
  key =
    "overread-ink-" +
    Array.from(new Uint8Array(hash), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
  const saved = await chrome.storage.local.get(key);
  strokes = Array.isArray(saved[key]) ? saved[key] : [];
  undoSnapshots = [];
  redoSnapshots = [];
  pdf = await pdfjs.getDocument({ data: sourceBytes.slice() }).promise;
  if (token !== generation) return;
  $("document").replaceChildren();
  pages.clear();
  $("paste-panel").hidden = true;
  $("tools").hidden = false;
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number);
    if (token !== generation) return;
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: Math.min(
        1.5,
        Math.max(320, document.querySelector("main").clientWidth - 24) /
          base.width,
      ),
    });
    const section = document.createElement("section");
    section.className = "page";
    section.setAttribute("aria-label", `Page ${number}`);
    section.style.width = `${viewport.width}px`;
    section.style.height = `${viewport.height}px`;
    section.style.setProperty("--scale-factor", viewport.scale);
    section.style.setProperty("--user-unit", viewport.userUnit || 1);
    section.style.setProperty(
      "--total-scale-factor",
      viewport.scale * (viewport.userUnit || 1),
    );
    const canvas = document.createElement("canvas");
    canvas.className = "pdf";
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const text = document.createElement("div");
    text.className = "textLayer";
    const ink = document.createElement("canvas");
    ink.className = "ink";
    ink.width = canvas.width;
    ink.height = canvas.height;
    ink.style.width = "100%";
    ink.style.height = "100%";
    section.append(canvas, text, ink);
    $("document").append(section);
    const entry = { section, viewport, ink };
    pages.set(number, entry);
    attachInk(entry, number);
    section.classList.toggle("drawing", mode !== "select");
    await page.render({ canvasContext: canvas.getContext("2d"), viewport })
      .promise;
    const layer = new pdfjs.TextLayer({
      textContentSource: await page.getTextContent(),
      container: text,
      viewport,
    });
    await layer.render();
    text.querySelectorAll("span").forEach((span) => {
      if (span.textContent.trim()) span.setAttribute("data-read", "");
    });
    paint(number);
    status(`Loaded page ${number} of ${pdf.numPages}`);
  }
  $("read").disabled = $("download").disabled = false;
  historyButtons();
  const count = pdf.numPages === 1 ? "single" : pdf.numPages.toLocaleString();
  status(`Select text or use the pen to annotate this ${count}-page PDF.`);
}
function showText(value, auto = false) {
  generation++;
  key = null;
  pages.clear();
  $("document").replaceChildren();
  $("tools").hidden = true;
  $("download").disabled = true;
  const section = document.createElement("section");
  section.className = "text-document";
  value
    .trim()
    .split(/\n\s*\n/)
    .filter(Boolean)
    .forEach((value) => {
      const p = document.createElement("p");
      p.dataset.read = "";
      p.textContent = value;
      section.append(p);
    });
  $("document").append(section);
  $("paste-panel").hidden = true;
  $("read").disabled = !value.trim();
  status(value.trim() ? "Text ready to read." : "No text was supplied.");
  if (auto && value.trim()) read();
}
$("show-text").onclick = () => showText($("paste").value);
$("file").onchange = async (event) => {
  const file = event.target.files[0];
  if (file)
    try {
      await openPDF(await file.arrayBuffer());
    } catch (error) {
      status(`Could not open PDF: ${error.message}`);
    }
};
$("download").onclick = async () => {
  try {
    const { PDFDocument, rgb } = globalThis.PDFLib;
    const output = await PDFDocument.load(sourceBytes.slice());
    for (const stroke of strokes) {
      const page = output.getPage(stroke.page - 1);
      const hex = stroke.color;
      const color = rgb(
        parseInt(hex.slice(1, 3), 16) / 255,
        parseInt(hex.slice(3, 5), 16) / 255,
        parseInt(hex.slice(5, 7), 16) / 255,
      );
      for (let i = 0; i < stroke.points.length; i++) {
        const a = stroke.points[Math.max(0, i - 1)],
          b = stroke.points[i];
        page.drawLine({
          start: { x: a[0], y: a[1] },
          end: { x: b[0] + (i ? 0 : 0.01), y: b[1] },
          thickness: stroke.width,
          color,
        });
      }
    }
    const url = URL.createObjectURL(
      new Blob([await output.save()], { type: "application/pdf" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "overread-annotated.pdf";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    status("Annotated PDF downloaded.");
  } catch (error) {
    status(`Could not export PDF: ${error.message}`);
  }
};
const params = new URLSearchParams(location.search);
if (params.has("url")) {
  $("open-url").hidden = false;
  $("open-url").onclick = async () => {
    try {
      const url = new URL(params.get("url"));
      if (!["https:", "http:"].includes(url.protocol))
        throw new Error("Only HTTP and HTTPS PDFs are supported.");
      const allowed = await chrome.permissions.request({
        origins: [`${url.origin}/*`],
      });
      if (!allowed) {
        status(
          "Permission was declined. You can download the PDF and open it locally.",
        );
        return;
      }
      status("Downloading PDF…");
      const response = await fetch(url.href);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      await openPDF(await response.arrayBuffer());
    } catch (error) {
      status(`Could not open web PDF: ${error.message}`);
    }
  };
  status("Click Open web PDF to allow access and load the document.");
}
if (params.get("paste") === "1") {
  try {
    const result = await chrome.runtime.sendMessage({ action: "consumePaste" });
    showText(result?.text || "", true);
  } catch (error) {
    status(`Could not load pasted text: ${error.message}`);
  }
}
