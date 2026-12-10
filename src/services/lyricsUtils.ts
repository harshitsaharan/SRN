import type { LyricLine } from '../types/music.ts';
import { parseLrc } from '../utils/lrcParser.ts';

export interface ResolvedLyrics {
  rawLrc: string;
  lyrics: LyricLine[];
  synced: boolean;
  source: string;
}

export interface LrcLibItem {
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  trackName?: string;
  artistName?: string;
  duration?: number;
}

export function cleanSongTitle(raw: string): string {
  return raw
    .replace(/\(From\s+["'“].*?["'”]\)/gi, '')
    .replace(/\((?:feat|ft|featuring)\.?\s+[^)]*\)|\[[^\]]*\]/gi, '')
    .replace(/-\s*(Official|Lyrical|Audio|Video|Full Song|Reprise|Unplugged|Slowed).*$/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanPrimaryArtist(raw: string): string {
  return (
    raw
      .split(/[,&|•]/)[0]
      .replace(/\s*-\s*(Topic|VEVO)\b/gi, '')
      .replace(/\b(Official|VEVO|Music|Topic)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim() || raw.trim()
  );
}

export function plainTextToTimedLrc(plain: string, durationSec: number): string {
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

function normMeta(value?: string): string {
  return (value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f\u0a00-\u0a7f\uac00-\ud7af\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function pickFromLrcLib(
  items: LrcLibItem[],
  durationSec: number,
  expectedArtist = '',
  requireStrongMatch = false
): ResolvedLyrics | null {
  if (!Array.isArray(items) || items.length === 0) return null;
  const targetArtist = normMeta(expectedArtist);
  const scored = items
    .map((item) => {
      const hasSynced = typeof item.syncedLyrics === 'string' && item.syncedLyrics.trim().length > 20;
      const hasPlain = typeof item.plainLyrics === 'string' && item.plainLyrics.trim().length > 20;
      if (!hasSynced && !hasPlain) return null;

      const candArtist = normMeta(item.artistName);
      const artistMatched = Boolean(
        targetArtist &&
          candArtist &&
          (candArtist === targetArtist ||
            candArtist.includes(targetArtist) ||
            targetArtist.includes(candArtist))
      );
      const durDiff =
        durationSec > 30 && typeof item.duration === 'number' && item.duration > 30
          ? Math.abs(item.duration - durationSec)
          : 0;
      if (requireStrongMatch && targetArtist && candArtist && !artistMatched && durDiff > 25) {
        return null;
      }
      let score = hasSynced ? 20 : 5;
      if (artistMatched) score += 40;
      else if (targetArtist && candArtist) score -= 25;
      if (durDiff > 0) {
        score -= Math.min(35, durDiff * 0.5);
      } else if (durationSec > 30 && typeof item.duration === 'number' && item.duration > 30) {
        score += 10;
      }
      return { item, score };
    })
    .filter((entry): entry is { item: LrcLibItem; score: number } => entry !== null)
    .sort((a, b) => b.score - a.score);

  for (const { item } of scored) {
    if (typeof item.syncedLyrics === 'string' && item.syncedLyrics.trim().length > 20) {
      const lyrics = parseLrc(item.syncedLyrics);
      if (lyrics.length > 0) {
        return {
          rawLrc: item.syncedLyrics,
          lyrics,
          synced: true,
          source: 'LRCLIB Synced',
        };
      }
    }
    if (typeof item.plainLyrics === 'string' && item.plainLyrics.trim().length > 20) {
      const rawLrc = plainTextToTimedLrc(item.plainLyrics, durationSec);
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
  }

  return null;
}
