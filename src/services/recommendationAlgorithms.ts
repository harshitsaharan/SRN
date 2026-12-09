import type { PlaybackEvent, Track } from '../types/music';
import { splitArtistCreditsList } from '../utils/artistCredits.ts';
import {
  hasWesternLanguageContradiction,
  INDIC_GENRE_OR_LANG_RX,
  inferLanguageCode,
} from './universalRecommendationEngine.ts';

type RandomSource = () => number;

export interface BuildSpotifyShuffleQueueOptions {
  currentTrack?: Track;
  tracks: Track[];
  recentHistory?: string[];
  events?: PlaybackEvent[];
  onlineRecommendations?: Track[];
  limit?: number;
  random?: RandomSource;
  now?: number;
  historyTracks?: Track[];
}

export interface VibeProfile {
  moods: Set<string>;
  genres: Set<string>;
  language: string;
  energy?: number;
  tempo?: number;
  danceability?: number;
  acousticness?: number;
  instrumentalness?: number;
  isInstrumental: boolean;
  isHighEnergyOrAggressive: boolean;
  isLowEnergyOrSad: boolean;
}

const normalize = (value?: string) => (value ?? '').trim().toLocaleLowerCase();

const primaryArtistName = (artist?: string) =>
  (
    splitArtistCreditsList(artist, {
      includePipe: true,
      includeBullet: true,
    })[0] ?? ''
  )
    .replace(/\b(official|vevo|topic|music|records|label)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

const primaryArtistKey = (track: Track) =>
  normalize(primaryArtistName(track.artist)) ||
  normalize(track.artistId || track.artist) ||
  `track:${track.id}`;

const artistKey = (track: Track) => primaryArtistKey(track);

const GENERIC_ALBUMS = new Set([
  '',
  'single',
  'unknown',
  'online stream',
  'global music catalog',
  'worldwide',
]);

const albumKey = (track: Track) => {
  const key = normalize(track.albumId || track.album);
  return GENERIC_ALBUMS.has(key) ? '' : key;
};

const trackContentFingerprint = (track: Track): string => {
  const cleanTitle = normalize(track.title)
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(
      /\b(slowed|reverb|lofi|lo fi|remix|unplugged|acoustic|karaoke|instrumental|live|sped up|nightcore|8d|audio|video|official|version|edit)\b/g,
      ''
    )
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  const artist = primaryArtistKey(track);
  return cleanTitle && artist ? `${cleanTitle}::${artist}` : track.id;
};

const LANGUAGE_PATTERNS: Array<{ lang: string; pattern: RegExp }> = [
  { lang: 'punjabi', pattern: /\bpunjabi\b/i },
  { lang: 'haryanvi', pattern: /\bharyanvi\b/i },
  { lang: 'hindi', pattern: /\b(hindi|bollywood)\b/i },
  { lang: 'bhojpuri', pattern: /\bbhojpuri\b/i },
  { lang: 'tamil', pattern: /\btamil\b/i },
  { lang: 'telugu', pattern: /\btelugu\b/i },
  { lang: 'malayalam', pattern: /\bmalayalam\b/i },
  { lang: 'kannada', pattern: /\bkannada\b/i },
  { lang: 'marathi', pattern: /\bmarathi\b/i },
  { lang: 'gujarati', pattern: /\bgujarati\b/i },
  { lang: 'bengali', pattern: /\bbengali\b/i },
  { lang: 'rajasthani', pattern: /\brajasthani\b/i },
  { lang: 'urdu', pattern: /\burdu\b/i },
  { lang: 'korean', pattern: /\b(korean|k-?pop)\b/i },
  { lang: 'spanish', pattern: /\b(spanish|latin|reggaeton)\b/i },
  { lang: 'japanese', pattern: /\b(japanese|anime|j-?pop)\b/i },
  { lang: 'arabic', pattern: /\barabic\b/i },
  { lang: 'english', pattern: /\benglish\b/i },
];

function inferLanguageFromString(text: string): string {
  if (!text) return '';
  if (/[\u0A00-\u0A7F]/.test(text)) return 'punjabi';
  if (/[\u0900-\u097F]/.test(text)) return 'hindi';
  if (/[\u0B80-\u0BFF]/.test(text)) return 'tamil';
  if (/[\u0C00-\u0C7F]/.test(text)) return 'telugu';
  if (/[\u0C80-\u0CFF]/.test(text)) return 'kannada';
  if (/[\u0D00-\u0D7F]/.test(text)) return 'malayalam';
  if (/[\u0980-\u09FF]/.test(text)) return 'bengali';
  if (/[\uAC00-\uD7AF]/.test(text)) return 'korean';

  const lower = text.toLowerCase();
  for (const entry of LANGUAGE_PATTERNS) {
    if (entry.pattern.test(lower)) return entry.lang;
  }
  return '';
}

const CODE_TO_FULL_LANGUAGE: Record<string, string> = {
  hi: 'hindi',
  pa: 'punjabi',
  ur: 'urdu',
  bgc: 'haryanvi',
  ta: 'tamil',
  te: 'telugu',
  kn: 'kannada',
  ml: 'malayalam',
  bn: 'bengali',
  ko: 'korean',
  es: 'spanish',
  ja: 'japanese',
  ar: 'arabic',
  fr: 'french',
  pt: 'portuguese',
};

function normalizedLanguage(track: Track): string {
  if (hasWesternLanguageContradiction(track)) {
    return 'english';
  }
  const raw = normalize(track.language);
  if (raw && raw !== 'unknown' && raw !== 'instrumental') {
    return raw === 'kpop' ? 'korean' : raw;
  }
  const tokens = [
    ...(track.genres ?? []),
    track.genre ?? '',
    track.album ?? '',
    track.title ?? '',
    track.artist ?? '',
  ]
    .map(normalize)
    .filter(Boolean);

  for (const token of tokens) {
    const inferred = inferLanguageFromString(token);
    if (inferred) return inferred === 'k-pop' ? 'korean' : inferred;
  }
  const artistCode = inferLanguageCode(`${track.title ?? ''} ${track.artist ?? ''} ${track.album ?? ''}`);
  if (artistCode !== 'en' && artistCode !== 'unknown') {
    return CODE_TO_FULL_LANGUAGE[artistCode] || artistCode;
  }
  return '';
}

function clamp01(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.max(0, Math.min(1, value));
}

function validTempo(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  if (value < 40 || value > 240) return undefined;
  return value;
}

function inferMoodsFromTrack(track: Track): Set<string> {
  const moods = new Set<string>();
  const audio = track as Track & {
    danceability?: unknown;
    acousticness?: unknown;
    valence?: unknown;
  };
  for (const m of track.moodTags ?? []) {
    const clean = normalize(m);
    if (clean) moods.add(clean);
  }
  // Song titles and album names frequently contain lyrical/film words that are not
  // reliable evidence of the recording's sound (for example, "Dil" != romantic).
  const haystack = `${track.genre} ${(track.genres ?? []).join(' ')}`.toLowerCase();

  if (/\b(sad|heartbreak|bewafa|dard|broken|cry|pain|tanhai|judai|alone|emotional|tears|sorrow|melancholy)\b/.test(haystack)) {
    moods.add('sad');
    moods.add('emotional');
  }
  if (/\b(love|romantic|ishq|pyaar|pyar|dil|mohabbat|romance|soft|sweet)\b/.test(haystack)) {
    moods.add('romantic');
  }
  if (/\b(happy|upbeat|feel good|joy|sunny|celebrate|vibe)\b/.test(haystack)) {
    moods.add('happy');
  }
  if (/\b(hip[\s-]?hop|rap|gangsta|drill|trap|badmosh|mafia|jatt|gang|aggressive|hard|beast)\b/.test(haystack)) {
    moods.add('hip hop');
    moods.add('energetic');
  }
  if (/\b(party|dance|club|dj|bhangra|nach|disco|groove|banger|hype|energy)\b/.test(haystack)) {
    moods.add('party');
    moods.add('energetic');
  }
  if (/\b(lo-?fi|lofi|chill|acoustic|unplugged|slowed|reverb|ambient|mellow|calm)\b/.test(haystack)) {
    moods.add('chill');
  }
  if (/\b(workout|gym|pump|power|cardio)\b/.test(haystack)) {
    moods.add('workout');
    moods.add('energetic');
  }
  if (/\b(bhajan|aarti|chalisa|kirtan|sufi|gurbani|shabad|devotional|bhakti)\b/.test(haystack)) {
    moods.add('devotional');
  }

  const energy = clamp01(track.energy);
  const tempo = validTempo(track.tempo);
  const danceability = clamp01(audio.danceability);
  const acousticness = clamp01(audio.acousticness);
  const valence = clamp01(audio.valence);
  if (energy !== undefined) {
    if (energy >= 0.72) {
      moods.add('energetic');
      if (
        danceability !== undefined &&
        danceability >= 0.6 &&
        (valence === undefined || valence >= 0.5) &&
        (acousticness === undefined || acousticness < 0.45)
      ) {
        moods.add('party');
      }
    } else if (energy <= 0.35) {
      moods.add('chill');
    }
  }
  if (tempo !== undefined) {
    if (tempo >= 122 && (energy === undefined || energy >= 0.45)) moods.add('energetic');
    else if (tempo <= 84 && (energy === undefined || energy < 0.54)) moods.add('chill');
  }

  return moods;
}

function stringSet(track: Track, field: 'genres' | 'moodTags'): Set<string> {
  if (field === 'moodTags') {
    return inferMoodsFromTrack(track);
  }
  const westernContradiction = hasWesternLanguageContradiction(track);
  const values = track.genres ?? (track.genre ? [track.genre] : []);
  const genericGenres = new Set([
    'online stream',
    'worldwide',
    'global stream',
    'album',
    'unknown',
  ]);
  return new Set(
    values
      .map(normalize)
      .filter(
        (value) =>
          Boolean(value) &&
          !genericGenres.has(value) &&
          !(westernContradiction && INDIC_GENRE_OR_LANG_RX.test(value))
      )
  );
}

function buildVibeProfile(track: Track): VibeProfile {
  const moods = inferMoodsFromTrack(track);
  const genres = stringSet(track, 'genres');
  const language = normalizedLanguage(track);
  const anyTrack = track as Track & {
    danceability?: unknown;
    acousticness?: unknown;
    instrumentalness?: unknown;
  };
  const energy = clamp01(track.energy);
  const tempo = validTempo(track.tempo);
  const danceability = clamp01(anyTrack.danceability);
  const acousticness = clamp01(anyTrack.acousticness);
  const instrumentalness = clamp01(anyTrack.instrumentalness);
  const valence = clamp01((track as Track & { valence?: unknown }).valence);

  const text = `${track.genre} ${(track.genres ?? []).join(' ')}`.toLowerCase();
  const isInstrumental =
    (instrumentalness !== undefined && instrumentalness >= 0.65) ||
    /\b(instrumental|karaoke|lo-?fi|lofi|ambient)\b/.test(text);

  const isHighEnergyOrAggressive =
    moods.has('energetic') ||
    moods.has('party') ||
    moods.has('hip hop') ||
    moods.has('workout') ||
    (energy !== undefined && energy >= 0.72) ||
    (tempo !== undefined && tempo >= 125 && (energy === undefined || energy >= 0.48)) ||
    /\b(aggressive|hard|drill|trap|banger|hype|beast)\b/.test(text);

  const isLowEnergyOrSad =
    moods.has('sad') ||
    moods.has('emotional') ||
    moods.has('chill') ||
    (energy !== undefined && energy <= 0.38) ||
    (valence !== undefined && valence <= 0.32 && (energy === undefined || energy < 0.56)) ||
    (tempo !== undefined && tempo <= 86 && (energy === undefined || energy < 0.54)) ||
    /\b(sad|emotional|slowed|acoustic|unplugged|mellow|calm|lofi|lo-?fi)\b/.test(text);

  return {
    moods,
    genres,
    language,
    energy,
    tempo,
    danceability,
    acousticness,
    instrumentalness,
    isInstrumental,
    isHighEnergyOrAggressive,
    isLowEnergyOrSad,
  };
}

function overlap(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 || right.size === 0) return 0;
  let matches = 0;
  for (const value of left) if (right.has(value)) matches++;
  return matches / Math.max(left.size, right.size);
}

