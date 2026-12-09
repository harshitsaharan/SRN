import type { FlowTrackStats, Track } from '../types/music';
import {
  buildSongProfile,
  compareMusicalTaxonomy,
  WESTERN_ENGLISH_ARTIST_RX,
  type ArtistKnowledgeRecord,
  type SongProfile,
} from './musicIntelligenceProfile.ts';
import { areCanonicalDuplicates, buildCanonicalIdentity } from './trackCanonicalizer.ts';
import { evaluateTasteAlignment, type UserTasteModel } from './userTasteProfile.ts';
import {
  splitArtistCreditsList,
  stripTrailingCollaborationSuffix,
} from '../utils/artistCredits.ts';

export interface ArtistIdentityProfile {
  displayName: string;
  primaryKey: string;
  primaryLanguage: string;
  styleTokens: Map<string, number>;
  collaborators: [string, number][];
  sampleTracks: Track[];
}

export type RecommendationStrategyMode = 'auto_queue' | 'song_radio';

export interface UniversalRankingContext {
  anchorTrack?: Track | null;
  currentTrack?: Track | null;
  candidatePool: readonly Track[];
  existingUpcomingTracks?: readonly Track[];
  historyTracks?: readonly Track[];
  recentIds?: readonly string[];
  favoriteIds?: readonly string[];
  bannedIds?: readonly string[];
  flowStats?: Record<string, FlowTrackStats>;
  tasteModel?: UserTasteModel | null;
  artistKnowledge?: Record<string, ArtistKnowledgeRecord>;
  recommendationMode?: RecommendationStrategyMode;
  sessionPlayedIds?: ReadonlySet<string>;
  sessionPlayedTitles?: ReadonlySet<string>;
  sessionPlayedArtists?: ReadonlySet<string>;
  failedStreamIds?: ReadonlySet<string>;
  preferDiscovery?: boolean;
  strictRelevance?: boolean;
  minSimilarity?: number;
  limit?: number;
}

export interface RecommendationDiagnostic {
  seedId: string;
  seedTitle: string;
  seedArtist: string;
  candidateId: string;
  candidateTitle: string;
  candidateArtist: string;
  source: string;
  availableFeatures: string[];
  similarity: number;
  evidenceWeight: number;
  tier: 'high' | 'medium' | 'low' | 'unknown';
  matchedCharacteristics: string[];
  accepted: boolean;
  rejectionReason?: string;
  timestamp: number;
}

export interface MusicalMatchEvaluation {
  similarity: number;
  evidenceWeight: number;
  audioMatchCount: number;
  tier: 'high' | 'medium' | 'low' | 'unknown';
  matchedCharacteristics: string[];
  accepted: boolean;
  rejectionReason?: string;
}

export const DEFAULT_MIN_SIMILARITY = 0.54;
export const DEFAULT_MIN_EVIDENCE_WEIGHT = 0.14;

const recentDiagnosticsBuffer: RecommendationDiagnostic[] = [];
const MAX_DIAGNOSTIC_ENTRIES = 120;

export function getRecentRecommendationDiagnostics(): readonly RecommendationDiagnostic[] {
  return [...recentDiagnosticsBuffer];
}

export function clearRecommendationDiagnostics(): void {
  recentDiagnosticsBuffer.length = 0;
}

