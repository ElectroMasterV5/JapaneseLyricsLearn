import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';

const MUSIC_HOSTS = new Set(['music.163.com', 'itunes.apple.com', 'api.music.apple.com', 'api.spotify.com', 'open.spotify.com']);
const ALLOWED_PROXY_HOSTS = /(\.|^)(qq\.com|gtimg\.cn|url\.cn|shazam\.com)$/i;

function qqMusicDevProxyPlugin(): Plugin {
  const handler = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.url !== '/__qq_proxy' || req.method !== 'POST') {
      next();
      return;
    }

    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const payload = JSON.parse(Buffer.concat(chunks).toString('utf-8')) as {
        url: string;
        method?: string;
        headers?: Record<string, string>;
        body?: string;
        audio?: boolean;
      };

      const targetUrl = new URL(payload.url);
      const externalMusic = MUSIC_HOSTS.has(targetUrl.hostname);
      if (externalMusic ? targetUrl.protocol !== 'https:' || targetUrl.port || targetUrl.username || targetUrl.password
        : !ALLOWED_PROXY_HOSTS.test(targetUrl.hostname)) {
        res.statusCode = 403;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Host not permitted by QQ Music proxy' }));
        return;
      }

      if (payload.audio) {
        if (!/^https:\/\/music[.]163[.]com[/]song[/]media[/]outer[/]url[?]id=[0-9]{1,15}[.]mp3$/.test(payload.url)) {
          res.writeHead(403).end();
          return;
        }
        let url = targetUrl;
        const signal = AbortSignal.timeout(45000);
        for (let hop = 0; hop < 5; hop++) {
          const r = await fetch(url, { redirect: 'manual', signal });
          const location = r.headers.get('location');
          if (r.status >= 300 && r.status < 400 && location) {
            await r.body?.cancel();
            url = new URL(location, url);
            if (!url.hostname.endsWith('.music.126.net') || url.port || url.username || url.password) break;
            url.protocol = 'https:';
            continue;
          }
          if (r.status !== 200 || !r.headers.get('content-type')?.startsWith('audio/') || !r.body) {
            await r.body?.cancel();
            break;
          }
          let size = 0;
          const chunks: Buffer[] = [];
          for await (const chunk of r.body) {
            size += chunk.length;
            if (size > 20 * 1024 * 1024) throw new Error('Audio too large');
            chunks.push(Buffer.from(chunk));
          }
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ status: 200, data: Buffer.concat(chunks).toString('base64'), finalUrl: payload.url }));
          return;
        }
        res.writeHead(404).end();
        return;
      }

      const upstream = await fetch(targetUrl.toString(), {
        method: payload.method || 'GET',
        headers: {
          ...(externalMusic ? {} : { Referer: 'https://y.qq.com/', Origin: 'https://y.qq.com' }),
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
          ...(payload.headers || {}),
        },
        body: payload.method === 'POST' ? payload.body : undefined,
        redirect: payload.headers?.Authorization || payload.headers?.Cookie ? 'error' : 'follow',
      });

      const data = await upstream.text();
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          status: upstream.status,
          data,
          finalUrl: upstream.url || payload.url,
        })
      );
    } catch (err) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  };

  return {
    name: 'qqmusic-dev-proxy',
    configureServer(server) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), qqMusicDevProxyPlugin()],
});
