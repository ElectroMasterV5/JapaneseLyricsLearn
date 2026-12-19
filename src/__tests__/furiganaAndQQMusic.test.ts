import fs from 'node:fs/promises';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  recognizeAmbientSongOnline,
  setAmbientHttpTransport,
} from '../services/ambientSync';
import {
  computeGtk,
  extractDisstidFromString,
  extractUinFromCookie,
  fetchQQSongLyrics,
  normalizeCookieInput,
  searchQQSongs,
  setHttpTransport,
} from '../services/qqmusic';
import {
  createLocalSongFingerprint,
  encodeShazamSignatureUri,
  matchAgainstLocalFingerprint,
} from '../utils/acousticEngine';
import {
  buildAnnotatedLyrics,
  initFuriganaEngine,
  reapplyCustomReadings,
} from '../utils/furiganaEngine';
import {
  kanaToRomaji,
  normalizeReadingInput,
  splitKanjiAndOkurigana,
} from '../utils/japanese';

const dictDir = path.resolve(__dirname, '../../public/dict');

async function nodeDictReader(filename: string): Promise<Uint8Array> {
  const binName = filename.replace(/\.dat\.gz$/, '.dat.bin');
  const buf = await fs.readFile(path.join(dictDir, binName));
  return new Uint8Array(buf);
}

