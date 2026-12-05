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

const compilationTitlePatterns = [
  /\btop\s*\d+\b/i,
  /\bbest\s+of\b/i,
  /\b(?:all|full)\s+songs?\b/i,
  /\bfull\s+album\b/i,
  /\bjukebox\b/i,
  /\bcompilation\b/i,
  /\bnon[\s-]?stop\b/i,
  /\bmegamix\b/i,
  /\bplaylist\b/i,
  /\b\d+\s*(?:hr|hours?|mins?|minutes?)\b/i,
  /\b(?:slowed|reverb|nightcore|8d\s*audio|ringtone|sound-?alike|tribute)\b/i,
  /\bsongs?\s*(?:collection|hits)\b/i,
  /\bgreatest\s+hits\s+mix\b/i,
];

const fanChannelPatterns = [
  /\btop\s*\d+\b/i,
  /\bjukebox\b/i,
  /\bsongs?\s*collection\b/i,
  /\blyrical\s*world\b/i,
  /\b8d\s*audio\b/i,
  /\bslowed\b/i,
  /\breverb\b/i,
];

export function cleanYoutubeChannelName(raw: string): string {
  return raw
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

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

export function isCompilationOrJunkVideo(
  title: string,
  durationSec: number,
  artist = '',
  query = ''
): boolean {
  const explicitIntent =
    /(?:mix|jukebox|playlist|compilation|top\s*\d+|best\s+of|full\s+album|hour|slowed|reverb|nightcore|8d|karaoke|cover|live|concert|reaction)/i.test(
      query
    );

  if (Number.isFinite(durationSec) && durationSec > 0 && durationSec < 38) return true;
  if (explicitIntent) {
    return Number.isFinite(durationSec) && durationSec > 3600;
  }

  if (Number.isFinite(durationSec) && durationSec > 540) return true;
  if (blockedTitlePatterns.some((pattern) => pattern.test(title))) return true;
  if (compilationTitlePatterns.some((pattern) => pattern.test(title))) return true;

  if (artist && fanChannelPatterns.some((pattern) => pattern.test(artist))) {
    const normArtist = normalizeArtist(artist);
    const normQuery = normalizeArtist(query);
    if (!normQuery || !normArtist.includes(normQuery)) return true;
  }
  return false;
}

export function isOfficialArtistTrack(track: Track, queriedArtist: string): boolean {
  if (!hasPrimaryArtistCredit(track.artist, queriedArtist)) return false;
  if (!Number.isFinite(track.duration) || track.duration < 0 || track.duration > 600) return false;
  if (blockedTitlePatterns.some((pattern) => pattern.test(track.title))) return false;
  if (compilationTitlePatterns.some((pattern) => pattern.test(track.title))) return false;
  return true;
}

export function filterOfficialArtistTracks(tracks: Track[], queriedArtist: string): Track[] {
  return tracks.filter((track) => isOfficialArtistTrack(track, queriedArtist));
}
