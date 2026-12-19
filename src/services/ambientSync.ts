import { Capacitor } from '@capacitor/core';
import {
  createLocalSongFingerprint,
  downsampleFloat32ToInt16At16k,
  encodeShazamSignatureUri,
  s16leBytesToInt16,
  type LocalSongFingerprintRecord,
} from '../utils/acousticEngine';
import { QQMusicNative, proxyHttpRequest, type NativeHttpOptions, type NativeHttpResponse } from './nativeBridge';

let customTransport: ((opts: NativeHttpOptions) => Promise<NativeHttpResponse>) | null = null;

export function setAmbientHttpTransport(
  fn: (opts: NativeHttpOptions) => Promise<NativeHttpResponse>
): void {
  customTransport = fn;
}

export interface OnlineAmbientMatch {
  title: string;
  artist: string;
  /** Position in milliseconds in the song corresponding to the START of the recorded sample */
  offsetMs: number;
  coverUrl?: string;
}

function randomUuidUpper(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'
    .replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    })
    .toUpperCase();
}

let activeBrowserStopFn: (() => void) | null = null;

export async function cancelAmbientMicCapture(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await QQMusicNative.stopMicRecording().catch(() => {});
  }
  if (activeBrowserStopFn) {
    activeBrowserStopFn();
    activeBrowserStopFn = null;
  }
}

/**
 * Capture `durationMs` (default 4200ms) of 16000 Hz mono signed-16-bit PCM from the microphone,
 * returning both the PCM samples and the exact `performance.now()` timestamp when recording started!
 */
export async function captureAmbientMic16k(durationMs = 4200, signal?: AbortSignal): Promise<{
  samples16k: Int16Array;
  recordStartPerfMs: number;
}> {
  if (Capacitor.isNativePlatform()) {
    const preCallMs = performance.now();
    const res = await QQMusicNative.recordMicPcm16k({ durationMs, fullTrack: durationMs > 10000 });
    // Anchor start time cleanly using native captureDurationMs so any permission dialog wait time is excluded!
    const afterCallMs = performance.now();
    const recordStartPerfMs = afterCallMs - (res.captureDurationMs || durationMs);

    const binary = atob(res.pcmBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return {
      samples16k: s16leBytesToInt16(bytes),
      recordStartPerfMs: Math.max(preCallMs, recordStartPerfMs),
    };
  }

  // Desktop Browser / WebView fallback via Web Audio API (with raw music mic constraints!)
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('当前环境不支持麦克风录音权限');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: 1,
    },
  });

  if (signal?.aborted) {
    stream.getTracks().forEach(t => t.stop());
    throw new Error('CANCELLED');
  }
  const recordStartPerfMs = performance.now();
  const audioCtx = new AudioContext({ sampleRate: 16000 });
  const source = audioCtx.createMediaStreamSource(stream);
  const processor = audioCtx.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];

  return new Promise((resolve, reject) => {
    let finished = false;
    let timer: number;

    const cleanup = () => {
      window.clearTimeout(timer);
      try {
        processor.disconnect();
        source.disconnect();
      } catch {
        // Ignore
      }
      stream.getTracks().forEach((t) => t.stop());
      audioCtx.close().catch(() => {});
      activeBrowserStopFn = null;
    };

    activeBrowserStopFn = () => {
      if (finished) return;
      finished = true;
      cleanup();
      reject(new Error('CANCELLED'));
    };

    processor.onaudioprocess = (ev) => {
      if (finished) return;
      const input = ev.inputBuffer.getChannelData(0);
      chunks.push(new Float32Array(input));
    };

    source.connect(processor);
    processor.connect(audioCtx.destination);

    timer = window.setTimeout(() => {
      if (finished) return;
      finished = true;
      const sr = audioCtx.sampleRate;
      cleanup();

      const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
      const merged = new Float32Array(totalLen);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.length;
      }

      const samples16k = downsampleFloat32ToInt16At16k(merged, sr);
      resolve({ samples16k, recordStartPerfMs });
    }, durationMs);
  });
}

/**
 * Zero-registration, zero-key online acoustic recognition via client-side Shazam spectral constellation signature (`ja/JP` locale).
 */
