import { extractPrimaryArtistName } from '../storage/followedArtists';
import { FlowTrackStats, Track } from '../types/music';

export interface ArtistIdentityProfile {
  artistKey: string;
  displayName: string;
  primaryLanguage: string;
  eraBucket: 'classic' | 'golden_00s' | 'modern_10s' | 'contemporary_20s' | 'unknown';
  styleTokens: Map<string, number>;
  vibeVector: {
    hiphopTrap: number;
    melodicRnB: number;
    acousticChill: number;
    highEnergyDance: number;
    darkMoody: number;
    indieAlt: number;
    classicalFolk: number;
  };
  collaborators: Map<string, number>;
  sampleTracks: Track[];
}

export interface UniversalRecommendationContext {
  anchorTrack?: Track | null;
  currentTrack?: Track | null;
  candidatePool: Track[];
  historyTracks?: Track[];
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

const STOP_WORDS = new Set([
  'the',
  'a',
  'an',
  'and',
  'or',
  'of',
  'to',
  'in',
  'on',
  'at',
  'for',
  'with',
  'from',
  'by',
  'feat',
  'ft',
  'official',
  'video',
  'audio',
  'lyric',
  'lyrics',
  'version',
  'remaster',
  'remastered',
  'live',
  'mix',
  'edit',
  'song',
  'track',
  'music',
  'hd',
  '4k',
]);

const JUNK_COMPILATION_REGEX = [
  /\bbest\s+(hip\s*hop|rap|bollywood|punjabi|hindi|songs|hits|party|gym|romantic|chill|sad)\b/i,
  /\bromantic\s+(song|songs|center|hits)\b/i,
  /\berotic\s+massage\b/i,
  /\bsexy\s+jazz\b/i,
  /\btop\s+\d+\s+(songs|hits|tracks|chart)\b/i,
  /\bnon[\s-]?stop\s+(dj|mix|songs|hits|party)\b/i,
  /\bmega\s+(mix|hits|nonstop)\b/i,
  /\bcompilation\b/i,
];

function getOptionalMeta(track?: Track | null): Record<string, unknown> {
  return (track ?? {}) as unknown as Record<string, unknown>;
}

export function isGenericJunkTrack(track?: Track | null): boolean {
  if (!track) return true;
  const text = `${track.title || ''} ${track.artist || ''} ${track.album || ''}`.trim();
  if (!text) return true;
  return JUNK_COMPILATION_REGEX.some((rx) => rx.test(text));
}

export function normalizeArtistKey(rawArtist?: string | null): string {
  if (!rawArtist) return '';
  const primary = extractPrimaryArtistName(rawArtist || '') || rawArtist;
  return primary
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\b(feat\.?|ft\.?|featuring|with|x|vs\.?|and|&)\b.*$/i, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractAllArtistKeys(rawArtist?: string | null): string[] {
  if (!rawArtist) return [];
  const parts = rawArtist
    .split(/\s*(?:,|&|\+|\/|\bx\b|\bvs\.?\b|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\band\b)\s*/i)
    .map((p) =>
      p
        .replace(/\(.*?\)|\[.*?\]/g, ' ')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
    )
    .filter((p) => p.length > 1);

  return Array.from(new Set(parts));
}

export function normalizeSongTitleKey(title?: string | null): string {
  if (!title) return '';
  return title
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]|\{.*?\}/g, ' ')
    .replace(/\b(official|video|audio|lyrics?|remix|slowed|reverb|sped\s*up|feat\.?|ft\.?)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function inferLanguageCode(track?: Track | null): string {
  if (!track) return 'unknown';
  const meta = getOptionalMeta(track);
  const explicit = typeof meta.language === 'string' ? meta.language.trim().toLowerCase() : '';
  if (explicit) {
    if (explicit === 'en' || explicit.startsWith('eng')) return 'en';
    if (explicit === 'hi' || explicit.startsWith('hin')) return 'hi';
    if (explicit === 'pa' || explicit.startsWith('pun')) return 'pa';
    if (explicit === 'ml' || explicit.startsWith('mal')) return 'ml';
    if (explicit === 'ta' || explicit.startsWith('tam')) return 'ta';
    if (explicit === 'te' || explicit.startsWith('tel')) return 'te';
    if (explicit === 'es' || explicit.startsWith('spa')) return 'es';
    if (explicit === 'fr' || explicit.startsWith('fra')) return 'fr';
    if (explicit === 'ko' || explicit.startsWith('kor')) return 'ko';
    if (explicit === 'ja' || explicit.startsWith('jpn')) return 'ja';
    return explicit;
  }

  const combined = `${track.title || ''} ${track.artist || ''} ${track.album || ''} ${track.genre || ''}`;
  if (/[\u0D00-\u0D7F]/.test(combined) || /\bmalayalam\b/i.test(combined)) return 'ml';
  if (/[\u0B80-\u0BFF]/.test(combined) || /\btamil\b/i.test(combined)) return 'ta';
  if (/[\u0C00-\u0C7F]/.test(combined) || /\btelugu\b/i.test(combined)) return 'te';
  if (/[\u0A00-\u0A7F]/.test(combined) || /\bpunjabi\b/i.test(combined)) return 'pa';
  if (/[\u0900-\u097F]/.test(combined) || /\b(hindi|bollywood|haryanvi)\b/i.test(combined)) return 'hi';
  if (/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/.test(combined)) return 'cjk';
  if (/[\uac00-\ud7af]/.test(combined)) return 'ko';
  if (/[\u0600-\u06ff]/.test(combined)) return 'ar';
  if (/[\u0400-\u04ff]/.test(combined)) return 'ru';

  return 'en';
}

function inferEraBucket(
  track?: Track | null
): 'classic' | 'golden_00s' | 'modern_10s' | 'contemporary_20s' | 'unknown' {
  if (!track) return 'unknown';
  const meta = getOptionalMeta(track);
  const year = typeof meta.year === 'number' ? meta.year : undefined;
  if (typeof year === 'number' && Number.isFinite(year)) {
    if (year < 1995) return 'classic';
    if (year < 2010) return 'golden_00s';
    if (year < 2020) return 'modern_10s';
    return 'contemporary_20s';
  }
  const text = `${track.title || ''} ${track.album || ''}`;
  const match = text.match(/\b(19[5-9]\d|20[0-2]\d)\b/);
  if (match) {
    const y = Number(match[1]);
    if (y < 1995) return 'classic';
    if (y < 2010) return 'golden_00s';
    if (y < 2020) return 'modern_10s';
    return 'contemporary_20s';
  }
  return 'unknown';
}

function getExtraTagString(track: Track): string {
  const meta = getOptionalMeta(track);
  const genres = Array.isArray(meta.genres) ? meta.genres.join(' ') : '';
  const moodTags = Array.isArray(meta.moodTags) ? meta.moodTags.join(' ') : '';
  return `${genres} ${moodTags}`.trim();
}

function tokenizeTrackStyle(track: Track): string[] {
  const raw = [
    track.genre || '',
    getExtraTagString(track),
    track.album || '',
    track.title || '',
  ]
    .join(' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ');

  return raw
    .split(/[\s-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

function computeVibeVector(tracks: Track[]) {
  const vec = {
    hiphopTrap: 0,
    melodicRnB: 0,
    acousticChill: 0,
    highEnergyDance: 0,
    darkMoody: 0,
    indieAlt: 0,
    classicalFolk: 0,
  };

  if (tracks.length === 0) return vec;

  const hasAny = (text: string, patterns: RegExp[]) => patterns.some((rx) => rx.test(text));

  for (const tr of tracks) {
    const text = `${tr.title || ''} ${tr.artist || ''} ${tr.album || ''} ${tr.genre || ''} ${getExtraTagString(tr)}`.toLowerCase();

    if (
      hasAny(text, [
        /\b(rap|hip\s*hop|trap|drill|boom\s*bap|bars|flow|cypher|freestyle|banger)\b/,
      ])
    ) {
      vec.hiphopTrap += 1;
    }
    if (hasAny(text, [/\b(r&b|rnb|soul|groove|smooth|velvet|slow\s*jam|neo-soul)\b/])) {
      vec.melodicRnB += 1;
    }
    if (
      hasAny(text, [
        /\b(acoustic|chill|lofi|lo-fi|ambient|soft|calm|peace|rain|ocean|sunset|warm|dreamy)\b/,
      ])
    ) {
      vec.acousticChill += 1;
    }
    if (
      hasAny(text, [
        /\b(edm|dance|club|party|house|techno|bass|drop|hype|upbeat|festival|anthem|electronic|synth)\b/,
      ])
    ) {
      vec.highEnergyDance += 1;
    }
    if (
      hasAny(text, [
        /\b(dark|night|midnight|shadow|ghost|cold|bleed|sin|phantom|nocturnal|moody|after\s*hours)\b/,
      ])
    ) {
      vec.darkMoody += 1;
    }
    if (hasAny(text, [/\b(indie|alternative|alt|rock|punk|garage|shoegaze|bedroom\s*pop)\b/])) {
      vec.indieAlt += 1;
    }
    if (
      hasAny(text, [
        /\b(classical|instrumental|orchestra|piano|violin|folk|traditional|ghazal|sufi|acoustic\s*guitar)\b/,
      ])
    ) {
      vec.classicalFolk += 1;
    }
  }

  const n = tracks.length;
  (Object.keys(vec) as (keyof typeof vec)[]).forEach((k) => {
    vec[k] = Number((vec[k] / n).toFixed(3));
  });

  return vec;
}

function cosineSimilarityVibe(
  a: ArtistIdentityProfile['vibeVector'],
  b: ArtistIdentityProfile['vibeVector']
): number {
  const keys = Object.keys(a) as (keyof typeof a)[];
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (const k of keys) {
    dot += a[k] * b[k];
    magA += a[k] * a[k];
    magB += b[k] * b[k];
  }
  if (magA === 0 || magB === 0) return 0.45;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

function tokenOverlapScore(
  tokensA: Map<string, number>,
  tokensB: Map<string, number>
): number {
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let shared = 0;
  let denom = 0;
  tokensA.forEach((weightA, tok) => {
    denom += weightA;
    const weightB = tokensB.get(tok);
    if (weightB) {
      shared += Math.min(weightA, weightB) * 1.4;
    }
  });
  return denom > 0 ? Math.min(1, shared / denom) : 0;
}

export function buildArtistIdentityProfile(
  seedTrack: Track | null | undefined,
  corpusTracks: Track[]
): ArtistIdentityProfile {
  const artistKey = normalizeArtistKey(seedTrack?.artist) || 'unknown-artist';
  const displayName =
    (extractPrimaryArtistName(seedTrack?.artist || '') || seedTrack?.artist || 'Unknown Artist').trim();

  const matchingTracks: Track[] = [];
  const collaborators = new Map<string, number>();

  for (const tr of corpusTracks) {
    if (!tr || isGenericJunkTrack(tr)) continue;
    const allKeys = extractAllArtistKeys(tr.artist);
    const primary = normalizeArtistKey(tr.artist);
    const matchesSeed =
      (artistKey && primary === artistKey) ||
      (artistKey && allKeys.includes(artistKey)) ||
      (seedTrack && tr.id === seedTrack.id);

    if (matchesSeed) {
      matchingTracks.push(tr);
      for (const k of allKeys) {
        if (k && k !== artistKey) {
          collaborators.set(k, (collaborators.get(k) ?? 0) + 1);
        }
      }
    }
  }

  if (seedTrack && !matchingTracks.some((t) => t.id === seedTrack.id)) {
    matchingTracks.unshift(seedTrack);
  }

  const styleTokens = new Map<string, number>();
  for (const tr of matchingTracks) {
    for (const tok of tokenizeTrackStyle(tr)) {
      styleTokens.set(tok, (styleTokens.get(tok) ?? 0) + 1);
    }
  }

  const representativeTrack: Track | null = seedTrack ?? matchingTracks[0] ?? null;
  const primaryLanguage = inferLanguageCode(representativeTrack);
  const eraBucket = inferEraBucket(representativeTrack);
  const vibeVector = computeVibeVector(matchingTracks);

  return {
    artistKey,
    displayName,
    primaryLanguage,
    eraBucket,
    styleTokens,
    vibeVector,
    collaborators,
    sampleTracks: matchingTracks.slice(0, 12),
  };
}

function buildCandidateProfile(track: Track): ArtistIdentityProfile {
  const artistKey = normalizeArtistKey(track.artist) || 'unknown-artist';
  const displayName =
    (extractPrimaryArtistName(track.artist || '') || track.artist || 'Unknown Artist').trim();
  const styleTokens = new Map<string, number>();
  for (const tok of tokenizeTrackStyle(track)) {
    styleTokens.set(tok, (styleTokens.get(tok) ?? 0) + 1);
  }

  return {
    artistKey,
    displayName,
    primaryLanguage: inferLanguageCode(track),
    eraBucket: inferEraBucket(track),
    styleTokens,
    vibeVector: computeVibeVector([track]),
    collaborators: new Map(),
    sampleTracks: [track],
  };
}

export function isMusicallyCoherent(
  anchorTrack: Track | null | undefined,
  candidate: Track
): boolean {
  if (!candidate || isGenericJunkTrack(candidate)) return false;
  if (!anchorTrack) return true;

  const anchorLang = inferLanguageCode(anchorTrack);
  const candLang = inferLanguageCode(candidate);

  if (anchorLang !== 'unknown' && candLang !== 'unknown' && anchorLang !== candLang) {
    return false;
  }

  const anchorVibe = computeVibeVector([anchorTrack]);
  const candVibe = computeVibeVector([candidate]);

  const anchorQuiet = anchorVibe.acousticChill > 0.6 && anchorVibe.highEnergyDance === 0;
  const candHeavy = candVibe.highEnergyDance > 0.6 || candVibe.hiphopTrap > 0.7;
  if (anchorQuiet && candHeavy) return false;

  const anchorHeavy = anchorVibe.highEnergyDance > 0.6 && anchorVibe.acousticChill === 0;
  const candQuiet = candVibe.acousticChill > 0.7 && candVibe.highEnergyDance === 0;
  if (anchorHeavy && candQuiet) return false;

  return true;
}

export function scoreUniversalCandidate(
  candidate: Track,
  ctx: UniversalRecommendationContext
): number {
  if (!candidate || isGenericJunkTrack(candidate)) return -10000;
  if (ctx.failedStreamIds?.has(candidate.id)) return -5000;
  if (ctx.bannedIds?.includes(candidate.id)) return -4000;

  const titleKey = normalizeSongTitleKey(candidate.title);
  if (ctx.sessionPlayedIds?.has(candidate.id)) return -1200;
  if (titleKey && ctx.sessionPlayedTitles?.has(titleKey)) return -1100;

  const allCorpus = [...(ctx.historyTracks || []), ...(ctx.candidatePool || [])];
  const referenceTrack = ctx.currentTrack ?? ctx.anchorTrack ?? null;
  const anchorTrack = ctx.anchorTrack ?? ctx.currentTrack ?? null;

  const activeArtistProfile = buildArtistIdentityProfile(referenceTrack, allCorpus);
  const anchorProfile = anchorTrack ? buildArtistIdentityProfile(anchorTrack, allCorpus) : null;
  const candProfile = buildCandidateProfile(candidate);

  let score = 0;

  const targetLang = anchorProfile?.primaryLanguage || activeArtistProfile.primaryLanguage;
  if (targetLang !== 'unknown') {
    if (candProfile.primaryLanguage === targetLang) {
      score += 45;
    } else {
      score -= 400;
    }
  }

  const candArtistKeys = extractAllArtistKeys(candidate.artist);
  const isSamePrimaryArtist =
    Boolean(activeArtistProfile.artistKey) &&
    candProfile.artistKey === activeArtistProfile.artistKey;
  const isSameAnchorArtist =
    Boolean(anchorProfile?.artistKey) &&
    candProfile.artistKey === anchorProfile?.artistKey;

  if (isSamePrimaryArtist) {
    score += ctx.sessionPlayedArtists?.has(candProfile.artistKey) ? 18 : 42;
  } else if (isSameAnchorArtist) {
    score += ctx.sessionPlayedArtists?.has(candProfile.artistKey) ? 14 : 32;
  } else {
    let collabBoost = 0;
    for (const k of candArtistKeys) {
      if (activeArtistProfile.collaborators.has(k)) {
        collabBoost += 28;
      }
      if (anchorProfile?.collaborators.has(k)) {
        collabBoost += 18;
      }
    }
    score += Math.min(45, collabBoost);

    if (ctx.preferDiscovery && !ctx.sessionPlayedArtists?.has(candProfile.artistKey)) {
      score += 10;
    } else if (ctx.sessionPlayedArtists?.has(candProfile.artistKey)) {
      score -= 12;
    }
  }

  const vibeSimCurrent = cosineSimilarityVibe(
    activeArtistProfile.vibeVector,
    candProfile.vibeVector
  );
  const vibeSimAnchor = anchorProfile
    ? cosineSimilarityVibe(anchorProfile.vibeVector, candProfile.vibeVector)
    : vibeSimCurrent;

  score += vibeSimCurrent * 36 + vibeSimAnchor * 18;

  const tokenSimCurrent = tokenOverlapScore(
    activeArtistProfile.styleTokens,
    candProfile.styleTokens
  );
  const tokenSimAnchor = anchorProfile
    ? tokenOverlapScore(anchorProfile.styleTokens, candProfile.styleTokens)
    : tokenSimCurrent;

  score += tokenSimCurrent * 28 + tokenSimAnchor * 14;

  if (activeArtistProfile.eraBucket !== 'unknown' && candProfile.eraBucket !== 'unknown') {
    if (activeArtistProfile.eraBucket === candProfile.eraBucket) {
      score += 12;
    } else {
      score -= 14;
    }
  }

  const stat = ctx.flowStats?.[candidate.id];
  if (stat) {
    score += Math.min(18, (stat.plays || 0) * 3);
    score -= (stat.skips || 0) * 16;
  }
  if (ctx.favoriteIds?.includes(candidate.id)) {
    score += 16;
  }

  const recentIdx = ctx.recentIds ? ctx.recentIds.indexOf(candidate.id) : -1;
  if (recentIdx >= 0) {
    score -= Math.max(12, 36 - recentIdx * 2);
  }

  return score;
}

export function rankUniversalRecommendations(
  ctx: UniversalRecommendationContext
): Track[] {
  const limit = ctx.limit ?? 14;
  const anchor = ctx.anchorTrack ?? ctx.currentTrack ?? null;

  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();
  const filtered: Track[] = [];

  for (const tr of ctx.candidatePool || []) {
    if (!tr || !tr.id || !tr.title) continue;
    if (seenIds.has(tr.id)) continue;
    if (isGenericJunkTrack(tr)) continue;
    if (ctx.failedStreamIds?.has(tr.id)) continue;
    if (ctx.bannedIds?.includes(tr.id)) continue;
    if (ctx.sessionPlayedIds?.has(tr.id)) continue;

    const tKey = normalizeSongTitleKey(tr.title);
    if (tKey && (seenTitles.has(tKey) || ctx.sessionPlayedTitles?.has(tKey))) continue;
    if (!isMusicallyCoherent(anchor, tr)) continue;

    seenIds.add(tr.id);
    if (tKey) seenTitles.add(tKey);
    filtered.push(tr);
  }

  const scoredList = filtered
    .map((tr) => ({ track: tr, score: scoreUniversalCandidate(tr, ctx) }))
    .sort((a, b) => b.score - a.score);

  const minThreshold = ctx.strictRelevance ? 30 : -50;
  const aboveThreshold = scoredList.filter((item) => item.score >= minThreshold).map((item) => item.track);
  const pool = aboveThreshold.length > 0 ? aboveThreshold : scoredList.map((item) => item.track);

  const result: Track[] = [];
  const deferred: Track[] = [];
  const artistCounts = new Map<string, number>();

  for (const tr of pool) {
    const aKey = normalizeArtistKey(tr.artist) || tr.id;
    const count = artistCounts.get(aKey) ?? 0;
    if (count < 2) {
      result.push(tr);
      artistCounts.set(aKey, count + 1);
    } else {
      deferred.push(tr);
    }
    if (result.length >= limit) break;
  }

  for (const tr of deferred) {
    if (result.length >= limit) break;
    result.push(tr);
  }

  return result;
}
