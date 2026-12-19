import type { LyricLineData } from '../types/models';
import { cacheReadingChars, collectReadingChars } from './kanjiDictionary';

// Persist only distinct characters, so a playlist can resume after the app closes.
const key = 'kanalyric_pending_kanji_v1';
const queued = new Set<string>();
let restored = false;
let retry: ReturnType<typeof setTimeout> | undefined;
let running: AbortController | undefined;

export function clearReadingQueue() {
  running?.abort();
  running = undefined;
  clearTimeout(retry);
  queued.clear();
  restored = true;
  localStorage.removeItem(key);
}

export function pendingReadings() {
  restoreQueue();
  return [...queued].join('');
}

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
  const controller = new AbortController();
  running = controller;
  const attempted = new Set<string>();
  try {
    while (navigator.onLine) {
      const batch = new Set([...queued].filter(char => !attempted.has(char)));
      if (!batch.size) break;
      for (const char of batch) attempted.add(char);
      const result = await cacheReadingChars(batch, controller.signal, () => {}, char => {
        queued.delete(char);
      });
      if (controller.signal.aborted) return;
      saveQueue();
      if (result.storageFailed || result.checked < result.total) break;
    }
  } finally {
    if (running === controller) running = undefined;
    if (!controller.signal.aborted && allowRetry && queued.size && navigator.onLine) {
      retry = setTimeout(() => {
        retry = undefined;
        if (navigator.onLine && queued.size) void drain(false);
      }, 30000);
    }
  }
}
