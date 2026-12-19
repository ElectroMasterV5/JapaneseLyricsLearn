import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';

export interface NativeHttpOptions {
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  audio?: boolean;
}

export interface NativeHttpResponse {
  status: number;
  data: string;
  finalUrl: string;
}

export interface NativeMicCaptureResult {
  pcmBase64: string;
  byteLength: number;
  captureDurationMs: number;
}

interface QQMusicNativePlugin {
  httpRequest(options: NativeHttpOptions): Promise<NativeHttpResponse>;
  openMusicLink(options: { url: string }): Promise<void>;
  openInQQMusic(options: { songMid: string; songId: number }): Promise<{ openedApp: boolean }>;
  recordMicPcm16k(options: { durationMs: number; fullTrack?: boolean }): Promise<NativeMicCaptureResult>;
  stopMicRecording(): Promise<void>;
}

export const QQMusicNative = registerPlugin<QQMusicNativePlugin>('QQMusicNative');

export async function proxyHttpRequest(options: NativeHttpOptions): Promise<NativeHttpResponse> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
    ...(options.headers ?? {}),
  };

  // Set QQ Music Referer by default ONLY for *.qq.com requests
  if (/qq\.com/i.test(options.url) && !headers.Referer) {
    headers.Referer = 'https://y.qq.com/';
    headers.Origin = 'https://y.qq.com';
  }

  if (Capacitor.isNativePlatform()) {
    try {
      return await QQMusicNative.httpRequest({
        url: options.url,
        method,
        headers,
        body: options.body,
        audio: options.audio,
      });
    } catch (error) {
      if (headers.Authorization || options.audio) throw error;
      const res = await CapacitorHttp.request({
        url: options.url,
        method,
        headers,
        data: options.body ? JSON.parse(options.body) : undefined,
        responseType: 'text',
      });
      const textData =
        typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? '');
      return {
        status: res.status,
        data: textData,
        finalUrl: res.url || options.url,
      };
    }
  }

  const resp = await fetch('/__qq_proxy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: options.url,
      method,
      headers,
      body: options.body,
      audio: options.audio,
    }),
  });

  if (!resp.ok) {
    throw new Error(`本地代理解析请求失败 (HTTP ${resp.status})`);
  }
  return (await resp.json()) as NativeHttpResponse;
}

export async function launchExternalSong(url: string) {
  if (Capacitor.isNativePlatform()) {
    await QQMusicNative.openMusicLink({ url });
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export async function launchQQMusicSong(songMid: string, songId: number): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await QQMusicNative.openInQQMusic({ songMid, songId });
      return;
    } catch {
      // Fall through to browser link
    }
  }

  const webUrl = `https://i.y.qq.com/v8/playsong.html?songmid=${encodeURIComponent(songMid)}&ADTAG=myqq`;
  window.open(webUrl, '_blank', 'noopener,noreferrer');
}