function normalizedProximity(a: number | undefined, b: number | undefined, maxDiff: number): number | undefined {
  if (a === undefined || b === undefined || maxDiff <= 0) return undefined;
  return Math.max(0, 1 - Math.abs(a - b) / maxDiff);
}

function shuffle<T>(values: T[], random: RandomSource): T[] {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function smartShuffle(
  tracks: Track[],
  recentHistory: string[] = [],
  random: RandomSource = Math.random,
  previousTrack?: Track
): Track[] {
  if (tracks.length < 2) return [...tracks];

  const uniqueTracks: Track[] = [];
  const seenIds = new Set<string>();
  const seenFingerprints = new Set<string>();
  for (const track of tracks) {
    const fp = trackContentFingerprint(track);
    if (seenIds.has(track.id) || seenFingerprints.has(fp)) continue;
    seenIds.add(track.id);
    seenFingerprints.add(fp);
    uniqueTracks.push(track);
  }
  if (uniqueTracks.length < 2) return uniqueTracks;

  const artistGroups = new Map<string, Track[]>();
  for (const track of shuffle(uniqueTracks, random)) {
    const key = artistKey(track) || track.id;
    const group = artistGroups.get(key) ?? [];
    group.push(track);
    artistGroups.set(key, group);
  }

  const jitter = 0.35;
  const targetPositions = new Map<string, number[]>();
  for (const [artist, group] of artistGroups) {
    const positions = group.map(
      (_, index) =>
        ((index + 0.5) / group.length) * uniqueTracks.length +
        (random() * 2 - 1) * jitter
    );
    targetPositions.set(artist, positions);
  }

  const recentSet = new Set(recentHistory);
  const recentFingerprints = new Set(
    uniqueTracks
      .filter((t) => recentSet.has(t.id))
      .map((t) => trackContentFingerprint(t))
  );

  const remaining = new Map<string, Track[]>(
    [...artistGroups].map(([artist, group]) => [artist, shuffle(group, random)])
  );
  const artistCounts = new Map(
    [...artistGroups].map(([artist, group]) => [artist, group.length])
  );
  const output: Track[] = [];

  while (output.length < uniqueTracks.length) {
    const previous =
      output[output.length - 1] ?? (output.length === 0 ? previousTrack : undefined);
    const position = output.length;
    let bestArtist = '';
    let bestScore = Number.POSITIVE_INFINITY;
    const availableGroups = [...remaining.entries()].filter(
      ([, group]) => group.length > 0
    );
    const previousArtist = previous ? artistKey(previous) : '';
    const previousAlbum = previous ? albumKey(previous) : '';
    const previousProfile = previous ? buildVibeProfile(previous) : undefined;
    const otherArtistAvailable = availableGroups.some(
      ([artist]) => artist !== previousArtist
    );
    const artistCandidates = otherArtistAvailable
      ? availableGroups.filter(([artist]) => artist !== previousArtist)
      : availableGroups;
    const otherAlbumAvailable =
      Boolean(previousAlbum) &&
      artistCandidates.some(([, group]) => albumKey(group[0]) !== previousAlbum);

    for (const [artist, group] of artistCandidates) {
      const candidate = group[0];
      const candidateAlbum = albumKey(candidate);
      const candidateProfile = buildVibeProfile(candidate);
      const candidateFp = trackContentFingerprint(candidate);
      const targets = targetPositions.get(artist) ?? [];
      const targetIndex = (artistCounts.get(artist) ?? group.length) - group.length;
      const target = targets[targetIndex] ?? position;

      const artistPenalty =
        previousArtist && previousArtist === artist ? 1_000 : 0;
      const albumPenalty =
        otherAlbumAvailable &&
        previousAlbum &&
        candidateAlbum &&
        previousAlbum === candidateAlbum
          ? 1_000
          : 0;

      let vibeClashPenalty = 0;
      if (previousProfile) {
        if (
          (previousProfile.isLowEnergyOrSad && candidateProfile.isHighEnergyOrAggressive) ||
          (previousProfile.isHighEnergyOrAggressive && candidateProfile.isLowEnergyOrSad)
        ) {
          vibeClashPenalty += uniqueTracks.length * 0.9;
        }
        const moodSim = overlap(previousProfile.moods, candidateProfile.moods);
        if (previousProfile.moods.size > 0 && candidateProfile.moods.size > 0 && moodSim === 0) {
          vibeClashPenalty += uniqueTracks.length * 0.35;
        }
      }

      const isRecent = recentSet.has(candidate.id) || recentFingerprints.has(candidateFp);
      const recentPenalty = isRecent ? uniqueTracks.length * 1.25 : 0;

      const score =
        Math.abs(position - target) +
        artistPenalty +
        albumPenalty +
        vibeClashPenalty +
        recentPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestArtist = artist;
      }
    }

    if (!bestArtist) break;
    const group = remaining.get(bestArtist)!;
    output.push(group.shift()!);
  }

  return output;
}

