import type { QueueMode, Track } from '../types/music';
import { compareGenres, inferGenreFamily, type GenreRelation } from './genreFamily.ts';
import { sceneOfArtist, scenesCompatible, seedScene } from './sceneArtists.ts';

export interface QueueCandidateInput {
  track: Track;
  contentScore: number;
  behaviorScore: number;
  explorationScore: number;
  /** Extra penalty for songs already suggested in recent queue builds (keeps queues from repeating). */
  repeatPenalty?: number;
}

export interface ComposeSmartQueueOptions {
  seedTrack: Track;
  candidates: QueueCandidateInput[];
  previousTrack?: Track;
  excludeTrackIds?: Iterable<string>;
  excludeTrackTitles?: Iterable<string>;
  limit?: number;
  /** strict: same vibe only; balanced: default; explore: neighbouring styles and new artists too. */
  mode?: QueueMode;
}

const KNOWN_LANGUAGES = [
  'punjabi',
  'haryanvi',
  'hindi',
  'english',
  'tamil',
  'telugu',
  'malayalam',
  'kannada',
  'bhojpuri',
  'marathi',
  'gujarati',
  'bengali',
  'rajasthani',
  'urdu',
  'korean',
  'k-pop',
  'spanish',
  'latin',
  'japanese',
  'arabic',
] as const;

const NOISE_BRACKET_RX =
  /[\(\[\{]\s*(?:official(?:\s+(?:audio|video|music\s*video|lyric\s*video|visualizer))?|audio|video|lyrics?(?:\s+video)?|visualizer|remaster(?:ed)?(?:\s+\d{4})?|hd|hq|4k|explicit|clean|single(?:\s+version)?|album(?:\s+version)?|radio\s+edit|bonus\s+track|deluxe(?:\s+edition)?|feat\.?[^)\]}]*|ft\.?[^)\]}]*|with\s+[^)\]}]*|prod\.?[^)\]}]*|dir(?:ected)?\.?\s*by[^)\]}]*|music\s*video|live[^)\]}]*|acoustic|unplugged)\s*[\)\]\}]/gi;

const TRAILING_NOISE_RX =
  /\s*(?:\||•|—|–|-)\s*(?:official(?:\s+(?:audio|video|music\s*video|lyric\s*video|visualizer))?|lyrics?(?:\s+video)?|audio|visualizer|hd|hq|4k|remaster(?:ed)?(?:\s+\d{4})?|dir(?:ected)?\.?\s*by.*|music\s*video|full\s+song).*$/i;

const COMPILATION_ALWAYS_BLOCK_RX =
  /\b(?:top\s*\d+|best\s+of|(?:all|full)\s+songs?|full\s+album|jukebox|compilation|non[\s-]?stop|megamix|playlist|greatest\s+hits\s+mix|songs?\s*(?:collection|hits)|reactions?|reacting\s+to|review|breakdown|interview|podcast|karaoke|ringtone|sound-?alike|cover\s+version|tribute|8-?bit|chiptune|emulation|bootleg|fan[\s-]?made)\b|\b\d+\s*(?:hr|hrs|hours?)\b|\b(?:30|45|60|90|120)\s*(?:min|mins|minutes?)\b|\blive\s+(?:at|from|in|on|concert|performance|session|tour|unplugged)\b|\(live\)|\[live\]/i;

const GENERIC_BEAT_TITLE_RX =
  /\b(?:lo[\s-]?fi|lofi|chillhop|chill[\s-]?hop|coffe(?:e)?\s*lo[\s-]?fi|type\s*beat|free\s*beat|beats?\s+(?:de|da|do|for|to|para|sin|con)|(?:rap|trap|hip[\s-]?hop|drill|boom\s*bap|emo|sad|chill|melodic|guitar|piano|lofi)\s+beats?|instrumental\s+(?:beat|version|mix)|prod\.?\s+by|study\s+(?:music|beats?|lofi|lo-fi|mix|session)|sleep\s+(?:music|beats?|lofi|lo-fi|mix|sounds?)|focus\s+(?:music|beats?|mix)|relaxing\s+(?:music|beats?|lofi|lo-fi)|background\s+music|coding\s+music|meditation\s+(?:music|beats?))\b|[\(\[]\s*instrumental\s*[\)\]]/i;

const GENERIC_BEAT_CHANNEL_RX =
  /\b(?:lo[\s-]?fi|lofi|chillhop|chill[\s-]?hop|coffe(?:e)?\s*lo[\s-]?fi|lofi\s*japan|lofi\s*hip[\s-]?hop|beats?\s+(?:de|da|do|for|to|para|channel|maker|lab)|type\s*beats?|free\s*beats?|beatmaker|instrumental\s*beats?|study\s*beats?|sleep\s*music|relaxing\s*music|top\s*\d+|jukebox|songs?\s*collection|lyrical\s*world|8d\s*audio)\b/i;

