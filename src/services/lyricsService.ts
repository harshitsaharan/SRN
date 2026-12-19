import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { Track } from '../types/music';
import { parseLrc } from '../utils/lrcParser';
import {
  buildLyricsLookups,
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

  const lookups = buildLyricsLookups(track.title, track.artist).slice(0, 4);
  const durationQs = track.duration > 30 ? `&duration=${Math.round(track.duration)}` : '';
  const remember = (resolved: ResolvedLyrics) => {
    lyricsCache.set(track.id, { value: resolved, cachedAt: Date.now() });
    return resolved;
  };

  // 1. Exact LRCLIB lookups, all guesses at once (the first guess that matches wins, in order).
  const exactResults = await Promise.all(
    lookups.map(({ title, artist }) =>
      httpGetJson(
        `https://lrclib.net/api/get?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist)}${durationQs}`
      ) as Promise<LrcLibItem | null>
    )
  );
  for (let i = 0; i < lookups.length; i++) {
    const data = exactResults[i];
    if (!data) continue;
    const resolved = pickFromLrcLib([data], track.duration, lookups[i].artist, false, lookups[i].title);
    if (resolved) return remember(resolved);
  }

  // 2. Fuzzy LRCLIB search (handles movie tags, featured artists, Bollywood/Punjabi titles), also all at once.
  const searches: Array<{ url: string; artist: string; title: string; strict: boolean }> = [];
  for (const { title, artist } of lookups.slice(0, 3)) {
    searches.push({
      url: `https://lrclib.net/api/search?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist)}`,
      artist,
      title,
      strict: false,
    });
    searches.push({
      url: `https://lrclib.net/api/search?q=${encodeURIComponent(`${title} ${artist}`.trim())}`,
      artist,
      title,
      strict: false,
    });
  }
  if (lookups[0]) {
    searches.push({
      url: `https://lrclib.net/api/search?q=${encodeURIComponent(lookups[0].title)}`,
      artist: lookups[0].artist,
      title: lookups[0].title,
      strict: true,
    });
  }
  const searchResults = await Promise.all(searches.map((q) => httpGetJson(q.url) as Promise<LrcLibItem[] | null>));
  for (let i = 0; i < searches.length; i++) {
    const list = searchResults[i];
    if (!Array.isArray(list)) continue;
    const { artist, title, strict } = searches[i];
    const resolved = pickFromLrcLib(list, track.duration, artist, strict, title);
    if (resolved) return remember(resolved);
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
