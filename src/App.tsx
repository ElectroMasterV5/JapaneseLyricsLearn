import {
  BookOpen,
  CheckCircle2,
  ClipboardPaste,
  Cookie,
  FolderHeart,
  FolderPlus,
  Heart,
  Link2,
  ListMusic,
  Loader2,
  Mic,
  Music2,
  Plus,
  Search,
  Sparkles,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cacheFullTrack, identifyOffline, sameRecording } from './services/recognitionCache';
import { cacheReadingChars } from './services/kanjiDictionary';
import { enqueueReadings, resumeReadings } from './services/readingQueue';
import { alignWordTiming } from './utils/wordTiming';
import { songTiming, importMusic, loadPlaylist, musicLyrics, providers, searchMusic, songProvider, type Provider, type Tokens } from './services/music';
import { AppSettings } from './components/AppSettings';
import { CategoryDetailView } from './components/CategoryDetailView';
import { CategoryPickerModal } from './components/CategoryPickerModal';
import { CookieAuthModal } from './components/CookieAuthModal';
import { LyricReaderView, type AutoSyncCommand } from './components/LyricReaderView';
import {
  cancelAmbientMicCapture,
  captureAmbientMic16k,
  recognizeAmbientSongOnline,
} from './services/ambientSync';
import {
  PlaylistDetailView,
  type BatchDownloadProgress,
} from './components/PlaylistDetailView';
import {
  createCustomCategory,
  deleteCachedLyric,
  deleteCustomCategory,
  deletePlaylist,
  getAllCachedLyricsMeta,
  getOfflineReadingChars,
  getAllCategories,
  getAllPlaylists,
  getCachedLyric,
  getCachedSongMidSet,
  getFingerprintedSongMidSet,
  loadAuthConfig,
  loadReaderSettings,
  removeSongFromCustomCategory,
  renameCustomCategory,
  saveAuthConfig,
  saveCachedLyric,
  saveLyricTiming,
  savePlaylist,
  saveReaderSettings,
  toggleSongInCustomCategory,
  updateSongCustomReading,
} from './services/db';
import {
  fetchQQPlaylist,
  fetchUserPlaylists,
  getAlbumCoverUrl,
  searchQQSongs,
} from './services/qqmusic';
import type {
  AuthConfig,
  CachedLyricRecord,
  CustomCategory,
  FuriganaToken,
  PlaylistRecord,
  ReaderSettings,
  SongItem,
  UserPlaylistBrief,
} from './types/models';
import { buildAnnotatedLyrics, initFuriganaEngine } from './utils/furiganaEngine';

type TopToolTab = 'search' | 'link' | 'account';
type HomeSection = 'categories' | 'playlists' | 'offline';

const QUICK_SEARCH_TAGS = [
  'YOASOBI',
  '米津玄師',
  'Aimer',
  'ヨルシカ',
  'LiSA',
  '藤井風',
];