/** Kids / classroom / "learn science with a song" channels and titles. Tagged as rap or pop, but never wanted in a music queue. */
const EDUCATIONAL_CHANNEL_RX =
  /\b(?:kids|children'?s?|learning|academy|science|study\s*songz?|education(?:al)?|campus|cocomelon|pinkfong|numberock|hourglass|fundamental\s*raps|super\s*simple|nursery)\b/i;
const EDUCATIONAL_TITLE_RX =
  /\b(?:mitosis|meiosis|periodic\s*table|multiplication|times\s*tables?|human\s*body|solar\s*system|alphabet|phonics|skip\s*counting|muscles?\s*song|skeletal|bones?\s*song|parts\s+of\s+the\s+(?:brain|body|cell)|nursery\s*rhymes?|photosynthesis|neurons?|molecules?|(?:song|rap)\s+for\s+(?:kids|students)|for\s+kids|study\s+(?:song|rap)|science\s+(?:song|rap)|educational)\b/i;

function looksEducational(t: Pick<Track, 'title' | 'artist' | 'album'>): boolean {
  return (
    EDUCATIONAL_CHANNEL_RX.test(`${t.artist ?? ''} ${t.album ?? ''}`) || EDUCATIONAL_TITLE_RX.test(t.title ?? '')
  );
}

const ALT_EDIT_RX =
  /\b(?:slowed|reverb|sped\s*up|nightcore|8d\s*audio|techno\s*remix|dj\s*remix|mash[\s-]?up)\b/i;

const INSTRUMENTAL_SEED_RX =
  /\b(?:lo[\s-]?fi|lofi|chillhop|chill[\s-]?hop|type\s*beat|beats?\s+(?:de|for|to)|study\s*beats?|sleep\s*(?:music|beats?|sounds?)|instrumental(?:\s*(?:beat|mix|version))?|ambient\s*(?:music|beats?|soundscape)|piano\s+solo|guitar\s+solo)\b/i;

const EXPLICIT_QUERY_ALLOW_BEAT_RX =
  /\b(?:lofi|lo-?fi|chillhop|type\s*beat|beats?\s+(?:de|for)|instrumental|study|sleep|slowed|reverb|sped\s*up|nightcore|8d|remix|mashup|karaoke|concert|reaction)\b/i;

function norm(value?: string): string {
  return (value ?? '').trim().toLocaleLowerCase();
}

export function normalizeCanonicalArtist(artist?: string): string {
  const primary = (artist ?? '')
    .split(/[,&|•]|\bfeat(?:uring)?\.?\b|\bft\.?\b|\bwith\b/i)[0] ?? '';
  return primary
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/\s*-\s*topic$/i, '')
    .replace(/(?:vevo|topic|official)$/i, '')
    .replace(/\b(?:official|vevo|topic|music\s*channel|music|records|label)\b/gi, ' ')
    .replace(/[^a-z0-9\u0900-\u097f\u0a00-\u0a7f\uac00-\ud7af\u3040-\u30ff\u0600-\u06ff]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function canonicalChannelKey(track: Pick<Track, 'id' | 'artist' | 'artistId'>): string {
  const fullNorm = (track.artist ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/\s*-\s*topic$/i, '')
    .replace(/(?:vevo|topic|official)$/i, '')
    .replace(/\b(?:official|vevo|topic)\b/gi, ' ')
    .replace(/[^a-z0-9\u0900-\u097f\u0a00-\u0a7f\uac00-\ud7af\u3040-\u30ff\u0600-\u06ff]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
  return fullNorm || normalizeCanonicalArtist(track.artist) || norm(track.artistId) || `track:${track.id}`;
}

const SUBTITLE_SUFFIX_RX =
  /^(?:extended|remix|acoustic|unplugged|instrumental|radio\s*edit|club\s*mix|clean|explicit|slowed|reverb|live|intro|outro|skit|version|remaster(?:ed)?|part\s*\d+|pt\.?\s*\d+|\d{4})/i;

function splitTitlePerformer(title?: string): { performer: string; song: string } | null {
  if (!title) return null;
  const idx = title.search(/\s+[-–—|]\s+/);
  if (idx <= 1) return null;
  const left = title.slice(0, idx).trim();
  const right = title.slice(idx).replace(/^\s+[-–—|]\s+/, '').trim();
  if (!left || !right || left.length > 48 || /[()[\]]/.test(left)) return null;
  if (SUBTITLE_SUFFIX_RX.test(right)) return null;
  return { performer: left, song: right };
}

export function primaryArtistKey(track: Pick<Track, 'id' | 'artist' | 'artistId'> & { title?: string }): string {
  const fromArtist = normalizeCanonicalArtist(track.artist);
  const split = splitTitlePerformer(track.title);
  if (split) {
    const perfNorm = normalizeCanonicalArtist(split.performer);
    // When uploader channel differs from the performer prefix in "<Performer> - <Song>"
    // (e.g. "Lyrical Lemonade" uploading "The Kid LAROI - DIVA"), credit the real performer.
    if (
      perfNorm &&
      perfNorm.length >= 2 &&
      (!fromArtist || (perfNorm !== fromArtist && !fromArtist.includes(perfNorm)))
    ) {
      if (sceneOfArtist(split.performer) || inferGenreFamily({ artist: split.performer, genre: '', genres: [] })) {
        return perfNorm;
      }
    }
  }
  return fromArtist || norm(track.artistId) || `track:${track.id}`;
}

function allArtistCreditKeys(artist?: string): Set<string> {
  const parts = (artist ?? '')
    .split(/\s*(?:,|;|&|\||•|\bfeat(?:uring)?\.?\b|\bft\.?\b|\bwith\b)\s*/i)
    .map((part) => normalizeCanonicalArtist(part))
    .filter((part) => part.length >= 2);
  return new Set(parts);
}

export function canonicalTrackTitle(title: string, artist?: string): string {
  let cleaned = (title ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(NOISE_BRACKET_RX, ' ')
    .replace(/\((?:feat|ft)\.?\s+[^)]*\)|\[(?:feat|ft)\.?\s+[^\]]*\]/gi, ' ')
    .replace(/\s+\b(?:feat|ft)\.?\s+[^-|•(]+$/i, ' ')
    .replace(TRAILING_NOISE_RX, ' ')
    .replace(/\s*\([^)]*(?:version|mix|edit|remaster|audio|video|lyric|explicit|clean|from\s|performed by|soundtrack|motion picture|the movie|original score)[^)]*\)\s*/gi, ' ')
    .replace(/\s*\[[^\]]*(?:version|mix|edit|remaster|audio|video|lyric|explicit|clean)[^\]]*\]\s*/gi, ' ');

  const primaryArtist = normalizeCanonicalArtist(artist);
  if (primaryArtist.length >= 2) {
    const escaped = primaryArtist.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const prefixRx = new RegExp(`^${escaped}\\s*[-–—:|]\\s+`, 'i');
    cleaned = cleaned.replace(prefixRx, '');
  }

  const key = cleaned
    .toLocaleLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f\u0a00-\u0a7f\uac00-\ud7af\u3040-\u30ff\u0600-\u06ff]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
  // Symbol-only titles ("!") keep a distinct key instead of colliding with every other symbol title.
  return key || (cleaned.trim() ? `sym:${cleaned.trim()}` : '');
}

function canonicalBareSongTitle(title: string, artist?: string): string {
  const split = splitTitlePerformer(title);
  if (split) {
    return canonicalTrackTitle(split.song, split.performer);
  }
  return canonicalTrackTitle(title, artist);
}

export function isInstrumentalOrLofiSeed(
  track?: Pick<Track, 'title' | 'artist' | 'album' | 'genre' | 'genres' | 'moodTags' | 'language'>
): boolean {
  if (!track) return false;
  if (norm(track.language) === 'instrumental') return true;
  const genreMatch = [track.genre, ...(track.genres ?? []), ...(track.moodTags ?? [])]
    .map(norm)
    .some((g) => /^(?:lo[\s-]?fi|lofi|chillhop|instrumental|ambient|new age|study|sleep)$/.test(g));
  if (genreMatch) return true;
  const meta = `${track.title} ${track.artist} ${track.album}`;
  return INSTRUMENTAL_SEED_RX.test(meta);
}

