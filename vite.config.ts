import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function parseDurationText(text?: string): number {
  if (!text) return 225;
  const parts = text.split(':').map((n) => parseInt(n, 10));
  if (parts.some(Number.isNaN)) return 225;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 225;
}

function ytSearchMiddleware(): Plugin {
  return {
    name: 'auris-yt-search-api',
    configureServer(server) {
      server.middlewares.use('/api/yt-search', async (req, res) => {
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
          const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/);
          const items: {
            videoId: string;
            title: string;
            artist: string;
            duration: number;
            thumbnail: string;
          }[] = [];

          if (match) {
            const data = JSON.parse(match[1]);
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
                const artist =
                  v.ownerText?.runs?.map((r: { text?: string }) => r.text || '').join('') ||
                  'YouTube Music';
                const lengthText = v.lengthText?.simpleText;
                const duration = parseDurationText(lengthText);
                // Skip YouTube Shorts (< 45s) unless specifically short
                if (duration < 45) continue;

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

      server.middlewares.use('/api/saavn', async (req, res) => {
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
    },
  };
}

export default defineConfig({
  plugins: [react(), ytSearchMiddleware()],
});
