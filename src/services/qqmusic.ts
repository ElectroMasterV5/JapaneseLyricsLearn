import type {
  AuthConfig,
  PlaylistRecord,
  SongItem,
  UserPlaylistBrief,
} from '../types/models';
import { decodeHtmlEntities } from '../utils/lyricParser';
import { proxyHttpRequest, type NativeHttpOptions, type NativeHttpResponse } from './nativeBridge';

export type HttpTransport = (options: NativeHttpOptions) => Promise<NativeHttpResponse>;

let activeTransport: HttpTransport = proxyHttpRequest;

export function setHttpTransport(custom: HttpTransport): void {
  activeTransport = custom;
}

/**
 * Normalize Cookie pasted by user:
 * Supports standard `k=v; k2=v2`, JSON array from Cookie-Editor extension, or multiline key=value.
 */
export function normalizeCookieInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Support Cookie-Editor JSON format: [{"name":"uin","value":"..."}, ...]
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    try {
      const arr = JSON.parse(trimmed) as { name?: string; value?: string }[];
      if (Array.isArray(arr)) {
        return arr
          .filter((item) => item && item.name && item.value !== undefined)
          .map((item) => `${item.name!.trim()}=${String(item.value).trim()}`)
          .join('; ');
      }
    } catch {
      // Fall through
    }
  }

  // Strip optional leading "Cookie:" prefix
  const withoutPrefix = trimmed.replace(/^cookie\s*:\s*/i, '');
  return withoutPrefix
    .split(/[\r\n;]+/)
    .map((part) => part.trim())
    .filter((part) => part.includes('='))
    .join('; ');
}

export function parseCookieMap(cookieStr: string): Record<string, string> {
  const normalized = normalizeCookieInput(cookieStr);
  const map: Record<string, string> = {};
  if (!normalized) return map;

  for (const seg of normalized.split(';')) {
    const idx = seg.indexOf('=');
    if (idx > 0) {
      const k = seg.slice(0, idx).trim();
      const v = seg.slice(idx + 1).trim();
      map[k] = v;
    }
  }
  return map;
}

export function extractUinFromCookie(cookieStr: string): string {
  const map = parseCookieMap(cookieStr);
  const rawUin = map.uin || map.p_uin || map.wxuin || map.luin || map.qm_uid || '';
  // QQ cookies often prefix uin with 'o' and leading zeros
  const cleaned = decodeURIComponent(rawUin).replace(/^o0*/i, '').replace(/^0+/, '');
  return cleaned;
}

export function computeGtk(cookieStr: string): number {
  const map = parseCookieMap(cookieStr);
  const key = map.qqmusic_key || map.qm_keyst || map.p_skey || map.skey || '';
  if (!key) return 5381;
  let hash = 5381;
  for (let i = 0; i < key.length; i++) {
    hash += (hash << 5) + key.charCodeAt(i);
  }
  return hash & 0x7fffffff;
}

