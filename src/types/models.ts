export interface SongItem {
  mid: string;
  id: number;
  name: string;
  subtitle?: string;
  originalName?: string;
  singer: string;
  albumName: string;
  albumMid: string;
  interval?: number;
}

export type ReadingSource = 'qq-kana' | 'kuromoji' | 'custom' | 'none';

export interface FuriganaToken {
  id: string;
  surface: string;
  reading?: string;
  defaultReading?: string;
  isKanji: boolean;
  source: ReadingSource;
}

export interface WordCue {
  startMs: number;
  endMs: number;
  /** Exclusive Unicode character index in the rendered lyric. */
  endChar: number;
}

export interface LyricLineData {
  wordCues?: WordCue[];
  index: number;
  timeMs: number;
  timeTag: string;
  rawText: string;
  transText?: string;
  tokens: FuriganaToken[];
  romaji: string;
  isMeta?: boolean;
}

export interface CachedLyricRecord {
  songMid: string;
  songId: number;
  songName: string;
  singer: string;
  albumName?: string;
  albumMid?: string;
  durationSec?: number;
  rawLyric: string;
  rawTrans: string;
  timingChecked?: boolean;
  hasOfficialKana: boolean;
  lines: LyricLineData[];
  /** Keyed by either token.id ("L3_T1") or "word:<surface>" */
  customReadings: Record<string, string>;
  cachedAt: number;
  updatedAt: number;
}

export interface CustomCategory {
  id: string;
  name: string;
  description?: string;
  songs: SongItem[];
  createdAt: number;
  updatedAt: number;
}

export interface PlaylistRecord {
  id: string;
  disstid: number;
  dirid?: number;
  hostUin?: string;
  title: string;
  coverUrl: string;
  creator: string;
  description?: string;
  songCount: number;
  songs: SongItem[];
  importedAt: number;
  syncedAt: number;
  sourceType: 'link' | 'cookie' | 'uin' | 'demo' | 'spotify' | 'netease' | 'apple';
}

export interface UserPlaylistBrief {
  tid: number;
  dirid: number;
  title: string;
  songCount: number;
  coverUrl: string;
  isFavorite?: boolean;
}

export const LYRIC_COLORS = [
  { id: 'mint', name: '薄荷绿', dark: '#34efbc', light: '#007653' },
  { id: 'sky', name: '天空蓝', dark: '#60ccff', light: '#005ca6' },
  { id: 'purple', name: '薰衣紫', dark: '#c4a4ff', light: '#6d28b5' },
  { id: 'pink', name: '樱花粉', dark: '#ff94ca', light: '#b00060' },
  { id: 'red', name: '珊瑚红', dark: '#ff8277', light: '#b31b20' },
  { id: 'gold', name: '琥珀金', dark: '#ffd447', light: '#905000' },
] as const;

export interface ReaderSettings {
  lyricColor: typeof LYRIC_COLORS[number]['id'];
  ktv: boolean;
  showFurigana: boolean;
  colorReadings: boolean;
  showTranslation: boolean;
  showRomaji: boolean;
  fontSize: number; // 15 - 28
  lineGap: 'compact' | 'normal' | 'relaxed';
  hideMetaLines: boolean;
  theme: 'dark' | 'paper' | 'light';
}

export interface AuthConfig {
  cookie: string;
  uin: string;
}
