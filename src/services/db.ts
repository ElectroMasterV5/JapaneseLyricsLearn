import type {
  AuthConfig,
  CachedLyricRecord,
  CustomCategory,
  PlaylistRecord,
  ReaderSettings,
  SongItem,
} from '../types/models';
import type { LocalSongFingerprintRecord } from '../utils/acousticEngine';
import { reapplyCustomReadings } from '../utils/furiganaEngine';
import { collectReadingChars } from './kanjiDictionary';

const DB_NAME = 'kanalyric_offline_db';
const DB_VERSION = 3;
const STORE_PLAYLISTS = 'playlists';
const STORE_LYRICS = 'lyrics';
const STORE_CATEGORIES = 'categories';
const STORE_FINGERPRINTS = 'fingerprints';

const LS_SETTINGS_KEY = 'kanalyric_reader_settings_v1';
const LS_AUTH_KEY = 'kanalyric_auth_config_v1';

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  ktv: false,
  lyricColor: 'mint',
  showFurigana: true,
  colorReadings: false,
  showTranslation: true,
  showRomaji: false,
  fontSize: 19,
  lineGap: 'normal',
  hideMetaLines: false,
  theme: 'dark',
};

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PLAYLISTS)) {
        db.createObjectStore(STORE_PLAYLISTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_LYRICS)) {
        db.createObjectStore(STORE_LYRICS, { keyPath: 'songMid' });
      }
      if (!db.objectStoreNames.contains(STORE_CATEGORIES)) {
        db.createObjectStore(STORE_CATEGORIES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_FINGERPRINTS)) {
        db.createObjectStore(STORE_FINGERPRINTS, { keyPath: 'songMid' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export async function getAllPlaylists(): Promise<PlaylistRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PLAYLISTS, 'readonly');
    const req = tx.objectStore(STORE_PLAYLISTS).getAll();
    req.onsuccess = () => {
      const list = (req.result as PlaylistRecord[]) || [];
      list.sort((a, b) => b.syncedAt - a.syncedAt);
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function savePlaylist(playlist: PlaylistRecord): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PLAYLISTS, 'readwrite');
    tx.objectStore(STORE_PLAYLISTS).put(playlist);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deletePlaylist(id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PLAYLISTS, 'readwrite');
    tx.objectStore(STORE_PLAYLISTS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ==================== Custom Categories (自建分类词本) ====================

export async function getAllCategories(): Promise<CustomCategory[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CATEGORIES, 'readonly');
    const req = tx.objectStore(STORE_CATEGORIES).getAll();
    req.onsuccess = () => {
      const list = (req.result as CustomCategory[]) || [];
      list.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveCategory(category: CustomCategory): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CATEGORIES, 'readwrite');
    tx.objectStore(STORE_CATEGORIES).put(category);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function createCustomCategory(
  name: string,
  description?: string,
  initialSong?: SongItem
): Promise<CustomCategory> {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('分类名称不能为空');
  }
  const now = Date.now();
  const cat: CustomCategory = {
    id: `cat_${now}_${Math.random().toString(36).slice(2, 7)}`,
    name: trimmed,
    description: description?.trim() || undefined,
    songs: initialSong ? [initialSong] : [],
    createdAt: now,
    updatedAt: now,
  };
  await saveCategory(cat);
  return cat;
}

export async function renameCustomCategory(
  categoryId: string,
  newName: string,
  newDescription?: string
): Promise<CustomCategory | null> {
  const all = await getAllCategories();
  const target = all.find((c) => c.id === categoryId);
  if (!target) return null;
  const trimmed = newName.trim();
  if (!trimmed) throw new Error('分类名称不能为空');

  const updated: CustomCategory = {
    ...target,
    name: trimmed,
    description: newDescription !== undefined ? newDescription.trim() || undefined : target.description,
    updatedAt: Date.now(),
  };
  await saveCategory(updated);
  return updated;
}

export async function deleteCustomCategory(categoryId: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CATEGORIES, 'readwrite');
    tx.objectStore(STORE_CATEGORIES).delete(categoryId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function toggleSongInCustomCategory(
  categoryId: string,
  song: SongItem
): Promise<{ category: CustomCategory; added: boolean }> {
  const all = await getAllCategories();
  const target = all.find((c) => c.id === categoryId);
  if (!target) {
    throw new Error('未找到该分类');
  }
  const exists = target.songs.some((s) => s.mid === song.mid);
  const nextSongs = exists
    ? target.songs.filter((s) => s.mid !== song.mid)
    : [song, ...target.songs];

  const updated: CustomCategory = {
    ...target,
    songs: nextSongs,
    updatedAt: Date.now(),
  };
  await saveCategory(updated);
  return { category: updated, added: !exists };
}

export async function removeSongFromCustomCategory(
  categoryId: string,
  songMid: string
): Promise<void> {
  const all = await getAllCategories();
  const target = all.find((c) => c.id === categoryId);
  if (!target) return;
  const updated: CustomCategory = {
    ...target,
    songs: target.songs.filter((s) => s.mid !== songMid),
    updatedAt: Date.now(),
  };
  await saveCategory(updated);
}

// ==================== Offline Acoustic Fingerprints (本地离线声纹库) ====================

export async function getLocalFingerprint(
  songMid: string
): Promise<LocalSongFingerprintRecord | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FINGERPRINTS, 'readonly');
    const req = tx.objectStore(STORE_FINGERPRINTS).get(songMid);
    req.onsuccess = () => resolve((req.result as LocalSongFingerprintRecord) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function saveLocalFingerprint(
  record: LocalSongFingerprintRecord
): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FINGERPRINTS, 'readwrite');
    tx.objectStore(STORE_FINGERPRINTS).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function visitFingerprints(visit: (fp: LocalSongFingerprintRecord) => void) {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_FINGERPRINTS, 'readonly');
    const req = tx.objectStore(STORE_FINGERPRINTS).openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      visit(cursor.value);
      cursor.continue();
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}

export async function deleteLocalFingerprint(songMid: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FINGERPRINTS, 'readwrite');
    tx.objectStore(STORE_FINGERPRINTS).delete(songMid);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getFingerprintedSongMidSet(): Promise<Set<string>> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FINGERPRINTS, 'readonly');
    const req = tx.objectStore(STORE_FINGERPRINTS).getAllKeys();
    req.onsuccess = () => {
      const keys = (req.result as IDBValidKey[]).map(String);
      resolve(new Set(keys));
    };
    req.onerror = () => reject(req.error);
  });
}

