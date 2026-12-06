import { FlowTrackStats, Track } from '../types/music';

export interface ArtistIdentityProfile {
  displayName: string;
  primaryKey: string;
  primaryLanguage: string;
  styleTokens: Map<string, number>;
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

const JUNK_KEYWORDS = [
  'compilation',
  'megamix',
  'dj mix',
  'nonstop',
  'non-stop',
  'best of',
  'top 100',
  'top 50',
  'jukebox',
  'full album',
  '1 hour',
  '2 hour',
  '3 hour',
  'hour loop',
  'slowed + reverb',
  'sped up',
  '8d audio',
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
    .replace(/\b(official\s*(music\s*)?(video|audio|lyric\s*video)|hd|4k|hq|explicit|clean|remix|live)\b/gi, ' ')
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
  if (/\b(sidhu moose wala|karan aujla|diljit|ap dhillon|shubh|bhangra|punjabi)\b/.test(lower)) {
    return 'pa';
  }
  if (/\b(arijit|ar rahman|pritam|shreya|neha kakkar|bollywood|hindi)\b/.test(lower)) {
    return 'hi';
  }
  return 'en';
}

export function isGenericJunkTrack(track?: Track | null): boolean {
  if (!track) return true;
  const title = typeof track.title === 'string' ? track.title.toLowerCase() : '';
  const artist = typeof track.artist === 'string' ? track.artist.toLowerCase() : '';
  const album = typeof track.album === 'string' ? track.album.toLowerCase() : '';
  const combined = `${title} ${artist} ${album}`;

  if (!title.trim()) return true;
  if (JUNK_KEYWORDS.some((kw) => combined.includes(kw))) {
    return true;
  }
  return false;
}

function extractTrackStyleTokens(track: Track): string[] {
  const text = `${track.genre ?? ''} ${track.title ?? ''} ${track.artist ?? ''} ${track.album ?? ''}`.toLowerCase();
  const tokens: string[] = [];
  for (const kw of STYLE_KEYWORDS) {
    if (text.includes(kw)) {
      tokens.push(kw);
    }
  }
  return tokens;
}

export function buildArtistIdentityProfile(
  seedTrack: Track | null | undefined,
  historyTracks: readonly Track[] = []
): ArtistIdentityProfile {
  const safeSeed = seedTrack ?? null;
  const firstHistory = historyTracks.length > 0 ? historyTracks[0] ?? null : null;
  const primarySource = safeSeed ?? firstHistory;

  const rawArtist =
    (primarySource && typeof primarySource.artist === 'string' ? primarySource.artist : '') ||
    'Unknown Artist';
  const displayName = rawArtist.trim() || 'Unknown Artist';
  const primaryKey = normalizeArtistKey(displayName);

  const matchingTracks = historyTracks.filter((item) => {
    if (!item || isGenericJunkTrack(item)) return false;
    const itemKey = normalizeArtistKey(item.artist ?? '');
    return Boolean(primaryKey && itemKey && itemKey === primaryKey);
  });

  const sampleTracks: Track[] = [];
  if (safeSeed && !isGenericJunkTrack(safeSeed)) {
    sampleTracks.push(safeSeed);
  }
  for (const item of matchingTracks) {
    if (!sampleTracks.some((existing) => existing.id === item.id)) {
      sampleTracks.push(item);
    }
    if (sampleTracks.length >= 8) break;
  }

  const styleTokens = new Map<string, number>();
  for (const item of sampleTracks) {
    for (const tok of extractTrackStyleTokens(item)) {
      styleTokens.set(tok, (styleTokens.get(tok) ?? 0) + 1);
    }
  }

  const languageSample = [
    safeSeed?.title ?? '',
    safeSeed?.artist ?? '',
    safeSeed?.album ?? '',
    ...matchingTracks.slice(0, 4).map((t) => `${t.title ?? ''} ${t.artist ?? ''}`),
  ]
    .filter((part) => part.trim().length > 0)
    .join(' ');

  const primaryLanguage = inferLanguageCode(languageSample);

  return {
    displayName,
    primaryKey,
    primaryLanguage,
    styleTokens,
    sampleTracks,
  };
}

export function isMusicallyCoherent(
  anchorTrack: Track | null | undefined,
  candidateTrack: Track | null | undefined
): boolean {
  if (!candidateTrack || isGenericJunkTrack(candidateTrack)) return false;
  if (!anchorTrack || isGenericJunkTrack(anchorTrack)) return true;

  const anchorArtist = normalizeArtistKey(anchorTrack.artist ?? '');
  const candArtist = normalizeArtistKey(candidateTrack.artist ?? '');
  if (anchorArtist && candArtist && anchorArtist === candArtist) {
    return true;
  }

  const anchorLang = inferLanguageCode(
    `${anchorTrack.title ?? ''} ${anchorTrack.artist ?? ''} ${anchorTrack.genre ?? ''}`
  );
  const candLang = inferLanguageCode(
    `${candidateTrack.title ?? ''} ${candidateTrack.artist ?? ''} ${candidateTrack.genre ?? ''}`
  );

  if (
    anchorLang !== 'unknown' &&
    candLang !== 'unknown' &&
    anchorLang !== 'en' &&
    candLang !== 'en' &&
    anchorLang !== candLang
  ) {
    return false;
  }

  const anchorStyles = new Set(extractTrackStyleTokens(anchorTrack));
  const candStyles = new Set(extractTrackStyleTokens(candidateTrack));

  if (anchorStyles.size > 0 && candStyles.size > 0) {
    const hasOverlap = Array.from(anchorStyles).some((st) => candStyles.has(st));
    if (!hasOverlap) {
      return false;
    }
  }

  return true;
}

export function scoreUniversalCandidate(
  candidate: Track,
  ctx: UniversalRankingContext
): number {
  if (!candidate || isGenericJunkTrack(candidate)) return -9999;
  if (ctx.failedStreamIds?.has(candidate.id)) return -9999;
  if (ctx.bannedIds?.includes(candidate.id)) return -9999;

  let score = 50;

  const anchor = ctx.anchorTrack ?? ctx.currentTrack ?? null;
  const active = ctx.currentTrack ?? anchor;

  const candArtistKey = normalizeArtistKey(candidate.artist ?? '');
  const anchorArtistKey = anchor ? normalizeArtistKey(anchor.artist ?? '') : '';
  const activeArtistKey = active ? normalizeArtistKey(active.artist ?? '') : '';
  const candTitleKey = normalizeSongTitleKey(candidate.title ?? '');

  if (anchor && !isMusicallyCoherent(anchor, candidate)) {
    return ctx.strictRelevance ? -9500 : score - 45;
  }

  if (anchorArtistKey && candArtistKey === anchorArtistKey) {
    score += 35;
  } else if (activeArtistKey && candArtistKey === activeArtistKey) {
    score += 22;
  }

  if (anchor?.genre && candidate.genre) {
    if (anchor.genre.trim().toLowerCase() === candidate.genre.trim().toLowerCase()) {
      score += 20;
    }
  }

  if (ctx.favoriteIds?.includes(candidate.id)) {
    score += 18;
  }

  const stats = ctx.flowStats?.[candidate.id];
  if (stats) {
    score += Math.min(25, (stats.plays ?? 0) * 3);
    score -= Math.min(35, (stats.skips ?? 0) * 8);
  }

  const recentIndex = ctx.recentIds ? ctx.recentIds.indexOf(candidate.id) : -1;
  if (recentIndex >= 0) {
    score -= Math.max(5, 25 - recentIndex * 2);
  }

  if (ctx.sessionPlayedIds?.has(candidate.id)) {
    score -= 60;
  }
  if (candTitleKey && ctx.sessionPlayedTitles?.has(candTitleKey)) {
    score -= 55;
  }
  if (candArtistKey && ctx.sessionPlayedArtists?.has(candArtistKey)) {
    score -= 10;
  }

  if (ctx.preferDiscovery && !stats?.plays) {
    score += 8;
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
    if (!item || !item.id || isGenericJunkTrack(item)) continue;
    if (seenIds.has(item.id)) continue;
    const titleKey = normalizeSongTitleKey(item.title ?? '');
    if (titleKey && seenTitles.has(titleKey)) continue;

    if (ctx.strictRelevance && ctx.anchorTrack && !isMusicallyCoherent(ctx.anchorTrack, item)) {
      continue;
    }

    seenIds.add(item.id);
    if (titleKey) seenTitles.add(titleKey);
    filtered.push(item);
  }

  filtered.sort((a, b) => scoreUniversalCandidate(b, ctx) - scoreUniversalCandidate(a, ctx));
  return filtered.slice(0, limit);
}
