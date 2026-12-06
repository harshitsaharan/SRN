import type { FlowTrackStats, Track } from '../types/music';

export interface ArtistIdentityProfile {
  displayName: string;
  primaryKey: string;
  primaryLanguage: string;
  styleTokens: Map<string, number>;
  collaborators: [string, number][];
  sampleTracks: Track[];
}

export interface UniversalRankingContext {
  anchorTrack?: Track | null;
  currentTrack?: Track | null;
  candidatePool: readonly Track[];
  historyTracks?: readonly Track[];
  recentIds?: readonly string[];
  favoriteIds?: readonly string[];
  bannedIds?: readonly string[];
  flowStats?: Record<string, FlowTrackStats>;
  sessionPlayedIds?: ReadonlySet<string>;
  sessionPlayedTitles?: ReadonlySet<string>;
  sessionPlayedArtists?: ReadonlySet<string>;
  failedStreamIds?: ReadonlySet<string>;
  preferDiscovery?: boolean;
  strictRelevance?: boolean;
  limit?: number;
}

export type VibeBucket =
  | 'romantic'
  | 'sad'
  | 'chill_lofi'
  | 'party_hype'
  | 'hiphop_urban'
  | 'devotional_sufi'
  | 'melodic_general';

export interface VibeWeights {
  mood: number;
  genre: number;
  energy: number;
  tempo: number;
  danceability: number;
  acousticness: number;
  vocalTexture: number;
}

export const DEFAULT_VIBE_WEIGHTS: Readonly<VibeWeights> = {
  mood: 0.28,
  genre: 0.14,
  energy: 0.2,
  tempo: 0.14,
  danceability: 0.08,
  acousticness: 0.1,
  vocalTexture: 0.06,
};

const AI_AND_FAKE_PATTERNS: RegExp[] = [
  /\b(ai\s*(song|songs|music|cover|covers|version|remix|generated|voice|clone|cloning|track|tracks|vocal|vocals|rap|beat|beats)|made\s*with\s*ai|by\s*ai|using\s*ai)\b/i,
  /\b(suno(\s*ai)?|udio(\s*ai)?|elevenlabs|rvc|jukebox\s*ai|mubert|soundraw|boomy)\b/i,
  /\b(type\s*beat|free\s*beat|free\s*for\s*profit|karaoke|instrumental\s*cover|tribute\s*to)\b/i,
  /\b(compilation|megamix|nonstop|non-stop|best\s*of|top\s*100|top\s*50|1\s*hour|2\s*hour|3\s*hour|hour\s*loop)\b/i,
  /\b(slowed\s*\+\s*reverb|sped\s*up|8d\s*audio|nightcore)\b/i,
  /\b(sonubanga|your\s*fake\s*friends|global\s*music\s*catalog)\b/i,
];

const AI_ARTIST_NAME_PATTERNS: RegExp[] = [
  /\b(ai\s+music|ai\s+songs|ai\s+covers|ai\s+artist|ai\s+singer|ai\s+records|ai\s+lab|suno\s+ai)\b/i,
  /^ai\s+[-–—:|]/i,
  /[-–—:|]\s*ai$/i,
];

const STYLE_KEYWORDS: readonly string[] = [
  'gangsta',
  'west coast',
  'east coast',
  'hip hop',
  'hip-hop',
  'rap',
  'trap',
  'drill',
  'r&b',
  'rnb',
  'soul',
  'pop',
  'rock',
  'indie',
  'lo-fi',
  'lofi',
  'phonk',
  'edm',
  'house',
  'techno',
  'punjabi',
  'bhangra',
  'bollywood',
  'hindi',
  'acoustic',
  'classical',
  'jazz',
  'ghazal',
  'sufi',
  'emo rap',
  'cloud rap',
  'ballad',
  'romantic',
  'sad',
  'chill',
  'party',
  'dance',
];

const SAD_EMOTIONAL_RX =
  /\b(sad|cry|crying|tears|broken|heartbreak|alone|lonely|pain|hurt|miss you|missing|goodbye|farewell|bewafa|dard|judai|tanha|gam|roona|sorry|bleed|empty|emotional|heartbroken|melancholy)\b/i;

const ROMANTIC_RX =
  /\b(love|pyar|ishq|dil|jaan|mahiya|sajna|sanam|mercy|adore|romantic|crush|heart|forever|closer|falling|tum hi ho|kesariya|raabta|tujhe|mohabbat)\b/i;

