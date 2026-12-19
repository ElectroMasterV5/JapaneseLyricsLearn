import type { FuriganaToken, ReadingSource } from '../types/models';

const KANJI_CHAR_RE = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff\u3005\u3007\u30f5\u30f6]/;
const HIRAGANA_RE = /[\u3041-\u3096]/;
const KATAKANA_RE = /[\u30a1-\u30fa]/;

export function isKanjiChar(ch: string): boolean {
  return KANJI_CHAR_RE.test(ch);
}

export function containsKanji(str: string): boolean {
  return KANJI_CHAR_RE.test(str);
}

export function containsJapaneseKana(str: string): boolean {
  return HIRAGANA_RE.test(str) || KATAKANA_RE.test(str);
}

/** Convert Katakana characters in string to Hiragana */
export function toHiragana(input: string): string {
  if (!input) return '';
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCharCode(code - 0x60);
    } else if (code === 0x30fd) {
      out += '\u309d';
    } else if (code === 0x30fe) {
      out += '\u309e';
    } else {
      out += input[i];
    }
  }
  return out;
}

const DIGRAPH_ROMAJI: Record<string, string> = {
  きゃ: 'kya', きゅ: 'kyu', きょ: 'kyo',
  しゃ: 'sha', しゅ: 'shu', しょ: 'sho',
  ちゃ: 'cha', ちゅ: 'chu', ちょ: 'cho',
  にゃ: 'nya', にゅ: 'nyu', にょ: 'nyo',
  ひゃ: 'hya', ひゅ: 'hyu', ひょ: 'hyo',
  みゃ: 'mya', みゅ: 'myu', みょ: 'myo',
  りゃ: 'rya', りゅ: 'ryu', りょ: 'ryo',
  ぎゃ: 'gya', ぎゅ: 'gyu', ぎょ: 'gyo',
  じゃ: 'ja', じゅ: 'ju', じょ: 'jo',
  ぢゃ: 'ja', ぢゅ: 'ju', ぢょ: 'jo',
  びゃ: 'bya', びゅ: 'byu', びょ: 'byo',
  ぴゃ: 'pya', ぴゅ: 'pyu', ぴょ: 'pyo',
  ふぁ: 'fa', ふぃ: 'fi', ふぇ: 'fe', ふぉ: 'fo', ふゅ: 'fyu',
  てぃ: 'ti', てゅ: 'tyu', でぃ: 'di', でゅ: 'dyu',
  とぅ: 'tu', どぅ: 'du',
  うぃ: 'wi', うぇ: 'we', うぉ: 'wo',
  ヴぁ: 'va', ヴぃ: 'vi', ヴぇ: 've', ヴぉ: 'vo', ヴゅ: 'vyu',
  ゔぁ: 'va', ゔぃ: 'vi', ゔぇ: 've', ゔぉ: 'vo', ゔゅ: 'vyu',
  しぇ: 'she', じぇ: 'je', ちぇ: 'che', つぁ: 'tsa', つぃ: 'tsi', つぇ: 'tse', つぉ: 'tso',
};

const MONOGRAPH_ROMAJI: Record<string, string> = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo',
  ゃ: 'ya', ゅ: 'yu', ょ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
  わ: 'wa', ゐ: 'wi', ゑ: 'we', を: 'o', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
  ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
  ゔ: 'vu', ヴ: 'vu',
  ー: '-', '・': ' ', '　': ' ',
};

