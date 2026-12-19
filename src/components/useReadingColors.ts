import { useEffect, useState } from 'react';
import type { LyricLineData } from '../types/models';
import { cachedReadings, collectReadingChars, lookupKanji, type Readings } from '../services/kanjiDictionary';
import { colorTokens } from '../utils/readingColors';

export function useReadingColors(lines: LyricLineData[], enabled: boolean) {
  const [state, setState] = useState<{
    lines: LyricLineData[];
    colors: ReturnType<typeof colorTokens>;
    missing: number;
    loading: boolean;
  }>();

  useEffect(() => {
    if (!enabled) return;
    const chars = collectReadingChars(lines);
    const dict = new Map<string, Readings>();
    let generation = 0;
    async function load() {
      const run = ++generation;
      const queue: string[] = [];
      for (const char of chars) {
        const entry = cachedReadings(char);
        if (entry) dict.set(char, entry);
        else queue.push(char);
      }
      function publish(loading: boolean) {
        setState({ lines, colors: colorTokens(lines, dict), missing: chars.size - dict.size, loading });
      }
      publish(queue.length > 0 && navigator.onLine);
      let failures = 0;
      while (queue.length && navigator.onLine && failures < 6) {
        const batch = queue.splice(0, 3);
        const entries = await Promise.all(batch.map(lookupKanji));
        if (run !== generation) return;
        entries.forEach((entry, i) => {
          if (entry) dict.set(batch[i], entry);
        });
        failures = entries.some(Boolean) ? 0 : failures + batch.length;
        publish(queue.length > 0 && navigator.onLine && failures < 6);
      }
    }
    void load();
    window.addEventListener('online', load);
    return () => {
      generation++;
      window.removeEventListener('online', load);
    };
  }, [lines, enabled]);

  return enabled && state?.lines === lines ? state : undefined;
}