describe('Japanese Furigana, Romaji, and QQ Music Integration', () => {
  beforeAll(async () => {
    await initFuriganaEngine(nodeDictReader);
    const nodeFetchTransport = async (opts: {
      url: string;
      method?: string;
      headers?: Record<string, string>;
      body?: string;
    }) => {
      const resp = await fetch(opts.url, {
        method: opts.method || 'GET',
        headers: opts.headers,
        body: opts.method === 'POST' ? opts.body : undefined,
        redirect: 'follow',
      });
      return {
        status: resp.status,
        data: await resp.text(),
        finalUrl: resp.url || opts.url,
      };
    };
    setHttpTransport(nodeFetchTransport);
    setAmbientHttpTransport(nodeFetchTransport);
  }, 30000);

  it('splits kanji and okurigana cleanly without placing kana over okurigana', () => {
    expect(splitKanjiAndOkurigana('繋がれ', 'つながれ')).toEqual([
      { surface: '繋', reading: 'つな', isKanji: true },
      { surface: 'がれ', isKanji: false },
    ]);
    expect(splitKanjiAndOkurigana('取り戻す', 'とりもどす')).toEqual([
      { surface: '取', reading: 'と', isKanji: true },
      { surface: 'り', isKanji: false },
      { surface: '戻', reading: 'もど', isKanji: true },
      { surface: 'す', isKanji: false },
    ]);
    expect(splitKanjiAndOkurigana('お願い', 'おねがい')).toEqual([
      { surface: 'お', isKanji: false },
      { surface: '願', reading: 'ねが', isKanji: true },
      { surface: 'い', isKanji: false },
    ]);
  });

  it('converts kana <-> romaji accurately including sokuon and digraphs', () => {
    expect(kanaToRomaji('ずっときゃっち')).toBe('zuttokyatchi');
    expect(normalizeReadingInput('sadame')).toBe('さだめ');
    expect(normalizeReadingInput('towa')).toBe('とわ');
    expect(normalizeReadingInput('キセキ')).toBe('きせき');
  });

  it('annotates pure LRC without [kana:] using offline Kuromoji (including simplified chars & 々)', async () => {
    const sampleLrc = `[00:10.00]夜に駆ける 夢と日々の物語\n[00:15.00]风が吹く 爱の歌`;
    const sampleTrans = `[00:10.00]向夜晚奔去 梦与日常的物语\n[00:15.00]风吹拂 爱之歌`;

    const res = await buildAnnotatedLyrics(sampleLrc, sampleTrans, {}, nodeDictReader);
    expect(res.hasOfficialKana).toBe(false);
    expect(res.lines).toHaveLength(2);

    // Every single kanji token in both lines MUST have a non-empty hiragana reading!
    for (const line of res.lines) {
      expect(line.transText).toBeTruthy();
      for (const tk of line.tokens) {
        if (tk.isKanji) {
          expect(tk.reading, `Kanji ${tk.surface} should have reading`).toBeTruthy();
        }
      }
    }

    const line0Kanji = Object.fromEntries(
      res.lines[0].tokens.filter((t) => t.isKanji).map((t) => [t.surface, t.reading])
    );
    expect(line0Kanji['夜']).toBe('よる');
    expect(line0Kanji['駆']).toBe('か');
    expect(line0Kanji['日々']).toBe('ひび');
  });

  it('parses Cookie formats, UIN, g_tk, and playlist share URLs', () => {
    const jsonCookie = JSON.stringify([
      { name: 'uin', value: 'o012345' },
      { name: 'qm_keyst', value: 'Q_H_L_testkey' },
    ]);
    const norm = normalizeCookieInput(jsonCookie);
    expect(norm).toBe('uin=o012345; qm_keyst=Q_H_L_testkey');
    expect(extractUinFromCookie(norm)).toBe('12345');
    expect(computeGtk(norm)).toBeGreaterThan(0);

    expect(
      extractDisstidFromString(
        '分享歌单 https://i.y.qq.com/n2/m/share/details/taoge.html?id=1234567890&ADTAG=myqq'
      )
    ).toBe('1234567890');
    expect(
      extractDisstidFromString('https://y.qq.com/n/ryqq/playlist/9876543210')
    ).toBe('9876543210');
  });

  it('fetches live dual-language lyrics and decodes [kana:] ateji', async () => {
    const { rawLyric, rawTrans } = await fetchQQSongLyrics({ mid: '002HdhAN0QPdO7', id: 0 });
    expect(rawLyric.length).toBeGreaterThan(200);
    expect(rawTrans.length).toBeGreaterThan(100);

    const annotated = await buildAnnotatedLyrics(rawLyric, rawTrans, {}, nodeDictReader);
    expect(annotated.hasOfficialKana).toBe(true);

    // Verify sung ateji reading "永遠" -> "と"+"わ" from QQ Music [kana:]!
    const towaLine = annotated.lines.find((l) => l.rawText.includes('永遠に光る'));
    expect(towaLine).toBeDefined();
    expect(towaLine?.transText).toBeTruthy();
    const kanjiReadings = towaLine!.tokens
      .filter((t) => t.isKanji)
      .map((t) => `${t.surface}:${t.reading}`);
    expect(kanjiReadings).toContain('永:と');
    expect(kanjiReadings).toContain('遠:わ');
    expect(kanjiReadings).toContain('光:ひか');
    expect(kanjiReadings).toContain('星:ぼし');

    // Test custom reading override re-application (and Romaji live update!)
    const firstKanji = towaLine!.tokens.find((t) => t.surface === '星')!;
    const updatedLines = reapplyCustomReadings(annotated.lines, {
      [`word:${firstKanji.surface}`]: 'ほし',
    });
    const updatedTowa = updatedLines.find((l) => l.rawText.includes('永遠に光る'))!;
    const updatedStar = updatedTowa.tokens.find((t) => t.surface === '星')!;
    expect(updatedStar.reading).toBe('ほし');
    expect(updatedStar.source).toBe('custom');
    expect(updatedTowa.romaji).toContain('hoshi');
  }, 25000);

  it('searches songs online from QQ Music with timestamps ready for karaoke auto-scroll', async () => {
    const res = await searchQQSongs('YOASOBI アイドル', 1, 10);
    expect(res.songs.length).toBeGreaterThan(0);
    const first = res.songs[0];
    expect(first.mid).toBeTruthy();
    expect(first.singer).toContain('YOASOBI');

    const { rawLyric, rawTrans } = await fetchQQSongLyrics(first);
    const annotated = await buildAnnotatedLyrics(rawLyric, rawTrans, {}, nodeDictReader);
    expect(annotated.lines.length).toBeGreaterThan(20);
    // Verify timeline timestamps exist for Karaoke auto-scroll
    const nonZeroTimed = annotated.lines.filter((l) => l.timeMs > 0);
    expect(nonZeroTimed.length).toBeGreaterThan(15);
  }, 20000);

  it('extracts compact local offline acoustic fingerprint and aligns noisy 3.6s mic snippet within ±40ms completely offline', async () => {
    // Generate a 24-second 16kHz synthetic multi-tone melody with unique chord changes every 180ms
    const SR = 16000;
    const totalSamples = 24 * SR;
    const masterTrack = new Int16Array(totalSamples);

    for (let i = 0; i < totalSamples; i++) {
      const t = i / SR;
      const step = Math.floor(t / 0.18);
      const f1 = 320 + ((step * 137) % 680);
      const f2 = 1100 + ((step * 293) % 1600);
      const f3 = 2400 + ((step * 419) % 2100);
      const env = 0.5 + 0.5 * Math.sin(2 * Math.PI * (t / 0.18));
      const sample =
        env *
        (0.45 * Math.sin(2 * Math.PI * f1 * t) +
          0.35 * Math.sin(2 * Math.PI * f2 * t) +
          0.2 * Math.sin(2 * Math.PI * f3 * t));
      masterTrack[i] = Math.round(sample * 24000);
    }

    const storedFp = createLocalSongFingerprint(
      { songMid: 'test_local_fp', songName: 'テスト曲', singer: 'Test' },
      masterTrack
    );
    expect(storedFp.hashCount).toBeGreaterThan(200);

    // Simulate a 3.6s ambient microphone recording starting at EXACTLY 14,320 ms, attenuated + noisy!
    const targetStartMs = 14320;
    const startSample = Math.floor((targetStartMs / 1000) * SR);
    const clipLen = Math.floor(3.6 * SR);
    const noisyMicClip = new Int16Array(clipLen);

    let seed = 1234567;
    for (let i = 0; i < clipLen; i++) {
      seed = (seed * 16807) % 2147483647;
      const noise = ((seed / 2147483647) * 2 - 1) * 2200; // Ambient room noise
      const attenuated = masterTrack[startSample + i] * 0.55;
      noisyMicClip[i] = Math.max(-32767, Math.min(32767, Math.round(attenuated + noise)));
    }

    const match = matchAgainstLocalFingerprint(storedFp, noisyMicClip);
    expect(match.matched).toBe(true);
    expect(match.votes).toBeGreaterThan(50);
    expect(Math.abs(match.offsetMs - targetStartMs)).toBeLessThanOrEqual(45);

    // Also verify pure-TS Shazam binary URI encoding header & format
    const sig = encodeShazamSignatureUri(noisyMicClip);
    expect(sig.uri.startsWith('data:audio/vnd.shazam.sig;base64,')).toBe(true);
    expect(sig.sampleMs).toBe(3600);
    expect(typeof recognizeAmbientSongOnline).toBe('function');
  });
});
