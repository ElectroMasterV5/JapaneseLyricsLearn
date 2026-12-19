import { useEffect, useRef, useState } from 'react';
import { Check, HardDrive, Palette, RefreshCw, Settings, X } from 'lucide-react';
import { applyTheme, loadTheme, palettes, themeKey, validColor, type Theme } from '../services/theme';
import { clearCache, formatSize, groups, measureStorage, type Clearable, type Group } from '../services/storage';

function Appearance() {
  const [theme, setTheme] = useState(loadTheme);
  const [failed, setFailed] = useState(false);
  function choose(next: Theme) {
    applyTheme(next);
    setTheme(next);
    try {
      localStorage.setItem(themeKey, JSON.stringify(next));
      setFailed(false);
    } catch { setFailed(true); }
  }
  return <section className="space-y-3">
    <div className="flex items-center gap-2 font-semibold">
      <Palette size={16} /> 界面配色
      <button className="ml-auto text-xs text-emerald-300" onClick={() => choose(palettes[0])}>恢复默认</button>
    </div>
    <div className="grid grid-cols-3 gap-2">
      {palettes.map(p => {
        const active = theme.accent === p.accent && theme.background === p.background;
        return <button key={p.name} aria-pressed={active} onClick={() => choose(p)}
          className="flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs text-white"
          style={{ background: p.background, borderColor: active ? p.accent : 'var(--color-slate-700)' }}>
          <span className="grid place-items-center rounded-full size-4 text-black" style={{ background: p.accent }}>
            {active && <Check size={12} />}
          </span>{p.name}
        </button>;
      })}
    </div>
    <div className="grid grid-cols-2 gap-2">
      {(['accent', 'background'] as const).map(key => <label key={key}
        className="flex items-center gap-2 rounded-xl bg-slate-800 p-2 text-xs">
        <input type="color" className="size-8 shrink-0" value={theme[key]} onChange={e => {
          if (validColor(e.target.value)) choose({ ...theme, [key]: e.target.value });
        }} />
        <span>{key === 'accent' ? '主色' : '背景色'}<span className="block text-slate-400">{theme[key]}</span></span>
      </label>)}
    </div>
    <p className="text-xs leading-relaxed text-slate-400">自动调整明暗以保持可读性。歌词页的浅色、纸张和跟唱颜色仍可独立设置。</p>
    {failed && <p role="alert" className="text-rose-300">存储空间不足，配色仅本次生效。</p>}
  </section>;
}

const removable: Clearable[] = ['fingerprints', 'timing', 'dictionary', 'lyrics'];
const protectedGroups: Group[] = ['edited', 'playlists', 'categories'];

type Props = { locked: boolean; onClear: (group: Clearable) => Promise<void> };

function Storage({ locked, onClear }: Props) {
  const [data, setData] = useState<Awaited<ReturnType<typeof measureStorage>>>();
  const [confirm, setConfirm] = useState<Clearable>();
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  async function scan() {
    try { setData(await measureStorage()); }
    catch { setData(undefined); setMessage('统计失败，请重试'); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    const frame = requestAnimationFrame(() => void scan());
    return () => cancelAnimationFrame(frame);
  }, []);
  async function remove(group: Clearable) {
    setBusy(true);
    setConfirm(undefined);
    setMessage('正在清理…');
    try {
      await clearCache(group);
      await onClear(group);
      setMessage('已清理' + groups[group][0]);
      await scan();
    } catch {
      setMessage('清理或刷新失败，请重新统计');
      setBusy(false);
    }
  }
  const total = data && Object.values(data.stats).reduce((sum, entry) => sum + entry.size, 0);
  return <section className="space-y-2 border-t border-slate-700 pt-4">
    <div className="flex items-center gap-2 font-semibold">
      <HardDrive size={16} /> 本地空间
      <span className="ml-auto text-emerald-300">{total !== undefined && '约 ' + formatSize(total)}</span>
      <button aria-label="重新统计" disabled={busy} className="p-2" onClick={() => { setBusy(true); setConfirm(undefined); setMessage(''); void scan(); }}>
        <RefreshCw size={15} className={busy ? 'animate-spin' : ''} />
      </button>
    </div>
    <p className="text-xs text-slate-400">按数据内容估算，不含应用安装包、系统缓存和数据库开销。</p>
    <p aria-live="polite" className="text-xs text-amber-300">{message || (busy ? '正在统计…' : locked ? '有任务进行中，完成后可清理' : '')}</p>
    {data && <>
      {removable.map(key => {
        const { count, size } = data.stats[key];
        return <div key={key} className="rounded-xl bg-slate-900 px-3 py-2">
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <div className="font-medium">{groups[key][0]}</div>
              <div className="text-xs text-slate-400">{key === 'dictionary' ? count + ' 字 · 待查 ' + data.pending : count + ' 首'} · {formatSize(size)}</div>
            </div>
            <button disabled={busy || locked || !size} aria-label={'清理' + groups[key][0]}
              className="rounded-lg bg-slate-800 px-3 py-2 text-xs text-rose-300 disabled:opacity-40"
              onClick={() => setConfirm(key)}>清理</button>
          </div>
          <div className="mt-2 h-1 rounded-full bg-slate-800">
            <div className="h-full rounded-full bg-emerald-400" style={{ width: size / (total || 1) * 100 + '%' }} />
          </div>
          {confirm === key && <div className="pt-3 text-xs leading-relaxed">
            <p>{groups[key][1]} 清理后无法撤销。</p>
            <div className="mt-2 flex justify-end gap-2">
              <button className="px-3" onClick={() => setConfirm(undefined)}>取消</button>
              <button className="rounded-lg bg-rose-400 px-3 py-2 font-bold text-black" disabled={locked || busy}
                onClick={() => remove(key)}>确认清理</button>
            </div>
          </div>}
        </div>;
      })}
      <p className="pt-2 text-xs text-slate-400">以下内容保留，可在对应列表中管理</p>
      {protectedGroups.map(key => <div key={key} className="flex justify-between text-xs text-slate-300">
        <span>{groups[key][0]} · {data.stats[key].count}</span>{formatSize(data.stats[key].size)}
      </div>)}
    </>}
  </section>;
}

export function AppSettings(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return <>
    <button aria-label="外观与存储" className="p-1.5 rounded-full bg-slate-800 text-slate-200" onClick={() => {
      setOpen(true);
      dialog.current?.showModal();
    }}><Settings size={18} /></button>
    <dialog ref={dialog} aria-label="外观与存储" onClose={() => setOpen(false)}
      className="m-auto w-[94vw] max-w-md max-h-[85dvh] rounded-3xl border border-slate-700 bg-page text-sm text-slate-100 backdrop:bg-black/70 overscroll-contain">
      {open && <>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-800 bg-panel px-4 py-2">
          <h2 className="font-bold text-base">外观与存储</h2>
          <button aria-label="关闭设置" className="p-2" onClick={() => dialog.current?.close()}><X size={18} /></button>
        </div>
        <div className="space-y-4 p-4"><Appearance /><Storage {...props} /></div>
      </>}
    </dialog>
  </>;
}