/** Convert a Kana/Romaji mixed string into clean Hepburn Romaji */
export function kanaToRomaji(text: string): string {
  if (!text) return '';
  const hira = toHiragana(text);
  let result = '';
  let i = 0;

  while (i < hira.length) {
    const ch = hira[i];

    // Sokuon (small tsu っ) -> double next consonant
    if (ch === 'っ') {
      const nextTwo = hira.slice(i + 1, i + 3);
      const nextRom = DIGRAPH_ROMAJI[nextTwo] || MONOGRAPH_ROMAJI[hira[i + 1] || ''];
      if (nextRom && /^[bcdfghjklmnpqrstvwxyz]/i.test(nextRom)) {
        result += nextRom.startsWith('ch') ? 't' : nextRom[0];
      }
      i += 1;
      continue;
    }

    const two = hira.slice(i, i + 2);
    if (two.length === 2 && DIGRAPH_ROMAJI[two]) {
      result += DIGRAPH_ROMAJI[two];
      i += 2;
      continue;
    }

    if (ch === 'ー') {
      // Repeat previous vowel or omit cleanly
      const lastChar = result[result.length - 1];
      if (lastChar && 'aeiou'.includes(lastChar)) {
        result += lastChar;
      }
      i += 1;
      continue;
    }

    if (MONOGRAPH_ROMAJI[ch] !== undefined) {
      let rom = MONOGRAPH_ROMAJI[ch];
      // Disambiguate ん before vowel or y
      if (ch === 'ん' && i + 1 < hira.length) {
        const nextRom =
          DIGRAPH_ROMAJI[hira.slice(i + 1, i + 3)] ||
          MONOGRAPH_ROMAJI[hira[i + 1]] ||
          '';
        if (/^[aiueoy]/.test(nextRom)) {
          rom = "n'";
        }
      }
      result += rom;
      i += 1;
      continue;
    }

    result += ch;
    i += 1;
  }

  return result.replace(/\s+/g, ' ').trim();
}

const ROMAJI_TO_HIRA_TABLE: [string, string][] = [
  ['kya', 'きゃ'], ['kyu', 'きゅ'], ['kyo', 'きょ'],
  ['sha', 'しゃ'], ['shu', 'しゅ'], ['sho', 'しょ'], ['sya', 'しゃ'], ['syu', 'しゅ'], ['syo', 'しょ'],
  ['cha', 'ちゃ'], ['chu', 'ちゅ'], ['cho', 'ちょ'], ['tya', 'ちゃ'], ['tyu', 'ちゅ'], ['tyo', 'ちょ'],
  ['nya', 'にゃ'], ['nyu', 'にゅ'], ['nyo', 'にょ'],
  ['hya', 'ひゃ'], ['hyu', 'ひゅ'], ['hyo', 'ひょ'],
  ['mya', 'みゃ'], ['myu', 'みゅ'], ['myo', 'みょ'],
  ['rya', 'りゃ'], ['ryu', 'りゅ'], ['ryo', 'りょ'],
  ['gya', 'ぎゃ'], ['gyu', 'ぎゅ'], ['gyo', 'ぎょ'],
  ['ja', 'じゃ'], ['ju', 'じゅ'], ['jo', 'じょ'], ['jya', 'じゃ'], ['jyu', 'じゅ'], ['jyo', 'じょ'],
  ['bya', 'びゃ'], ['byu', 'びゅ'], ['byo', 'びょ'],
  ['pya', 'ぴゃ'], ['pyu', 'ぴゅ'], ['pyo', 'ぴょ'],
  ['shi', 'し'], ['chi', 'ち'], ['tsu', 'つ'], ['fu', 'ふ'],
  ['ka', 'か'], ['ki', 'き'], ['ku', 'く'], ['ke', 'け'], ['ko', 'こ'],
  ['sa', 'さ'], ['si', 'し'], ['su', 'す'], ['se', 'せ'], ['so', 'そ'],
  ['ta', 'た'], ['ti', 'ち'], ['tu', 'つ'], ['te', 'て'], ['to', 'と'],
  ['na', 'な'], ['ni', 'に'], ['nu', 'ぬ'], ['ne', 'ね'], ['no', 'の'],
  ['ha', 'は'], ['hi', 'ひ'], ['hu', 'ふ'], ['he', 'へ'], ['ho', 'ほ'],
  ['ma', 'ま'], ['mi', 'み'], ['mu', 'む'], ['me', 'め'], ['mo', 'も'],
  ['ya', 'や'], ['yu', 'ゆ'], ['yo', 'よ'],
  ['ra', 'ら'], ['ri', 'り'], ['ru', 'る'], ['re', 'れ'], ['ro', 'ろ'],
  ['wa', 'わ'], ['wo', 'を'], ['nn', 'ん'], ["n'", 'ん'],
  ['ga', 'が'], ['gi', 'ぎ'], ['gu', 'ぐ'], ['ge', 'げ'], ['go', 'ご'],
  ['za', 'ざ'], ['ji', 'じ'], ['zi', 'じ'], ['zu', 'ず'], ['ze', 'ぜ'], ['zo', 'ぞ'],
  ['da', 'だ'], ['di', 'ぢ'], ['du', 'づ'], ['de', 'で'], ['do', 'ど'],
  ['ba', 'ば'], ['bi', 'び'], ['bu', 'ぶ'], ['be', 'べ'], ['bo', 'ぼ'],
  ['pa', 'ぱ'], ['pi', 'ぴ'], ['pu', 'ぷ'], ['pe', 'ぺ'], ['po', 'ぽ'],
  ['fa', 'ふぁ'], ['fi', 'ふぃ'], ['fe', 'ふぇ'], ['fo', 'ふぉ'],
  ['a', 'あ'], ['i', 'い'], ['u', 'う'], ['e', 'え'], ['o', 'お'],
];