const CHILL_LOFI_RX =
  /\b(lo-?fi|lofi|chill|mellow|relax|calm|sleep|ambient|acoustic|soft|late night|midnight|rain|coffee|study|dream|peace|tranquil|unplugged|slow)\b/i;

const HIPHOP_URBAN_RX =
  /\b(hip[\s-]?hop|rap|trap|drill|gangsta|bars|flow|cypher|hood|street|grind|hustle|flex|west coast|east coast|boom bap)\b/i;

const PARTY_HYPE_RX =
  /\b(party|club|dance|banger|hype|turn up|lit|anthem|bhangra|dj|bass drop|upbeat|festival|rave|energetic|workout|gym)\b/i;

const DEVOTIONAL_SUFI_RX =
  /\b(sufi|qawwali|bhajan|aarti|shabad|kirtan|waheguru|mahadev|shiv|krishna|ram|allah|dargah|ghazal|devotional)\b/i;

const INSTRUMENTAL_VOCAL_RX =
  /\b(instrumental|beats?|lofi|lo-?fi|ambient|acoustic|unplugged|karaoke)\b/i;

export interface TrackAudioSignalMeta {
  moodText: string;
  genres: Set<string>;
  energyValue: number | null;
  bpmValue: number | null;
  danceabilityValue: number | null;
  acousticnessValue: number | null;
  instrumentalnessValue: number | null;
  valenceValue: number | null;
  speechinessValue: number | null;
  languageHint: string;
  isInstrumentalHint: boolean | null;
}

function clampUnit(val: unknown): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  if (val > 1) return Math.max(0, Math.min(1, val / 100));
  return Math.max(0, Math.min(1, val));
}

export function readOptionalTrackMeta(track: Track): TrackAudioSignalMeta {
  const rec = track as unknown as Record<string, unknown>;
  const moodParts: string[] = [];
  for (const key of ['mood', 'vibe', 'emotion', 'tone', 'style', 'subgenre', 'instrumentation']) {
    const val = rec[key];
    if (typeof val === 'string' && val.trim()) {
      moodParts.push(val.trim());
    }
  }
  if (Array.isArray(track.moodTags)) {
    for (const tag of track.moodTags) {
      if (typeof tag === 'string' && tag.trim()) moodParts.push(tag.trim());
    }
  }

  const genreSet = new Set<string>();
  const rawGenres = [
    ...(Array.isArray(track.genres) ? track.genres : []),
    typeof track.genre === 'string' ? track.genre : '',
    typeof rec.subgenre === 'string' ? rec.subgenre : '',
  ];
  for (const g of rawGenres) {
    const clean = g.trim().toLowerCase();
    if (
      clean &&
      !['online stream', 'worldwide', 'global stream', 'album', 'unknown'].includes(clean)
    ) {
      genreSet.add(clean);
    }
  }

  const energyValue = clampUnit(rec.energy ?? rec.energyLevel);
  const danceabilityValue = clampUnit(rec.danceability);
  const acousticnessValue = clampUnit(rec.acousticness ?? rec.acoustic);
  const instrumentalnessValue = clampUnit(rec.instrumentalness);
  const valenceValue = clampUnit(rec.valence);
  const speechinessValue = clampUnit(rec.speechiness);

  const bpmRaw = rec.bpm ?? rec.tempo;
  const bpmValue =
    typeof bpmRaw === 'number' && Number.isFinite(bpmRaw) && bpmRaw > 30 && bpmRaw < 260
      ? bpmRaw
      : null;

  const langRaw = rec.language ?? rec.lang;
  const languageHint = typeof langRaw === 'string' ? langRaw.trim() : '';

  const textForVocal = `${track.title ?? ''} ${track.genre ?? ''} ${moodParts.join(' ')}`;
  const isInstrumentalHint =
    instrumentalnessValue !== null
      ? instrumentalnessValue >= 0.55
      : INSTRUMENTAL_VOCAL_RX.test(textForVocal)
      ? true
      : null;

  return {
    moodText: moodParts.join(' '),
    genres: genreSet,
    energyValue,
    bpmValue,
    danceabilityValue,
    acousticnessValue,
    instrumentalnessValue,
    valenceValue,
    speechinessValue,
    languageHint,
    isInstrumentalHint,
  };
}

