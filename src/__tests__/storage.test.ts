import { afterEach, expect, it, vi } from 'vitest';
import { cachedReadings, cacheReadingChars } from '../services/kanjiDictionary';
import { clearCache, formatSize, stripTiming } from '../services/storage';
import { loadTheme, palettes } from '../services/theme';
import type { CachedLyricRecord } from '../types/models';

afterEach(() => vi.unstubAllGlobals());

it('removes only timing data and allows the next timing lookup', () => {
  const lyric = {
    timingChecked: true, customReadings: { t: 'はな' },
    lines: [{ rawText: '花', timeMs: 50, wordCues: [{ startMs: 50 }] }],
  } as unknown as CachedLyricRecord;
  expect(stripTiming(lyric)).toBe(true);
  expect(lyric).toEqual({ customReadings: { t: 'はな' }, lines: [{ rawText: '花', timeMs: 50 }] });
  expect(stripTiming(lyric)).toBe(false);
});

it('does not restore cleared entries when a dictionary request finishes late', async () => {
  const setItem = vi.fn();
  const removeItem = vi.fn();
  vi.stubGlobal('localStorage', {
    getItem: () => null, setItem, removeItem,
    'kanalyric_kanji_v1:雨': '{}', kanalyric_auth_config_v1: '{}',
  });
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('fetch', async () => Response.json({ kanji: '花', on_readings: ['カ'], kun_readings: [] }));
  const pending = cacheReadingChars(new Set(['花']), new AbortController().signal, () => {});
  await clearCache('dictionary');
  await pending;
  expect(cachedReadings('花')).toBeUndefined();
  expect(setItem).not.toHaveBeenCalled();
  expect(removeItem).toHaveBeenCalledWith('kanalyric_kanji_v1:雨');
  expect(removeItem).not.toHaveBeenCalledWith('kanalyric_auth_config_v1');
});

it('formats storage units and falls back to mint for malformed themes', () => {
  expect([0, 1024, 1572864].map(formatSize)).toEqual(['0 B', '1.0 KB', '1.5 MB']);
  vi.stubGlobal('localStorage', { getItem: () => '{"accent":"red","background":"#000000"}' });
  expect(loadTheme()).toEqual(palettes[0]);
});
