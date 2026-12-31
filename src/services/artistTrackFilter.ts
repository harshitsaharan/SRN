import type { Track } from '../types/music';

const blockedTitlePatterns = [
  /\breactions?\b/i,
  /\breacting to\b/i,
  /\breview\b/i,
  /\bbreakdown\b/i,
  /\bpodcast\b/i,
  /\binterview\b/i,
  /\bconcert\b/i,
  /\blive\s+(?:at|from|in|on|concert|performance|session|tour|unplugged)\b|\(live\)|\[live\]/i,
  /\bmash[\s-]?up\b/i,
  /\bkaraoke\b/i,
  /\bcover version\b/i,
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
  /\b\d+\s*(?:hr|hours?|mins?|minutes?)\b/i,
  /\b(?:ringtone|sound-?alike|tribute)\b/i,
  /\bsongs?\s*(?:collection|hits)\b/i,
  /\bgreatest\s+hits\s+mix\b/i,
];

const genericBeatTitlePatterns = [
  /\blo[\s-]?fi\b/i,
  /\blofi\b/i,
  /\bchillhop\b|\bchill[\s-]?hop\b/i,
  /\bcoffe(?:e)?\s*lo[\s-]?fi\b/i,
  /\btype\s*beat\b|\bfree\s*beat\b/i,
  /\bbeats?\s+(?:de|da|do|for|to|para|sin|con)\b/i,
  /\b(?:rap|trap|hip[\s-]?hop|drill|boom\s*bap|emo|sad|chill|melodic|guitar|piano|lofi)\s+beats?\b/i,
  /\binstrumental\s*(?:beat|version|mix)\b|[\(\[]\s*instrumental\s*[\)\]]/i,
  /\bstudy\s+(?:music|beats?|lofi|lo-fi|mix|session)\b|\bsleep\s+(?:music|beats?|lofi|lo-fi|mix|sounds?)\b|\bfocus\s+(?:music|beats?|mix)\b|\brelaxing\s+(?:music|beats?|lofi|lo-fi)\b|\bbackground\s+music\b/i,
];

const altEditPatterns = /\b(?:slowed|reverb|nightcore|8d\s*audio|sped\s*up)\b/i;

const fanChannelPatterns = [
  /\btop\s*\d+\b/i,
  /\bjukebox\b/i,
  /\bsongs?\s*collection\b/i,
  /\blyrical\s*world\b/i,
  /\b8d\s*audio\b/i,
  /\blo[\s-]?fi\b|\blofi\b/i,
  /\bchillhop\b|\bcoffe(?:e)?\s*lofi\b|\blofi\s*japan\b/i,
  /\bbeats?\s+(?:de|da|do|for|to|para|channel|maker|lab)\b/i,
  /\btype\s*beats?\b|\bfree\s*beats?\b|\bbeatmaker\b|\bstudy\s*beats?\b/i,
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
    .split(/\s*(?:,|;|&|\bfeat(?:uring)?\.?\b|\bft\.?\b|\bwith\b|\bx\b)\s*/i)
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
  const wantsLongForm =
    /\b(?:jukebox|playlist|compilation|full\s+album|megamix|non[\s-]?stop|\d+\s*(?:hr|hours?))\b/i.test(
      query
    );
  const wantsChillOrEdit =
    /\b(?:lofi|lo-?fi|chill|chillhop|type\s*beat|beats?\s+(?:de|for)|instrumental|study|sleep|slowed|reverb|nightcore|8d|remix|mashup|karaoke|concert|reaction)\b/i.test(
      query
    );

  if (Number.isFinite(durationSec) && durationSec > 0 && durationSec < 38) return true;
  if (wantsLongForm) {
    return Number.isFinite(durationSec) && durationSec > 3600;
  }

  if (Number.isFinite(durationSec) && durationSec > 540) return true;
  if (blockedTitlePatterns.some((pattern) => pattern.test(title))) {
    if (!wantsChillOrEdit || !/\b(?:mash[\s-]?up|karaoke|concert|reaction)\b/i.test(title)) {
      return true;
    }
  }
  if (compilationTitlePatterns.some((pattern) => pattern.test(title))) return true;
  if (!wantsChillOrEdit && altEditPatterns.test(title)) return true;
  if (!wantsChillOrEdit && genericBeatTitlePatterns.some((pattern) => pattern.test(title))) {
    return true;
  }

  if (artist && fanChannelPatterns.some((pattern) => pattern.test(artist))) {
    if (wantsChillOrEdit && /\b(?:lofi|lo-?fi|chill|beats?)\b/i.test(artist)) {
      return false;
    }
    const normArtist = normalizeArtist(artist);
    const normQuery = normalizeArtist(query);
    if (!normQuery || !normArtist.includes(normQuery)) return true;
  }
  return false;
}

