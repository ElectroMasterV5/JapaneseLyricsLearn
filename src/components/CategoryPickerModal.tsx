import { Check, FolderHeart, FolderPlus, Loader2, X } from 'lucide-react';
import React, { useState } from 'react';
import type { CustomCategory, SongItem } from '../types/models';

interface Props {
  song: SongItem;
  categories: CustomCategory[];
  isCachingSong: boolean;
  onToggleCategory: (categoryId: string, song: SongItem) => Promise<void>;
  onCreateAndAdd: (name: string, song: SongItem) => Promise<void>;
  onClose: () => void;
}

export const CategoryPickerModal: React.FC<Props> = ({
  song,
  categories,
  isCachingSong,
  onToggleCategory,
  onCreateAndAdd,
  onClose,
}) => {
  const [newName, setNewName] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    setBusyId('__create__');
    try {
      await onCreateAndAdd(trimmed, song);
      setNewName('');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-0 sm:p-4">
      <div
        className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl max-h-[85vh] flex flex-col"
        style={{ paddingBottom: 'calc(var(--safe-bottom) + 14px)' }}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <FolderHeart className="w-4 h-4 text-emerald-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-100 truncate">
              存入自建分类（自动离线保存假名歌词）
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-full text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto">
          <div className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">{song.name}</div>
              <div className="text-[11px] text-slate-400 truncate">{song.singer}</div>
            </div>
            {isCachingSong && (
              <span className="shrink-0 inline-flex items-center gap-1 text-[11px] text-emerald-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                正在离线缓存歌词...
              </span>
            )}
          </div>

          {/* Quick Create New Category & Save */}
          <form onSubmit={handleCreate} className="flex gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="新建分类名（如：KTV练唱 / YOASOBI）"
              className="flex-1 min-w-0 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              disabled={!newName.trim() || busyId === '__create__'}
              className="shrink-0 flex items-center gap-1 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 font-semibold px-3 py-2 text-xs transition"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              新建并存入
            </button>
          </form>

          {/* Existing Categories List */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-slate-400 px-0.5">
              选择已有分类（点击即可加入或移出）：
            </div>

            {categories.length === 0 ? (
              <div className="rounded-xl bg-slate-950/60 border border-dashed border-slate-800 py-6 text-center text-xs text-slate-500">
                还没有自建分类，在上方输入名称即可一键创建并离线保存该曲。
              </div>
            ) : (
              categories.map((cat) => {
                const inCat = cat.songs.some((s) => s.mid === song.mid);
                const busy = busyId === cat.id;

                return (
                  <button
                    key={cat.id}
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusyId(cat.id);
                      try {
                        await onToggleCategory(cat.id, song);
                      } finally {
                        setBusyId(null);
                      }
                    }}
                    className={`w-full flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition ${
                      inCat
                        ? 'bg-emerald-950/45 border-emerald-500/50 text-emerald-200'
                        : 'bg-slate-950/80 hover:bg-slate-800/80 border-slate-800 text-slate-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{cat.name}</div>
                      <div className="text-[11px] text-slate-400">
                        已收录 {cat.songs.length} 首
                      </div>
                    </div>
                    <div
                      className={`w-5 h-5 rounded-md flex items-center justify-center border shrink-0 ${
                        inCat
                          ? 'bg-emerald-500 border-emerald-500 text-slate-950'
                          : 'border-slate-600'
                      }`}
                    >
                      {inCat && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