// ==================== Offline Cached Lyrics ====================

export async function getOfflineReadingChars(signal: AbortSignal) {
  const db = await openDb();
  const chars = new Set<string>();
  return new Promise<Set<string>>((resolve, reject) => {
    const tx = db.transaction(STORE_LYRICS, 'readonly');
    const request = tx.objectStore(STORE_LYRICS).openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor || signal.aborted) return;
      collectReadingChars((cursor.value as CachedLyricRecord).lines, chars);
      cursor.continue();
    };
    tx.oncomplete = () => resolve(chars);
    tx.onabort = () => reject(tx.error);
  });
}

export async function getCachedSongMidSet(): Promise<Set<string>> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_LYRICS, 'readonly');
    const req = tx.objectStore(STORE_LYRICS).getAllKeys();
    req.onsuccess = () => {
      const keys = (req.result as IDBValidKey[]).map(String);
      resolve(new Set(keys));
    };
    req.onerror = () => reject(req.error);
  });
}

export async function getAllCachedLyricsMeta(): Promise<
  Pick<
    CachedLyricRecord,
    | 'songMid'
    | 'songId'
    | 'songName'
    | 'singer'
    | 'albumName'
    | 'albumMid'
    | 'durationSec'
    | 'cachedAt'
    | 'hasOfficialKana'
  >[]
> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_LYRICS, 'readonly');
    const req = tx.objectStore(STORE_LYRICS).getAll();
    req.onsuccess = () => {
      const records = (req.result as CachedLyricRecord[]) || [];
      records.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(
        records.map((r) => ({
          songMid: r.songMid,
          songId: r.songId,
          songName: r.songName,
          singer: r.singer,
          albumName: r.albumName,
          albumMid: r.albumMid,
          durationSec: r.durationSec,
          cachedAt: r.cachedAt,
          hasOfficialKana: r.hasOfficialKana,
        }))
      );
    };
    req.onerror = () => reject(req.error);
  });
}

export async function getCachedLyric(songMid: string): Promise<CachedLyricRecord | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_LYRICS, 'readonly');
    const req = tx.objectStore(STORE_LYRICS).get(songMid);
    req.onsuccess = () => resolve((req.result as CachedLyricRecord) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function saveCachedLyric(record: CachedLyricRecord): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_LYRICS, 'readwrite');
    tx.objectStore(STORE_LYRICS).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// Patch only timing on the latest record, avoiding stale writes after editing or deletion.
export async function saveLyricTiming(record: CachedLyricRecord) {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_LYRICS, 'readwrite');
    const store = tx.objectStore(STORE_LYRICS);
    const req = store.get(record.songMid);
    req.onsuccess = () => {
      const latest: CachedLyricRecord | undefined = req.result;
      if (!latest || latest.rawLyric !== record.rawLyric || latest.updatedAt !== record.updatedAt) return;
      store.put(record);
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}

export async function deleteCachedLyric(songMid: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_LYRICS, 'readwrite');
    tx.objectStore(STORE_LYRICS).delete(songMid);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Update or reset a custom kanji reading override on a cached song, immediately re-computing tokens & romaji and saving offline!
 */
