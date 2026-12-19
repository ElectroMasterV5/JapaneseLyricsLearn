import {
  ArrowLeft,
  Check,
  CheckCircle2,
  CloudDownload,
  Edit3,
  FolderHeart,
  Loader2,
  Music2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { getAlbumCoverUrl } from '../services/qqmusic';
import type { CustomCategory, SongItem } from '../types/models';

interface Props {
  category: CustomCategory;
  cachedMids: Set<string>;
  loadingSongMid: string | null;
  isBatchCaching: boolean;
  onSelectSong: (song: SongItem) => void;
  onRemoveSong: (songMid: string) => Promise<void>;
  onRenameCategory: (newName: string) => Promise<void>;
  onDeleteCategory: () => Promise<void>;
  onBatchCacheCategory: () => Promise<void>;
  onBack: () => void;
}

export const CategoryDetailView: React.FC<Props> = ({
  category,
  cachedMids,
  loadingSongMid,
  isBatchCaching,
  onSelectSong,
  onRemoveSong,
  onRenameCategory,
  onDeleteCategory,
  onBatchCacheCategory,
  onBack,
}) => {
  const [query, setQuery] = useState('');
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameText, setRenameText] = useState(category.name);

  const cachedCount = useMemo(
    () => category.songs.filter((s) => cachedMids.has(s.mid)).length,
    [category.songs, cachedMids]
  );
  const uncachedCount = category.songs.length - cachedCount;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return category.songs;
    return category.songs.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.subtitle && s.subtitle.toLowerCase().includes(q)) ||
        s.singer.toLowerCase().includes(q)
    );
  }, [category.songs, query]);

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameText.trim()) return;
    await onRenameCategory(renameText.trim());
    setIsRenaming(false);
  };

  return (
    <div className="min-h-screen bg-[#0b1117] text-slate-100 flex flex-col">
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
            自建分类 · {category.name}
          </h1>

          <button
            type="button"
            onClick={() => {
              setRenameText(category.name);
              setIsRenaming((v) => !v);
            }}
            className="flex items-center gap-1 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200"
          >
            <Edit3 className="w-3.5 h-3.5" />
            改名
          </button>

          <button
            type="button"
            onClick={onDeleteCategory}
            title="删除该分类"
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
        <div className="rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900 to-teal-950/40 border border-slate-800 p-4 space-y-3">
          {isRenaming ? (
            <form onSubmit={handleRenameSubmit} className="flex items-center gap-2">
              <input
                type="text"
                autoFocus
                value={renameText}
                onChange={(e) => setRenameText(e.target.value)}
                className="flex-1 rounded-xl bg-slate-950 border border-emerald-500 px-3 py-2 text-sm text-white focus:outline-none"
              />
              <button
                type="submit"
                className="p-2 rounded-xl bg-emerald-500 text-slate-950 font-semibold"
              >
                <Check className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsRenaming(false)}
                className="p-2 rounded-xl bg-slate-800 text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <div className="flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                <FolderHeart className="w-7 h-7 text-emerald-400" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-bold text-white truncate">
                  {category.name}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  共收录 {category.songs.length} 首 · 已离线 {cachedCount} 首
                </p>
              </div>
            </div>
          )}

          {uncachedCount > 0 && (
            <button
              type="button"
              disabled={isBatchCaching}
              onClick={onBatchCacheCategory}
              className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold py-2 text-xs transition"
            >
              {isBatchCaching ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  正在离线缓存剩余曲目...
                </>
              ) : (
                <>
                  <CloudDownload className="w-3.5 h-3.5" />
                  一键离线缓存剩余 {uncachedCount} 首
                </>
              )}
            </button>
          )}
        </div>

        {category.songs.length > 0 && (
          <div className="relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="在此分类中筛选歌名、歌手..."
              className="w-full rounded-xl bg-slate-900 border border-slate-800 pl-9 pr-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="rounded-2xl bg-slate-900/40 border border-dashed border-slate-800 py-12 px-6 text-center text-xs text-slate-400">
            {category.songs.length === 0
              ? '该分类还是空的。你可以在「搜索歌曲」或任意歌单中点「存入分类」将喜欢的日语歌归入此处离线保存。'
              : '没有找到匹配的歌曲'}
          </div>
        ) : (
          <div className="space-y-2">
            {filtered.map((song, idx) => {
              const isCached = cachedMids.has(song.mid);
              const isLoading = loadingSongMid === song.mid;
              const cover = getAlbumCoverUrl(song.albumMid);

              return (
                <div
                  key={song.mid}
                  className="flex items-center gap-2 rounded-xl bg-slate-900/85 border border-slate-800/80 p-2.5"
                >
                  <button
                    type="button"
                    onClick={() => onSelectSong(song)}
                    className="flex-1 min-w-0 text-left flex items-center gap-3"
                  >
                    <span className="w-5 text-center text-xs font-mono text-slate-500 shrink-0">
                      {idx + 1}
                    </span>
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
                      <div className="text-sm font-semibold text-slate-100 truncate">
                        {song.name}
                      </div>
                      {song.subtitle && (
                        <div className="text-[11px] text-emerald-400/80 truncate">
                          {song.subtitle}
                        </div>
                      )}
                      <div className="text-xs text-slate-400 truncate mt-0.5">
                        {song.singer}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isLoading ? (
                      <Loader2 className="w-4 h-4 text-emerald-400 animate-spin" />
                    ) : isCached ? (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] text-emerald-300">
                        <CheckCircle2 className="w-3 h-3" />
                        已离线
                      </span>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => onRemoveSong(song.mid)}
                      title="从本分类移出"
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-950/40 transition"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
};
