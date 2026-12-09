import type { Track } from '../types/music';
import {
  buildCanonicalIdentity,
  type ProviderIdMap,
  type TrackVersionKind,
} from './trackCanonicalizer.ts';

export type ConfidenceSource = 'verified' | 'provider' | 'inferred' | 'unavailable';

export interface AttributedField<T> {
  value: T | null;
  confidence: number; // 0..1
  source: ConfidenceSource;
}

export interface AudioCharacteristicsProfile {
  tempo: AttributedField<number>;
  energy: AttributedField<number>;
  valence: AttributedField<number>;
  danceability: AttributedField<number>;
  acousticness: AttributedField<number>;
  instrumentalness: AttributedField<number>;
  speechiness: AttributedField<number>;
}

export interface SongProfile {
  trackId: string;
  canonicalKey: string;
  providerIds: ProviderIdMap;
  title: string;
  normalizedTitle: string;
  primaryArtist: string;
  featuredArtists: string[];
  album: string;
  duration: number;
  releaseYear: AttributedField<number>;
  era: AttributedField<string>;
  language: AttributedField<string>;
  regionalScene: AttributedField<string>;
  version: TrackVersionKind;
  genres: AttributedField<string[]>;
  subgenres: AttributedField<string[]>;
  mood: AttributedField<string[]>;
  emotionalCharacter: AttributedField<string>;
  vocalStyle: AttributedField<string>;
  instrumentation: AttributedField<string[]>;
  productionStyle: AttributedField<string>;
  audioFeatures: AudioCharacteristicsProfile;
  overallConfidence: number;
  profiledAt: number;
}

export interface ArtistKnowledgeRecord {
  artistKey: string;
  displayName: string;
  genres: string[];
  subgenres: string[];
  regionalScene?: string;
  language?: string;
  relatedArtists: string[];
  sampleCount: number;
  confidence: number;
  updatedAt: number;
}

export interface SubgenreNode {
  id: string;
  parentGenre: string;
  adjacentSubgenres: readonly string[];
  keywords: readonly RegExp[];
  regionalScene?: string;
}

/**
 * Dynamic, extensible hierarchical musical classification taxonomy.
 * Maps specific subgenres to parent genres, adjacent subgenres, and scene markers
 * strictly from track/album/genre text and audio features (zero hardcoded artist lists).
 */
