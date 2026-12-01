import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { LyricLine, Track } from '../types/music';
import { parseLrc } from '../utils/lrcParser';

export interface ResolvedLyrics {
  rawLrc: string;
  lyrics: LyricLine[];
  synced: boolean;
  source: string;
}

const lyricsCache = new Map<string, ResolvedLyrics | null>();

function cleanSongTitle(raw: string): string {
  return raw
    .replace(/\(From\s+["'“].*?["'”]\)/gi, '')
    .replace(/\(feat\..*?\)|\[.*?\]/gi, '')
    .replace(/-\s*(Official|Lyrical|Audio|Video|Full Song|Reprise|Unplugged|Slowed).*$/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanPrimaryArtist(raw: string): string {
  return (
    raw
      .split(/[,&|•]/)[0]
      .replace(/Official|VEVO|Music|Topic/gi, '')
      .trim() || raw.trim()
  );
}

function plainTextToTimedLrc(plain: string, durationSec: number): string {
  const lines = plain
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return '';

  const usableDuration = Math.max(30, (durationSec || 210) - 10);
  const startOffset = Math.min(8, usableDuration * 0.05);
  const step = Math.max(1.5, (usableDuration - startOffset) / lines.length);

  return lines
    .map((line, i) => {
      const t = startOffset + i * step;
      const mins = Math.floor(t / 60)
        .toString()
        .padStart(2, '0');
      const secs = (t % 60).toFixed(2).padStart(5, '0');
      return `[${mins}:${secs}]${line}`;
    })
    .join('\n');
}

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

interface LrcLibItem {
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  trackName?: string;
  artistName?: string;
  duration?: number;
}

function pickFromLrcLib(items: LrcLibItem[], durationSec: number): ResolvedLyrics | null {
  if (!Array.isArray(items) || items.length === 0) return null;
  const withSynced = items.find((it) => typeof it.syncedLyrics === 'string' && it.syncedLyrics.trim().length > 20);
  if (withSynced?.syncedLyrics) {
    const lyrics = parseLrc(withSynced.syncedLyrics);
    if (lyrics.length > 0) {
      return {
        rawLrc: withSynced.syncedLyrics,
        lyrics,
        synced: true,
        source: 'LRCLIB Synced',
      };
    }
  }

  const withPlain = items.find((it) => typeof it.plainLyrics === 'string' && it.plainLyrics.trim().length > 20);
  if (withPlain?.plainLyrics) {
    const rawLrc = plainTextToTimedLrc(withPlain.plainLyrics, durationSec);
    const lyrics = parseLrc(rawLrc);
    if (lyrics.length > 0) {
      return {
        rawLrc,
        lyrics,
        synced: false,
        source: 'LRCLIB Timed',
      };
    }
  }

  return null;
}

export async function fetchRealLyricsForTrack(
  track: Track,
  forceRefresh = false
): Promise<ResolvedLyrics | null> {
  if (!forceRefresh && lyricsCache.has(track.id)) {
    return lyricsCache.get(track.id) ?? null;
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
      const resolved = pickFromLrcLib([exactData], track.duration);
      if (resolved) {
        lyricsCache.set(track.id, resolved);
        return resolved;
      }
    }
  }

  // 2. Fuzzy LRCLIB search (handles movie tags, featured artists, Bollywood/Punjabi titles)
  for (const q of [`${titleClean} ${artistClean}`.trim(), titleClean].filter(Boolean)) {
    const searchUrl = `https://lrclib.net/api/search?q=${encodeURIComponent(q)}`;
    const list = (await httpGetJson(searchUrl)) as LrcLibItem[] | null;
    if (Array.isArray(list)) {
      const resolved = pickFromLrcLib(list, track.duration);
      if (resolved) {
        lyricsCache.set(track.id, resolved);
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
          source: 'JioSaavn Lyrics',
        };
        lyricsCache.set(track.id, resolved);
        return resolved;
      }
    }
  }

  lyricsCache.set(track.id, null);
  return null;
}
