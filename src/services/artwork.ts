/**
 * Cover art helpers. Streaming services give small thumbnails by default (YouTube 480x360 with black bars,
 * Apple 100-600px, Google 60-120px). These rewrite the URL to ask for the big version of the same image.
 */

const YT_THUMB_RX = /^(https?:\/\/i\d?\.ytimg\.com\/vi(?:_webp)?\/[\w-]{6,15})\/(?:default|mqdefault|hqdefault|sddefault|hq720|maxresdefault)\.(?:jpg|webp)(?:\?.*)?$/i;
const APPLE_RX = /(\/)\d+x\d+(?:bb|cc|sr|-\d+)?(\.(?:jpg|png|webp))(?=$|\?)/i;
const GOOGLE_RX = /^(https?:\/\/(?:lh\d\.googleusercontent\.com|yt\d\.ggpht\.com|yt\d\.googleusercontent\.com)\/.+?)(?:=[wsh]\d[\w-]*|-[wsh]\d[\w-]*-c[\w-]*)?$/i;

/** YouTube thumbnails: the 16:9 full frame (no black bars, 1280x720) instead of the 4:3 letterboxed one. */
export function wideYoutubeThumb(url: string): string {
  const match = YT_THUMB_RX.exec(url);
  return match ? `${match[1]}/maxresdefault.jpg` : url;
}

/** The biggest sensible version of a cover, for large artwork such as the full player. */
export function hdCoverUrl(url: string | undefined | null): string {
  if (!url || url.startsWith('data:') || url.startsWith('blob:')) return url ?? '';
  const yt = wideYoutubeThumb(url);
  if (yt !== url) return yt;
  if (/mzstatic\.com/i.test(url) && APPLE_RX.test(url)) return url.replace(APPLE_RX, '$11200x1200bb$2');
  const google = GOOGLE_RX.exec(url);
  if (google && /googleusercontent|ggpht/i.test(url)) return `${google[1]}=w1200-h1200-l90-rj`;
  return url;
}

/** If a rewritten URL does not exist, this is the safe smaller version of it. */
export function fallbackCoverUrl(failed: string): string | null {
  if (/\/maxresdefault\.jpg/i.test(failed)) return failed.replace(/\/maxresdefault\.jpg.*$/i, '/hqdefault.jpg');
  if (/mzstatic\.com/i.test(failed) && /\/1200x1200bb\./i.test(failed)) return failed.replace('/1200x1200bb.', '/600x600bb.');
  if (/=w1200-h1200-l90-rj$/i.test(failed)) return failed.replace(/=w1200-h1200-l90-rj$/i, '=w544-h544-l90-rj');
  return null;
}

let installed = false;

/** Any <img> that fails on an upgraded URL silently falls back to the smaller one (once). */
export function installCoverFallback(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener(
    'error',
    (event) => {
      const img = event.target;
      if (!(img instanceof HTMLImageElement) || img.dataset.coverFallback === '1') return;
      const next = fallbackCoverUrl(img.currentSrc || img.src);
      if (!next) return;
      img.dataset.coverFallback = '1';
      img.src = next;
    },
    true
  );
}

const centeredSquareCache = new Map<string, boolean>();

/**
 * YouTube "art track" thumbnails are a wide 16:9 frame with the square album art in the middle and flat dark sides.
 * Real video frames are not. Looks at the left/right strips: both dark and flat means the middle is the real cover,
 * so the player can crop to that square instead of showing a small picture. Any failure (CORS, decode) returns false.
 */
export function detectCenteredSquareArt(url: string): Promise<boolean> {
  const cached = centeredSquareCache.get(url);
  if (cached !== undefined || typeof Image === 'undefined') return Promise.resolve(cached ?? false);
  return new Promise((resolve) => {
    const done = (value: boolean) => {
      centeredSquareCache.set(url, value);
      resolve(value);
    };
    const probe = new Image();
    probe.crossOrigin = 'anonymous';
    probe.onerror = () => done(false);
    probe.onload = () => {
      try {
        const { naturalWidth: w, naturalHeight: h } = probe;
        if (!w || !h || w / h < 1.3) return done(false);
        const cw = 128;
        const ch = Math.max(8, Math.round((cw * h) / w));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return done(false);
        ctx.drawImage(probe, 0, 0, cw, ch);
        const squareW = Math.round(ch);
        const side = Math.max(2, Math.floor((cw - squareW) / 2) - 2);
        if (side < 4) return done(false);
        const stats = (x0: number, x1: number) => {
          const data = ctx.getImageData(x0, 0, x1 - x0, ch).data;
          let sum = 0;
          let sumSq = 0;
          const n = data.length / 4;
          for (let i = 0; i < data.length; i += 4) {
            const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
            sum += lum;
            sumSq += lum * lum;
          }
          const mean = sum / n;
          return { mean, std: Math.sqrt(Math.max(0, sumSq / n - mean * mean)) };
        };
        const left = stats(0, side);
        const right = stats(cw - side, cw);
        const mid = stats(Math.floor(cw / 2) - 16, Math.floor(cw / 2) + 16);
        const flatDark = (s: { mean: number; std: number }) => s.mean < 40 && s.std < 14;
        done(flatDark(left) && flatDark(right) && (mid.mean > 25 || mid.std > 18));
      } catch {
        done(false);
      }
    };
    probe.src = url;
  });
}
