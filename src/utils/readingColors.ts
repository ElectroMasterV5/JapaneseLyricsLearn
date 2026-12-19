import type { Readings } from '../services/kanjiDictionary';
import type { LyricLineData } from '../types/models';
import { toHiragana } from './japanese';

type Part = { text: string; kind: 'on' | 'kun' | 'special' };

// Only mark known whole-word exceptions. A failed lookup isn't a special reading.
const special = new Set(['永遠:とわ', '大人:おとな', '今日:きょう', '明日:あした', '昨日:きのう']);

export function matchReading(surface: string, reading: string, dict: Map<string, Readings>) {
  const kana = toHiragana(reading);
  if (special.has(surface + ':' + kana)) return [{ text: reading, kind: 'special' }] as Part[];
  // Keep one path per kana offset. null means multiple interpretations reached it.
  let paths = new Map<number, Part[] | null>([[0, []]]);
  for (const char of surface) {
    const entry = dict.get(char);
    if (!entry) return;
    const next = new Map<number, Part[] | null>();
    for (const [start, path] of paths) {
      for (const kind of ['on', 'kun'] as const) {
        for (const stem of entry[kind]) {
          if (!kana.startsWith(stem, start)) continue;
          const end = start + stem.length;
          next.set(end, !path || next.has(end) ? null :
            [...path, { text: reading.slice(start, end), kind }]);
        }
      }
    }
    paths = next;
  }
  return paths.get(kana.length) ?? undefined;
}

export function colorTokens(lines: LyricLineData[], dict: Map<string, Readings>) {
  const result = new Map<string, Part[]>();
  for (const { tokens, isMeta } of lines) {
    if (isMeta) continue;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (!token.isKanji || !token.reading) continue;
      // QQ Music can split a single irregular word across two ruby elements.
      const next = tokens[i + 1];
      if (next?.isKanji && next.reading && special.has(token.surface + next.surface + ':' +
          toHiragana(token.reading + next.reading))) {
        result.set(token.id, [{ text: token.reading, kind: 'special' }]);
        result.set(next.id, [{ text: next.reading, kind: 'special' }]);
        i++;
        continue;
      }
      const parts = matchReading(token.surface, token.reading, dict);
      if (parts) result.set(token.id, parts);
    }
  }
  return result;
}
