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
  window.addEventListener(
    'load',
    (event) => {
      const img = event.target;
      if (!(img instanceof HTMLImageElement) || img.dataset.coverFallback === '1') return;
      const src = img.currentSrc || img.src;
      if (/\/maxresdefault\.jpg/i.test(src) && img.naturalWidth === 120 && img.naturalHeight === 90) {
        const next = fallbackCoverUrl(src);
        if (!next) return;
        img.dataset.coverFallback = '1';
        img.src = next;
      }
    },
    true
  );
}