export async function recognizeAmbientSongOnline(
  samples16k: Int16Array
): Promise<OnlineAmbientMatch | null> {
  const sig = encodeShazamSignatureUri(samples16k);
  const url =
    `https://amp.shazam.com/discovery/v5/ja/JP/android/-/tag/${randomUuidUpper()}/${randomUuidUpper()}` +
    `?sync=true&webv3=true&sampling=true&connected=&shazamapiversion=v3&sharehub=true&video=v3`;

  const payload = {
    timezone: 'Asia/Tokyo',
    signature: {
      uri: sig.uri,
      samplems: sig.sampleMs,
    },
    timestamp: Date.now(),
    context: {},
    geolocation: {},
  };

  const transport = customTransport ?? proxyHttpRequest;
  const resp = await transport({
    url,
    method: 'POST',
    headers: {
      'X-Shazam-Platform': 'IPHONE',
      'X-Shazam-AppVersion': '14.1.0',
      Accept: '*/*',
      'Content-Type': 'application/json',
      'Accept-Language': 'ja-JP,ja;q=0.9,zh-CN;q=0.8',
      'User-Agent':
        'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
    },
    body: JSON.stringify(payload),
  });

  if (resp.status >= 400) {
    throw new Error(`声纹匹配请求异常 (HTTP ${resp.status})`);
  }

  const json = JSON.parse(resp.data);
  const matches = Array.isArray(json?.matches) ? json.matches : [];
  if (matches.length === 0 || !json?.track) {
    return null;
  }

  const offsetSec = Number(matches[0]?.offset ?? 0);
  const title = String(json.track.title || '').trim();
  const artist = String(json.track.subtitle || '').trim();
  const coverUrl = String(json.track.images?.coverart || '').trim() || undefined;

  if (!title) return null;

  return {
    title,
    artist,
    offsetMs: Math.max(0, Math.round(offsetSec * 1000)),
    coverUrl,
  };
}

/**
 * Decode any user-selected local audio file (.mp3 / .m4a / .flac / .wav / .ogg) into 16kHz mono PCM
 * using hardware-accelerated WebAudio and extract a compact (~80-140KB) offline acoustic fingerprint!
 */
export async function buildFingerprintFromAudioFile(
  file: File,
  meta: { songMid: string; songName: string; singer: string },
  expectedSec?: number
): Promise<LocalSongFingerprintRecord> {
  const arrayBuf = await file.arrayBuffer();
  const tempCtx = new AudioContext({ sampleRate: 16000 });
  let decoded: AudioBuffer;
  try {
    decoded = await tempCtx.decodeAudioData(arrayBuf);
  } finally {
    await tempCtx.close().catch(() => {});
  }

  if (expectedSec && Math.abs(decoded.duration - expectedSec) > 3) {
    throw new Error('音源时长不符，可能是试听版');
  }
  const targetLength = Math.ceil(decoded.duration * 16000);
  const offlineCtx = new OfflineAudioContext(1, targetLength, 16000);
  const src = offlineCtx.createBufferSource();
  src.buffer = decoded;
  src.connect(offlineCtx.destination);
  src.start(0);

  const rendered = await offlineCtx.startRendering();
  const monoFloat = rendered.getChannelData(0);
  const s16 = downsampleFloat32ToInt16At16k(monoFloat, 16000);

  return fingerprintInBackground(meta, s16);
}

export async function fingerprintInBackground(
  meta: { songMid: string; songName: string; singer: string }, s16: Int16Array
): Promise<LocalSongFingerprintRecord> {
  // Full-length FFTs must not interrupt the lyric animation or the stop button.
  const fp = typeof Worker === 'undefined' ? createLocalSongFingerprint(meta, s16) :
    await new Promise<LocalSongFingerprintRecord>((resolve, reject) => {
      const worker = new Worker(new URL('../utils/fingerprint.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = event => {
        worker.terminate();
        resolve(event.data);
      };
      worker.onerror = () => {
        worker.terminate();
        reject(new Error('整曲声纹提取失败'));
      };
      worker.postMessage({ meta, samples: s16 }, [s16.buffer]);
    });
  if (!fp.hashCount) throw new Error('未提取到有效声纹，请换用清晰的音频');
  return fp;
}
