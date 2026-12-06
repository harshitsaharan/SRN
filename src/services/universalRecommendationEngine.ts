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

const STYLE_KEYWORDS = [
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
];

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
  if (
    /\b(sidhu moose wala|karan aujla|diljit|ap dhillon|shubh|cheema y|premi|bhangra|punjabi)\b/.test(
      lower
    )
  ) {
    return 'pa';
  }
  if (/\b(arijit|ar rahman|pritam|shreya|neha kakkar|bollywood|hindi)\b/.test(lower)) {
    return 'hi';
  }
  return 'en';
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
  const text =
    `${track.genre ?? ''} ${track.title ?? ''} ${track.artist ?? ''} ${track.album ?? ''}`.toLowerCase();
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
  candidateTrack: Track | null | undefined
): boolean {
  if (!candidateTrack || isAiOrJunkTrack(candidateTrack)) return false;
  if (!anchorTrack || isAiOrJunkTrack(anchorTrack)) return true;

  if (!isOriginalSeedArtistTrack(anchorTrack, candidateTrack)) {
    return false;
  }

  const anchorLang = inferLanguageCode(
    `${anchorTrack.title ?? ''} ${anchorTrack.artist ?? ''} ${anchorTrack.genre ?? ''}`
  );
  const candLang = inferLanguageCode(
    `${candidateTrack.title ?? ''} ${candidateTrack.artist ?? ''} ${candidateTrack.genre ?? ''}`
  );

  if (anchorLang !== 'unknown' && candLang !== 'unknown' && anchorLang !== candLang) {
    return false;
  }

  return true;
}

export function scoreUniversalCandidate(
  candidate: Track,
  ctx: UniversalRankingContext
): number {
  if (!candidate || isAiOrJunkTrack(candidate)) return -9999;
  if (ctx.failedStreamIds?.has(candidate.id)) return -9999;
  if (ctx.bannedIds?.includes(candidate.id)) return -9999;

  const anchor = ctx.anchorTrack ?? ctx.currentTrack ?? null;
  if (anchor && !isMusicallyCoherent(anchor, candidate)) {
    return -9500;
  }

  let score = 50;
  const candTitleKey = normalizeSongTitleKey(candidate.title ?? '');

  if (ctx.favoriteIds?.includes(candidate.id)) {
    score += 20;
  }

  const stats = ctx.flowStats?.[candidate.id];
  if (stats) {
    score += Math.min(25, (stats.plays ?? 0) * 3);
    score -= Math.min(40, (stats.skips ?? 0) * 10);
  }

  const recentIndex = ctx.recentIds ? ctx.recentIds.indexOf(candidate.id) : -1;
  if (recentIndex >= 0) {
    score -= Math.max(10, 30 - recentIndex * 2);
  }

  if (ctx.sessionPlayedIds?.has(candidate.id)) {
    score -= 80;
  }
  if (candTitleKey && ctx.sessionPlayedTitles?.has(candTitleKey)) {
    score -= 75;
  }

  if (candidate.audioUrl?.startsWith('http') || candidate.ytVideoId) {
    score += 5;
  }

  return score;
}

export function rankUniversalRecommendations(ctx: UniversalRankingContext): Track[] {
  const limit = ctx.limit ?? 12;
  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();
  const filtered: Track[] = [];

  for (const item of ctx.candidatePool) {
    if (!item || !item.id || isAiOrJunkTrack(item)) continue;
    if (seenIds.has(item.id)) continue;

    if (ctx.anchorTrack && !isMusicallyCoherent(ctx.anchorTrack, item)) {
      continue;
    }

    const titleKey = normalizeSongTitleKey(item.title ?? '');
    if (titleKey && seenTitles.has(titleKey)) continue;

    seenIds.add(item.id);
    if (titleKey) seenTitles.add(titleKey);
    filtered.push(item);
  }

  filtered.sort((a, b) => scoreUniversalCandidate(b, ctx) - scoreUniversalCandidate(a, ctx));
  return filtered.slice(0, limit);
}