export const MUSICAL_TAXONOMY: readonly SubgenreNode[] = [
  {
    id: 'gangsta rap',
    parentGenre: 'hip-hop',
    adjacentSubgenres: ['west coast hip-hop', 'g-funk', 'hardcore hip-hop', 'east coast hip-hop'],
    keywords: [/\bgangsta\s*rap\b/i, /\bgangster\s*rap\b/i],
  },
  {
    id: 'west coast hip-hop',
    parentGenre: 'hip-hop',
    adjacentSubgenres: ['gangsta rap', 'g-funk', 'boom bap', 'hyphy'],
    keywords: [/\bwest[\s-]?coast\b/i, /\bcalifornia\s*rap\b/i],
    regionalScene: 'west_coast_us',
  },
  {
    id: 'g-funk',
    parentGenre: 'hip-hop',
    adjacentSubgenres: ['west coast hip-hop', 'gangsta rap', 'funk', 'r&b'],
    keywords: [/\bg[\s-]?funk\b/i],
    regionalScene: 'west_coast_us',
  },
  {
    id: 'east coast hip-hop',
    parentGenre: 'hip-hop',
    adjacentSubgenres: ['boom bap', 'hardcore hip-hop', 'gangsta rap', 'jazz rap'],
    keywords: [/\beast[\s-]?coast\b/i, /\bny\s*rap\b/i],
    regionalScene: 'east_coast_us',
  },
  {
    id: 'hardcore hip-hop',
    parentGenre: 'hip-hop',
    adjacentSubgenres: ['gangsta rap', 'east coast hip-hop', 'boom bap', 'drill'],
    keywords: [/\bhardcore\s*(?:hip[\s-]?hop|rap)\b/i],
  },
  {
    id: 'boom bap',
    parentGenre: 'hip-hop',
    adjacentSubgenres: ['east coast hip-hop', 'west coast hip-hop', 'jazz rap', 'conscious hip-hop'],
    keywords: [/\bboom[\s-]?bap\b/i, /\bgolden\s*era\b/i],
  },
  {
    id: 'trap',
    parentGenre: 'hip-hop',
    adjacentSubgenres: ['drill', 'melodic rap', 'southern hip-hop', 'emo rap'],
    keywords: [/\btrap\b/i, /\b808\b/i],
  },
  {
    id: 'drill',
    parentGenre: 'hip-hop',
    adjacentSubgenres: ['trap', 'hardcore hip-hop', 'uk drill'],
    keywords: [/\bdrill\b/i],
  },
  {
    id: 'emo rap',
    parentGenre: 'hip-hop',
    adjacentSubgenres: ['melodic rap', 'trap', 'trap metal', 'alternative rock', 'sad pop'],
    keywords: [/\bemo\s*rap\b/i, /\bsoundcloud\s*rap\b/i, /\balternative\s*rap\b/i],
  },
  {
    id: 'trap metal',
    parentGenre: 'hip-hop',
    adjacentSubgenres: ['emo rap', 'trap', 'hardcore hip-hop', 'drill'],
    keywords: [/\b(trap\s*metal|rage\s*rap|punk\s*rap|dark\s*trap)\b/i],
  },
  {
    id: 'desi hip-hop',
    parentGenre: 'hip-hop',
    adjacentSubgenres: ['boom bap', 'trap', 'punjabi rap', 'punjabi pop'],
    keywords: [/\bdesi\s*(?:hip[\s-]?hop|rap)\b/i, /\bhindi\s*rap\b/i, /\bindian\s*hip[\s-]?hop\b/i],
    regionalScene: 'south_asian',
  },
  {
    id: 'punjabi rap',
    parentGenre: 'hip-hop',
    adjacentSubgenres: ['desi hip-hop', 'bhangra', 'punjabi pop', 'trap'],
    keywords: [/\bpunjabi\s*(?:rap|hip[\s-]?hop|urban)\b/i],
    regionalScene: 'punjabi_scene',
  },
  {
    id: 'alternative',
    parentGenre: 'alternative',
    adjacentSubgenres: ['emo rap', 'trap metal', 'alternative rock', 'indie rock', 'sad pop'],
    keywords: [/\balternative\b(?!\s*rock\b)/i],
  },
  {
    id: 'alternative rock',
    parentGenre: 'rock',
    adjacentSubgenres: ['indie rock', 'grunge', 'progressive rock', 'post-punk', 'alternative'],
    keywords: [/\balternative\s*rock\b/i, /\balt[\s-]?rock\b/i],
  },
  {
    id: 'progressive rock',
    parentGenre: 'rock',
    adjacentSubgenres: ['alternative rock', 'psychedelic rock', 'art rock', 'jazz fusion'],
    keywords: [/\bprogressive\s*rock\b|\bprog\s*rock\b/i],
  },
  {
    id: 'indie rock',
    parentGenre: 'rock',
    adjacentSubgenres: ['alternative rock', 'indie pop', 'dream pop'],
    keywords: [/\bindie(?:\s*rock)?\b/i],
  },
  {
    id: 'heavy metal',
    parentGenre: 'metal',
    adjacentSubgenres: ['hard rock', 'thrash metal', 'nu metal', 'progressive rock'],
    keywords: [/\b(metal|heavy\s*metal|thrash|death\s*metal|metalcore|nu\s*metal)\b/i],
  },
  {
    id: 'synth-pop',
    parentGenre: 'pop',
    adjacentSubgenres: ['electropop', 'indie pop', 'dance pop', 'deep house'],
    keywords: [/\bsynth[\s-]?pop\b|\belectropop\b|\bnew\s*wave\b/i],
  },
  {
    id: 'sad pop',
    parentGenre: 'pop',
    adjacentSubgenres: ['indie pop', 'emo rap', 'contemporary r&b', 'acoustic pop'],
    keywords: [/\b(bedroom\s*pop|sad\s*pop|alt[\s-]?pop)\b/i],
  },
  {
    id: 'contemporary r&b',
    parentGenre: 'r&b',
    adjacentSubgenres: ['soul', 'neo-soul', 'g-funk', 'sad pop'],
    keywords: [/\b(r&b|rhythm\s*and\s*blues|rnb)\b/i],
  },
  {
    id: 'neo-soul',
    parentGenre: 'soul',
    adjacentSubgenres: ['contemporary r&b', 'jazz fusion', 'funk'],
    keywords: [/\bneo[\s-]?soul\b|\bsoul\b/i],
  },
  {
    id: 'deep house',
    parentGenre: 'electronic',
    adjacentSubgenres: ['techno', 'house', 'synth-pop', 'chillout'],
    keywords: [/\bdeep\s*house\b|\bhouse\b|\bedm\b/i],
  },
  {
    id: 'techno',
    parentGenre: 'electronic',
    adjacentSubgenres: ['deep house', 'drum and bass', 'trance', 'industrial'],
    keywords: [/\btechno\b|\btrance\b/i],
  },
  {
    id: 'drum and bass',
    parentGenre: 'electronic',
    adjacentSubgenres: ['techno', 'dubstep', 'breakbeat', 'jungle'],
    keywords: [/\b(drum\s*(?:&|and|n)\s*bass|dnb|jungle)\b/i],
  },
  {
    id: 'jazz fusion',
    parentGenre: 'jazz',
    adjacentSubgenres: ['jazz', 'progressive rock', 'neo-soul', 'funk'],
    keywords: [/\bjazz\s*fusion\b|\bacid\s*jazz\b|\bjazz\b/i],
  },
  {
    id: 'indian classical',
    parentGenre: 'classical',
    adjacentSubgenres: ['hindustani classical', 'carnatic', 'ghazal', 'sufi'],
    keywords: [/\b(indian\s*classical|hindustani|carnatic|raga|classical\s*vocal|sitar|tabla)\b/i],
    regionalScene: 'south_asian',
  },
  {
    id: 'sufi',
    parentGenre: 'regional indian',
    adjacentSubgenres: ['qawwali', 'ghazal', 'indian classical', 'bollywood'],
    keywords: [/\b(sufi|qawwali|ghazal|kalam)\b/i],
    regionalScene: 'south_asian',
  },
  {
    id: 'bollywood',
    parentGenre: 'regional indian',
    adjacentSubgenres: ['hindi pop', 'sufi', 'desi hip-hop', 'punjabi pop'],
    keywords: [/\b(bollywood|filmi|hindi\s*pop)\b/i],
    regionalScene: 'south_asian',
  },
  {
    id: 'punjabi pop',
    parentGenre: 'regional indian',
    adjacentSubgenres: ['bhangra', 'punjabi rap', 'bollywood', 'haryanvi'],
    keywords: [/\b(punjabi|bhangra)\b/i],
    regionalScene: 'punjabi_scene',
  },
  {
    id: 'classical',
    parentGenre: 'classical',
    adjacentSubgenres: ['indian classical', 'orchestral', 'piano solo', 'soundtrack'],
    keywords: [/\b(classical|symphony|concerto|sonata|baroque|orchestral|chamber)\b/i],
  },
  {
    id: 'country',
    parentGenre: 'country',
    adjacentSubgenres: ['folk', 'americana', 'acoustic rock'],
    keywords: [/\b(country|americana|bluegrass)\b/i],
  },
  {
    id: 'folk',
    parentGenre: 'folk',
    adjacentSubgenres: ['country', 'acoustic', 'singer-songwriter', 'indian classical'],
    keywords: [/\b(folk|singer[\s-]?songwriter)\b/i],
  },
  {
    id: 'reggae',
    parentGenre: 'reggae',
    adjacentSubgenres: ['dancehall', 'dub', 'afrobeats'],
    keywords: [/\b(reggae|dancehall|dub)\b/i],
  },
  {
    id: 'blues',
    parentGenre: 'blues',
    adjacentSubgenres: ['soul', 'jazz', 'rock', 'country'],
    keywords: [/\bblues\b/i],
  },
];