export function inferTrackVibe(track?: Track | null): VibeBucket {
  if (!track) return 'melodic_general';
  const meta = readOptionalTrackMeta(track);
  const genreText = Array.from(meta.genres).join(' ');
  const text = `${track.title ?? ''} ${track.artist ?? ''} ${track.album ?? ''} ${
    track.genre ?? ''
  } ${genreText} ${meta.moodText}`;

  if (DEVOTIONAL_SUFI_RX.test(text)) return 'devotional_sufi';
  if (SAD_EMOTIONAL_RX.test(text)) return 'sad';
  if (ROMANTIC_RX.test(text)) return 'romantic';
  if (CHILL_LOFI_RX.test(text)) return 'chill_lofi';
  if (HIPHOP_URBAN_RX.test(text)) return 'hiphop_urban';
  if (PARTY_HYPE_RX.test(text)) return 'party_hype';

  // Use real audio features when available (accurate even if track title has no mood keywords)
  if (meta.speechinessValue !== null && meta.speechinessValue >= 0.18) {
    return 'hiphop_urban';
  }
  if (meta.acousticnessValue !== null) {
    if (
      meta.acousticnessValue >= 0.45 &&
      (meta.danceabilityValue === null || meta.danceabilityValue <= 0.52)
    ) {
      if (meta.valenceValue !== null && meta.valenceValue <= 0.34) return 'sad';
      return 'romantic';
    }
  }
  if (meta.valenceValue !== null && meta.energyValue !== null) {
    if (meta.valenceValue <= 0.36 && meta.energyValue <= 0.58) return 'sad';
    if (
      meta.energyValue >= 0.68 &&
      (meta.danceabilityValue === null || meta.danceabilityValue >= 0.56) &&
      (meta.acousticnessValue === null || meta.acousticnessValue < 0.45)
    ) {
      return 'party_hype';
    }
    if (meta.energyValue <= 0.44) return 'chill_lofi';
  }
  if (meta.energyValue !== null) {
    if (
      meta.energyValue >= 0.72 &&
      (meta.danceabilityValue === null || meta.danceabilityValue >= 0.55) &&
      (meta.acousticnessValue === null || meta.acousticnessValue < 0.45)
    ) {
      return 'party_hype';
    }
    if (meta.energyValue <= 0.38) return 'chill_lofi';
  }
  if (meta.bpmValue !== null) {
    if (meta.bpmValue >= 126 && (meta.danceabilityValue ?? 0.5) >= 0.58) return 'party_hype';
    if (meta.bpmValue <= 82) return 'chill_lofi';
  }

  return 'melodic_general';
}

export function getVibeCompatibilityScore(sourceVibe: VibeBucket, candidateVibe: VibeBucket): number {
  if (sourceVibe === candidateVibe) return 32;

  const compatiblePairs: Record<VibeBucket, readonly VibeBucket[]> = {
    sad: ['chill_lofi', 'romantic', 'devotional_sufi', 'melodic_general'],
    romantic: ['chill_lofi', 'sad', 'melodic_general', 'devotional_sufi'],
    chill_lofi: ['sad', 'romantic', 'melodic_general', 'devotional_sufi'],
    hiphop_urban: ['party_hype', 'melodic_general'],
    party_hype: ['hiphop_urban', 'melodic_general'],
    devotional_sufi: ['sad', 'chill_lofi', 'romantic', 'melodic_general'],
    melodic_general: ['romantic', 'chill_lofi', 'sad', 'party_hype', 'hiphop_urban'],
  };

  const secondary = compatiblePairs[sourceVibe] ?? [];
  const idx = secondary.indexOf(candidateVibe);
  if (idx === 0) return 16;
  if (idx === 1) return 12;
  if (idx === 2) return 8;
  if (idx === 3) return 4;
  return -24;
}

function isClashingVibePair(a: VibeBucket, b: VibeBucket): boolean {
  const calmSet = new Set<VibeBucket>(['sad', 'chill_lofi', 'romantic']);
  const hypeSet = new Set<VibeBucket>(['party_hype', 'hiphop_urban']);
  return (calmSet.has(a) && hypeSet.has(b)) || (hypeSet.has(a) && calmSet.has(b));
}

function setJaccardOverlap(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const item of left) {
    if (right.has(item)) shared++;
  }
  const union = new Set([...left, ...right]).size;
  return union > 0 ? shared / union : 0;
}

