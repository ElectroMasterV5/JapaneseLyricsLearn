import { Check, Cookie, Download, HelpCircle, Trash2, Upload, User, X } from 'lucide-react';
import React, { useRef, useState } from 'react';
import { exportFullBackupJson, importFullBackupJson } from '../services/db';
import { extractUinFromCookie, normalizeCookieInput } from '../services/qqmusic';
import type { AuthConfig } from '../types/models';

interface Props {
  auth: AuthConfig;
  onSave: (next: AuthConfig) => void;
  onClose: () => void;
  onBackupImported: (msg: string) => void;
}

export const CookieAuthModal: React.FC<Props> = ({
  auth,
  onSave,
  onClose,
  onBackupImported,
}) => {
  const [cookieInput, setCookieInput] = useState(auth.cookie);
  const [uinInput, setUinInput] = useState(auth.uin);
  const [showGuide, setShowGuide] = useState(false);
  const [backupMsg, setBackupMsg] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleCookieChange = (val: string) => {
    setCookieInput(val);
    const detectedUin = extractUinFromCookie(val);
    if (detectedUin) {
      setUinInput(detectedUin);
    }
  };

  const handleSave = () => {
    const cleanCookie = normalizeCookieInput(cookieInput);
    const finalUin = uinInput.trim() || extractUinFromCookie(cleanCookie);
    onSave({ cookie: cleanCookie, uin: finalUin });
    onClose();
  };

  const handleClear = () => {
    setCookieInput('');
    setUinInput('');
    onSave({ cookie: '', uin: '' });
  };

  const handleExport = async () => {
    try {
      const json = await exportFullBackupJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kanalyric-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setBackupMsg('离线歌单与词库备份已生成下载');
    } catch (err) {
      setBackupMsg(err instanceof Error ? err.message : '导出失败');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await importFullBackupJson(text);
      onBackupImported(
        `成功恢复 ${res.playlistsCount} 个歌单、${res.categoriesCount} 个自建分类与 ${res.lyricsCount} 首离线假名歌词`
      );
      onClose();
    } catch (err) {
      setBackupMsg(err instanceof Error ? err.message : '导入备份文件失败');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-0 sm:p-4">
      <div
        className="w-full max-w-lg rounded-t-2xl sm:rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl max-h-[90vh] overflow-y-auto"
        style={{ paddingBottom: 'calc(var(--safe-bottom) + 16px)' }}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 bg-slate-900/95 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Cookie className="w-5 h-5 text-emerald-400" />
            <h2 className="text-base font-semibold text-slate-100">
              账号 Cookie 与离线数据备份
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded-xl bg-emerald-950/40 border border-emerald-800/40 p-3.5 text-xs text-emerald-200/90 leading-relaxed">
            <strong>公开歌单无需配置 Cookie</strong>，直接粘贴歌单链接即可导入。
            <br />
            若需读取<strong>私密歌单</strong>、<strong>「我喜欢」</strong>或按账号一键列出全部自建歌单，可在下方填入 QQ 号或网页版 QQ 音乐 Cookie（仅保存在你手机本地）。
          </div>

          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-300 mb-1.5">
              <User className="w-3.5 h-3.5 text-emerald-400" />
              QQ 号（UIN，粘贴 Cookie 后会自动提取）
            </label>
            <input
              type="text"
              value={uinInput}
              onChange={(e) => setUinInput(e.target.value)}
              placeholder="输入 QQ 号以读取公开自建歌单"
              className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-300">
                QQ 音乐登录 Cookie（可选，支持标准字符串或 Cookie-Editor JSON）
              </label>
              <button
                type="button"
                onClick={() => setShowGuide((v) => !v)}
                className="flex items-center gap-1 text-xs text-emerald-400 hover:text-emerald-300"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                {showGuide ? '收起教程' : '如何获取？'}
              </button>
            </div>

            {showGuide && (
              <div className="mb-2.5 rounded-xl bg-slate-950 border border-slate-800 p-3 text-xs text-slate-300 space-y-1.5 leading-relaxed">
                <p>1. 在电脑浏览器打开 <code>https://y.qq.com</code> 并登录你的 QQ 音乐账号。</p>
                <p>2. 按 <code>F12</code> 打开开发者工具 → 切到 <strong>网络 (Network)</strong> 面板并刷新页面。</p>
                <p>3. 点击任意 <code>musicu.fcg</code> 请求 → 在请求标头 (Request Headers) 中复制整段 <code>Cookie</code> 值粘贴到下方即可（需包含 <code>uin</code> 与 <code>qm_keyst</code> 或 <code>qqmusic_key</code>）。</p>
              </div>
            )}

            <textarea
              rows={4}
              value={cookieInput}
              onChange={(e) => handleCookieChange(e.target.value)}
              placeholder="粘贴 y.qq.com 的 Cookie（含 uin=...; qm_keyst=...）"
              className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-xs font-mono text-slate-200 placeholder-slate-600 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleSave}
              className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold py-2.5 text-sm transition"
            >
              <Check className="w-4 h-4" />
              保存配置
            </button>
            {(auth.cookie || auth.uin || cookieInput || uinInput) && (
              <button
                type="button"
                onClick={handleClear}
                className="flex items-center justify-center gap-1 rounded-xl bg-slate-800 hover:bg-rose-950/60 text-slate-300 hover:text-rose-300 border border-slate-700 px-3.5 py-2.5 text-sm transition"
              >
                <Trash2 className="w-4 h-4" />
                清空
              </button>
            )}
          </div>

          <div className="border-t border-slate-800 pt-4 mt-4">
            <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2.5">
              离线词库与自定义假名备份
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleExport}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-750 border border-slate-700 py-2.5 text-xs font-medium text-slate-200 transition"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                导出离线备份 JSON
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-750 border border-slate-700 py-2.5 text-xs font-medium text-slate-200 transition"
              >
                <Upload className="w-3.5 h-3.5 text-sky-400" />
                恢复备份文件
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>
            {backupMsg && (
              <p className="mt-2 text-xs text-emerald-400">{backupMsg}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