/** Convert Romaji or Katakana input into Hiragana (handy when user edits ateji without Japanese IME) */
export function normalizeReadingInput(input: string): string {
  const s = toHiragana(input.trim().toLowerCase());
  if (!/[a-z]/.test(s)) return s;

  let out = '';
  let i = 0;
  while (i < s.length) {
    // Double consonant -> っ (except 'nn')
    if (
      i + 1 < s.length &&
      s[i] === s[i + 1] &&
      /[bcdfghjklmpqrstvwxyz]/.test(s[i]) &&
      s[i] !== 'n'
    ) {
      out += 'っ';
      i += 1;
      continue;
    }

    let matched = false;
    for (const [rom, hira] of ROMAJI_TO_HIRA_TABLE) {
      if (s.startsWith(rom, i)) {
        out += hira;
        i += rom.length;
        matched = true;
        break;
      }
    }
    if (matched) continue;

    // Single 'n' before non-vowel or end of string -> ん
    if (s[i] === 'n' && (i + 1 >= s.length || !/[aiueoy]/.test(s[i + 1]))) {
      out += 'ん';
      i += 1;
      continue;
    }

    out += s[i];
    i += 1;
  }
  return out;
}

/** Build readable spaced line-level Romaji from resolved FuriganaTokens */
export function buildLineRomaji(tokens: FuriganaToken[]): string {
  const parts: string[] = [];
  for (const tk of tokens) {
    const raw = tk.surface;
    if (!raw.trim()) {
      parts.push(' ');
      continue;
    }
    if (tk.isKanji) {
      if (tk.reading) {
        parts.push(kanaToRomaji(tk.reading));
      } else {
        // Unannotated CJK (e.g. Chinese title credits) - keep as-is
        parts.push(raw);
      }
    } else if (containsJapaneseKana(raw)) {
      // Convert particle は -> wa when standalone particle? Keep standard phonetic or particle-friendly:
      parts.push(kanaToRomaji(raw));
    } else {
      parts.push(raw);
    }
  }

  return parts
    .join(' ')
    .replace(/\s+([,.;:!?，。！？、）」』】》])/g, '$1')
    .replace(/([（「『【《])\s+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

interface RawSegment {
  surface: string;
  reading?: string;
  isKanji: boolean;
}

/**
 * Splits a single morphological token (surface + hiragana reading) into fine-grained
 * kanji + okurigana segments so furigana sits ONLY above the kanji characters.
 * Example:
 *   surface="繋がれ", reading="つながれ" -> [{surface:"繋", reading:"つな", isKanji:true}, {surface:"がれ", isKanji:false}]
 *   surface="取り戻す", reading="とりもどす" -> 取(と) + り + 戻(もど) + す
 */
export function splitKanjiAndOkurigana(surface: string, rawReading?: string): RawSegment[] {
  if (!surface) return [];
  if (!containsKanji(surface)) {
    return [{ surface, isKanji: false }];
  }

  const reading = rawReading ? toHiragana(rawReading) : '';
  if (!reading || reading === surface) {
    return [{ surface, isKanji: true }];
  }

  // Decompose surface into alternating blocks of kanji vs non-kanji
  const blocks: { text: string; isKanji: boolean }[] = [];
  for (const ch of surface) {
    const k = isKanjiChar(ch);
    const last = blocks[blocks.length - 1];
    if (last && last.isKanji === k) {
      last.text += ch;
    } else {
      blocks.push({ text: ch, isKanji: k });
    }
  }

  // Pure kanji block
  if (blocks.length === 1 && blocks[0].isKanji) {
    return [{ surface, reading, isKanji: true }];
  }

  // Build regex over blocks to align kana literals against `reading`
  // Each kanji block matches (.+), each kana block matches its hiragana literal
  let regexStr = '^';
  for (const b of blocks) {
    if (b.isKanji) {
      regexStr += '(.+)';
    } else {
      const escaped = toHiragana(b.text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      regexStr += `(${escaped})`;
    }
  }
  regexStr += '$';

  try {
    const re = new RegExp(regexStr);
    const m = reading.match(re);
    if (m) {
      const out: RawSegment[] = [];
      for (let idx = 0; idx < blocks.length; idx++) {
        const b = blocks[idx];
        const captured = m[idx + 1];
        if (b.isKanji) {
          out.push({ surface: b.text, reading: captured, isKanji: true });
        } else {
          out.push({ surface: b.text, isKanji: false });
        }
      }
      return out;
    }
  } catch {
    // Fallback below
  }

  // Fallback: strip matching prefix/suffix okurigana manually
  let sStart = 0;
  let sEnd = surface.length;
  let rStart = 0;
  let rEnd = reading.length;
  const hiraSurface = toHiragana(surface);

  while (sStart < sEnd && !isKanjiChar(surface[sStart]) && hiraSurface[sStart] === reading[rStart]) {
    sStart++;
    rStart++;
  }
  while (sEnd > sStart && !isKanjiChar(surface[sEnd - 1]) && hiraSurface[sEnd - 1] === reading[rEnd - 1]) {
    sEnd--;
    rEnd--;
  }

  const out: RawSegment[] = [];
  if (sStart > 0) {
    out.push({ surface: surface.slice(0, sStart), isKanji: false });
  }
  if (sStart < sEnd) {
    out.push({
      surface: surface.slice(sStart, sEnd),
      reading: reading.slice(rStart, rEnd) || reading,
      isKanji: true,
    });
  }
  if (sEnd < surface.length) {
    out.push({ surface: surface.slice(sEnd), isKanji: false });
  }
  return out;
}

export function createFuriganaTokens(
  lineIndex: number,
  segments: { surface: string; reading?: string; isKanji: boolean; source: ReadingSource }[],
  customReadings?: Record<string, string>
): FuriganaToken[] {
  return segments.map((seg, idx) => {
    const id = `L${lineIndex}_T${idx}`;
    const custom =
      customReadings?.[id] ??
      (seg.isKanji ? customReadings?.[`word:${seg.surface}`] : undefined);

    const effectiveReading = custom !== undefined ? custom : seg.reading;
    return {
      id,
      surface: seg.surface,
      reading: effectiveReading || undefined,
      defaultReading: seg.reading || undefined,
      isKanji: seg.isKanji,
      source: custom !== undefined ? 'custom' : seg.source,
    };
  });
}
