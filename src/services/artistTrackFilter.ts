import type { Track } from '../types/music';
import { splitArtistCreditsList } from '../utils/artistCredits.ts';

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
  /\b(?:rap|hip[\s-]?hop|trap|drill|boom[\s-]?bap|lo[\s-]?fi|freestyle|type)\s+(?:instrumental|beat|beats)\b|\(\s*[^)\n]{0,35}\binstrumental\b[^)\n]*\)|\[\s*[^\]\n]{0,35}\binstrumental\b[^\]\n]*\]|\b(?:type|free)\s*beat\b|\bfree\s*for\s*profit\b|\bprod\.?\s*by\b/i,
  /\b(?:nursery\s*rhymes?|abc\s*songs?|alphabet\s*songs?|learn\s*(?:the\s*)?alphabet|for\s*kids|kids\s*(?:songs?|learning|music)|songs?\s*for\s*(?:kids|children|toddlers|babies)|children'?s\s*(?:song|songs|music|rhymes?)|phonics\s*songs?|baby\s*shark|wheels\s*on\s*the\s*bus|twinkle\s*twinkle|johny\s*johny|old\s*macdonald|toddler\s*songs?|preschool\s*songs?|kindergarten\s*songs?|bedtime\s*songs?|lullab(?:y|ies)\s*for\s*(?:babies|kids|toddlers))\b/i,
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
  /\b(?:ticklecake|cocomelon|pinkfong|super\s*simple\s*songs|little\s*baby\s*bum|chuchu\s*tv|chu\s*chu\s*tv|dave\s*and\s*ava|kids\s*tv)\b/i,
  /^(?!.*\b(?:chill|lo[\s-]?fi|lofi)\b).*\b(?:beats|beatz|beeats)\b/i,
];

const OFFICIAL_LABEL_PATTERN =
  /\b(?:records|music|entertainment|studios|films|t-?series|yrf|zee|sony|universal|warner|atlantic|republic|interscope|def\s*jam|columbia|rca|capitol|polydor|island|virgin|bmg|emi|speed\s*records|white\s*hill|desi\s*melodies|geet\s*mp3|jass\s*records|saregama|tips)\b/i;

const TITLE_NOISE_BRACKETS_PATTERN =
  /[\(\[\{][^\)\]\}]*(?:\b(?:official|music\s*video|lyric(?:s|al)?(?:\s*video)?|audio|video|visualizer|teaser|trailer|hd|4k|uhd|hq|3d|8d|explicit|clean(?:\s*(?:version|edit))?|full\s*(?:song|video|audio)|prod\.?|dir\.?|directed|starring|feat\.?|ft\.?|featuring|from\s+|new\s+(?:\w+\s+)?song|20\d\d|19\d\d|topic)\b|@[\w.]+)[^\)\]\}]*[\)\]\}]|\(\(.*?\)\)/gi;

const TRAILING_VIDEO_NOISE_PATTERN =
  /\b(?:official\s*(?:music\s*)?(?:video|audio|teaser|trailer|lyric\s*video|visualizer)|full\s*(?:hd\s*)?(?:video|audio|song)|lyric(?:al|s)?\s*video|hd\s*video|4k\s*video|audio\s*only|music\s*video)\b/gi;

const PROMO_SEGMENT_PATTERN =
  /\b(?:(?:new|latest|hit|viral|trending|superhit|top)\s+(?:[a-z0-9]+\s+){0,2}song(?:\s+20\d\d)?|official\s*(?:music\s*)?(?:video|audio|teaser|lyric\s*video)|music\s*video|full\s*(?:hd\s*)?(?:video|audio|song)|lyric(?:s|al)?\s*(?:video)?|audio\s*only|3d\s*audio|8d\s*audio|vyrl(?:\s*\w+)?|t-?series|zee\s*music(?:\s*company)?|speed\s*records|white\s*hill(?:\s*music)?|yrf|sony\s*music|saregama|tips\s*official|desi\s*melodies|geet\s*mp3|jass\s*records|fararmy\s*productions)\b/i;

