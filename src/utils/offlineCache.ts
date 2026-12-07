import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { ensureDemoTrackAudioUrl } from '../audio/synthEngine';
import { fetchRealLyricsForTrack } from '../services/lyricsService';
import { resolveAlternateTrackSource, resolveTrackStreamUrl } from '../services/ytMusicCatalog';
import { saveImportedTrack } from '../storage/indexedDb';
import { Track } from '../types/music';
import { parseLrc } from './lrcParser';

const AUDIO_FETCH_TIMEOUT_MS = 45_000;
const ASSET_FETCH_TIMEOUT_MS = 3_500;
const MIN_AUDIO_BLOB_BYTES = 8_192;
const MAX_COVER_CACHE_BYTES = 750_000;

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.split(',').pop() || '' : base64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function inferMimeType(url: string, headerType?: string, formatHint?: string): string {
  const cleanHeader = (headerType || '').split(';')[0].trim().toLowerCase();
  if (cleanHeader.startsWith('audio/')) return cleanHeader;
  const lower = url.split('?')[0].toLowerCase();
  const fmt = (formatHint || '').toLowerCase();
  if (lower.endsWith('.mp3') || fmt.includes('mp3')) return 'audio/mpeg';
  if (lower.endsWith('.flac') || fmt.includes('flac')) return 'audio/flac';
  if (lower.endsWith('.wav') || fmt.includes('wav')) return 'audio/wav';
  if (lower.endsWith('.ogg') || fmt.includes('ogg')) return 'audio/ogg';
  if (lower.endsWith('.webm') || fmt.includes('webm')) return 'audio/webm';
  return 'audio/mp4';
}

function isValidAudioBlob(blob: Blob | null | undefined): blob is Blob {
  if (!blob || blob.size < MIN_AUDIO_BLOB_BYTES) return false;
  const type = (blob.type || '').toLowerCase();
  if (type.includes('text/html') || type.includes('application/json') || type.includes('text/plain')) {
    return false;
  }
  return true;
}

