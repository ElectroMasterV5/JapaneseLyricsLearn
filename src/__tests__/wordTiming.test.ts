import { describe, expect, it } from 'vitest';
import type { LyricLineData } from '../types/models';
import { alignWordTiming, prepareKaraoke } from '../utils/wordTiming';
import { lyricPosition } from '../utils/karaoke';
import { reapplyCustomReadings } from '../utils/furiganaEngine';

function line(text: string, start = 1000): LyricLineData {
  return { index: 0, timeMs: start, timeTag: '00:01', rawText: text, romaji: '',
    tokens: [{ id: 't', surface: text, source: 'none', isKanji: false }] };
}

describe('KTV 歌词推进', () => {
  it('按逐字时间处理短音、长音、停顿和回拖，唱完不等下一句', () => {
    const words = '[900,3000](900,100,0)あ(1000,1800,0)い(3700,200,0)う';
    const rows = prepareKaraoke(alignWordTiming([line('あいう'), line('次', 13000)], words));
    const progress = (ms: number) => lyricPosition(rows, ms, 20000).lineProgress;
    expect(lyricPosition(rows, 899, 20000).activeVisiblePos).toBe(-1);
    expect(progress(950)).toBeCloseTo(1/6);
    expect(progress(1900)).toBeCloseTo(0.5);
    expect(progress(2800)).toBeCloseTo(2/3);
    expect(progress(3600)).toBeCloseTo(2/3);
    expect(progress(3800)).toBeCloseTo(5/6);
    expect(progress(4200)).toBe(1);
    expect(progress(1000)).toBeCloseTo(1/3);
  });

  it('同一句副歌多次出现时分别定位，兼容空格、标点、字形及多字词', () => {
    const words = '[1000,900](1000,500,0)夢の(1500,400,0)歌\n[8000,1400](8000,400,0)夢の(8400,1000,0)歌';
    const rows = alignWordTiming([line('梦の 歌！'), line('夢の歌', 8010)], words);
    expect(rows[0].wordCues?.map(c => c.endChar)).toEqual([3,5]);
    expect(rows[1].wordCues?.[1]).toEqual({startMs:8400,endMs:9400,endChar:3});
    expect(reapplyCustomReadings(rows, {})[1].wordCues).toEqual(rows[1].wordCues);
  });

  it('拒绝错词、时间差过大、时间倒序和整行单一标记', () => {
    for (const raw of ['[1000,500](1000,300,0)ね(1300,200,0)こ',
      '[9100,500](9100,300,0)き(9400,200,0)み',
      '[1000,500](1200,300,0)き(1100,200,0)み',
      '[1000,500](1000,500,0)きみ']) {
      expect(alignWordTiming([line('きみ')], raw)[0].wordCues).toBeUndefined();
    }
  });

  it('没有逐字时间时按假名长度分配，遇到间奏提前收尾', () => {
    const row = line('夢へ');
    row.tokens = [
      { id: 'a', surface: '夢', isKanji: true, reading: 'ゆめ', source: 'custom' },
      { id: 'b', surface: 'へ', isKanji: false, source: 'none' },
    ];
    const rows = prepareKaraoke([row, line('次', 15000)]);
    expect(lyricPosition(rows, 2200, 18000).lineProgress).toBeCloseTo(0.5);
    expect(lyricPosition(rows, 3500, 18000).lineProgress).toBe(1);
  });
});