export function scoreVibeSimilarity(seed: Track, candidate: Track): number {
  const seedProfile = buildVibeProfile(seed);
  const candProfile = buildVibeProfile(candidate);

  let weightedSum = 0;
  let totalWeight = 0;

  // 1. Mood compatibility (primary vibe anchor)
  if (seedProfile.moods.size > 0 && candProfile.moods.size > 0) {
    const moodScore = overlap(seedProfile.moods, candProfile.moods);
    const w = 0.34;
    weightedSum += moodScore * w;
    totalWeight += w;
  }

  // 2. Energy & Tempo / Rhythm compatibility
  const energySim = normalizedProximity(seedProfile.energy, candProfile.energy, 1);
  if (energySim !== undefined) {
    const w = 0.2;
    weightedSum += energySim * w;
    totalWeight += w;
  }

  const effectiveTempoDiff =
    seedProfile.tempo !== undefined && candProfile.tempo !== undefined
      ? Math.min(
          Math.abs(seedProfile.tempo - candProfile.tempo),
          Math.abs(seedProfile.tempo * 2 - candProfile.tempo) + 12,
          Math.abs(seedProfile.tempo - candProfile.tempo * 2) + 12
        )
      : undefined;
  const tempoSim =
    effectiveTempoDiff !== undefined
      ? Math.max(0, 1 - effectiveTempoDiff / 95)
      : undefined;
  if (tempoSim !== undefined) {
    const w = 0.14;
    weightedSum += tempoSim * w;
    totalWeight += w;
  }

  const seedValence = clamp01(seed.valence);
  const candValence = clamp01(candidate.valence);
  const valenceSim = normalizedProximity(seedValence, candValence, 1);
  if (valenceSim !== undefined) {
    const w = 0.12;
    weightedSum += valenceSim * w;
    totalWeight += w;
  }

  // 3. Genre / subgenre compatibility
  if (seedProfile.genres.size > 0 && candProfile.genres.size > 0) {
    const genreScore = overlap(seedProfile.genres, candProfile.genres);
    const w = 0.16;
    weightedSum += genreScore * w;
    totalWeight += w;
  }

  // 4. Audio characteristics (danceability, acousticness, instrumental/vocal feel)
  const danceSim = normalizedProximity(seedProfile.danceability, candProfile.danceability, 1);
  if (danceSim !== undefined) {
    const w = 0.08;
    weightedSum += danceSim * w;
    totalWeight += w;
  }

  const acousticSim = normalizedProximity(seedProfile.acousticness, candProfile.acousticness, 1);
  if (acousticSim !== undefined) {
    const w = 0.08;
    weightedSum += acousticSim * w;
    totalWeight += w;
  }

  const vocalMatchScore =
    seedProfile.isInstrumental === candProfile.isInstrumental ? 1 : 0.25;
  const vocalWeight = 0.06;
  weightedSum += vocalMatchScore * vocalWeight;
  totalWeight += vocalWeight;

  // Release era closeness when both years exist
  if (seed.releaseYear && candidate.releaseYear) {
    const yearSim = Math.max(0, 1 - Math.abs(seed.releaseYear - candidate.releaseYear) / 25);
    const w = 0.06;
    weightedSum += yearSim * w;
    totalWeight += w;
  }

  // Normalize strictly across available features (never treating missing features as zero)
  let similarity = totalWeight > 0 ? weightedSum / totalWeight : 0.45;

  // Mild bonus if same artist, but never required
  if (artistKey(seed) && artistKey(seed) === artistKey(candidate)) {
    similarity += 0.08;
  }

  // Cross-language vibe boost when moods match; soft adjustment only on hard mood clash
  if (
    seedProfile.language &&
    candProfile.language &&
    seedProfile.language === candProfile.language
  ) {
    similarity += 0.06;
  }

  // Penalize sharp energy/mood mismatches (e.g., sad/chill vs energetic/hip-hop/party)
  if (
    (seedProfile.isLowEnergyOrSad && candProfile.isHighEnergyOrAggressive) ||
    (seedProfile.isHighEnergyOrAggressive && candProfile.isLowEnergyOrSad)
  ) {
    similarity -= 0.45;
  }

  return Math.max(0, Math.min(1, similarity));
}

