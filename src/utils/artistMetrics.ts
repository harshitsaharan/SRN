import { FlowTrackStats, Track } from '../types/music';
import { splitArtistCreditsList } from './artistCredits.ts';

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
  'ft',
  'feat',
  'featuring',
  'vs',
  'remix',
  'live',
  'official',
  'video',
  'audio',
  'lyric',
  'lyrics',
  'version',
  'edit',
  'mix',
]);

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function tokenizeMeaningful(value?: string): Set<string> {
  if (!value) return new Set();
  return new Set(
    normalizeText(value)
      .split(/\s+/)
      .filter((w) => w.length >= 2 && !STOP_WORDS.has(w))
  );
}

function normalizeArtistName(name: string): string {
  return normalizeText(name);
}

export function extractCreditedArtists(rawArtist: string): string[] {
  return splitArtistCreditsList(rawArtist, {
    includeSlash: true,
    includePipe: true,
    includeBullet: true,
    includeSemicolon: true,
    includePlus: true,
    includeWith: true,
    includeVs: true,
  })
    .map(normalizeArtistName)
    .filter(Boolean);
}

function getScriptBucket(text: string): 'non-latin' | 'latin' {
  return /[\u0370-\u1fff\u2c00-\ud7af\uf900-\ufaff\u0400-\u052f\u0600-\u06ff\u0900-\u097f]/.test(
    text
  )
    ? 'non-latin'
    : 'latin';
}

function overlapRatio(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const item of a) {
    if (b.has(item)) shared += 1;
  }
  return shared / Math.min(a.size, b.size);
}

export function countLocalArtistPlays(
  artistName: string,
  flowStats: Record<string, FlowTrackStats>,
  tracksById: Record<string, Track>
): number {
  const expected = normalizeArtistName(artistName);
  if (!expected) return 0;

  return Object.entries(flowStats).reduce((total, [trackId, stats]) => {
    const track = tracksById[trackId];
    if (!track || !Number.isFinite(stats.plays) || stats.plays <= 0) return total;
    const creditedArtists = extractCreditedArtists(track.artist);
    return creditedArtists.includes(expected) ? total + stats.plays : total;
  }, 0);
}

export function scoreVibeSimilarity(
  seedTrack: Track,
  candidate: Track,
  flowStats: Record<string, FlowTrackStats> = {},
  contextNeighborIds: Set<string> = new Set(),
  favoriteIds: ReadonlySet<string> = new Set()
): number {
  if (seedTrack.id === candidate.id) return -999;

  let score = 0;

  // 1. Artist overlap (exact or partial credited artist match)
  const seedArtists = extractCreditedArtists(seedTrack.artist);
  const candArtists = extractCreditedArtists(candidate.artist);
  const hasArtistMatch = seedArtists.some((sa) =>
    candArtists.some((ca) => sa === ca || sa.includes(ca) || ca.includes(sa))
  );
  if (hasArtistMatch) {
    score += 110;
  }

  // 2. Album / collection match
  const seedAlbum = normalizeText(seedTrack.album ?? '');
  const candAlbum = normalizeText(candidate.album ?? '');
  if (seedAlbum && candAlbum && seedAlbum === candAlbum) {
    score += 75;
  }

  // 3. Queue / session adjacency boost
  if (contextNeighborIds.has(candidate.id)) {
    score += 45;
  }

  // 4. Title & album token similarity
  const seedTitleTokens = tokenizeMeaningful(seedTrack.title);
  const candTitleTokens = tokenizeMeaningful(candidate.title);
  const titleSim = overlapRatio(seedTitleTokens, candTitleTokens);
  score += titleSim * 40;

  const seedAlbumTokens = tokenizeMeaningful(seedTrack.album);
  const candAlbumTokens = tokenizeMeaningful(candidate.album);
  const albumSim = overlapRatio(seedAlbumTokens, candAlbumTokens);
  score += albumSim * 30;

  // 5. Script / language consistency guard
  const seedScript = getScriptBucket(`${seedTrack.title} ${seedTrack.artist}`);
  const candScript = getScriptBucket(`${candidate.title} ${candidate.artist}`);
  if (seedScript !== candScript) {
    score -= 70;
  }

  // 6. User affinity (liked via favoriteIds or played tracks)
  if (favoriteIds.has(candidate.id)) score += 18;
  const stats = flowStats[candidate.id];
  if (stats?.plays && stats.plays > 0) score += Math.min(20, stats.plays * 3);

  // Small controlled randomness so picks stay fresh
  score += Math.random() * 14;
  return score;
}

export function buildSmartVibeQueue(params: {
  seedTrack: Track;
  allTracks: Track[];
  currentQueueIds: string[];
  currentIndex: number;
  bannedIds?: Set<string>;
  flowStats?: Record<string, FlowTrackStats>;
  favoriteIds?: ReadonlySet<string>;
  limit?: number;
}): Track[] {
  const {
    seedTrack,
    allTracks,
    currentQueueIds,
    currentIndex,
    bannedIds = new Set<string>(),
    flowStats = {},
    favoriteIds = new Set<string>(),
    limit = 18,
  } = params;

  const contextNeighborIds = new Set<string>();
  const seedPos = currentQueueIds.indexOf(seedTrack.id);
  const anchorIdx = seedPos >= 0 ? seedPos : currentIndex;
  if (anchorIdx >= 0) {
    for (
      let i = Math.max(0, anchorIdx - 3);
      i <= Math.min(currentQueueIds.length - 1, anchorIdx + 3);
      i++
    ) {
      if (i !== anchorIdx) {
        contextNeighborIds.add(currentQueueIds[i]);
      }
    }
  }

  const existingSet = new Set(currentQueueIds);
  const candidates = allTracks.filter(
    (t) => t.id !== seedTrack.id && !existingSet.has(t.id) && !bannedIds.has(t.id)
  );

  const scored = candidates
    .map((track) => ({
      track,
      score: scoreVibeSimilarity(
        seedTrack,
        track,
        flowStats,
        contextNeighborIds,
        favoriteIds
      ),
    }))
    .sort((a, b) => b.score - a.score);

  const strongMatches = scored.filter((item) => item.score >= 20);
  const ordered =
    strongMatches.length >= Math.min(6, limit)
      ? [...strongMatches, ...scored.filter((item) => item.score < 20)]
      : scored;

  return ordered.slice(0, limit).map((item) => ({
    ...item.track,
    isSmartPick: true,
    smartSeedTitle: seedTrack.title,
  }));
}