export function isGenericBeatOrCompilation(
  track: Pick<Track, 'title' | 'artist' | 'album' | 'duration' | 'genre' | 'genres' | 'moodTags'>,
  seedOrQuery?: Pick<Track, 'title' | 'artist' | 'album' | 'genre' | 'genres' | 'moodTags' | 'language'> | string
): boolean {
  const title = track.title || '';
  const artist = track.artist || '';
  const album = track.album || '';
  const dur = track.duration;

  const isStringQuery = typeof seedOrQuery === 'string';
  const seedAllowsLofi = isStringQuery
    ? EXPLICIT_QUERY_ALLOW_BEAT_RX.test(seedOrQuery)
    : isInstrumentalOrLofiSeed(seedOrQuery);
  const seedTitleLower = isStringQuery ? seedOrQuery.toLocaleLowerCase() : (seedOrQuery?.title ?? '').toLocaleLowerCase();
  const seedAllowsLong = isStringQuery && /\b(?:jukebox|playlist|compilation|full\s+album|megamix|non[\s-]?stop|\d+\s*(?:hr|hours?))\b/i.test(seedOrQuery);
  const seedAllowsAltEdit = isStringQuery
    ? EXPLICIT_QUERY_ALLOW_BEAT_RX.test(seedOrQuery)
    : /\b(?:slowed|reverb|sped\s*up|nightcore|8d|remix|mashup|lofi|lo-?fi)\b/i.test(seedTitleLower);

  if (Number.isFinite(dur) && dur > 0 && dur < 38) return true;
  if (!seedAllowsLong && Number.isFinite(dur) && dur > 540) return true;
  if (seedAllowsLong && Number.isFinite(dur) && dur > 3600) return true;

  if (COMPILATION_ALWAYS_BLOCK_RX.test(title) && !(isStringQuery && EXPLICIT_QUERY_ALLOW_BEAT_RX.test(seedOrQuery))) {
    return true;
  }

  if (!seedAllowsAltEdit && (ALT_EDIT_RX.test(title) || ALT_EDIT_RX.test(artist))) {
    return true;
  }

  // Kids / science-class songs stay out unless the playing song is one itself.
  const seedIsEducational =
    typeof seedOrQuery === 'string'
      ? EDUCATIONAL_TITLE_RX.test(seedOrQuery) || /\b(?:kids?|learning|science|study)\b/i.test(seedOrQuery)
      : Boolean(seedOrQuery) && looksEducational(seedOrQuery as Pick<Track, 'title' | 'artist' | 'album'>);
  if (!seedIsEducational && looksEducational(track)) return true;

  if (!seedAllowsLofi) {
    if (GENERIC_BEAT_TITLE_RX.test(title)) return true;
    if (GENERIC_BEAT_CHANNEL_RX.test(`${artist} ${album}`)) return true;
    const genreTokens = [track.genre, ...(track.genres ?? []), ...(track.moodTags ?? [])].map(norm);
    if (genreTokens.some((g) => /^(?:lo[\s-]?fi|lofi|chillhop|type beat|study beats?|sleep music)$/.test(g))) {
      return true;
    }
  }

  return false;
}