export function recommendCandidates(
  seed: Track,
  candidates: Track[],
  events: PlaybackEvent[],
  excludeTrackIds: string[] = [],
  limit = 15,
  now = Date.now(),
  historyTracks: Track[] = candidates
): Track[] {
  if (limit <= 0) return [];
  const excludedIds = new Set([seed.id, ...excludeTrackIds]);
  const excludedFingerprints = new Set<string>([trackContentFingerprint(seed)]);
  const historyById = new Map(historyTracks.map((track) => [track.id, track]));

  for (const id of excludeTrackIds) {
    const histTrack = historyById.get(id);
    if (histTrack) excludedFingerprints.add(trackContentFingerprint(histTrack));
  }

  const recentSkips = new Set(
    events
      .filter(
        (event) =>
          event.event_type === 'skip_early' && event.created_at >= now - 7 * 86400000
      )
      .map((event) => event.track_id)
  );

  const seenIds = new Set<string>();
  const seenFingerprints = new Set<string>();
  const filtered: Track[] = [];

  for (const track of candidates) {
    if (
      excludedIds.has(track.id) ||
      recentSkips.has(track.id) ||
      seenIds.has(track.id)
    ) {
      continue;
    }
    const fingerprint = trackContentFingerprint(track);
    if (
      excludedFingerprints.has(fingerprint) ||
      seenFingerprints.has(fingerprint)
    ) {
      continue;
    }
    seenIds.add(track.id);
    seenFingerprints.add(fingerprint);
    filtered.push(track);
  }
  if (filtered.length === 0) return [];

  const chronologicalEvents = [...events].sort(
    (a, b) => a.created_at - b.created_at
  );
  const likedTracks = new Set<string>();
  const completedTracks = new Set<string>();
  const localPlayCounts = new Map<string, number>();

  for (const event of chronologicalEvents) {
    const eventType = String(event.event_type);
    if (eventType === 'like') {
      likedTracks.add(event.track_id);
    } else if (eventType === 'unlike' || eventType === 'dislike') {
      likedTracks.delete(event.track_id);
    } else if (eventType === 'play_completed') {
      completedTracks.add(event.track_id);
    } else if (eventType === 'play_start') {
      localPlayCounts.set(
        event.track_id,
        (localPlayCounts.get(event.track_id) ?? 0) + 1
      );
    }
  }

  const skippedEvents = chronologicalEvents.filter(
    (event) => event.event_type === 'skip_early'
  );
  const playedArtists = new Set(
    chronologicalEvents
      .map((event) => historyById.get(event.track_id))
      .filter((track): track is Track => Boolean(track))
      .map(artistKey)
  );
  const artistAffinity = new Map<string, number>();
  const genreAffinity = new Map<string, number>();
  const artistSkipCounts = new Map<string, number>();
  const genreSkipCounts = new Map<string, number>();

  for (const event of skippedEvents) {
    const historicalTrack = historyById.get(event.track_id);
    if (!historicalTrack) continue;
    const artist = artistKey(historicalTrack);
    if (artist)
      artistSkipCounts.set(artist, (artistSkipCounts.get(artist) ?? 0) + 1);
    for (const genre of stringSet(historicalTrack, 'genres')) {
      genreSkipCounts.set(genre, (genreSkipCounts.get(genre) ?? 0) + 1);
    }
  }

  for (const trackId of likedTracks) {
    const historicalTrack = historyById.get(trackId);
    if (!historicalTrack) continue;
    const artist = artistKey(historicalTrack);
    if (artist)
      artistAffinity.set(artist, Math.max(artistAffinity.get(artist) ?? 0, 1));
    for (const genre of stringSet(historicalTrack, 'genres')) {
      genreAffinity.set(genre, Math.max(genreAffinity.get(genre) ?? 0, 1));
    }
  }

  for (const trackId of completedTracks) {
    const historicalTrack = historyById.get(trackId);
    if (!historicalTrack) continue;
    const artist = artistKey(historicalTrack);
    if (artist)
      artistAffinity.set(artist, Math.max(artistAffinity.get(artist) ?? 0, 0.6));
    for (const genre of stringSet(historicalTrack, 'genres')) {
      genreAffinity.set(genre, Math.max(genreAffinity.get(genre) ?? 0, 0.6));
    }
  }

  const scored = filtered.map((track) => {
    const artist = artistKey(track);
    const genres = stringSet(track, 'genres');
    // Vibe/musical similarity is the primary driver across all states
    const vibe = scoreVibeSimilarity(seed, track);
    const skipPenalty =
      Math.min(artistSkipCounts.get(artist) ?? 0, 3) * 0.14 +
      [...genres].reduce(
        (total, genre) =>
          total + Math.min(genreSkipCounts.get(genre) ?? 0, 3) * 0.08,
        0
      );
    const behavior = Math.max(
      0,
      Math.min(
        1,
        (likedTracks.has(track.id) ? 0.65 : 0) +
          (completedTracks.has(track.id) ? 0.45 : 0) +
          (artistAffinity.get(artist) ?? 0) * 0.25 +
          [...genres].reduce(
            (total, genre) => total + (genreAffinity.get(genre) ?? 0) * 0.15,
            0
          ) -
          skipPenalty
      )
    );
    const discoveryBonus =
      (!playedArtists.has(artist) ? 0.25 : 0) +
      Math.min(
        Math.log1p(
          Math.max(0, track.playCount ?? 0) + (localPlayCounts.get(track.id) ?? 0)
        ) / 14,
        0.1
      );

    const coldStart = chronologicalEvents.length < 5;
    const score = coldStart
      ? vibe * 0.88 + discoveryBonus * 0.12
      : vibe * 0.68 + behavior * 0.22 + discoveryBonus * 0.1;

    return { track, score, vibe };
  });

  scored.sort((a, b) => b.score - a.score || b.vibe - a.vibe);

  const resultLength = Math.min(limit, filtered.length);
  const selected: Track[] = [];
  const selectedIds = new Set<string>();
  const artistPickCounts = new Map<string, number>();
  const uniqueArtistCount = new Set(filtered.map(artistKey)).size;

  // Encourage cross-artist discovery while keeping strong vibe matches at the top
  const maxPerArtist =
    uniqueArtistCount >= 5
      ? Math.max(2, Math.ceil(resultLength / 4))
      : uniqueArtistCount >= 3
        ? 2
        : resultLength;

  for (let index = 0; index < resultLength; index++) {
    const lastTrack = selected[selected.length - 1];
    const lastArtist = lastTrack ? artistKey(lastTrack) : '';

    const pick =
      scored.find(
        ({ track }) =>
          !selectedIds.has(track.id) &&
          (!lastArtist || artistKey(track) !== lastArtist) &&
          (artistPickCounts.get(artistKey(track)) ?? 0) < maxPerArtist
      ) ??
      scored.find(
        ({ track }) =>
          !selectedIds.has(track.id) &&
          (!lastArtist || artistKey(track) !== lastArtist)
      ) ??
      scored.find(({ track }) => !selectedIds.has(track.id));

    if (!pick) break;
    selected.push(pick.track);
    selectedIds.add(pick.track.id);
    const pickedArtist = artistKey(pick.track);
    artistPickCounts.set(
      pickedArtist,
      (artistPickCounts.get(pickedArtist) ?? 0) + 1
    );
  }

  return selected;
}