export function App() {
  const [dictState, setDictState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [auth, setAuth] = useState<AuthConfig>(() => loadAuthConfig());
  const [settings, setSettings] = useState<ReaderSettings>(() => loadReaderSettings());
  const [showAuthModal, setShowAuthModal] = useState(false);

  const [playlists, setPlaylists] = useState<PlaylistRecord[]>([]);
  const [categories, setCategories] = useState<CustomCategory[]>([]);
  const [cachedMids, setCachedMids] = useState<Set<string>>(new Set());
  const [fingerprintedMids, setFingerprintedMids] = useState<Set<string>>(new Set());
  const [offlineSongsMeta, setOfflineSongsMeta] = useState<
    Awaited<ReturnType<typeof getAllCachedLyricsMeta>>
  >([]);

  const [initialAutoSync, setInitialAutoSync] = useState<AutoSyncCommand | null>(null);
  const [ambientListeningState, setAmbientListeningState] = useState<
    'idle' | 'recording' | 'recognizing' | 'fetching_lyrics'
  >('idle');
  const [ambientRecognizedInfo, setAmbientRecognizedInfo] = useState<string>('');

  const [topToolTab, setTopToolTab] = useState<TopToolTab>('search');
  const [homeSection, setHomeSection] = useState<HomeSection>('categories');
  const [offlineSearch, setOfflineSearch] = useState('');
  const dictionaryJob = useRef<AbortController | null>(null);
  const [dictionaryStatus, setDictionaryStatus] = useState({ running: false, message: '', percent: 0 });

  async function fillOfflineDictionary() {
    if (dictionaryJob.current) {
      dictionaryJob.current.abort();
      setDictionaryStatus(s => ({ ...s, message: '正在停止，已保存的字典会保留…' }));
      return;
    }
    const job = new AbortController();
    dictionaryJob.current = job;
    setDictionaryStatus({ running: true, message: '正在扫描全部离线歌词…', percent: 0 });
    let message = '已停止扫描';
    try {
      const chars = await getOfflineReadingChars(job.signal);
      if (job.signal.aborted) return;
      const result = await cacheReadingChars(chars, job.signal, p => {
        if (!job.signal.aborted) setDictionaryStatus({
          running: true,
          message: `已检查 ${p.checked}/${p.total} 字 · 已缓存 ${p.saved} 字`,
          percent: p.total ? Math.round(p.checked / p.total * 100) : 0,
        });
      });
      const missing = result.total - result.saved;
      const reason = result.storageFailed ? '本地保存失败，请检查存储空间' :
        job.signal.aborted ? '已停止' : !navigator.onLine ? '当前离线' : '部分查询失败';
      message = !result.total ? '没有需要查字典的注音' :
        !missing ? `已缓存全部 ${result.total} 字，支持离线标色` :
        `${reason}，已缓存 ${result.saved} 字，剩余 ${missing} 字可重试`;
    } catch {
      message = '补全失败，已保存的字典会保留，请重试';
    } finally {
      dictionaryJob.current = null;
      setDictionaryStatus({ running: false, message, percent: 0 });
    }
  }

  // Online Search State
  const [provider, setProvider] = useState<Provider>('qq');
  // Keep platform credentials in memory only.
  const [tokens, setTokens] = useState<Tokens>({ apple: '', spotify: '' });
  const [candidates, setCandidates] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SongItem[]>([]);
  const [searchPage, setSearchPage] = useState(1);
  const [searchHasMore, setSearchHasMore] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearchedOnce, setHasSearchedOnce] = useState(false);

  // Category Management State
  const [newCategoryName, setNewCategoryName] = useState('');
  const [categoryPickerSong, setCategoryPickerSong] = useState<SongItem | null>(null);
  const [isCachingPickerSong, setIsCachingPickerSong] = useState(false);
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null);
  const [isBatchCachingCategory, setIsBatchCachingCategory] = useState(false);

  // Playlist Import State
  const [linkInput, setLinkInput] = useState('');
  const [isImportingLink, setIsImportingLink] = useState(false);

  const [userPlaylists, setUserPlaylists] = useState<UserPlaylistBrief[]>([]);
  const [isLoadingUserPlaylists, setIsLoadingUserPlaylists] = useState(false);
  const [importingBriefKey, setImportingBriefKey] = useState<string | null>(null);

  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [activeLyric, setActiveLyric] = useState<CachedLyricRecord | null>(null);
  const [loadingSongMid, setLoadingSongMid] = useState<string | null>(null);
  const [isSyncingPlaylist, setIsSyncingPlaylist] = useState(false);
  const [isRefreshingLyric, setIsRefreshingLyric] = useState(false);

  const [batchProgress, setBatchProgress] = useState<BatchDownloadProgress | null>(null);
  const batchAbortRef = useRef(false);

  const [toast, setToast] = useState<{ text: string; type: 'ok' | 'err' } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((text: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ text, type });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4000);
  }, []);

  const refreshLocalState = useCallback(async () => {
    const [pls, cats, mids, fpMids, metas] = await Promise.all([
      getAllPlaylists(),
      getAllCategories(),
      getCachedSongMidSet(),
      getFingerprintedSongMidSet(),
      getAllCachedLyricsMeta(),
    ]);
    setPlaylists(pls);
    setCategories(cats);
    setCachedMids(mids);
    setFingerprintedMids(fpMids);
    setOfflineSongsMeta(metas);
  }, []);

  useEffect(() => {
    refreshLocalState().catch(console.error);
    initFuriganaEngine()
      .then(() => setDictState('ready'))
      .catch((err) => {
        console.error('Kuromoji load error:', err);
        setDictState('error');
      });
  }, [refreshLocalState]);

  // Android gesture back-navigation support via History API
  useEffect(() => {
    const onPopState = () => {
      if (activeLyric) {
        setActiveLyric(null);
      } else if (activePlaylistId) {
        setActivePlaylistId(null);
      } else if (activeCategoryId) {
        setActiveCategoryId(null);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [activeLyric, activePlaylistId, activeCategoryId]);

  const navigateToPlaylist = (playlistId: string) => {
    window.history.pushState({ view: 'playlist', playlistId }, '');
    setActivePlaylistId(playlistId);
  };

  const navigateToCategory = (categoryId: string) => {
    window.history.pushState({ view: 'category', categoryId }, '');
    setActiveCategoryId(categoryId);
  };

  const navigateToLyric = (record: CachedLyricRecord, autoSyncMs?: number) => {
    window.history.pushState({ view: 'lyric', songMid: record.songMid }, '');
    if (autoSyncMs !== undefined) {
      setInitialAutoSync({ targetMs: autoSyncMs, token: Date.now() });
    } else {
      setInitialAutoSync(null);
    }
    setActiveLyric(record);
  };

  const activePlaylist = useMemo(
    () => playlists.find((p) => p.id === activePlaylistId) ?? null,
    [playlists, activePlaylistId]
  );

  const activeCategory = useMemo(
    () => categories.find((c) => c.id === activeCategoryId) ?? null,
    [categories, activeCategoryId]
  );

  // Map songMid -> names of custom categories containing that song
  const songCategoriesMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const cat of categories) {
      for (const s of cat.songs) {
        const list = map.get(s.mid) ?? [];
        list.push(cat.name);
        map.set(s.mid, list);
      }
    }
    return map;
  }, [categories]);

  const handleUpdateSettings = (next: ReaderSettings) => {
    setSettings(next);
    saveReaderSettings(next);
  };

  const handleSaveAuth = (next: AuthConfig) => {
    setAuth(next);
    saveAuthConfig(next);
    showToast(
      next.cookie
        ? `已保存 QQ 音乐登录态${next.uin ? ` (QQ: ${next.uin})` : ''}`
        : next.uin
        ? `已保存 QQ 号：${next.uin}`
        : '已清空账号配置'
    );
  };

  useEffect(() => {
    resumeReadings();
    window.addEventListener('online', resumeReadings);
    return () => window.removeEventListener('online', resumeReadings);
  }, []);

  // Fetch + annotate + save a single song offline (preserving any previous custom readings)
  const fetchAndCacheSong = useCallback(
    async (song: SongItem, forceOnline = false): Promise<CachedLyricRecord> => {
      const existing = await getCachedLyric(song.mid);
      if (existing && !forceOnline) {
        if (song.interval && !existing.durationSec) {
          const patched = { ...existing, durationSec: song.interval };
          await saveCachedLyric(patched);
          return patched;
        }
        return existing;
      }

      const { rawLyric, rawTrans, wordLyric } = await musicLyrics(song, auth);
      const preservedCustom = existing?.customReadings ?? {};
      const annotated = await buildAnnotatedLyrics(rawLyric, rawTrans, preservedCustom);

      const now = Date.now();
      const record: CachedLyricRecord = {
        songMid: song.mid,
        songId: song.id,
        songName: song.name,
        singer: song.singer,
        albumName: song.albumName,
        albumMid: song.albumMid,
        durationSec: song.interval ?? existing?.durationSec,
        rawLyric,
        rawTrans,
        hasOfficialKana: annotated.hasOfficialKana,
        lines: wordLyric ? alignWordTiming(annotated.lines, wordLyric) : annotated.lines,
        timingChecked: songProvider(song.mid) === 'netease',
        customReadings: preservedCustom,
        cachedAt: existing?.cachedAt ?? now,
        updatedAt: now,
      };

      await saveCachedLyric(record);
      enqueueReadings(record.lines);
      return record;
    },
    [auth]
  );

  // Upgrade cached LRC in place without delaying playback, including pre-1.7 records.
  useEffect(() => {
    if (!settings.ktv || !activeLyric || activeLyric.timingChecked || !navigator.onLine) return;
    let closed = false;
    const song: SongItem = {
      mid: activeLyric.songMid, id: activeLyric.songId, name: activeLyric.songName,
      singer: activeLyric.singer, interval: activeLyric.durationSec,
      albumName: activeLyric.albumName || '', albumMid: activeLyric.albumMid || '',
    };
    songTiming(song).then(raw => {
      if (closed) return;
      const upgraded = {
        ...activeLyric, timingChecked: true,
        lines: alignWordTiming(activeLyric.lines, raw),
      };
      setActiveLyric(current => current === activeLyric ? upgraded : current);
      saveLyricTiming(upgraded).catch(() => showToast('逐字时间已加载，未能离线保存', 'err'));
    }).catch(() => {
      // Keep the line-based estimate and retry when KTV is reopened.
    });
    return () => { closed = true; };
  }, [activeLyric, settings.ktv, showToast]);

  // ==================== Ambient Song Recognition + Auto Karaoke Sync ====================
  const [buildingMids, setBuildingMids] = useState<Set<string>>(new Set());

  const buildRecognizedTrack = (song: SongItem, samples: Int16Array, offsetMs: number) => {
    if (fingerprintedMids.has(song.mid) || buildingMids.has(song.mid)) return;
    setBuildingMids(prev => new Set(prev).add(song.mid));
    cacheFullTrack(song, { probe: { samples, offsetMs } }).then(() => {
      setFingerprintedMids(prev => new Set(prev).add(song.mid));
      showToast(`「${song.name}」整曲声纹已缓存，可从任意位置离线识别`);
    }).catch(err => {
      showToast(`「${song.name}」未缓存整曲声纹：${err instanceof Error ? err.message : '音源不可用'}`, 'err');
    }).finally(() => setBuildingMids(prev => {
      const next = new Set(prev);
      next.delete(song.mid);
      return next;
    }));
  };

  const openRecognizedSongAndSync = async (
    title: string, artist: string, offsetMs: number, anchor: number, samples: Int16Array
  ) => {
    setAmbientListeningState('fetching_lyrics');
    setAmbientRecognizedInfo(`${title} - ${artist}`);
    const match = { title, artist, offsetMs };
    const cached = offlineSongsMeta.find(m => sameRecording(m.songName, m.singer, match));
    let song: SongItem | undefined;
    if (cached) {
      song = { mid: cached.songMid, id: cached.songId, name: cached.songName, singer: cached.singer,
        albumName: cached.albumName || '', albumMid: cached.albumMid || '', interval: cached.durationSec };
    } else {
      song = playlists.flatMap(p => p.songs).find(s => sameRecording(s.name, s.singer, match));
    }
    if (!song) {
      const query = (title + ' ' + artist).trim();
      for (const source of ['qq', 'netease'] as const) {
        const results = await searchMusic(source, query, 1, auth, tokens).catch(() => null);
        song = results?.songs.find(s => sameRecording(s.name, s.singer, match));
        if (song) break;
      }
    }
    if (!song) throw new Error(`已识别「${title} · ${artist}」，未找到匹配曲目`);
    buildRecognizedTrack(song, samples, offsetMs);
    const record = await fetchAndCacheSong(song);
    await refreshLocalState();
    setAmbientListeningState('idle');
    navigateToLyric(record, offsetMs + performance.now() - anchor);
    showToast(`已对轨「${record.songName}」${fingerprintedMids.has(song.mid) ? '' : ' · 正在查找整曲音源'}`);
  };

  const handleStartHomeAmbientRecognize = async () => {
    if (ambientListeningState !== 'idle') {
      await cancelAmbientMicCapture();
      setAmbientListeningState('idle');
      return;
    }

    setAmbientRecognizedInfo('');
    setAmbientListeningState('recording');
    try {
      const { samples16k, recordStartPerfMs } = await captureAmbientMic16k(4200);
      setAmbientListeningState('recognizing');
      const offline = await identifyOffline(samples16k).catch(() => null);
      if (offline) {
        const record = await getCachedLyric(offline.songMid);
        setAmbientListeningState('idle');
        if (record) navigateToLyric(record, offline.offsetMs + performance.now() - recordStartPerfMs);
        showToast(`离线识曲「${offline.songName}」· ${offline.singer}${record ? '，已对轨' : '，尚未缓存歌词'}`);
        return;
      }
      if (!navigator.onLine) throw new Error('当前离线，未匹配到已缓存的整曲声纹');
      const match = await recognizeAmbientSongOnline(samples16k);
      if (!match) {
        setAmbientListeningState('idle');
        showToast('未能听清环境歌曲，请将手机麦克风靠近音响 4 秒重试', 'err');
        return;
      }

      await openRecognizedSongAndSync(
        match.title,
        match.artist,
        match.offsetMs,
        recordStartPerfMs,
        samples16k
      );
    } catch (err) {
      setAmbientListeningState('idle');
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('CANCELLED')) {
        showToast(msg || '环境听歌识曲失败', 'err');
      }
    }
  };

  // ==================== Online Song Search ====================
  const handleRunSearch = async (overrideQuery?: string, nextPage = 1) => {
    const q = (overrideQuery ?? searchQuery).trim();
    if (!q) {
      showToast('请输入要搜索的歌名、歌手或动漫名称', 'err');
      return;
    }
    if (overrideQuery !== undefined) {
      setSearchQuery(overrideQuery);
    }

    setIsSearching(true);
    setHasSearchedOnce(true);
    try {
      if (nextPage === 1) {
        setSearchResults([]);
        setSearchHasMore(false);
      }
      const res = await searchMusic(provider, q, nextPage, auth, tokens);
      setCandidates('candidates' in res && !!res.candidates);
      setSearchResults(prev => nextPage === 1 ? res.songs :
        [...new Map([...prev, ...res.songs].map(song => [song.mid, song])).values()]);
      setSearchPage(nextPage);
      setSearchHasMore(res.hasMore);
      if (nextPage === 1 && res.songs.length === 0) {
        showToast('未搜到匹配歌曲，请换个关键词试试', 'err');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '在线搜索失败', 'err');
    } finally {
      setIsSearching(false);
    }
  };

  // ==================== Custom Categories Actions ====================
  const ensureSongCachedForCategory = useCallback(
    async (song: SongItem) => {
      if (cachedMids.has(song.mid)) return;
      setIsCachingPickerSong(true);
      try {
        await fetchAndCacheSong(song, false);
        await refreshLocalState();
      } catch {
        // Still allow saving song metadata in category even if offline/instrumental
      } finally {
        setIsCachingPickerSong(false);
      }
    },
    [cachedMids, fetchAndCacheSong, refreshLocalState]
  );

  const handleCreateEmptyCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newCategoryName.trim();
    if (!name) return;
    try {
      const cat = await createCustomCategory(name);
      setNewCategoryName('');
      await refreshLocalState();
      showToast(`已创建新分类「${cat.name}」`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '创建分类失败', 'err');
    }
  };

  const handleCreateCategoryAndSaveSong = async (name: string, song: SongItem) => {
    const cat = await createCustomCategory(name, undefined, song);
    await refreshLocalState();
    await ensureSongCachedForCategory(song);
    showToast(`已新建分类「${cat.name}」并离线保存「${song.name}」`);
  };

  const handleToggleSongInCategory = async (categoryId: string, song: SongItem) => {
    const { category, added } = await toggleSongInCustomCategory(categoryId, song);
    await refreshLocalState();
    if (added) {
      await ensureSongCachedForCategory(song);
      showToast(`已存入「${category.name}」并离线保存假名歌词`);
    } else {
      showToast(`已从「${category.name}」移出`);
    }
  };

  // ==================== Playlist Import Actions ====================
  const fetchDemoPlaylist = async (): Promise<PlaylistRecord> => {
    const { songs } = await searchQQSongs('日漫主题曲', 1, 25);
    if (!songs.length) throw new Error('暂时无法加载示例歌曲，请稍后重试');
    return {
      id: 'demo-anime', disstid: 0, sourceType: 'demo', title: '日漫主题曲',
      creator: '示例歌单', coverUrl: '', description: '', songs, songCount: songs.length,
      importedAt: Date.now(), syncedAt: Date.now(),
    };
  };

  const handleImportByLink = async (demo = false) => {
    const target = linkInput.trim();
    if (!demo && !target) {
      showToast('请粘贴歌单链接或输入 QQ 音乐歌单 ID', 'err');
      return;
    }

    setIsImportingLink(true);
    try {
      const pl = demo ? await fetchDemoPlaylist() : await importMusic(target, auth, tokens);
      await savePlaylist(pl);
      await refreshLocalState();
      setLinkInput('');
      setHomeSection('playlists');
      showToast(pl.songCount > pl.songs.length
        ? `已导入 ${pl.songs.length}/${pl.songCount} 首，部分歌曲不可用或重复`
        : `已导入歌单「${pl.title}」（共 ${pl.songs.length} 首）`);
      navigateToPlaylist(pl.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入歌单失败', 'err');
    } finally {
      setIsImportingLink(false);
    }
  };

  const handlePasteClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) {
        setLinkInput(text.trim());
      } else {
        showToast('剪贴板为空，请手动长按粘贴链接', 'err');
      }
    } catch {
      showToast('请长按输入框手动粘贴分享链接', 'err');
    }
  };

  const handleDiscoverUserPlaylists = async () => {
    if (!auth.cookie && !auth.uin) {
      setShowAuthModal(true);
      return;
    }
    setIsLoadingUserPlaylists(true);
    try {
      const list = await fetchUserPlaylists(auth);
      setUserPlaylists(list);
      showToast(`成功读取到 ${list.length} 个账号歌单`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '读取账号歌单失败', 'err');
    } finally {
      setIsLoadingUserPlaylists(false);
    }
  };

  const handleImportUserBrief = async (brief: UserPlaylistBrief) => {
    const key = `${brief.tid}_${brief.dirid}`;
    setImportingBriefKey(key);
    try {
      const pl = await fetchQQPlaylist(
        {
          disstid: brief.tid,
          dirid: brief.dirid,
          sourceType: auth.cookie ? 'cookie' : 'uin',
        },
        auth
      );
      if (brief.isFavorite && pl.title.startsWith('歌单')) {
        pl.title = '我喜欢';
      }
      await savePlaylist(pl);
      await refreshLocalState();
      setHomeSection('playlists');
      showToast(`已导入「${pl.title}」（共 ${pl.songs.length} 首）`);
      navigateToPlaylist(pl.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入歌单失败', 'err');
    } finally {
      setImportingBriefKey(null);
    }
  };

  const handleOpenSong = async (song: SongItem) => {
    setLoadingSongMid(song.mid);
    try {
      const record = await fetchAndCacheSong(song, false);
      await refreshLocalState();
      navigateToLyric(record);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '获取歌词失败（请检查网络连接）', 'err');
    } finally {
      setLoadingSongMid(null);
    }
  };

  const handleStartBatchDownload = async () => {
    if (!activePlaylist || batchProgress?.active) return;
    const uncached = activePlaylist.songs.filter((s) => !cachedMids.has(s.mid));
    if (uncached.length === 0) {
      showToast('该歌单所有歌曲均已离线缓存');
      return;
    }

    batchAbortRef.current = false;
    const total = uncached.length;
    let done = 0;
    let succeeded = 0;
    let failed = 0;

    setBatchProgress({
      active: true,
      done: 0,
      total,
      succeeded: 0,
      failed: 0,
      currentSongName: uncached[0]?.name,
    });

    await initFuriganaEngine();

    let cursor = 0;
    const CONCURRENCY = 3;

    const worker = async () => {
      while (!batchAbortRef.current) {
        const idx = cursor++;
        if (idx >= uncached.length) break;
        const song = uncached[idx];

        setBatchProgress((prev) =>
          prev ? { ...prev, currentSongName: song.name } : prev
        );

        try {
          await fetchAndCacheSong(song, false);
          succeeded++;
          setCachedMids((prev) => {
            const next = new Set(prev);
            next.add(song.mid);
            return next;
          });
        } catch {
          failed++;
        } finally {
          done++;
          setBatchProgress({
            active: true,
            done,
            total,
            succeeded,
            failed,
            currentSongName: song.name,
          });
        }
      }
    };

    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
    await refreshLocalState();
    setBatchProgress(null);

    if (batchAbortRef.current) {
      showToast(`已暂停批量离线：已完成 ${succeeded} 首`);
    } else if (failed > 0) {
      showToast(`批量离线完成：成功 ${succeeded} 首，${failed} 首无歌词或纯音乐`);
    } else {
      showToast(`整单离线完成！共缓存 ${succeeded} 首假名与双语歌词`);
    }
  };

  const handleStopBatchDownload = () => {
    batchAbortRef.current = true;
  };

  const handleSyncActivePlaylist = async () => {
    if (!activePlaylist) return;
    setIsSyncingPlaylist(true);
    try {
      let updated: PlaylistRecord;
      if (activePlaylist.sourceType === 'demo') {
        updated = await fetchDemoPlaylist();
      } else if (['netease', 'apple', 'spotify'].includes(activePlaylist.sourceType)) {
        updated = await loadPlaylist(activePlaylist.id, tokens);
      } else {
        updated = await fetchQQPlaylist({
          disstid: activePlaylist.disstid,
          dirid: activePlaylist.dirid,
          sourceType: activePlaylist.sourceType,
        }, auth);
      }
      if (updated.songs.length < activePlaylist.songs.length && updated.songCount > updated.songs.length) {
        throw new Error('平台仅返回部分歌曲，已保留原有歌单');
      }
      updated.importedAt = activePlaylist.importedAt;
      await savePlaylist(updated);
      await refreshLocalState();
      showToast(`歌单已同步更新（共 ${updated.songs.length} 首，已保留全部离线词库）`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '同步歌单失败', 'err');
    } finally {
      setIsSyncingPlaylist(false);
    }
  };

  const handleDeleteActivePlaylist = async () => {
    if (!activePlaylist) return;
    await deletePlaylist(activePlaylist.id);
    await refreshLocalState();
    setActivePlaylistId(null);
    showToast(`已移除歌单「${activePlaylist.title}」（已离线单曲仍保留在离线词库）`);
  };

  const filteredOfflineMeta = useMemo(() => {
    const q = offlineSearch.trim().toLowerCase();
    if (!q) return offlineSongsMeta;
    return offlineSongsMeta.filter(
      (m) =>
        m.songName.toLowerCase().includes(q) ||
        m.singer.toLowerCase().includes(q) ||
        (m.albumName && m.albumName.toLowerCase().includes(q))
    );
  }, [offlineSongsMeta, offlineSearch]);

  // 1. Render Lyric Reader View (with Karaoke Auto-Scroll & Save to Category!)
  if (activeLyric) {
    const activeSongItem: SongItem = {
      mid: activeLyric.songMid,
      id: activeLyric.songId,
      name: activeLyric.songName,
      singer: activeLyric.singer,
      albumName: activeLyric.albumName || '',
      albumMid: activeLyric.albumMid || '',
      interval: activeLyric.durationSec,
    };

    return (
      <>
        <LyricReaderView
          key={activeLyric.songMid}
          record={activeLyric}
          settings={settings}
          isRefreshing={isRefreshingLyric}
          savedCategoryNames={songCategoriesMap.get(activeLyric.songMid) ?? []}
          initialAutoSync={initialAutoSync}
          onUpdateSettings={handleUpdateSettings}
          onOpenSaveCategory={() => setCategoryPickerSong(activeSongItem)}
          onNotify={showToast}
          onFingerprintChanged={refreshLocalState}
          isBuildingFingerprint={buildingMids.has(activeLyric.songMid)}
          hasFingerprint={fingerprintedMids.has(activeLyric.songMid)}
          onRecognized={(samples, offset) => buildRecognizedTrack(activeSongItem, samples, offset)}
          onSwitchToRecognizedSong={(title, artist, offset, anchor, samples) => {
            openRecognizedSongAndSync(title, artist, offset, anchor, samples).catch(err => {
              setAmbientListeningState('idle');
              showToast(err instanceof Error ? err.message : '切换识曲歌词失败', 'err');
            });
          }}
          onBack={() => setActiveLyric(null)}
          onCustomReadingChange={async (
            token: FuriganaToken,
            newReading: string | null,
            applyAll: boolean
          ) => {
            const updated = await updateSongCustomReading(activeLyric.songMid, {
              tokenId: token.id,
              surface: token.surface,
              reading: newReading,
              applyAllOccurrences: applyAll,
            });
            if (updated) {
              setActiveLyric(updated);
              showToast(
                newReading === null
                  ? `已恢复「${token.surface}」默认读音`
                  : `已将「${token.surface}」读音保存为「${newReading}」`
              );
            }
          }}
          onRefreshOnline={async () => {
            setIsRefreshingLyric(true);
            try {
              const refreshed = await fetchAndCacheSong(activeSongItem, true);
              setActiveLyric(refreshed);
              await refreshLocalState();
              showToast('已重新同步歌词（保留了你的自定义读音）');
            } catch (err) {
              showToast(err instanceof Error ? err.message : '刷新歌词失败', 'err');
            } finally {
              setIsRefreshingLyric(false);
            }
          }}
          onRemoveOffline={async () => {
            await deleteCachedLyric(activeLyric.songMid);
            await refreshLocalState();
            setActiveLyric(null);
            showToast('已从本地离线词库移除该歌曲');
          }}
        />
        {categoryPickerSong && (
          <CategoryPickerModal
            song={categoryPickerSong}
            categories={categories}
            isCachingSong={isCachingPickerSong}
            onToggleCategory={handleToggleSongInCategory}
            onCreateAndAdd={handleCreateCategoryAndSaveSong}
            onClose={() => setCategoryPickerSong(null)}
          />
        )}
        {toast && <ToastBanner text={toast.text} type={toast.type} />}
      </>
    );
  }

  // 2. Render Custom Category Detail View
  if (activeCategory) {
    return (
      <>
        <CategoryDetailView
          category={activeCategory}
          cachedMids={cachedMids}
          loadingSongMid={loadingSongMid}
          isBatchCaching={isBatchCachingCategory}
          onSelectSong={handleOpenSong}
          onRemoveSong={async (songMid) => {
            await removeSongFromCustomCategory(activeCategory.id, songMid);
            await refreshLocalState();
            showToast('已从该分类中移出');
          }}
          onRenameCategory={async (newName) => {
            await renameCustomCategory(activeCategory.id, newName);
            await refreshLocalState();
            showToast(`分类已重命名为「${newName}」`);
          }}
          onDeleteCategory={async () => {
            const title = activeCategory.name;
            await deleteCustomCategory(activeCategory.id);
            await refreshLocalState();
            setActiveCategoryId(null);
            showToast(`已删除分类「${title}」（已离线单曲仍保留在离线词库）`);
          }}
          onBatchCacheCategory={async () => {
            setIsBatchCachingCategory(true);
            let ok = 0;
            for (const s of activeCategory.songs) {
              if (cachedMids.has(s.mid)) continue;
              try {
                await fetchAndCacheSong(s, false);
                ok++;
              } catch {
                // Skip instrumental/missing
              }
            }
            await refreshLocalState();
            setIsBatchCachingCategory(false);
            showToast(`分类离线完成，新增离线 ${ok} 首`);
          }}
          onBack={() => setActiveCategoryId(null)}
        />
        {toast && <ToastBanner text={toast.text} type={toast.type} />}
      </>
    );
  }

  // 3. Render Playlist Detail View
  if (activePlaylist) {
    return (
      <>
        <PlaylistDetailView
          playlist={activePlaylist}
          fingerprintedMids={fingerprintedMids}
          onFingerprintSaved={mid => setFingerprintedMids(prev => new Set(prev).add(mid))}
          cachedMids={cachedMids}
          batchProgress={batchProgress}
          isSyncingPlaylist={isSyncingPlaylist}
          loadingSongMid={loadingSongMid}
          onSelectSong={handleOpenSong}
          onAddSongToCategory={(song) => setCategoryPickerSong(song)}
          onStartBatchDownload={handleStartBatchDownload}
          onStopBatchDownload={handleStopBatchDownload}
          onSyncPlaylist={handleSyncActivePlaylist}
          onDeletePlaylist={handleDeleteActivePlaylist}
          onBack={() => {
            if (batchProgress?.active) {
              batchAbortRef.current = true;
            }
            setActivePlaylistId(null);
          }}
        />
        {categoryPickerSong && (
          <CategoryPickerModal
            song={categoryPickerSong}
            categories={categories}
            isCachingSong={isCachingPickerSong}
            onToggleCategory={handleToggleSongInCategory}
            onCreateAndAdd={handleCreateCategoryAndSaveSong}
            onClose={() => setCategoryPickerSong(null)}
          />
        )}
        {toast && <ToastBanner text={toast.text} type={toast.type} />}
      </>
    );
  }

  // 4. Render Home View
  return (
    <div className="min-h-screen bg-page text-slate-100 flex flex-col">
      {/* Header */}
      <header
        className="sticky top-0 z-20 bg-panel/95 backdrop-blur-md border-b border-slate-800/80 px-4 pb-3"
        style={{ paddingTop: 'calc(var(--safe-top) + 12px)' }}
      >
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="/favicon.svg" alt="" className="w-9 h-9 shrink-0 rounded-[26%] shadow-md shadow-emerald-950/60" />
            <div className="min-w-0">
              <h1 className="text-base font-bold text-white tracking-tight truncate">
                假名歌词本
              </h1>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <span
                  className={`inline-block w-1.5 h-1.5 rounded-full ${
                    dictState === 'ready'
                      ? 'bg-emerald-400'
                      : dictState === 'error'
                      ? 'bg-rose-400'
                      : 'bg-amber-400 animate-pulse'
                  }`}
                />
                <span className="truncate">
                  {dictState === 'ready'
                    ? '离线注音引擎就绪 · 支持卡拉OK跟读'
                    : dictState === 'error'
                    ? '词典加载异常'
                    : '正在初始化本地日语词典...'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleStartHomeAmbientRecognize}
              className="flex items-center gap-1.5 rounded-full bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-slate-950 font-bold px-3 py-1.5 text-xs shadow-md shadow-emerald-950/50 transition"
            >
              <Mic className="w-3.5 h-3.5" />
              <span className="max-[349px]:sr-only">听歌识曲<span className="hidden sm:inline">对轨</span></span>
            </button>

            <button
              type="button"
              onClick={() => setShowAuthModal(true)}
              className={`flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium border transition ${
                auth.cookie
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-800/90 hover:bg-slate-800 border-slate-700 text-slate-200'
              }`}
            >
              <Cookie className="w-3.5 h-3.5" />
              <span className="max-[400px]:sr-only">{auth.cookie ? '已登录' : 'Cookie'}</span>
            </button>
            <AppSettings
              locked={dictionaryStatus.running || !!batchProgress || !!loadingSongMid || !!buildingMids.size ||
                isSyncingPlaylist || isImportingLink || !!importingBriefKey || isBatchCachingCategory || isCachingPickerSong}
              onClear={async group => {
                if (group === 'dictionary' || group === 'lyrics') {
                  setDictionaryStatus({ running: false, message: '', percent: 0 });
                }
                if (group === 'lyrics' || group === 'fingerprints') await refreshLocalState();
              }}
            />
          </div>
        </div>
      </header>

      <main
        className="max-w-3xl w-full mx-auto flex-1 px-4 pt-4 space-y-5"
        style={{ paddingBottom: 'calc(var(--safe-bottom) + 40px)' }}
      >
        {/* Top Action Card: Online Song Search | Playlist Link Import | Account Cookie Import */}
        <section className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 shadow-lg space-y-3.5">
          <div className="grid grid-cols-3 rounded-xl bg-slate-950 p-1 border border-slate-800/90 gap-1">
            <button
              type="button"
              onClick={() => setTopToolTab('search')}
              className={`flex items-center justify-center gap-1 py-2 rounded-lg text-xs font-semibold transition ${
                topToolTab === 'search'
                  ? 'bg-emerald-500 text-slate-950 shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              搜索歌曲
            </button>
            <button
              type="button"
              onClick={() => setTopToolTab('link')}
              className={`flex items-center justify-center gap-1 py-2 rounded-lg text-xs font-semibold transition ${
                topToolTab === 'link'
                  ? 'bg-emerald-500 text-slate-950 shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              歌单链接
            </button>
            <button
              type="button"
              onClick={() => setTopToolTab('account')}
              className={`flex items-center justify-center gap-1 py-2 rounded-lg text-xs font-semibold transition ${
                topToolTab === 'account'
                  ? 'bg-emerald-500 text-slate-950 shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              QQ 账号
            </button>
          </div>

          {topToolTab !== 'account' && <div className="space-y-2">
            {topToolTab === 'search' && (
              <div className="flex gap-1.5 text-xs flex-wrap" aria-label="搜索平台">
                {(Object.keys(providers) as Provider[]).map(key => (
                  <button key={key} disabled={isSearching} aria-pressed={provider === key}
                    onClick={() => {
                      setProvider(key);
                      setSearchResults([]);
                      setSearchHasMore(false);
                      setHasSearchedOnce(false);
                    }}
                    className={`px-2.5 py-2 rounded-lg border font-medium ${provider === key
                      ? 'bg-emerald-400/15 text-emerald-300 border-emerald-400/50'
                      : 'text-slate-300 border-slate-700'}`}>{providers[key]}</button>
                ))}
              </div>
            )}
            <p className="text-[11px] leading-relaxed text-slate-400">
              {topToolTab === 'link' ? '自动识别 QQ 音乐、网易云、Apple Music 和 Spotify。请粘贴完整歌单网址。'
                : provider === 'apple' ? '搜索日本区曲库，或粘贴 Apple Music 单曲链接。按歌曲信息匹配 QQ 音乐歌词。'
                : provider === 'spotify' ? '直接粘贴 Spotify 单曲链接可按标题查找 QQ 音乐候选。搜索 Spotify 曲库需令牌，歌词由 QQ 音乐匹配。'
                : provider === 'netease' ? '搜索网易云或粘贴单曲网址，优先读取网易云原文与翻译。'
                : '输入歌曲名或歌手。也可粘贴其他平台的单曲网址。'}
            </p>
            {(topToolTab === 'link' || provider === 'spotify' || tokens.spotify || tokens.apple) &&
              <details className="text-xs text-slate-400">
                <summary className="cursor-pointer text-sky-300 py-1">平台授权 · Spotify 搜索和歌单 / Apple Music 歌单</summary>
                <p className="py-2 leading-relaxed">仅在本次运行期间使用，关闭应用后需重新填写。请勿输入密码、Client Secret 或私钥。部分歌单受账号权限限制。</p>
                {(['spotify', 'apple'] as const).map(key => (
                  <label key={key} className="block my-2">
                    {key === 'apple' ? 'Apple Music Developer Token' : 'Spotify Access Token'}
                    <input type="password" autoComplete="off" spellCheck={false}
                      className="block mt-1 rounded-lg bg-slate-950 p-2 w-full text-slate-100"
                      value={tokens[key]} onChange={e => setTokens({ ...tokens, [key]: e.target.value.trim() })} />
                  </label>
                ))}
                <button onClick={() => setTokens({ apple: '', spotify: '' })} className="text-amber-300 py-1">清空本次授权</button>
              </details>}
          </div>}

          {/* TAB 1: Online Song Search + Save to Custom Category */}
          {topToolTab === 'search' && (
            <div className="space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleRunSearch(undefined, 1);
                }}
                className="flex gap-2"
              >
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    disabled={isSearching}
                    onChange={(e) => { setSearchQuery(e.target.value); setSearchHasMore(false); }}
                    placeholder="歌名、歌手或单曲链接"
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 pl-9 pr-3 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isSearching}
                  className="shrink-0 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-sm flex items-center gap-1.5 transition"
                >
                  {isSearching && searchPage === 1 ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    '搜索'
                  )}
                </button>
              </form>

              {/* Quick Artist Chips */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                <span className="text-[11px] text-slate-500 shrink-0">热搜：</span>
                {QUICK_SEARCH_TAGS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    disabled={isSearching} onClick={() => handleRunSearch(tag, 1)}
                    className="shrink-0 rounded-full bg-slate-950 hover:bg-slate-800 border border-slate-800 px-2.5 py-1 text-[11px] text-slate-300 transition"
                  >
                    {tag}
                  </button>
                ))}
              </div>

              {/* Search Results List */}
              {searchResults.length > 0 && (
                <div className="space-y-2 pt-1 max-h-96 overflow-y-auto pr-0.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-400 px-1">
                    <span>{candidates ? 'Spotify 仅返回标题，请选择正确的 QQ 音乐版本' :
                      providers[songProvider(searchResults[0].mid)] + ' · 点击歌曲查看歌词，点文件夹收藏'}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchResults([]);
                        setHasSearchedOnce(false);
                      }}
                      className="text-slate-500 hover:text-slate-300"
                    >
                      收起结果
                    </button>
                  </div>

                  {searchResults.map((song) => {
                    const isCached = cachedMids.has(song.mid);
                    const isLoading = loadingSongMid === song.mid;
                    const cover = getAlbumCoverUrl(song.albumMid);
                    const inCats = songCategoriesMap.get(song.mid) ?? [];

                    return (
                      <div
                        key={song.mid}
                        className="flex items-center gap-2.5 rounded-xl bg-slate-950/90 border border-slate-800/90 p-2.5"
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenSong(song)}
                          className="flex-1 min-w-0 text-left flex items-center gap-2.5"
                        >
                          <div className="w-11 h-11 rounded-lg bg-slate-800 overflow-hidden shrink-0 flex items-center justify-center border border-slate-700/50">
                            {cover ? (
                              <img
                                src={cover}
                                alt=""
                                loading="lazy"
                                onError={(e) => {
                                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                                }}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Music2 className="w-5 h-5 text-emerald-400" />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="text-xs sm:text-sm font-semibold text-slate-100 truncate">
                              {song.name}
                            </div>
                            {song.subtitle && (
                              <div className="text-[11px] text-emerald-400/80 truncate">
                                {song.subtitle}
                              </div>
                            )}
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-400 truncate mt-0.5">
                              <span className="truncate">{song.singer}</span>
                              {inCats.length > 0 && (
                                <span className="shrink-0 text-emerald-300 font-medium">
                                  · 📁 {inCats.join(', ')}
                                </span>
                              )}
                            </div>
                          </div>
                        </button>

                        <div className="shrink-0 flex items-center gap-1.5">
                          {isLoading ? (
                            <Loader2 className="w-4 h-4 text-emerald-400 animate-spin" />
                          ) : isCached ? (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] text-emerald-300">
                              <CheckCircle2 className="w-3 h-3" />
                              离线
                            </span>
                          ) : null}

                          <button
                            type="button"
                            onClick={() => setCategoryPickerSong(song)}
                            title="存入自建分类并离线保存"
                            className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium border transition ${
                              inCats.length > 0
                                ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                                : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                            }`}
                          >
                            <FolderPlus className="w-3.5 h-3.5" />
                            存入分类
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {searchHasMore && (
                    <button
                      type="button"
                      disabled={isSearching}
                      onClick={() => handleRunSearch(undefined, searchPage + 1)}
                      className="w-full py-2 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs text-emerald-400 font-medium"
                    >
                      {isSearching ? '加载中...' : '加载更多搜索结果'}
                    </button>
                  )}
                </div>
              )}

              {hasSearchedOnce && !isSearching && searchResults.length === 0 && (
                <p className="text-xs text-center text-slate-500 py-2">
                  没有找到相关曲目，请尝试输入日文原名或歌手名。
                </p>
              )}
            </div>
          )}

          {/* TAB 2: Playlist Link / ID Import */}
          {topToolTab === 'link' && (
            <div className="space-y-2.5">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={linkInput}
                  onChange={(e) => setLinkInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleImportByLink();
                  }}
                  placeholder="粘贴歌单链接或 QQ 歌单 ID"
                  className="flex-1 min-w-0 rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={handlePasteClipboard}
                  title="从剪贴板粘贴"
                  className="shrink-0 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs flex items-center gap-1"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  粘贴
                </button>
              </div>

              <button
                type="button"
                disabled={isImportingLink}
                onClick={() => handleImportByLink()}
                className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] disabled:opacity-50 text-slate-950 font-semibold py-2.5 text-sm transition"
              >
                {isImportingLink ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    正在解析歌单...
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4" />
                    导入歌单
                  </>
                )}
              </button>

              <div className="flex items-center justify-between pt-0.5 text-[11px] text-slate-400">
                <span>QQ 音乐支持分享口令和短链</span>
                <button
                  type="button"
                  disabled={isImportingLink}
                  onClick={() => handleImportByLink(true)}
                  className="text-emerald-400 hover:text-emerald-300 font-medium flex items-center gap-1"
                >
                  <Sparkles className="w-3 h-3" />
                  试一试日漫歌单示例
                </button>
              </div>
            </div>
          )}

          {/* TAB 3: Account Cookie / UIN Playlists Discovery */}
          {topToolTab === 'account' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-xs">
                <div className="min-w-0">
                  <span className="text-slate-400">当前状态：</span>
                  {auth.cookie ? (
                    <span className="text-emerald-400 font-medium">
                      Cookie 已配置 {auth.uin ? `(QQ: ${auth.uin})` : ''} · 支持私密与我喜欢
                    </span>
                  ) : auth.uin ? (
                    <span className="text-sky-300 font-medium">
                      仅配置 QQ 号 ({auth.uin}) · 可读公开歌单
                    </span>
                  ) : (
                    <span className="text-amber-300">未配置 QQ 号或 Cookie</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowAuthModal(true)}
                  className="shrink-0 ml-2 text-emerald-400 hover:text-emerald-300 font-semibold"
                >
                  {auth.cookie || auth.uin ? '修改' : '去配置'}
                </button>
              </div>

              <button
                type="button"
                disabled={isLoadingUserPlaylists}
                onClick={handleDiscoverUserPlaylists}
                className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold py-2.5 text-sm transition"
              >
                {isLoadingUserPlaylists ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    正在读取账号歌单...
                  </>
                ) : (
                  <>
                    <ListMusic className="w-4 h-4" />
                    读取我的自建歌单与「我喜欢」
                  </>
                )}
              </button>

              {userPlaylists.length > 0 && (
                <div className="max-h-60 overflow-y-auto space-y-1.5 pr-0.5">
                  {userPlaylists.map((bp) => {
                    const key = `${bp.tid}_${bp.dirid}`;
                    const already = playlists.some(
                      (p) =>
                        (bp.tid > 0 && p.disstid === bp.tid) ||
                        (!bp.tid && bp.dirid != null && p.dirid === bp.dirid)
                    );
                    const isBusy = importingBriefKey === key;

                    return (
                      <div
                        key={key}
                        className="flex items-center justify-between gap-2.5 rounded-xl bg-slate-950/90 border border-slate-800 px-3 py-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {bp.isFavorite ? (
                            <div className="w-8 h-8 rounded-lg bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0">
                              <Heart className="w-4 h-4 text-rose-400 fill-rose-400" />
                            </div>
                          ) : (
                            <div className="w-8 h-8 rounded-lg bg-slate-800 flex items-center justify-center shrink-0">
                              <ListMusic className="w-4 h-4 text-emerald-400" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-100 truncate">
                              {bp.title}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {bp.songCount > 0 ? `${bp.songCount} 首` : '点击导入曲目'}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleImportUserBrief(bp)}
                          className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                            already
                              ? 'bg-slate-800 text-emerald-300 border border-emerald-800/50'
                              : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                          }`}
                        >
                          {isBusy ? '导入中...' : already ? '更新' : '导入'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Bottom Library Tabs: Custom Categories | QQ Playlists | All Offline Lyrics */}
        <div className="flex items-center gap-4 border-b border-slate-800 pb-2 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setHomeSection('categories')}
            className={`shrink-0 flex items-center gap-1.5 text-sm font-bold pb-1 border-b-2 transition ${
              homeSection === 'categories'
                ? 'text-emerald-400 border-emerald-400'
                : 'text-slate-400 border-transparent hover:text-slate-200'
            }`}
          >
            <FolderHeart className="w-4 h-4" />
            自建分类 ({categories.length})
          </button>

          <button
            type="button"
            onClick={() => setHomeSection('playlists')}
            className={`shrink-0 flex items-center gap-1.5 text-sm font-bold pb-1 border-b-2 transition ${
              homeSection === 'playlists'
                ? 'text-emerald-400 border-emerald-400'
                : 'text-slate-400 border-transparent hover:text-slate-200'
            }`}
          >
            <ListMusic className="w-4 h-4" />
            歌单 ({playlists.length})
          </button>

          <button
            type="button"
            onClick={() => setHomeSection('offline')}
            className={`shrink-0 flex items-center gap-1.5 text-sm font-bold pb-1 border-b-2 transition ${
              homeSection === 'offline'
                ? 'text-emerald-400 border-emerald-400'
                : 'text-slate-400 border-transparent hover:text-slate-200'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            全部离线 ({offlineSongsMeta.length})
          </button>
        </div>

        {/* SECTION 1: Custom Categories (自建分类词本) */}
        {homeSection === 'categories' && (
          <div className="space-y-3">
            <form onSubmit={handleCreateEmptyCategory} className="flex gap-2">
              <input
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="新建歌词分类（例如：KTV必练 / 治愈慢歌 / 动漫OP）..."
                className="flex-1 min-w-0 rounded-xl bg-slate-900 border border-slate-800 px-3.5 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={!newCategoryName.trim()}
                className="shrink-0 flex items-center gap-1 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-semibold px-3.5 py-2 text-xs transition"
              >
                <FolderPlus className="w-4 h-4" />
                新建分类
              </button>
            </form>

            {categories.length === 0 ? (
              <div className="rounded-2xl bg-slate-900/40 border border-dashed border-slate-800 py-12 px-6 text-center space-y-2">
                <FolderHeart className="w-10 h-10 text-slate-600 mx-auto" />
                <p className="text-sm font-medium text-slate-300">
                  还没有自建分类
                </p>
                <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                  在上方先新建分类，或直接用顶部「搜索歌曲」搜到喜欢的日语歌后点「存入分类」，即可分门别类离线保存假名歌词。
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {categories.map((cat) => {
                  const cachedCnt = cat.songs.filter((s) => cachedMids.has(s.mid)).length;
                  const firstCover = getAlbumCoverUrl(cat.songs[0]?.albumMid);

                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => navigateToCategory(cat.id)}
                      className="w-full text-left flex items-center gap-3.5 rounded-2xl bg-slate-900/90 hover:bg-slate-800/90 active:scale-[0.995] border border-slate-800 p-3 transition shadow-sm"
                    >
                      <div className="w-13 h-13 rounded-xl bg-emerald-950/50 border border-emerald-800/40 overflow-hidden shrink-0 flex items-center justify-center">
                        {firstCover ? (
                          <img
                            src={firstCover}
                            alt=""
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).style.display = 'none';
                            }}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <FolderHeart className="w-6 h-6 text-emerald-400" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-bold text-slate-100 truncate">
                          {cat.name}
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          共 {cat.songs.length} 首 · 已离线 {cachedCnt} 首
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* SECTION 2: Imported QQ Music Playlists */}
        {homeSection === 'playlists' && (
          playlists.length === 0 ? (
            <div className="rounded-2xl bg-slate-900/40 border border-dashed border-slate-800 py-14 px-6 text-center space-y-2">
              <Music2 className="w-10 h-10 text-slate-600 mx-auto" />
              <p className="text-sm font-medium text-slate-300">
                还没有导入的歌单
              </p>
              <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                切换到上方「歌单链接」粘贴支持平台的歌单链接（或点击「试一试日漫歌单示例」），即可整单批量离线保存假名与翻译。
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {playlists.map((pl) => {
                const cachedCnt = pl.songs.filter((s) => cachedMids.has(s.mid)).length;
                return (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => navigateToPlaylist(pl.id)}
                    className="w-full text-left flex items-center gap-3.5 rounded-2xl bg-slate-900/90 hover:bg-slate-800/90 active:scale-[0.995] border border-slate-800 p-3 transition shadow-sm"
                  >
                    <div className="w-14 h-14 rounded-xl bg-slate-800 overflow-hidden shrink-0 flex items-center justify-center border border-slate-700/60">
                      {pl.coverUrl ? (
                        <img
                          src={pl.coverUrl}
                          alt=""
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.display = 'none';
                          }}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Music2 className="w-6 h-6 text-emerald-400" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-bold text-slate-100 truncate">
                        {pl.title}
                      </h3>
                      <p className="text-xs text-slate-400 truncate mt-0.5">
                        {providers[songProvider(pl.songs[0]?.mid || '')]} · {pl.creator} · {pl.songs.length} 首
                        {pl.songCount > pl.songs.length ? '（平台共 ' + pl.songCount + ' 首）' : ''}
                      </p>
                      <div className="mt-1.5 flex items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            cachedCnt === pl.songs.length && pl.songs.length > 0
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : cachedCnt > 0
                              ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          已离线 {cachedCnt} / {pl.songs.length}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )
        )}

        {/* SECTION 3: All Offline Cached Lyrics */}
        {homeSection === 'offline' && (
          <div className="space-y-3">
            {(offlineSongsMeta.length > 0 || dictionaryStatus.running) && (
              <div className="rounded-xl border border-slate-800 bg-slate-900 p-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-slate-100">离线音训读字典</div>
                    <p role="status" className="mt-1 text-xs text-slate-400">
                      {dictionaryStatus.running ? dictionaryStatus.message :
                        dictionaryStatus.message ? '上次检查 · ' + dictionaryStatus.message :
                        '新歌自动联网查字，旧歌可一键补全'}
                    </p>
                  </div>
                  <button type="button" onClick={fillOfflineDictionary}
                    className="shrink-0 rounded-lg bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-300">
                    {dictionaryStatus.running ? '停止' : '补全音训读'}
                  </button>
                </div>
                {dictionaryStatus.running && (
                  <progress className="mt-2 block h-1 w-full accent-emerald-400"
                    aria-label="音训读检查进度" value={dictionaryStatus.percent} max={100} />
                )}
              </div>
            )}
            {offlineSongsMeta.length > 0 && (
              <div className="relative">
                <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={offlineSearch}
                  onChange={(e) => setOfflineSearch(e.target.value)}
                  placeholder="在已离线词库中搜索歌名、歌手..."
                  className="w-full rounded-xl bg-slate-900 border border-slate-800 pl-9 pr-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
            )}

            {filteredOfflineMeta.length === 0 ? (
              <div className="rounded-2xl bg-slate-900/40 border border-dashed border-slate-800 py-12 px-6 text-center text-xs text-slate-400">
                暂无离线缓存的歌词。搜歌点开阅读、存入分类或整单离线保存后，断网也可在此随时查阅与跟读。
              </div>
            ) : (
              <div className="space-y-2">
                {filteredOfflineMeta.map((meta) => {
                  const cover = getAlbumCoverUrl(meta.albumMid);
                  const inCats = songCategoriesMap.get(meta.songMid) ?? [];
                  const asSongItem: SongItem = {
                    mid: meta.songMid,
                    id: meta.songId,
                    name: meta.songName,
                    singer: meta.singer,
                    albumName: meta.albumName || '',
                    albumMid: meta.albumMid || '',
                    interval: meta.durationSec,
                  };

                  return (
                    <div
                      key={meta.songMid}
                      className="flex items-center gap-2.5 rounded-xl bg-slate-900/85 border border-slate-800 p-2.5"
                    >
                      <button
                        type="button"
                        onClick={async () => {
                          const rec = await getCachedLyric(meta.songMid);
                          if (rec) navigateToLyric(rec);
                        }}
                        className="flex-1 min-w-0 text-left flex items-center gap-3"
                      >
                        <div className="w-11 h-11 rounded-lg bg-slate-800 overflow-hidden shrink-0 flex items-center justify-center border border-slate-700/50">
                          {cover ? (
                            <img
                              src={cover}
                              alt=""
                              loading="lazy"
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).style.display = 'none';
                              }}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <BookOpen className="w-5 h-5 text-emerald-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-slate-100 truncate">
                            {meta.songName}
                          </div>
                          <div className="text-xs text-slate-400 truncate mt-0.5 flex items-center gap-1.5">
                            <span className="truncate">
                              {meta.singer}
                              {inCats.length > 0 ? ` · 📁 ${inCats.join(', ')}` : ''}
                            </span>
                            {fingerprintedMids.has(meta.songMid) && (
                              <span className="shrink-0 inline-flex items-center gap-0.5 text-[10px] text-amber-400 font-semibold">
                                <Zap className="w-2.5 h-2.5" />
                                本地声纹
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setCategoryPickerSong(asSongItem)}
                        title="归入自建分类"
                        className="shrink-0 p-1.5 rounded-lg text-slate-400 hover:text-emerald-300 hover:bg-slate-800 transition"
                      >
                        <FolderPlus className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {showAuthModal && (
        <CookieAuthModal
          auth={auth}
          onSave={handleSaveAuth}
          onClose={() => setShowAuthModal(false)}
          onBackupImported={async (msg) => {
            await refreshLocalState();
            showToast(msg);
          }}
        />
      )}

      {categoryPickerSong && (
        <CategoryPickerModal
          song={categoryPickerSong}
          categories={categories}
          isCachingSong={isCachingPickerSong}
          onToggleCategory={handleToggleSongInCategory}
          onCreateAndAdd={handleCreateCategoryAndSaveSong}
          onClose={() => setCategoryPickerSong(null)}
        />
      )}

      {/* Ambient Listening Radar Modal */}
      {ambientListeningState !== 'idle' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-6">
          <div className="w-full max-w-xs rounded-3xl bg-slate-900 border border-slate-800 p-6 text-center space-y-5 shadow-2xl">
            <div className="relative w-20 h-20 mx-auto flex items-center justify-center">
              <span className="absolute inset-0 rounded-full bg-emerald-500/25 animate-ping" />
              <span className="absolute inset-2 rounded-full bg-emerald-500/20 animate-pulse" />
              <div className="relative w-14 h-14 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center shadow-lg">
                {ambientListeningState === 'recording' ? (
                  <Mic className="w-7 h-7" />
                ) : (
                  <Loader2 className="w-7 h-7 animate-spin" />
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-base font-bold text-white">
                {ambientListeningState === 'recording'
                  ? '正在聆听环境歌曲 (4秒)...'
                  : ambientListeningState === 'recognizing'
                  ? '正在本地提取声纹并匹配进度...'
                  : '正在拉取假名歌词并校准时间轴...'}
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                {ambientRecognizedInfo
                  ? `已识别：${ambientRecognizedInfo}`
                  : '优先离线识别。未命中时联网识曲，自动尝试缓存整曲声纹，仅保留声纹，不保存音频。'}
              </p>
            </div>

            <button
              type="button"
              onClick={async () => {
                await cancelAmbientMicCapture();
                setAmbientListeningState('idle');
              }}
              className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 py-2.5 text-xs font-medium text-slate-200 transition"
            >
              <X className="w-4 h-4" />
              取消识曲
            </button>
          </div>
        </div>
      )}

      {toast && <ToastBanner text={toast.text} type={toast.type} />}
    </div>
  );
}

const ToastBanner: React.FC<{ text: string; type: 'ok' | 'err' }> = ({ text, type }) => (
  <div
    className="fixed left-4 right-4 z-50 flex justify-center pointer-events-none"
    style={{ bottom: 'calc(var(--safe-bottom) + 96px)' }}
  >
    <div
      className={`pointer-events-auto max-w-md rounded-xl px-4 py-2.5 text-xs font-medium shadow-xl border backdrop-blur-md ${
        type === 'err'
          ? 'bg-rose-950/95 border-rose-700/70 text-rose-100'
          : 'bg-slate-900/95 border-emerald-500/50 text-emerald-200'
      }`}
    >
      {text}
    </div>
  </div>
);

export default App;