export function dedupeCanonicalTracks(
  tracks: Track[],
  options: {
    seedTrack?: Track;
    excludeTrackIds?: Iterable<string>;
    excludeTrackTitles?: Iterable<string>;
    suppressChannelStemSpam?: boolean;
  } = {}
): Track[] {
  const seenIds = new Set<string>(options.excludeTrackIds ?? []);
  const seenVideoIds = new Set<string>();
  const seenPairs = new Set<string>();
  const seenDistinctiveTitles = new Map<string, number[]>();
  const seenChannelStems = new Set<string>();
  const seenCoreDurations = new Map<string, number[]>();
  const excludedTitleKeys = new Set<string>();
  const excludedDistinctiveBareTitles = new Set<string>();

  const isDistinctiveTitle = (key: string): boolean => {
    const words = key.split(/\s+/).filter(Boolean);
    return words.length >= 3 || key.length >= 14;
  };

  if (options.seedTrack) {
    seenIds.add(options.seedTrack.id);
    if (options.seedTrack.ytVideoId) seenVideoIds.add(options.seedTrack.ytVideoId);
    const seedTitleKey = canonicalTrackTitle(options.seedTrack.title, options.seedTrack.artist);
    if (seedTitleKey) excludedTitleKeys.add(seedTitleKey);
    const seedBare = canonicalBareSongTitle(options.seedTrack.title, options.seedTrack.artist);
    if (seedBare) {
      excludedTitleKeys.add(seedBare);
      if (isDistinctiveTitle(seedBare) || seedBare.length >= 5) {
        excludedDistinctiveBareTitles.add(seedBare);
      }
    }
  }

  for (const rawTitle of options.excludeTrackTitles ?? []) {
    const canon = canonicalTrackTitle(rawTitle);
    if (canon) excludedTitleKeys.add(canon);
    const bare = canonicalBareSongTitle(rawTitle);
    if (bare) {
      excludedTitleKeys.add(bare);
      if (isDistinctiveTitle(bare)) excludedDistinctiveBareTitles.add(bare);
    }
    const rawClean = norm(rawTitle);
    if (rawClean) excludedTitleKeys.add(rawClean);
  }

  const out: Track[] = [];
  for (const track of tracks) {
    if (!track || !track.id || seenIds.has(track.id)) continue;
    if (track.ytVideoId && seenVideoIds.has(track.ytVideoId)) continue;

    const artistKey = primaryArtistKey(track);
    const channelKey = canonicalChannelKey(track);
    const titleKey = canonicalTrackTitle(track.title, track.artist);
    const bareTitleKey = canonicalBareSongTitle(track.title, track.artist);
    const rawTitleNorm = norm(track.title);

    if (
      (titleKey && excludedTitleKeys.has(titleKey)) ||
      (bareTitleKey && excludedTitleKeys.has(bareTitleKey)) ||
      (bareTitleKey && excludedDistinctiveBareTitles.has(bareTitleKey)) ||
      (rawTitleNorm && excludedTitleKeys.has(rawTitleNorm))
    ) {
      continue;
    }

    const pairTitle = bareTitleKey || titleKey;
    const pairKey = pairTitle ? `${pairTitle}::${artistKey}` : '';
    if (pairKey && seenPairs.has(pairKey)) continue;

    // Distinctive multi-word song titles (>= 3 words or >= 14 chars) with similar length across
    // different uploaders (fan channels / cover channels like "ignitor" or "ITSOKTOKILL") collide too.
    if (bareTitleKey && isDistinctiveTitle(bareTitleKey) && Number.isFinite(track.duration) && track.duration > 0) {
      const seenDurs = seenDistinctiveTitles.get(bareTitleKey);
      if (seenDurs?.some((d) => Math.abs(d - track.duration) <= 25)) continue;
    }

    // Same artist, same title before any bracket/dash, nearly the same length: the same song uploaded twice
    // under different bracket text ("(from the movie)", "(feat. X)").
    const splitPerf = splitTitlePerformer(track.title);
    const songPartForCore = splitPerf ? splitPerf.song : track.title;
    const coreTitle = norm(songPartForCore.split(/[(\[\-–—]/)[0]).replace(/[^a-z0-9\u0900-\u097f\u0a00-\u0a7f\uac00-\ud7af\u3040-\u30ff\u0600-\u06ff]+/g, ' ').trim();
    const coreKey = coreTitle.length >= 3 ? `${artistKey}::${coreTitle}` : '';
    if (coreKey && Number.isFinite(track.duration) && track.duration > 0) {
      const seen = seenCoreDurations.get(coreKey);
      if (seen?.some((d) => Math.abs(d - track.duration) <= 15)) continue;
    }

    if (options.suppressChannelStemSpam !== false && (bareTitleKey || titleKey)) {
      const stemBase = bareTitleKey || titleKey;
      const deNumberedStem = stemBase.replace(/\b(?:pt|part|vol|v)?\s*\d+\b/g, '').trim();
      const firstWord = stemBase.split(' ')[0] || '';
      const words = stemBase.split(' ').filter(Boolean);
      const stemKey = deNumberedStem ? `${channelKey}::stem::${deNumberedStem}` : '';
      const shortPrefixKey =
        words.length <= 2 && firstWord.length >= 4 && firstWord.length <= 8
          ? `${channelKey}::short::${firstWord}`
          : '';
      if ((stemKey && seenChannelStems.has(stemKey)) || (shortPrefixKey && seenChannelStems.has(shortPrefixKey))) {
        continue;
      }
      if (stemKey) seenChannelStems.add(stemKey);
      if (shortPrefixKey) seenChannelStems.add(shortPrefixKey);
    }

    seenIds.add(track.id);
    if (track.ytVideoId) seenVideoIds.add(track.ytVideoId);
    if (pairKey) seenPairs.add(pairKey);
    if (bareTitleKey && isDistinctiveTitle(bareTitleKey) && Number.isFinite(track.duration) && track.duration > 0) {
      seenDistinctiveTitles.set(bareTitleKey, [...(seenDistinctiveTitles.get(bareTitleKey) ?? []), track.duration]);
    }
    if (coreKey && Number.isFinite(track.duration) && track.duration > 0) {
      seenCoreDurations.set(coreKey, [...(seenCoreDurations.get(coreKey) ?? []), track.duration]);
    }
    out.push(track);
  }

  return out;
}

function normalizedLanguage(track: Track): string {
  const raw = norm(track.language);
  if (raw && raw !== 'unknown' && raw !== 'instrumental' && raw !== 'none') {
    return raw === 'kpop' ? 'korean' : raw;
  }
  const tokens = [track.genre ?? '', ...(track.genres ?? [])].map(norm).filter(Boolean);
  for (const token of tokens) {
    for (const hint of KNOWN_LANGUAGES) {
      if (token.includes(hint)) return hint === 'k-pop' ? 'korean' : hint;
    }
  }
  return '';
}

function detectMoodFamily(track: Track): Set<string> {
  const hay = `${track.title} ${track.album} ${track.genre} ${(track.genres ?? []).join(' ')} ${(track.moodTags ?? []).join(' ')}`.toLocaleLowerCase();
  const moods = new Set<string>();
  if (/\b(sad|heartbreak|emo|cry|pain|alone|dard|bewafa|broken|melancholy)\b/.test(hay)) moods.add('sad');
  if (/\b(love|romantic|ishq|pyaar|pyar|dil|mohabbat|romance)\b/.test(hay)) moods.add('romantic');
  if (/\b(hip[\s-]?hop|rap|trap|drill|emo rap|melodic rap|gangsta|mafia)\b/.test(hay)) moods.add('hiphop');
  if (/\b(party|dance|club|dj|bhangra|edm|festival|house)\b/.test(hay)) moods.add('party');
  if (/\b(workout|gym|pump|beast|cardio|hardstyle)\b/.test(hay)) moods.add('workout');
  if (/\b(chill|acoustic|unplugged|calm|soft|mellow)\b/.test(hay)) moods.add('chill');
  if (/\b(bhajan|aarti|chalisa|kirtan|sufi|gurbani|shabad|devotional|bhakti|gospel|hymn)\b/.test(hay)) moods.add('devotional');
  if (/\b(pop|synth|indie|r&b|rnb|soul)\b/.test(hay)) moods.add('pop');
  if (/\b(rock|metal|punk|grunge|alternative)\b/.test(hay)) moods.add('rock');
  if (/\b(k-?pop|kpop)\b/.test(hay)) moods.add('kpop');
  return moods;
}

export function hasEnergyMoodClash(seed: Track, candidate: Track): boolean {
  const seedMoods = detectMoodFamily(seed);
  const candMoods = detectMoodFamily(candidate);

  if (seedMoods.has('devotional') !== candMoods.has('devotional')) {
    return true;
  }
  if (
    (seedMoods.has('sad') || seedMoods.has('chill')) &&
    !seedMoods.has('party') &&
    !seedMoods.has('workout') &&
    (candMoods.has('workout') || (candMoods.has('party') && !candMoods.has('hiphop') && !candMoods.has('pop')))
  ) {
    return true;
  }
  if (typeof seed.energy === 'number' && typeof candidate.energy === 'number') {
    if (Math.abs(seed.energy - candidate.energy) > 0.45) return true;
  }
  return false;
}

function transitionSmoothness(prev: Track | undefined, candidate: Track): number {
  if (!prev) return 0.5;
  let score = 0.5;
  const prevLang = normalizedLanguage(prev);
  const candLang = normalizedLanguage(candidate);
  if (prevLang && candLang) {
    score += prevLang === candLang ? 0.2 : -0.15;
  }
  if (typeof prev.energy === 'number' && typeof candidate.energy === 'number') {
    score += Math.max(0, 1 - Math.abs(prev.energy - candidate.energy)) * 0.2 - 0.1;
  }
  if (typeof prev.tempo === 'number' && typeof candidate.tempo === 'number') {
    score += Math.max(0, 1 - Math.abs(prev.tempo - candidate.tempo) / 80) * 0.15 - 0.05;
  }
  const prevMoods = detectMoodFamily(prev);
  const candMoods = detectMoodFamily(candidate);
  if (prevMoods.size > 0 && candMoods.size > 0) {
    const sharesMood = [...prevMoods].some((m) => candMoods.has(m));
    score += sharesMood ? 0.15 : -0.1;
  }
  return Math.max(0, Math.min(1, score));
}

function hasSharedCredit(a: Track, b: Track): boolean {
  const creditsA = allArtistCreditKeys(a.artist);
  const creditsB = allArtistCreditKeys(b.artist);
  for (const credit of creditsA) {
    if (creditsB.has(credit)) return true;
  }
  return false;
}

const COMPILATION_ALBUM_RE =
  /\b(best of|greatest hits|hits of|unforgettable|jukebox|collection|top \d+|love songs|romantic songs|bollywood (love |romantic |party )?songs|(songs|hits|mix) vol(ume)?\.? ?\d+|vol(ume)?\.? ?\d+)\b/i;

/** A song that only appears on a "Best of / Love Songs Vol. 4" compilation is usually a cover or re-upload of the real one. */
function compilationAlbumPenalty(cand: Track): number {
  const album = cand.album || '';
  return album && COMPILATION_ALBUM_RE.test(album) ? -0.22 : 0;
}

/** Songs from the seed's own years sit together: close years add to the score, far-away years take from it. */
function eraBonus(seed: Track, cand: Track): number {
  const a = seed.releaseYear;
  const b = cand.releaseYear;
  // The radio mix already follows the seed's era, so a radio pick with no year is not held back for it.
  if (!b && cand.fromRadio) return 0.16;
  if (a && a >= 1900 && !b) return -0.04;
  if (!a || !b || a < 1900 || b < 1900) return 0;
  const gap = Math.abs(a - b);
  if (gap <= 2) return 0.16;
  if (gap <= 4) return 0.1;
  if (gap <= 7) return 0.03;
  if (gap <= 11) return -0.05;
  return -0.14;
}

/** A measured energy gap (soft ballad next to a party song) lowers a song's score, scaled by how big the gap is. */
const PARTY_WORDS_RE = /\b(party|club|dj|dance|disco|dhol|nachle?|naach|desi beat|bass boosted|item)\b/i;

function energyGapPenalty(seed: Track, cand: Track): number {
  const seedIsParty = PARTY_WORDS_RE.test(`${seed.title} ${seed.album ?? ''}`);
  // Without a measurement, a song whose own title or album says "party / club / dance" still should not follow a calm song.
  const calmSeed = typeof seed.energy === 'number' ? seed.energy < 0.5 : !seedIsParty;
  if (typeof cand.energy !== 'number') {
    if (!calmSeed) return 0;
    return PARTY_WORDS_RE.test(`${cand.title} ${cand.album ?? ''}`) ? -0.14 : typeof seed.energy === 'number' ? -0.04 : 0;
  }
  if (typeof seed.energy !== 'number') return 0;
  const gap = Math.abs(seed.energy - cand.energy);
  return gap > 0.15 ? -(gap - 0.15) * 0.9 : 0;
}

/** Famous songs come first: plays on the source (log scale) lift a song a little, never over a real mismatch. */
function popularityBonus(cand: Track): number {
  const plays = cand.playCount ?? 0;
  if (plays <= 0) return 0;
  return Math.max(0, Math.min(1, (Math.log10(plays + 1) - 4.5) / 4)) * 0.12;
}

/** Kept for callers that still ask: rap seeds no longer have a separate path. */
export function isRapSeed(seed: Track): boolean {
  return (
    inferGenreFamily(seed) === 'hiphop' ||
    ['modern-rap', 'classic-rap', 'throwback-pop-rap'].includes(seedScene(seed.artist, seed.title))
  );
}

// Marks that always mean an altered version, anywhere in the title.
const ALWAYS_VARIANT_RE = /\b(remix|re-?mix|slowed|reverb|sped up|nightcore|8d|lo-?fi|mash-?up|bass boosted|karaoke|jukebox)\b/i;
// Words that are also ordinary title words ("Live Forever", "Cover Me"): only a version mark when bracketed or after a dash.
const BRACKET_VARIANT_RE =
  /(?:\([^)]*|\[[^\]]*|\s[-–—]\s[^(\[]*)\b(live|acoustic|unplugged|cover|instrumental|version|edit|flip|bootleg|reprise|intro|outro|skit)\b/i;

/**
 * An alternate take (remix, slowed, live, cover, instrumental...) or a too-short clip is not a "song like this one":
 * it is left out of a radio queue unless the playing song is itself that kind of version.
 */
export function isUnwantedVariant(seed: Track, cand: Track): boolean {
  if (cand.duration > 0 && cand.duration < 100) return true;
  const text = `${cand.title} ${cand.album ?? ''}`;
  const candMark = (ALWAYS_VARIANT_RE.exec(text) ?? BRACKET_VARIANT_RE.exec(text))?.[1]?.toLowerCase();
  if (!candMark) return false;
  const seedMarks = `${seed.title} ${seed.album ?? ''}`.toLowerCase();
  return !seedMarks.includes(candMark);
}

/**
 * Checks whether a fallback track stays compatible with the user's original radio seed
 * (same or non-conflicting genre family and compatible scene).
 */
export function isTrackCompatibleWithAnchor(anchor: Track, candidate: Track): boolean {
  if (compareGenres(anchor, candidate) === 'conflict') return false;
  const anchorScene =
    seedScene(anchor.artist, anchor.title) ||
    (inferGenreFamily(anchor) === 'hiphop'
      ? (anchor.releaseYear ?? 2020) <= 2005
        ? 'classic-rap'
        : 'modern-rap'
      : '');
  return !anchorScene || scenesCompatible(anchorScene, sceneOfArtist(candidate.artist, candidate.title));
}

export function composeSmartQueue(options: ComposeSmartQueueOptions): Track[] {
  const {
    seedTrack: givenSeedTrack,
    candidates,
    previousTrack,
    excludeTrackIds = [],
    excludeTrackTitles = [],
    limit = 15,
    mode = 'balanced',
  } = options;

  if (limit <= 0 || candidates.length === 0) return [];

  // A niche artist's song often has no genre tag at all. If the artist's other songs in the pool carry one,
  // the seed takes it, so the genre and scene gates have something to work with instead of letting
  // every untagged keyword hit in.
  let seedTrack = givenSeedTrack;
  if (!inferGenreFamily(seedTrack)) {
    const plain = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const seedKey = plain(seedTrack.artist.split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0] ?? '');
    const sibling = candidates.find(
      (entry) =>
        seedKey.length >= 3 &&
        plain(entry.track.artist.split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0] ?? '') === seedKey &&
        inferGenreFamily(entry.track)
    );
    // Otherwise the YouTube radio for this very song is the next best hint: take its most common genre family.
    let donor = sibling?.track;
    if (!donor) {
      const counts = new Map<string, { n: number; track: Track }>();
      for (const entry of candidates) {
        if (!entry.track.fromRadio) continue;
        const fam = inferGenreFamily(entry.track);
        if (!fam) continue;
        const cur = counts.get(fam);
        counts.set(fam, { n: (cur?.n ?? 0) + 1, track: cur?.track ?? entry.track });
      }
      const top = [...counts.values()].sort((a, b) => b.n - a.n)[0];
      if (top && top.n >= 2) donor = top.track;
    }
    if (donor) {
      seedTrack = { ...seedTrack, genre: donor.genre, genres: donor.genres };
    }
  }

  // 1. Generic Beat / Mix / Compilation Filter
  const nonBeatPool = candidates.filter(
    (entry) => !isGenericBeatOrCompilation(entry.track, seedTrack)
  );
  // Keep only non-compilation studio tracks as absolute last resort if every item was flagged
  const workingInputs =
    nonBeatPool.length > 0
      ? nonBeatPool
      : candidates.filter((entry) => !COMPILATION_ALWAYS_BLOCK_RX.test(entry.track.title));

  if (workingInputs.length === 0) return [];

  // Map best score metadata per track ID before canonical deduplication
  const entryById = new Map<string, QueueCandidateInput>();
  for (const entry of workingInputs) {
    const existing = entryById.get(entry.track.id);
    if (!existing || entry.contentScore + entry.behaviorScore > existing.contentScore + existing.behaviorScore) {
      entryById.set(entry.track.id, entry);
    }
  }

  // Sort high-quality candidates before canonical dedupe so the best version/official upload wins ties
  const rankedRawTracks = [...entryById.values()]
    .sort((a, b) => {
      const scoreDiff =
        b.contentScore * 0.6 + b.behaviorScore * 0.3 + b.explorationScore * 0.1 -
        (a.contentScore * 0.6 + a.behaviorScore * 0.3 + a.explorationScore * 0.1);
      if (Math.abs(scoreDiff) > 0.02) return scoreDiff;
      return (b.track.playCount ?? 0) - (a.track.playCount ?? 0);
    })
    .map((entry) => entry.track);

  // 2. Strict Canonical Deduplication
  const dedupedTracks = dedupeCanonicalTracks(rankedRawTracks, {
    seedTrack,
    excludeTrackIds,
    excludeTrackTitles,
    suppressChannelStemSpam: true,
  });

  if (dedupedTracks.length === 0) return [];

  // Radio-first, the way the YouTube Music app (and Auris) builds a station: when YouTube's own radio for the seed
  // gave enough songs, the queue IS that radio, in its order, with only de-duplication and per-artist caps.
  // The radio already knows the scene, era, mood and language; re-judging it with weaker signals only adds noise.
  if (mode !== 'explore') {
    const radioAll = dedupedTracks
      .filter((t) => t.fromRadio && typeof t.radioRank === 'number' && !isUnwantedVariant(seedTrack, t))
      // Radio order, except that songs already suggested recently sink (each earlier suggestion costs ~14 places),
      // so replaying a song shows fresh ones from deeper in the radio instead of the same twelve.
      .sort(
        (a, b) =>
          (a.radioRank as number) + (entryById.get(a.id)?.repeatPenalty ?? 0) * 70 -
          ((b.radioRank as number) + (entryById.get(b.id)?.repeatPenalty ?? 0) * 70)
      );
    // One safety net only: a song from a clearly incompatible known scene (a pop hit in a rap queue) is still skipped.
    const sceneId =
      seedScene(seedTrack.artist, seedTrack.title) ||
      (inferGenreFamily(seedTrack) === 'hiphop' ? ((seedTrack.releaseYear ?? 2020) <= 2005 ? 'classic-rap' : 'modern-rap') : '');
    const sceneOk = sceneId
      ? radioAll.filter((t) => scenesCompatible(sceneId, sceneOfArtist(t.artist, t.title)))
      : radioAll;
    // ... and one clearly conflicting genre (a rock or pop hit in a rap queue) is skipped the same way.
    const sameCount = sceneOk.filter((t) => compareGenres(seedTrack, t) === 'same').length;
    // With enough same-genre songs in the radio, neighbouring-genre fillers (a pop or alternative hit in a rap queue) stay out too.
    const genreOk = sceneOk.filter((t) => {
      const rel = compareGenres(seedTrack, t);
      return rel === 'conflict' ? false : rel === 'near' && sameCount >= Math.min(limit, 4) ? false : true;
    });
    const enough = Math.min(limit, 5);
    const radio = genreOk.length >= enough ? genreOk : sceneOk.length >= enough ? sceneOk : radioAll;
    if (radioAll.length >= Math.min(limit, 4)) {
      const seedArtists = allArtistCreditKeys(seedTrack.artist);
      const perArtist = new Map<string, number>();
      const picked: Track[] = [];
      for (const t of radio) {
        if (picked.length >= limit) break;
        const credits = [...allArtistCreditKeys(t.artist)];
        const key = credits.sort()[0] ?? primaryArtistKey(t);
        const cap = credits.some((c) => seedArtists.has(c)) ? 4 : 2;
        const used = perArtist.get(key) ?? 0;
        if (used >= cap) continue;
        perArtist.set(key, used + 1);
        picked.push(t);
      }
      if (picked.length >= Math.min(limit, 4)) return picked;
    }
  }

  const requestedLimit = Math.min(limit, dedupedTracks.length);
  const rawSeedLang = normalizedLanguage(seedTrack);
  const seedSceneIdRaw = seedScene(seedTrack.artist, seedTrack.title);
  const seedFamilyRaw = inferGenreFamily(seedTrack);
  const WESTERN_SCENES = new Set([
    'modern-rap',
    'classic-rap',
    'throwback-pop-rap',
    'global-pop',
    'rnb',
    'edm',
    'rock',
  ]);
  const hasNonLatinScript = /[\u0900-\u097f\u0a00-\u0a7f\uac00-\ud7af\u3040-\u30ff\u0600-\u06ff\u0b80-\u0cff]/.test(
    `${seedTrack.title} ${seedTrack.artist} ${seedTrack.album}`
  );
  const seedLang =
    rawSeedLang ||
    (!hasNonLatinScript && (WESTERN_SCENES.has(seedSceneIdRaw) || ['hiphop', 'rnb', 'rock', 'metal', 'country', 'electronic', 'pop'].includes(seedFamilyRaw))
      ? 'english'
      : '');
  const seedArtist = primaryArtistKey(seedTrack);

  interface EnrichedCandidate extends QueueCandidateInput {
    artist: string;
    channel: string;
    isSeedArtist: boolean;
    language: string;
    languageMismatch: boolean;
    clash: boolean;
    genreRelation: GenreRelation;
  }

  const REGIONAL_OR_FOREIGN_LANGS = new Set([
    'punjabi', 'haryanvi', 'hindi', 'tamil', 'telugu', 'malayalam', 'kannada',
    'bhojpuri', 'marathi', 'gujarati', 'bengali', 'rajasthani', 'urdu',
    'korean', 'japanese', 'arabic', 'spanish', 'latin',
  ]);
  const sameLangCount = seedLang
    ? dedupedTracks.filter((t) => {
        const l = normalizedLanguage(t);
        return !l || l === seedLang;
      }).length
    : dedupedTracks.length;
  const enforceLangCompat = Boolean(seedLang) && sameLangCount >= Math.min(requestedLimit, 2);

  const allCandidates: EnrichedCandidate[] = dedupedTracks.map((track) => {
    const meta = entryById.get(track.id)!;
    const artist = primaryArtistKey(track);
    const channel = canonicalChannelKey(track);
    const lang = normalizedLanguage(track);
    const isSeedOrShared = (Boolean(seedArtist) && artist === seedArtist) || hasSharedCredit(seedTrack, track);
    const regionalVsEnglish =
      seedLang === 'english' && Boolean(lang) && REGIONAL_OR_FOREIGN_LANGS.has(lang) && !isSeedOrShared;
    const languageMismatch = Boolean((enforceLangCompat && lang && seedLang && lang !== seedLang && !isSeedOrShared) || regionalVsEnglish);
    const genreRelation = compareGenres(seedTrack, track);
    const clash = hasEnergyMoodClash(seedTrack, track) || languageMismatch;
    return {
      ...meta,
      artist,
      channel,
      isSeedArtist: Boolean(seedArtist) && artist === seedArtist,
      language: lang,
      languageMismatch,
      clash,
      genreRelation,
    };
  });

  // 2b. Genre gate: a song from a clearly different genre family never enters the queue.
  // When enough songs have confirmed matching genre or YouTube radio picks, untagged non-radio Search match tracks are left out.
  const confirmedGenreCount = allCandidates.filter(
    (c) => c.genreRelation === 'same' || c.genreRelation === 'near'
  ).length;
  const hasRadioContext = allCandidates.some((c) => c.track.fromRadio);
  const keepUnknownGenre =
    !hasRadioContext && confirmedGenreCount < Math.min(requestedLimit, mode === 'strict' ? 2 : 3);
  // A song from another artist that only matches because its title contains the seed artist's name
  // (e.g. "Surah Jasiah" for a Jasiah seed) is a keyword hit, not a similar song.
  const plainKey = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const seedNameKey = plainKey(seedTrack.artist.split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0] ?? '');
  const isNameKeywordHit = (c: EnrichedCandidate) =>
    seedNameKey.length >= 4 &&
    !c.isSeedArtist &&
    !c.track.fromRadio &&
    !hasSharedCredit(seedTrack, c.track) &&
    ` ${plainKey(c.track.title)} `.includes(` ${seedNameKey} `);
  const genreFiltered = allCandidates.filter(
    (c) =>
      !isNameKeywordHit(c) &&
      c.genreRelation !== 'conflict' &&
      // Strict mode keeps only the same genre (or what the radio picked); neighbouring genres need explore/balanced.
      !(mode === 'strict' && c.genreRelation === 'near' && !c.track.fromRadio) &&
      (keepUnknownGenre ||
        c.genreRelation !== 'unknown' ||
        Boolean(c.track.fromRadio) ||
        c.isSeedArtist ||
        hasSharedCredit(seedTrack, c.track))
  );

  // 2b-1b. Language gate: never pad a Western/English or regional queue with incompatible-language hits.
  let langFiltered = genreFiltered;
  if (mode !== 'explore' && seedLang) {
    const compatLang = genreFiltered.filter((c) => !c.languageMismatch);
    if (compatLang.length >= Math.min(requestedLimit, 2)) {
      langFiltered = compatLang;
    }
  }

  // 2b-2. Era gate: for an older seed (2005 or earlier) songs from a much newer era are left out, so a 1995
  // song does not get a 2020 trap song next to it. Radio picks, the seed artist and shared credits are exempt,
  // and nothing is dropped when too few songs would remain. Explore mode skips this.
  const seedYear = seedTrack.releaseYear;
  const isTrusted = (c: EnrichedCandidate) =>
    Boolean(c.track.fromRadio) || c.isSeedArtist || hasSharedCredit(seedTrack, c.track);
  const keepAtLeast = Math.min(requestedLimit, 5);
  let genrePool = langFiltered;
  if (mode !== 'explore' && seedYear && seedYear > 1900 && seedYear <= 2005) {
    const maxGap = mode === 'strict' ? 12 : 18;
    const sameEra = genrePool.filter((c) => {
      const y = c.track.releaseYear;
      return isTrusted(c) || !y || y - seedYear <= maxGap;
    });
    if (sameEra.length >= keepAtLeast) genrePool = sameEra;
  } else if (mode !== 'explore' && seedYear && seedYear > 2005) {
    // Newer seeds: stay within roughly one musical era in both directions (a 2009 song does not get a 2024 one).
    const maxGap = mode === 'strict' ? 8 : 11;
    const sameEra = genrePool.filter((c) => {
      const y = c.track.releaseYear;
      return isTrusted(c) || !y || Math.abs(y - seedYear) <= maxGap;
    });
    if (sameEra.length >= keepAtLeast) genrePool = sameEra;
  }
  // 2b-2b. Scene gate: a seed with a known scene (modern rap, classic rap, Punjabi, Bollywood, pop, R&B, EDM, rock, K-pop, Latin)
  // keeps out artists of clearly incompatible scenes when enough other songs remain; artists that bridge both worlds are never removed.
  // A rap seed by an artist the scene list does not know (a new or niche rapper) still counts as rap, so
  // Punjabi, EDM, pop or devotional songs cannot fill its queue. Older seeds count as classic rap.
  const fallbackScene: typeof seedSceneIdRaw =
    seedSceneIdRaw ||
    (seedFamilyRaw === 'hiphop' ? ((seedTrack.releaseYear ?? 2020) <= 2005 ? 'classic-rap' : 'modern-rap') : '');
  const seedSceneId = mode === 'explore' ? '' : fallbackScene;
  if (seedSceneId) {
    const sceneKept = genrePool.filter((c) => {
      const sc = sceneOfArtist(c.track.artist, c.track.title);
      return scenesCompatible(seedSceneId, sc) || c.isSeedArtist || hasSharedCredit(seedTrack, c.track);
    });
    if (sceneKept.length >= Math.min(requestedLimit, 3)) genrePool = sceneKept;
  }
  // 2b-3. Neighbouring genres only fill gaps: when enough same-genre or seed-scene songs exist, "close genre"
  // tracks (like 2000s R&B or Alternative tracks next to rap) stay out.
  const sameGenreCount = genrePool.filter((c) => c.genreRelation === 'same').length;
  if (mode !== 'explore' && sameGenreCount >= Math.min(requestedLimit, 4)) {
    genrePool = genrePool.filter(
      (c) =>
        c.genreRelation !== 'near' ||
        c.isSeedArtist ||
        hasSharedCredit(seedTrack, c.track) ||
        (Boolean(seedSceneId) && sceneOfArtist(c.track.artist, c.track.title) === seedSceneId)
    );
  }

  // 2c. When the YouTube Music radio gave enough songs, it decides who counts as similar: other songs must
  // come from the seed's own artist, from an artist the radio itself picked, or share a credit with the seed.
  // A genre tag alone (novelty or outsider artists tagged "Hip-Hop/Rap") is not enough then.
  const radioPicks = genrePool.filter((c) => c.track.fromRadio);
  let pool = genrePool;
  const radioPruneAt = mode === 'strict' ? 5 : mode === 'explore' ? Number.POSITIVE_INFINITY : 8;
  if (radioPicks.length >= radioPruneAt) {
    const radioArtists = new Set(radioPicks.map((c) => c.artist));
    pool = genrePool.filter(
      (c) =>
        c.track.fromRadio ||
        c.isSeedArtist ||
        radioArtists.has(c.artist) ||
        hasSharedCredit(seedTrack, c.track)
    );
  }
  if (pool.length === 0) return [];
  const targetLength = Math.min(limit, pool.length);

  // 3. Anti-Repetition & Caps
  const uniqueArtistsCount = new Set(pool.map((c) => c.artist)).size;
  const maxPerArtist =
    uniqueArtistsCount >= 4
      ? Math.min(2, Math.max(2, Math.ceil(targetLength / 5)))
      : uniqueArtistsCount >= 2
        ? Math.ceil(targetLength / 2)
        : targetLength;
  const maxPerChannel = maxPerArtist;
  const maxSeedArtist =
    uniqueArtistsCount <= 1
      ? targetLength
      : mode === 'explore'
        ? 1
        : targetLength >= 6
          ? mode === 'strict'
            ? 3
            : 2
          : 1;

  // 4. 3-Stage Queue Flow boundaries
  const stage1Count =
    targetLength >= 8
      ? 4
      : targetLength >= 5
        ? 3
        : Math.min(2, targetLength);
  const remainingAfterStage1 = Math.max(0, targetLength - stage1Count);
  const stage2Count = remainingAfterStage1 > 1 ? Math.ceil(remainingAfterStage1 * 0.55) : remainingAfterStage1;

  const albumKeyOf = (t: Track): string => {
    const raw = (t.album || '').toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    if (raw.length < 3 || ['single', 'worldwide', 'unknown', 'ep'].includes(raw)) return '';
    return raw;
  };
  // When the radio mix is rich it already is a tuned list of songs that belong together (same scene, era and mood):
  // its own order counts, so the queue reads like the radio does instead of being reshuffled by weaker signals.
  const richRadio = pool.filter((c) => c.track.fromRadio).length >= 8;
  const radioOrderBonus = (t: Track): number =>
    richRadio && t.fromRadio && typeof t.radioRank === 'number' ? Math.max(0, 1 - t.radioRank / 24) * 0.2 : 0;
  const seedAlbumKey = albumKeyOf(seedTrack);
  const uniqueAlbumCount = new Set(pool.map((c) => albumKeyOf(c.track)).filter(Boolean)).size;
  const albumCounts = new Map<string, number>();
  const selected: EnrichedCandidate[] = [];
  const selectedIds = new Set<string>();
  const artistCounts = new Map<string, number>();
  const channelCounts = new Map<string, number>();
  let seedArtistPicked = 0;

  const pickBestForStage = (
    stage: 1 | 2 | 3,
    prevTrack: Track | undefined
  ): EnrichedCandidate | undefined => {
    const remaining = pool.filter((cand) => !selectedIds.has(cand.track.id));
    if (remaining.length === 0) return undefined;

    const prevArtist = prevTrack ? primaryArtistKey(prevTrack) : '';
    const prevChannel = prevTrack ? canonicalChannelKey(prevTrack) : '';

    const stageScore = (cand: EnrichedCandidate): number => {
      const flow = transitionSmoothness(prevTrack, cand.track);
      const clashPenalty = cand.clash ? -0.55 : 0;
      const langPenalty = cand.languageMismatch ? -0.45 : 0;
      // Confirmed same-genre songs outrank songs with no genre evidence; recent repeats sink.
      const evidence =
        cand.genreRelation === 'same'
          ? 0.12
          : cand.genreRelation === 'near'
            ? 0.02
            : cand.genreRelation === 'unknown'
              ? cand.track.fromRadio
                ? 0.12
                : -0.06
              : 0;
      const repeat = -(cand.repeatPenalty ?? 0);
      const sceneBonus =
        (seedSceneId && (sceneOfArtist(cand.track.artist, cand.track.title) === seedSceneId) ? 0.1 : 0) +
        eraBonus(seedTrack, cand.track) +
        popularityBonus(cand.track) +
        radioOrderBonus(cand.track) +
        compilationAlbumPenalty(cand.track) +
        energyGapPenalty(seedTrack, cand.track);

      if (stage === 1) {
        // Stage 1: Tightest match to seed vibe/subgenre/language (max 1-2 seed artist hits)
        return (
          cand.contentScore * 0.72 +
          cand.behaviorScore * 0.24 +
          flow * 0.08 +
          evidence +
          sceneBonus +
          repeat +
          clashPenalty +
          langPenalty
        );
      }

      if (stage === 2) {
        // Stage 2: Peer artists & adjacent subgenres without energy/mood clash
        const peerBonus = cand.isSeedArtist ? -0.22 : 0.14;
        return (
          cand.contentScore * 0.52 +
          cand.behaviorScore * 0.24 +
          flow * 0.20 +
          peerBonus +
          evidence +
          sceneBonus +
          repeat +
          clashPenalty * 1.1 +
          langPenalty
        );
      }

      // Stage 3: Natural flow + user taste affinity boost + fresh discovery
      const peerBonus = cand.isSeedArtist ? -0.25 : 0.08;
      const explorationWeight = mode === 'explore' ? 0.3 : mode === 'strict' ? 0.06 : 0.14;
      const contentWeight = mode === 'explore' ? 0.24 : mode === 'strict' ? 0.48 : 0.36;
      return (
        cand.behaviorScore * 0.3 +
        cand.explorationScore * explorationWeight +
        cand.contentScore * contentWeight +
        flow * 0.14 +
        peerBonus +
        evidence +
        sceneBonus +
        repeat +
        clashPenalty +
        langPenalty * 0.85
      );
    };

    const filterCandidates = (pass: 0 | 1 | 2 | 3): EnrichedCandidate[] =>
      remaining.filter((cand) => {
        if (pass < 3) {
          if (prevArtist && cand.artist === prevArtist) return false;
          if (prevChannel && cand.channel === prevChannel) return false;
        }
        // One song per film or album while enough other albums are available.
        if (pass < 2 && uniqueAlbumCount >= 4) {
          const key = albumKeyOf(cand.track);
          if (key && key !== seedAlbumKey && (albumCounts.get(key) ?? 0) >= 1) return false;
        }
        // Same artist again only after at least two other songs (checked while enough other artists exist).
        if (pass < 2 && uniqueArtistsCount >= 4) {
          const recent = selected.slice(-2).map((e) => e.artist);
          if (recent.includes(cand.artist)) return false;
        }
        if (pass === 0 && prevTrack && hasSharedCredit(prevTrack, cand.track)) {
          return false;
        }
        if (pass <= 1) {
          if (cand.isSeedArtist && seedArtistPicked >= maxSeedArtist) return false;
          if ((artistCounts.get(cand.artist) ?? 0) >= maxPerArtist) return false;
          if ((channelCounts.get(cand.channel) ?? 0) >= maxPerChannel) return false;
        }
        if (pass === 0 && cand.clash) return false;
        if (pass <= 1 && cand.languageMismatch) return false;
        if (pass >= 2) {
          if (uniqueArtistsCount >= 3) {
            if ((artistCounts.get(cand.artist) ?? 0) >= maxPerArtist + 1) return false;
            if ((channelCounts.get(cand.channel) ?? 0) >= maxPerChannel + 1) return false;
          }
        }
        return true;
      });

    for (const pass of [0, 1, 2, 3] as const) {
      const eligible = filterCandidates(pass);
      if (eligible.length > 0) {
        eligible.sort((a, b) => stageScore(b) - stageScore(a));
        return eligible[0];
      }
    }
    return undefined;
  };

  for (let slot = 0; slot < targetLength; slot++) {
    const stage: 1 | 2 | 3 =
      slot < stage1Count ? 1 : slot < stage1Count + stage2Count ? 2 : 3;
    const prevTrack = selected[selected.length - 1]?.track ?? previousTrack;
    const picked = pickBestForStage(stage, prevTrack);
    if (!picked) break;

    selected.push(picked);
    selectedIds.add(picked.track.id);
    artistCounts.set(picked.artist, (artistCounts.get(picked.artist) ?? 0) + 1);
    channelCounts.set(picked.channel, (channelCounts.get(picked.channel) ?? 0) + 1);
    const pickedAlbum = albumKeyOf(picked.track);
    if (pickedAlbum) albumCounts.set(pickedAlbum, (albumCounts.get(pickedAlbum) ?? 0) + 1);
    if (picked.isSeedArtist) seedArtistPicked += 1;
  }

  return selected.map((entry) => entry.track);
}
