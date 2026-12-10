import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { Track } from '../types/music';
import { parseLrc } from '../utils/lrcParser';
import {
  cleanPrimaryArtist,
  cleanSongTitle,
  pickFromLrcLib,
  plainTextToTimedLrc,
  type LrcLibItem,
  type ResolvedLyrics,
} from './lyricsUtils.ts';

export { pickFromLrcLib, type LrcLibItem, type ResolvedLyrics };

const NEGATIVE_LYRICS_CACHE_TTL_MS = 60_000;
const lyricsCache = new Map<string, { value: ResolvedLyrics | null; cachedAt: number }>();

function stripHtmlBreaks(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .trim();
}

async function httpGetJson(url: string): Promise<unknown | null> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await CapacitorHttp.get({
        url,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'SRN-Music-Player/1.0',
        },
        connectTimeout: 6000,
        readTimeout: 6000,
      });
      if (res.status < 200 || res.status >= 300) return null;
      return typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
    } catch {
      return null;
    }
  }
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 5500);
    const res = await fetch(url, { signal: ctrl.signal });
    clearTimeout(tid);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchRealLyricsForTrack(
  track: Track,
  forceRefresh = false
): Promise<ResolvedLyrics | null> {
  if (!forceRefresh && lyricsCache.has(track.id)) {
    const cached = lyricsCache.get(track.id)!;
    if (cached.value !== null || Date.now() - cached.cachedAt < NEGATIVE_LYRICS_CACHE_TTL_MS) {
      return cached.value;
    }
    lyricsCache.delete(track.id);
  }

  const titleClean = cleanSongTitle(track.title);
  const artistClean = cleanPrimaryArtist(track.artist);

  // 1. Exact LRCLIB lookup
  if (titleClean && artistClean && artistClean !== 'Artist') {
    const exactUrl = `https://lrclib.net/api/get?track_name=${encodeURIComponent(
      titleClean
    )}&artist_name=${encodeURIComponent(artistClean)}${
      track.duration > 30 ? `&duration=${Math.round(track.duration)}` : ''
    }`;
    const exactData = (await httpGetJson(exactUrl)) as LrcLibItem | null;
    if (exactData) {
      const resolved = pickFromLrcLib([exactData], track.duration, artistClean, false);
      if (resolved) {
        lyricsCache.set(track.id, { value: resolved, cachedAt: Date.now() });
        return resolved;
      }
    }
  }

  // 2. Fuzzy LRCLIB search (handles movie tags, featured artists, Bollywood/Punjabi titles)
  const searchQueries = [
    { q: `${titleClean} ${artistClean}`.trim(), strict: false },
    { q: titleClean, strict: Boolean(artistClean && artistClean !== 'Artist') },
  ].filter((entry) => Boolean(entry.q));
  for (const { q, strict } of searchQueries) {
    const searchUrl = `https://lrclib.net/api/search?q=${encodeURIComponent(q)}`;
    const list = (await httpGetJson(searchUrl)) as LrcLibItem[] | null;
    if (Array.isArray(list)) {
      const resolved = pickFromLrcLib(list, track.duration, artistClean, strict);
      if (resolved) {
        lyricsCache.set(track.id, { value: resolved, cachedAt: Date.now() });
        return resolved;
      }
    }
  }

  // 3. JioSaavn lyrics fallback for Saavn tracks
  if (track.id.startsWith('saavn-')) {
    const saavnId = track.id.replace(/^saavn-/, '');
    const qs = new URLSearchParams({
      __call: 'lyrics.get',
      lyrics_id: saavnId,
      api_version: '4',
      _format: 'json',
      _marker: '0',
      ctx: 'web6dot0',
    }).toString();
    const saavnUrl = Capacitor.isNativePlatform()
      ? `https://www.jiosaavn.com/api.php?${qs}`
      : `/api/saavn?${qs}`;
    const jioRes = (await httpGetJson(saavnUrl)) as { lyrics?: string } | null;
    if (jioRes?.lyrics) {
      const cleaned = stripHtmlBreaks(jioRes.lyrics);
      const rawLrc = plainTextToTimedLrc(cleaned, track.duration);
      const lyrics = parseLrc(rawLrc);
      if (lyrics.length > 0) {
        const resolved: ResolvedLyrics = {
          rawLrc,
          lyrics,
          synced: false,
          source: 'Online lyrics',
        };
        lyricsCache.set(track.id, { value: resolved, cachedAt: Date.now() });
        return resolved;
      }
    }
  }

  lyricsCache.set(track.id, { value: null, cachedAt: Date.now() });
  return null;
}