const BROAD_GENRE_PATTERNS: Array<{ genre: string; pattern: RegExp }> = [
  { genre: 'hip-hop', pattern: /\b(hip[\s-]?hop|rap|trap|drill|gangsta|boom[\s-]?bap|g[\s-]?funk)\b/i },
  { genre: 'rock', pattern: /\b(rock|grunge|punk|indie\s*rock|alternative)\b/i },
  { genre: 'pop', pattern: /\b(pop|synth[\s-]?pop|electropop|indie\s*pop)\b/i },
  { genre: 'r&b', pattern: /\b(r&b|rhythm\s*and\s*blues|rnb)\b/i },
  { genre: 'electronic', pattern: /\b(electronic|edm|house|techno|trance|dubstep|drum\s*and\s*bass|dnb|electro)\b/i },
  { genre: 'jazz', pattern: /\b(jazz|swing|bebop|bossa)\b/i },
  { genre: 'classical', pattern: /\b(classical|symphony|sonata|orchestral|hindustani|carnatic)\b/i },
  { genre: 'folk', pattern: /\b(folk|acoustic)\b/i },
  { genre: 'country', pattern: /\b(country|bluegrass|americana)\b/i },
  { genre: 'metal', pattern: /\b(metal|heavy\s*metal|metalcore|thrash)\b/i },
  { genre: 'reggae', pattern: /\b(reggae|dancehall|ska)\b/i },
  { genre: 'blues', pattern: /\bblues\b/i },
  { genre: 'soul', pattern: /\b(soul|funk|motown)\b/i },
  { genre: 'regional indian', pattern: /\b(bollywood|filmi|hindi|punjabi|bhangra|haryanvi|bhojpuri|tamil|telugu|sufi|ghazal)\b/i },
  { genre: 'soundtrack', pattern: /\b(soundtrack|ost|score)\b/i },
];

