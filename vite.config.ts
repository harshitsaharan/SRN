import { defineConfig, Plugin, ViteDevServer, PreviewServer } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import type { Connect } from 'vite';

function parseDurationText(text?: string): number {
  if (!text) return 225;
  const parts = text.split(':').map((n) => parseInt(n, 10));
  if (parts.some(Number.isNaN)) return 225;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 225;
}

function extractYtInitialDataJson(html: string): Record<string, unknown> | null {
  const markers = ['var ytInitialData =', 'window["ytInitialData"] =', 'ytInitialData ='];
  for (const marker of markers) {
    let idx = html.indexOf(marker);
    if (idx === -1) continue;
    idx = html.indexOf('{', idx + marker.length);
    if (idx === -1) continue;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = idx; i < html.length; i++) {
      const ch = html[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(html.slice(idx, i + 1)) as Record<string, unknown>;
          } catch {
            break;
          }
        }
      }
    }
  }
  return null;
}

function attachSrnMiddlewares(middlewares: Connect.Server) {
  // YouTube Music radio ("what plays after this song") for one video id; parsed in the app.
  middlewares.use('/api/yt-next', async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    try {
      const urlObj = new URL(req.url || '/', 'http://localhost');
      const videoId = (urlObj.searchParams.get('v') || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const continuation = (urlObj.searchParams.get('continuation') || '').trim();
      if (!videoId && !continuation) {
        res.end('{}');
        return;
      }
      const context = {
        client: { clientName: 'WEB_REMIX', clientVersion: '1.20250101.01.00', hl: 'en', gl: 'US' },
        user: { lockedSafetyMode: false },
      };
      const payload = continuation
        ? { context, continuation, isAudioOnly: true }
        : { context, videoId, playlistId: `RDAMVM${videoId}`, isAudioOnly: true };
      const upstream = await fetch('https://music.youtube.com/youtubei/v1/next?prettyPrint=false', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://music.youtube.com',
          Referer: 'https://music.youtube.com/',
          'X-YouTube-Client-Name': '67',
          'X-YouTube-Client-Version': '1.20250101.01.00',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(5000),
      });
      if (!upstream.ok) {
        res.statusCode = upstream.status;
        res.end('{}');
        return;
      }
      res.end(await upstream.text());
    } catch {
      res.statusCode = 502;
      res.end('{}');
    }
  });

  middlewares.use('/api/yt-search', async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', 'http://localhost');
      const q = (urlObj.searchParams.get('q') || '').trim();
      const limit = Math.min(20, Math.max(1, parseInt(urlObj.searchParams.get('limit') || '12', 10)));
      if (!q) {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ items: [] }));
        return;
      }
      const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
        `${q} official audio`
      )}`;
      const upstream = await fetch(ytUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      const html = await upstream.text();
      interface YtVideoRenderer {
        videoId?: string;
        title?: { runs?: { text?: string }[] };
        ownerText?: { runs?: { text?: string }[] };
        lengthText?: { simpleText?: string };
        thumbnail?: { thumbnails?: { url?: string }[] };
      }
      interface YtSection {
        itemSectionRenderer?: {
          contents?: { videoRenderer?: YtVideoRenderer }[];
        };
      }
      const data = extractYtInitialDataJson(html) as {
        contents?: {
          twoColumnSearchResultsRenderer?: {
            primaryContents?: {
              sectionListRenderer?: { contents?: YtSection[] };
            };
          };
        };
      } | null;
      const items: {
        videoId: string;
        title: string;
        artist: string;
        duration: number;
        thumbnail: string;
      }[] = [];
      if (data) {
        const sections =
          data?.contents?.twoColumnSearchResultsRenderer?.primaryContents
            ?.sectionListRenderer?.contents || [];
        for (const sec of sections) {
          const contents = sec?.itemSectionRenderer?.contents || [];
          for (const entry of contents) {
            const v = entry?.videoRenderer;
            if (!v?.videoId) continue;
            const title =
              v.title?.runs?.map((r: { text?: string }) => r.text || '').join('') || q;
            const rawArtist =
              v.ownerText?.runs?.map((r: { text?: string }) => r.text || '').join('') ||
              'Unknown artist';
            const artist = rawArtist.replace(/\s*-\s*Topic$/i, '').trim() || 'Unknown artist';
            const lengthText = v.lengthText?.simpleText;
            if (!lengthText) continue;
            const duration = parseDurationText(lengthText);
            const wantsLongMix =
              /\b(?:jukebox|playlist|compilation|full\s+album|megamix|non[\s-]?stop|\d+\s*(?:hr|hours?))\b/i.test(
                q
              );
            const wantsChillOrEdit =
              /\b(?:lofi|lo-?fi|chill|slowed|reverb|nightcore|8d|remix|karaoke|concert)\b/i.test(
                q
              );
            if (duration < 45 || (!wantsLongMix && duration > 540)) continue;
            if (
              !wantsLongMix &&
              /\b(?:top\s*\d+|best\s+of|(?:all|full)\s+songs?|full\s+album|jukebox|compilation|non[\s-]?stop|megamix|playlist|\d+\s*(?:hr|hours?|mins?|minutes?)|karaoke|cover\s+version|reactions?|reacting\s+to|podcast|interview|concert|8-?bit|emulation|tribute)\b|\blive\s+(?:at|from|in|on|concert|performance|session|tour|unplugged)\b|\(live\)|\[live\]/i.test(
                title
              )
            ) {
              continue;
            }
            if (!wantsChillOrEdit && /\b(?:slowed|reverb|nightcore|8d\s*audio)\b/i.test(title)) {
              continue;
            }
            const thumbs = v.thumbnail?.thumbnails || [];
            const thumbnail =
              thumbs[thumbs.length - 1]?.url ||
              `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;
            items.push({
              videoId: v.videoId,
              title,
              artist,
              duration,
              thumbnail,
            });
            if (items.length >= limit) break;
          }
          if (items.length >= limit) break;
        }
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ items }));
    } catch (err) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ items: [], error: String(err) }));
    }
  });

  middlewares.use('/api/saavn', async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', 'http://localhost');
      const upstreamUrl = `https://www.jiosaavn.com/api.php${urlObj.search}`;
      const upstream = await fetch(upstreamUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'application/json, text/plain, */*',
        },
      });
      const body = await upstream.text();
      res.statusCode = upstream.status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(body);
    } catch (err) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: String(err) }));
    }
  });
}

function ytSearchMiddleware(): Plugin {
  return {
    name: 'srn-yt-search-api',
    configureServer(server: ViteDevServer) {
      attachSrnMiddlewares(server.middlewares);
    },
    configurePreviewServer(server: PreviewServer) {
      attachSrnMiddlewares(server.middlewares);
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    ytSearchMiddleware(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: false,
      includeAssets: [
        'srn-icon.svg',
        'apple-touch-icon.png',
        'pwa-192x192.png',
        'pwa-512x512.png',
        'pwa-maskable-512x512.png',
      ],
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,webmanifest}'],
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'srn-google-fonts',
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'srn-gstatic-fonts',
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      devOptions: {
        enabled: true,
        type: 'module',
      },
    }),
  ],
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
    hmr: process.env.DISABLE_HMR !== 'true',
    watch: process.env.DISABLE_HMR === 'true' ? null : {},
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
});