const CREDIT_OR_YEAR_SEGMENT_PATTERN =
  /^(?:20\d\d|19\d\d|4k|hd|uhd|hq|hindi|punjabi|haryanvi|english|bhojpuri|tamil|telugu|dir(?:ected)?\s*by\b.*|prod(?:uced)?\s*by\b.*|starring\b.*|ft\.?\b.*|feat\.?\b.*|featuring\b.*|@[\w.]+|song)$/i;

function normalizeMatchToken(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\$/g, 's')
    .replace(/!/g, 'i')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitArtistTokens(artistName?: string): string[] {
  if (!artistName) return [];
  const rawParts = splitArtistCreditsList(artistName, {
    includePipe: true,
    includeBullet: true,
    includeSlash: true,
    includeWith: true,
    includeAnd: true,
  })
    .map((p) => normalizeMatchToken(p.replace(/\b(?:official|vevo|music|topic|media|channel|tv|records)\b/gi, ' ')))
    .filter((p) => p.length >= 2);
  const whole = normalizeMatchToken(artistName);
  if (whole.length >= 2 && !rawParts.includes(whole)) {
    rawParts.push(whole);
  }
  return rawParts;
}

function segmentMatchesArtist(segmentNorm: string, artistTokens: string[]): boolean {
  if (!segmentNorm || artistTokens.length === 0) return false;
  const compactSeg = segmentNorm.replace(/\s+/g, '');
  for (const token of artistTokens) {
    if (!token || token.length < 2) continue;
    const compactTok = token.replace(/\s+/g, '');
    if (segmentNorm === token || (compactSeg.length >= 3 && compactSeg === compactTok)) {
      return true;
    }
    if (
      token.length >= 4 &&
      (segmentNorm.startsWith(`${token} `) ||
        segmentNorm.endsWith(` ${token}`) ||
        segmentNorm.includes(` ${token} `))
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Extracts only the clean song name from messy YouTube/catalog titles such as:
 * - "Boom Shaka (Official Music Video) | KR$NA | Dhanda Nyoliwala" -> "Boom Shaka"
 * - "UP TO U | Dhanda Nyoliwala | New Rap Song 2022 | FarArmy Productions" -> "UP TO U"
 * - "Dhanda Nyoliwala - Russian Bandana (Music Video) | Deepesh Goyal | VYRL Haryanvi" -> "Russian Bandana"
 * Idempotent across repeated calls.
 */
export function extractCleanSongTitle(rawTitle?: string, artistName?: string): string {
  const original = (rawTitle || '').trim();
  if (!original) return 'Untitled Track';

  const artistTokens = splitArtistTokens(artistName);

  // Inspect the first `|` pipe clause BEFORE stripping brackets so we know whether
  // an attached `(Official Video)` / `(3D AUDIO)` tag belongs to the left or right side of ` - `.
  const rawFirstClause = original.split(/\s*(?:\||｜)\s*/)[0]?.trim() || original;
  const rawDashParts = rawFirstClause.split(/\s+[—–-]\s+/);
  if (rawDashParts.length === 2) {
    const rawLeft = rawDashParts[0].trim();
    const rawRight = rawDashParts[1].trim();
    const cleanSide = (s: string) =>
      s
        .replace(TITLE_NOISE_BRACKETS_PATTERN, ' ')
        .replace(TRAILING_VIDEO_NOISE_PATTERN, ' ')
        .replace(/@[\w.]+/g, ' ')
        .replace(/#[\w]+/g, ' ')
        .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}°•●★☆✦✧]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const leftClean = cleanSide(rawLeft);
    const rightClean = cleanSide(rawRight);
    const leftNorm = normalizeMatchToken(leftClean);
    const rightNorm = normalizeMatchToken(rightClean);

    if (leftClean && rightClean) {
      const leftMatchesArtist = segmentMatchesArtist(leftNorm, artistTokens);
      const rightMatchesArtist =
        segmentMatchesArtist(rightNorm, artistTokens) ||
        /\b(?:ft\.?|feat\.?|featuring)\b/i.test(rawRight);

      if (leftMatchesArtist && !rightMatchesArtist && !PROMO_SEGMENT_PATTERN.test(rightClean)) {
        return rightClean;
      }
      if (rightMatchesArtist && !leftMatchesArtist && !PROMO_SEGMENT_PATTERN.test(leftClean)) {
        return leftClean;
      }

      // Neither side matched the uploader channel (e.g., uploader is a label like VYRL Haryanvi or a fan channel):
      // use video-tag attachment or standard `Artist - Song` ordering when right isn't promo/feat noise.
      const leftHadTag = rawLeft !== leftClean;
      const rightHadTag = rawRight !== rightClean;
      if (leftHadTag && !rightHadTag && !PROMO_SEGMENT_PATTERN.test(leftClean)) {
        return leftClean;
      }
      if (rightHadTag && !leftHadTag && !PROMO_SEGMENT_PATTERN.test(rightClean)) {
        return rightClean;
      }
      if (
        !PROMO_SEGMENT_PATTERN.test(rightClean) &&
        !CREDIT_OR_YEAR_SEGMENT_PATTERN.test(rightClean) &&
        leftClean.split(/\s+/).length <= 3
      ) {
        return rightClean;
      }
    }
  }

  let cleaned = original
    .replace(TITLE_NOISE_BRACKETS_PATTERN, ' ')
    .replace(TRAILING_VIDEO_NOISE_PATTERN, ' ')
    .replace(/@[\w.]+/g, ' ')
    .replace(/#[\w]+/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}°•●★☆✦✧]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Split explicit title delimiters (`|`, `｜`, `—`, `–`, ` • `, ` - `) without breaking hyphenated words like `1-800-273-8255`.
  const rawSegments = cleaned
    .split(/\s*(?:\||｜|•|—|–)\s*|\s+-\s+/)
    .map((seg) => seg.replace(/^[\s\-–—|:]+|[\s\-–—|:]+$/g, '').trim())
    .filter(Boolean);

  if (rawSegments.length === 0) {
    return original;
  }

  if (rawSegments.length === 1) {
    const single = rawSegments[0].replace(/\s+/g, ' ').trim();
    return single || original;
  }

  const nonNoiseSegments = rawSegments.filter((seg) => {
    const norm = normalizeMatchToken(seg);
    if (!norm) return false;
    if (segmentMatchesArtist(norm, artistTokens)) return false;
    if (PROMO_SEGMENT_PATTERN.test(seg) || CREDIT_OR_YEAR_SEGMENT_PATTERN.test(seg.trim())) {
      return false;
    }
    return true;
  });

  if (nonNoiseSegments.length > 0) {
    return nonNoiseSegments[0];
  }

  const nonArtistOnly = rawSegments.filter(
    (seg) => !segmentMatchesArtist(normalizeMatchToken(seg), artistTokens)
  );
  return nonArtistOnly[0] || rawSegments[0] || original;
}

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

  const credits = splitArtistCreditsList(track.artist, {
    includeSemicolon: true,
    includeWith: true,
  })
    .map(normalizeArtist)
    .filter(Boolean);

  if (credits.some((credit) => matchesArtistName(credit, expected))) {
    return true;
  }

  // Only allow label prefix credit when artist field is a label and title explicitly starts with the artist
  if (OFFICIAL_LABEL_PATTERN.test(track.artist) && !credits.length) {
    const titlePrefix = track.title.split(/\s[-–—|:]\s/)[0] || '';
    const prefixCredits = splitArtistCreditsList(titlePrefix, {
      includeSemicolon: true,
    })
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
