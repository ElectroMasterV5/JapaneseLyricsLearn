export interface ParsedRawLrc {
  meta: Record<string, string>;
  kanaEntries: { count: number; reading: string }[];
  lines: {
    timeMs: number;
    timeTag: string;
    text: string;
    isMeta: boolean;
  }[];
}

const HTML_ENTITIES: Record<string, string> = {
  '&apos;': "'",
  '&quot;': '"',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&nbsp;': ' ',
};

export function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  return input
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      if (code === 13) return '';
      return String.fromCodePoint(code);
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&(apos|quot|amp|lt|gt|nbsp);/g, (m) => HTML_ENTITIES[m] ?? m);
}

/**
 * Parse QQ Music's `[kana:...]` tag where each entry is `<single-digit-count><kana-reading>`.
 * Example: `1ち1はら2みのり` -> [{count:1, reading:"ち"}, {count:1, reading:"はら"}, {count:2, reading:"みのり"}]
 * Empty reading (`1` followed immediately by next digit) means 1 CJK char without kana annotation.
 */
export function parseQQKanaTag(kanaContent: string): { count: number; reading: string }[] {
  const entries: { count: number; reading: string }[] = [];
  const re = /([1-9])([^\d]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(kanaContent)) !== null) {
    entries.push({
      count: Number(m[1]),
      reading: m[2].trim(),
    });
  }
  return entries;
}

const META_LINE_RE =
  /^(词|曲|编曲|作词|作曲|演唱|歌|制作人|混音|母带|OP|ED|Lyricist|Composer|Arranger)\s*[：:]/i;

export function parseLrcText(rawInput: string): ParsedRawLrc {
  const decoded = decodeHtmlEntities(rawInput).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = decoded.split('\n');

  const meta: Record<string, string> = {};
  let kanaEntries: { count: number; reading: string }[] = [];
  const lines: { timeMs: number; timeTag: string; text: string; isMeta: boolean }[] = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Check `[kana:...]` tag (can be very long)
    if (trimmed.startsWith('[kana:') && trimmed.endsWith(']')) {
      const content = trimmed.slice(6, -1);
      kanaEntries = parseQQKanaTag(content);
      continue;
    }

    // Check metadata tags like [ti:...], [ar:...], [al:...], [by:...], [offset:...]
    const metaMatch = trimmed.match(/^\[([a-zA-Z]+):([\s\S]*)\]$/);
    if (metaMatch && !/^\d+$/.test(metaMatch[1])) {
      meta[metaMatch[1].toLowerCase()] = metaMatch[2].trim();
      continue;
    }

    // Match one or more [mm:ss.xx] or [mm:ss:xx] timestamps
    const timeRe = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
    const timestamps: { timeMs: number; timeTag: string }[] = [];
    let lastIdx = 0;
    let tm: RegExpExecArray | null;

    while ((tm = timeRe.exec(trimmed)) !== null) {
      const min = Number(tm[1]);
      const sec = Number(tm[2]);
      const fracStr = tm[3] || '0';
      const ms =
        fracStr.length === 1
          ? Number(fracStr) * 100
          : fracStr.length === 2
          ? Number(fracStr) * 10
          : Number(fracStr.slice(0, 3));
      const totalMs = min * 60_000 + sec * 1000 + ms;
      const tag = `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
      timestamps.push({ timeMs: totalMs, timeTag: tag });
      lastIdx = timeRe.lastIndex;
    }

    if (timestamps.length > 0) {
      const text = trimmed.slice(lastIdx).trim();
      for (const ts of timestamps) {
        const isTitleFirstLine = lines.length === 0 && ts.timeMs < 3000 && text.includes(' - ');
        const isMeta = isTitleFirstLine || META_LINE_RE.test(text);
        lines.push({
          timeMs: ts.timeMs,
          timeTag: ts.timeTag,
          text,
          isMeta,
        });
      }
    } else if (!trimmed.startsWith('[')) {
      // Plain text lyric without LRC timestamps
      lines.push({
        timeMs: lines.length * 3000,
        timeTag: '',
        text: trimmed,
        isMeta: META_LINE_RE.test(trimmed),
      });
    }
  }

  return { meta, kanaEntries, lines };
}

/**
 * Align translation LRC lines to original LRC lines by timestamp (with tolerance <= 600ms)
 */
export function alignTranslations(
  origLines: { timeMs: number; timeTag: string; text: string; isMeta: boolean }[],
  rawTransText: string
): (string | undefined)[] {
  if (!rawTransText || !rawTransText.trim()) {
    return origLines.map(() => undefined);
  }

  const parsedTrans = parseLrcText(rawTransText);
  const transLines = parsedTrans.lines.filter(
    (l) => l.text && l.text !== '//' && l.text !== '///'
  );

  if (transLines.length === 0) {
    return origLines.map(() => undefined);
  }

  // Exact or near-timestamp match
  const exactMap = new Map<number, string>();
  for (const tl of transLines) {
    if (!exactMap.has(tl.timeMs)) {
      exactMap.set(tl.timeMs, tl.text);
    } else {
      const prev = exactMap.get(tl.timeMs)!;
      if (prev !== tl.text) exactMap.set(tl.timeMs, `${prev} / ${tl.text}`);
    }
  }

  return origLines.map((ol) => {
    if (!ol.text) return undefined;
    if (exactMap.has(ol.timeMs)) return exactMap.get(ol.timeMs);

    // Closest timestamp within 450ms
    let bestText: string | undefined;
    let bestDiff = 451;
    for (const tl of transLines) {
      const diff = Math.abs(tl.timeMs - ol.timeMs);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestText = tl.text;
      }
    }
    return bestText;
  });
}
