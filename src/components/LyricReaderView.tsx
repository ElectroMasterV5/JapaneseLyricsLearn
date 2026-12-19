import { useReadingColors } from './useReadingColors';
import {
  ArrowLeft,
  AudioWaveform,
  CheckCircle2,
  ExternalLink,
  FolderPlus,
  Loader2,
  LocateFixed,
  Mic,
  Minus,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildFingerprintFromAudioFile,
  cancelAmbientMicCapture,
  captureAmbientMic16k,
  fingerprintInBackground,
  recognizeAmbientSongOnline,
} from '../services/ambientSync';
import {
  deleteLocalFingerprint,
  getLocalFingerprint,
  saveLocalFingerprint,
} from '../services/db';
import { openSong, providers, songProvider } from '../services/music';
import { LYRIC_COLORS } from '../types/models';
import type {
  CachedLyricRecord,
  FuriganaToken,
  ReaderSettings,
} from '../types/models';
import {
  matchAgainstLocalFingerprint,
  type LocalSongFingerprintRecord,
} from '../utils/acousticEngine';
import { prepareKaraoke } from '../utils/wordTiming';
import { karaokeRows, lyricPosition } from '../utils/karaoke';
import { cacheFullTrack, sameRecording, validateFullTrack } from '../services/recognitionCache';
import { EditReadingModal } from './EditReadingModal';

export interface AutoSyncCommand {
  targetMs: number;
  token: number;
}

interface Props {
  record: CachedLyricRecord;
  settings: ReaderSettings;
  isRefreshing: boolean;
  savedCategoryNames: string[];
  initialAutoSync?: AutoSyncCommand | null;
  onUpdateSettings: (next: ReaderSettings) => void;
  onCustomReadingChange: (
    token: FuriganaToken,
    newReading: string | null,
    applyAllOccurrences: boolean
  ) => Promise<void>;
  onOpenSaveCategory: () => void;
  onRefreshOnline: () => Promise<void>;
  onRemoveOffline: () => Promise<void>;
  onNotify: (msg: string, type?: 'ok' | 'err') => void;
  onSwitchToRecognizedSong?: (
    title: string,
    artist: string,
    offsetMs: number, anchor: number, samples: Int16Array
  ) => void;
  isBuildingFingerprint: boolean;
  hasFingerprint: boolean;
  onRecognized: (samples: Int16Array, offset: number) => void;
  onFingerprintChanged?: () => void;
  onBack: () => void;
}

function formatMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const SPEED_OPTIONS = [0.75, 1.0, 1.25] as const;

