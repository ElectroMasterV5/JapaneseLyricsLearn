import type { CachedLyricRecord } from '../types/models';
import { openDb } from './db';
import { clearDictionary, dictionaryKeys } from './kanjiDictionary';
import { clearReadingQueue, pendingReadings } from './readingQueue';

export const groups = {
  fingerprints: ['整曲声纹', '离线识曲将不可用。本地导入和录制的声纹也会删除，需重新生成。'],
  timing: ['逐字时间', '保留歌词和改音。KTV 将按读音估算，可联网重抓。'],
  dictionary: ['音训读字典', '同时停止待查任务。可在「全部离线」重新补全。'],
  lyrics: ['离线歌词', '删除未手动改音的歌词、翻译及其逐字时间。歌单和分类仍保留。'],
  edited: ['手动改音的歌词', ''],
  playlists: ['导入歌单', ''],
  categories: ['自建分类', ''],
} as const;
export type Group = keyof typeof groups;
export type Clearable = 'fingerprints' | 'timing' | 'dictionary' | 'lyrics';
const encoder = new TextEncoder();
const bytes = (value: string) => encoder.encode(value).byteLength;
export function formatSize(size: number) {
  if (size < 1024) return size + ' B';
  const power = Math.min(3, Math.floor(Math.log2(size) / 10));
  return (size / 1024 ** power).toFixed(1) + [' B', ' KB', ' MB', ' GB'][power];
}

function edited(record: CachedLyricRecord) {
  return Object.keys(record.customReadings ?? {}).length > 0;
}

// Only mutate the cursor's detached copy. Persist it solely for explicit timing cleanup.
export function stripTiming(record: CachedLyricRecord) {
  let changed = !!record.timingChecked;
  if (changed) delete record.timingChecked;
  for (const line of record.lines) {
    if (line.wordCues !== undefined) {
      delete line.wordCues;
      changed = true;
    }
  }
  return changed;
}

const stores = ['lyrics', 'fingerprints', 'playlists', 'categories'] as const;
function completed(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('数据库操作中断'));
  });
}

export async function measureStorage() {
  const stats = Object.fromEntries(Object.keys(groups).map(key => [key, { count: 0, size: 0 }])) as
    Record<Group, { count: number; size: number }>;
  function add(key: Group, size: number) {
    stats[key].count++;
    stats[key].size += size;
  }
  const db = await openDb();
  const tx = db.transaction([...stores]);
  for (const store of stores) {
    const req = tx.objectStore(store).openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      const total = bytes(JSON.stringify(cursor.value));
      if (store === 'lyrics') {
        const record: CachedLyricRecord = cursor.value;
        const base = stripTiming(record) ? bytes(JSON.stringify(record)) : total;
        add(edited(record) ? 'edited' : 'lyrics', base);
        if (total > base) add('timing', total - base);
      } else add(store, total);
      cursor.continue();
    };
  }
  await completed(tx);
  for (const key of dictionaryKeys()) add('dictionary', bytes(key) + bytes(localStorage.getItem(key) ?? ''));
  const pending = pendingReadings();
  stats.dictionary.size += bytes(pending);
  return { stats, pending: [...pending].length };
}

export async function clearCache(group: Clearable) {
  if (group === 'dictionary') {
    clearReadingQueue();
    clearDictionary();
    return;
  }
  const db = await openDb();
  const tx = db.transaction(group === 'fingerprints' ? 'fingerprints' : 'lyrics', 'readwrite');
  if (group === 'fingerprints') tx.objectStore('fingerprints').clear();
  else {
    const req = tx.objectStore('lyrics').openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      const record: CachedLyricRecord = cursor.value;
      if (group === 'lyrics' && !edited(record)) cursor.delete();
      if (group === 'timing' && stripTiming(record)) cursor.update(record);
      cursor.continue();
    };
  }
  await completed(tx);
}