/** Decode UTF-8 Base64 safely in both browser and Node 18+ */
export function decodeBase64Utf8(b64: string): string {
  if (!b64) return '';
  const cleaned = b64.replace(/\s+/g, '');
  if (!cleaned) return '';
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function buildAuthHeaders(auth?: AuthConfig): Record<string, string> {
  const headers: Record<string, string> = {
    Referer: 'https://y.qq.com/',
    Origin: 'https://y.qq.com',
  };
  const cookie = auth?.cookie ? normalizeCookieInput(auth.cookie) : '';
  if (cookie) {
    headers.Cookie = cookie;
  }
  return headers;
}

export function extractDisstidFromString(text: string): string | null {
  const trimmed = text.trim();
  if (/^\d{6,15}$/.test(trimmed)) {
    return trimmed;
  }

  // Match ?id=123456 or &id=123456 or disstid=123456 or tid=123456
  const paramMatch = trimmed.match(/[?&](?:id|disstid|tid|dissid)=(\d{6,15})\b/i);
  if (paramMatch) return paramMatch[1];

  // Match /playlist/123456 or /taoge.html?id=123456
  const pathMatch = trimmed.match(/\/playlist\/(\d{6,15})\b/i);
  if (pathMatch) return pathMatch[1];

  return null;
}

/**
 * Resolve any user input (share paragraph, short URL, mobile/PC playlist URL, or raw numeric ID) to a disstid!
 */
export async function resolvePlaylistDisstid(
  input: string,
  _auth?: AuthConfig
): Promise<number> {
  const direct = extractDisstidFromString(input);
  if (direct) return Number(direct);

  // Extract URL from share text paragraph
  const urlMatch = input.match(/https?:\/\/[^\s"'<>()（）【】]+/i);
  if (!urlMatch) {
    throw new Error('未能识别出歌单链接或歌单 ID，请粘贴 QQ 音乐歌单分享链接或纯数字歌单 ID。');
  }

  const shareUrl = urlMatch[0];
  const resp = await activeTransport({
    url: shareUrl,
    method: 'GET',
    headers: {},
  });

  const fromFinalUrl = extractDisstidFromString(resp.finalUrl || '');
  if (fromFinalUrl) return Number(fromFinalUrl);

  // Fallback: look inside HTML response body for disstid / id
  const bodyMatch =
    resp.data.match(/[?&](?:id|disstid|dissid)=(\d{6,15})\b/i) ||
    resp.data.match(/"(?:disstid|dissid|tid)"\s*:\s*"?(\d{6,15})"?/i) ||
    resp.data.match(/\/playlist\/(\d{6,15})\b/i);

  if (bodyMatch) {
    return Number(bodyMatch[1]);
  }

  throw new Error('短链跳转后未能解析到歌单 ID，请尝试在浏览器打开该链接后复制完整地址或歌单 ID。');
}

function mapRawSong(raw: Record<string, unknown>): SongItem | null {
  const mid = String(raw.mid || raw.songmid || '').trim();
  const id = Number(raw.id || raw.songid || 0);
  if (!mid && !id) return null;

  const singers = Array.isArray(raw.singer)
    ? (raw.singer as { name?: string }[])
        .map((s) => decodeHtmlEntities(String(s?.name || '')).trim())
        .filter(Boolean)
        .join(' / ')
    : '未知歌手';

  const albumObj = (raw.album as { name?: string; title?: string; mid?: string } | undefined) ?? {};
  const albumMid = String(albumObj.mid || raw.albummid || '').trim();
  const albumName = decodeHtmlEntities(
    String(albumObj.title || albumObj.name || raw.albumname || '')
  ).trim();

  const name = decodeHtmlEntities(String(raw.title || raw.name || raw.songname || '未命名歌曲')).trim();
  const subtitle = decodeHtmlEntities(String(raw.subtitle || '')).trim() || undefined;

  return {
    mid: mid || `id_${id}`,
    id,
    name,
    originalName: raw.name ? decodeHtmlEntities(String(raw.name)).trim() : undefined,
    subtitle,
    singer: singers || '未知歌手',
    albumName,
    albumMid,
    interval: Number(raw.interval || 0) || undefined,
  };
}

export function getAlbumCoverUrl(albumMid?: string): string {
  if (!albumMid) return '';
  if (/^https:\/\//.test(albumMid)) return albumMid;
  return `https://y.gtimg.cn/music/photo_new/T002R300x300M000${albumMid}.jpg`;
}

/**
 * Fetch a full QQ Music playlist by `disstid` (or `dirid`, e.g. dirid=201 for "我喜欢" when logged in via Cookie).
 * Automatically paginates through all songs in batches of 100.
 */
export async function fetchQQPlaylist(
  params: {
    disstid: number;
    dirid?: number;
    sourceType?: PlaylistRecord['sourceType'];
  },
  auth?: AuthConfig
): Promise<PlaylistRecord> {
  const cookie = auth?.cookie ? normalizeCookieInput(auth.cookie) : '';
  const uinStr = auth?.uin?.trim() || extractUinFromCookie(cookie) || '0';
  const numericUin = /^\d+$/.test(uinStr) ? Number(uinStr) : 0;
  const g_tk = computeGtk(cookie);
  const headers = {
    ...buildAuthHeaders(auth),
    'Content-Type': 'application/json',
  };

  const PAGE_SIZE = 30;
  let songBegin = 0;
  let totalSongs = 0;
  let title = '';
  let coverUrl = '';
  let creator = '';
  let description = '';
  const allSongs: SongItem[] = [];
  const seenMids = new Set<string>();

  for (let page = 0; page < 40; page++) {
    const reqParam: Record<string, unknown> = {
      disstid: Number(params.disstid || 0),
      enc_host_uin: '',
      tag: 1,
      userinfo: 1,
      song_begin: songBegin,
      song_num: PAGE_SIZE,
    };

    if (params.dirid && !params.disstid) {
      reqParam.dirid = params.dirid;
      reqParam.onlysonglist = 0;
    }

    const body = {
      comm: {
        g_tk,
        uin: numericUin,
        format: 'json',
        inCharset: 'utf-8',
        outCharset: 'utf-8',
        notice: 0,
        platform: 'h5',
        needNewCode: 1,
      },
      req_0: {
        module: 'music.srfDissInfo.aiDissInfo',
        method: 'uniform_get_Dissinfo',
        param: reqParam,
      },
    };

    const resp = await activeTransport({
      url: `https://u.y.qq.com/cgi-bin/musicu.fcg?_=${Date.now()}`,
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    const json = JSON.parse(resp.data);
    const req0 = json?.req_0;
    const data = req0?.data;
    const code = req0?.code ?? json?.code;
    const subcode = data?.subcode ?? data?.code;

    if (code !== 0 || (subcode && subcode !== 0)) {
      if (subcode === 4000 || subcode === 4003 || code === 1000) {
        throw new Error(
          '该歌单为私密歌单（或“我喜欢”需登录权限），请在右上角「账号 Cookie」中配置 QQ 音乐登录 Cookie 后重试，或在 QQ 音乐内将歌单设为公开。'
        );
      }
      throw new Error(`获取歌单失败 (code=${code}, subcode=${subcode ?? 0})`);
    }

    if (page === 0) {
      const dirinfo = data?.dirinfo ?? {};
      title =
        decodeHtmlEntities(String(dirinfo.title || '')).trim() ||
        (params.dirid === 201 ? '我喜欢' : `歌单 ${params.disstid}`);
      coverUrl = String(dirinfo.picurl || '').replace(/^http:\/\//i, 'https://');
      creator = decodeHtmlEntities(
        String(dirinfo.host_nick || dirinfo.creator?.nick || 'QQ音乐用户')
      ).trim();
      description = decodeHtmlEntities(String(dirinfo.desc || '')).trim();
      totalSongs = Number(data?.total_song_num || dirinfo.songnum || 0);
    }

    const rawList: Record<string, unknown>[] = Array.isArray(data?.songlist)
      ? data.songlist
      : [];
    if (rawList.length === 0) break;

    for (const item of rawList) {
      const mapped = mapRawSong(item);
      if (mapped && !seenMids.has(mapped.mid)) {
        seenMids.add(mapped.mid);
        allSongs.push(mapped);
      }
    }

    songBegin += rawList.length;
    if (songBegin >= totalSongs || data?.hasmore === 0) {
      break;
    }
  }

  if (!coverUrl && allSongs[0]?.albumMid) {
    coverUrl = getAlbumCoverUrl(allSongs[0].albumMid);
  }

  const now = Date.now();
  const idStr = params.disstid
    ? `diss_${params.disstid}`
    : `dir_${params.dirid || 201}_${uinStr}`;

  return {
    id: idStr,
    disstid: Number(params.disstid || 0),
    dirid: params.dirid,
    hostUin: uinStr !== '0' ? uinStr : undefined,
    title,
    coverUrl,
    creator,
    description,
    songCount: allSongs.length,
    songs: allSongs,
    importedAt: now,
    syncedAt: now,
    sourceType: params.sourceType ?? (cookie ? 'cookie' : 'link'),
  };
}

/**
 * Discover user's own playlists ("我喜欢" + "我创建的歌单") using Cookie and/or QQ number (UIN).
 */
export async function fetchUserPlaylists(auth: AuthConfig): Promise<UserPlaylistBrief[]> {
  const cookie = normalizeCookieInput(auth.cookie);
  const uin = auth.uin.trim() || extractUinFromCookie(cookie);
  if (!uin) {
    throw new Error('请填写 QQ 号，或粘贴包含 uin 的 QQ 音乐登录 Cookie。');
  }

  const g_tk = computeGtk(cookie);
  const headers = buildAuthHeaders(auth);
  const results: UserPlaylistBrief[] = [];
  const seenKey = new Set<string>();

  // 1. If Cookie is present, query profile homepage first (returns "我喜欢" exact disstid in `mymusic`!)
  if (cookie) {
    try {
      const profileUrl = `https://c.y.qq.com/rsc/fcgi-bin/fcg_get_profile_homepage.fcg?cid=205360838&userid=${encodeURIComponent(
        uin
      )}&reqfrom=1&reqtype=0&g_tk=${g_tk}&loginUin=${encodeURIComponent(
        uin
      )}&format=json&inCharset=utf8&outCharset=utf-8`;
      const pResp = await activeTransport({ url: profileUrl, method: 'GET', headers });
      const pJson = JSON.parse(pResp.data);
      if (pJson?.code === 0 && pJson?.data) {
        const mymusic = Array.isArray(pJson.data.mymusic) ? pJson.data.mymusic : [];
        for (const m of mymusic) {
          const tid = Number(m.id || 0);
          const cnt = Number(m.num0 || 0);
          if (tid > 0 || m.title?.includes('喜欢')) {
            const key = tid > 0 ? `tid_${tid}` : 'dir_201';
            seenKey.add(key);
            results.push({
              tid,
              dirid: 201,
              title: decodeHtmlEntities(String(m.title || '我喜欢')),
              songCount: cnt,
              coverUrl: String(m.laypic || m.picurl || '').replace(/^http:\/\//i, 'https://'),
              isFavorite: true,
            });
          }
        }
        const mydiss = Array.isArray(pJson.data.mydiss?.list) ? pJson.data.mydiss.list : [];
        for (const d of mydiss) {
          const tid = Number(d.dissid || 0);
          if (!tid) continue;
          const key = `tid_${tid}`;
          if (seenKey.has(key)) continue;
          seenKey.add(key);
          results.push({
            tid,
            dirid: Number(d.dirid || 0),
            title: decodeHtmlEntities(String(d.title || '未命名歌单')),
            songCount: Number(String(d.subtitle || '').match(/(\d+)/)?.[1] || 0),
            coverUrl: String(d.picurl || '').replace(/^http:\/\//i, 'https://'),
          });
        }
      }
    } catch {
      // Fall through to fcg_user_created_diss
    }
  }

  // 2. Also query fcg_user_created_diss (works both with Cookie AND without Cookie for public QQ profiles!)
  const createdUrl = `https://c.y.qq.com/rsc/fcgi-bin/fcg_user_created_diss?hostuin=${encodeURIComponent(
    uin
  )}&sin=0&size=60&g_tk=${g_tk}&loginUin=${encodeURIComponent(
    cookie ? uin : '0'
  )}&format=json&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0`;

  const cResp = await activeTransport({ url: createdUrl, method: 'GET', headers });
  const cJson = JSON.parse(cResp.data);

  if (cJson?.code === 0 && Array.isArray(cJson?.data?.disslist)) {
    for (const d of cJson.data.disslist) {
      const tid = Number(d.tid || 0);
      const dirid = Number(d.dirid || 0);
      const name = decodeHtmlEntities(String(d.diss_name || '')).trim();
      const cnt = Number(d.song_cnt || 0);
      if (dirid === 205 && cnt === 0) continue; // Skip empty QZone BGM placeholder
      if (!tid && dirid !== 201) continue;

      const key = tid > 0 ? `tid_${tid}` : `dir_${dirid}`;
      if (seenKey.has(key)) continue;
      seenKey.add(key);

      results.push({
        tid,
        dirid,
        title: name || (dirid === 201 ? '我喜欢' : `歌单 ${tid}`),
        songCount: cnt,
        coverUrl: String(d.diss_cover || '').replace(/^http:\/\//i, 'https://'),
        isFavorite: dirid === 201 || name === '我喜欢',
      });
    }
  }

  // If Cookie is configured and "我喜欢" wasn't in the list yet, offer direct dirid=201 entry
  if (cookie && !results.some((r) => r.isFavorite || r.dirid === 201)) {
    results.unshift({
      tid: 0,
      dirid: 201,
      title: '我喜欢（当前登录账号）',
      songCount: 0,
      coverUrl: '',
      isFavorite: true,
    });
  }

  if (results.length === 0) {
    throw new Error(
      cookie
        ? '未获取到该账号下的歌单，请检查 Cookie 是否已过期或 QQ 号是否正确。'
        : '未能读取该 QQ 号的公开歌单（可能开启了主页隐私保护），建议直接使用「歌单分享链接」或填入「登录 Cookie」。'
    );
  }

  return results;
}

/**
 * Fetch Japanese original lyrics (including `[kana:...]` official furigana tag when available)
 * AND official Chinese translation lyrics (`trans: 1`) via `PlayLyricInfo.GetPlayLyricInfo`.
 */
export async function fetchQQSongLyrics(
  song: Pick<SongItem, 'mid' | 'id'>,
  auth?: AuthConfig
): Promise<{ rawLyric: string; rawTrans: string }> {
  const cookie = auth?.cookie ? normalizeCookieInput(auth.cookie) : '';
  const uinStr = auth?.uin?.trim() || extractUinFromCookie(cookie) || '0';
  const g_tk = computeGtk(cookie);

  const body = {
    comm: {
      ct: '19',
      cv: '1859',
      uin: /^\d+$/.test(uinStr) ? uinStr : '0',
      g_tk,
    },
    req: {
      module: 'music.musichallSong.PlayLyricInfo',
      method: 'GetPlayLyricInfo',
      param: {
        songMID: song.mid.startsWith('id_') ? '' : song.mid,
        songID: song.id,
        crypt: 0,
        qrc: 0,
        trans: 1,
        roma: 0,
      },
    },
  };

  const headers = {
    ...buildAuthHeaders(auth),
    'Content-Type': 'application/json',
  };

  const resp = await activeTransport({
    url: `https://u.y.qq.com/cgi-bin/musicu.fcg?_=${Date.now()}`,
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  const json = JSON.parse(resp.data);
  const data = json?.req?.data;

  let rawLyric = data?.lyric ? decodeBase64Utf8(String(data.lyric)) : '';
  let rawTrans = data?.trans ? decodeBase64Utf8(String(data.trans)) : '';

  // Fallback to legacy fcg_query_lyric_new.fcg if PlayLyricInfo had no lyric
  if (!rawLyric && !song.mid.startsWith('id_')) {
    const fcgUrl = `https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=${encodeURIComponent(
      song.mid
    )}&musicid=${song.id}&format=json&nobase64=0&g_tk=${g_tk}`;
    const r2 = await activeTransport({
      url: fcgUrl,
      method: 'GET',
      headers: buildAuthHeaders(auth),
    });
    const j2 = JSON.parse(r2.data);
    if (j2?.lyric) rawLyric = decodeBase64Utf8(String(j2.lyric));
    if (!rawTrans && j2?.trans) rawTrans = decodeBase64Utf8(String(j2.trans));
  }

  if (!rawLyric.trim()) {
    throw new Error('该歌曲暂无歌词或为纯音乐');
  }

  return { rawLyric, rawTrans };
}

/**
 * Search songs online from QQ Music (`DoSearchForQQMusicMobile` with `smartbox_new.fcg` fallback).
 */
export async function searchQQSongs(
  query: string,
  pageNum = 1,
  pageSize = 25,
  auth?: AuthConfig
): Promise<{ songs: SongItem[]; hasMore: boolean }> {
  const q = query.trim();
  if (!q) return { songs: [], hasMore: false };

  const headers = {
    ...buildAuthHeaders(auth),
    'Content-Type': 'application/json',
  };

  const body = {
    comm: {
      ct: 11,
      cv: '1003006',
      v: '1003006',
      os_ver: '12',
      phonetype: '0',
      tmeAppID: 'qqmusiclight',
    },
    req: {
      module: 'music.search.SearchCgiService',
      method: 'DoSearchForQQMusicMobile',
      param: {
        search_type: 0,
        query: q,
        page_num: pageNum,
        num_per_page: pageSize,
        highlight: 0,
      },
    },
  };

  const songs: SongItem[] = [];
  const seen = new Set<string>();
  let hasMore = false;

  try {
    const resp = await activeTransport({
      url: `https://u.y.qq.com/cgi-bin/musicu.fcg?_=${Date.now()}`,
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const json = JSON.parse(resp.data);
    const reqData = json?.req?.data;
    const rawList: Record<string, unknown>[] =
      reqData?.body?.item_song ?? reqData?.body?.song?.list ?? [];

    for (const raw of rawList) {
      const mapped = mapRawSong(raw);
      if (mapped && !seen.has(mapped.mid)) {
        seen.add(mapped.mid);
        songs.push(mapped);
      }
    }

    const totalNum = Number(reqData?.meta?.sum || reqData?.meta?.estimate_sum || 0);
    hasMore = rawList.length >= pageSize && pageNum * pageSize < (totalNum || 999);
  } catch {
    // Fall through to smartbox fallback
  }

  // Fallback to smartbox_new.fcg if mobile search returned empty on page 1
  if (songs.length === 0 && pageNum === 1) {
    const sbUrl = `https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg?is_xml=0&key=${encodeURIComponent(
      q
    )}&g_tk=5381&loginUin=0&hostUin=0&format=json&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0`;
    const sbResp = await activeTransport({
      url: sbUrl,
      method: 'GET',
      headers: buildAuthHeaders(auth),
    });
    const sbJson = JSON.parse(sbResp.data);
    const itemList: Record<string, unknown>[] = sbJson?.data?.song?.itemlist ?? [];
    for (const item of itemList) {
      const mid = String(item.mid || '').trim();
      const id = Number(item.id || item.docid || 0);
      if (!mid && !id) continue;
      if (seen.has(mid)) continue;
      seen.add(mid);
      songs.push({
        mid: mid || `id_${id}`,
        id,
        name: decodeHtmlEntities(String(item.name || '未命名歌曲')),
        singer: decodeHtmlEntities(String(item.singer || '未知歌手')),
        albumName: '',
        albumMid: '',
      });
    }
  }

  return { songs, hasMore };
}
