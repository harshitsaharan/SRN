import { ensureDemoTrackAudioUrl } from '../audio/synthEngine';
import { resolveAlternateTrackSource, resolveTrackStreamUrl } from '../services/ytMusicCatalog';
import { Track } from '../types/music';

interface SrnNativeBridge {
  downloadTrack?: (url: string, fileName: string, title: string) => boolean;
}

interface DownloadOptions {
  signal?: AbortSignal;
}

const WEB_DOWNLOAD_TIMEOUT_MS = 60_000;

function inferAudioExtension(track: Track, resolvedUrl: string): string {
  const fmt = (track.format || '').toLowerCase();
  const cleanUrl = resolvedUrl.split('?')[0].toLowerCase();
  if (cleanUrl.endsWith('.mp3') || fmt.includes('mp3')) return 'mp3';
  if (cleanUrl.endsWith('.flac') || fmt.includes('flac')) return 'flac';
  if (cleanUrl.endsWith('.wav') || fmt.includes('wav')) return 'wav';
  if (cleanUrl.endsWith('.ogg') || fmt.includes('ogg')) return 'ogg';
  if (cleanUrl.endsWith('.aac')) return 'aac';
  if (cleanUrl.endsWith('.m4a') || cleanUrl.endsWith('.mp4') || fmt.includes('aac') || fmt.includes('mp4')) {
    return 'm4a';
  }
  return track.isBuiltIn ? 'wav' : 'm4a';
}

function buildSafeFileName(track: Track, ext: string): string {
  const raw = `${track.title} - ${track.artist}`.trim() || 'SRN-Track';
  const safe = raw
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 72);
  return `${safe || 'SRN-Track'}.${ext}`;
}

function triggerBrowserAnchorDownload(href: string, fileName: string, openBlankFallback = false): void {
  const a = document.createElement('a');
  a.href = href;
  a.download = fileName;
  if (openBlankFallback) {
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  }
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/**
 * Downloads a track directly as a real audio file onto the user's device:
 * - On Android APK: invokes native DownloadManager to save into Downloads/SRN/ with system notification.
 * - On Web Browser: fetches audio blob and triggers browser file download into Downloads.
 */
export async function downloadSongToDevice(
  track: Track,
  options: DownloadOptions = {}
): Promise<{ ok: boolean; message: string }> {
  if (options.signal?.aborted) {
    return { ok: false, message: 'Download cancelled' };
  }

  let url = track.audioUrl;
  if (!url && track.isBuiltIn) {
    const synth = ensureDemoTrackAudioUrl(track.id);
    if (synth?.audioUrl) url = synth.audioUrl;
  }
  if (!url && track.ytVideoId) {
    url = (await resolveTrackStreamUrl(track, options.signal)) ?? '';
  }
  if (!url && !track.isBuiltIn) {
    const alt = await resolveAlternateTrackSource(track, options.signal).catch(() => null);
    if (alt?.audioUrl) url = alt.audioUrl;
  }

  if (!url) {
    return {
      ok: false,
      message: 'No direct audio file link available for this track',
    };
  }

  const ext = inferAudioExtension(track, url);
  const fileName = buildSafeFileName(track, ext);

  // 1. Native Android APK DownloadManager path (saves directly into Downloads/SRN/ without CORS issues)
  const nativeBridge = (window as unknown as { SrnNative?: SrnNativeBridge }).SrnNative;
  if (nativeBridge?.downloadTrack && (url.startsWith('http://') || url.startsWith('https://'))) {
    try {
      const started = nativeBridge.downloadTrack(url, fileName, `${track.title} — ${track.artist}`);
      if (started) {
        return {
          ok: true,
          message: `Downloading "${track.title}" to Downloads/SRN`,
        };
      }
    } catch {
      // Fall through to web download handler
    }
  }

  // 2. Local blob: or data: URLs (WAV demos / imported tracks)
  if (url.startsWith('blob:') || url.startsWith('data:')) {
    triggerBrowserAnchorDownload(url, fileName);
    return {
      ok: true,
      message: `Saved "${fileName}" to your Downloads`,
    };
  }

  // 3. Standard browser fetch -> Blob -> File Save
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort();
  const timeoutId = window.setTimeout(() => controller.abort(), WEB_DOWNLOAD_TIMEOUT_MS);
  options.signal?.addEventListener('abort', abortFromCaller, { once: true });

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    triggerBrowserAnchorDownload(objectUrl, fileName);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    return {
      ok: true,
      message: `Downloaded "${fileName}" to your device`,
    };
  } catch {
    if (options.signal?.aborted) {
      return { ok: false, message: 'Download cancelled' };
    }
    if (controller.signal.aborted) {
      return { ok: false, message: 'Download timed out after 60 seconds' };
    }
    // Final CORS-safe fallback anchor
    triggerBrowserAnchorDownload(url, fileName, true);
    return {
      ok: true,
      message: `Opening "${fileName}" download in browser`,
    };
  } finally {
    window.clearTimeout(timeoutId);
    options.signal?.removeEventListener('abort', abortFromCaller);
  }
}