function extractMoodTagSet(track: Track): Set<string> {
  const tags = new Set<string>();
  const bucket = inferTrackVibe(track);
  tags.add(bucket);
  if (bucket === 'sad') tags.add('emotional');
  if (bucket === 'chill_lofi') tags.add('mellow');
  if (bucket === 'hiphop_urban') tags.add('rhythmic');
  if (bucket === 'party_hype') tags.add('energetic');

  const meta = readOptionalTrackMeta(track);
  for (const token of meta.moodText.toLowerCase().split(/[\s,;/|]+/)) {
    const clean = token.trim();
    if (clean.length >= 3) tags.add(clean);
  }
  return tags;
}

/**
 * Computes a normalized [0, 1] musical & vibe similarity score strictly across
 * available metadata and audio features. Missing features are omitted from the
 * denominator rather than treated as zero or fabricated.
 */
function isAudioFeatureClash(seedMeta: TrackAudioSignalMeta, candMeta: TrackAudioSignalMeta): boolean {
  if (seedMeta.energyValue !== null && candMeta.energyValue !== null) {
    if (Math.abs(seedMeta.energyValue - candMeta.energyValue) >= 0.38) return true;
  }
  if (seedMeta.valenceValue !== null && candMeta.valenceValue !== null) {
    if (seedMeta.valenceValue <= 0.34 && candMeta.valenceValue >= 0.74) return true;
    if (seedMeta.valenceValue >= 0.74 && candMeta.valenceValue <= 0.3) return true;
  }
  if (
    seedMeta.acousticnessValue !== null &&
    candMeta.acousticnessValue !== null &&
    seedMeta.danceabilityValue !== null &&
    candMeta.danceabilityValue !== null
  ) {
    const seedAcousticCalm = seedMeta.acousticnessValue >= 0.45 && seedMeta.danceabilityValue <= 0.5;
    const candClubBanger = candMeta.acousticnessValue <= 0.25 && candMeta.danceabilityValue >= 0.7;
    const candAcousticCalm = candMeta.acousticnessValue >= 0.45 && candMeta.danceabilityValue <= 0.5;
    const seedClubBanger = seedMeta.acousticnessValue <= 0.25 && seedMeta.danceabilityValue >= 0.7;
    if ((seedAcousticCalm && candClubBanger) || (seedClubBanger && candAcousticCalm)) return true;
  }
  return false;
}

