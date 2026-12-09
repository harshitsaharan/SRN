import { PlaybackEvent, Track } from '../types/music';
import {
  loadAllArtistKnowledge,
  loadImportedTrackMetadata,
  loadPlaybackEvents,
  loadRecommendationCache,
  savePlaybackEvent,
  saveRecommendationCache,
  saveSongProfilesBatch,
  upsertArtistKnowledgeBatch,
} from '../storage/indexedDb';
import {
  loadSavedOnlineTracks,
  loadTasteModel,
  saveTasteModel,
} from '../storage/localSettings';
import { extractPrimaryArtistName } from '../storage/followedArtists';
import {
  discoverCandidatesForSeed,
  fetchSmartShuffleRecommendations,
  fetchStationMixFast,
} from './ytMusicCatalog';
import { recommendCandidates } from './recommendationAlgorithms';
import {
  DEFAULT_VIBE_WEIGHTS,
  evaluateMusicalMatch,
  hasStrongMusicalEvidence,
  hasWesternLanguageContradiction,
  INDIC_GENRE_OR_LANG_RX,
  inferLanguageCode,
  inferTrackVibe,
  isAiOrJunkTrack,
  learnArtistKnowledgeFromTracks,
  rankUniversalRecommendations,
  WESTERN_ENGLISH_ARTIST_RX,
  type RecommendationStrategyMode,
} from './universalRecommendationEngine';
import {
  buildSongProfile,
  type ArtistKnowledgeRecord,
} from './musicIntelligenceProfile';
import {
  applyTasteInteraction,
  type TasteInteractionType,
  type UserTasteModel,
} from './userTasteProfile';

const EVENT_DEBOUNCE_MS = 500;
const REC_CACHE_TTL_MS = 20 * 60_000;
const recentEventWrites = new Map<string, number>();

function pruneStaleDebounceEntries(now: number): void {
  if (recentEventWrites.size <= 100) return;
  for (const [key, timestamp] of recentEventWrites) {
    if (now - timestamp >= EVENT_DEBOUNCE_MS) {
      recentEventWrites.delete(key);
    }
  }
}