export async function updateSongCustomReading(
  songMid: string,
  options: {
    tokenId: string;
    surface: string;
    reading: string | null; // null resets back to default reading
    applyAllOccurrences: boolean;
  }
): Promise<CachedLyricRecord | null> {
  const existing = await getCachedLyric(songMid);
  if (!existing) return null;

  const nextCustom = { ...existing.customReadings };
  const wordKey = `word:${options.surface}`;

  if (options.reading === null) {
    delete nextCustom[options.tokenId];
    if (options.applyAllOccurrences) {
      delete nextCustom[wordKey];
      for (const line of existing.lines) {
        for (const tk of line.tokens) {
          if (tk.surface === options.surface) {
            delete nextCustom[tk.id];
          }
        }
      }
    }
  } else {
    const cleanReading = options.reading.trim();
    if (options.applyAllOccurrences) {
      nextCustom[wordKey] = cleanReading;
      delete nextCustom[options.tokenId];
    } else {
      nextCustom[options.tokenId] = cleanReading;
    }
  }

  const updatedLines = reapplyCustomReadings(existing.lines, nextCustom);
  const updatedRecord: CachedLyricRecord = {
    ...existing,
    lines: updatedLines,
    customReadings: nextCustom,
    updatedAt: Date.now(),
  };

  await saveCachedLyric(updatedRecord);
  return updatedRecord;
}

export async function exportFullBackupJson(): Promise<string> {
  const db = await openDb();
  const [playlists, categories] = await Promise.all([
    getAllPlaylists(),
    getAllCategories(),
  ]);
  const lyrics: CachedLyricRecord[] = await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_LYRICS, 'readonly');
    const req = tx.objectStore(STORE_LYRICS).getAll();
    req.onsuccess = () => resolve((req.result as CachedLyricRecord[]) || []);
    req.onerror = () => reject(req.error);
  });
  const fingerprints: LocalSongFingerprintRecord[] = await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FINGERPRINTS, 'readonly');
    const req = tx.objectStore(STORE_FINGERPRINTS).getAll();
    req.onsuccess = () => resolve((req.result as LocalSongFingerprintRecord[]) || []);
    req.onerror = () => reject(req.error);
  });

  return JSON.stringify(
    {
      app: 'kanalyric-qqmusic',
      version: 3,
      exportedAt: Date.now(),
      playlists,
      categories,
      lyrics,
      fingerprints,
    },
    null,
    2
  );
}

export async function importFullBackupJson(rawJson: string): Promise<{
  playlistsCount: number;
  categoriesCount: number;
  lyricsCount: number;
}> {
  const parsed = JSON.parse(rawJson);
  const playlists: PlaylistRecord[] = Array.isArray(parsed?.playlists) ? parsed.playlists : [];
  const categories: CustomCategory[] = Array.isArray(parsed?.categories) ? parsed.categories : [];
  const lyrics: CachedLyricRecord[] = Array.isArray(parsed?.lyrics) ? parsed.lyrics : [];
  const fingerprints: LocalSongFingerprintRecord[] = Array.isArray(parsed?.fingerprints)
    ? parsed.fingerprints
    : [];

  if (
    playlists.length === 0 &&
    categories.length === 0 &&
    lyrics.length === 0 &&
    fingerprints.length === 0
  ) {
    throw new Error('备份文件中没有找到有效的歌单、分类或离线歌词数据');
  }

  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(
      [STORE_PLAYLISTS, STORE_CATEGORIES, STORE_LYRICS, STORE_FINGERPRINTS],
      'readwrite'
    );
    const pStore = tx.objectStore(STORE_PLAYLISTS);
    const cStore = tx.objectStore(STORE_CATEGORIES);
    const lStore = tx.objectStore(STORE_LYRICS);
    const fStore = tx.objectStore(STORE_FINGERPRINTS);
    for (const pl of playlists) {
      if (pl?.id) pStore.put(pl);
    }
    for (const cat of categories) {
      if (cat?.id) cStore.put(cat);
    }
    for (const ly of lyrics) {
      if (ly?.songMid) lStore.put(ly);
    }
    for (const fp of fingerprints) {
      if (fp?.songMid) fStore.put(fp);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  return {
    playlistsCount: playlists.length,
    categoriesCount: categories.length,
    lyricsCount: lyrics.length,
  };
}

export function loadReaderSettings(): ReaderSettings {
  try {
    const raw = localStorage.getItem(LS_SETTINGS_KEY);
    if (!raw) return DEFAULT_READER_SETTINGS;
    return { ...DEFAULT_READER_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_READER_SETTINGS;
  }
}

export function saveReaderSettings(settings: ReaderSettings): void {
  try {
    localStorage.setItem(LS_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota warnings
  }
}

export function loadAuthConfig(): AuthConfig {
  try {
    const raw = localStorage.getItem(LS_AUTH_KEY);
    if (!raw) return { cookie: '', uin: '' };
    const parsed = JSON.parse(raw);
    return {
      cookie: String(parsed.cookie || ''),
      uin: String(parsed.uin || ''),
    };
  } catch {
    return { cookie: '', uin: '' };
  }
}

export function saveAuthConfig(config: AuthConfig): void {
  try {
    localStorage.setItem(LS_AUTH_KEY, JSON.stringify(config));
  } catch {
    // Ignore
  }
}