const IGNORE_PLACEHOLDER_GENRES = new Set([
  '',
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
  'english',
]);

function unavailable<T>(): AttributedField<T> {
  return { value: null, confidence: 0, source: 'unavailable' };
}

function clampUnit(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value > 1) return Math.max(0, Math.min(1, value / 100));
  return Math.max(0, Math.min(1, value));
}

function validTempo(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value <= 30 || value >= 260) return null;
  return Math.round(value * 10) / 10;
}

export function deriveEraFromYear(year?: number | null): string | null {
  if (!year || !Number.isFinite(year) || year < 1920 || year > 2035) return null;
  const decade = Math.floor(year / 10) * 10;
  return `${decade}s`;
}

export const WESTERN_ENGLISH_ARTIST_RX =
  /\b(kanye\s*west|ye\b|xxxtentacion|travis\s*scott|trippie\s*redd|lyrical\s*lemonade|jasiah|drake|eminem|kendrick\s*lamar|j\.?\s*cole|lil\s+(?:peep|wayne|uzi|baby|durk|yachty|tecca|nas\s*x)|juice\s*wrld|post\s*malone|playboi\s*carti|future|metro\s*boomin|21\s*savage|snoop\s*dogg|2pac|tupac|notorious\s*b\.?i\.?g|nicki\s*minaj|cardi\s*b|tyler,?\s*the\s*creator|frank\s*ocean|a\$ap\s*rocky|asap\s*rocky|taylor\s*swift|the\s*weeknd|justin\s*bieber|ariana\s*grande|billie\s*eilish|dua\s*lipa|ed\s*sheeran|coldplay|imagine\s*dragons|bruno\s*mars|sza|doja\s*cat|olivia\s*rodrigo|sabrina\s*carpenter|chappell\s*roan|charli\s*xcx|daft\s*punk|tame\s*impala|mgmt|disclosure|kaytranada|foster\s*the\s*people|eazy-?e|dr\.?\s*dre|warren\s*g|50\s*cent|pop\s*smoke|kid\s*cudi|mac\s*miller|childish\s*gambino|migos|offset|quavo|young\s*thug|gunna|rod\s*wave|polo\s*g|nba\s*youngboy|ski\s*mask|yeat|ken\s*carson|destroy\s*lonely|kid\s*laroi|iann\s*dior|denzel\s*curry|jack\s*harlow|central\s*cee|linkin\s*park|radiohead|nirvana|arctic\s*monkeys|chase\s+atlantic|don\s*toliver|baby\s*keem|070\s*shake|ty\s*dolla|pusha\s*t|joji|the\s*neighbourhood|cigarettes\s*after\s*sex|hanumankind)\b/i;

