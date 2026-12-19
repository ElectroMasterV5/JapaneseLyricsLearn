import { cacheFullTrack } from '../services/recognitionCache';
import { FingerprintImport } from "./FingerprintImport";
import {
  AudioWaveform,
  ArrowLeft,
  CheckCircle2,
  CloudDownload,
  FolderPlus,
  Loader2,
  Music2,
  PauseCircle,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { getAlbumCoverUrl } from '../services/qqmusic';
import type { PlaylistRecord, SongItem } from '../types/models';

export interface BatchDownloadProgress {
  active: boolean;
  done: number;
  total: number;
  succeeded: number;
  failed: number;
  currentSongName?: string;
}

interface Props {
  playlist: PlaylistRecord;
  fingerprintedMids: Set<string>;
  onFingerprintSaved: (mid: string) => void;
  cachedMids: Set<string>;
  batchProgress: BatchDownloadProgress | null;
  isSyncingPlaylist: boolean;
  loadingSongMid: string | null;
  onSelectSong: (song: SongItem) => void;
  onAddSongToCategory?: (song: SongItem) => void;
  onStartBatchDownload: () => void;
  onStopBatchDownload: () => void;
  onSyncPlaylist: () => void;
  onDeletePlaylist: () => void;
  onBack: () => void;
}

export const PlaylistDetailView: React.FC<Props> = ({
  playlist,
  fingerprintedMids,
  onFingerprintSaved,
  cachedMids,
  batchProgress,
  isSyncingPlaylist,
  loadingSongMid,
  onSelectSong,
  onAddSongToCategory,
  onStartBatchDownload,
  onStopBatchDownload,
  onSyncPlaylist,
  onDeletePlaylist,
  onBack,
}) => {
  const picker = React.useRef<HTMLInputElement>(null);
  const job = React.useRef<AbortController | null>(null);
  const [progress, setProgress] = useState('');
  const [summary, setSummary] = useState('');
  React.useEffect(() => () => job.current?.abort(), []);
  async function cacheOnline(queue: SongItem[], refresh = false) {
    if (job.current) return;
    const controller = new AbortController();
    job.current = controller;
    setSummary('');
    let saved = 0;
    let failed = 0;
    let reason = '';
    for (const [index, song] of queue.entries()) {
      if (controller.signal.aborted) break;
      setProgress(`${index + 1}/${queue.length} · ${song.name}`);
      try {
        await cacheFullTrack(song, { refresh, signal: controller.signal });
        saved++;
        onFingerprintSaved(song.mid);
      } catch (error) {
        if (controller.signal.aborted) break;
        failed++;
        reason = error instanceof Error ? error.message : '整曲缓存失败';
      }
    }
    job.current = null;
    setProgress('');
    setSummary(queue.length === 1 && failed ? reason :
      `${controller.signal.aborted ? '已停止 · ' : ''}已缓存 ${saved} 首 · 失败 ${failed} 首`);
  }
  const [files, setFiles] = useState<File[]>([]);
  const songs = useMemo(() => Array.from(new Map(playlist.songs.map(s => [s.mid, s])).values()), [playlist.songs]);
  const missing = songs.filter(s => !fingerprintedMids.has(s.mid));
  const [query, setQuery] = useState('');
  const [onlyCached, setOnlyCached] = useState(false);

  const cachedInPlaylistCount = useMemo(
    () => playlist.songs.filter((s) => cachedMids.has(s.mid)).length,
    [playlist.songs, cachedMids]
  );

  const uncachedCount = playlist.songs.length - cachedInPlaylistCount;

  const filteredSongs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return playlist.songs.filter((s) => {
      if (onlyCached && !cachedMids.has(s.mid)) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        (s.subtitle && s.subtitle.toLowerCase().includes(q)) ||
        s.singer.toLowerCase().includes(q) ||
        s.albumName.toLowerCase().includes(q)
      );
    });
  }, [playlist.songs, query, onlyCached, cachedMids]);

  return (
    <div className="min-h-screen bg-[#0b1117] text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header
        className="sticky top-0 z-20 bg-[#0f1720]/95 backdrop-blur-md border-b border-slate-800/80 px-4 pb-3"
        style={{ paddingTop: 'calc(var(--safe-top) + 10px)' }}
      >
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-2">
          <button
            onClick={onBack}
            className="p-2 -ml-2 rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 transition"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="flex-1 text-sm font-semibold truncate text-slate-100">
            {playlist.title}
          </h1>
          <button
            type="button"
            disabled={isSyncingPlaylist}
            onClick={onSyncPlaylist}
            title="同步最新歌单曲目"
            className="flex items-center gap-1 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncingPlaylist ? 'animate-spin' : ''}`} />
            同步
          </button>
          <button
            type="button"
            onClick={onDeletePlaylist}
            title="移除该歌单"
            className="p-2 rounded-xl text-slate-400 hover:text-rose-400 hover:bg-rose-950/40 transition"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main
        className="max-w-3xl w-full mx-auto flex-1 px-4 pt-4 space-y-4"
        style={{ paddingBottom: 'calc(var(--safe-bottom) + 40px)' }}
      >
        {/* Playlist Hero Card */}
        <div className="rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/40 border border-slate-800 p-4 shadow-lg">
          <div className="flex items-center gap-3.5">
            {playlist.coverUrl ? (
              <img
                src={playlist.coverUrl}
                alt={playlist.title}
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                }}
                className="w-18 h-18 rounded-xl object-cover bg-slate-800 shrink-0 border border-slate-700/60"
              />
            ) : (
              <div className="w-18 h-18 rounded-xl bg-emerald-950/70 border border-emerald-800/50 flex items-center justify-center shrink-0">
                <Music2 className="w-8 h-8 text-emerald-400" />
              </div>
            )}

            <div className="min-w-0 flex-1">
              <h2 className="text-base font-bold text-white leading-snug line-clamp-2">
                {playlist.title}
              </h2>
              <p className="text-xs text-slate-400 mt-1 truncate">
                创建者：{playlist.creator} · 共 {playlist.songs.length} 首
              </p>
              <div className="mt-2 flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                  <CheckCircle2 className="w-3 h-3" />
                  已离线 {cachedInPlaylistCount} / {playlist.songs.length} 首
                </span>
              </div>
            </div>
          </div>

          {/* Batch Offline Action / Progress */}
          <div className="mt-4">
            {batchProgress?.active ? (
              <div className="rounded-xl bg-slate-950/90 border border-emerald-800/50 p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-emerald-300 font-medium flex items-center gap-1.5 truncate">
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    正在离线注音 ({batchProgress.done}/{batchProgress.total})
                    {batchProgress.currentSongName ? `：${batchProgress.currentSongName}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={onStopBatchDownload}
                    className="shrink-0 flex items-center gap-1 text-amber-400 hover:text-amber-300 font-medium ml-2"
                  >
                    <PauseCircle className="w-4 h-4" />
                    暂停
                  </button>
                </div>
                <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-200"
                    style={{
                      width: `${
                        batchProgress.total > 0
                          ? Math.round((batchProgress.done / batchProgress.total) * 100)
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={uncachedCount === 0}
                onClick={onStartBatchDownload}
                className={`w-full flex items-center justify-center gap-2 rounded-xl py-2.5 px-4 text-sm font-semibold transition ${
                  uncachedCount === 0
                    ? 'bg-emerald-950/40 text-emerald-400/80 border border-emerald-800/40 cursor-default'
                    : 'bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] text-slate-950 shadow-md shadow-emerald-950/50'
                }`}
              >
                {uncachedCount === 0 ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    整张歌单歌词与假名注音已全部离线就绪
                  </>
                ) : (
                  <>
                    <CloudDownload className="w-4 h-4" />
                    一键离线保存整单假名+翻译（剩余 {uncachedCount} 首）
                  </>
                )}
              </button>
            )}
          </div>
          <input hidden multiple type="file" accept="audio/*,.mp3,.flac,.m4a,.wav,.ogg,.aac" ref={picker}
            onChange={e => {
              setFiles(Array.from(e.target.files ?? []));
              e.target.value = '';
            }} />
          <button disabled={!progress && !missing.length}
            onClick={() => progress ? job.current?.abort() : cacheOnline(missing)}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-sky-400/30 bg-sky-400/10 p-2.5 text-xs font-semibold text-sky-200">
            <AudioWaveform size={16} className="shrink-0" />
            <span className="truncate">{progress ? '停止缓存 · ' + progress :
              `联网缓存整曲声纹（已存 ${songs.length - missing.length}/${songs.length}）`}</span>
          </button>
          {summary && <p role="status" className="text-xs mt-2 text-amber-300">{summary}</p>}
          <p className="mt-2 text-[11px] text-slate-400">
            逐首读取公开音源，只存声纹，建议使用 Wi-Fi。无整曲音源时可
            <button disabled={!!progress} onClick={() => picker.current?.click()} className="text-sky-300 underline">选用本地音频</button>。
          </p>
        </div>
        {files.length > 0 && <FingerprintImport single={false} files={files} songs={songs}
          existing={fingerprintedMids} onSaved={onFingerprintSaved} onClose={() => setFiles([])} />}

        {/* Search & Offline Filter */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索歌名、番剧名、歌手..."
              className="w-full rounded-xl bg-slate-900 border border-slate-800 pl-9 pr-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>
          <button
            type="button"
            onClick={() => setOnlyCached((v) => !v)}
            className={`shrink-0 px-3 py-2 rounded-xl text-xs font-medium border transition ${
              onlyCached
                ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                : 'bg-slate-900 border-slate-800 text-slate-400'
            }`}
          >
            仅看已离线
          </button>
        </div>

        {/* Song List */}
        <div className="space-y-2">
          {filteredSongs.length === 0 ? (
            <div className="rounded-2xl bg-slate-900/50 border border-slate-800/80 py-12 text-center text-sm text-slate-400">
              没有找到匹配的歌曲
            </div>
          ) : (
            filteredSongs.map((song, idx) => {
              const isCached = cachedMids.has(song.mid);
              const isLoading = loadingSongMid === song.mid;
              const cover = getAlbumCoverUrl(song.albumMid);

              return (
                <div key={song.mid} className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onSelectSong(song)}
                  className="min-w-0 flex-1 text-left flex items-center gap-2 rounded-xl bg-slate-900/85 hover:bg-slate-800/90 active:scale-[0.995] border border-slate-800/80 p-2.5 transition"
                >
                  <div className="w-6 text-center text-xs font-mono text-slate-500 shrink-0">
                    {idx + 1}
                  </div>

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
                      <Music2 className="w-5 h-5 text-slate-500" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-slate-100 truncate">
                        {song.name}
                      </span>
                    </div>
                    {song.subtitle && (
                      <p className="text-[11px] text-emerald-400/80 truncate">
                        {song.subtitle}
                      </p>
                    )}
                    <p className="text-xs text-slate-400 truncate mt-0.5">
                      {song.singer}
                      {song.albumName ? ` · ${song.albumName}` : ''}
                    </p>
                  </div>

                  <div className="shrink-0 pl-1 flex items-center gap-1.5">
                    {isLoading ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-1 text-[11px] text-emerald-300">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        注音中
                      </span>
                    ) : isCached ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                        <CheckCircle2 className="w-3 h-3" />
                        已离线
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-500 px-1">
                        查看
                      </span>
                    )}
                    {onAddSongToCategory && (
                      <span
                        role="button"
                        tabIndex={0}
                        title="存入自建分类"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddSongToCategory(song);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.stopPropagation();
                            onAddSongToCategory(song);
                          }
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-300 hover:bg-slate-700/70 transition"
                      >
                        <FolderPlus className="w-4 h-4" />
                      </span>
                    )}
                  </div>
                </button>
                <button disabled={!!progress} onClick={() => cacheOnline([song], true)} title={song.name + ' · 联网缓存整曲声纹'}
                  className={`shrink-0 rounded-xl px-2 py-3 text-[11px] ${fingerprintedMids.has(song.mid) ? 'text-sky-300 bg-sky-400/10' : 'text-slate-400 bg-slate-900'}`}>
                  <AudioWaveform className="mx-auto mb-1" size={16} />
                  {fingerprintedMids.has(song.mid) ? '更新声纹' : '缓存声纹'}
                </button>
                </div>
              );
            })
          )}
        </div>
      </main>
    </div>
  );
};