async function fetchBinaryBlob(url: string, formatHint?: string, signal?: AbortSignal): Promise<Blob | null> {
  if (!url) return null;
  if (signal?.aborted) return null;

  if (url.startsWith('blob:') || url.startsWith('data:')) {
    // FIX: a revoked/invalid blob URL makes fetch() throw; return null instead of crashing the caller.
    try {
      const res = await fetch(url, { signal });
      if (!res.ok) return null;
      const blob = await res.blob();
      return isValidAudioBlob(blob) ? blob : null;
    } catch {
      return null;
    }
  }

  // On Android APK / Capacitor native runtime, use CapacitorHttp first to bypass CORS on CDN audio URLs
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await CapacitorHttp.get({
        url,
        responseType: 'blob',
        connectTimeout: 12_000,
        readTimeout: 40_000,
      });
      if (signal?.aborted) return null;
      if (res.status >= 200 && res.status < 300 && res.data) {
        if (res.data instanceof Blob && isValidAudioBlob(res.data)) {
          return res.data;
        }
        if (typeof res.data === 'string' && res.data.length > 64) {
          const contentTypeHeader =
            res.headers?.['Content-Type'] ?? res.headers?.['content-type'] ?? '';
          const mime = inferMimeType(url, contentTypeHeader, formatHint);
          const bytes = base64ToUint8Array(res.data);
          const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mime });
          if (isValidAudioBlob(blob)) return blob;
        }
      }
    } catch {
      // Fall through to browser fetch
    }
  }

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  const timer = globalThis.setTimeout(() => controller.abort(), AUDIO_FETCH_TIMEOUT_MS);
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const rawBlob = await res.blob();
    const typedBlob =
      rawBlob.type && rawBlob.type.startsWith('audio/')
        ? rawBlob
        : new Blob([rawBlob], { type: inferMimeType(url, res.headers.get('content-type') || undefined, formatHint) });
    return isValidAudioBlob(typedBlob) ? typedBlob : null;
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function cacheCoverAsDataUrl(coverUrl: string): Promise<string> {
  if (!coverUrl || coverUrl.startsWith('data:') || coverUrl.startsWith('blob:')) {
    return coverUrl;
  }
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), ASSET_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(coverUrl, { signal: controller.signal });
    if (!res.ok) return coverUrl;
    const blob = await res.blob();
    if (!blob.size || blob.size > MAX_COVER_CACHE_BYTES || !blob.type.startsWith('image/')) {
      return coverUrl;
    }
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : coverUrl);
      reader.onerror = () => resolve(coverUrl);
      reader.readAsDataURL(blob);
    });
  } catch {
    return coverUrl;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

async function resolveCoverAndLyrics(track: Track): Promise<{
  coverUrl: string;
  rawLrc?: string;
  lyrics: Track['lyrics'];
}> {
  const coverPromise = cacheCoverAsDataUrl(track.coverUrl);

  const lyricsPromise: Promise<{ rawLrc?: string; lyrics: Track['lyrics'] }> =
    track.rawLrc || track.lyrics.length > 0 || track.isBuiltIn
      ? Promise.resolve({ rawLrc: track.rawLrc, lyrics: track.lyrics })
      : Promise.race([
          fetchRealLyricsForTrack(track, false)
            .then((res) => {
              if (!res) return { rawLrc: track.rawLrc, lyrics: track.lyrics };
              const rawLrc = res.rawLrc;
              const lyrics =
                res.lyrics.length > 0 ? res.lyrics : rawLrc ? parseLrc(rawLrc) : track.lyrics;
              return { rawLrc, lyrics };
            })
            .catch(() => ({ rawLrc: track.rawLrc, lyrics: track.lyrics })),
          new Promise<{ rawLrc?: string; lyrics: Track['lyrics'] }>((resolve) =>
            globalThis.setTimeout(() => resolve({ rawLrc: track.rawLrc, lyrics: track.lyrics }), 3000)
          ),
        ]);

  const [coverUrl, lyricData] = await Promise.all([coverPromise, lyricsPromise]);
  return {
    coverUrl,
    rawLrc: lyricData.rawLrc,
    lyrics: lyricData.lyrics,
  };
}

/**
 * Caches any online or streaming track directly inside IndexedDB so it plays
 * completely offline across Library, Playlists, Liked Music, and Up Next Queue
 * using full Web Audio DSP / EQ / Crossfade.
 */
export async function saveTrackOfflineInApp(
  track: Track,
  signal?: AbortSignal
): Promise<{ ok: boolean; track?: Track; message: string }> {
  if (signal?.aborted) {
    return { ok: false, message: 'Offline save cancelled' };
  }

  let candidateUrl = track.audioUrl;
  if (!candidateUrl && track.isBuiltIn) {
    const synth = ensureDemoTrackAudioUrl(track.id);
    if (synth?.audioUrl) candidateUrl = synth.audioUrl;
  }
  if (!candidateUrl && track.ytVideoId) {
    candidateUrl = (await resolveTrackStreamUrl(track, signal)) ?? '';
  }

  let audioBlob: Blob | null = null;
  if (candidateUrl) {
    audioBlob = await fetchBinaryBlob(candidateUrl, track.format, signal);
  }

  // Fallback: if initial URL failed/expired or was missing, try resolving an alternate direct CDN match
  let fallbackVideoId = track.ytVideoId;
  if (!audioBlob && !signal?.aborted) {
    const alt = await resolveAlternateTrackSource(track, signal).catch(() => null);
    if (alt?.audioUrl) {
      candidateUrl = alt.audioUrl;
      fallbackVideoId = alt.ytVideoId ?? fallbackVideoId;
      audioBlob = await fetchBinaryBlob(alt.audioUrl, track.format, signal);
    }
  }

  if (signal?.aborted) {
    return { ok: false, message: 'Offline save cancelled' };
  }

  if (!audioBlob) {
    return {
      ok: false,
      message: `Could not cache "${track.title}" offline — stream unavailable`,
    };
  }

  const { coverUrl, rawLrc, lyrics } = await resolveCoverAndLyrics(track);
  const baseSource = track.sourceLabel
    ? track.sourceLabel.replace(/\s*•\s*Offline$/i, '').trim()
    : 'Saved Offline';

  // FIX: if saving to IndexedDB fails (storage full / unavailable) return { ok: false }
  // instead of throwing, and release the object URL so it doesn't leak.
  let offlineObjectUrl = '';
  try {
    offlineObjectUrl = URL.createObjectURL(audioBlob);

    const offlineTrack: Track = {
      ...track,
      ytVideoId: fallbackVideoId,
      isBuiltIn: false,
      cachedOffline: true,
      audioUrl: offlineObjectUrl,
      coverUrl,
      rawLrc,
      lyrics,
      fileSizeBytes: audioBlob.size,
      addedAt: track.addedAt || Date.now(),
      sourceLabel: baseSource === 'Saved Offline' ? 'Saved Offline' : `${baseSource} • Offline`,
    };

    await saveImportedTrack(offlineTrack, audioBlob);

    return {
      ok: true,
      track: offlineTrack,
      message: `Saved "${track.title}" offline in app`,
    };
  } catch {
    if (offlineObjectUrl) URL.revokeObjectURL(offlineObjectUrl);
    return {
      ok: false,
      message: `Could not save "${track.title}" offline — storage full or unavailable`,
    };
  }
}