function pushRecommendationDiagnostic(entry: RecommendationDiagnostic): void {
  recentDiagnosticsBuffer.push(entry);
  if (recentDiagnosticsBuffer.length > MAX_DIAGNOSTIC_ENTRIES) {
    recentDiagnosticsBuffer.splice(0, recentDiagnosticsBuffer.length - MAX_DIAGNOSTIC_ENTRIES);
  }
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
  /\b(suno(\s*ai)?|udio(\s*ai)?|mureka|elevenlabs|riffusion|musicgen|stable\s*audio|aiva|rvc|jukebox\s*ai|mubert|soundraw|boomy|beatoven|loudly)\b/i,
  /\b(type\s*beat|free\s*beat|free\s*for\s*profit|beat\s*tape|boom\s*bap\s*beat|hip[\s-]?hop\s*beat|rap\s*beat|trap\s*beat|drill\s*beat|freestyle\s*beat|underground\s+hip[\s-]?hop|(?:rap|hip[\s-]?hop|trap|drill|boom[\s-]?bap|lo[\s-]?fi|freestyle)\s+instrumental|instrumental\s*(?:beat|beats|cover|version|track)|prod\.?\s*by|karaoke|cover\s*version|acoustic\s*cover|piano\s*cover|guitar\s*cover|originally\s+performed\s+by|in\s+the\s+style\s+of|tribute\s*to|made\s+popular\s+by|party\s*tyme)\b|[\(\[]\s*[^)\]\n]{0,45}\b(?:cover|clean|instrumental)\b/i,
  /\b(nursery\s*rhymes?|abc\s*songs?|alphabet\s*songs?|learn\s*(?:the\s*)?alphabet|for\s*kids|kids\s*(?:songs?|learning|music)|songs?\s*for\s*(?:kids|children|toddlers|babies)|children'?s\s*(?:song|songs|music|rhymes?)|phonics\s*songs?|baby\s*shark|wheels\s*on\s*the\s*bus|twinkle\s*twinkle|johny\s*johny|old\s*macdonald|toddler\s*songs?|preschool\s*songs?|kindergarten\s*songs?|bedtime\s*songs?|lullab(?:y|ies)\s*for\s*(?:babies|kids|toddlers))\b/i,
  /\b(compilation|megamix|nonstop|non-stop|best\s*of|top\s*100|top\s*50|1\s*hour|2\s*hour|3\s*hour|hour\s*loop|gaming\s*(hip[\s-]?hop|music|mix)|hip[\s-]?hop\s*exercise)\b/i,
  /\b(slowed\s*\+\s*reverb|sped\s*up|nightcore|8d\s*audio|bass\s*boost(?:ed)?)\b/i,
  /\b(sonubanga|your\s*fake\s*friends)\b/i,
];

const AI_TITLE_OR_ARTIST_PATTERNS: RegExp[] = [
  /\bglobal\s*music\s*catalog\b/i,
];

const AI_ARTIST_NAME_PATTERNS: RegExp[] = [
  /\b(ai\s+music|ai\s+songs|ai\s+covers|ai\s+artist|ai\s+singer|ai\s+records|ai\s+lab|suno\s+ai)\b/i,
  /^memiixyz$/i,
  /^ai\s+[-–—:|]/i,
  /[-–—:|]\s*ai$/i,
  /\b(infraction(\s*music)?|331\s*music|alec\s*koff|audio\s*jungle|epidemic\s*sound|bensound|kevin\s*macleod|no\s*copyright\s*sounds?|copyright[\s-]*free|royalty[\s-]*free|stock\s*music|production\s*music|background\s*music\s*library)\b/i,
  /\b(ticklecake|cocomelon|pinkfong|super\s*simple\s*songs|little\s*baby\s*bum|chuchu\s*tv|chu\s*chu\s*tv|dave\s*and\s*ava|kids\s*tv)\b/i,
  /^(?!.*\b(?:chill|lo[\s-]?fi|lofi)\b).*\b(?:beats|beatz|beeats)\b/i,
  /\bbeats?\s*(?:by|prod\.?)\b|\bprod\.?\s*by\b|^\s*prod\.\s/i,
];

const STOCK_ALBUM_PATTERNS: RegExp[] = [
  /\b(workout\s+(?:gym\s+)?rock|sport\s+rock|gym\s+workout\s+music|royalty[\s-]*free|copyright[\s-]*free|no\s*copyright|stock\s*music|background\s*music)\b/i,
];

const GENERIC_GENRE_STOCK_TITLES = new Set<string>([
  'alternative rock',
  'indie rock',
  'classic rock',
  'hard rock',
  'soft rock',
  'punk rock',
  'progressive rock',
  'prog rock',
  'synth pop',
  'synthpop',
  'indie pop',
  'pop music',
  'rock music',
  'deep house',
  'tech house',
  'tropical house',
  'future house',
  'house music',
  'electronic music',
  'edm',
  'heavy metal',
  'jazz fusion',
  'smooth jazz',
  'lo fi',
  'lofi',
  'lo fi beats',
  'lofi beats',
  'chill beats',
  'chillout',
  'hip hop',
  'hip hop music',
  'hip hop beats',
  'boom bap',
  'g funk',
  'gangsta rap',
  'west coast hip hop',
  'east coast hip hop',
  'drum and bass',
  'classical music',
  'indian classical',
  'sad piano',
  'acoustic guitar',
  'background music',
  'workout music',
  'study music',
  'sleep music',
  'meditation music',
  'ambient music',
  'royalty free music',
  'no copyright music',
]);

const GENERIC_GENRE_SUFFIX_PATTERN =
  /[\(\[]\s*(?:deep house|tech house|tropical house|future house|alternative rock|indie rock|lo[\s-]?fi(?:\s*beats?)?|chillout|royalty[\s-]?free|no\s*copyright)\s*[\)\]]\s*$/i;

const GENERIC_GENRE_FILLER_TITLE_PATTERN =
  /^(?:deep house|alternative rock|indie rock|synth[\s-]?pop|lo[\s-]?fi|chillout|ambient|techno|trap)\s+(?:resonance|vibes?|sessions?|mix|groove|beats?|instrumental|theme|loop|background)\b/i;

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
  /\b(sufi|qawwali|bhajan|aarti|shabad|kirtan|waheguru|mahadev|shiv tandav|krishna|shri ram|jai ram|allah|dargah|ghazal|devotional)\b/i;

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
  const westernContradiction = hasWesternLanguageContradiction(track);
  for (const g of rawGenres) {
    const clean = g.trim().toLowerCase();
    if (westernContradiction && INDIC_GENRE_OR_LANG_RX.test(clean)) {
      continue;
    }
    if (
      !clean ||
      [
        'online stream',
        'worldwide',
        'global stream',
        'official global catalog',
        'youtube music',
        'youtube music radio',
        'jiosaavn',
        'album',
        'music',
        'single',
        'song',
        'general',
        'unknown',
      ].includes(clean)
    ) {
      continue;
    }
    genreSet.add(clean);
    if (/hip[\s-]?hop|\brap\b|\btrap\b|\bdrill\b/.test(clean)) genreSet.add('hiphop');
    if (/\bpunjabi\b|\bbhangra\b/.test(clean)) genreSet.add('punjabi');
    if (/\bbollywood\b|\bhindi\b|\bfilmi\b|\bindian\s*pop\b/.test(clean)) genreSet.add('hindi');
    if (/\br&b\b|\bsoul\b/.test(clean)) genreSet.add('rnb');
    if (/\brocks?\b|\balternative\b|\bindie\b/.test(clean)) genreSet.add('indie_rock');
    if (/\bedm\b|\belectronic\b|\bdance\b|\bhouse\b|\btechno\b/.test(clean)) genreSet.add('electronic');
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
  // Names and titles can describe lyrics or a film, not how the recording sounds.
  // Keep vibe inference grounded in mood/genre metadata plus measured audio features.
  const text = `${track.genre ?? ''} ${genreText} ${meta.moodText}`;

  if (DEVOTIONAL_SUFI_RX.test(text)) return 'devotional_sufi';
  // Measured audio features take priority over broad genre and mood labels.
  if (
    meta.energyValue !== null &&
    meta.energyValue >= 0.72 &&
    meta.danceabilityValue !== null &&
    meta.danceabilityValue >= 0.6 &&
    (meta.valenceValue === null || meta.valenceValue >= 0.5) &&
    (meta.acousticnessValue === null || meta.acousticnessValue < 0.45)
  ) {
    return 'party_hype';
  }
  // Speechiness alone is not enough to label a Punjabi/pop vocal as hip-hop.
  // Require either explicit genre metadata or a very strong speech signal with no genre data.
  if (
    meta.speechinessValue !== null &&
    meta.speechinessValue >= 0.28 &&
    (HIPHOP_URBAN_RX.test(genreText) || genreText.trim().length === 0)
  ) {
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
      meta.danceabilityValue !== null && meta.danceabilityValue >= 0.56 &&
      (meta.acousticnessValue === null || meta.acousticnessValue < 0.45)
    ) {
      return 'party_hype';
    }
    if (meta.energyValue <= 0.44) return 'chill_lofi';
  }
  if (meta.energyValue !== null) {
    if (
      meta.energyValue >= 0.72 &&
      meta.danceabilityValue !== null && meta.danceabilityValue >= 0.55 &&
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

  // Metadata labels are useful when measured features are unavailable.
  if (HIPHOP_URBAN_RX.test(genreText)) return 'hiphop_urban';
  if (SAD_EMOTIONAL_RX.test(text)) return 'sad';
  if (ROMANTIC_RX.test(text)) return 'romantic';
  if (CHILL_LOFI_RX.test(text)) return 'chill_lofi';
  if (HIPHOP_URBAN_RX.test(text)) return 'hiphop_urban';
  if (PARTY_HYPE_RX.test(text)) return 'party_hype';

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

function readAvailableFeatureList(meta: TrackAudioSignalMeta): string[] {
  const feats: string[] = [];
  if (meta.energyValue !== null) feats.push(`energy:${meta.energyValue.toFixed(2)}`);
  if (meta.bpmValue !== null) feats.push(`bpm:${Math.round(meta.bpmValue)}`);
  if (meta.valenceValue !== null) feats.push(`valence:${meta.valenceValue.toFixed(2)}`);
  if (meta.acousticnessValue !== null) feats.push(`acoustic:${meta.acousticnessValue.toFixed(2)}`);
  if (meta.danceabilityValue !== null) feats.push(`dance:${meta.danceabilityValue.toFixed(2)}`);
  if (meta.speechinessValue !== null) feats.push(`speech:${meta.speechinessValue.toFixed(2)}`);
  if (meta.genres.size > 0) feats.push(`genres:${Array.from(meta.genres).slice(0, 3).join(',')}`);
  return feats;
}

function areRelatedIndicLanguages(a: string, b: string): boolean {
  const indic = new Set(['hi', 'pa', 'ur']);
  return indic.has(a) && indic.has(b);
}

/**
 * Evaluates true musical compatibility strictly from available audio features and verified metadata.
 * Missing features are omitted from the denominator and never invented; unknown/weakly evidenced pairs
 * or clashing vibes are rejected rather than padded into the queue.
 */
export function evaluateMusicalMatch(
  seed: Track,
  candidate: Track,
  weights: Readonly<VibeWeights> = DEFAULT_VIBE_WEIGHTS,
  minSimilarity = DEFAULT_MIN_SIMILARITY,
  artistKnowledge?: Record<string, ArtistKnowledgeRecord>
): MusicalMatchEvaluation {
  const seedMeta = readOptionalTrackMeta(seed);
  const candMeta = readOptionalTrackMeta(candidate);
  const seedArtistKey = normalizeArtistKey(seed.artist ?? '');
  const candArtistKey = normalizeArtistKey(candidate.artist ?? '');
  const seedProfile = buildSongProfile(seed, seedArtistKey ? artistKnowledge?.[seedArtistKey] : undefined);
  const candProfile = buildSongProfile(candidate, candArtistKey ? artistKnowledge?.[candArtistKey] : undefined);
  const seedVibe = inferTrackVibe(seed);
  const candVibe = inferTrackVibe(candidate);

  let weightedScore = 0;
  let weightSum = 0;
  let audioMatchCount = 0;
  const matchedCharacteristics: string[] = [];

  // 1. Mood, emotional bucket & valence compatibility (never treat empty 'melodic_general' fallback as real mood evidence)
  const seedMoods = extractMoodTagSet(seed);
  const candMoods = extractMoodTagSet(candidate);
  const seedHasRealMood = seedVibe !== 'melodic_general' || seedMeta.moodText.trim().length > 0;
  const candHasRealMood = candVibe !== 'melodic_general' || candMeta.moodText.trim().length > 0;

  if (seedHasRealMood && candHasRealMood && seedMoods.size > 0 && candMoods.size > 0) {
    const bucketCompat = getVibeCompatibilityScore(seedVibe, candVibe);
    const normalizedBucket = Math.max(0, Math.min(1, (bucketCompat + 24) / 56));
    const tagOverlap = setJaccardOverlap(seedMoods, candMoods);
    let moodSim = normalizedBucket * 0.7 + tagOverlap * 0.3;
    if (seedMeta.valenceValue !== null && candMeta.valenceValue !== null) {
      const valenceSim = Math.max(0, 1 - Math.abs(seedMeta.valenceValue - candMeta.valenceValue));
      moodSim = moodSim * 0.55 + valenceSim * 0.45;
      if (valenceSim >= 0.65) matchedCharacteristics.push('valence');
    }
    weightedScore += moodSim * weights.mood;
    weightSum += weights.mood;
    if (moodSim >= 0.6) matchedCharacteristics.push(`mood:${candVibe}`);
  }

  // 2. Hierarchical genre & subgenre taxonomy compatibility
  const taxonomy = compareMusicalTaxonomy(seedProfile, candProfile);
  if (taxonomy.hasEvidence || (seedMeta.genres.size > 0 && candMeta.genres.size > 0)) {
    const legacySim =
      seedMeta.genres.size > 0 && candMeta.genres.size > 0
        ? setJaccardOverlap(seedMeta.genres, candMeta.genres)
        : taxonomy.score;
    const genreSim = taxonomy.hasEvidence
      ? Math.max(taxonomy.score, legacySim * 0.75)
      : legacySim;
    weightedScore += genreSim * weights.genre;
    weightSum += weights.genre;
    if (taxonomy.exactSubgenreMatch) {
      matchedCharacteristics.push('subgenre');
    } else if (taxonomy.adjacentSubgenreMatch) {
      matchedCharacteristics.push('style');
    } else if (genreSim >= 0.4) {
      matchedCharacteristics.push('genre');
    }
  }

  // 3. Energy level similarity (only when both have real energy values)
  if (seedMeta.energyValue !== null && candMeta.energyValue !== null) {
    const energySim = Math.max(0, 1 - Math.abs(seedMeta.energyValue - candMeta.energyValue));
    weightedScore += energySim * weights.energy;
    weightSum += weights.energy;
    audioMatchCount++;
    if (energySim >= 0.68) matchedCharacteristics.push('energy');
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
    audioMatchCount++;
    if (tempoSim >= 0.68) matchedCharacteristics.push('tempo');
  }

  // 5. Danceability similarity
  if (seedMeta.danceabilityValue !== null && candMeta.danceabilityValue !== null) {
    const danceSim = Math.max(
      0,
      1 - Math.abs(seedMeta.danceabilityValue - candMeta.danceabilityValue)
    );
    weightedScore += danceSim * weights.danceability;
    weightSum += weights.danceability;
    audioMatchCount++;
    if (danceSim >= 0.68) matchedCharacteristics.push('rhythm');
  }

  // 6. Acousticness similarity
  if (seedMeta.acousticnessValue !== null && candMeta.acousticnessValue !== null) {
    const acousticSim = Math.max(
      0,
      1 - Math.abs(seedMeta.acousticnessValue - candMeta.acousticnessValue)
    );
    weightedScore += acousticSim * weights.acousticness;
    weightSum += weights.acousticness;
    audioMatchCount++;
    if (acousticSim >= 0.68) matchedCharacteristics.push('acoustic');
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
    audioMatchCount++;
    if (speechSim >= 0.72) matchedCharacteristics.push('vocal_style');
  } else if (seedMeta.isInstrumentalHint !== null && candMeta.isInstrumentalHint !== null) {
    const vocalSim = seedMeta.isInstrumentalHint === candMeta.isInstrumentalHint ? 1 : 0.25;
    weightedScore += vocalSim * weights.vocalTexture;
    weightSum += weights.vocalTexture;
    if (vocalSim >= 0.8) matchedCharacteristics.push('vocal_style');
  }

  // 8. Release era & regional scene closeness when both tracks carry reliable values
  if (seedProfile.releaseYear.value !== null && candProfile.releaseYear.value !== null) {
    const yearDiff = Math.abs(seedProfile.releaseYear.value - candProfile.releaseYear.value);
    const eraSim =
      yearDiff <= 6 ? 0.95 : yearDiff <= 12 ? 0.72 : yearDiff <= 16 ? 0.42 : 0.1;
    const eraWeight = yearDiff >= 16 ? 0.14 : 0.08;
    weightedScore += eraSim * eraWeight;
    weightSum += eraWeight;
    if (eraSim >= 0.72) matchedCharacteristics.push('era');
  }

  // 9. Same-artist relationship (moderate weight; never overrides vibe, audio, or language clashes)
  const isSameArtist = Boolean(seedArtistKey && seedArtistKey === candArtistKey);
  if (isSameArtist) {
    const artistWeight = 0.18;
    weightedScore += 0.88 * artistWeight;
    weightSum += artistWeight;
    matchedCharacteristics.push('artist');
  }

  // 10. Radio graph is a secondary hint only — never overrides missing musical metadata
  const earlySeedLang = getTrackLanguage(seed);
  const earlyCandLang = getTrackLanguage(candidate);
  const compatibleRadioLanguage =
    earlySeedLang !== 'unknown' &&
    earlyCandLang !== 'unknown' &&
    (earlySeedLang === earlyCandLang || areRelatedIndicLanguages(earlySeedLang, earlyCandLang));
  if (candidate.recommendationOrigin === 'yt_radio') {
    const collabWeight = compatibleRadioLanguage ? 0.11 : 0.06;
    const collabScore = compatibleRadioLanguage ? 0.74 : 0.55;
    weightedScore += collabScore * collabWeight;
    weightSum += collabWeight;
    matchedCharacteristics.push('radio_graph');
  }

  if (weightSum < DEFAULT_MIN_EVIDENCE_WEIGHT) {
    return {
      similarity: 0,
      evidenceWeight: weightSum,
      audioMatchCount,
      tier: 'unknown',
      matchedCharacteristics,
      accepted: false,
      rejectionReason: 'unknown_similarity_insufficient_evidence',
    };
  }

  // Metadata-only matches remain bounded even when a radio graph supplied the candidate.
  const rawSim = weightedScore / weightSum;
  const hasMetadataOrGenreMatch =
    taxonomy.score >= 0.42 || candMeta.genres.size > 0;
  let similarity =
    audioMatchCount === 0
      ? isSameArtist || taxonomy.exactSubgenreMatch || taxonomy.adjacentSubgenreMatch
        ? Math.min(0.78, rawSim * 0.88)
        : candidate.recommendationOrigin === 'yt_radio' && compatibleRadioLanguage && hasMetadataOrGenreMatch
          ? Math.min(0.72, rawSim * 0.89)
          : candMeta.genres.size === 0
            ? Math.min(0.5, rawSim * 0.62)
            : Math.min(0.68, rawSim * 0.78)
      : rawSim;

  // When both tracks carry explicit non-overlapping musical taxonomy & no adjacent subgenre link,
  // prevent coarse mood/energy labels alone from overriding incompatible genres.
  if (
    !isSameArtist &&
    taxonomy.hasEvidence &&
    taxonomy.score < 0.2
  ) {
    similarity = Math.max(0, similarity - 0.18);
  }
  if (isClashingVibePair(seedVibe, candVibe)) {
    const penalized = Math.max(0, similarity - 0.45);
    return {
      similarity: penalized,
      evidenceWeight: weightSum,
      audioMatchCount,
      tier: 'low',
      matchedCharacteristics,
      accepted: false,
      rejectionReason: `vibe_clash(${seedVibe}->${candVibe})`,
    };
  }

  if (isAudioFeatureClash(seedMeta, candMeta)) {
    const penalized = Math.max(0, similarity - 0.45);
    return {
      similarity: penalized,
      evidenceWeight: weightSum,
      audioMatchCount,
      tier: 'low',
      matchedCharacteristics,
      accepted: false,
      rejectionReason: 'audio_feature_clash',
    };
  }

  // A verified radio graph or matching energy must not override an explicit,
  // high-confidence genre clash (unless hybrid same-artist catalog or verified non-extreme audio match).
  const hasHardCrossGenreClash =
    seedProfile.genres.value?.some((g) => /^(metal|classical|country)$/.test(g)) ||
    candProfile.genres.value?.some((g) => /^(metal|classical|country)$/.test(g));
  if (
    !isSameArtist &&
    (hasHardCrossGenreClash || !(audioMatchCount >= 2 && similarity >= 0.62)) &&
    taxonomy.hasEvidence &&
    taxonomy.score <= 0.08 &&
    seedProfile.genres.confidence >= 0.8 &&
    candProfile.genres.confidence >= 0.8
  ) {
    return {
      similarity: Math.max(0, Math.min(1, similarity)),
      evidenceWeight: weightSum,
      audioMatchCount,
      tier: 'low',
      matchedCharacteristics,
      accepted: false,
      rejectionReason: 'genre_clash',
    };
  }

  const clampedSim = Math.max(0, Math.min(1, similarity));
  const seedLang = getTrackLanguage(seed);
  const candLang = getTrackLanguage(candidate);
  const isSameArtistCollab = Boolean(seedArtistKey && seedArtistKey === candArtistKey);
  const languageDiffers =
    seedLang !== 'unknown' &&
    candLang !== 'unknown' &&
    seedLang !== candLang &&
    !areRelatedIndicLanguages(seedLang, candLang);

  if (languageDiffers) {
    // Allow cross-language matches across distinct language ecosystems ONLY for genuine
    // instrumentals or explicit shared-artist collaborations. Related Indic languages
    // (hi/pa/ur) are handled via areRelatedIndicLanguages().
    const bothInstrumental =
      seedMeta.isInstrumentalHint === true && candMeta.isInstrumentalHint === true;
    if (!bothInstrumental && !isSameArtistCollab) {
      return {
        similarity: clampedSim,
        evidenceWeight: weightSum,
        audioMatchCount,
        tier: 'low',
        matchedCharacteristics,
        accepted: false,
        rejectionReason: `language_mismatch_without_musical_match(${seedLang}->${candLang})`,
      };
    }
  }

  if (clampedSim < minSimilarity) {
    return {
      similarity: clampedSim,
      evidenceWeight: weightSum,
      audioMatchCount,
      tier: 'low',
      matchedCharacteristics,
      accepted: false,
      rejectionReason: `below_min_similarity(${clampedSim.toFixed(2)}<${minSimilarity.toFixed(2)})`,
    };
  }

  const tier: 'high' | 'medium' =
    clampedSim >= 0.7 && (audioMatchCount >= 2 || weightSum >= 0.28) ? 'high' : 'medium';

  return {
    similarity: clampedSim,
    evidenceWeight: weightSum,
    audioMatchCount,
    tier,
    matchedCharacteristics,
    accepted: true,
  };
}

export function computeVibeSimilarityScore(
  seed: Track,
  candidate: Track,
  weights: Readonly<VibeWeights> = DEFAULT_VIBE_WEIGHTS
): number {
  const evaluation = evaluateMusicalMatch(seed, candidate, weights, 0);
  if (evaluation.tier === 'unknown') return 0.35;
  return evaluation.similarity;
}

/** Strict queues need independent musical evidence; broad genre and mood overlap alone is insufficient. */
export function hasStrongMusicalEvidence(
  seed: Track,
  candidate: Track,
  evaluation: MusicalMatchEvaluation,
  artistKnowledge?: Record<string, ArtistKnowledgeRecord>
): boolean {
  const seedArtistKey = normalizeArtistKey(seed.artist ?? '');
  const candidateArtistKey = normalizeArtistKey(candidate.artist ?? '');
  const sameArtist = Boolean(seedArtistKey && seedArtistKey === candidateArtistKey);
  const providerRadio =
    candidate.recommendationOrigin === 'yt_radio' ||
    candidate.smartReason === 'Related track radio' ||
    candidate.sourceLabel === 'YouTube Music Radio';
  const knownClash = /(?:vibe_clash|audio_feature_clash|genre_clash)/i.test(
    evaluation.rejectionReason ?? ''
  );

  // Provider radio and same-artist links are discovery hints, not proof that
  // two tracks sound alike. Require independent musical evidence before they
  // can enter strict queues; otherwise unrelated/metadata-empty tracks were
  // accepted and displayed as 0% vibe matches.
  if (knownClash) return false;
  if (/^language_mismatch/i.test(evaluation.rejectionReason ?? '')) return false;
  if (!evaluation.accepted) return false;

  if (
    sameArtist &&
    evaluation.similarity >= 0.62 &&
    evaluation.evidenceWeight >= 0.25
  ) {
    return true;
  }

  if (evaluation.audioMatchCount >= 2 && evaluation.similarity >= 0.62) return true;

  const seedProfile = buildSongProfile(
    seed,
    seedArtistKey ? artistKnowledge?.[seedArtistKey] : undefined
  );
  const candidateProfile = buildSongProfile(
    candidate,
    candidateArtistKey ? artistKnowledge?.[candidateArtistKey] : undefined
  );
  const taxonomy = compareMusicalTaxonomy(seedProfile, candidateProfile);
  const reliableSubgenre =
    seedProfile.subgenres.confidence >= 0.7 &&
    candidateProfile.subgenres.confidence >= 0.7;
  if (
    reliableSubgenre &&
    (taxonomy.exactSubgenreMatch || taxonomy.adjacentSubgenreMatch)
  ) {
    return true;
  }

  const seedLanguage = getTrackLanguage(seed);
  const candidateLanguage = getTrackLanguage(candidate);
  const compatibleLanguage =
    seedLanguage !== 'unknown' &&
    candidateLanguage !== 'unknown' &&
    (seedLanguage === candidateLanguage || areRelatedIndicLanguages(seedLanguage, candidateLanguage));

  // A YouTube Radio candidate by a different artist MUST still carry verified genre/subgenre or mood evidence
  // (never let generic un-enriched "Worldwide" Top-40 Pop tracks sneak into niche Hip-Hop/Trap queues).
  const reliableGenreMatch =
    taxonomy.hasEvidence &&
    taxonomy.score >= 0.5 &&
    seedProfile.genres.confidence >= 0.75 &&
    candidateProfile.genres.confidence >= 0.75;
  if (reliableGenreMatch && compatibleLanguage && evaluation.similarity >= 0.54) {
    return true;
  }

  const sharedMood = evaluation.matchedCharacteristics.some((item) => item.startsWith('mood:'));
  if (
    providerRadio &&
    compatibleLanguage &&
    sharedMood &&
    evaluation.similarity >= 0.58 &&
    evaluation.evidenceWeight >= 0.25
  ) {
    return true;
  }
  return false;
}

export function normalizeArtistKey(artist?: string): string {
  const safe = typeof artist === 'string' ? artist : '';
  return stripTrailingCollaborationSuffix(safe.toLowerCase())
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
  export function inferLanguageCode(text?: string): string {
  const safe = typeof text === 'string' ? text : '';
  if (!safe.trim()) return 'unknown';

  if (/[\u0900-\u097F]/.test(safe)) return 'hi';
  if (/[\u0A00-\u0A7F]/.test(safe)) return 'pa';
  if (/[\u0600-\u06FF]/.test(safe)) return 'ur';
  if (/[\u0B80-\u0BFF]/.test(safe)) return 'ta';
  if (/[\u0C00-\u0C7F]/.test(safe)) return 'te';
  if (/[\u0C80-\u0CFF]/.test(safe)) return 'kn';
  if (/[\u0D00-\u0D7F]/.test(safe)) return 'ml';
  if (/[\u0980-\u09FF]/.test(safe)) return 'bn';
  if (/[\u4E00-\u9FFF]/.test(safe)) return 'zh';
  if (/[\u3040-\u30FF]/.test(safe)) return 'ja';
  if (/[\uAC00-\uD7AF]/.test(safe)) return 'ko';

  const lower = safe.toLowerCase();
  if (
    /\b(bhangra|punjabi|waheguru|shabad|jatt|gabru|pind|mutiyar|yaari|mitran|sohneya|akhiyan|patiala|chandigarh|lahore|kudi|mundey|sanu|tenu|karda|kardi|naal|qismat|pendu|patlo|sardari|wakhra|gallan|nachde|gaddi)\b/.test(
      lower
    )
  ) {
    return 'pa';
  }
  if (
    /\b(bollywood|hindi|bhajan|aarti|zamana|zindagi|mohabbat|ishq|pyar|pyaar|dil|duniya|tanhai|bewafa|khwab|yaad|yaadein|safar|humdum|humdard|deewana|diwana|maahi|rabba|khuda|sanam|jaan|jaana|tera|mera|teri|meri|humko|tumko|ho\s+gaya|ho\s+gayi|nahi|kyu|karke|kehna|dhundhta|zimedari|ishqiya|fariyad|chahta|hoon|khamosh|khamoshi|alvida|dooriyan|dooriyaan|kali\s+raat|raat|awara|dhokha|barsaat|sukoon|junoon|rooh|ehsaas|arzoo|maula|duaa|sajna|naina|aankhon|chandni|kismat|kahani|saath)\b/.test(
      lower
    )
  ) {
    return 'hi';
  }
  if (/\b(tamil|kollywood)\b/.test(lower)) return 'ta';
  if (/\b(telugu|tollywood)\b/.test(lower)) return 'te';
  if (/\b(kannada|sandalwood)\b/.test(lower)) return 'kn';
  if (/\b(malayalam|mollywood)\b/.test(lower)) return 'ml';
  if (/\bbengali\b/.test(lower)) return 'bn';
  if (/\b(haryanvi|rohtakiya|chhaniwala|nyoliwala|deshwal|ragni)\b/.test(lower)) return 'bgc';
  if (/\bbhojpuri\b/.test(lower)) return 'bho';
  if (/\bmarathi\b/.test(lower)) return 'mr';
  if (/\bgujarati\b/.test(lower)) return 'gu';
  if (/\brajasthani\b/.test(lower)) return 'raj';
  if (/\burdu\b/.test(lower)) return 'ur';
  if (
    /\b(spanish|espanol|español|reggaeton|latin|el\s+chico|de\s+la|aventuras|canción|corazón)\b|[áéíóúñü¿¡]/i.test(
      lower
    )
  ) {
    return 'es';
  }
  if (/\b(french|français)\b/.test(lower)) return 'fr';
  if (/\b(portuguese|português|funk\s+brasileiro|phonk\s+brasileiro)\b/.test(lower)) return 'pt';
  if (/\barabic\b/.test(lower)) return 'ar';

  const artistHintLang = detectKnownIndicArtistLanguage(lower);
  if (artistHintLang) return artistHintLang;

  return 'en';
}

const PUNJABI_ARTIST_RX =
  /\b(shubh|sidhu\s*moose\s*wala|moosewala|karan\s*aujla|ap\s*dhillon|gurinder\s*gill|diljit\s*dosanjh|ammy\s*virk|gippy\s*grewal|jass\s*manak|parmish\s*verma|b\s*praak|babbu\s*maan|sharry\s*maan|harrdy\s*sandhu|guru\s*randhawa|garry\s*sandhu|jazzy\s*b|bohemia|imran\s*khan|baani\s*sandhu|gur\s*sidhu|mankirt\s*aulakh|nimrat\s*khaira|sunanda\s*sharma|satinder\s*sarta+j|navaan\s*sandhu|prem\s*dhillon|arjann?\s*dhillon|tarsem\s*jassar|kulbir\s*jhinjer|r\s*nait|singga|talwiinder|hasan\s*raheem|gurnam\s*bhullar|kaka|korala\s*maan|tyson\s*sidhu|jordan\s*sandhu|shinda\s*kahlon)\b/i;

const HARYANVI_ARTIST_RX =
  /\b(masoom\s*sharma|sumit\s*goswami|sandeep\s*pandit|gulzaar\s*chhaniwala|dhanda\s*nyoliwala|raju\s*punjabi|khasa\s*aala\s*chahar|ajay\s*hooda|renuka\s*panwar|sapna\s*choudhary|bintu\s*pabra|amit\s*saini|kp\s*kundu|ankit\s*baliyan|amanraj\s*gill|kd\s*desi\s*rock)\b/i;

const HINDI_ARTIST_RX =
  /\b(arijit\s*singh|atif\s*aslam|sonu\s*nigam|shreya\s*ghoshal|alka\s*yagnik|udit\s*narayan|kumar\s*sanu|mohit\s*chauhan|jubin\s*nautiyal|darshan\s*raval|armaan\s*malik|amit\s*trivedi|pritam|vishal-?shekhar|sachin-?jigar|a\.?\s*r\.?\s*rahman|ankit\s*tivari|ankit\s*tiwari|sachet\s*tandon|parampara\s*tandon|vishal\s*mishra|badshah|yo\s*yo\s*honey\s*singh|honey\s*singh|raftaar|kr\$na|krsna|seedhe\s*maut|mc\s*stan|emiway\s*bantai|naezy|ikka|dino\s*james|talha\s*anjum|talhah\s*yunus|young\s*stunners|prabh\s*deep|tanishk\s*bagchi|nusrat\s*fateh\s*ali\s*khan|rahat\s*fateh\s*ali\s*khan|neha\s*kakkar|tony\s*kakkar|asees\s*kaur|tulsi\s*kumar|sunidhi\s*chauhan|palak\s*muchhal|javed\s*ali|shankar\s*mahadevan|kailash\s*kher|papon|mika\s*singh|sukhwinder\s*singh|daler\s*mehndi|anuv\s*jain|prateek\s*kuhad|mitraz|ritviz|shaan|kailash\s*kher|stebin\s*ben)\b/i;

export function detectKnownIndicArtistLanguage(text?: string): string {
  const safe = typeof text === 'string' ? text.toLowerCase() : '';
  if (!safe.trim()) return '';
  if (PUNJABI_ARTIST_RX.test(safe)) return 'pa';
  if (HARYANVI_ARTIST_RX.test(safe)) return 'bgc';
  if (HINDI_ARTIST_RX.test(safe)) return 'hi';
  return '';
}

export { WESTERN_ENGLISH_ARTIST_RX };

const WESTERN_SUBGENRE_MARKER_RX =
  /\b(west\s*coast\s*hip[\s-]?hop|east\s*coast\s*hip[\s-]?hop|gangsta\s*rap|g[\s-]?funk|country|bluegrass|americana|grunge|heavy\s*metal|synth[\s-]?pop)\b/i;

export const INDIC_GENRE_OR_LANG_RX =
  /\b(hindi|bollywood|filmi|punjabi|bhangra|haryanvi|bhojpuri|tamil|telugu|kannada|malayalam|bengali|marathi|gujarati|rajasthani|urdu|desi)\b/i;

function detectNonLatinScriptCode(text: string): string | null {
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (/[\u0A00-\u0A7F]/.test(text)) return 'pa';
  if (/[\u0600-\u06FF]/.test(text)) return 'ur';
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te';
  if (/[\u0C80-\u0CFF]/.test(text)) return 'kn';
  if (/[\u0D00-\u0D7F]/.test(text)) return 'ml';
  if (/[\u0980-\u09FF]/.test(text)) return 'bn';
  if (/[\u4E00-\u9FFF]/.test(text)) return 'zh';
  if (/[\u3040-\u30FF]/.test(text)) return 'ja';
  if (/[\uAC00-\uD7AF]/.test(text)) return 'ko';
  return null;
}

export function hasWesternLanguageContradiction(track?: Track | null): boolean {
  if (!track) return false;
  const titleAlbum = `${track.title ?? ''} ${track.album ?? ''}`;
  if (detectNonLatinScriptCode(`${titleAlbum} ${track.artist ?? ''}`)) return false;
  const titleLang = inferLanguageCode(titleAlbum);
  if (titleLang !== 'en' && titleLang !== 'unknown') return false;

  const genreText = `${track.genre ?? ''} ${(track.genres ?? []).join(' ')}`;
  const hasWesternEvidence =
    WESTERN_ENGLISH_ARTIST_RX.test(track.artist ?? '') ||
    WESTERN_SUBGENRE_MARKER_RX.test(genreText);
  if (!hasWesternEvidence) return false;

  const rawLang = (track.language ?? '').trim().toLowerCase();
  const parsedLang = rawLang ? inferLanguageCode(rawLang) : 'unknown';
  const hasPoisonedIndicLang = parsedLang !== 'en' && parsedLang !== 'unknown';
  const hasPoisonedIndicGenre = INDIC_GENRE_OR_LANG_RX.test(genreText);
  return hasPoisonedIndicLang || hasPoisonedIndicGenre;
}

function getTrackLanguage(track: Track): string {
  const scriptLang = detectNonLatinScriptCode(
    `${track.title ?? ''} ${track.artist ?? ''} ${track.album ?? ''}`
  );
  if (scriptLang) return scriptLang;

  // Detect unmistakable Hinglish/Punjabi track titles/artists even when providers tag them "english"
  const titleAlbumLang = inferLanguageCode(
    `${track.title ?? ''} ${track.album ?? ''}`
  );
  if (titleAlbumLang !== 'en' && titleAlbumLang !== 'unknown') {
    return titleAlbumLang;
  }

  const artistLang = inferLanguageCode(track.artist ?? '');
  if (artistLang !== 'en' && artistLang !== 'unknown') {
    return artistLang;
  }

  if (hasWesternLanguageContradiction(track)) {
    return 'en';
  }

  const meta = readOptionalTrackMeta(track);
  if (meta.languageHint) {
    return inferLanguageCode(meta.languageHint);
  }
  const text = `${track.title ?? ''} ${track.artist ?? ''} ${track.album ?? ''} ${track.genre ?? ''}`;
  const code = inferLanguageCode(text);
  if (code !== 'en') return code;
  // inferLanguageCode falls back to 'en' for any Latin text ("Channa Mereya" included),
  // so call a Latin track with zero Indic/foreign markers English when a real Western catalog
  // signal (artist credit, catalog genre tag, Apple catalog ID, or English phrasing) is present.
  const combinedText = `${track.title ?? ''} ${track.artist ?? ''} ${track.album ?? ''} ${track.genre ?? ''} ${(track.genres ?? []).join(' ')}`;
  const isAppleGlobalCatalogTrack =
    track.id.startsWith('apple-song-') ||
    /\b(apple\s*music|official\s*global\s*catalog)\b/i.test(track.sourceLabel ?? '');
  const hasRealCatalogGenre =
    Boolean(
      track.genre &&
        !/^(online stream|worldwide|global stream|music|unknown|single|album|youtube music|youtube music radio)$/i.test(
          track.genre.trim()
        )
    ) ||
    (track.genres ?? []).some(
      (g) =>
        !/^(online stream|worldwide|global stream|music|unknown|single|album|youtube music|youtube music radio)$/i.test(
          g.trim()
        )
    );
  const hasNoIndicOrForeignMarker = !INDIC_GENRE_OR_LANG_RX.test(combinedText);
  const looksEnglish =
    WESTERN_ENGLISH_ARTIST_RX.test(track.artist ?? '') ||
    (hasNoIndicOrForeignMarker && (isAppleGlobalCatalogTrack || hasRealCatalogGenre)) ||
    /\b(english|the|you|your|my|me|we|us|is|are|was|were|be|of|for|with|from|into|out|in|on|at|to|and|or|but|don'?t|can'?t|won'?t|i'?m|it'?s|that'?s|wish|robbery|goosebumps|blood|pain|life|world|time|dead|fall)\b/i.test(
      `${track.title ?? ''} ${track.genre ?? ''}`
    );
  return looksEnglish ? 'en' : 'unknown';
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

  const titleAndArtist = `${title} ${artist}`;
  if (AI_TITLE_OR_ARTIST_PATTERNS.some((rx) => rx.test(titleAndArtist))) {
    return true;
  }

  const combined = `${title} ${artist} ${album} ${genre} ${track.sourceLabel || ''} ${track.format || ''}`;
  if (AI_AND_FAKE_PATTERNS.some((rx) => rx.test(combined))) {
    return true;
  }

  if (album && STOCK_ALBUM_PATTERNS.some((rx) => rx.test(album))) {
    return true;
  }

  const normalizedBareTitle = title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (GENERIC_GENRE_STOCK_TITLES.has(normalizedBareTitle)) {
    return true;
  }
  if (GENERIC_GENRE_SUFFIX_PATTERN.test(title) || GENERIC_GENRE_FILLER_TITLE_PATTERN.test(title)) {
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
  const parts = splitArtistCreditsList(rawArtist, {
    includeSlash: true,
    includeWith: true,
    includeAnd: true,
    includeVs: true,
  });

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
  strictRelevance = false,
  minSimilarity = DEFAULT_MIN_SIMILARITY
): boolean {
  if (!candidateTrack || isAiOrJunkTrack(candidateTrack)) return false;
  if (!anchorTrack || isAiOrJunkTrack(anchorTrack)) return true;

  const evaluation = evaluateMusicalMatch(
    anchorTrack,
    candidateTrack,
    DEFAULT_VIBE_WEIGHTS,
    strictRelevance ? minSimilarity : 0.4
  );
  if (strictRelevance) {
    return hasStrongMusicalEvidence(anchorTrack, candidateTrack, evaluation);
  }
  return (
    evaluation.tier !== 'unknown' &&
    evaluation.similarity >= 0.4 &&
    !evaluation.rejectionReason?.startsWith('vibe_clash') &&
    !evaluation.rejectionReason?.startsWith('genre_clash') &&
    !evaluation.rejectionReason?.startsWith('audio_feature_clash') &&
    !evaluation.rejectionReason?.startsWith('language_mismatch')
  );
}

export function scoreUniversalCandidate(
  candidate: Track,
  ctx: UniversalRankingContext
): number {
  if (!candidate || isAiOrJunkTrack(candidate)) return -9999;
  if (ctx.failedStreamIds?.has(candidate.id)) return -9999;
  if (ctx.bannedIds?.includes(candidate.id)) return -9999;

  const mode = ctx.recommendationMode ?? 'auto_queue';
  const isRadioMode = mode === 'song_radio';
  let score = 40;
  const seed = ctx.currentTrack ?? ctx.anchorTrack ?? null;
  const candTitleKey = normalizeSongTitleKey(candidate.title ?? '');
  const candArtistKey = normalizeArtistKey(candidate.artist ?? '');
  const candProfile = buildSongProfile(
    candidate,
    candArtistKey ? ctx.artistKnowledge?.[candArtistKey] : undefined
  );

  if (seed) {
    const seedArtistKey = normalizeArtistKey(seed.artist ?? '');
    const seedProfile = buildSongProfile(
      seed,
      seedArtistKey ? ctx.artistKnowledge?.[seedArtistKey] : undefined
    );
    const evaluation = evaluateMusicalMatch(
      seed,
      candidate,
      DEFAULT_VIBE_WEIGHTS,
      isRadioMode ? 0.5 : DEFAULT_MIN_SIMILARITY,
      ctx.artistKnowledge
    );
    const similarity = evaluation.tier === 'unknown' ? 0.35 : evaluation.similarity;

    // Primary driver: Auto Queue leans slightly closer on direct similarity; Song Radio blends musical discovery
    score += similarity * (isRadioMode ? 76 : 90);

    const taxonomy = compareMusicalTaxonomy(seedProfile, candProfile);
    if (taxonomy.exactSubgenreMatch) {
      score += 10;
    } else if (taxonomy.adjacentSubgenreMatch) {
      score += isRadioMode ? 10 : 5;
    }

    if (
      seedProfile.regionalScene.value &&
      candProfile.regionalScene.value &&
      seedProfile.regionalScene.value === candProfile.regionalScene.value
    ) {
      score += 6;
    }

    if (seedProfile.releaseYear.value !== null && candProfile.releaseYear.value !== null) {
      const yrDiff = Math.abs(seedProfile.releaseYear.value - candProfile.releaseYear.value);
      if (yrDiff <= 6) score += 10;
      else if (yrDiff <= 12) score += 3;
      else if (yrDiff >= 16) score -= 18;
    }

    const seedMeta = readOptionalTrackMeta(seed);
    const candMeta = readOptionalTrackMeta(candidate);
    const seedVibe = inferTrackVibe(seed);
    const candVibe = inferTrackVibe(candidate);
    const clashes = isClashingVibePair(seedVibe, candVibe) || isAudioFeatureClash(seedMeta, candMeta);
    if (clashes) {
      score -= strictPenalty(ctx.strictRelevance);
    }

    // In Song Radio, favor discovering compatible related/new artists over same-artist dominance
    if (seedArtistKey && candArtistKey === seedArtistKey) {
      score += isRadioMode ? 1 : ctx.preferDiscovery ? 2 : 5;
    } else if (candArtistKey && isRadioMode && !clashes) {
      score += 8;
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

    if (candidate.recommendationOrigin === 'yt_radio') {
      score += 5;
    }

    if (ctx.strictRelevance && !evaluation.accepted) {
      score -= 25;
    }
  }

  const tasteEval = evaluateTasteAlignment(candProfile, ctx.tasteModel, ctx.flowStats);
  if (tasteEval.score > 0) {
    score += tasteEval.score * (isRadioMode ? 14 : 18);
  } else if (tasteEval.isRepeatedlySkipped) {
    score -= 28;
  }

  if (ctx.favoriteIds?.includes(candidate.id)) {
    score += 12;
  }

  const stats = ctx.flowStats?.[candidate.id];
  if (stats && !ctx.tasteModel) {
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
    score -= isRadioMode ? 14 : ctx.preferDiscovery ? 10 : 5;
  }

  if (candidate.audioUrl?.startsWith('http') || candidate.ytVideoId) {
    score += 5;
  }

  return score;
}

function strictPenalty(strictRelevance?: boolean): number {
  return strictRelevance ? 45 : 28;
}

function formatRecommendationExplanation(
  evaluation: MusicalMatchEvaluation,
  seed: Track,
  candidate: Track,
  seedProfile: SongProfile,
  candProfile: SongProfile,
  ctx: UniversalRankingContext
): string {
  const mode = ctx.recommendationMode ?? 'auto_queue';
  const tags: string[] = [];

  if (evaluation.matchedCharacteristics.includes('subgenre')) {
    const sg = candProfile.subgenres.value?.[0];
    tags.push(sg ? `Similar subgenre (${sg})` : 'Similar subgenre');
  } else if (evaluation.matchedCharacteristics.includes('style')) {
    tags.push('Similar musical style');
  }
  if (evaluation.audioMatchCount >= 2) {
    tags.push('Similar audio characteristics');
  }
  if (evaluation.matchedCharacteristics.some((c) => c.startsWith('mood:'))) {
    tags.push('Similar mood');
  }
  if (evaluation.matchedCharacteristics.includes('era') && candProfile.era.value) {
    tags.push(`Same musical era (${candProfile.era.value})`);
  }

  const seedArtist = normalizeArtistKey(seed.artist ?? '');
  const candArtist = normalizeArtistKey(candidate.artist ?? '');
  if (seedArtist && candArtist && seedArtist !== candArtist) {
    const tasteEval = evaluateTasteAlignment(candProfile, ctx.tasteModel, ctx.flowStats);
    if (tasteEval.hasStrongPositiveAffinity) {
      tags.push('Based on listening history');
    } else if (
      candProfile.subgenres.value &&
      seedProfile.subgenres.value &&
      mode === 'song_radio'
    ) {
      tags.push('Related artist');
    }
  }

  if (tags.length === 0) {
    if (evaluation.matchedCharacteristics.includes('radio_graph')) {
      tags.push(mode === 'song_radio' ? 'Discover related music' : 'Related track radio');
    } else if (evaluation.matchedCharacteristics.includes('genre')) {
      tags.push('Similar musical style');
    }
  }

  const pct = Math.round(evaluation.similarity * 100);
  return tags.length > 0 ? `${tags.slice(0, 2).join(' • ')} (${pct}%)` : `${pct}% vibe match`;
}

export function learnArtistKnowledgeFromTracks(
  tracks: readonly Track[],
  existing: Record<string, ArtistKnowledgeRecord> = {}
): ArtistKnowledgeRecord[] {
  const updated = new Map<string, ArtistKnowledgeRecord>();
  const now = Date.now();

  for (const tr of tracks) {
    if (!tr || isAiOrJunkTrack(tr)) continue;
    const key = normalizeArtistKey(tr.artist ?? '');
    if (!key) continue;

    const prev = updated.get(key) ?? existing[key];
    const isWesternArtist =
      WESTERN_ENGLISH_ARTIST_RX.test(tr.artist ?? '') ||
      WESTERN_ENGLISH_ARTIST_RX.test(prev?.displayName ?? '') ||
      hasWesternLanguageContradiction(tr);
    const hasTitleIndic = Boolean(
      detectNonLatinScriptCode(`${tr.title ?? ''} ${tr.artist ?? ''} ${tr.album ?? ''}`) ||
        INDIC_GENRE_OR_LANG_RX.test(`${tr.title ?? ''} ${tr.album ?? ''}`)
    );
    const healPoisonedWestern = isWesternArtist && !hasTitleIndic;
    const isPoisonedIndicGenre = (val: string) =>
      healPoisonedWestern && (INDIC_GENRE_OR_LANG_RX.test(val) || /^regional indian$/i.test(val.trim()));

    const sanitizedPrev: ArtistKnowledgeRecord | undefined = prev
      ? {
          ...prev,
          genres: prev.genres.filter((g) => !isPoisonedIndicGenre(g)),
          subgenres: prev.subgenres.filter((sg) => !isPoisonedIndicGenre(sg)),
          regionalScene:
            healPoisonedWestern && /^(?:south_asian|punjabi_scene)$/i.test(prev.regionalScene ?? '')
              ? undefined
              : prev.regionalScene,
          language:
            healPoisonedWestern &&
            INDIC_GENRE_OR_LANG_RX.test(prev.language ?? '')
              ? 'english'
              : prev.language,
        }
      : undefined;

    const profile = buildSongProfile(tr, sanitizedPrev);
    const genreSet = new Set<string>([
      ...(sanitizedPrev?.genres ?? []),
      ...(profile.genres.value ?? []),
    ]);
    const subSet = new Set<string>([
      ...(sanitizedPrev?.subgenres ?? []),
      ...(profile.subgenres.value ?? []),
    ]);
    const relatedSet = new Set<string>([
      ...(sanitizedPrev?.relatedArtists ?? []),
      ...profile.featuredArtists,
    ]);

    const nextSamples = (prev?.sampleCount ?? 0) + 1;
    updated.set(key, {
      artistKey: key,
      displayName: prev?.displayName || tr.artist,
      genres: [...genreSet].slice(0, 8),
      subgenres: [...subSet].slice(0, 10),
      regionalScene: sanitizedPrev?.regionalScene || profile.regionalScene.value || undefined,
      language:
        healPoisonedWestern
          ? 'english'
          : sanitizedPrev?.language || profile.language.value || undefined,
      relatedArtists: [...relatedSet].slice(0, 16),
      sampleCount: nextSamples,
      confidence: Math.min(0.92, 0.45 + nextSamples * 0.08),
      updatedAt: now,
    });
  }

  return [...updated.values()];
}

export function rankUniversalRecommendations(ctx: UniversalRankingContext): Track[] {
  const limit = ctx.limit ?? 12;
  const mode = ctx.recommendationMode ?? 'auto_queue';
  const seed = ctx.currentTrack ?? ctx.anchorTrack ?? null;
  const minSimilarity = ctx.minSimilarity ?? (mode === 'song_radio' ? 0.5 : DEFAULT_MIN_SIMILARITY);
  const seedTitleKey = seed ? normalizeSongTitleKey(seed.title ?? '') : '';
  const seedArtistKey = seed ? normalizeArtistKey(seed.artist ?? '') : '';
  const seedProfile = seed
    ? buildSongProfile(seed, seedArtistKey ? ctx.artistKnowledge?.[seedArtistKey] : undefined)
    : null;

  const seenIds = new Set<string>();
  const acceptedCanonicalTracks: Track[] = [];
  const seenCanonicalKeys = new Set<string>();
  const primaryPool: Track[] = [];
  const fallbackPool: Track[] = [];
  const now = Date.now();

  for (const item of ctx.candidatePool) {
    if (!item || !item.id || isAiOrJunkTrack(item)) continue;
    if (seed && (item.id === seed.id || areCanonicalDuplicates(seed, item))) continue;
    if (ctx.failedStreamIds?.has(item.id) || ctx.bannedIds?.includes(item.id)) continue;
    if (seenIds.has(item.id)) continue;

    const canonical = buildCanonicalIdentity(item);
    const titleKey = normalizeSongTitleKey(item.title ?? '');
    if (seedTitleKey && titleKey && titleKey === seedTitleKey && canonical.version === seedProfile?.version) {
      continue;
    }
    if (seenCanonicalKeys.has(canonical.canonicalKey)) continue;
    if (acceptedCanonicalTracks.some((ex) => areCanonicalDuplicates(item, ex))) continue;

    seenIds.add(item.id);
    seenCanonicalKeys.add(canonical.canonicalKey);

    const alreadyPlayed =
      Boolean(ctx.sessionPlayedIds?.has(item.id)) ||
      Boolean(titleKey && ctx.sessionPlayedTitles?.has(titleKey));
    if (alreadyPlayed) {
      if (seed) {
        pushRecommendationDiagnostic({
          seedId: seed.id,
          seedTitle: seed.title,
          seedArtist: seed.artist,
          candidateId: item.id,
          candidateTitle: item.title,
          candidateArtist: item.artist,
          source: item.sourceLabel || item.genre || 'catalog',
          availableFeatures: readAvailableFeatureList(readOptionalTrackMeta(item)),
          similarity: 0,
          evidenceWeight: 0,
          tier: 'unknown',
          matchedCharacteristics: [],
          accepted: false,
          rejectionReason: 'duplicate_or_recently_played',
          timestamp: now,
        });
      }
      continue;
    }

    if (seed && seedProfile) {
      const candArtistKey = normalizeArtistKey(item.artist ?? '');
      const candProfile = buildSongProfile(
        item,
        candArtistKey ? ctx.artistKnowledge?.[candArtistKey] : undefined
      );
      const evaluation = evaluateMusicalMatch(
        seed,
        item,
        DEFAULT_VIBE_WEIGHTS,
        minSimilarity,
        ctx.artistKnowledge
      );
      // Guard session continuity against jarring swings from original user anchor
      const anchorClash =
        ctx.anchorTrack && ctx.anchorTrack.id !== seed.id
          ? isClashingVibePair(inferTrackVibe(ctx.anchorTrack), inferTrackVibe(item)) ||
            isAudioFeatureClash(readOptionalTrackMeta(ctx.anchorTrack), readOptionalTrackMeta(item))
          : false;
      const directMusicalClash = /(?:vibe_clash|audio_feature_clash|genre_clash)/i.test(
        evaluation.rejectionReason ?? ''
      );

      const hasIndependentEvidence =
        !ctx.strictRelevance ||
        hasStrongMusicalEvidence(seed, item, evaluation, ctx.artistKnowledge);
      const accepted = hasIndependentEvidence && !anchorClash && !directMusicalClash;
      const reason = anchorClash
        ? 'session_anchor_vibe_clash'
        : directMusicalClash
          ? evaluation.rejectionReason
        : !hasIndependentEvidence
          ? 'insufficient_independent_similarity_evidence'
          : evaluation.rejectionReason;

      pushRecommendationDiagnostic({
        seedId: seed.id,
        seedTitle: seed.title,
        seedArtist: seed.artist,
        candidateId: item.id,
        candidateTitle: item.title,
        candidateArtist: item.artist,
        source: item.sourceLabel || item.genre || 'catalog',
        availableFeatures: readAvailableFeatureList(readOptionalTrackMeta(item)),
        similarity: Number(evaluation.similarity.toFixed(3)),
        evidenceWeight: Number(evaluation.evidenceWeight.toFixed(3)),
        tier: evaluation.tier,
        matchedCharacteristics: evaluation.matchedCharacteristics,
        accepted,
        rejectionReason: accepted ? undefined : reason,
        timestamp: now,
      });

      if (!accepted) {
        if (
          !ctx.strictRelevance &&
          !anchorClash &&
          !reason?.startsWith('vibe_clash') &&
          !reason?.startsWith('genre_clash') &&
          !reason?.startsWith('audio_feature_clash') &&
          !reason?.startsWith('language_mismatch') &&
          !reason?.startsWith('unknown_similarity')
        ) {
          fallbackPool.push(item);
        }
        continue;
      }

      acceptedCanonicalTracks.push(item);
      const reasonSummary = formatRecommendationExplanation(
        evaluation,
        seed,
        item,
        seedProfile,
        candProfile,
        ctx
      );
      primaryPool.push({
        ...item,
        smartReason: reasonSummary || item.smartReason,
      });
    } else {
      acceptedCanonicalTracks.push(item);
      primaryPool.push(item);
    }
  }

  primaryPool.sort((a, b) => scoreUniversalCandidate(b, ctx) - scoreUniversalCandidate(a, ctx));

  // Quality over quantity: never pad strict recommendations with rejected or repeated songs
  const sourceList = ctx.strictRelevance
    ? primaryPool
    : primaryPool.length > 0
      ? primaryPool
      : fallbackPool.sort((a, b) => scoreUniversalCandidate(b, ctx) - scoreUniversalCandidate(a, ctx));

  // Enforce per-artist variety cap, honor already-queued upcoming artists, and prevent back-to-back artist streaks
  const diversified: Track[] = [];
  const artistCounts = new Map<string, number>(seedArtistKey ? [[seedArtistKey, 1]] : []);
  let lastPickedArtistKey = seedArtistKey;
  for (const existingTrack of ctx.existingUpcomingTracks ?? []) {
    const existingArtistKey = normalizeArtistKey(existingTrack.artist ?? '');
    if (existingArtistKey) {
      artistCounts.set(existingArtistKey, (artistCounts.get(existingArtistKey) ?? 0) + 1);
      lastPickedArtistKey = existingArtistKey;
    }
  }
  const hasDifferentArtistCandidate = sourceList.some((item) => {
    const k = normalizeArtistKey(item.artist ?? '') || item.id;
    return Boolean(k && k !== seedArtistKey);
  });
  const maxArtistCap = 2;
  const seedArtistCap = hasDifferentArtistCandidate ? maxArtistCap : maxArtistCap + 1;
  const remaining = [...sourceList];

  while (remaining.length > 0 && diversified.length < limit) {
    let pickIdx = remaining.findIndex((item) => {
      const aKey = normalizeArtistKey(item.artist ?? '') || item.id;
      const cap = aKey === seedArtistKey ? seedArtistCap : maxArtistCap;
      return (artistCounts.get(aKey) ?? 0) < cap && aKey !== lastPickedArtistKey;
    });
    if (pickIdx === -1) {
      pickIdx = remaining.findIndex((item) => {
        const aKey = normalizeArtistKey(item.artist ?? '') || item.id;
        const cap = aKey === seedArtistKey ? seedArtistCap : maxArtistCap;
        return (artistCounts.get(aKey) ?? 0) < cap;
      });
    }
    if (pickIdx === -1) break;

    const [picked] = remaining.splice(pickIdx, 1);
    const pickedArtistKey = normalizeArtistKey(picked.artist ?? '') || picked.id;
    artistCounts.set(pickedArtistKey, (artistCounts.get(pickedArtistKey) ?? 0) + 1);
    lastPickedArtistKey = pickedArtistKey;
    diversified.push(picked);
  }

  return diversified.slice(0, limit);
}
}
