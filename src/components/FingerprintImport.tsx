import { useEffect, useRef, useState } from 'react';
import type { SongItem } from '../types/models';
import { buildFingerprintFromAudioFile } from '../services/ambientSync';
import { saveLocalFingerprint } from '../services/db';
import { matchAudioName } from '../utils/fingerprintMatch';

interface Props {
  files: File[];
  songs: SongItem[];
  single: boolean;
  existing: Set<string>;
  onSaved: (mid: string) => void;
  onClose: () => void;
}

export function FingerprintImport({ files, songs, single, existing, onSaved, onClose }: Props) {
  const [targets, setTargets] = useState(() => files.map(file =>
    single ? songs[0].mid : matchAudioName(file.name, songs)
  ));
  const [overwrite, setOverwrite] = useState(single);
  const [results, setResults] = useState<Record<number, string>>({});
  const [progress, setProgress] = useState('');
  const stop = useRef(false);
  const [editing, setEditing] = useState<number | null>(null);
  useEffect(() => () => { stop.current = true; }, []);
  const busy = !!progress;
  const queue = targets.flatMap((mid, index) =>
    mid && results[index] !== '已保存' && (overwrite || !existing.has(mid)) ? [{ mid, index }] : []
  );
  const duplicate = new Set(queue.map(item => item.mid)).size !== queue.length;
  const saved = Object.values(results).filter(value => value === '已保存').length;

  async function start() {
    setEditing(null);
    stop.current = false;
    try {
      for (const [i, { mid, index }] of queue.entries()) {
        if (stop.current) break;
        const song = songs.find(s => s.mid === mid)!;
        setProgress(`正在提取 ${i + 1}/${queue.length} · ${song.name}`);
        try {
          const fp = await buildFingerprintFromAudioFile(files[index], {
            songMid: mid, songName: song.name, singer: song.singer,
          });
          await saveLocalFingerprint(fp);
          onSaved(mid);
          setResults(prev => ({ ...prev, [index]: '已保存' }));
        } catch (error) {
          const message = error instanceof Error ? error.message : '无法读取音频';
          setResults(prev => ({ ...prev, [index]: '失败 · ' + message }));
        }
        await new Promise(resolve => setTimeout(resolve, 30));
      }
    } finally {
      setProgress('');
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3">
      <section role="dialog" aria-modal="true" aria-label="缓存声纹"
        className="flex flex-col max-h-[90dvh] w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 text-sm">
        <div className="p-3 border-b border-slate-700">
          <h2 className="font-bold">核对声纹音源 · {files.length} 个文件</h2>
          <p className="mt-1 text-xs text-slate-400">按文件名匹配，可手动指定歌曲。仅在本机保存声纹。</p>
          {targets.some(mid => existing.has(mid)) && saved < files.length &&
            <label className="flex gap-2 mt-2 text-xs text-amber-300">
              <input type="checkbox" checked={overwrite} disabled={busy}
                onChange={e => setOverwrite(e.target.checked)} />
              更新所选歌曲已有的声纹
            </label>}
        </div>
        <div className="overflow-y-auto overscroll-contain p-3 space-y-3">
          {files.map((file, i) => (
            <div key={i}>
              <div className="break-all text-xs mb-1">{file.name}</div>
              {editing !== i ? (
                <button className="w-full bg-slate-800 text-left rounded-lg p-2 text-xs"
                  disabled={busy || single || results[i] === '已保存'} onClick={() => setEditing(i)}>
                  {(() => {
                    const song = songs.find(s => s.mid === targets[i]);
                    return song ? [song.name, song.singer, song.albumName].filter(Boolean).join(' · ') : '跳过 / 手动选择歌曲';
                  })()}
                  {!single && results[i] !== '已保存' && <span className="text-sky-300 ml-2">更改</span>}
                </button>
              ) : <select autoFocus aria-label={file.name} value={targets[i]} disabled={busy || results[i] === '已保存'}
                className="w-full bg-slate-800 rounded-lg p-2"
                onChange={e => {
                  const mid = e.target.value;
                  setEditing(null);
                  setTargets(prev => prev.map((v, j) => i === j ? mid : v));
                  setResults(prev => ({ ...prev, [i]: '' }));
                }}>
                <option value="">跳过 / 手动选择歌曲</option>
                {songs.map(song => <option key={song.mid} value={song.mid}>
                  {song.name} · {song.singer} {song.albumName} {existing.has(song.mid) ? '（已有声纹）' : ''}
                </option>)}
              </select>}
              <p className={results[i] === '已保存' ? 'text-emerald-300 text-xs' : 'text-xs text-amber-300 break-all'}>
                {results[i] || (!overwrite && existing.has(targets[i]) ? '已有声纹，将跳过' : '')}
              </p>
            </div>
          ))}
        </div>
        <div className="p-3 border-t border-slate-700 flex items-center gap-3 text-xs">
          <span className="flex-1 truncate">{progress || (duplicate ? '请勿重复指定同一首歌' : `已保存 ${saved} / ${files.length}`)}</span>
          {busy ? <button onClick={() => { stop.current = true; setProgress('完成当前曲目后停止'); }}>停止</button> :
            <>
              <button onClick={onClose} className="p-2">关闭</button>
              <button disabled={duplicate || !queue.length} onClick={start}
                className="rounded-lg bg-emerald-400 text-slate-950 font-bold p-2 disabled:opacity-40">
                {overwrite ? '缓存或更新' : '缓存'} {queue.length} 首
              </button>
            </>}
        </div>
      </section>
    </div>
  );
}
