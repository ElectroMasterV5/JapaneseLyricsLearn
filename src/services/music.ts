import { normalizeToShinjitai } from '../utils/furiganaEngine';
import type { AuthConfig, PlaylistRecord, SongItem } from '../types/models';
import { launchExternalSong, launchQQMusicSong, proxyHttpRequest } from './nativeBridge';
import { fetchQQPlaylist, fetchQQSongLyrics, resolvePlaylistDisstid, searchQQSongs } from './qqmusic';

export const providers = { qq: 'QQ音乐', netease: '网易云', apple: 'Apple Music', spotify: 'Spotify' };
export type Provider = keyof typeof providers;
export type Tokens = { apple: string; spotify: string };
const net = 'https://music.163.com/api';
const spotify = 'https://api.spotify.com/v1';
const apple = 'https://api.music.apple.com/v1/catalog';
const enc = encodeURIComponent;

export function songProvider(mid: string): Provider {
  const [prefix, id] = mid.split(':');
  return id && (prefix === 'spotify' || prefix === 'apple' || prefix === 'netease') ? prefix : 'qq';
}

export function openSong(mid: string, id: number) {
  const source = songProvider(mid);
  const [, key, region] = mid.split(':');
  if (source === 'qq') return launchQQMusicSong(mid, id);
  const url = source === 'apple' ? `https://music.apple.com/${enc(region || 'jp')}/song/${enc(key)}`
    : source === 'spotify' ? `https://open.spotify.com/track/${enc(key)}`
    : `https://music.163.com/song?id=${enc(key)}`;
  return launchExternalSong(url);
}

async function get(url: string, token?: string) {
  const headers: Record<string, string> = {};
  if (token !== undefined) {
    if (!token.trim()) throw new Error(url.startsWith(spotify) ? '请先填写 Spotify Access Token' : '请先填写 Apple Music Developer Token');
    headers.Authorization = 'Bearer ' + token.trim();
  }
  const response = await proxyHttpRequest({ url, headers });
  if (response.status === 401) throw new Error('平台令牌无效或已过期，请重新填写');
  if (response.status === 403) throw new Error('没有访问权限，请检查账号、地区或歌单权限');
  if (response.status === 429) throw new Error('平台请求频繁，请稍后重试');
  if (response.status !== 200) throw new Error(`音乐平台请求失败 (HTTP ${response.status})`);
  let data;
  try { data = JSON.parse(response.data); } catch { throw new Error('平台暂时无法返回音乐数据'); }
  if (data.code && data.code !== 200) throw new Error(`网易云请求失败 (${data.code})`);
  return data;
}

interface Track {
  id?: number | string; name?: string; artists?: { name: string }[];
  duration?: number; duration_ms?: number; album?: { name: string; picUrl?: string; images?: {url: string}[] };
  trackId?: number; trackName?: string; artistName?: string; trackTimeMillis?: number;
  collectionName?: string; artworkUrl100?: string;
  attributes?: { name: string; artistName: string; albumName: string; durationInMillis: number; artwork?: {url:string} };
}

function tracks(source: Exclude<Provider,'qq'>, list: Track[], region = 'jp'): SongItem[] {
  const songs = new Map<string, SongItem>();
  for (const t of list) {
    if (!t) continue;
    const key = t.trackId || t.id;
    const a = t.attributes;
    const name = t.trackName || a?.name || t.name;
    if (!key || !name) continue;
    const mid = source + ':' + key + (source === 'apple' ? ':' + region : '');
    const cover = t.artworkUrl100 || a?.artwork?.url || t.album?.picUrl || t.album?.images?.[0]?.url || '';
    const duration = t.duration_ms || t.duration || t.trackTimeMillis || a?.durationInMillis;
    songs.set(mid, {
      mid, id: Number(key) || 0, name,
      singer: t.artistName || a?.artistName || t.artists?.map(x => x.name).join(' / ') || '',
      albumName: t.collectionName || a?.albumName || t.album?.name || '',
      albumMid: cover.replace(/^http:/, 'https:').replace('{w}', '300').replace('{h}', '300'),
      interval: duration ? Math.round(duration / 1000) : undefined,
    });
  }
  return [...songs.values()];
}

