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
