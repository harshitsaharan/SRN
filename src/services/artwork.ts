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
  // Any other YouTube thumbnail form (webp, hq720, sddefault, ...) that does not exist: the classic one always does.
  const yt = /^https?:\/\/i\d?\.ytimg\.com\/vi(?:_webp)?\/([\w-]{6,15})\/(?!hqdefault\.jpg)/i.exec(failed);
  if (yt && !/\/maxresdefault\.jpg/i.test(failed)) return `https://i.ytimg.com/vi/${yt[1]}/hqdefault.jpg`;
  if (/saavncdn\.com/i.test(failed) && /-(500x500|350x350)\./i.test(failed)) return failed.replace(/-(500x500|350x350)\./i, '-150x150.');
  if (/\/maxresdefault\.jpg/i.test(failed)) return failed.replace(/\/maxresdefault\.jpg.*$/i, '/hqdefault.jpg');
  if (/mzstatic\.com/i.test(failed) && /\/1200x1200bb\./i.test(failed)) return failed.replace('/1200x1200bb.', '/600x600bb.');
  if (/=w1200-h1200-l90-rj$/i.test(failed)) return failed.replace(/=w1200-h1200-l90-rj$/i, '=w544-h544-l90-rj');
  return null;
}

const PLACEHOLDER_COVER = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5b2a45"/><stop offset="1" stop-color="#1c1420"/></linearGradient></defs><rect width="200" height="200" fill="url(#g)"/><g fill="none" stroke="#ffffff" stroke-opacity=".55" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"><path d="M122 62v66"/><path d="M122 62l30-8v62"/><circle cx="104" cy="130" r="17" fill="#ffffff" fill-opacity=".2"/><circle cx="134" cy="118" r="17" fill="#ffffff" fill-opacity=".2"/></g></svg>'
)}`;

let installed = false;

/** Any <img> that fails on an upgraded URL silently falls back to the smaller one (once). */
export function installCoverFallback(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener(
    'error',
    (event) => {
      const img = event.target;
      if (!(img instanceof HTMLImageElement)) return;
      const failedSrc = img.currentSrc || img.src;
      if (!failedSrc || failedSrc.startsWith('data:')) return;
      recordCoverFailure(failedSrc);
      // First chance: some image hosts refuse requests that carry the app's referrer. Ask again without one.
      if (img.dataset.coverRetry !== failedSrc && /^https?:/i.test(failedSrc)) {
        img.dataset.coverRetry = failedSrc;
        img.referrerPolicy = 'no-referrer';
        img.removeAttribute('src');
        img.src = failedSrc;
        return;
      }
      // React reuses the same <img> for the next song: a new src that we did not set starts the chain again.
      if (img.dataset.coverSet !== failedSrc) delete img.dataset.coverFallback;
      const next = img.dataset.coverFallback === '1' ? null : fallbackCoverUrl(failedSrc);
      if (next) {
        img.dataset.coverFallback = '1';
        img.dataset.coverSet = next;
        img.src = next;
        return;
      }
      // Nothing better exists for this cover: show a clean placeholder instead of a broken-image icon.
      img.dataset.coverFallback = 'placeholder';
      // Tell the app: it looks the song's cover up in the official catalog and replaces it everywhere.
      try {
        window.dispatchEvent(new CustomEvent('srn-cover-failed', { detail: { src: failedSrc } }));
      } catch {
        /* no-op */
      }
      img.dataset.coverSet = PLACEHOLDER_COVER;
      img.removeAttribute('srcset');
      img.src = PLACEHOLDER_COVER;
    },
    true
  );
  window.addEventListener(
    'load',
    (event) => {
      const img = event.target;
      if (!(img instanceof HTMLImageElement)) return;
      const src = img.currentSrc || img.src;
      if (img.dataset.coverSet !== src) delete img.dataset.coverFallback;
      if (img.dataset.coverFallback === '1') return;
      if (/\/maxresdefault\.jpg/i.test(src) && img.naturalWidth === 120 && img.naturalHeight === 90) {
        const next = fallbackCoverUrl(src);
        if (!next) return;
        img.dataset.coverFallback = '1';
        img.dataset.coverSet = next;
        img.src = next;
      }
    },
    true
  );
}

/** A key that stays the same across the size / quality variants of one cover, to match a failed image to its songs. */
export function coverIdentityKey(url: string | undefined | null): string {
  return (url ?? '')
    .replace(/\?.*$/, '')
    .replace(/\/(?:maxres|hq|sd|mq)?(?:default|\d+)\.(?:jpg|webp)$/i, '/D')
    .replace(/=[wsh]\d.*$/i, '')
    .replace(/-(?:150x150|350x350|500x500)\./i, '.')
    .replace(/\/\d+x\d+(?:bb|cc|sr)?\./i, '/S.');
}

const coverFailures: { host: string; path: string; at: number }[] = [];

function recordCoverFailure(url: string): void {
  try {
    const u = new URL(url);
    coverFailures.unshift({ host: u.host, path: u.pathname.slice(0, 40), at: Date.now() });
    if (coverFailures.length > 30) coverFailures.pop();
  } catch {
    /* not a URL */
  }
}

/** Recent cover load failures (newest first), for the Signal Path report. */
export function getCoverFailures(): { host: string; path: string; at: number }[] {
  return coverFailures.slice();
}