const MIP_WESTERN_ENGLISH_ARTIST_RX = WESTERN_ENGLISH_ARTIST_RX;

const MIP_WESTERN_SUBGENRE_RX =
  /\b(west\s*coast\s*hip[\s-]?hop|east\s*coast\s*hip[\s-]?hop|gangsta\s*rap|g[\s-]?funk|country|bluegrass|americana|grunge|heavy\s*metal|synth[\s-]?pop)\b/i;

const MIP_INDIC_RX =
  /\b(hindi|bollywood|filmi|punjabi|bhangra|haryanvi|bhojpuri|tamil|telugu|kannada|malayalam|bengali|marathi|gujarati|rajasthani|urdu|desi|zamana|zindagi|mohabbat|ishq|pyar|pyaar|dil|jatt|gabru|pind|yaari|mitran|akhiyan|qismat)\b|[\u0900-\u0D7F]/i;

function isPoisonedIndicForWesternTrack(track: Track): boolean {
  const titleAlbumArtist = `${track.title ?? ''} ${track.album ?? ''} ${track.artist ?? ''}`;
  if (MIP_INDIC_RX.test(titleAlbumArtist)) return false;
  const genreText = `${track.genre ?? ''} ${(track.genres ?? []).join(' ')}`;
  return MIP_WESTERN_ENGLISH_ARTIST_RX.test(track.artist ?? '') || MIP_WESTERN_SUBGENRE_RX.test(genreText);
}

