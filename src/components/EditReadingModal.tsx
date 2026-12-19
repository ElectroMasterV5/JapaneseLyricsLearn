import { Check, RotateCcw, Sparkles, X } from 'lucide-react';
import React, { useState } from 'react';
import type { FuriganaToken } from '../types/models';
import { kanaToRomaji, normalizeReadingInput } from '../utils/japanese';

interface Props {
  token: FuriganaToken;
  lineContext: string;
  occurrenceCount: number;
  onSave: (reading: string | null, applyAllOccurrences: boolean) => void;
  onClose: () => void;
}

export const EditReadingModal: React.FC<Props> = ({
  token,
  lineContext,
  occurrenceCount,
  onSave,
  onClose,
}) => {
  const [rawInput, setRawInput] = useState(token.reading ?? '');
  const [applyAll, setApplyAll] = useState(occurrenceCount > 1 && token.surface.length >= 1);

  const previewHiragana = normalizeReadingInput(rawInput);
  const previewRomaji = kanaToRomaji(previewHiragana);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(previewHiragana, applyAll);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-0 sm:p-4">
      <div
        className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl"
        style={{ paddingBottom: 'calc(var(--safe-bottom) + 16px)' }}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              手动修改汉字假名读音（当て字）
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-full text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="flex items-center justify-between rounded-xl bg-slate-950 border border-slate-800 p-3.5">
            <div>
              <div className="text-xs text-slate-400 mb-1">当前选中汉字</div>
              <div className="text-2xl font-bold text-white tracking-wide">
                {token.surface}
              </div>
              <div className="text-xs text-slate-500 mt-1 line-clamp-1">
                所在句：{lineContext}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-slate-400">标注预览</div>
              <div className="mt-1 inline-flex flex-col items-center px-3 py-1.5 rounded-lg bg-emerald-950/50 border border-emerald-800/50">
                <span className="text-xs text-emerald-300 font-medium">
                  {previewHiragana || '（无注音）'}
                </span>
                <span className="text-lg font-bold text-white leading-tight">
                  {token.surface}
                </span>
                {previewRomaji && (
                  <span className="text-[10px] text-slate-400 font-mono">
                    {previewRomaji}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              输入平假名、片假名，或直接输入罗马音（如 <code>sadame</code> → <code>さだめ</code>）
            </label>
            <input
              type="text"
              autoFocus
              value={rawInput}
              onChange={(e) => setRawInput(e.target.value)}
              placeholder="例如：さだめ / とわ / hoshi"
              className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3.5 py-2.5 text-base text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
            {token.defaultReading && (
              <p className="mt-1.5 text-xs text-slate-400">
                默认读音：<span className="text-slate-200">{token.defaultReading}</span>
                {token.source === 'qq-kana' && '（QQ音乐官方演唱假名）'}
                {token.source === 'kuromoji' && '（离线词典解析）'}
              </p>
            )}
          </div>

          {occurrenceCount > 1 && (
            <label className="flex items-center gap-2.5 rounded-xl bg-slate-950/70 border border-slate-800 px-3.5 py-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={applyAll}
                onChange={(e) => setApplyAll(e.target.checked)}
                className="w-4 h-4 accent-emerald-500 rounded"
              />
              <span className="text-xs text-slate-200">
                同时应用到本首歌内全部 <strong>{occurrenceCount}</strong> 处「{token.surface}」
              </span>
            </label>
          )}

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="submit"
              className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold py-2.5 text-sm transition"
            >
              <Check className="w-4 h-4" />
              保存并离线记忆
            </button>
            {(token.source === 'custom' || rawInput !== (token.defaultReading ?? '')) && (
              <button
                type="button"
                onClick={() => onSave(null, applyAll)}
                className="flex items-center justify-center gap-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 px-3.5 py-2.5 text-sm transition"
              >
                <RotateCcw className="w-4 h-4" />
                恢复默认
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
