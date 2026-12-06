import { FlowTrackStats, Track } from '../types/music';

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

const ROMANTIC_RX =
  /\b(love|pyar|ishq|dil|jaan|mahiya|sajna|sanam|mercy|adore|romantic|crush|heart|forever|closer|falling|tum hi ho|kesariya|raabta|tujhe)\b/i;

const SAD_RX =
  /\b(sad|cry|crying|tears|broken|heartbreak|alone|lonely|pain|hurt|miss you|missing|goodbye|farewell|bewafa|dard|judai|tanha|gam|roona|sorry|bleed|empty)\b/i;

const CHILL_LOFI_RX =
  /\b(lo-?fi|chill|mellow|relax|calm|sleep|ambient|acoustic|soft|breeze|late night|midnight|rain|coffee|study|dream|peace|tranquil|unplugged)\b/i;

const PARTY_HYPE_RX =
  /\b(party|club|dance|banger|hype|turn up|lit|fire|anthem|bhangra|dj|bass|drop|upbeat|festival|rave|mad|crazy|energetic|power)\b/i;

const HIPHOP_URBAN_RX =
  /\b(hip[\s-]?hop|rap|trap|drill|gangsta|bars|flow|cypher|hood|street|grind|hustle|flex|boss|king|west coast|east coast)\b/i;

const DEVOTIONAL_SUFI_RX =
  /\b(sufi|qawwali|bhajan|aarti|shabad|kirtan|waheguru|mahadev|shiv|krishna|ram|allah|dargah|ghazal|devotional)\b/i;

interface TrackAudioSignalMeta {
  moodText: string;
  energyValue: number | null;
  bpmValue: number | null;
  danceabilityValue: number | null;
  acousticnessValue: number | null;
  languageHint: string;
}

function clampUnit(val: unknown): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  if (val > 1) return Math.max(0, Math.min(1, val / 100));
  return Math.max(0, Math.min(1, val));
}

function readOptionalTrackMeta(track: Track): TrackAudioSignalMeta {
  const rec = track as unknown as Record<string, unknown>;
  const moodParts: string[] = [];
  for (const key of ['mood', 'vibe', 'emotion', 'tone', 'style', 'subgenre', 'instrumentation']) {
    const val = rec[key];
    if (typeof val === 'string' && val.trim()) {
      moodParts.push(val.trim());
    }
  }

  const energyValue = clampUnit(rec.energy ?? rec.energyLevel);
  const danceabilityValue = clampUnit(rec.danceability);
  const acousticnessValue = clampUnit(rec.acousticness ?? rec.acoustic);

  const bpmRaw = rec.bpm ?? rec.tempo;
  const bpmValue =
    typeof bpmRaw === 'number' && Number.isFinite(bpmRaw) && bpmRaw > 30 && bpmRaw < 260
      ? bpmRaw
      : null;

  const langRaw = rec.language ?? rec.lang;
  const languageHint = typeof langRaw === 'string' ? langRaw.trim() : '';

  return {
    moodText: moodParts.join(' '),
    energyValue,
    bpmValue,
    danceabilityValue,
    acousticnessValue,
    languageHint,
  };
}

export function inferTrackVibe(track?: Track | null): VibeBucket {
  if (!track) return 'melodic_general';
  const meta = readOptionalTrackMeta(track);
  const text = `${track.title ?? ''} ${track.artist ?? ''} ${track.album ?? ''} ${
    track.genre ?? ''
  } ${meta.moodText}`;

  if (DEVOTIONAL_SUFI_RX.test(text)) return 'devotional_sufi';
  if (SAD_RX.test(text)) return 'sad';
  if (ROMANTIC_RX.test(text)) return 'romantic';
  if (CHILL_LOFI_RX.test(text)) return 'chill_lofi';
  if (PARTY_HYPE_RX.test(text)) return 'party_hype';
  if (HIPHOP_URBAN_RX.test(text)) return 'hiphop_urban';

  if (meta.energyValue !== null) {
    if (meta.energyValue >= 0.72) return 'party_hype';
    if (meta.energyValue <= 0.32) return 'chill_lofi';
  }
  if (meta.bpmValue !== null) {
    if (meta.bpmValue >= 122) return 'party_hype';
    if (meta.bpmValue <= 82) return 'chill_lofi';
  }

  return 'melodic_general';
}