function sharedUrl(input: string) {
  const text = input.match(/https?:\/\/[^\s"'<>【】（）]+/i)?.[0];
  if (!text) return;
  const url = new URL(text);
  if (url.hostname === 'music.163.com' && url.hash.startsWith('#/')) return new URL(url.hash.slice(1), url.origin);
  return url;
}

export async function searchMusic(source: Provider, q: string, page: number, auth: AuthConfig, tokens: Tokens) {
  const url = sharedUrl(q);
  if (url?.hostname === 'open.spotify.com') {
    const key = url.pathname.match(/\/track\/([a-zA-Z0-9]{22})\b/)?.[1];
    if (!key) throw new Error('请粘贴 Spotify 单曲链接，歌单请在「歌单链接」导入');
    if (tokens.spotify.trim()) {
      const song = await get(spotify + '/tracks/' + key, tokens.spotify);
      return { songs: tracks('spotify', [song]), hasMore: false };
    }
    // oEmbed supplies a title only. Let the listener choose the intended recording.
    const { title } = await get('https://open.spotify.com/oembed?url=' + enc('https://open.spotify.com/track/' + key));
    if (!title) throw new Error('Spotify 未提供歌曲标题');
    const { songs } = await searchQQSongs(title, 1, 10, auth);
    return {
      songs: songs.map(song => ({ ...song, mid: 'spotify:' + key + ':qq:' + song.mid })),
      hasMore: false, candidates: true,
    };
  }
  if (url?.hostname === 'music.apple.com') {
    const region = url.pathname.split('/')[1];
    const id = url.searchParams.get('i') || url.pathname.match(/\/song\/(?:[^/]+\/)?(\d+)/)?.[1];
    if (!/^\d+$/.test(id || '') || !/^[a-z]{2}$/.test(region)) throw new Error('请粘贴 Apple Music 单曲链接');
    const data = await get(`https://itunes.apple.com/lookup?id=${id}&country=${region}`);
    return { songs: tracks('apple', data.results, region), hasMore: false };
  }
  if (url?.hostname === 'music.163.com') {
    const id = url.searchParams.get('id');
    if (!url.pathname.endsWith('/song') || !/^\d+$/.test(id || '')) throw new Error('请粘贴网易云单曲链接');
    const data = await get(`${net}/song/detail/?id=${id}&ids=%5B${id}%5D`);
    return { songs: tracks('netease', data.songs || []), hasMore: false };
  }
  if (source === 'qq') return searchQQSongs(q, page, 25, auth);
  const limit = source === 'spotify' ? 10 : 25;
  const range = `limit=${limit}&offset=${(page - 1) * limit}`;
  if (source === 'spotify') {
    const data = await get(`${spotify}/search?type=track&q=${enc(q)}&${range}`, tokens.spotify);
    return { songs: tracks(source, data.tracks.items), hasMore: !!data.tracks.next };
  }
  if (source === 'apple') {
    const data = await get(`https://itunes.apple.com/search?country=JP&entity=song&term=${enc(q)}&${range}`);
    return { songs: tracks(source, data.results), hasMore: data.resultCount === limit };
  }
  const data = await get(`${net}/search/get?type=1&s=${enc(q)}&${range}`);
  return { songs: tracks(source, data.result?.songs || []), hasMore: page * limit < data.result?.songCount };
}

export function playlistKey(input: string) {
  const url = sharedUrl(input);
  if (!url || /(^|\.)(qq\.com|url\.cn)$/.test(url.hostname)) return;
  const path = url.pathname;
  if (url.hostname === 'music.163.com' && path.endsWith('/playlist')) {
    const id = url.searchParams.get('id');
    if (id && /^\d+$/.test(id)) return 'netease:' + id;
  }
  if (url.hostname === 'open.spotify.com') {
    const key = path.match(/\/playlist\/([A-Za-z0-9]{22})\b/)?.[1];
    if (key) return 'spotify:' + key;
  }
  if (url.hostname === 'music.apple.com') {
    const match = path.match(/^\/([a-z]{2})\/playlist\/(?:[^/]+\/)?(pl\.[\w-]+)/);
    if (match) return 'apple:' + match[2] + ':' + match[1];
  }
  throw new Error('请使用平台的完整歌单链接，单曲链接请粘贴到搜索框');
}

export async function importMusic(input: string, auth: AuthConfig, tokens: Tokens): Promise<PlaylistRecord> {
  const key = playlistKey(input);
  if (key) return loadPlaylist(key, tokens);
  return fetchQQPlaylist({ disstid: await resolvePlaylistDisstid(input, auth), sourceType: 'link' }, auth);
}

export async function loadPlaylist(id: string, tokens: Tokens): Promise<PlaylistRecord> {
  const [source, key, region] = id.split(':');
  let title: string, creator: string, songs: SongItem[], count: number;
  if (source === 'netease' && /^\d+$/.test(key)) {
    const { result } = await get(`${net}/playlist/detail?id=${key}`);
    if (!result?.tracks) throw new Error('无法读取该网易云歌单，请检查分享权限');
    title = result.name;
    creator = result.creator?.nickname;
    songs = tracks(source, result.tracks);
    count = result.trackCount;
  } else if (source === 'spotify' && /^[a-zA-Z0-9]{22}$/.test(key)) {
    const base = spotify + '/playlists/' + key;
    const info = await get(base, tokens.spotify);
    title = info.name;
    creator = info.owner?.display_name;
    const list: Track[] = [];
    for (let offset = 0; ; offset += 50) {
      const data = await get(base + '/items?limit=50&offset=' + offset, tokens.spotify);
      count = data.total;
      for (const row of data.items) {
        const song = row?.item ?? row?.track;
        if (song?.type === 'track' && !song.is_local) list.push(song);
      }
      if (!data.next || !data.items.length) break;
    }
    songs = tracks(source, list);
  } else if (source === 'apple' && /^pl\.[\w-]+$/.test(key) && /^[a-z]{2}$/.test(region)) {
    const base = `${apple}/${region}/playlists/${key}`;
    const info = (await get(base, tokens.apple)).data[0]?.attributes;
    if (!info) throw new Error('未找到 Apple Music 公开歌单');
    title = info.name;
    creator = info.curatorName;
    const list: Track[] = [];
    for (let offset = 0; ;) {
      const data = await get(base + '/tracks?limit=100&offset=' + offset, tokens.apple);
      list.push(...data.data.filter((entry: {type:string}) => entry.type === 'songs'));
      offset += data.data.length;
      if (!data.next || !data.data.length) break;
    }
    count = list.length;
    songs = tracks(source, list, region);
  } else throw new Error('歌单来源无效');
  if (!songs.length) throw new Error('此歌单没有可读取的曲目');
  return { id, sourceType: source, disstid: 0, title, creator: creator || providers[source],
    description: '', coverUrl: songs[0].albumMid, songs, songCount: count || songs.length,
    importedAt: Date.now(), syncedAt: Date.now() };
}

export function matchRecording(song: SongItem, candidates: SongItem[]) {
  const norm = (s: string) => normalizeToShinjitai(s.normalize('NFKC')).toLowerCase().replace(/[\s・·]/g, '');
  const artists = song.singer.split(' / ').map(norm).filter(Boolean);
  const variant = (s: string) => /\b(live|cover|remix|instrumental|karaoke|acoustic|edit)\b|现场|伴奏|翻唱/i.test(s);
  return candidates.find(c => (norm(c.name) === norm(song.name) ||
    (c.originalName && norm(c.originalName) === norm(song.name) && !variant(c.name))) &&
    c.singer.split(' / ').some(a => artists.includes(norm(a))) &&
    (!song.interval || !c.interval || Math.abs(song.interval - c.interval) <= 5));
}

const timedLyricUrl = (id: number) => `${net}/song/lyric?id=${id}&lv=-1&tv=-1&yv=-1`;

// Request timing only for the same recording. Text alignment is checked separately.
export async function songTiming(song: SongItem): Promise<string> {
  let id = song.id;
  if (songProvider(song.mid) !== 'netease') {
    const version = /\b(live|cover|remix|instrumental|karaoke|acoustic|edit|version)\b|现场|伴奏|翻唱|版/i;
    const title = version.test(song.name) ? song.name : song.originalName || song.name.replace(/\s+[(（][^()（）]+[)）]$/, '');
    const artist = song.singer.split(' / ')[0].replace(/\s+[(（][^()（）]+[)）]$/, '');
    if (!artist || !title) return '';
    const results = await searchMusic('netease', title + ' ' + artist, 1,
      { cookie: '', uin: '' }, { apple: '', spotify: '' });
    const candidate = matchRecording({ ...song, name: title, singer: artist }, results.songs);
    if (!candidate) return '';
    id = candidate.id;
  }
  return (await get(timedLyricUrl(id))).yrc?.lyric || '';
}

export async function musicLyrics(song: SongItem, auth: AuthConfig): Promise<{
  rawLyric: string; rawTrans: string; wordLyric?: string;
}> {
  const source = songProvider(song.mid);
  if (source === 'qq') return fetchQQSongLyrics(song, auth);
  // A manual oEmbed choice keeps both the Spotify link and the selected QQ lyric ID.
  const chosen = song.mid.match(/^spotify:[a-zA-Z0-9]{22}:qq:([a-zA-Z0-9_]+)$/);
  if (chosen) return fetchQQSongLyrics({ mid: chosen[1], id: song.id }, auth);
  if (source === 'netease') {
    const data = await get(timedLyricUrl(song.id));
    if (data.lrc?.lyric?.trim()) return {
      rawLyric: data.lrc.lyric, rawTrans: data.tlyric?.lyric || '',
      ...(data.yrc?.lyric ? { wordLyric: data.yrc.lyric } : {}),
    };
  }
  const query = song.name + ' ' + song.singer.split(' / ')[0];
  const match = matchRecording(song, (await searchQQSongs(query, 1, 10, auth)).songs);
  if (!match) throw new Error('未匹配到同名、同歌手的歌词，请切换平台搜索对应版本');
  return fetchQQSongLyrics(match, auth);
}
