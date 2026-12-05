import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Track } from '../types/music';

const API_URL = 'https://api.listenbrainz.org/1/submit-listens';
const REQUEST_TIMEOUT_MS = 6000;

const GENERIC_ALBUMS = new Set([
  'single',
  'online stream',
  'global music catalog',
  'global stream',
  'worldwide',
  'unknown',
  'album',
]);

const INVALID_ARTISTS = new Set([
  '',
  'artist',
  'unknown artist',
  'local library',
  'various artists',
]);

const INVALID_TITLES = new Set([
  '',
  'unknown title',
  'untitled',
]);

function normalizeUnixSeconds(timestamp?: number): number {
  if (!timestamp || !Number.isFinite(timestamp) || timestamp <= 0) {
    return Math.floor(Date.now() / 1000);
  }
  return timestamp > 1e11 ? Math.floor(timestamp / 1000) : Math.floor(timestamp);
}

function buildPayload(track: Track, listenType: 'playing_now' | 'single', listenedAt?: number) {
  const durationMs = Math.round((track.duration || 0) * 1000);
  const additionalInfo: Record<string, unknown> = {
    submission_client: 'SRN - Web Audio Player',
    media_player: 'SRN - Web Audio Player DSP',
  };
  if (durationMs > 0) {
    additionalInfo.duration_ms = durationMs;
  }

  const trackMetadata: Record<string, unknown> = {
    artist_name: track.artist.trim(),
    track_name: track.title.trim(),
    additional_info: additionalInfo,
  };

  const cleanAlbum = (track.album || '').trim();
  if (cleanAlbum && !GENERIC_ALBUMS.has(cleanAlbum.toLowerCase())) {
    trackMetadata.release_name = cleanAlbum;
  }

  const entry: Record<string, unknown> = { track_metadata: trackMetadata };
  if (listenType === 'single') {
    entry.listened_at = normalizeUnixSeconds(listenedAt);
  }

  return {
    listen_type: listenType,
    payload: [entry],
  };
}

export async function submitListenBrainz(
  token: string,
  track: Track,
  listenType: 'playing_now' | 'single',
  listenedAt?: number
): Promise<boolean> {
  const cleanToken = token.trim();
  if (!cleanToken || track.isBuiltIn) return false;

  const cleanArtist = (track.artist || '').trim();
  const cleanTitle = (track.title || '').trim();
  if (
    INVALID_ARTISTS.has(cleanArtist.toLowerCase()) ||
    INVALID_TITLES.has(cleanTitle.toLowerCase())
  ) {
    return false;
  }

  const payload = buildPayload(track, listenType, listenedAt);
  const headers = {
    Authorization: `Token ${cleanToken}`,
    'Content-Type': 'application/json',
  };

  if (Capacitor.isNativePlatform()) {
    try {
      const res = await CapacitorHttp.post({
        url: API_URL,
        headers,
        data: payload,
        connectTimeout: REQUEST_TIMEOUT_MS,
        readTimeout: REQUEST_TIMEOUT_MS,
      });
      return res.status >= 200 && res.status < 300;
    } catch {
      return false;
    }
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