export function computeVibeSimilarityScore(
  seed: Track,
  candidate: Track,
  weights: Readonly<VibeWeights> = DEFAULT_VIBE_WEIGHTS
): number {
  const seedMeta = readOptionalTrackMeta(seed);
  const candMeta = readOptionalTrackMeta(candidate);
  const seedVibe = inferTrackVibe(seed);
  const candVibe = inferTrackVibe(candidate);

  let weightedScore = 0;
  let weightSum = 0;

  // 1. Mood, emotional bucket & valence compatibility (missing valence omitted rather than zero-treated)
  const seedMoods = extractMoodTagSet(seed);
  const candMoods = extractMoodTagSet(candidate);
  if (seedMoods.size > 0 && candMoods.size > 0) {
    const bucketCompat = getVibeCompatibilityScore(seedVibe, candVibe);
    const normalizedBucket = Math.max(0, Math.min(1, (bucketCompat + 24) / 56));
    const tagOverlap = setJaccardOverlap(seedMoods, candMoods);
    let moodSim = normalizedBucket * 0.7 + tagOverlap * 0.3;
    if (seedMeta.valenceValue !== null && candMeta.valenceValue !== null) {
      const valenceSim = Math.max(0, 1 - Math.abs(seedMeta.valenceValue - candMeta.valenceValue));
      moodSim = moodSim * 0.55 + valenceSim * 0.45;
    }
    weightedScore += moodSim * weights.mood;
    weightSum += weights.mood;
  }

  // 2. Genre / subgenre compatibility
  if (seedMeta.genres.size > 0 && candMeta.genres.size > 0) {
    const genreSim = setJaccardOverlap(seedMeta.genres, candMeta.genres);
    weightedScore += genreSim * weights.genre;
    weightSum += weights.genre;
  }

  // 3. Energy level similarity (only when both have real energy values)
  if (seedMeta.energyValue !== null && candMeta.energyValue !== null) {
    const energySim = Math.max(0, 1 - Math.abs(seedMeta.energyValue - candMeta.energyValue));
    weightedScore += energySim * weights.energy;
    weightSum += weights.energy;
  }

  // 4. Tempo / BPM similarity (accounts for half-time & double-time groove equivalence)
  if (seedMeta.bpmValue !== null && candMeta.bpmValue !== null) {
    const directDiff = Math.abs(seedMeta.bpmValue - candMeta.bpmValue);
    const halfDoubleDiff = Math.min(
      directDiff,
      Math.abs(seedMeta.bpmValue * 2 - candMeta.bpmValue),
      Math.abs(seedMeta.bpmValue - candMeta.bpmValue * 2)
    );
    const effectiveDiff = directDiff * 0.4 + halfDoubleDiff * 0.6;
    const tempoSim = Math.max(0, 1 - effectiveDiff / 95);
    weightedScore += tempoSim * weights.tempo;
    weightSum += weights.tempo;
  }

  // 5. Danceability similarity
  if (seedMeta.danceabilityValue !== null && candMeta.danceabilityValue !== null) {
    const danceSim = Math.max(
      0,
      1 - Math.abs(seedMeta.danceabilityValue - candMeta.danceabilityValue)
    );
    weightedScore += danceSim * weights.danceability;
    weightSum += weights.danceability;
  }

  // 6. Acousticness similarity
  if (seedMeta.acousticnessValue !== null && candMeta.acousticnessValue !== null) {
    const acousticSim = Math.max(
      0,
      1 - Math.abs(seedMeta.acousticnessValue - candMeta.acousticnessValue)
    );
    weightedScore += acousticSim * weights.acousticness;
    weightSum += weights.acousticness;
  }

  // 7. Vocal & speechiness style alignment
  if (seedMeta.speechinessValue !== null && candMeta.speechinessValue !== null) {
    const speechSim = Math.max(
      0,
      1 - Math.abs(seedMeta.speechinessValue - candMeta.speechinessValue) * 2
    );
    const vocalMatch =
      seedMeta.isInstrumentalHint !== null && candMeta.isInstrumentalHint !== null
        ? seedMeta.isInstrumentalHint === candMeta.isInstrumentalHint
          ? 1
          : 0.2
        : speechSim;
    weightedScore += (speechSim * 0.6 + vocalMatch * 0.4) * weights.vocalTexture;
    weightSum += weights.vocalTexture;
  } else if (seedMeta.isInstrumentalHint !== null && candMeta.isInstrumentalHint !== null) {
    const vocalSim = seedMeta.isInstrumentalHint === candMeta.isInstrumentalHint ? 1 : 0.25;
    weightedScore += vocalSim * weights.vocalTexture;
    weightSum += weights.vocalTexture;
  }

  let similarity = weightSum > 0 ? weightedScore / weightSum : 0.45;

  if (isClashingVibePair(seedVibe, candVibe) || isAudioFeatureClash(seedMeta, candMeta)) {
    similarity -= 0.42;
  }

  return Math.max(0, Math.min(1, similarity));
}

export function normalizeArtistKey(artist?: string): string {
  const safe = typeof artist === 'string' ? artist : '';
  return safe
    .toLowerCase()
    .replace(/\b(feat\.?|ft\.?|featuring|with|x|vs\.?|and|&)\b.*$/i, '')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeSongTitleKey(title?: string): string {
  const safe = typeof title === 'string' ? title : '';
  return safe
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]|\{.*?\}/g, ' ')
    .replace(
      /\b(official\s*(music\s*)?(video|audio|lyric\s*video)|hd|4k|hq|explicit|clean|remix|live|ai)\b/gi,
      ' '
    )
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function inferLanguageCode(text?: string): string {
  const safe = typeof text === 'string' ? text : '';
  if (!safe.trim()) return 'unknown';

  if (/[\u0900-\u097F]/.test(safe)) return 'hi';
  if (/[\u0A00-\u0A7F]/.test(safe)) return 'pa';
  if (/[\u0600-\u06FF]/.test(safe)) return 'ur';
  if (/[\u4E00-\u9FFF]/.test(safe)) return 'zh';
  if (/[\u3040-\u30FF]/.test(safe)) return 'ja';
  if (/[\uAC00-\uD7AF]/.test(safe)) return 'ko';

  const lower = safe.toLowerCase();
  if (/\b(bhangra|punjabi|waheguru|shabad|jatt|gabru)\b/.test(lower)) {
    return 'pa';
  }
  if (/\b(bollywood|hindi|bhajan|aarti)\b/.test(lower)) {
    return 'hi';
  }
  return 'en';
}

