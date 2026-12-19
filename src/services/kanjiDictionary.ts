import { toHiragana } from '../utils/japanese';
import type { LyricLineData } from '../types/models';

export function collectReadingChars(lines: LyricLineData[], chars = new Set<string>()) {
  for (const line of lines) {
    if (line.isMeta) continue;
    for (const token of line.tokens) {
      if (!token.isKanji || !token.reading) continue;
      for (const char of token.surface) {
        if (/^\p{Unified_Ideograph}$/u.test(char)) chars.add(char);
      }
    }
  }
  return chars;
}

export interface Readings {
  on: string[];
  kun: string[];
}

let generation = 0;
const prefix = 'kanalyric_kanji_v1:';
const memory = new Map<string, Readings>();
const pending = new Map<string, Promise<Readings | undefined>>();

function validList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string');
}

function storedReadings(char: string): Readings | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(prefix + char) || 'null');
    if (validList(data?.on) && validList(data?.kun)) return data;
  } catch {
    // Storage may be disabled or contain a damaged entry.
  }
}

export function cachedReadings(char: string) {
  if (memory.has(char)) return memory.get(char);
  const data = storedReadings(char);
  if (data) memory.set(char, data);
  return data;
}

function persist(char: string, entry: Readings) {
  try {
    localStorage.setItem(prefix + char, JSON.stringify(entry));
    return true;
  } catch {
    return false;
  }
}

function stems(list: string[]) {
  // KANJIDIC marks okurigana with a dot and affixes with a hyphen.
  return [...new Set(list.map(s => toHiragana(s.split('.')[0].replaceAll('-', ''))).filter(Boolean))];
}

export function dictionaryKeys() {
  return Object.keys(localStorage).filter(key => key.startsWith(prefix));
}

export function clearDictionary() {
  generation++;
  pending.clear();
  memory.clear();
  for (const key of dictionaryKeys()) localStorage.removeItem(key);
}

async function download(char: string) {
  const start = generation;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch('https://kanjiapi.dev/v1/kanji/' + encodeURIComponent(char), {
      signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
    });
    if (!response.ok) return;
    const data = await response.json();
    if (start !== generation || data.kanji !== char || !validList(data.on_readings) || !validList(data.kun_readings)) return;
    const entry = { on: stems(data.on_readings), kun: stems(data.kun_readings) };
    memory.set(char, entry);
    persist(char, entry);
    return entry;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

export function lookupKanji(char: string) {
  const cached = cachedReadings(char);
  if (cached || navigator.onLine === false || !/^\p{Unified_Ideograph}$/u.test(char)) {
    return Promise.resolve(cached);
  }
  let request = pending.get(char);
  if (!request) {
    request = download(char).finally(() => {
      if (pending.get(char) === request) pending.delete(char);
    });
    pending.set(char, request);
  }
  return request;
}

export interface DictionaryProgress {
  total: number;
  saved: number;
  checked: number;
  storageFailed: boolean;
}

export async function cacheReadingChars(
  chars: Set<string>, signal: AbortSignal, report: (progress: DictionaryProgress) => void,
  onSaved?: (char: string) => void
) {
  const start = generation;
  const queue = [...chars].filter(char => {
    if (!storedReadings(char)) return true;
    onSaved?.(char);
    return false;
  });
  const saved = chars.size - queue.length;
  const progress = { total: chars.size, saved, checked: saved, storageFailed: false };
  report({ ...progress });
  let failures = 0;
  for (let i = 0; i < queue.length && !signal.aborted; i += 3) {
    if (!navigator.onLine || failures >= 6 || progress.storageFailed) break;
    const batch = queue.slice(i, i + 3);
    const entries = await Promise.all(batch.map(lookupKanji));
    if (start !== generation) break;
    for (const [index, entry] of entries.entries()) {
      progress.checked++;
      if (!entry) {
        failures++;
        continue;
      }
      failures = 0;
      // A previous lookup may have succeeded only in memory.
      const char = batch[index];
      if (storedReadings(char) || persist(char, entry)) {
        progress.saved++;
        onSaved?.(char);
      }
      else progress.storageFailed = true;
    }
    report({ ...progress });
  }
  return progress;
}
