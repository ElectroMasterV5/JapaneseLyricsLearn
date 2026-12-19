import type { SongItem } from '../types/models';
import { proxyHttpRequest } from './nativeBridge';
import { searchMusic, songProvider } from './music';
import { buildFingerprintFromAudioFile } from './ambientSync';
import { matchAgainstLocalFingerprint, matchPreparedQuery, prepareMicQuery,
  type LocalSongFingerprintRecord, type LocalMatchResult } from '../utils/acousticEngine';
import type { OnlineAmbientMatch } from './ambientSync';
import { getLocalFingerprint, saveLocalFingerprint, visitFingerprints } from './db';

type Identity = Pick<LocalSongFingerprintRecord, 'songMid' | 'songName' | 'singer'>;
export type AmbientHit = Identity & LocalMatchResult;

const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s・·]/g, '');

export function sameRecording(name: string, singer: string, match: OnlineAmbientMatch) {
  const title = normalize(name);
  const other = normalize(match.title);
  // Allow translated titles, but don't attach a different recording by the same artist.
  const version = /\b(live|remix|cover|acoustic|instrumental|edit|version|ver)\b|翻唱|现场|伴奏|版|カバー/i;
  const base = (s: string) => s.replace(/\([^()]+\)$/, '');
  if (!title || !other || (title !== other &&
    (version.test(name) || version.test(match.title) || (base(title) !== other && base(other) !== title)))) return false;
  const artists = (s: string) => s.split(/\s+(?:\/|&|feat\.?)\s+|[,、]/i).map(normalize).filter(Boolean);
  const expected = artists(match.artist);
  return !expected.length || artists(singer).some(a => expected.includes(a));
}

export async function identifyOffline(samples: Int16Array): Promise<AmbientHit | null> {
  const query = prepareMicQuery(samples);
  if (!query.size) return null;
  const hits: AmbientHit[] = [];
  await visitFingerprints(fp => {
    try {
      const hit = matchPreparedQuery(fp, query);
      if (hit.matched && hit.votes >= 12) {
        hits.push({ ...hit, songMid: fp.songMid, songName: fp.songName, singer: fp.singer });
      }
    } catch {
      // Skip a damaged backup entry without blocking other songs.
    }
  });
  hits.sort((a, b) => b.votes - a.votes);
  const best = hits[0];
  if (!best) return null;
  const alternate = hits.slice(1).find(h => normalize(h.songName) !== normalize(best.songName) ||
    normalize(h.singer) !== normalize(best.singer));
  if (alternate && best.votes < alternate.votes * 1.5) return null;
  return best;
}

export function validateFullTrack(fp: LocalSongFingerprintRecord, expectedSec: number,
  probe?: { samples: Int16Array; offsetMs: number }) {
  if (!expectedSec || Math.abs(fp.durationMs - expectedSec * 1000) > 3000 ||
      fp.durationMs <= 30000 || fp.hashCount < 100) {
    throw new Error('没有可验证的完整音源，未保存声纹');
  }
  const raw = atob(fp.timesMsB64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const times = new Uint32Array(bytes.buffer);
  const thirds = [0, 0, 0];
  for (const t of times) thirds[Math.min(2, Math.floor(3 * t / fp.durationMs))]++;
  if (thirds.some(n => n < 8)) throw new Error('部分时段缺少声音，未保存声纹');
  if (probe) {
    const hit = matchAgainstLocalFingerprint(fp, probe.samples);
    if (!hit.matched || Math.abs(hit.offsetMs - probe.offsetMs) > 3000) {
      throw new Error('音源与现场听到的版本不符，未保存声纹');
    }
  }
}

// Keep network and decoding work serial on mobile. A failed refresh leaves the old record intact.
let pending: Promise<unknown> = Promise.resolve();
export function cacheFullTrack(song: SongItem, options: {
  refresh?: boolean;
  probe?: { samples: Int16Array; offsetMs: number };
  signal?: AbortSignal;
} = {}) {
  const run = async () => {
    if (!navigator.onLine) throw new Error('当前离线，联网后可缓存整曲声纹');
    options.signal?.throwIfAborted();
    if (!options.refresh) {
      const cached = await getLocalFingerprint(song.mid);
      if (cached) return cached;
    }
    const artist = song.singer.split(' / ')[0];
    const target = { title: song.name, artist, offsetMs: 0 };
    const direct = songProvider(song.mid) === 'netease' && song.interval;
    const results = direct ? [song] : (await searchMusic('netease', (song.originalName || target.title) + ' ' + artist,
      1, { cookie: '', uin: '' }, { apple: '', spotify: '' })).songs;
    const candidates = results.filter(c => c.interval && c.interval > 30 &&
      (!song.interval || Math.abs(song.interval - c.interval) <= 3) &&
      (direct || sameRecording(c.name, c.singer, target)));
    if (!candidates.length) throw new Error('未找到同一版本的整曲音源');
    let reason = '此曲没有可用的公开整曲音源';
    for (const source of candidates.slice(0, 3)) {
      options.signal?.throwIfAborted();
      let response;
      try {
        response = await proxyHttpRequest({
          url: 'https://music.163.com/song/media/outer/url?id=' + source.id + '.mp3', audio: true,
        });
      } catch { continue; }
      options.signal?.throwIfAborted();
      if (response.status !== 200 || !response.data) continue;
      let fp;
      try {
        const raw = atob(response.data);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        fp = await buildFingerprintFromAudioFile(new File([bytes], 'track.mp3', { type: 'audio/mpeg' }),
          { songMid: song.mid, songName: song.name, singer: song.singer }, source.interval);
        validateFullTrack(fp, song.interval || source.interval!, options.probe);
      } catch (error) {
        reason = error instanceof Error ? error.message : reason;
        continue;
      }
      options.signal?.throwIfAborted();
      await saveLocalFingerprint(fp);
      return fp;
    }
    throw new Error(reason);
  };
  const task = pending.then(run, run);
  pending = task.then(() => {}, () => {});
  return task;
}