export function buildSpotifyShuffleQueue(
  options: BuildSpotifyShuffleQueueOptions
): Track[] {
  const {
    currentTrack,
    tracks,
    recentHistory = [],
    events = [],
    onlineRecommendations = [],
    limit = 60,
    random = Math.random,
    now = Date.now(),
    historyTracks,
  } = options;

  const combinedHistoryCatalog = historyTracks ?? [...tracks, ...onlineRecommendations];
  const seed =
    currentTrack ??
    tracks.find((t) => recentHistory.includes(t.id)) ??
    tracks[0] ??
    onlineRecommendations[0];

  const baseShuffled = smartShuffle(
    tracks.filter((t) => !currentTrack || t.id !== currentTrack.id),
    recentHistory,
    random,
    currentTrack
  );

  const recs = seed
    ? recommendCandidates(
        seed,
        [...onlineRecommendations, ...baseShuffled],
        events,
        [
          ...(currentTrack ? [currentTrack.id] : []),
          ...recentHistory,
        ],
        Math.max(12, Math.ceil(limit * 0.55)),
        now,
        combinedHistoryCatalog
      )
    : [];

  const merged: Track[] = [];
  const seenIds = new Set<string>(currentTrack ? [currentTrack.id] : []);
  const seenFingerprints = new Set<string>(
    currentTrack ? [trackContentFingerprint(currentTrack)] : []
  );

  const pushUnique = (track: Track | undefined) => {
    if (!track || merged.length >= limit) return;
    if (seenIds.has(track.id)) return;
    const fp = trackContentFingerprint(track);
    if (seenFingerprints.has(fp)) return;

    seenIds.add(track.id);
    seenFingerprints.add(fp);
    merged.push(track);
  };

  let recCursor = 0;
  let baseCursor = 0;
  while (
    merged.length < limit &&
    (recCursor < recs.length || baseCursor < baseShuffled.length)
  ) {
    if (recCursor < recs.length && (merged.length + 1) % 2 === 0) {
      const candidate = recs[recCursor++];
      const prev = merged[merged.length - 1] ?? currentTrack;
      if (prev && artistKey(prev) === artistKey(candidate)) {
        const altIdx = recs.slice(recCursor).findIndex(
          (r) => artistKey(r) !== artistKey(prev)
        );
        if (altIdx !== -1) {
          const [alt] = recs.splice(recCursor + altIdx, 1);
          pushUnique(alt);
          continue;
        }
      }
      pushUnique(candidate);
      continue;
    }

    if (baseCursor < baseShuffled.length) {
      const candidate = baseShuffled[baseCursor++];
      const prev = merged[merged.length - 1] ?? currentTrack;
      if (prev && artistKey(prev) === artistKey(candidate) && baseCursor < baseShuffled.length) {
        const swapIdx = baseShuffled.slice(baseCursor).findIndex(
          (c) => artistKey(c) !== artistKey(prev)
        );
        if (swapIdx !== -1) {
          const nextNonSame = baseShuffled.splice(baseCursor + swapIdx, 1)[0];
          baseShuffled.splice(baseCursor - 1, 0, nextNonSame);
          pushUnique(baseShuffled[baseCursor - 1]);
          continue;
        }
      }
      pushUnique(candidate);
    } else if (recCursor < recs.length) {
      pushUnique(recs[recCursor++]);
    } else {
      break;
    }
  }

  return merged;
}
