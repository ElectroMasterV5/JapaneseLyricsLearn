import { afterEach, expect, it, vi } from 'vitest';
import { cacheReadingChars, collectReadingChars, lookupKanji } from '../services/kanjiDictionary';
import { colorTokens, matchReading } from '../utils/readingColors';
import { createFuriganaTokens } from '../utils/japanese';

afterEach(() => vi.unstubAllGlobals());

function mockDictionary() {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key),
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  vi.stubGlobal('navigator', { onLine: true });
  const fetch = vi.fn(async (url: string) => Response.json({
    kanji: decodeURIComponent(url.split('/').pop()!), on_readings: ['セイ'], kun_readings: [],
  }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

it('automatically drains new songs across restarts and merges overlapping playlist jobs', async () => {
  const fetch = mockDictionary();
  const song = (surface: string) => [{
    rawText: surface, timeMs: 0, index: 0, timeTag: '', romaji: '',
    tokens: createFuriganaTokens(0, [{ surface, reading: 'せい', isKanji: true, source: 'qq-kana' }]),
  }];
  vi.stubGlobal('navigator', { onLine: false });
  const first = await import('../services/readingQueue');
  first.enqueueReadings(song('朝夕'));
  expect(fetch).not.toHaveBeenCalled();
  vi.resetModules();
  const fresh = await import('../services/readingQueue');
  vi.stubGlobal('navigator', { onLine: true });
  fresh.resumeReadings();
  fresh.enqueueReadings(song('夕夜'));
  await vi.waitFor(() => expect(localStorage.getItem('kanalyric_pending_kanji_v1')).toBe(''));
  expect(fetch).toHaveBeenCalledTimes(3);
  fresh.enqueueReadings(song('朝夜'));
  await vi.waitFor(() => expect(localStorage.getItem('kanalyric_pending_kanji_v1')).toBe(''));
  expect(fetch).toHaveBeenCalledTimes(3);
});

it('deduplicates songs, skips metadata and resumes only missing characters after stopping', async () => {
  const fetch = mockDictionary();
  function line(surface: string) {
    const tokens = createFuriganaTokens(0, [{ surface, reading: 'せい', isKanji: true, source: 'qq-kana' }]);
    return { tokens, rawText: surface, timeMs: 0, index: 0, timeTag: '', romaji: '' };
  }
  const chars = collectReadingChars([line('星月'), { ...line('曲'), isMeta: true }]);
  collectReadingChars([line('月火水')], chars);
  expect([...chars]).toEqual(['星', '月', '火', '水']);
  const job = new AbortController();
  const partial = await cacheReadingChars(chars, job.signal, p => {
    if (p.saved === 3) job.abort();
  });
  expect(partial.saved).toBe(3);
  expect(fetch).toHaveBeenCalledTimes(3);
  const signal = new AbortController().signal;
  vi.stubGlobal('navigator', { onLine: false });
  expect((await cacheReadingChars(chars, signal, vi.fn())).saved).toBe(3);
  expect(fetch).toHaveBeenCalledTimes(3);
  vi.stubGlobal('navigator', { onLine: true });
  expect((await cacheReadingChars(chars, signal, vi.fn())).saved).toBe(4);
  await cacheReadingChars(chars, signal, vi.fn());
  expect(fetch).toHaveBeenCalledTimes(4);
});

it('does not report memory-only results as available offline', async () => {
  const fetch = mockDictionary();
  const chars = new Set(['光']);
  const signal = new AbortController().signal;
  const write = localStorage.setItem;
  localStorage.setItem = () => { throw new Error('quota'); };
  expect(await cacheReadingChars(chars, signal, vi.fn())).toMatchObject({ saved: 0, storageFailed: true });
  localStorage.setItem = write;
  expect((await cacheReadingChars(chars, signal, vi.fn())).saved).toBe(1);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('shares requests and restores normalized readings offline after reload', async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key),
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  vi.stubGlobal('navigator', { onLine: true });
  const fetch = vi.fn().mockResolvedValue(Response.json({
    kanji: '生', on_readings: ['セイ', 'ショウ'], kun_readings: ['い.きる', 'い.かす', 'なま-'],
  }));
  vi.stubGlobal('fetch', fetch);
  const [first, second] = await Promise.all([lookupKanji('生'), lookupKanji('生')]);
  expect(first).toEqual({ on: ['せい', 'しょう'], kun: ['い', 'なま'] });
  expect(second).toEqual(first);
  expect(fetch.mock.calls[0][0]).toBe('https://kanjiapi.dev/v1/kanji/%E7%94%9F');
  vi.resetModules();
  vi.stubGlobal('navigator', { onLine: false });
  const fresh = await import('../services/kanjiDictionary');
  expect(await fresh.lookupKanji('生')).toEqual(first);
  expect(await fresh.lookupKanji('山')).toBeUndefined();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('retries failed requests and ignores mismatched data', async () => {
  vi.stubGlobal('navigator', { onLine: true });
  const fetch = vi.fn().mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ kanji: '生', on_readings: [], kun_readings: [] }))
    .mockResolvedValueOnce(Response.json({ kanji: '山', on_readings: ['サン'], kun_readings: ['やま'] }));
  vi.stubGlobal('fetch', fetch);
  expect(await lookupKanji('山')).toBeUndefined();
  expect(await lookupKanji('山')).toBeUndefined();
  expect(await lookupKanji('山')).toEqual({ on: ['さん'], kun: ['やま'] });
});

it('colors unique mixed compounds and leaves ambiguous or missing readings neutral', () => {
  const dict = new Map([
    ['場', { on: ['じょう'], kun: ['ば'] }],
    ['所', { on: ['しょ'], kun: ['ところ'] }],
    ['愛', { on: ['あい'], kun: ['あい'] }],
  ]);
  expect(matchReading('場所', 'ばしょ', dict)).toEqual([
    { text: 'ば', kind: 'kun' }, { text: 'しょ', kind: 'on' },
  ]);
  expect(matchReading('愛', 'あい', dict)).toBeUndefined();
  expect(matchReading('場所', 'ばどころ', dict)).toBeUndefined();
  expect(matchReading('心', 'こころ', dict)).toBeUndefined();
});

it('uses the current reading after editing a split QQ special reading', () => {
  const tokens = createFuriganaTokens(0, [
    { surface: '永', reading: 'と', isKanji: true, source: 'qq-kana' },
    { surface: '遠', reading: 'わ', isKanji: true, source: 'qq-kana' },
  ]);
  const lines = [{ tokens, rawText: '永遠', timeMs: 0, index: 0, timeTag: '', romaji: '' }];
  const dict = new Map([['永', { on: ['えい'], kun: [] }]]);
  expect(colorTokens(lines, dict).get(tokens[1].id)?.[0].kind).toBe('special');
  tokens[0].reading = 'えい';
  expect(colorTokens(lines, dict).get(tokens[0].id)?.[0].kind).toBe('on');
  expect(colorTokens(lines, dict).has(tokens[1].id)).toBe(false);
});
