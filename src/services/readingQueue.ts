import type { LyricLineData } from '../types/models';
import { cacheReadingChars, collectReadingChars } from './kanjiDictionary';

// Persist only distinct characters, so a playlist can resume after the app closes.
const key = 'kanalyric_pending_kanji_v1';
const queued = new Set<string>();
let running = false;
let restored = false;
let retry: ReturnType<typeof setTimeout> | undefined;

function saveQueue() {
  try {
    localStorage.setItem(key, [...queued].join(''));
  } catch {
    // Lyrics are already saved. Keep working in memory when storage is full.
  }
}

export function enqueueReadings(lines: LyricLineData[]) {
  restoreQueue();
  collectReadingChars(lines, queued);
  saveQueue();
  resumeReadings();
}

function restoreQueue() {
  if (restored) return;
  restored = true;
  try {
    for (const char of localStorage.getItem(key) || '') {
      if (/^\p{Unified_Ideograph}$/u.test(char)) queued.add(char);
    }
  } catch {
    // Storage is optional.
  }
}

export function resumeReadings() {
  restoreQueue();
  if (running || !queued.size || !navigator.onLine) return;
  clearTimeout(retry);
  void drain(true);
}

async function drain(allowRetry: boolean) {
  running = true;
  const attempted = new Set<string>();
  try {
    while (navigator.onLine) {
      const batch = new Set([...queued].filter(char => !attempted.has(char)));
      if (!batch.size) break;
      for (const char of batch) attempted.add(char);
      const result = await cacheReadingChars(batch, new AbortController().signal, () => {}, char => {
        queued.delete(char);
      });
      saveQueue();
      if (result.storageFailed || result.checked < result.total) break;
    }
  } finally {
    running = false;
    if (allowRetry && queued.size && navigator.onLine) {
      retry = setTimeout(() => {
        retry = undefined;
        if (navigator.onLine && queued.size) void drain(false);
      }, 30000);
    }
  }
}
