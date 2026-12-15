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

const NOISE_WORDS =
  'official|audio|video|music video|lyrics?|lyrical|visuali[sz]er|hd|hq|4k|remaster(?:ed)?|explicit|clean|full song|full video|mv|m/v|live|prod\\.?[^)\\]]*|slowed|reverb|sped up|extended|radio edit|reprise|unplugged|topic';

export function cleanSongTitle(raw: string): string {
  return raw
    .replace(/\(From\s+["'“].*?["'”]\)/gi, '')
    .replace(/\((?:feat|ft|featuring)\.?\s+[^)]*\)|\[[^\]]*\]/gi, '')
    // bracket groups that only carry video/release noise: (Official Video), (Lyrics), (Audio), (Remastered 2011)
    .replace(new RegExp(`\\(\\s*(?:${NOISE_WORDS})[^)]*\\)`, 'gi'), '')
    .replace(/-\s*(Official|Lyrical|Audio|Video|Full Song|Reprise|Unplugged|Slowed).*$/gi, '')
    // trailing featured artists written without brackets: "Song ft. Someone"
    .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i, '')
    // "Song | Official Video" style suffixes
    .replace(/\s*[|｜]\s*.*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface LyricsLookup {
  title: string;
  artist: string;
}

function looksLikeChannel(name: string): boolean {
  return /\b(topic|vevo|records|recordings|music|official|entertainment|lemonade|tv|network|label|channel|studios?)\b/i.test(name);
}

/**
 * Builds ordered lookup guesses for a track. YouTube titles are often "Artist - Song (Official Video)"
 * with the uploader channel as the artist, so the real artist and song are taken from the title when it has that shape.
 */
export function buildLyricsLookups(rawTitle: string, rawArtist: string): LyricsLookup[] {
  const lookups: LyricsLookup[] = [];
  const seen = new Set<string>();
  const add = (title: string, artist: string) => {
    const t = title.trim();
    const a = artist.trim();
    if (!t) return;
    const key = `${t.toLowerCase()}|${a.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    lookups.push({ title: t, artist: a });
  };

  const channelArtist = cleanPrimaryArtist(rawArtist);
  const fullArtist = rawArtist
    .replace(/\s*-\s*(Topic|VEVO)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const artistVariants = [channelArtist];
  if (fullArtist && fullArtist !== channelArtist && !looksLikeChannel(fullArtist)) artistVariants.push(fullArtist);

  const dashed = rawTitle.match(/^\s*(.+?)\s+[-–—]\s+(.+)$/);
  if (dashed) {
    const left = cleanPrimaryArtist(dashed[1]);
    const right = cleanSongTitle(dashed[2]);
    const leftNorm = normMeta(left);
    const knownArtist = artistVariants.some((a) => {
      const n = normMeta(a);
      return n && (n === leftNorm || n.includes(leftNorm) || leftNorm.includes(n));
    });
    if (right) {
      // Title-embedded artist first when it matches the uploader or the uploader looks like a channel.
      if (knownArtist || looksLikeChannel(rawArtist)) add(right, left);
      else add(right, channelArtist);
      if (!knownArtist) add(right, left);
    }
  }

  const cleaned = cleanSongTitle(rawTitle);
  for (const a of artistVariants) add(cleaned, a);
  return lookups.filter((l) => l.artist && l.artist !== 'Artist');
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

function titlesRelated(a: string, b: string): boolean {
  if (!a || !b) return true;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const ta = new Set(a.split(' ').filter(Boolean));
  const tb = new Set(b.split(' ').filter(Boolean));
  let shared = 0;
  for (const w of ta) if (tb.has(w)) shared += 1;
  return shared / Math.max(1, Math.min(ta.size, tb.size)) >= 0.6;
}

export function pickFromLrcLib(
  items: LrcLibItem[],
  durationSec: number,
  expectedArtist = '',
  requireStrongMatch = false,
  expectedTitle = ''
): ResolvedLyrics | null {
  if (!Array.isArray(items) || items.length === 0) return null;
  const targetArtist = normMeta(expectedArtist);
  const targetTitle = normMeta(expectedTitle);
  const scored = items
    .map((item) => {
      const hasSynced = typeof item.syncedLyrics === 'string' && item.syncedLyrics.trim().length > 20;
      const hasPlain = typeof item.plainLyrics === 'string' && item.plainLyrics.trim().length > 20;
      if (!hasSynced && !hasPlain) return null;

      if (targetTitle && item.trackName && !titlesRelated(targetTitle, normMeta(item.trackName))) return null;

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
