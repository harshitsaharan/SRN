import type { Track } from '../types/music';
import { splitArtistCreditsList } from '../utils/artistCredits.ts';

export type TrackVersionKind =
  | 'original'
  | 'remix'
  | 'live'
  | 'acoustic'
  | 'clean'
  | 'explicit'
  | 'instrumental'
  | 'slowed_edit';

export interface ProviderIdMap {
  jiosaavn?: string;
  youtube?: string;
  apple?: string;
  audius?: string;
  local?: string;
}

export interface CanonicalTrackIdentity {
  canonicalKey: string;
  baseTitle: string;
  primaryArtist: string;
  featuredArtists: string[];
  version: TrackVersionKind;
  albumKey: string;
  durationSec: number;
  providerIds: ProviderIdMap;
}

function stripDiacritics(input: string): string {
  return input.normalize('NFKD').replace(/\p{M}/gu, '');
}

export function normalizeBaseTitle(title?: string): string {
  const safe = typeof title === 'string' ? title : '';
  return stripDiacritics(safe)
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]|\{.*?\}/g, ' ')
    .replace(
      /\b(official\s*(music\s*)?(video|audio|lyric\s*video|visualizer)|hd|4k|hq|explicit|clean|remix|live|acoustic|unplugged|instrumental|karaoke|slowed|reverb|sped\s*up|nightcore|version|edit)\b/gi,
      ' '
    )
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitArtistCredits(rawArtist?: string): {
  primary: string;
  featured: string[];
} {
  const safe = typeof rawArtist === 'string' ? rawArtist.trim() : '';
  if (!safe) return { primary: '', featured: [] };

  const cleanPart = (part: string) =>
    stripDiacritics(part)
      .toLowerCase()
      .replace(/\(.*?\)|\[.*?\]/g, ' ')
      .replace(/(?:\b(?:topic|vevo|official|music\s*channel|records)\b|(?<=\w)vevo$)/gi, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const parts = splitArtistCreditsList(safe, {
    includeSemicolon: true,
    includeWith: true,
  })
    .map(cleanPart)
    .filter(Boolean);

  if (parts.length === 0) return { primary: '', featured: [] };
  return {
    primary: parts[0],
    featured: Array.from(new Set(parts.slice(1))).filter((p) => p !== parts[0]),
  };
}

export function extractTrackVersion(title?: string, album?: string): TrackVersionKind {
  const text = `${title ?? ''} ${album ?? ''}`.toLowerCase();
  if (/\b(slowed|reverb|sped\s*up|nightcore|8d\s*audio)\b/i.test(text)) return 'slowed_edit';
  if (/\b(live\s+(?:at|from|in|on|concert|performance|session|tour|unplugged)|\(live\)|\[live\])\b/i.test(text)) {
    return 'live';
  }
  if (/\b(remix|bootleg|flip|club\s*mix|dj\s*mix|vip\s*mix)\b/i.test(text)) return 'remix';
  if (/\b(acoustic|unplugged)\b/i.test(text)) return 'acoustic';
  if (/\b(instrumental|karaoke)\b/i.test(text)) return 'instrumental';
  if (/\b(clean\s*(?:version|edit))\b|\(clean\)|\[clean\]/i.test(text)) return 'clean';
  if (/\b(explicit)\b|\(explicit\)|\[explicit\]/i.test(text)) return 'explicit';
  return 'original';
}

export function extractProviderIds(track: Track): ProviderIdMap {
  const ids: ProviderIdMap = {};
  const id = track.id || '';
  if (id.startsWith('saavn-')) ids.jiosaavn = id.slice(6);
  else if (id.startsWith('apple-song-')) ids.apple = id.slice(11);
  else if (id.startsWith('apple-album-')) ids.apple = id.slice(12);
  else if (id.startsWith('audius-')) ids.audius = id.slice(7);
  else if (id.startsWith('local-')) ids.local = id.slice(6);
  if (track.ytVideoId) ids.youtube = track.ytVideoId;
  else if (id.startsWith('yt-')) ids.youtube = id.slice(3);
  return ids;
}

export function buildCanonicalIdentity(track: Track): CanonicalTrackIdentity {
  const baseTitle = normalizeBaseTitle(track.title);
  const { primary, featured } = splitArtistCredits(track.artist);
  const version = extractTrackVersion(track.title, track.album);
  const albumKey = normalizeBaseTitle(track.album);
  const durationSec = Number.isFinite(track.duration) ? Math.max(0, Math.round(track.duration)) : 0;
  const canonicalKey =
    baseTitle && primary
      ? `${baseTitle}::${primary}::${version}`
      : track.id || `${baseTitle}::${version}`;

  return {
    canonicalKey,
    baseTitle,
    primaryArtist: primary,
    featuredArtists: featured,
    version,
    albumKey,
    durationSec,
    providerIds: extractProviderIds(track),
  };
}

function versionsCompatibleForDedupe(a: TrackVersionKind, b: TrackVersionKind): boolean {
  if (a === b) return true;
  // Treat unmarked original and explicit album metadata as potentially same recording,
  // while keeping live/remix/acoustic/clean/instrumental strictly distinct.
  if ((a === 'original' && b === 'explicit') || (a === 'explicit' && b === 'original')) {
    return true;
  }
  return false;
}

export function areCanonicalDuplicates(trackA: Track, trackB: Track): boolean {
  if (!trackA || !trackB) return false;
  if (trackA.id && trackB.id && trackA.id === trackB.id) return true;

  const a = buildCanonicalIdentity(trackA);
  const b = buildCanonicalIdentity(trackB);

  if (a.providerIds.youtube && b.providerIds.youtube && a.providerIds.youtube === b.providerIds.youtube) {
    return versionsCompatibleForDedupe(a.version, b.version);
  }
  if (a.providerIds.jiosaavn && b.providerIds.jiosaavn && a.providerIds.jiosaavn === b.providerIds.jiosaavn) {
    return versionsCompatibleForDedupe(a.version, b.version);
  }

  if (!versionsCompatibleForDedupe(a.version, b.version)) {
    return false;
  }
  if (!a.baseTitle || !b.baseTitle) return false;

  const titleMatches =
    a.baseTitle === b.baseTitle ||
    (a.baseTitle.length >= 6 &&
      b.baseTitle.length >= 6 &&
      (a.baseTitle.startsWith(b.baseTitle) || b.baseTitle.startsWith(a.baseTitle)));
  if (!titleMatches) return false;

  if (a.primaryArtist && b.primaryArtist) {
    const artistOverlap =
      a.primaryArtist === b.primaryArtist ||
      a.featuredArtists.includes(b.primaryArtist) ||
      b.featuredArtists.includes(a.primaryArtist) ||
      (a.primaryArtist.length >= 4 &&
        b.primaryArtist.length >= 4 &&
        (a.primaryArtist.includes(b.primaryArtist) || b.primaryArtist.includes(a.primaryArtist)));
    if (!artistOverlap) return false;
  } else {
    return false;
  }

  if (a.durationSec > 30 && b.durationSec > 30) {
    if (Math.abs(a.durationSec - b.durationSec) > 18) {
      return false;
    }
  }

  return true;
}

export function dedupeCanonicalTracks(
  candidates: readonly Track[],
  excludedTracks: readonly Track[] = []
): Track[] {
  const accepted: Track[] = [];
  for (const cand of candidates) {
    if (!cand || !cand.id || !cand.title) continue;
    if (excludedTracks.some((ex) => areCanonicalDuplicates(cand, ex))) continue;
    if (accepted.some((existing) => areCanonicalDuplicates(cand, existing))) continue;
    accepted.push(cand);
  }
  return accepted;
}