function getTrackLanguage(track: Track): string {
  const meta = readOptionalTrackMeta(track);
  if (meta.languageHint) {
    return inferLanguageCode(meta.languageHint);
  }
  return inferLanguageCode(
    `${track.title ?? ''} ${track.artist ?? ''} ${track.album ?? ''} ${track.genre ?? ''}`
  );
}

export function isAiOrJunkTrack(track?: Track | null): boolean {
  if (!track) return true;
  const title = typeof track.title === 'string' ? track.title.trim() : '';
  const artist = typeof track.artist === 'string' ? track.artist.trim() : '';
  const album = typeof track.album === 'string' ? track.album.trim() : '';
  const genre = typeof track.genre === 'string' ? track.genre.trim() : '';

  if (!title || !artist) return true;
  if (/^(unknown\s*artist|untitled\s*track|various\s*artists)$/i.test(artist)) {
    return true;
  }
  if (AI_ARTIST_NAME_PATTERNS.some((rx) => rx.test(artist))) {
    return true;
  }

  const combined = `${title} ${artist} ${album} ${genre}`;
  if (AI_AND_FAKE_PATTERNS.some((rx) => rx.test(combined))) {
    return true;
  }

  return false;
}

export function isGenericJunkTrack(track?: Track | null): boolean {
  return isAiOrJunkTrack(track);
}

export function isOriginalSeedArtistTrack(
  anchorTrack: Track | null | undefined,
  candidateTrack: Track | null | undefined
): boolean {
  if (!candidateTrack || isAiOrJunkTrack(candidateTrack)) return false;
  if (!anchorTrack || isAiOrJunkTrack(anchorTrack)) return true;

  const anchorKey = normalizeArtistKey(anchorTrack.artist ?? '');
  const candKey = normalizeArtistKey(candidateTrack.artist ?? '');
  if (!anchorKey || !candKey) return false;

  return anchorKey === candKey;
}

function extractTrackStyleTokens(track: Track): string[] {
  const meta = readOptionalTrackMeta(track);
  const text = `${track.genre ?? ''} ${track.title ?? ''} ${track.artist ?? ''} ${
    track.album ?? ''
  } ${meta.moodText}`.toLowerCase();
  const tokens: string[] = [];
  for (const kw of STYLE_KEYWORDS) {
    if (text.includes(kw)) {
      tokens.push(kw);
    }
  }
  return tokens;
}

function extractFeaturedCollaborators(rawArtist: string, primaryKey: string): string[] {
  if (!rawArtist) return [];
  const parts = rawArtist
    .split(/\b(?:feat\.?|ft\.?|featuring|with|x|vs\.?|and|&)\b|[,/]/i)
    .map((p) => p.trim())
    .filter(Boolean);

  const collabKeys: string[] = [];
  for (const part of parts) {
    const key = normalizeArtistKey(part);
    if (key && key !== primaryKey && !collabKeys.includes(key)) {
      collabKeys.push(key);
    }
  }
  return collabKeys;
}