export function buildSongProfile(
  track: Track,
  artistKnowledge?: ArtistKnowledgeRecord | null
): SongProfile {
  const canonical = buildCanonicalIdentity(track);
  const stripPoisonedIndic = isPoisonedIndicForWesternTrack(track);
  const rawGenreList = [
    ...(Array.isArray(track.genres) ? track.genres : []),
    track.genre ?? '',
  ]
    .map((g) => g.trim().toLowerCase())
    .filter((g) => Boolean(g) && !IGNORE_PLACEHOLDER_GENRES.has(g) && !(stripPoisonedIndic && MIP_INDIC_RX.test(g)));

  const trackSearchText = [
    track.title ?? '',
    track.album ?? '',
    ...rawGenreList,
    ...(track.moodTags ?? []),
  ].join(' ');
  // When a provider supplied a genre, use that as the genre authority instead of
  // letting a song or album title inject a second, unrelated genre.
  const genreSearchText = rawGenreList.length > 0
    ? [...rawGenreList, ...(track.moodTags ?? [])].join(' ')
    : trackSearchText;
  // Titles describe lyrics and stories often enough to be a poor mood classifier.
  const moodSearchText = [...rawGenreList, ...(track.moodTags ?? [])].join(' ');

  const detectedGenres = new Set<string>();
  const detectedSubgenres = new Set<string>();
  let regionalSceneVal: string | null = null;
  let genreSource: ConfidenceSource = 'unavailable';
  let genreConfidence = 0;

  if (rawGenreList.length > 0) {
    genreSource = 'provider';
    genreConfidence = 0.85;
  }

  for (const node of MUSICAL_TAXONOMY) {
    if (node.keywords.some((rx) => rx.test(genreSearchText))) {
      detectedSubgenres.add(node.id);
      detectedGenres.add(node.parentGenre);
      if (node.regionalScene && !regionalSceneVal) {
        regionalSceneVal = node.regionalScene;
      }
      if (genreSource === 'unavailable') {
        genreSource = 'inferred';
        genreConfidence = 0.62;
      }
    }
  }

  for (const entry of BROAD_GENRE_PATTERNS) {
    if (entry.pattern.test(genreSearchText)) {
      detectedGenres.add(entry.genre);
      if (genreSource === 'unavailable') {
        genreSource = 'inferred';
        genreConfidence = 0.58;
      }
    }
  }

  // Fallback to artist-level knowledge ONLY when track-level genre/subgenre info is missing
  if (detectedGenres.size === 0 && detectedSubgenres.size === 0 && artistKnowledge) {
    for (const g of artistKnowledge.genres) {
      if (stripPoisonedIndic && MIP_INDIC_RX.test(g)) continue;
      detectedGenres.add(g);
    }
    for (const sg of artistKnowledge.subgenres) {
      if (stripPoisonedIndic && MIP_INDIC_RX.test(sg)) continue;
      detectedSubgenres.add(sg);
    }
    if (
      artistKnowledge.regionalScene &&
      !regionalSceneVal &&
      !(stripPoisonedIndic && /^(?:south_asian|punjabi_scene)$/i.test(artistKnowledge.regionalScene))
    ) {
      regionalSceneVal = artistKnowledge.regionalScene;
    }
    if (detectedGenres.size > 0 || detectedSubgenres.size > 0) {
      genreSource = 'inferred';
      genreConfidence = Math.min(0.55, Math.max(0.35, artistKnowledge.confidence * 0.7));
    }
  }

  // Real ReccoBeats / track audio features (never fabricated)
  const energyVal = clampUnit(track.energy);
  const valenceVal = clampUnit(track.valence);
  const danceVal = clampUnit(track.danceability);
  const acousticVal = clampUnit(track.acousticness);
  const instrVal = clampUnit(track.instrumentalness);
  const speechVal = clampUnit(track.speechiness);
  const tempoVal = validTempo(track.tempo);

  const audioFeatures: AudioCharacteristicsProfile = {
    tempo: tempoVal !== null ? { value: tempoVal, confidence: 0.95, source: 'verified' } : unavailable(),
    energy: energyVal !== null ? { value: energyVal, confidence: 0.95, source: 'verified' } : unavailable(),
    valence: valenceVal !== null ? { value: valenceVal, confidence: 0.95, source: 'verified' } : unavailable(),
    danceability: danceVal !== null ? { value: danceVal, confidence: 0.95, source: 'verified' } : unavailable(),
    acousticness: acousticVal !== null ? { value: acousticVal, confidence: 0.95, source: 'verified' } : unavailable(),
    instrumentalness: instrVal !== null ? { value: instrVal, confidence: 0.95, source: 'verified' } : unavailable(),
    speechiness: speechVal !== null ? { value: speechVal, confidence: 0.95, source: 'verified' } : unavailable(),
  };

  // Release year & era (never invent releaseYear)
  const validYear =
    typeof track.releaseYear === 'number' &&
    Number.isFinite(track.releaseYear) &&
    track.releaseYear >= 1920 &&
    track.releaseYear <= 2035
      ? Math.round(track.releaseYear)
      : null;
  const eraText = deriveEraFromYear(validYear);

  // Mood & emotional character from real moodTags + reliable text/audio cues
  const moodSet = new Set<string>(
    (track.moodTags ?? []).map((m) => m.trim().toLowerCase()).filter(Boolean)
  );
  const moodHasProvider = moodSet.size > 0;
  if (/\b(sad|heartbreak|tears|pain|lonely|broken|bewafa|dard|tanhai|judai|melancholy)\b/i.test(moodSearchText)) {
    moodSet.add('sad');
    moodSet.add('emotional');
  }
  if (/\b(love|romantic|ishq|pyar|pyaar|dil|mohabbat|adore)\b/i.test(moodSearchText)) {
    moodSet.add('romantic');
  }
  if (/\b(chill|lofi|lo-?fi|calm|mellow|acoustic|soft|midnight)\b/i.test(moodSearchText)) {
    moodSet.add('chill');
  }
  if (/\b(party|dance|club|hype|banger|lit|energetic|workout)\b/i.test(moodSearchText)) {
    moodSet.add('energetic');
  }
  if (energyVal !== null) {
    if (energyVal >= 0.72) moodSet.add('energetic');
    else if (energyVal <= 0.36) moodSet.add('chill');
  }
  if (valenceVal !== null) {
    if (valenceVal <= 0.3) moodSet.add('melancholy');
    else if (valenceVal >= 0.72) moodSet.add('uplifting');
  }

  const moodList = [...moodSet];
  const emotionalChar: AttributedField<string> =
    moodList.length > 0
      ? {
          value: moodList[0],
          confidence: moodHasProvider || valenceVal !== null ? 0.8 : 0.56,
          source: moodHasProvider || valenceVal !== null ? 'provider' : 'inferred',
        }
      : unavailable();

  // Vocal / instrumentation / production only when reliably supported by real signals
  let vocalStyle: AttributedField<string> = unavailable();
  if (instrVal !== null && instrVal >= 0.65) {
    vocalStyle = { value: 'instrumental', confidence: 0.9, source: 'verified' };
  } else if (speechVal !== null) {
    vocalStyle = {
      value: speechVal >= 0.24 ? 'rap_spoken' : 'melodic_vocal',
      confidence: 0.85,
      source: 'verified',
    };
  } else if (detectedGenres.has('hip-hop')) {
    vocalStyle = { value: 'rap_vocal', confidence: 0.55, source: 'inferred' };
  }

  const instSet = new Set<string>();
  if (acousticVal !== null && acousticVal >= 0.55) instSet.add('acoustic');
  if (/\b(piano|guitar|violin|flute|sitar|tabla|synth|808|orchestral)\b/i.test(moodSearchText)) {
    const match = moodSearchText.match(/\b(piano|guitar|violin|flute|sitar|tabla|synth|808|orchestral)\b/gi) ?? [];
    match.forEach((m) => instSet.add(m.toLowerCase()));
  }
  const instrumentation: AttributedField<string[]> =
    instSet.size > 0
      ? {
          value: [...instSet],
          confidence: acousticVal !== null ? 0.8 : 0.55,
          source: acousticVal !== null ? 'verified' : 'inferred',
        }
      : unavailable();

  let productionStyle: AttributedField<string> = unavailable();
  if (acousticVal !== null && energyVal !== null) {
    productionStyle = {
      value:
        acousticVal >= 0.6
          ? 'organic_acoustic'
          : energyVal >= 0.72 && acousticVal <= 0.2
            ? 'punchy_modern_studio'
            : 'balanced_studio',
      confidence: 0.82,
      source: 'verified',
    };
  }

  const rawLangStr = (track.language || artistKnowledge?.language || '').trim().toLowerCase();
  const langStr = stripPoisonedIndic && MIP_INDIC_RX.test(rawLangStr) ? 'english' : rawLangStr;
  const language: AttributedField<string> =
    langStr && langStr !== 'unknown'
      ? {
          value: langStr,
          confidence: track.language ? 0.85 : 0.55,
          source: track.language ? 'provider' : 'inferred',
        }
      : unavailable();

  const regionalScene: AttributedField<string> = regionalSceneVal
    ? { value: regionalSceneVal, confidence: 0.72, source: 'inferred' }
    : unavailable();

  const confSignals = [
    genreConfidence,
    energyVal !== null ? 0.95 : 0,
    tempoVal !== null ? 0.95 : 0,
    validYear ? 0.85 : 0,
    language.confidence,
    moodList.length > 0 ? 0.7 : 0,
  ].filter((c) => c > 0);
  const overallConfidence =
    confSignals.length > 0
      ? Math.round((confSignals.reduce((s, c) => s + c, 0) / confSignals.length) * 100) / 100
      : 0.2;

  return {
    trackId: track.id,
    canonicalKey: canonical.canonicalKey,
    providerIds: canonical.providerIds,
    title: track.title,
    normalizedTitle: canonical.baseTitle,
    primaryArtist: canonical.primaryArtist,
    featuredArtists: canonical.featuredArtists,
    album: track.album ?? '',
    duration: canonical.durationSec,
    releaseYear: validYear !== null ? { value: validYear, confidence: 0.88, source: 'provider' } : unavailable(),
    era: eraText ? { value: eraText, confidence: 0.85, source: 'inferred' } : unavailable(),
    language,
    regionalScene,
    version: canonical.version,
    genres:
      detectedGenres.size > 0
        ? { value: [...detectedGenres], confidence: genreConfidence, source: genreSource }
        : unavailable(),
    subgenres:
      detectedSubgenres.size > 0
        ? { value: [...detectedSubgenres], confidence: genreConfidence, source: genreSource }
        : unavailable(),
    mood:
      moodList.length > 0
        ? {
            value: moodList,
            confidence: moodHasProvider ? 0.85 : 0.6,
            source: moodHasProvider ? 'provider' : 'inferred',
          }
        : unavailable(),
    emotionalCharacter: emotionalChar,
    vocalStyle,
    instrumentation,
    productionStyle,
    audioFeatures,
    overallConfidence,
    profiledAt: Date.now(),
  };
}

