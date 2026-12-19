import { describe, expect, it } from 'vitest';
import { matchAudioName } from '../utils/fingerprintMatch';
import { karaokeRows, lyricPosition } from '../utils/karaoke';

describe('歌单声纹音源匹配', () => {
  const songs = ['A', 'B', 'C'].map((singer, i) => ({
    id: i, mid: singer, singer, name: i === 0 ? '春の風' : '月光',
    albumMid: '', albumName: '',
  }));

  it('识别曲序、歌手前后缀及全角字符', () => {
    expect(matchAudioName('01. 春の風.mp3', songs)).toBe('A');
    expect(matchAudioName('Ｂ - 月光.wav', songs)).toBe('B');
    expect(matchAudioName('月光_C.flac', songs)).toBe('C');
  });

  it('重名和近似名称留给用户指定', () => {
    expect(matchAudioName('月光.m4a', songs)).toBe('');
    expect(matchAudioName('月光 Live.m4a', songs)).toBe('');
  });
});

describe('歌词时间轴', () => {
  const lines = [1000, 1500, 3500].map(timeMs => ({ timeMs }));
  it('前奏、短句及跳转均按实际起始时间定位', () => {
    expect(lyricPosition(lines, 999, 5000).activeVisiblePos).toBe(-1);
    expect(lyricPosition(lines, 1250, 5000).lineProgress).toBe(0.5);
    expect(lyricPosition(lines, 1500, 5000)).toEqual({ activeVisiblePos: 1, lineProgress: 0 });
    expect(lyricPosition(lines, 5000, 5000).lineProgress).toBe(1);
  });
  it('保留当前行所在的位置，末句无下一句时留空', () => {
    expect(karaokeRows(-1, 0)).toEqual([]);
    expect(karaokeRows(-1, 3)).toEqual([0, 1]);
    expect(karaokeRows(1, 3)).toEqual([1, 2]);
    expect(karaokeRows(2, 3)).toEqual([2]);
  });
});
