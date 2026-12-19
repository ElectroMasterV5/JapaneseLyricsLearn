import { afterEach, describe, expect, it, vi } from 'vitest';
import { importMusic, loadPlaylist, matchRecording, musicLyrics, playlistKey, searchMusic } from '../services/music';
import { proxyHttpRequest } from '../services/nativeBridge';
import { fetchQQSongLyrics, searchQQSongs } from '../services/qqmusic';

vi.mock('../services/nativeBridge', () => ({ proxyHttpRequest: vi.fn() }));
vi.mock('../services/qqmusic', () => ({ searchQQSongs: vi.fn(), fetchQQSongLyrics: vi.fn() }));

const request = vi.mocked(proxyHttpRequest);
const reply = (data: unknown, status = 200) =>
  request.mockResolvedValueOnce({ status, data: JSON.stringify(data), finalUrl: '' });
const auth = { cookie: 'test-only', uin: '' };
const tokens = { spotify: 'test-spotify', apple: 'test-apple' };
const song = { name: '空', singer: 'テスト', mid: 'qqtest', albumName: '', albumMid: '', id: 1, interval: 120 };
const playlist = 'A'.repeat(22);
afterEach(() => vi.resetAllMocks());

describe('平台来源与授权', () => {
  it('区分歌单网址、地区、同名 ID 和非法域名', () => {
    expect(playlistKey('https://music.163.com/#/playlist?id=42')).toBe('netease:42');
    expect(playlistKey('https://music.apple.com/jp/playlist/空/pl.demo')).toBe('apple:pl.demo:jp');
    expect(playlistKey('https://open.spotify.com/intl-ja/playlist/' + playlist + '?si=x')).toBe('spotify:' + playlist);
    expect(playlistKey('https://y.qq.com/n/ryqq/playlist/123456')).toBeUndefined();
    expect(() => playlistKey('https://music.163.com.example.org/playlist?id=42')).toThrow();
  });

  it('网易云读取可用曲目和双语歌词，不携带 QQ 或其他平台凭据', async () => {
    reply({ result: { name: '练习', trackCount: 2, tracks: [{ id: 42, name: '空', artists: [{name:'テスト'}] }] } });
    const pl = await importMusic('https://music.163.com/playlist?id=42', auth, tokens);
    expect(pl.songCount).toBe(2);
    expect(pl.songs[0].mid).toBe('netease:42');
    reply({ lrc: { lyric: '空' }, tlyric: { lyric: '天空' } });
    expect(await musicLyrics(pl.songs[0], auth)).toEqual({ rawLyric: '空', rawTrans: '天空' });
    for (const [options] of request.mock.calls) expect(options.headers).toEqual({});
  });

  it('Apple 单曲按链接地区查询，不使用歌单令牌', async () => {
    reply({ results: [{trackId: 42, trackName: '空', artistName:'テスト'}] });
    const res = await searchMusic('qq', 'https://music.apple.com/us/album/test/1?i=42', 1, auth, tokens);
    expect(res.songs[0].mid).toBe('apple:42:us');
    expect(request.mock.calls[0][0].headers).toEqual({});
  });

  it('Apple 歌单分页只访问固定来源，不将令牌写入歌单', async () => {
    reply({data:[{attributes:{name:'练习'}}]});
    const attributes = { name:'空', artistName:'テスト' };
    reply({data:[{id:'1', type:'songs',attributes}], next:'https://example.org/'});
    reply({data:[{id:'2', type:'songs',attributes}]});
    const pl = await loadPlaylist('apple:pl.demo:jp', tokens);
    expect(pl.songs.length).toBe(2);
    expect(JSON.stringify(pl)).not.toContain(tokens.apple);
    for (const [options] of request.mock.calls) {
      expect(new URL(options.url).hostname).toBe('api.music.apple.com');
      expect(options.headers).toEqual({Authorization:'Bearer test-apple'});
    }
  });

  it('Spotify 无令牌时解析单曲标题供手动选择，搜索曲库明确提示授权', async () => {
    const empty = { apple: '', spotify: '' };
    await expect(searchMusic('spotify', '空', 1, auth, empty)).rejects.toThrow('Access Token');
    expect(request).not.toHaveBeenCalled();
    reply({ title: '空' });
    vi.mocked(searchQQSongs).mockResolvedValueOnce({songs:[song],hasMore:false});
    const res = await searchMusic('spotify', 'https://open.spotify.com/track/' + playlist, 1, auth, empty);
    expect(res).toMatchObject({ candidates: true, songs: [{mid:'spotify:' + playlist + ':qq:qqtest'}] });
    await musicLyrics(res.songs[0], auth);
    expect(fetchQQSongLyrics).toHaveBeenCalledWith({ mid:'qqtest', id:1 }, auth);
    expect(request.mock.calls[0][0].headers).toEqual({});
  });

  it('Spotify 搜索和歌单分页过滤非音乐内容，错误令牌有提示', async () => {
    const track = {id:'abc',type:'track',name:'空',artists:[{name:'テスト'}],duration_ms:120000};
    reply({ tracks: {items:[track], next:null} });
    const results = await searchMusic('spotify', '空', 2, auth, tokens);
    expect(request.mock.calls[0][0].url).toContain('limit=10&offset=10');
    expect(results.songs[0].interval).toBe(120);
    reply({name:'练习'});
    reply({total:51,items:[{item:track},{item:{type:'episode'}}],next:'more'});
    reply({total:51,items:[{track:{...track,id:'xyz'}}]});
    const pl = await loadPlaylist('spotify:' + playlist, tokens);
    expect(pl.songs.map(s=>s.mid)).toEqual(['spotify:abc','spotify:xyz']);
    for(const [options] of request.mock.calls) expect(options.headers).toEqual({Authorization:'Bearer test-spotify'});
    reply({},401);
    await expect(searchMusic('spotify', '空', 1, auth, tokens)).rejects.toThrow('过期');
  });

  it('识别译名后缀，排除同名翻唱、现场版和时长不符的录音', () => {
    const match = { ...song, name:'空 (天空)', originalName:'空' };
    expect(matchRecording(song, [{...song,singer:'其他'}, {...song,interval:155},
      {...match,name:'空 (Live)'}, match])).toEqual(match);
  });
});
