const day = 86400000;
const retention = 30 * day;
const database = "overread-usage";

// Settings and the offscreen player share this extension's IndexedDB. A
// cached pre-0.4 worker can acknowledge an unknown message without saving it.
export async function reportUsage(clip, preview = false) {
  try {
    await recordUsage(clip, preview);
  } catch {
    // A storage failure mustn't interrupt playback.
    notify("failed");
  }
}

function usageChannel() {
  try {
    return new BroadcastChannel(database);
  } catch {
    // Live updates are optional. Settings refreshes on show and once a minute.
    return null;
  }
}

// A separate sender also reaches the Settings tab that generated a preview.
function notify(event) {
  const channel = usageChannel();
  if (!channel) return;
  channel.postMessage(event);
  channel.close();
}

export function watchUsage(listener) {
  const channel = usageChannel();
  if (channel) channel.onmessage = ({ data }) => listener(data);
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
    const open = indexedDB.open(database, 1);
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

export async function recordUsage({ usd, words, seconds }, preview) {
  if (![usd, words, seconds].every((n) => Number.isFinite(n) && n >= 0))
    throw Error("Invalid usage");
  await transact((store, at) =>
    store.add({ at, usd, words, seconds, preview }, [at, crypto.randomUUID()]),
  );
  notify("recorded");
}

export async function readUsage() {
  return summarize(await transact((store) => store.getAll()));
}

export async function clearUsage() {
  await transact((store) => store.clear());
  notify("cleared");
}
