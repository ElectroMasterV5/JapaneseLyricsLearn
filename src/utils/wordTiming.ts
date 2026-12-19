import type { LyricLineData, WordCue } from '../types/models';
import { normalizeToShinjitai } from './furiganaEngine';
import { decodeHtmlEntities } from './lyricParser';

const clean = (s: string) => normalizeToShinjitai(s.normalize('NFKC')).toLowerCase().replace(/[\p{P}\p{Z}\s]/gu, '');

interface TimedWord {
  text: string;
  startMs: number;
  endMs: number;
}

// NetEase YRC timestamps are absolute, including after a rest within a line.
export function parseYrc(raw: string): TimedWord[] {
  const words: TimedWord[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!/^\[\d+,\d+\]/.test(line)) continue;
    const marks = [...line.matchAll(/\((\d+),(\d+),\d+\)/g)];
    for (const [i, mark] of marks.entries()) {
      const text = clean(decodeHtmlEntities(line.slice(mark.index + mark[0].length, marks[i + 1]?.index)));
      const startMs = Number(mark[1]);
      const endMs = startMs + Number(mark[2]);
      if (text && endMs > startMs && endMs < 86400000) words.push({ text, startMs, endMs });
    }
  }
  return words;
}

// Keep the original text and token IDs, including custom readings. The two lyric
// sources may disagree about punctuation, line breaks and repeated choruses.
export function alignWordTiming(lines: LyricLineData[], raw: string): LyricLineData[] {
  const words = parseYrc(raw);
  if (!words.length) return lines;
  let cursor = 0;
  return lines.map(line => {
    if (line.isMeta) return line;
    const chars = Array.from(line.tokens.map(t => t.surface).join(''));
    const offsets = [0];
    let text = '';
    for (const c of chars) {
      text += clean(c);
      offsets.push(text.length);
    }
    if (!text) return line;
    let best: WordCue[] | undefined;
    let distance = 1801;
    let next = cursor;
    for (let i = cursor; i < words.length; i++) {
      const delta = Math.abs(words[i].startMs - line.timeMs);
      if (delta >= distance || !text.startsWith(words[i].text)) continue;
      const cues: WordCue[] = [];
      let pos = 0;
      let char = 0;
      for (let j = i; j < words.length && pos < text.length; j++) {
        const { text: part, startMs, endMs } = words[j];
        const previous = cues.at(-1);
        if (!text.startsWith(part, pos)) break;
        if (previous) {
          if (startMs <= previous.startMs || startMs - previous.endMs > 5000) break;
          previous.endMs = Math.min(previous.endMs, startMs);
        }
        pos += part.length;
        while (char < chars.length && offsets[char + 1] <= pos) char++;
        if (offsets[char] !== pos) break;
        cues.push({ startMs, endMs, endChar: char });
        if (pos === text.length && (cues.length > 1 || chars.length === 1)) {
          best = cues;
          distance = delta;
          next = j + 1;
        }
      }
    }
    if (!best) return line;
    cursor = next;
    return { ...line, wordCues: best };
  });
}

// A kanji such as 夢 (ゆめ) occupies two morae. Small kana join the
// preceding mora. Whitespace and punctuation leave time for a breath.
function estimatedCues(line: LyricLineData, nextMs: number) {
  const units: { weight: number; pause: boolean }[] = [];
  for (const token of line.tokens) {
    const chars = Array.from(token.surface);
    const reading = token.reading || token.surface;
    const morae = Array.from(reading.replace(/[ゃゅょぁぃぅぇぉャュョァィゥェォ]/g, '')).length;
    for (const char of chars) {
      const pause = /[\s\p{P}]/u.test(char);
      const weight = token.isKanji ? Math.max(1, morae / chars.length)
        : pause ? 0.75 : /[ゃゅょぁぃぅぇぉャュョァィゥェォ]/.test(char) ? 0.2
        : /[a-zA-Z]/.test(char) ? 0.4 : 1;
      units.push({ weight, pause });
    }
  }
  const total = units.reduce((n, u) => n + u.weight, 0);
  const span = Math.min(nextMs - line.timeMs, Math.max(1800, total * 520));
  const scale = span / Math.max(total, 0.1);
  let startMs = line.timeMs;
  return units.map(({ weight, pause }, i) => {
    const endMs = startMs + weight * scale;
    const cue = { startMs, endMs: pause ? startMs : endMs, endChar: i + 1 };
    startMs = endMs;
    return cue;
  });
}

export function prepareKaraoke(lines: LyricLineData[]) {
  let lastStart = -1;
  const timed = lines.map((line, i) => {
    const start = line.wordCues?.[0]?.startMs;
    if (start == null || start <= lastStart || start >= (lines[i + 1]?.timeMs ?? Infinity)) {
      lastStart = line.timeMs;
      return line;
    }
    lastStart = start;
    const tag = [Math.floor(start / 60000), Math.floor(start / 1000) % 60]
      .map(n => String(n).padStart(2, '0')).join(':');
    return { ...line, timeMs: start, timeTag: tag };
  });
  return timed.map((line, i) => ({
    ...line,
    sweep: line.wordCues ?? estimatedCues(line, timed[i + 1]?.timeMs ?? line.timeMs + 8000),
  }));
}

export function cueProgress(cues: WordCue[], currentMs: number) {
  const length = cues.at(-1)?.endChar;
  if (!length) return 0;
  let done = 0;
  for (const cue of cues) {
    if (currentMs < cue.startMs) break;
    if (currentMs < cue.endMs) {
      const part = (currentMs - cue.startMs) / (cue.endMs - cue.startMs);
      return (done + part * (cue.endChar - done)) / length;
    }
    done = cue.endChar;
  }
  return done / length;
}