export function buildArtistIdentityProfile(
  seedTrack: Track | null | undefined,
  historyTracks: readonly Track[] = []
): [ArtistIdentityProfile, [string, number][]] {
  const safeSeed = seedTrack ?? null;
  const firstHistory = historyTracks.length > 0 ? historyTracks[0] ?? null : null;
  const primarySource = safeSeed ?? firstHistory;

  const rawArtist =
    (primarySource && typeof primarySource.artist === 'string' ? primarySource.artist : '') ||
    'Unknown Artist';
  const displayName = rawArtist.trim() || 'Unknown Artist';
  const primaryKey = normalizeArtistKey(displayName);

  const matchingTracks = historyTracks.filter((item) => {
    if (!item || isAiOrJunkTrack(item)) return false;
    const itemKey = normalizeArtistKey(item.artist ?? '');
    return Boolean(primaryKey && itemKey && itemKey === primaryKey);
  });

  const sampleTracks: Track[] = [];
  if (safeSeed && !isAiOrJunkTrack(safeSeed)) {
    sampleTracks.push(safeSeed);
  }
  for (const item of matchingTracks) {
    if (!sampleTracks.some((existing) => existing.id === item.id)) {
      sampleTracks.push(item);
    }
    if (sampleTracks.length >= 8) break;
  }

  const styleTokens = new Map<string, number>();
  const collabCounts = new Map<string, number>();

  for (const item of sampleTracks) {
    for (const tok of extractTrackStyleTokens(item)) {
      styleTokens.set(tok, (styleTokens.get(tok) ?? 0) + 1);
    }
    for (const collab of extractFeaturedCollaborators(item.artist ?? '', primaryKey)) {
      collabCounts.set(collab, (collabCounts.get(collab) ?? 0) + 1);
    }
  }

  const sortedCollaborators: [string, number][] = Array.from(collabCounts.entries()).sort(
    (a: [string, number], b: [string, number]) => b[1] - a[1]
  );

  const languageSample = [
    safeSeed?.title ?? '',
    safeSeed?.artist ?? '',
    safeSeed?.album ?? '',
    ...matchingTracks.slice(0, 4).map((t) => `${t.title ?? ''} ${t.artist ?? ''}`),
  ]
    .filter((part) => part.trim().length > 0)
    .join(' ');

  const primaryLanguage = inferLanguageCode(languageSample);

  const profile: ArtistIdentityProfile = {
    displayName,
    primaryKey,
    primaryLanguage,
    styleTokens,
    collaborators: sortedCollaborators,
    sampleTracks,
  };

  return [profile, sortedCollaborators];
}

export function isMusicallyCoherent(
  anchorTrack: Track | null | undefined,
  candidateTrack: Track | null | undefined,
  strictRelevance = false
): boolean {
  if (!candidateTrack || isAiOrJunkTrack(candidateTrack)) return false;
  if (!anchorTrack || isAiOrJunkTrack(anchorTrack)) return true;

  const anchorVibe = inferTrackVibe(anchorTrack);
  const candVibe = inferTrackVibe(candidateTrack);
  if (
    isClashingVibePair(anchorVibe, candVibe) ||
    isAudioFeatureClash(readOptionalTrackMeta(anchorTrack), readOptionalTrackMeta(candidateTrack))
  ) {
    return false;
  }

  const vibeScore = getVibeCompatibilityScore(anchorVibe, candVibe);
  if (vibeScore >= 8) {
    return true;
  }

  const similarity = computeVibeSimilarityScore(anchorTrack, candidateTrack);
  if (similarity >= (strictRelevance ? 0.55 : 0.42)) {
    return true;
  }

  const anchorTokens = new Set(extractTrackStyleTokens(anchorTrack));
  const candTokens = extractTrackStyleTokens(candidateTrack);
  if (candTokens.some((tok) => anchorTokens.has(tok))) {
    return !strictRelevance;
  }

  return !strictRelevance;
}

export function scoreUniversalCandidate(
  candidate: Track,
  ctx: UniversalRankingContext
): number {
  if (!candidate || isAiOrJunkTrack(candidate)) return -9999;
  if (ctx.failedStreamIds?.has(candidate.id)) return -9999;
  if (ctx.bannedIds?.includes(candidate.id)) return -9999;

  let score = 40;
  const seed = ctx.currentTrack ?? ctx.anchorTrack ?? null;
  const candTitleKey = normalizeSongTitleKey(candidate.title ?? '');
  const candArtistKey = normalizeArtistKey(candidate.artist ?? '');

  if (seed) {
    const similarity = computeVibeSimilarityScore(seed, candidate);
    // Primary driver: musical, audio-feature & vibe similarity (0..1 -> 0..85 pts)
    score += similarity * 85;

    const seedMeta = readOptionalTrackMeta(seed);
    const candMeta = readOptionalTrackMeta(candidate);
    const seedVibe = inferTrackVibe(seed);
    const candVibe = inferTrackVibe(candidate);
    const clashes = isClashingVibePair(seedVibe, candVibe) || isAudioFeatureClash(seedMeta, candMeta);
    if (clashes) {
      score -= strictPenalty(ctx.strictRelevance);
    }

    // Minimal artist affinity so other artists with closer sound/vibe win cleanly
    const seedArtistKey = normalizeArtistKey(seed.artist ?? '');
    if (seedArtistKey && candArtistKey === seedArtistKey) {
      score += ctx.preferDiscovery ? 2 : 5;
    }

    // Gentle language continuity when compatible; reward strong cross-language vibe matches
    const seedLang = getTrackLanguage(seed);
    const candLang = getTrackLanguage(candidate);
    if (!clashes && seedLang !== 'unknown' && candLang !== 'unknown') {
      if (seedLang === candLang) {
        score += 6;
      } else if (similarity >= 0.62) {
        score += 4;
      }
    }

    if (ctx.strictRelevance && !isMusicallyCoherent(seed, candidate, true)) {
      score -= 25;
    }
  }

  if (ctx.favoriteIds?.includes(candidate.id)) {
    score += 12;
  }

  const stats = ctx.flowStats?.[candidate.id];
  if (stats) {
    score += Math.min(18, (stats.plays ?? 0) * 2.5);
    score -= Math.min(45, (stats.skips ?? 0) * 14);
  }

  const recentIndex = ctx.recentIds ? ctx.recentIds.indexOf(candidate.id) : -1;
  if (recentIndex >= 0) {
    score -= Math.max(10, 26 - recentIndex * 2);
  }

  if (ctx.sessionPlayedIds?.has(candidate.id)) {
    score -= 70;
  }
  if (candTitleKey && ctx.sessionPlayedTitles?.has(candTitleKey)) {
    score -= 60;
  }
  if (candArtistKey && ctx.sessionPlayedArtists?.has(candArtistKey)) {
    score -= ctx.preferDiscovery ? 10 : 5;
  }

  if (candidate.audioUrl?.startsWith('http') || candidate.ytVideoId) {
    score += 5;
  }

  return score;
}

