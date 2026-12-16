const day = 86400000;
const retention = 30 * day;

// Only fresh API responses use this path. Playback and preview cache hits
// don't reach the websocket. Accounting failures mustn't interrupt audio.
export async function reportUsage(clip) {
  try {
    await chrome.runtime.sendMessage({ action: "recordUsage", clip });
  } catch {
    // Closing a preview or reloading the extension can invalidate its context.
  }
}

export function summarize(entries, now = Date.now()) {
  return [7, 30].map((days) => {
    let usd = 0,
      words = 0,
      seconds = 0,
      previews = 0;
    for (const entry of entries) {
      if (entry.at <= now - days * day || entry.at > now) continue;
      usd += entry.usd;
      words += entry.words;
      seconds += entry.seconds;
      if (entry.preview) previews++;
    }
    return { days, usd, words, seconds, previews };
  });
}

// One local row per generation. IndexedDB serializes simultaneous writes from
// buffered passages and previews without rewriting a month's history.
function transact(run) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("overread-usage", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("clips");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction("clips", "readwrite");
        const store = tx.objectStore("clips");
        const now = Date.now();
        // Keys are [millisecond, unique id]. The first key of the next
        // millisecond excludes every clip at the exact 30-day cutoff.
        store.delete(IDBKeyRange.upperBound([now - retention + 1], true));
        const request = run(store, now);
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

export function recordUsage({ usd, words, seconds }, preview) {
  if (![usd, words, seconds].every((n) => Number.isFinite(n) && n >= 0))
    throw Error("Invalid usage");
  return transact((store, at) =>
    store.add({ at, usd, words, seconds, preview }, [at, crypto.randomUUID()]),
  );
}

export async function readUsage() {
  return summarize(await transact((store) => store.getAll()));
}

export function clearUsage() {
  return transact((store) => store.clear());
}
