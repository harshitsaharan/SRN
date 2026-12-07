import { defineConfig, Plugin, ViteDevServer, PreviewServer } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import type { Connect } from 'vite';

const UPSTREAM_TIMEOUT_MS = 8000;

interface YtTextRun {
  text?: string;
}

interface YtVideoRenderer {
  videoId?: string;
  title?: { runs?: YtTextRun[] };
  ownerText?: { runs?: YtTextRun[] };
  lengthText?: { simpleText?: string };
  thumbnail?: { thumbnails?: { url?: string }[] };
}

interface YtInitialData {
  contents?: {
    twoColumnSearchResultsRenderer?: {
      primaryContents?: {
        sectionListRenderer?: {
          contents?: {
            itemSectionRenderer?: {
              contents?: {
                videoRenderer?: YtVideoRenderer;
              }[];
            };
          }[];
        };
      };
    };
  };
}

function parseDurationText(text?: string): number {
  if (!text) return 225;
  const parts = text.trim().split(':').map((n) => parseInt(n, 10));
  if (parts.some(Number.isNaN)) return 225;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 225;
}

function extractYtInitialDataJson(html: string): YtInitialData | null {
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
            return JSON.parse(html.slice(idx, i + 1)) as YtInitialData;
          } catch {
            break;
          }
        }
      }
    }
  }
  return null;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = UPSTREAM_TIMEOUT_MS): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function attachSrnMiddlewares(middlewares: Connect.Server) {
  middlewares.use('/api/reccobeats', async (req, res) => {
    try {
      const subPath = (req.url || '/').startsWith('/') ? req.url : `/${req.url || ''}`;
      const upstreamUrl = `https://api.reccobeats.com${subPath}`;
      const upstream = await fetchWithTimeout(
        upstreamUrl,
        {
          headers: {
            Accept: 'application/json',
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          },
        },
        6000
      );
      const body = await upstream.text();
      res.statusCode = upstream.status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(body);
    } catch (err) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ content: [], error: String(err) }));
    }
  });

  middlewares.use('/api/yt-next', async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', 'http://localhost');
      const videoId = (urlObj.searchParams.get('v') || '').replace(/[^a-zA-Z0-9_-]/g, '');
      if (!videoId) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ items: [] }));
        return;
      }

      const upstream = await fetchWithTimeout('https://www.youtube.com/youtubei/v1/next?prettyPrint=false', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB',
              clientVersion: '2.20250227.01.00',
              hl: 'en',
              gl: 'US',
            },
          },
          videoId,
          playlistId: `RD${videoId}`,
        }),
      });

      if (!upstream.ok) {
        res.statusCode = upstream.status;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ items: [] }));
        return;
      }

      const data = (await upstream.json()) as {
        contents?: {
          twoColumnWatchNextResults?: {
            playlist?: {
              playlist?: {
                contents?: {
                  playlistPanelVideoRenderer?: {
                    videoId?: string;
                    title?: { simpleText?: string; runs?: YtTextRun[] };
                    shortBylineText?: { runs?: YtTextRun[] };
                    longBylineText?: { runs?: YtTextRun[] };
                    lengthText?: { simpleText?: string };
                    thumbnail?: { thumbnails?: { url?: string }[] };
                  };
                }[];
              };
            };
          };
        };
      };
      const contents =
        data?.contents?.twoColumnWatchNextResults?.playlist?.playlist?.contents || [];
      const items: {
        videoId: string;
        title: string;
        artist: string;
        duration: number;
        thumbnail: string;
      }[] = [];

      for (const entry of contents) {
        const pvr = entry?.playlistPanelVideoRenderer;
        if (!pvr?.videoId || pvr.videoId === videoId) continue;
        const title =
          pvr.title?.simpleText ||
          pvr.title?.runs?.map((r) => r.text || '').join('') ||
          'YouTube Music Track';
        const rawArtist =
          pvr.shortBylineText?.runs?.map((r) => r.text || '').join('') ||
          pvr.longBylineText?.runs?.map((r) => r.text || '').join('') ||
          'Artist';
        const artist = rawArtist.replace(/\s*-\s*Topic$/i, '').trim() || 'Artist';
        const duration = parseDurationText(pvr.lengthText?.simpleText);
        if (duration < 45 || duration > 540) continue;
        if (/[°•●★☆✦✧]/.test(rawArtist)) continue;
        if (
          /\b(?:top\s*\d+|best\s+of|(?:all|full)\s+songs?|full\s+album|jukebox|compilation|non[\s-]?stop|megamix|playlist|\d+\s*(?:hr|hours?|mins?|minutes?)|karaoke|cover\s+version|originally\s+performed\s+by|in\s+the\s+style\s+of|reactions?|reacting\s+to|podcast|interview|concert|8-?bit|emulation|tribute|slowed|reverb|sped\s*up|nightcore|8d\s*audio|bass\s*boost(?:ed)?)\b|\blive\s+(?:at|from|in|on|concert|performance|session|tour|unplugged)\b|[\(\[]\s*[^)\]\n]{0,40}\b(?:live|cover|clean)\b/i.test(
            title
          )
        ) {
          continue;
        }
        const thumbs = pvr.thumbnail?.thumbnails || [];
        const rawThumb = thumbs[thumbs.length - 1]?.url || '';
        const normalizedThumb = rawThumb.startsWith('//') ? `https:${rawThumb}` : rawThumb;
        const thumbnail =
          normalizedThumb.startsWith('https://')
            ? normalizedThumb.split('?')[0]
            : `https://i.ytimg.com/vi/${pvr.videoId}/hqdefault.jpg`;
        items.push({ videoId: pvr.videoId, title, artist, duration, thumbnail });
        if (items.length >= 20) break;
      }

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ items }));
    } catch (err) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ items: [], error: String(err) }));
    }
  });

  middlewares.use('/api/yt-search', async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', 'http://localhost');
      const q = (urlObj.searchParams.get('q') || '').trim();
      const rawLimit = parseInt(urlObj.searchParams.get('limit') || '12', 10);
      const limit = Math.min(20, Math.max(1, Number.isFinite(rawLimit) ? rawLimit : 12));

      if (!q) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ items: [] }));
        return;
      }

      let data: YtInitialData | null = null;
      try {
        const innertubeRes = await fetchWithTimeout(
          'https://www.youtube.com/youtubei/v1/search?prettyPrint=false',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            },
            body: JSON.stringify({
              context: {
                client: {
                  clientName: 'WEB',
                  clientVersion: '2.20250227.01.00',
                  hl: 'en',
                  gl: 'US',
                },
              },
              query: `${q} official audio`,
            }),
          },
          6000
        );
        if (innertubeRes.ok) {
          data = (await innertubeRes.json()) as YtInitialData;
        }
      } catch {
        data = null;
      }

      if (!data) {
        const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
          `${q} official audio`
        )}`;
        const upstream = await fetchWithTimeout(ytUrl, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });
        if (!upstream.ok) {
          res.statusCode = upstream.status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ items: [], error: `Upstream HTTP ${upstream.status}` }));
          return;
        }

        const html = await upstream.text();
        data = extractYtInitialDataJson(html);
      }
      const items: {
        videoId: string;
        title: string;
        artist: string;
        duration: number;
        thumbnail: string;
      }[] = [];

      if (data) {
        const sections =
          data.contents?.twoColumnSearchResultsRenderer?.primaryContents
            ?.sectionListRenderer?.contents || [];
        for (const sec of sections) {
          const contents = sec.itemSectionRenderer?.contents || [];
          for (const entry of contents) {
            const v = entry.videoRenderer;
            if (!v?.videoId) continue;

            const title =
              v.title?.runs?.map((r) => r.text || '').join('') || q;
            const rawArtist =
              v.ownerText?.runs?.map((r) => r.text || '').join('') ||
              'YouTube Music';
            const artist = rawArtist.replace(/\s*-\s*Topic$/i, '').trim() || 'YouTube Music';
            if (/[°•●★☆✦✧]/.test(rawArtist)) continue;
            const lengthText = v.lengthText?.simpleText;
            if (!lengthText) continue;

            const duration = parseDurationText(lengthText);
            const wantsLongMix =
              /\b(?:jukebox|playlist|compilation|full\s+album|megamix|non[\s-]?stop|\d+\s*(?:hr|hours?))\b/i.test(
                q
              );
            const wantsChillOrEdit =
              /\b(?:lofi|lo-?fi|chill|slowed|reverb|nightcore|8d|remix|karaoke|concert|cover|clean|live|unplugged)\b/i.test(
                q
              );
            if (duration < 45 || (!wantsLongMix && duration > 540)) continue;
            if (
              !wantsLongMix &&
              /\b(?:top\s*\d+|best\s+of|(?:all|full)\s+songs?|full\s+album|jukebox|compilation|non[\s-]?stop|megamix|playlist|\d+\s*(?:hr|hours?|mins?|minutes?)|karaoke|cover\s+version|originally\s+performed\s+by|in\s+the\s+style\s+of|reactions?|reacting\s+to|podcast|interview|concert|8-?bit|emulation|tribute)\b|\blive\s+(?:at|from|in|on|concert|performance|session|tour|unplugged)\b|\(live\)|\[live\]/i.test(
                title
              )
            ) {
              continue;
            }
            if (
              !wantsChillOrEdit &&
              /\b(?:slowed|reverb|nightcore|8d\s*audio|bass\s*boost(?:ed)?|sped\s*up)\b|[\(\[]\s*[^)\]\n]{0,40}\b(?:cover|clean|unplugged|reprise)\b/i.test(
                title
              )
            ) {
              continue;
            }

            const thumbs = v.thumbnail?.thumbnails || [];
            const rawThumb = thumbs[thumbs.length - 1]?.url || '';
            const normalizedThumb = rawThumb.startsWith('//') ? `https:${rawThumb}` : rawThumb;
            const thumbnail =
              normalizedThumb.startsWith('https://')
                ? normalizedThumb.split('?')[0]
                : `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;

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
      const upstream = await fetchWithTimeout(upstreamUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'application/json, text/plain, */*',
        },
      });
      const body = await upstream.text();
      res.setHeader('Content-Type', 'application/json; charset=utf-8');

      try {
        JSON.parse(body);
        res.statusCode = upstream.status;
        res.end(body);
      } catch {
        res.statusCode = 502;
        res.end(JSON.stringify({ error: 'Invalid JSON returned by JioSaavn upstream' }));
      }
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
            urlPattern: /\/api\//i,
            handler: 'NetworkOnly',
          },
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