function strictPenalty(strictRelevance?: boolean): number {
  return strictRelevance ? 45 : 28;
}

export function rankUniversalRecommendations(ctx: UniversalRankingContext): Track[] {
  const limit = ctx.limit ?? 12;
  const seed = ctx.currentTrack ?? ctx.anchorTrack ?? null;
  const seedTitleKey = seed ? normalizeSongTitleKey(seed.title ?? '') : '';
  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();
  const primaryPool: Track[] = [];
  const fallbackPool: Track[] = [];
  const repeatPool: Track[] = [];

  for (const item of ctx.candidatePool) {
    if (!item || !item.id || isAiOrJunkTrack(item)) continue;
    if (seed && item.id === seed.id) continue;
    if (ctx.failedStreamIds?.has(item.id) || ctx.bannedIds?.includes(item.id)) continue;
    if (seenIds.has(item.id)) continue;

    const titleKey = normalizeSongTitleKey(item.title ?? '');
    if (seedTitleKey && titleKey && titleKey === seedTitleKey) continue;
    if (titleKey && seenTitles.has(titleKey)) continue;

    seenIds.add(item.id);
    if (titleKey) seenTitles.add(titleKey);

    const alreadyPlayed =
      Boolean(ctx.sessionPlayedIds?.has(item.id)) ||
      Boolean(titleKey && ctx.sessionPlayedTitles?.has(titleKey));

    if (alreadyPlayed) {
      repeatPool.push(item);
      continue;
    }

    if (seed && !isMusicallyCoherent(seed, item, Boolean(ctx.strictRelevance))) {
      fallbackPool.push(item);
      continue;
    }

    primaryPool.push(item);
  }

  primaryPool.sort((a, b) => scoreUniversalCandidate(b, ctx) - scoreUniversalCandidate(a, ctx));
  fallbackPool.sort((a, b) => scoreUniversalCandidate(b, ctx) - scoreUniversalCandidate(a, ctx));

  const combined = [...primaryPool, ...fallbackPool];
  const sourceList =
    combined.length > 0
      ? combined
      : repeatPool.sort((a, b) => scoreUniversalCandidate(b, ctx) - scoreUniversalCandidate(a, ctx));

  // Enforce per-artist variety cap so one artist never dominates Vibe Radio
  const diversified: Track[] = [];
  const overflow: Track[] = [];
  const artistCounts = new Map<string, number>();

  for (const item of sourceList) {
    const aKey = normalizeArtistKey(item.artist ?? '') || item.id;
    const count = artistCounts.get(aKey) ?? 0;
    if (count < 2) {
      artistCounts.set(aKey, count + 1);
      diversified.push(item);
      if (diversified.length >= limit) break;
    } else {
      overflow.push(item);
    }
  }

  while (diversified.length < limit && overflow.length > 0) {
    diversified.push(overflow.shift()!);
  }

  return diversified.slice(0, limit);
}
