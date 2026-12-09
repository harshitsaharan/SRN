import type { FlowTrackStats, Track } from '../types/music';
import {
  buildSongProfile,
  compareMusicalTaxonomy,
  type ArtistKnowledgeRecord,
} from './musicIntelligenceProfile.ts';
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
  historyTracks?: readonly Track[];
  recentIds?: readonly string[];
  favoriteIds?: readonly string[];
  bannedIds?: readonly string[];
  flowStats?: Record<string, FlowTrackStats>;
  tasteModel?: unknown;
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
  /\b(nursery\s*rhymes?|abc\s*song|for\s*kids|kids\s*songs?|songs?\s*for\s*(?:kids|children|toddlers|babies)|children'?s\s*(?:song|music|rhymes?)|phonics\s*song|baby\s*shark|wheels\s*on\s*the\s*bus|twinkle\s*twinkle|johny\s*johny|old\s*macdonald|toddler\s*songs?|preschool\s*songs?|kindergarten\s*songs?|lullaby\s*for\s*babies)\b/i,
  /\b(compilation|megamix|nonstop|non-stop|best\s*of|top\s*100|top\s*50|1\s*hour|2\s*hour|3\s*hour|hour\s*loop|gaming\s*(hip[\s-]?hop|music|mix)|hip[\s-]?hop\s*exercise)\b/i,
  /\b(slowed\s*\+\s*reverb|sped\s*up|nightcore|8d\s*audio|bass\s*boost(?:ed)?)\b/i,
  /\b(sonubanga|your\s*fake\s*friends)\b/i,
];

const AI_TITLE_OR_ARTIST_PATTERNS: RegExp[] = [/\bglobal\s*music\s*catalog\b/i];

const AI_ARTIST_NAME_PATTERNS: RegExp[] = [
  /\b(ai\s+music|ai\s+songs|ai\s+covers|ai\s+artist|ai\s+singer|ai\s+records|ai\s+lab|suno\s+ai)\b/i,
  /^memiixyz$/i,
  /^ai\s+[-–—:|]/i,
  /[-–—:|]\s*ai$/i,
  /\b(infraction(\s*music)?|331\s*music|alec\s*koff|audio\s*jungle|epidemic\s*sound|bensound|kevin\s*macleod|no\s*copyright\s*sounds?|copyright[\s-]*free|royalty[\s-]*free|stock\s*music|production\s*music|background\s*music\s*library)\b/i,
  /\b(ticklecake|cocomelon|pinkfong|super\s*simple\s*songs|little\s*baby\s*bum|chuchu\s*tv|chu\s*chu\s*tv|dave\s*and\s*ava|kids\s*tv)\b/i,
  /^(?!.*\b(?:chill|lo[\s-]?fi|lofi)\b).*\b(?:beats|beatz)\b$/i,
  /\bbeats?\s*(?:by|prod\.?)\b|\bprod\.?\s*by\b|^\s*prod\.\s/i,
];

const STOCK_ALBUM_PATTERNS: RegExp[] = [
  /\b(workout\s+(?:gym\s+)?rock|sport\s+rock|gym\s+workout\s+music|royalty[\s-]*free|copyright[\s-]*free|no\s*copyright|stock\s*music|background\s*music)\b/i,
];

export const INDIC_GENRE_OR_LANG_RX =
  /\b(hindi|bollywood|punjabi|bhangra|sufi|qawwali|ghazal|bhajan|aarti|shabad|kirtan|desi|indian|urdu|tollywood|kollywood)\b/i;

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