export interface TaxonomyMatchResult {
  score: number;
  hasEvidence: boolean;
  exactSubgenreMatch: boolean;
  adjacentSubgenreMatch: boolean;
  matchedSubgenres: string[];
  matchedGenres: string[];
}

export function compareMusicalTaxonomy(
  seedProfile: SongProfile,
  candidateProfile: SongProfile
): TaxonomyMatchResult {
  const seedSub = new Set(seedProfile.subgenres.value ?? []);
  const candSub = new Set(candidateProfile.subgenres.value ?? []);
  const seedGen = new Set(seedProfile.genres.value ?? []);
  const candGen = new Set(candidateProfile.genres.value ?? []);

  const hasSubEvidence = seedSub.size > 0 && candSub.size > 0;
  const hasGenreEvidence = seedGen.size > 0 && candGen.size > 0;
  if (!hasSubEvidence && !hasGenreEvidence) {
    return {
      score: 0,
      hasEvidence: false,
      exactSubgenreMatch: false,
      adjacentSubgenreMatch: false,
      matchedSubgenres: [],
      matchedGenres: [],
    };
  }

  const matchedSubgenres = [...seedSub].filter((s) => candSub.has(s));
  const matchedGenres = [...seedGen].filter((g) => candGen.has(g));

  if (matchedSubgenres.length > 0) {
    return {
      score: 1.0,
      hasEvidence: true,
      exactSubgenreMatch: true,
      adjacentSubgenreMatch: false,
      matchedSubgenres,
      matchedGenres,
    };
  }

  // Check taxonomic adjacency across adjacentSubgenres
  let adjacentMatch = false;
  for (const s of seedSub) {
    const node = MUSICAL_TAXONOMY.find((n) => n.id === s);
    if (node && node.adjacentSubgenres.some((adj) => candSub.has(adj))) {
      adjacentMatch = true;
      break;
    }
  }
  if (adjacentMatch) {
    return {
      score: 0.78,
      hasEvidence: true,
      exactSubgenreMatch: false,
      adjacentSubgenreMatch: true,
      matchedSubgenres: [],
      matchedGenres,
    };
  }

  // Shared broad parent genre ONLY (avoid over-rewarding broad genre like just "Pop" or "Hip-Hop")
  if (matchedGenres.length > 0) {
    const overlap = matchedGenres.length / Math.max(seedGen.size, candGen.size);
    return {
      score: Math.min(0.62, 0.42 + overlap * 0.2),
      hasEvidence: true,
      exactSubgenreMatch: false,
      adjacentSubgenreMatch: false,
      matchedSubgenres: [],
      matchedGenres,
    };
  }

  // Apple Music / iTunes "Alternative" catch-all (excluding explicit "Alternative Rock") bridges
  // hybrid alt-rap, emo-rap, alt-R&B, and indie scenes when audio/vibe signals don't clash.
  const hasHybridAlternative = seedSub.has('alternative') || candSub.has('alternative');
  const otherGenres = seedSub.has('alternative') ? candGen : seedGen;
  if (
    hasHybridAlternative &&
    ['hip-hop', 'rock', 'r&b', 'pop', 'indie', 'alternative'].some((g) => otherGenres.has(g))
  ) {
    return {
      score: 0.64,
      hasEvidence: true,
      exactSubgenreMatch: false,
      adjacentSubgenreMatch: true,
      matchedSubgenres: [],
      matchedGenres: ['alternative'],
    };
  }

  return {
    score: 0.08,
    hasEvidence: true,
    exactSubgenreMatch: false,
    adjacentSubgenreMatch: false,
    matchedSubgenres: [],
    matchedGenres: [],
  };
}