export const LyricReaderView: React.FC<Props> = ({
  record,
  settings,
  isRefreshing,
  savedCategoryNames,
  initialAutoSync,
  onUpdateSettings,
  onCustomReadingChange,
  onOpenSaveCategory,
  onRefreshOnline,
  onRemoveOffline,
  onNotify,
  onSwitchToRecognizedSong,
  isBuildingFingerprint, hasFingerprint, onRecognized,
  onFingerprintChanged,
  onBack,
}) => {
  const [showStyleDrawer, setShowStyleDrawer] = useState(false);
  const [editingTarget, setEditingTarget] = useState<{
    token: FuriganaToken;
    lineText: string;
  } | null>(null);

  // ==================== Local Offline Fingerprint State ====================
  const [localFp, setLocalFp] = useState<LocalSongFingerprintRecord | null>(null);
  const [isExtractingFp, setIsExtractingFp] = useState(false);
  const [syncStage, setSyncStage] = useState<'idle' | 'recording' | 'matching'>('idle');
  const audioFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    getLocalFingerprint(record.songMid).then(fp => {
      if (active) setLocalFp(fp);
    }).catch(() => { if (active) setLocalFp(null); });
    return () => { active = false; };
  }, [record.songMid, hasFingerprint, isBuildingFingerprint]);

  const [remaining, setRemaining] = useState<number | null>(null);
  const captureJob = useRef<AbortController | null>(null);
  useEffect(() => () => { captureJob.current?.abort(); }, [record.songMid]);

  const listenFullTrack = async () => {
    const duration = record.durationSec;
    if (!duration || duration <= 30 || duration > 600 || captureJob.current) return;
    if (!window.confirm('请把歌曲暂停在开头，确认后立即从头外放。将使用麦克风听完整首（' +
      formatMs(duration * 1000) + '），请保持页面打开，不要暂停或跳转。只在本机生成声纹，不保存或上传原始录音。')) return;
    const job = new AbortController();
    captureJob.current = job;
    const began = performance.now();
    setRemaining(duration);
    const timer = window.setInterval(() => {
      setRemaining(Math.max(1, duration - Math.floor((performance.now() - began) / 1000)));
    }, 500);
    const cancel = () => {
      window.clearInterval(timer);
      void cancelAmbientMicCapture();
    };
    const onHide = () => { if (document.hidden) job.abort(); };
    job.signal.addEventListener('abort', cancel);
    document.addEventListener('visibilitychange', onHide);
    try {
      const { samples16k } = await captureAmbientMic16k(duration * 1000, job.signal);
      if (job.signal.aborted) return;
      window.clearInterval(timer);
      setRemaining(0);
      const fp = await fingerprintInBackground({
        songMid: record.songMid, songName: record.songName, singer: record.singer,
      }, samples16k);
      if (job.signal.aborted) return;
      validateFullTrack(fp, duration);
      await saveLocalFingerprint(fp);
      setLocalFp(fp);
      onFingerprintChanged?.();
      onNotify('已按整首外放生成本地声纹');
    } catch (error) {
      if (!job.signal.aborted) onNotify(error instanceof Error ? error.message : '整曲录制失败', 'err');
    } finally {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onHide);
      captureJob.current = null;
      setRemaining(null);
    }
  };

  const handleCacheFullTrack = async () => {
    setIsExtractingFp(true);
    try {
      const full = await cacheFullTrack({
        mid: record.songMid, id: record.songId, name: record.songName, singer: record.singer,
        interval: record.durationSec, albumName: record.albumName || '', albumMid: record.albumMid || '',
      }, { refresh: true });
      setLocalFp(full);
      onFingerprintChanged?.();
      onNotify('已缓存整曲声纹，可从任意位置离线识别');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '无法缓存整曲声纹', 'err');
    } finally {
      setIsExtractingFp(false);
    }
  };

  // ==================== Karaoke Timeline Auto-Scroll State ====================
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentMs, setCurrentMs] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [userScrollPausedUntil, setUserScrollPausedUntil] = useState(0);

  const lineElsRef = useRef<Record<number, HTMLDivElement | null>>({});
  const playAnchorRef = useRef<{ wallTime: number; mediaMs: number }>({
    wallTime: 0,
    mediaMs: 0,
  });
  const isProgrammaticScrollRef = useRef(false);

  const visibleLines = useMemo(() => {
    const lines = settings.hideMetaLines ? record.lines.filter(l => !l.isMeta) : record.lines;
    return prepareKaraoke(lines);
  }, [record.lines, settings.hideMetaLines]);
  const timedCount = useMemo(() => visibleLines.filter(l => l.wordCues?.length).length, [visibleLines]);

  const totalDurationMs = useMemo(() => {
    const lastLineMs =
      record.lines.length > 0 ? record.lines[record.lines.length - 1].timeMs : 0;
    const fromRecord = (record.durationSec ?? 0) * 1000;
    const fromFp = localFp?.durationMs ?? 0;
    return Math.max(fromRecord, fromFp, lastLineMs + 14000, 30000);
  }, [record.lines, record.durationSec, localFp]);

  const seekToMs = (targetMs: number, autoPlay?: boolean) => {
    const clamped = Math.max(0, Math.min(totalDurationMs, targetMs));
    setCurrentMs(clamped);
    playAnchorRef.current = {
      wallTime: performance.now(),
      mediaMs: clamped,
    };
    setUserScrollPausedUntil(0);
    if (autoPlay) {
      setIsPlaying(true);
    }
  };

  // Reset timeline when switching songs, or jump immediately if opened via Home Ambient Recognition!
  useEffect(() => {
    if (initialAutoSync && initialAutoSync.token > 0) {
      const clamped = Math.max(0, Math.min(totalDurationMs, initialAutoSync.targetMs));
      setCurrentMs(clamped);
      playAnchorRef.current = {
        wallTime: performance.now(),
        mediaMs: clamped,
      };
      setUserScrollPausedUntil(0);
      setIsPlaying(true);
    } else {
      setIsPlaying(false);
      setCurrentMs(0);
      setUserScrollPausedUntil(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record.songMid, initialAutoSync?.token]);

  // High-precision animation clock while playing
  useEffect(() => {
    if (!isPlaying) return;
    playAnchorRef.current = {
      wallTime: performance.now(),
      mediaMs: currentMs,
    };

    let rafId = 0;
    const tick = () => {
      const now = performance.now();
      const elapsed =
        (now - playAnchorRef.current.wallTime) * playbackRate +
        playAnchorRef.current.mediaMs;

      if (elapsed >= totalDurationMs) {
        setCurrentMs(totalDurationMs);
        setIsPlaying(false);
        return;
      }
      setCurrentMs(elapsed);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, playbackRate, totalDurationMs]);

  // ==================== Acoustic Microphone Timeline Alignment ====================
  const handleAcousticSync = async () => {
    if (syncStage !== 'idle') {
      await cancelAmbientMicCapture();
      setSyncStage('idle');
      return;
    }

    setSyncStage('recording');
    try {
      // 3.6s is plenty for local constellation voting; 4.2s for online Shazam match
      const captureMs = localFp ? 3600 : 4200;
      const { samples16k, recordStartPerfMs } = await captureAmbientMic16k(captureMs);
      setSyncStage('matching');

      // 1. Priority: Pure Offline Local Fingerprint Match (< 15ms, works in Airplane Mode!)
      if (localFp) {
        const localRes = matchAgainstLocalFingerprint(localFp, samples16k);
        if (localRes.matched) {
          const compensatedMs =
            localRes.offsetMs + (performance.now() - recordStartPerfMs);
          seekToMs(compensatedMs, true);
          onNotify(
            `⚡ 本地声纹离线对轨成功 → ${formatMs(compensatedMs)}（命中 ${localRes.votes} 特征点）`
          );
          setSyncStage('idle');
          return;
        }
      }

      // 2. Online zero-key Shazam acoustic offset match
      if (!navigator.onLine) throw new Error('当前离线，未匹配到本曲的整曲声纹');
      const onlineRes = await recognizeAmbientSongOnline(samples16k);
      if (!onlineRes) {
        onNotify(
          localFp
            ? '未匹配到当前歌曲声纹，请将手机靠近音源并避开嘈杂人声重试'
            : '未能识别出环境歌曲，请将手机靠近音响重试',
          'err'
        );
        setSyncStage('idle');
        return;
      }

      const compensatedMs =
        onlineRes.offsetMs + (performance.now() - recordStartPerfMs);

      if (sameRecording(record.songName, record.singer, onlineRes) || !onSwitchToRecognizedSong) {
        onRecognized(samples16k, onlineRes.offsetMs);
        seekToMs(compensatedMs, true);
        onNotify(`🎤 听音对轨成功 → ${formatMs(compensatedMs)}（${onlineRes.title}）`);
      } else {
        setSyncStage('idle');
        onSwitchToRecognizedSong(onlineRes.title, onlineRes.artist, onlineRes.offsetMs, recordStartPerfMs, samples16k);
        return;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('CANCELLED')) {
        onNotify(msg || '麦克风对轨失败', 'err');
      }
    } finally {
      setSyncStage('idle');
    }
  };

  // Import local audio file (.mp3 / .flac / .m4a / .wav) to deploy ~90KB offline fingerprint
  const handleDeployAudioFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsExtractingFp(true);
    try {
      const fp = await buildFingerprintFromAudioFile(file, {
        songMid: record.songMid,
        songName: record.songName,
        singer: record.singer,
      });
      await saveLocalFingerprint(fp);
      setLocalFp(fp);
      onFingerprintChanged?.();
      const approxKb = Math.round(((fp.hashesB64.length + fp.timesMsB64.length) * 3) / 4 / 1024);
      onNotify(
        `⚡ 本地离线声纹部署完成（提取 ${fp.hashCount} 个声纹点，仅占 ${approxKb} KB，断网也可听音对轨！）`
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? `提取声纹失败: ${err.message}` : '解码该音频文件失败',
        'err'
      );
    } finally {
      setIsExtractingFp(false);
    }
  };

  const handleRemoveLocalFp = async () => {
    await deleteLocalFingerprint(record.songMid);
    setLocalFp(null);
    onFingerprintChanged?.();
    onNotify('已移除本曲的本地离线声纹数据');
  };

  // Determine currently active line index & intra-line karaoke sweep progress (0..1)
  const { activeVisiblePos, lineProgress } = lyricPosition(visibleLines, currentMs, totalDurationMs);
  const currentLine = visibleLines[activeVisiblePos];
  const { ktv } = settings;
  const readingInfo = useReadingColors(record.lines, settings.colorReadings && settings.showFurigana);
  const readingClass = settings.theme === 'dark'
    ? { on: 'text-sky-300', kun: 'text-emerald-300', special: 'text-purple-300', unknown: 'text-slate-300' }
    : { on: 'text-blue-700', kun: 'text-emerald-700', special: 'text-purple-700', unknown: 'text-slate-600' };
  const palette = LYRIC_COLORS.find(c => c.id === settings.lyricColor) ?? LYRIC_COLORS[0];
  const tone = settings.theme === 'dark' ? 'dark' : 'light';
  const color = palette[tone];
  const positions = useMemo(() => visibleLines.map((_, i) => i), [visibleLines]);
  const rows = ktv ? karaokeRows(activeVisiblePos, visibleLines.length) : positions;
  const stage = useRef<HTMLElement>(null);

  // Fit both rows after rotation, changes to annotations and line breaks.
  React.useLayoutEffect(() => {
    const el = stage.current;
    if (!ktv || !el) return;
    const fit = () => {
      for (const row of el.querySelectorAll<HTMLElement>('.ktv-row')) {
        let size = settings.fontSize * 1.6;
        row.style.fontSize = size + 'px';
        while (size > 12 && (row.scrollHeight > row.clientHeight || row.scrollWidth > row.clientWidth)) {
          size = Math.max(12, size - 1);
          row.style.fontSize = size + 'px';
        }
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeVisiblePos, ktv, settings, visibleLines]);

  const isUserScrollHolding = userScrollPausedUntil > 0;

  useEffect(() => {
    if (ktv) return;
    if (Date.now() < userScrollPausedUntil) {
      const timer = window.setTimeout(() => setUserScrollPausedUntil(0), userScrollPausedUntil - Date.now());
      return () => window.clearTimeout(timer);
    }

    const activeLine = visibleLines[activeVisiblePos];
    const el = activeLine ? lineElsRef.current[activeLine.index] : null;
    if (el) {
      isProgrammaticScrollRef.current = true;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const timer = window.setTimeout(() => {
        isProgrammaticScrollRef.current = false;
      }, 450);
      const center = () => el.scrollIntoView({ block: 'center' });
      window.addEventListener('resize', center);
      return () => {
        window.clearTimeout(timer);
        isProgrammaticScrollRef.current = false;
        window.removeEventListener('resize', center);
      };
    }
  }, [activeVisiblePos, isPlaying, userScrollPausedUntil, visibleLines, ktv, showStyleDrawer]);

  const handleUserManualScroll = () => {
    if (ktv || !isPlaying || isProgrammaticScrollRef.current) return;
    setUserScrollPausedUntil(Date.now() + 3800);
  };

  const hasAnyTranslation = useMemo(
    () => record.lines.some((l) => Boolean(l.transText)),
    [record.lines]
  );

  const customCount = useMemo(
    () => Object.keys(record.customReadings || {}).length,
    [record.customReadings]
  );

  const occurrenceCountForEditing = useMemo(() => {
    if (!editingTarget) return 1;
    let count = 0;
    for (const l of record.lines) {
      for (const tk of l.tokens) {
        if (tk.isKanji && tk.surface === editingTarget.token.surface) {
          count++;
        }
      }
    }
    return count;
  }, [editingTarget, record.lines]);

  const themeClasses = useMemo(() => {
    if (settings.theme === 'paper') {
      return {
        pageBg: 'bg-[#f6f1e3] text-[#26221b]',
        headerBg: 'bg-[#efe8d5]/95 border-[#dfd5bc]',
        subText: 'text-[#6c6252]',
        rtText: 'text-[#0e7c5b]',
        romajiText: 'text-[#7c6f5a]',
        transText: 'text-[#4e4639]',
        cardBg: 'bg-[#ebe2cc] border-[#dacfae]',
        activeCard: 'bg-emerald-700/12 border-emerald-600/50 shadow-sm',
        playerBg: 'bg-[#ebe2cc]/95 border-[#d3c6a3] text-[#26221b]',
        metaOpacity: 'opacity-65',
      };
    }
    if (settings.theme === 'light') {
      return {
        pageBg: 'bg-slate-50 text-slate-900',
        headerBg: 'bg-white/95 border-slate-200',
        subText: 'text-slate-500',
        rtText: 'text-emerald-700',
        romajiText: 'text-slate-500',
        transText: 'text-slate-600',
        cardBg: 'bg-slate-100 border-slate-200',
        activeCard: 'bg-emerald-500/12 border-emerald-500/50 shadow-sm',
        playerBg: 'bg-white/95 border-slate-200 text-slate-900',
        metaOpacity: 'opacity-60',
      };
    }
    return {
      pageBg: 'bg-[#0b1117] text-slate-100',
      headerBg: 'bg-[#0f1720]/95 border-slate-800/90',
      subText: 'text-slate-400',
      rtText: 'text-emerald-300',
      romajiText: 'text-sky-300/80',
      transText: 'text-slate-300/90',
      cardBg: 'bg-slate-900/90 border-slate-800',
      activeCard:
        'bg-gradient-to-r from-emerald-500/16 via-emerald-500/8 to-transparent border-emerald-400/50 shadow-lg shadow-emerald-950/30',
      playerBg: 'bg-[#101923]/95 border-slate-800 text-slate-100',
      metaOpacity: 'opacity-60',
    };
  }, [settings.theme]);

  const gapClass =
    settings.lineGap === 'compact'
      ? 'space-y-3'
      : settings.lineGap === 'relaxed'
      ? 'space-y-7'
      : 'space-y-5';

  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate as (typeof SPEED_OPTIONS)[number]);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    playAnchorRef.current = {
      wallTime: performance.now(),
      mediaMs: currentMs,
    };
    setPlaybackRate(next);
  };

  return (
    <div
      onTouchMove={handleUserManualScroll}
      onWheel={handleUserManualScroll}
      className={`reader flex flex-col transition-colors ${themeClasses.pageBg}`}
    >
      {/* Hidden Audio File Input for Offline Local Fingerprint Extraction */}
      <input
        ref={audioFileInputRef}
        type="file"
        accept="audio/*,.mp3,.flac,.m4a,.wav,.ogg,.aac"
        onChange={handleDeployAudioFile}
        className="hidden"
      />

      {/* Sticky Top Header */}
      <header
        className={`reader-head shrink-0 z-30 border-b backdrop-blur-md ${themeClasses.headerBg}`}
        style={{ paddingTop: 'calc(var(--safe-top) + 8px)' }}
      >
        <div className="max-w-3xl mx-auto px-3.5 pb-2.5">
          <div className="flex items-center justify-between gap-1.5">
            <button
              onClick={onBack}
              className="p-2 -ml-1.5 rounded-xl hover:bg-black/10 active:scale-95 transition"
              aria-label="返回"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            <div className="flex-1 min-w-0">
              <h1 className="text-sm sm:text-base font-bold truncate leading-snug">
                {record.songName}
              </h1>
              <p className={`text-xs truncate ${themeClasses.subText}`}>
                {record.singer}
                {savedCategoryNames.length > 0
                  ? ` · 📁 ${savedCategoryNames.join(', ')}`
                  : record.albumName
                  ? ` · ${record.albumName}`
                  : ''}
              </p>
            </div>

            <button
              type="button"
              onClick={onOpenSaveCategory}
              title="存入自建分类"
              className={`shrink-0 flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-medium transition ${
                savedCategoryNames.length > 0
                  ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400'
                  : `${themeClasses.cardBg}`
              }`}
            >
              <FolderPlus className="w-3.5 h-3.5" />
              分类
            </button>

            <button
              type="button"
              onClick={() => openSong(record.songMid, record.songId).catch(() => onNotify('无法打开音乐应用或浏览器', 'err'))}
              className="shrink-0 flex items-center gap-1 rounded-full bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-slate-950 font-semibold px-3 py-1.5 text-xs shadow-sm transition"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              {providers[songProvider(record.songMid)]}
            </button>
          </div>

          {/* Reading Mode Toggle Bar */}
          <div className="reader-options flex items-center justify-between gap-2 mt-2.5 overflow-x-auto whitespace-nowrap no-scrollbar">
            <div className="flex items-center gap-1.5">
              <button type="button" aria-pressed={ktv}
                onClick={() => onUpdateSettings({ ...settings, ktv: !ktv })}
                className={`px-3 py-1 rounded-full text-xs font-bold border ${ktv ? 'bg-emerald-400 text-slate-950 border-emerald-400' : themeClasses.cardBg}`}>
                KTV
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ ...settings, showFurigana: !settings.showFurigana })
                }
                className={`px-2.5 py-1 rounded-full text-xs font-medium border transition ${
                  settings.showFurigana
                    ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-500 dark:text-emerald-300'
                    : `${themeClasses.cardBg} ${themeClasses.subText}`
                }`}
              >
                假名注音
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    showTranslation: !settings.showTranslation,
                  })
                }
                className={`px-2.5 py-1 rounded-full text-xs font-medium border transition ${
                  settings.showTranslation
                    ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-500 dark:text-emerald-300'
                    : `${themeClasses.cardBg} ${themeClasses.subText}`
                }`}
              >
                中文译文{!hasAnyTranslation ? ' (无)' : ''}
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ ...settings, showRomaji: !settings.showRomaji })
                }
                className={`px-2.5 py-1 rounded-full text-xs font-medium border transition ${
                  settings.showRomaji
                    ? 'bg-sky-500/20 border-sky-500/50 text-sky-600 dark:text-sky-300'
                    : `${themeClasses.cardBg} ${themeClasses.subText}`
                }`}
              >
                罗马音
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowStyleDrawer((v) => !v)}
              className={`shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border transition ${
                showStyleDrawer
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-500'
                  : `${themeClasses.cardBg}`
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Aa / 声纹
            </button>
          </div>

          {/* Expandable Typography & Local Fingerprint Deployment Drawer */}
          {showStyleDrawer && (
            <div className={`mt-2.5 rounded-2xl border p-3.5 space-y-3 text-xs ${themeClasses.cardBg}`}>
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 cursor-pointer font-medium">
                  <input type="checkbox" className="accent-emerald-500"
                    checked={settings.colorReadings}
                    onChange={e => onUpdateSettings({
                      ...settings, colorReadings: e.target.checked,
                      showFurigana: e.target.checked || settings.showFurigana,
                    })} />
                  音训读标色
                </label>
                <div className="flex gap-2 font-medium">
                  <span className={readingClass.on}>音读</span>
                  <span className={readingClass.kun}>训读</span>
                  <span className={readingClass.special}>特殊</span>
                  <span className={readingClass.unknown}>未确定</span>
                </div>
              </div>
              <p className={themeClasses.subText}>
                {settings.colorReadings && !settings.showFurigana ? '显示假名后恢复标色' :
                  readingInfo?.loading ? `正在查字典 · 剩余 ${readingInfo.missing} 字` :
                  readingInfo?.missing ? `还有 ${readingInfo.missing} 字未缓存，联网或重新打开时重试` :
                  '缓存新歌时自动通过 KanjiAPI.dev 查字，开启标色后可离线查看'}
              </p>
              <div className="flex items-center justify-between">
                <span className="font-medium">跟唱时间</span>
                <span>{timedCount ? '逐字时间 · ' + timedCount + ' 句' : '按读音估算'}</span>
              </div>
              <p className={themeClasses.subText}>优先使用网易云逐字时间，未匹配的句子按读音和标点估算。可点「重抓」更新。</p>
              <div className="flex items-center justify-between">
                <span className="font-medium">歌词字号 ({settings.fontSize}px)</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSettings({
                        ...settings,
                        fontSize: Math.max(15, settings.fontSize - 1),
                      })
                    }
                    className="p-1.5 rounded-lg bg-black/15 hover:bg-black/25"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="range"
                    min={15}
                    max={28}
                    value={settings.fontSize}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, fontSize: Number(e.target.value) })
                    }
                    className="w-28 accent-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSettings({
                        ...settings,
                        fontSize: Math.min(28, settings.fontSize + 1),
                      })
                    }
                    className="p-1.5 rounded-lg bg-black/15 hover:bg-black/25"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="font-medium">段落行距</span>
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      ['compact', '紧凑'],
                      ['normal', '标准'],
                      ['relaxed', '宽松'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => onUpdateSettings({ ...settings, lineGap: val })}
                      className={`px-2.5 py-1 rounded-lg border ${
                        settings.lineGap === val
                          ? 'bg-emerald-500 text-slate-950 border-emerald-500 font-semibold'
                          : 'border-current/20 opacity-75'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="font-medium">阅读背景</span>
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      ['dark', '深邃黑'],
                      ['paper', '护眼纸'],
                      ['light', '明亮白'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => onUpdateSettings({ ...settings, theme: val })}
                      className={`px-2.5 py-1 rounded-lg border ${
                        settings.theme === val
                          ? 'bg-emerald-500 text-slate-950 border-emerald-500 font-semibold'
                          : 'border-current/20 opacity-75'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <fieldset>
                <legend className="font-medium mb-2">歌词变色 · {palette.name}</legend>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                  {LYRIC_COLORS.map(option => (
                    <button key={option.id} type="button" aria-pressed={palette.id === option.id}
                      onClick={() => onUpdateSettings({ ...settings, lyricColor: option.id })}
                      className="flex items-center justify-center gap-1.5 rounded-lg border py-2 font-medium"
                      style={{
                        color: option[tone],
                        borderColor: palette.id === option.id ? 'currentColor' : 'transparent',
                        backgroundColor: option[tone] + '14',
                      }}>
                      {palette.id === option.id ? <CheckCircle2 size={14} /> :
                        <span className="w-3 h-3 rounded-full bg-current" />}
                      {option.name}
                    </button>
                  ))}
                </div>
              </fieldset>

              {/* Local Offline Acoustic Fingerprint Deployment Section */}
              <div className="pt-2 border-t border-current/10 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-medium">
                    <AudioWaveform className="w-3.5 h-3.5 text-emerald-400" />
                    <span>
                      整曲声纹 ·
                      {localFp
                        ? `已缓存 (${localFp.hashCount} 特征点)`
                        : '未缓存'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isExtractingFp || isBuildingFingerprint}
                      onClick={handleCacheFullTrack}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 font-semibold hover:bg-emerald-400 disabled:opacity-50"
                    >
                      {isExtractingFp || isBuildingFingerprint ? (
                        <>
                          <Loader2 className="w-3 h-3 animate-spin" />
                          提取中
                        </>
                      ) : (
                        <>
                          <Upload className="w-3 h-3" />
                          {localFp ? '联网更新' : '联网缓存'}
                        </>
                      )}
                    </button>
                    {localFp && !isExtractingFp && !isBuildingFingerprint && (
                      <button
                        type="button"
                        onClick={handleRemoveLocalFp}
                        title="删除本地声纹"
                        className="p-1 rounded-lg text-rose-400 bg-rose-500/10 hover:bg-rose-500/20"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <p className={`text-[11px] leading-relaxed ${themeClasses.subText}`}>
                  联网识曲后自动查找公开整曲音源，仅保存声纹。没有完整音源时，可从头外放听完整首（需已知时长，限 30 秒以上至 10 分钟）。
                </p>
                {record.durationSec && record.durationSec > 30 && record.durationSec <= 600 && (
                  <button disabled={isExtractingFp || isBuildingFingerprint || syncStage !== 'idle'}
                    onClick={listenFullTrack} className="mr-3 rounded-lg bg-sky-500/15 px-3 py-2 font-semibold disabled:opacity-50">
                    听完整首 · {formatMs(record.durationSec * 1000)}
                  </button>
                )}
                <button disabled={isExtractingFp || isBuildingFingerprint} onClick={() => audioFileInputRef.current?.click()}
                  className="underline opacity-70">可选：使用本地音频</button>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-current/10">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.hideMetaLines}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, hideMetaLines: e.target.checked })
                    }
                    className="accent-emerald-500"
                  />
                  <span>隐藏作词/作曲信息行</span>
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isRefreshing}
                    onClick={onRefreshOnline}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black/15 hover:bg-black/25 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                    重抓
                  </button>
                  <button
                    type="button"
                    onClick={onRemoveOffline}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-rose-400 bg-rose-500/10 hover:bg-rose-500/20"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    删离线
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto">
      {/* Sub-banner showing offline status, local fingerprint status & tap tips */}
      {!ktv && <div className="reader-info max-w-3xl w-full mx-auto px-4 pt-3">
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11px] ${themeClasses.cardBg}`}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span>
              已离线 ·{' '}
              {record.hasOfficialKana ? '官方演唱假名+词典' : '内置离线词典'}
              {customCount > 0 ? ` · 已改音 ${customCount} 处` : ''}
            </span>
            {localFp ? (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 px-2 py-0.5 text-[10px] font-semibold text-amber-400">
                <Zap className="w-2.5 h-2.5" />
                整曲声纹已缓存
              </span>
            ) : (
              <button
                type="button"
                disabled={isExtractingFp || isBuildingFingerprint}
                onClick={handleCacheFullTrack}
                className="underline decoration-dotted text-emerald-400 hover:text-emerald-300"
              >
                {isExtractingFp || isBuildingFingerprint ? '正在缓存整曲声纹…' : '联网缓存整曲声纹'}
              </button>
            )}
          </div>
          <span className={`flex items-center gap-1 ${themeClasses.subText}`}>
            <Sparkles className="w-3 h-3 text-amber-400" />
            点汉字改音 · 点时间跳句
          </span>
        </div>
      </div>}

      <main ref={stage} className={ktv ? 'ktv-stage' : `max-w-3xl w-full mx-auto px-3.5 py-5 pb-[35dvh] ${gapClass}`}>
        {!rows.length && <p className="text-center opacity-70">暂无可显示的歌词</p>}
        {rows.map(vIdx => {
          const line = visibleLines[vIdx];
          const isActive = (ktv || isPlaying || currentMs > 0) && vIdx === activeVisiblePos;
          let charCount = 0;
          const offsets = isActive ? line.tokens.map(token => {
            const start = charCount;
            charCount += Array.from(token.surface).length;
            return start;
          }) : [];
          const isDimmed = isPlaying && activeVisiblePos >= 0 && vIdx !== activeVisiblePos;

          return (
            <div
              key={line.index}
              ref={(el) => {
                lineElsRef.current[line.index] = el;
              }}
              className={ktv ? `ktv-row ${vIdx % 2 ? 'ktv-right' : ''} ${isActive ? '' : 'opacity-60'}` : `relative rounded-2xl px-3 py-2 transition-all duration-200 border ${
                isActive
                  ? `${themeClasses.activeCard} scale-[1.01]`
                  : 'border-transparent'
              } ${line.isMeta ? themeClasses.metaOpacity : ''} ${
                isDimmed ? 'opacity-50' : ''
              }`}
            >
              <div className={ktv ? "w-full" : "flex items-start gap-2.5"}>
                {!ktv && line.timeTag && (
                  <button
                    type="button"
                    onClick={() => seekToMs(line.timeMs, true)}
                    title="点击从该句开始卡拉OK自动滚动"
                    className={`mt-2 shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-mono transition ${
                      isActive
                        ? 'bg-emerald-500 text-slate-950 font-bold'
                        : 'bg-current/8 opacity-55 hover:opacity-100'
                    }`}
                  >
                    {line.timeTag}
                  </button>
                )}

                <div className="flex-1 min-w-0" onClick={ktv && !isActive ? () => seekToMs(line.timeMs, true) : undefined}>
                  <div
                    className={`lyric-text leading-[2.25] tracking-wide break-words ${
                      isActive ? 'font-semibold' : ''
                    }`}
                    style={{
                      fontSize: ktv ? 'inherit' : `${
                        line.isMeta
                          ? Math.max(13, settings.fontSize - 3)
                          : settings.fontSize
                      }px`,
                    }}
                  >
                    {line.tokens.map((tk, ti) => {
                      const surface = isActive ? Array.from(tk.surface).map((char, j) => {
                        const fraction = lineProgress * charCount - offsets[ti] - j;
                        if (fraction <= 0) return char;
                        return <span key={j} style={fraction >= 1 ? { color } : {
                          backgroundImage: `linear-gradient(to right, ${color} ${fraction * 100}%, ${settings.theme === 'dark' ? '#f1f5f9' : '#26221b'} ${fraction * 100}%)`,
                          backgroundClip: 'text', color: 'transparent',
                        }}>{char}</span>;
                      }) : tk.surface;
                      if (!tk.isKanji) return <span key={tk.id}>{surface}</span>;
                      return (
                        <ruby
                          key={tk.id}
                          onClick={e => { e.stopPropagation(); setEditingTarget({ token: tk, lineText: line.rawText }); }}
                          title="点击修改该汉字假名读音"
                          className={`furigana-ruby ${
                            tk.source === 'custom' ? 'is-custom' : ''
                          }`}
                        >
                          {surface}
                          <rt className={settings.colorReadings ? readingClass.unknown : themeClasses.rtText}>
                            {settings.showFurigana && (readingInfo?.colors.get(tk.id)?.map((part, i) =>
                              <span key={i} className={readingClass[part.kind]}>{part.text}</span>
                            ) ?? tk.reading)}
                          </rt>
                        </ruby>
                      );
                    })}
                  </div>

                  {settings.showRomaji && line.romaji && !line.isMeta && (
                    <div
                      className={`mt-0.5 font-mono leading-relaxed ${themeClasses.romajiText}`}
                      style={{
                        fontSize: ktv ? "0.55em" : `${Math.max(11, Math.round(settings.fontSize * 0.66))}px`,
                      }}
                    >
                      {line.romaji}
                    </div>
                  )}

                  {settings.showTranslation && line.transText && (
                    <div
                      className={`mt-1 leading-relaxed ${themeClasses.transText}`}
                      style={{
                        fontSize: ktv ? "0.65em" : `${Math.max(13, Math.round(settings.fontSize * 0.78))}px`,
                      }}
                    >
                      {line.transText}
                    </div>
                  )}
                </div>
              </div>

              {!ktv && isActive && (
                <div className="mt-2 h-1 w-full rounded-full bg-emerald-500/15 overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 transition-none rounded-full"
                    style={{ backgroundColor: color, width: `${Math.round(lineProgress * 100)}%` }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </main>
      </div>

      {/* Floating Re-center Button if user manually scrolled during Karaoke playback */}
      {!ktv && isPlaying && isUserScrollHolding && (
        <div
          className="fixed right-4 z-40"
          style={{ bottom: 'calc(var(--safe-bottom) + 114px)' }}
        >
          <button
            type="button"
            onClick={() => setUserScrollPausedUntil(0)}
            className="flex items-center gap-1.5 rounded-full bg-emerald-500 text-slate-950 font-semibold px-3.5 py-1.5 text-xs shadow-lg"
          >
            <LocateFixed className="w-3.5 h-3.5" />
            回到当前跟读句
          </button>
        </div>
      )}

      {/* Fixed Bottom Karaoke Timeline Auto-Scroll + Acoustic Sync Player Bar */}
      <div
        className={`reader-player shrink-0 z-30 border-t backdrop-blur-md ${themeClasses.playerBg}`}
        style={{ paddingBottom: 'calc(var(--safe-bottom) + 8px)' }}
      >
        <div className="max-w-3xl mx-auto px-3.5 pt-2.5 space-y-2">
          {/* Timeline Scrubber */}
          <div className="flex items-center gap-2.5 text-[11px] font-mono">
            {ktv && (
              <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${currentLine?.wordCues ? 'bg-emerald-500/15' : 'bg-current/10'}`}>
                {currentLine ? currentLine.wordCues ? '逐字' : '估算' : '前奏'}
              </span>
            )}
            <span className="w-10 text-right opacity-80">{formatMs(currentMs)}</span>
            <input
              type="range"
              min={0}
              max={Math.round(totalDurationMs)}
              value={Math.round(currentMs)}
              onChange={(e) => seekToMs(Number(e.target.value))}
              className="min-w-0 flex-1 h-1.5 accent-emerald-500 cursor-pointer"
            />
            <span className="w-10 opacity-60">{formatMs(totalDurationMs)}</span>
          </div>

          {/* Controls Row */}
          <div className="flex items-center justify-between gap-1.5">
            {/* Left: Acoustic Microphone Auto-Sync Button (Offline Local FP first, Online Shazam fallback) */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleAcousticSync}
                title={
                  localFp
                    ? '使用本地离线声纹录 3.5 秒环境音自动对轨'
                    : '录制 4 秒环境音自动声纹对轨'
                }
                className={`flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-semibold border transition ${
                  syncStage !== 'idle'
                    ? 'bg-rose-500 text-white border-rose-400 animate-pulse'
                    : localFp
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-400 hover:bg-amber-500/30'
                    : 'bg-current/10 border-current/15 hover:bg-current/15'
                }`}
              >
                {syncStage === 'recording' ? (
                  <>
                    <Mic className="w-3.5 h-3.5" />
                    听音中(点取消)
                  </>
                ) : syncStage === 'matching' ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    对轨中...
                  </>
                ) : localFp ? (
                  <>
                    <Zap className="w-3.5 h-3.5" />
                    离线听音对轨
                  </>
                ) : (
                  <>
                    <Mic className="w-3.5 h-3.5 text-emerald-400" />
                    听音对轨
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => seekToMs(currentMs - 500)}
                className="hidden sm:inline-block px-1.5 py-1 rounded-lg bg-current/10 hover:bg-current/15 text-[10px] font-mono"
              >
                -0.5s
              </button>
              <button
                type="button"
                onClick={() => seekToMs(currentMs + 500)}
                className="hidden sm:inline-block px-1.5 py-1 rounded-lg bg-current/10 hover:bg-current/15 text-[10px] font-mono"
              >
                +0.5s
              </button>
            </div>

            {/* Center: Primary Play / Pause Karaoke Auto-Scroll Button */}
            <button
              type="button"
              onClick={() => {
                if (!isPlaying && currentMs >= totalDurationMs - 300) {
                  seekToMs(0, true);
                } else {
                  setUserScrollPausedUntil(0);
                  setIsPlaying((p) => !p);
                }
              }}
              className="flex items-center justify-center gap-1.5 rounded-full bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-slate-950 font-bold px-4 sm:px-5 py-2 text-xs shadow-md shadow-emerald-950/40 transition"
            >
              {isPlaying ? (
                <>
                  <Pause className="w-4 h-4 fill-slate-950" />
                  暂停滚动
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-slate-950" />
                  {currentMs > 0 ? '继续滚动' : '播放跟读'}
                </>
              )}
            </button>

            {/* Right: -0.5/+0.5 mobile compact + Reset + Speed */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => seekToMs(currentMs - 500)}
                title="慢半秒"
                className="sm:hidden px-1.5 py-1 rounded-lg bg-current/10 text-[10px] font-mono"
              >
                -.5s
              </button>
              <button
                type="button"
                onClick={() => seekToMs(currentMs + 500)}
                title="快半秒"
                className="sm:hidden px-1.5 py-1 rounded-lg bg-current/10 text-[10px] font-mono"
              >
                +.5s
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  seekToMs(0, false);
                }}
                title="回到开头 (00:00)"
                className="p-1.5 rounded-lg bg-current/10 hover:bg-current/15"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={cycleSpeed}
                title="切换滚动倍速"
                className="px-1.5 py-1 rounded-lg bg-current/10 hover:bg-current/15 text-[11px] font-mono font-semibold"
              >
                {playbackRate}x
              </button>
            </div>
          </div>
        </div>
      </div>

      {remaining !== null && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6">
          <div className="w-full max-w-sm rounded-2xl bg-slate-900 p-5 text-center text-white space-y-3">
            <Mic className="mx-auto text-rose-400" />
            <p className="font-bold">{remaining ? '正在听完整首 · ' + formatMs(remaining * 1000) : '正在本机生成整曲声纹…'}</p>
            <p className="text-xs text-slate-300">{record.songName} · 请保持前台，切换应用将取消</p>
            <button className="rounded-xl bg-slate-700 px-5 py-2 text-sm" onClick={() => captureJob.current?.abort()}>取消，不保存</button>
          </div>
        </div>
      )}

      {/* Tap-to-Edit Ateji Modal */}
      {editingTarget && (
        <EditReadingModal
          token={editingTarget.token}
          lineContext={editingTarget.lineText}
          occurrenceCount={occurrenceCountForEditing}
          onClose={() => setEditingTarget(null)}
          onSave={async (newReading, applyAll) => {
            const target = editingTarget.token;
            setEditingTarget(null);
            await onCustomReadingChange(target, newReading, applyAll);
          }}
        />
      )}
    </div>
  );
};
