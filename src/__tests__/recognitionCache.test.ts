import { describe, it, expect, vi } from 'vitest';
import { createLocalSongFingerprint, type LocalSongFingerprintRecord } from '../utils/acousticEngine';
import { identifyOffline, sameRecording, validateFullTrack } from '../services/recognitionCache';

const library: LocalSongFingerprintRecord[] = [];
vi.mock('../services/db', () => ({
  visitFingerprints: async (visit: (fp: LocalSongFingerprintRecord) => void) => library.forEach(visit),
}));

function tune(seed: number) {
  const samples = new Int16Array(16000 * 45);
  for (let n = 0; n < samples.length; n++) {
    const t = n / 16000;
    const step = Math.floor(t / 0.18);
    const phase = 2 * Math.PI * t;
    const low = 320 + step * seed % 680;
    const high = 1100 + step * (seed + 156) % 1600;
    samples[n] = (0.5 + 0.5 * Math.sin(phase / 0.18)) *
      (13000 * Math.sin(low * phase) + 9000 * Math.sin(high * phase));
  }
  return samples;
}

describe('整曲声纹', () => {
  it('用开头校验整曲后，断网仍能从后半首识别并定位', async () => {
    const audio = tune(137);
    const metadata = { songMid: 'one', songName: '空', singer: 'Test' };
    const fp = createLocalSongFingerprint(metadata, audio);
    const early = audio.slice(16000 * 3, 16000 * 7);
    validateFullTrack(fp, 45, {samples: early, offsetMs: 3000});
    expect(() => validateFullTrack(fp, 45, {samples: early, offsetMs: 23000})).toThrow('版本');
    expect(() => validateFullTrack(fp, 180)).toThrow('完整音源');
    expect(() => validateFullTrack(createLocalSongFingerprint(metadata, early), 4)).toThrow();
    library.push(createLocalSongFingerprint({ ...metadata, songMid:'two', songName:'雨' }, tune(193)), fp);
    const hit = await identifyOffline(audio.slice(16000 * 36, 16000 * 40));
    expect(hit?.songMid).toBe('one');
    expect(Math.abs(hit!.offsetMs - 36000)).toBeLessThanOrEqual(45);
    expect(await identifyOffline(new Int16Array(64000))).toBeNull();
  });
  it('允许附加译名，排除现场版、翻唱和同歌手的其他曲目', () => {
    const match = {title:'雨', artist:'Artist', offsetMs:1000};
    expect(sameRecording('雨 (Rain)', 'Artist', match)).toBe(true);
    for (const name of ['雨 (Live)', '雨 (童声版)', '雨 (Cover)', '晴']) {
      expect(sameRecording(name, 'Artist', match)).toBe(false);
    }
    expect(sameRecording('雨', 'Other', match)).toBe(false);
  });
});
