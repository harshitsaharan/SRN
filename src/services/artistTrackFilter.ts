import type { Track } from '../types/music';

const blockedTitlePatterns = [
  /\breactions?\b/i,
  /\breacting to\b/i,
  /\b(?:album|song|track|music|honest|full)\s+review\b/i,
  /\b(?:song|lyric|beat)\s+breakdown\b/i,
  /\bpodcast\b/i,
  /\binterview\b/i,
  /\blive\s+(?:at|from|in|on|concert|performance|session|tour|unplugged)\b|\(live\)|\[live\]/i,
  /\bmash[\s-]?up\b/i,
  /\bkaraoke\b/i,
  /\bcover\s+version\b|\b(?:acoustic|piano|guitar|violin|flute|vocal|lofi|lo-?fi|female|male)\s+cover\b|\bcover\s+by\b|[\(\[\-|]\s*[^)\]\n]{0,40}\bcover\b/i,
  /\boriginally\s+performed\s+by\b|\bin\s+the\s+style\s+of\b/i,
  /\b(?:female|male|clean|instrumental)\s+version\b|\(clean\)|\[clean\]|\breprise\b/i,
  /\b(?:8-?bit|chiptune)\b/i,
  /\bemulation\b/i,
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
  /\b\d+\s*(?:hr|hours?)\b/i,
  /\b(?:ringtone|sound-?alike|tribute)\b/i,
  /\bsongs?\s*(?:collection|hits)\b/i,
  /\bgreatest\s+hits\s+mix\b/i,
];

const altEditPatterns =
  /\b(?:slowed|reverb|nightcore|8d\s*audio|bass\s*boost(?:ed)?|sped\s*up|lofi|lo-?fi|remix|bootleg|flip|unplugged)\b/i;

const fanChannelPatterns = [
  /\btop\s*\d+\b/i,
  /\bjukebox\b/i,
  /\bsongs?\s*collection\b/i,
  /\blyrical\s*world\b|\blyric\s*video\b|\b7clouds\b|\bstatus\s*world\b|\bmusic\s*hub\b|\b8d\s*audio\b/i,
  /[°•●★☆✦✧]/,
];

const OFFICIAL_LABEL_PATTERN =
  /\b(?:records|music|entertainment|studios|films|t-?series|yrf|zee|sony|universal|warner|atlantic|republic|interscope|def\s*jam|columbia|rca|capitol|polydor|island|virgin|bmg|emi|speed\s*records|white\s*hill|desi\s*melodies|geet\s*mp3|jass\s*records|saregama|tips)\b/i;

export function cleanYoutubeChannelName(raw: string): string {
  return raw
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeArtist(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase()
    .replace(/!/g, 'i')
    .replace(/\$/g, 's')
    .replace(/(?:\b(?:topic|vevo|official|music\s*channel|music)\b|(?<=\w)vevo$)/gi, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function compactArtistKey(value: string): string {
  return normalizeArtist(value).replace(/\s+/g, '');
}

function matchesArtistName(candidate: string, expected: string): boolean {
  if (!candidate || !expected) return false;
  if (candidate === expected) return true;
  const candCompact = candidate.replace(/\s+/g, '');
  const expCompact = expected.replace(/\s+/g, '');
  return candCompact.length >= 3 && candCompact === expCompact;
}

function hasPrimaryArtistCredit(track: Track, queriedArtist: string): boolean {
  const expected = normalizeArtist(queriedArtist);
  if (!expected) return false;

  const credits = track.artist
    .split(/\s*(?:,|;|&|\bfeat(?:uring)?\.?\b|\bft\.?\b|\bwith\b|\bx\b)\s*/i)
    .map(normalizeArtist)
    .filter(Boolean);

  if (credits.some((credit) => matchesArtistName(credit, expected))) {
    return true;
  }

  // Only allow label prefix credit when artist field is a label and title explicitly starts with the artist
  if (OFFICIAL_LABEL_PATTERN.test(track.artist) && !credits.length) {
    const titlePrefix = track.title.split(/\s[-–—|:]\s/)[0] || '';
    const prefixCredits = titlePrefix
      .split(/\s*(?:,|;|&|\bfeat(?:uring)?\.?\b|\bft\.?\b|\bx\b)\s*/i)
      .map(normalizeArtist)
      .filter(Boolean);
    if (prefixCredits.some((credit) => matchesArtistName(credit, expected))) {
      return true;
    }
  }

  return false;
}

export function isCompilationOrJunkVideo(
  title: string,
  durationSec: number,
  artist = '',
  query = ''
): boolean {
  const wantsLongForm =
    /\b(?:jukebox|playlist|compilation|full\s+album|megamix|non[\s-]?stop|\d+\s*(?:hr|hours?))\b/i.test(
      query
    );
  const wantsChillOrEdit =
    /\b(?:lofi|lo-?fi|chill|slowed|reverb|nightcore|8d|remix|mashup)\b/i.test(query);

  if (Number.isFinite(durationSec) && durationSec > 0 && durationSec < 38) return true;
  if (wantsLongForm) {
    return Number.isFinite(durationSec) && durationSec > 3600;
  }

  if (Number.isFinite(durationSec) && durationSec > 540) return true;
  if (blockedTitlePatterns.some((pattern) => pattern.test(title))) {
    if (!wantsChillOrEdit || !/\bmash[\s-]?up\b/i.test(title)) {
      return true;
    }
  }
  if (compilationTitlePatterns.some((pattern) => pattern.test(title))) return true;
  if (!wantsChillOrEdit && altEditPatterns.test(title)) return true;

  if (artist && fanChannelPatterns.some((pattern) => pattern.test(artist))) {
    return true;
  }
  return false;
}

export function isOfficialArtistTrack(track: Track, queriedArtist: string): boolean {
  if (!hasPrimaryArtistCredit(track, queriedArtist)) return false;
  if (!Number.isFinite(track.duration) || track.duration < 0 || track.duration > 600) return false;
  if (track.duration > 0 && track.duration < 38) return false;
  if (blockedTitlePatterns.some((pattern) => pattern.test(track.title))) return false;
  if (compilationTitlePatterns.some((pattern) => pattern.test(track.title))) return false;
  if (altEditPatterns.test(track.title)) return false;
  if (!compactArtistKey(queriedArtist)) return false;
  return true;
}

export function filterOfficialArtistTracks(tracks: Track[], queriedArtist: string): Track[] {
  return tracks.filter((track) => isOfficialArtistTrack(track, queriedArtist));
}