function normalizeTitleKey(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/\b(slowed|reverb|lofi|lo fi|remix|unplugged|acoustic|karaoke|instrumental|live|sped up|nightcore|8d|official|version|edit)\b/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildVibeQuery(track: Track): string {
  const poisonedIndic = hasWesternLanguageContradiction(track);
  const cleanGenres = [...(track.genres ?? []), track.genre]
    .map((value) => (value || '').trim())
    .filter(
      (value) =>
        Boolean(value) &&
        !/^(online stream|worldwide|global stream|official global catalog|youtube music|youtube music radio|jiosaavn|unknown|album|music|single|song|general|english)$/i.test(
          value
        ) &&
        !(poisonedIndic && INDIC_GENRE_OR_LANG_RX.test(value))
    );
  const rawLang = poisonedIndic
    ? 'english'
    : (track.language || '').trim().toLowerCase();
  const haystack = poisonedIndic
    ? (track.moodTags ?? []).join(' ').toLowerCase()
    : `${cleanGenres.join(' ')} ${(track.moodTags ?? []).join(' ')}`.toLowerCase();
  const titleArtistCode = inferLanguageCode(`${track.title ?? ''} ${track.artist ?? ''} ${track.album ?? ''}`);
  const isPunjabi =
    !poisonedIndic &&
    (titleArtistCode === 'pa' || /\b(punjabi|bhangra|jatt|gabru|pind|yaari|mitran|akhiyan|qismat)\b/.test(haystack));
  const isHaryanvi = !poisonedIndic && (titleArtistCode === 'bgc' || /\bharyanvi\b/.test(haystack));
  const isHindi =
    !poisonedIndic &&
    (titleArtistCode === 'hi' ||
      /\b(hindi|bollywood|zamana|zindagi|mohabbat|ishq|pyaar|pyar|dil|tanhai|bewafa|yaad|safar|ho\s+gaya)\b/.test(
        haystack
      ));
  const isEnglish =
    poisonedIndic ||
    rawLang === 'english' ||
    rawLang === 'en' ||
    (!isPunjabi && !isHindi && !isHaryanvi && WESTERN_ENGLISH_ARTIST_RX.test(track.artist ?? ''));

  const langPrefix = isPunjabi
    ? 'punjabi '
    : isHaryanvi
      ? 'haryanvi '
      : isHindi
        ? 'hindi '
        : isEnglish
          ? 'english '
          : rawLang && !['unknown', 'instrumental', 'none'].includes(rawLang)
            ? `${rawLang} `
            : '';
  const primaryArtist = extractPrimaryArtistName(track.artist);
  const cleanArtist =
    primaryArtist && !['artist', 'unknown artist', 'local library'].includes(primaryArtist.toLowerCase())
      ? primaryArtist
      : '';

  const genre = cleanGenres[0];
  const vibeQueryByBucket = {
    sad: 'sad emotional songs',
    romantic: 'romantic love songs',
    chill_lofi: 'chill mellow songs',
    hiphop_urban: 'hip hop rap songs',
    party_hype: 'party dance hits',
    devotional_sufi: 'devotional sufi songs',
    melodic_general: '',
  } as const;
  const vibeBucket = inferTrackVibe(track);
  const inferredVibe = vibeQueryByBucket[vibeBucket];
  const genreOverlapsVibe =
    Boolean(genre) &&
    vibeBucket === 'hiphop_urban' &&
    /\b(hip[\s-]?hop|rap|trap|drill)\b/i.test(genre ?? '');
  const effectiveGenre = genreOverlapsVibe ? '' : genre;
  const queryParts = [langPrefix.trim(), effectiveGenre, inferredVibe].filter(Boolean);
  if (inferredVibe || effectiveGenre) return queryParts.join(' ').trim();
  return `${langPrefix}${cleanArtist || track.title} songs`.trim();
}

export async function getRecommendedTracks({
  userId,
  currentTrackId,
  excludeTrackIds = [],
  excludeTrackTitles = [],
  limit = 15,
  currentTrack: providedTrack,
  historyTracks = [],
  mode = 'auto_queue',
  tasteModel: providedTasteModel,
  artistKnowledge: providedKnowledge,
  signal,
}: {
  userId: string;
  currentTrackId: string;
  excludeTrackIds?: string[];
  excludeTrackTitles?: string[];
  limit?: number;
  currentTrack?: Track;
  historyTracks?: Track[];
  mode?: RecommendationStrategyMode;
  tasteModel?: UserTasteModel | null;
  artistKnowledge?: Record<string, ArtistKnowledgeRecord>;
  signal?: AbortSignal;
}): Promise<Track[]> {
  if (limit <= 0 || signal?.aborted) return [];
  const effectiveUserId = userId.trim() || 'local-user';
  const savedTracksMap = loadSavedOnlineTracks();
  const savedTrack = savedTracksMap[currentTrackId];
  const currentTrack =
    providedTrack?.id === currentTrackId
      ? providedTrack
      : savedTrack ?? (await loadImportedTrackMetadata(currentTrackId));
  if (!currentTrack || signal?.aborted) return [];

  const excluded = new Set([currentTrackId, ...excludeTrackIds]);
  const excludedTitleSet = new Set(
    excludeTrackTitles.map((title) => normalizeTitleKey(title)).filter(Boolean)
  );
  const seedVariantKey = normalizeTitleKey(currentTrack.title);
  if (seedVariantKey) excludedTitleSet.add(seedVariantKey);

  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const cacheKey = `${currentTrack.id}::${mode}`;
  const [cachedRecEntry, artistKnowledge, events] = await Promise.all([
    loadRecommendationCache(cacheKey, isOffline),
    providedKnowledge ? Promise.resolve(providedKnowledge) : loadAllArtistKnowledge(),
    loadPlaybackEvents(effectiveUserId, Date.now() - 7 * 86400000).catch(() => [] as PlaybackEvent[]),
  ]);
  if (signal?.aborted) return [];

  const tasteModel = providedTasteModel ?? loadTasteModel();

  if (isOffline && cachedRecEntry?.tracks?.length) {
    return rankUniversalRecommendations({
      anchorTrack: currentTrack,
      currentTrack,
      candidatePool: cachedRecEntry.tracks,
      historyTracks,
      tasteModel,
      artistKnowledge,
      recommendationMode: mode,
      strictRelevance: true,
      limit,
    });
  }

  const vibeQuery = buildVibeQuery(currentTrack);

  const [discoveredCandidates, vibeMixTracks] = await Promise.all([
    discoverCandidatesForSeed(
      currentTrack,
      mode,
      excluded,
      excludedTitleSet,
      Math.max(limit * 2, 24),
      signal
    ).catch(() =>
      fetchSmartShuffleRecommendations(
        currentTrack,
        excluded,
        excludedTitleSet,
        Math.max(limit * 3, 24),
        signal
      ).catch(() => [] as Track[])
    ),
    !currentTrack.isBuiltIn && vibeQuery
      ? fetchStationMixFast(vibeQuery, signal).catch(() => [] as Track[])
      : Promise.resolve([] as Track[]),
  ]);
  if (signal?.aborted) return [];

  const candidateMap = new Map<string, Track>();
  const seenTitles = new Set<string>(excludedTitleSet);
  const cachedFallback = cachedRecEntry?.tracks ?? [];
  const minThreshold = mode === 'song_radio' ? 0.5 : 0.52;
  const passesStrictMatch = (candidate: Track): boolean => {
    if (isAiOrJunkTrack(candidate)) return false;
    const match = evaluateMusicalMatch(
      currentTrack,
      candidate,
      DEFAULT_VIBE_WEIGHTS,
      minThreshold,
      artistKnowledge
    );
    return hasStrongMusicalEvidence(currentTrack, candidate, match, artistKnowledge);
  };
  const viableDiscoveredCount = discoveredCandidates.filter(passesStrictMatch).length;

  const poolSource =
    viableDiscoveredCount >= Math.min(limit, 8)
      ? discoveredCandidates
      : [...discoveredCandidates, ...vibeMixTracks, ...cachedFallback];

  for (const track of poolSource) {
    if (excluded.has(track.id) || candidateMap.has(track.id)) continue;
    const titleKey = normalizeTitleKey(track.title);
    if (titleKey && seenTitles.has(titleKey)) continue;
    if (titleKey) seenTitles.add(titleKey);
    candidateMap.set(track.id, track);
  }

  const candidates = Array.from(candidateMap.values());

  // Quality over quantity: reject low-similarity or clashing candidates strictly; never pad with unfiltered tracks
  const finalPool = candidates.filter(passesStrictMatch);

  if (signal?.aborted || finalPool.length === 0) return [];

  const mergedHistoryMap = new Map<string, Track>();
  for (const track of Object.values(savedTracksMap)) {
    mergedHistoryMap.set(track.id, track);
  }
  for (const track of historyTracks) {
    mergedHistoryMap.set(track.id, track);
  }
  mergedHistoryMap.set(currentTrack.id, currentTrack);
  for (const track of finalPool) {
    if (!mergedHistoryMap.has(track.id)) {
      mergedHistoryMap.set(track.id, track);
    }
  }

  // Persist learned artist knowledge, song profiles, and cache asynchronously without blocking UI
  const learnedKnowledge = learnArtistKnowledgeFromTracks([currentTrack, ...finalPool], artistKnowledge);
  if (learnedKnowledge.length > 0) {
    void upsertArtistKnowledgeBatch(learnedKnowledge);
  }
  const mergedKnowledge = { ...artistKnowledge };
  for (const rec of learnedKnowledge) mergedKnowledge[rec.artistKey] = rec;

  const profiled = [currentTrack, ...finalPool.slice(0, 20)].map((t) => buildSongProfile(t));
  void saveSongProfilesBatch(profiled);

  const universalRanked = rankUniversalRecommendations({
    anchorTrack: currentTrack,
    currentTrack,
    candidatePool: finalPool,
    historyTracks: Array.from(mergedHistoryMap.values()),
    tasteModel,
    artistKnowledge: mergedKnowledge,
    recommendationMode: mode,
    strictRelevance: true,
    preferDiscovery: mode === 'song_radio',
    limit,
  });

  const result =
    universalRanked.length > 0
      ? universalRanked
      : recommendCandidates(
          currentTrack,
          finalPool,
          events,
          [...excluded],
          limit,
          Date.now(),
          Array.from(mergedHistoryMap.values())
        ).filter(
          (cand) =>
            !isAiOrJunkTrack(cand) &&
            hasStrongMusicalEvidence(
              currentTrack,
              cand,
              evaluateMusicalMatch(currentTrack, cand, DEFAULT_VIBE_WEIGHTS, minThreshold, mergedKnowledge),
              mergedKnowledge
            )
        );

  if (result.length > 0) {
    void saveRecommendationCache({
      cacheKey,
      seedId: currentTrack.id,
      mode,
      tracks: result,
      expiresAt: Date.now() + REC_CACHE_TTL_MS,
      createdAt: Date.now(),
    });
  }

  return signal?.aborted ? [] : result;
}

export function recordTasteFeedback(
  track: Track | null | undefined,
  type: TasteInteractionType,
  options?: { listenedSeconds?: number; durationSeconds?: number }
): void {
  if (!track || !track.id) return;
  try {
    const current = loadTasteModel();
    const updated = applyTasteInteraction(current, track, type, options);
    saveTasteModel(updated);
  } catch {
    // Non-fatal local persistence error
  }
}

export function recordPlaybackEvent(
  userId: string,
  trackId: string,
  eventType: PlaybackEvent['event_type']
): void {
  if (!trackId) return;
  const effectiveUserId = userId.trim() || 'local-user';
  const now = Date.now();
  const debounceKey = `${effectiveUserId}:${trackId}:${eventType}`;

  if (now - (recentEventWrites.get(debounceKey) ?? 0) < EVENT_DEBOUNCE_MS) {
    return;
  }
  recentEventWrites.set(debounceKey, now);
  pruneStaleDebounceEntries(now);

  const event: PlaybackEvent = {
    id: `${effectiveUserId}:${trackId}:${eventType}:${now}:${Math.random().toString(36).slice(2)}`,
    user_id: effectiveUserId,
    track_id: trackId,
    event_type: eventType,
    created_at: now,
  };
  void savePlaybackEvent(event).catch((error: unknown) => {
    console.warn('Could not save local playback event', error);
  });
}