export function normalizeArtistKey(artistName: string): string {
  const base = stripTrailingCollaborationSuffix(artistName ?? '') || artistName || '';
  const primary = splitArtistCreditsList(base)[0] ?? base;
  return primary
    .toLowerCase()
    .replace(/[\u0900-\u097F\u0A00-\u0A7F]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeSongTitleKey(title: string): string {
  return (title ?? '')
    .toLowerCase()
    .replace(/[\(\[\{][^)\]\}]*[\)\]\}]|[-–—|].*$/g, ' ')
    .replace(/[\u0900-\u097F\u0A00-\u0A7F]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function hasWesternLanguageContradiction(track: Track): boolean {
  const rec = track as unknown as Record<string, unknown>;
  const lang = typeof rec.language === 'string' ? rec.language.toLowerCase().trim() : '';
  const isExplicitWesternLang = ['en', 'english', 'es', 'spanish', 'fr', 'french', 'ko', 'korean'].includes(lang);
  if (!isExplicitWesternLang) return false;
  const combined = `${track.title ?? ''} ${track.artist ?? ''} ${track.genre ?? ''}`;
  return /[\u0900-\u097F\u0A00-\u0A7F]/.test(combined);
}

export function inferLanguageCode(track: Track): string {
  const rec = track as unknown as Record<string, unknown>;
  const rawLang = typeof rec.language === 'string' ? rec.language.toLowerCase().trim() : '';
  if (rawLang === 'hi' || rawLang === 'hindi' || rawLang === 'bollywood') return 'hi';
  if (rawLang === 'pa' || rawLang === 'punjabi') return 'pa';
  if (rawLang === 'ur' || rawLang === 'urdu') return 'ur';
  if (rawLang === 'en' || rawLang === 'english') return 'en';

  const combined = `${track.title ?? ''} ${track.artist ?? ''} ${track.genre ?? ''}`;
  if (
    /[\u0A00-\u0A7F]/.test(combined) ||
    /\b(punjabi|bhangra|waheguru|shabad|sidhu moose wala|karan aujla|diljit dosanjh|ap dhillon)\b/i.test(
      combined
    )
  ) {
    return 'pa';
  }
  if (
    /[\u0900-\u097F]/.test(combined) ||
    /\b(hindi|bollywood|arijit singh|shreya ghoshal|atif aslam|jubin nautiyal|bhajan|aarti)\b/i.test(
      combined
    )
  ) {
    return 'hi';
  }
  if (/[a-zA-Z]/.test(combined) && !INDIC_GENRE_OR_LANG_RX.test(combined)) {
    return 'en';
  }
  return 'unknown';
}

export function isAiOrJunkTrack(track: Track): boolean {
  const title = (track.title ?? '').trim();
  const artist = (track.artist ?? '').trim();
  const album = ((track as unknown as Record<string, unknown>).album as string | undefined) ?? '';
  const hay = `${title} ${artist} ${album}`;

  if (AI_AND_FAKE_PATTERNS.some((rx) => rx.test(hay))) return true;
  if (AI_TITLE_OR_ARTIST_PATTERNS.some((rx) => rx.test(`${title} ${artist}`))) return true;
  if (AI_ARTIST_NAME_PATTERNS.some((rx) => rx.test(artist))) return true;
  if (STOCK_ALBUM_PATTERNS.some((rx) => rx.test(album))) return true;
  return false;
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
  const metaAndGenreText = `${track.genre ?? ''} ${genreText} ${meta.moodText}`.trim();

  if (DEVOTIONAL_SUFI_RX.test(metaAndGenreText)) return 'devotional_sufi';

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
      meta.danceabilityValue !== null &&
      meta.danceabilityValue >= 0.56 &&
      (meta.acousticnessValue === null || meta.acousticnessValue < 0.45)
    ) {
      return 'party_hype';
    }
    if (meta.energyValue <= 0.44) return 'chill_lofi';
  }

  if (meta.energyValue !== null) {
    if (
      meta.energyValue >= 0.72 &&
      meta.danceabilityValue !== null &&
      meta.danceabilityValue >= 0.55 &&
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

  if (HIPHOP_URBAN_RX.test(genreText)) return 'hiphop_urban';
  if (SAD_EMOTIONAL_RX.test(metaAndGenreText)) return 'sad';
  if (ROMANTIC_RX.test(metaAndGenreText)) return 'romantic';
  if (CHILL_LOFI_RX.test(metaAndGenreText)) return 'chill_lofi';
  if (PARTY_HYPE_RX.test(metaAndGenreText)) return 'party_hype';

  const titleText = track.title ?? '';
  if (!/\b(remix|cover|instrumental|karaoke|slowed|sped\s*up)\b/i.test(titleText)) {
    if (DEVOTIONAL_SUFI_RX.test(titleText)) return 'devotional_sufi';
    if (SAD_EMOTIONAL_RX.test(titleText)) return 'sad';
    if (ROMANTIC_RX.test(titleText)) return 'romantic';
    if (CHILL_LOFI_RX.test(titleText)) return 'chill_lofi';
    if (HIPHOP_URBAN_RX.test(titleText)) return 'hiphop_urban';
    if (PARTY_HYPE_RX.test(titleText)) return 'party_hype';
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

  if (seedMeta.energyValue !== null && candMeta.energyValue !== null) {
    const energySim = Math.max(0, 1 - Math.abs(seedMeta.energyValue - candMeta.energyValue));
    weightedScore += energySim * weights.energy;
    weightSum += weights.energy;
    audioMatchCount++;
    if (energySim >= 0.68) matchedCharacteristics.push('energy');
  }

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

  if (seedProfile.releaseYear.value !== null && candProfile.releaseYear.value !== null) {
    const yearDiff = Math.abs(seedProfile.releaseYear.value - candProfile.releaseYear.value);
    const eraSim =
      yearDiff <= 6 ? 0.95 : yearDiff <= 12 ? 0.72 : yearDiff <= 22 ? 0.45 : 0.15;
    const eraWeight = 0.08;
    weightedScore += eraSim * eraWeight;
    weightSum += eraWeight;
    if (eraSim >= 0.72) matchedCharacteristics.push('era');
  }

  const isSameArtist = Boolean(seedArtistKey && seedArtistKey === candArtistKey);
  if (isSameArtist) {
    const artistWeight = 0.18;
    weightedScore += 0.88 * artistWeight;
    weightSum += artistWeight;
    matchedCharacteristics.push('artist');
  }

  if (candidate.recommendationOrigin === 'yt_radio') {
    const collabWeight = 0.08;
    weightedScore += 0.65 * collabWeight;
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

  const rawSim = weightedScore / weightSum;
  let similarity =
    audioMatchCount === 0
      ? isSameArtist || taxonomy.exactSubgenreMatch || taxonomy.adjacentSubgenreMatch
        ? Math.min(0.8, rawSim * 0.9)
        : candMeta.genres.size === 0
          ? Math.min(0.6, rawSim * 0.72)
          : Math.min(0.74, rawSim * 0.85)
      : rawSim;

  if (taxonomy.hasEvidence && taxonomy.score < 0.2) {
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

  if (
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
  const seedLang = inferLanguageCode(seed);
  const candLang = inferLanguageCode(candidate);
  const languageDiffers =
    seedLang !== 'unknown' &&
    candLang !== 'unknown' &&
    seedLang !== candLang &&
    !areRelatedIndicLanguages(seedLang, candLang);

  if (languageDiffers) {
    const hasVerifiedCrossSignal =
      (audioMatchCount >= 2 && clampedSim >= 0.64) ||
      (audioMatchCount === 0 &&
        clampedSim >= 0.74 &&
        seedVibe === candVibe &&
        seedVibe !== 'melodic_general');
    if (!hasVerifiedCrossSignal) {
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

export function isMusicallyCoherent(
  seed?: Track | null,
  candidate?: Track | null,
  strict = true,
  artistKnowledge?: Record<string, ArtistKnowledgeRecord>
): boolean {
  if (!seed || !candidate) return true;
  if (seed.id === candidate.id) return true;
  if (isAiOrJunkTrack(candidate)) return false;

  const evalRes = evaluateMusicalMatch(
    seed,
    candidate,
    DEFAULT_VIBE_WEIGHTS,
    strict ? DEFAULT_MIN_SIMILARITY : 0.42,
    artistKnowledge
  );

  if (!evalRes.accepted) return false;
  if (strict) {
    return hasStrongMusicalEvidence(seed, candidate, evalRes);
  }
  return true;
}

export function scoreUniversalCandidate(
  candidate: Track,
  context: Omit<UniversalRankingContext, 'candidatePool'>
): number {
  const seed = context.currentTrack ?? context.anchorTrack;
  if (!seed) return 50;
  if (isAiOrJunkTrack(candidate)) return -1000;

  const evalRes = evaluateMusicalMatch(
    seed,
    candidate,
    DEFAULT_VIBE_WEIGHTS,
    context.minSimilarity ?? DEFAULT_MIN_SIMILARITY,
    context.artistKnowledge
  );

  const seedVibe = inferTrackVibe(seed);
  const candVibe = inferTrackVibe(candidate);
  const vibeCompat = getVibeCompatibilityScore(seedVibe, candVibe);
  const sameArtist =
    normalizeArtistKey(seed.artist ?? '') !== '' &&
    normalizeArtistKey(seed.artist ?? '') === normalizeArtistKey(candidate.artist ?? '');

  let score = evalRes.similarity * 100 + vibeCompat;
  if (sameArtist) score += 14;
  if (context.favoriteIds?.includes(candidate.id)) score += 10;
  if (context.recentIds?.includes(candidate.id)) score -= 18;
  if (context.sessionPlayedIds?.has(candidate.id)) score -= 35;
  if (context.failedStreamIds?.has(candidate.id)) score -= 80;
  if (context.bannedIds?.includes(candidate.id)) score -= 500;
  if (!evalRes.accepted) score -= 28;

  return score;
}

export function rankUniversalRecommendations(context: UniversalRankingContext): Track[] {
  const activeSeed = context.currentTrack ?? context.anchorTrack;
  const banned = new Set(context.bannedIds ?? []);
  const recent = new Set(context.recentIds ?? []);
  const sessionPlayed = context.sessionPlayedIds ?? new Set<string>();
  const failedIds = context.failedStreamIds ?? new Set<string>();
  const minSim = context.minSimilarity ?? DEFAULT_MIN_SIMILARITY;
  const seedVibe = activeSeed ? inferTrackVibe(activeSeed) : 'melodic_general';

  const scored: { track: Track; score: number }[] = [];

  for (const cand of context.candidatePool) {
    if (!cand?.id || (activeSeed && cand.id === activeSeed.id)) continue;
    if (banned.has(cand.id) || failedIds.has(cand.id)) continue;
    if (sessionPlayed.has(cand.id)) continue;
    if (isAiOrJunkTrack(cand)) continue;

    if (!activeSeed) {
      scored.push({ track: cand, score: recent.has(cand.id) ? 20 : 50 });
      continue;
    }

    const evalRes = evaluateMusicalMatch(
      activeSeed,
      cand,
      DEFAULT_VIBE_WEIGHTS,
      context.strictRelevance ? minSim : Math.max(0.35, minSim - 0.12),
      context.artistKnowledge
    );

    const candMeta = readOptionalTrackMeta(cand);
    const accepted = context.strictRelevance
      ? evalRes.accepted && hasStrongMusicalEvidence(activeSeed, cand, evalRes)
      : evalRes.accepted || evalRes.similarity >= 0.42;

    if (!accepted && context.strictRelevance) {
      pushRecommendationDiagnostic({
        seedId: activeSeed.id,
        seedTitle: activeSeed.title ?? '',
        seedArtist: activeSeed.artist ?? '',
        candidateId: cand.id,
        candidateTitle: cand.title ?? '',
        candidateArtist: cand.artist ?? '',
        source: cand.recommendationOrigin ?? 'pool',
        availableFeatures: readAvailableFeatureList(candMeta),
        similarity: evalRes.similarity,
        evidenceWeight: evalRes.evidenceWeight,
        tier: evalRes.tier,
        matchedCharacteristics: evalRes.matchedCharacteristics,
        accepted: false,
        rejectionReason: evalRes.rejectionReason ?? 'strict_relevance_rejected',
        timestamp: Date.now(),
      });
      continue;
    }

    const candVibe = inferTrackVibe(cand);
    const vibeBonus =
      seedVibe !== 'melodic_general' && candVibe === seedVibe
        ? 0.14
        : getVibeCompatibilityScore(seedVibe, candVibe) / 200;
    const recentPenalty = recent.has(cand.id) ? -0.22 : 0;
    const finalScore = evalRes.similarity + vibeBonus + recentPenalty;

    pushRecommendationDiagnostic({
      seedId: activeSeed.id,
      seedTitle: activeSeed.title ?? '',
      seedArtist: activeSeed.artist ?? '',
      candidateId: cand.id,
      candidateTitle: cand.title ?? '',
      candidateArtist: cand.artist ?? '',
      source: cand.recommendationOrigin ?? 'pool',
      availableFeatures: readAvailableFeatureList(candMeta),
      similarity: evalRes.similarity,
      evidenceWeight: evalRes.evidenceWeight,
      tier: evalRes.tier,
      matchedCharacteristics: evalRes.matchedCharacteristics,
      accepted: true,
      timestamp: Date.now(),
    });

    scored.push({ track: cand, score: finalScore });
  }

  scored.sort((a, b) => b.score - a.score);
  const limit = context.limit ?? scored.length;
  return scored.slice(0, limit).map((item) => item.track);
}

export function computeVibeSimilarityScore(
  seed: Track,
  candidate: Track,
  weights: Readonly<VibeWeights> = DEFAULT_VIBE_WEIGHTS,
  artistKnowledge?: Record<string, ArtistKnowledgeRecord>
): number {
  const evaluation = evaluateMusicalMatch(seed, candidate, weights, 0, artistKnowledge);
  if (evaluation.tier === 'unknown') return 0.35;
  return evaluation.similarity;
}

export function hasStrongMusicalEvidence(
  _seed: Track,
  _candidate: Track,
  evaluation: MusicalMatchEvaluation
): boolean {
  if (!evaluation.accepted) return false;
  if (evaluation.tier === 'high') return true;
  if (evaluation.audioMatchCount >= 1 && evaluation.similarity >= DEFAULT_MIN_SIMILARITY) {
    return true;
  }
  return evaluation.matchedCharacteristics.some((c) =>
    ['subgenre', 'style', 'artist', 'mood:'].some((prefix) => c.startsWith(prefix))
  );
}