const unofficialUploadChannelPatterns = [
  /\bfan\s*(?:page|channel|club|made)?\b/i,
  /\blyrics?(?:\s+video|\s+channel|\s+world|\s+hub)?\b/i,
  /\bstatus\b/i,
  /\bedits?\b/i,
  /\bbass\s*boosted\b/i,
  /\bclips?\b/i,
  /\bslowed\b/i,
  /\breverb\b/i,
  /\bnightcore\b/i,
  /\bcover(?:s)?\b/i,
  /\btribute\b/i,
];

function canonicalExpectedArtistId(expectedArtistId?: string): { provider: string; raw: string } | null {
  const clean = (expectedArtistId ?? '').trim();
  if (!clean) return null;
  if (clean.startsWith('saavn:') || clean.startsWith('apple:')) {
    const idx = clean.indexOf(':');
    const provider = clean.slice(0, idx);
    const raw = clean.slice(idx + 1).trim();
    return raw ? { provider, raw } : null;
  }
  if (clean.startsWith('apple-artist-')) {
    const raw = clean.slice('apple-artist-'.length).trim();
    return /^\d+$/.test(raw) ? { provider: 'apple', raw } : null;
  }
  if (/^\d+$/.test(clean)) {
    return { provider: 'saavn', raw: clean };
  }
  return null;
}

export function isOfficialArtistTrack(
  track: Track,
  queriedArtist: string,
  expectedArtistId?: string
): boolean {
  if (!hasPrimaryArtistCredit(track.artist, queriedArtist)) return false;
  if (!Number.isFinite(track.duration) || track.duration < 0 || track.duration > 600) return false;
  if (blockedTitlePatterns.some((pattern) => pattern.test(track.title))) return false;
  if (compilationTitlePatterns.some((pattern) => pattern.test(track.title))) return false;
  if (altEditPatterns.test(track.title)) return false;
  if (genericBeatTitlePatterns.some((pattern) => pattern.test(track.title))) return false;
  if (track.id.startsWith('yt-')) {
    const artistNorm = normalizeArtist(track.artist);
    const queryNorm = normalizeArtist(queriedArtist);
    if (
      unofficialUploadChannelPatterns.some((p) => p.test(track.artist)) &&
      (!queryNorm || artistNorm !== queryNorm)
    ) {
      return false;
    }
  }
  const expected = canonicalExpectedArtistId(expectedArtistId);
  if (expected) {
    const trackProvider = track.id.startsWith('saavn-')
      ? 'saavn'
      : track.id.startsWith('apple-song-')
        ? 'apple'
        : '';
    if (trackProvider && trackProvider === expected.provider) {
      const targetTag = `${expected.provider}:${expected.raw}`;
      const ids = track.officialArtistIds ?? [];
      if (ids.length > 0 && !ids.includes(targetTag)) {
        return false;
      }
      // On JioSaavn/Apple catalog IDs, if expected provider matches and track has no officialArtistIds,
      // reject only when it's explicitly from a different provider ID? Keep name check for legacy saved tracks.
    }
  }
  return true;
}

export function filterOfficialArtistTracks(
  tracks: Track[],
  queriedArtist: string,
  expectedArtistId?: string
): Track[] {
  return tracks.filter((track) => isOfficialArtistTrack(track, queriedArtist, expectedArtistId));
}