function getVibeCompatibilityScore(sourceVibe: VibeBucket, candidateVibe: VibeBucket): number {
  if (sourceVibe === candidateVibe) return 24;

  const compatiblePairs: Record<VibeBucket, readonly VibeBucket[]> = {
    romantic: ['melodic_general', 'sad', 'chill_lofi'],
    sad: ['romantic', 'chill_lofi', 'melodic_general'],
    chill_lofi: ['romantic', 'sad', 'melodic_general'],
    party_hype: ['hiphop_urban', 'melodic_general'],
    hiphop_urban: ['party_hype', 'melodic_general'],
    devotional_sufi: ['melodic_general', 'sad', 'chill_lofi'],
    melodic_general: ['romantic', 'chill_lofi', 'party_hype', 'hiphop_urban', 'sad'],
  };

  const secondary = compatiblePairs[sourceVibe] ?? [];
  const idx = secondary.indexOf(candidateVibe);
  if (idx === 0) return 11;
  if (idx === 1) return 7;
  if (idx === 2) return 4;
  return -10;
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

  if (isOriginalSeedArtistTrack(anchorTrack, candidateTrack)) {
    return true;
  }

  const anchorVibe = inferTrackVibe(anchorTrack);
  const candVibe = inferTrackVibe(candidateTrack);
  const vibeScore = getVibeCompatibilityScore(anchorVibe, candVibe);
  if (vibeScore >= 4) {
    return true;
  }

  const anchorTokens = new Set(extractTrackStyleTokens(anchorTrack));
  const candTokens = extractTrackStyleTokens(candidateTrack);
  if (candTokens.some((tok) => anchorTokens.has(tok))) {
    return true;
  }

  const anchorLang = getTrackLanguage(anchorTrack);
  const candLang = getTrackLanguage(candidateTrack);
  if (anchorLang !== 'unknown' && candLang !== 'unknown' && anchorLang === candLang) {
    return !strictRelevance || vibeScore > -10;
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

  let score = 50;
  const seed = ctx.currentTrack ?? ctx.anchorTrack ?? null;
  const anchor = ctx.anchorTrack ?? ctx.currentTrack ?? null;
  const candTitleKey = normalizeSongTitleKey(candidate.title ?? '');
  const candArtistKey = normalizeArtistKey(candidate.artist ?? '');

  if (seed) {
    const seedVibe = inferTrackVibe(seed);
    const candVibe = inferTrackVibe(candidate);
    const vibeDelta = getVibeCompatibilityScore(seedVibe, candVibe);
    score += ctx.strictRelevance ? vibeDelta * 1.4 : vibeDelta;

    const seedLang = getTrackLanguage(seed);
    const candLang = getTrackLanguage(candidate);
    if (seedLang !== 'unknown' && candLang !== 'unknown') {
      score += seedLang === candLang ? 14 : ctx.strictRelevance ? -14 : -5;
    }

    const seedArtistKey = normalizeArtistKey(seed.artist ?? '');
    if (seedArtistKey && candArtistKey === seedArtistKey) {
      score += ctx.preferDiscovery ? 11 : 18;
    } else if (anchor) {
      const anchorArtistKey = normalizeArtistKey(anchor.artist ?? '');
      if (anchorArtistKey && candArtistKey === anchorArtistKey) {
        score += ctx.preferDiscovery ? 7 : 12;
      }
    }

    if (
      seed.genre &&
      candidate.genre &&
      seed.genre.trim().toLowerCase() === candidate.genre.trim().toLowerCase()
    ) {
      score += 12;
    }

    const seedTokens = new Set(extractTrackStyleTokens(seed));
    const candTokens = extractTrackStyleTokens(candidate);
    const sharedStyleCount = candTokens.filter((tok) => seedTokens.has(tok)).length;
    score += Math.min(18, sharedStyleCount * 6);

    const seedMeta = readOptionalTrackMeta(seed);
    const candMeta = readOptionalTrackMeta(candidate);
    if (seedMeta.energyValue !== null && candMeta.energyValue !== null) {
      const diff = Math.abs(seedMeta.energyValue - candMeta.energyValue);
      score += Math.round((1 - diff) * 10);
    }
    if (seedMeta.danceabilityValue !== null && candMeta.danceabilityValue !== null) {
      const diff = Math.abs(seedMeta.danceabilityValue - candMeta.danceabilityValue);
      score += Math.round((1 - diff) * 8);
    }
    if (seedMeta.acousticnessValue !== null && candMeta.acousticnessValue !== null) {
      const diff = Math.abs(seedMeta.acousticnessValue - candMeta.acousticnessValue);
      score += Math.round((1 - diff) * 8);
    }
    if (seedMeta.bpmValue !== null && candMeta.bpmValue !== null) {
      const diff = Math.abs(seedMeta.bpmValue - candMeta.bpmValue);
      score += diff <= 18 ? 10 : diff <= 35 ? 4 : -4;
    }

    if (ctx.strictRelevance && !isMusicallyCoherent(seed, candidate, true)) {
      score -= 25;
    }
  }

  if (ctx.favoriteIds?.includes(candidate.id)) {
    score += 18;
  }

  const stats = ctx.flowStats?.[candidate.id];
  if (stats) {
    score += Math.min(22, (stats.plays ?? 0) * 3);
    score -= Math.min(45, (stats.skips ?? 0) * 12);
  }

  const recentIndex = ctx.recentIds ? ctx.recentIds.indexOf(candidate.id) : -1;
  if (recentIndex >= 0) {
    score -= Math.max(8, 24 - recentIndex * 2);
  }

  if (ctx.sessionPlayedIds?.has(candidate.id)) {
    score -= 65;
  }
  if (candTitleKey && ctx.sessionPlayedTitles?.has(candTitleKey)) {
    score -= 55;
  }
  if (candArtistKey && ctx.sessionPlayedArtists?.has(candArtistKey)) {
    score -= ctx.preferDiscovery ? 8 : 3;
  }

  if (candidate.audioUrl?.startsWith('http') || candidate.ytVideoId) {
    score += 6;
  }

  return score;
}

export function rankUniversalRecommendations(ctx: UniversalRankingContext): Track[] {
  const limit = ctx.limit ?? 12;
  const seed = ctx.currentTrack ?? ctx.anchorTrack ?? null;
  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();
  const primaryPool: Track[] = [];
  const fallbackPool: Track[] = [];

  for (const item of ctx.candidatePool) {
    if (!item || !item.id || isAiOrJunkTrack(item)) continue;
    if (ctx.failedStreamIds?.has(item.id) || ctx.bannedIds?.includes(item.id)) continue;
    if (seenIds.has(item.id)) continue;

    const titleKey = normalizeSongTitleKey(item.title ?? '');
    if (titleKey && seenTitles.has(titleKey)) continue;

    seenIds.add(item.id);
    if (titleKey) seenTitles.add(titleKey);

    const alreadyPlayed =
      Boolean(ctx.sessionPlayedIds?.has(item.id)) ||
      Boolean(titleKey && ctx.sessionPlayedTitles?.has(titleKey));

    if (alreadyPlayed) {
      fallbackPool.push(item);
      continue;
    }

    if (ctx.strictRelevance && seed && !isMusicallyCoherent(seed, item, true)) {
      fallbackPool.push(item);
      continue;
    }

    primaryPool.push(item);
  }

  primaryPool.sort((a, b) => scoreUniversalCandidate(b, ctx) - scoreUniversalCandidate(a, ctx));
  fallbackPool.sort((a, b) => scoreUniversalCandidate(b, ctx) - scoreUniversalCandidate(a, ctx));

  const combined = [...primaryPool, ...fallbackPool];
  return combined.slice(0, limit);
}
