import type { Track } from '../types/music';

const blockedTitlePatterns = [
  /\breactions?\b/i,
  /\breacting to\b/i,
  /\breview\b/i,
  /\bbreakdown\b/i,
  /\bpodcast\b/i,
  /\binterview\b/i,
  /\bconcert\b/i,
  /\blive\b/i,
  /\bmash[\s-]?up\b/i,
  /\bkaraoke\b/i,
  /\bcover version\b/i,
];

function normalizeArtist(value: string): string {
  return value
    .normalize('NFKD')
    .toLocaleLowerCase()
    .replace(/(?:topic|vevo|official)$/i, '')
    .replace(/\b(topic|vevo|official|music channel|music)\b/g, ' ')
    .replace(/[^a-z0-9\u0900-\u097f\u0a00-\u0a7f\uac00-\ud7af]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function hasPrimaryArtistCredit(trackArtist: string, queriedArtist: string): boolean {
  const expected = normalizeArtist(queriedArtist);
  if (!expected) return false;
  const credits = trackArtist
    .split(/\s*(?:,|;|&|\bfeat(?:uring)?\.?\b|\bwith\b|\bx\b)\s*/i)
    .map(normalizeArtist)
    .filter(Boolean);
  return credits.some((credit) => credit === expected);
}

export function isOfficialArtistTrack(track: Track, queriedArtist: string): boolean {
  if (!hasPrimaryArtistCredit(track.artist, queriedArtist)) return false;
  if (!Number.isFinite(track.duration) || track.duration < 0 || track.duration > 900) return false;
  if (blockedTitlePatterns.some((pattern) => pattern.test(track.title))) return false;
  return true;
}

export function filterOfficialArtistTracks(tracks: Track[], queriedArtist: string): Track[] {
  return tracks.filter((track) => isOfficialArtistTrack(track, queriedArtist));
}
