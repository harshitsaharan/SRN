import { sceneOfArtist, scenesCompatible, seedScene } from './sceneArtists';
import { warmPreviewFeatures } from './previewAnalyzer';
import { injectFavouriteTwist } from './queueTwist';
import { featureKeyFor, loadAudioFeatures, withMeasuredFeatures } from './audioFeatures';
import { PlaybackEvent, QueueMode, Track } from '../types/music';
import {
  loadImportedTrackMetadata,
  loadPlaybackEvents,
  savePlaybackEvent,
} from '../storage/indexedDb';
import { loadFlowStats, loadSavedOnlineTracks } from '../storage/localSettings';
import { fetchSmartShuffleRecommendations, findPreviewClipFor, getResolvedSeedGenre } from './ytMusicCatalog';
import { inferGenreFamily } from './genreFamily';
import { recommendCandidates } from './recommendationAlgorithms';
import { isRapSeed } from './queueComposer';

const EVENT_DEBOUNCE_MS = 500;
const recentEventWrites = new Map<string, number>();

// Songs suggested in earlier queue builds are ranked lower next time, so playing several songs
// by one artist does not produce the same follow-up songs every time.
const SUGGESTION_MEMORY_MS = 6 * 60 * 60 * 1000;
const SUGGESTION_STORE_KEY = 'srn_suggestion_log_v1';
const recentSuggestionLog = new Map<string, { count: number; at: number }>(
  (() => {
    // Kept across app restarts: the same song played tomorrow morning should not open with the same twelve songs.
    try {
      if (typeof localStorage === 'undefined') return [];
      const raw = JSON.parse(localStorage.getItem(SUGGESTION_STORE_KEY) || '[]') as [string, { count: number; at: number }][];
      return Array.isArray(raw) ? raw.filter((e) => e && typeof e[0] === 'string' && e[1] && typeof e[1].at === 'number') : [];
    } catch {
      return [];
    }
  })()
);

function currentSuggestionCounts(now: number): Map<string, number> {
  const counts = new Map<string, number>();
  for (const [id, entry] of recentSuggestionLog) {
    if (now - entry.at > SUGGESTION_MEMORY_MS) recentSuggestionLog.delete(id);
    else counts.set(id, entry.count);
  }
  return counts;
}

function rememberSuggestions(tracks: Track[], now: number): void {
  for (const t of tracks) {
    const prev = recentSuggestionLog.get(t.id);
    recentSuggestionLog.set(t.id, { count: (prev?.count ?? 0) + 1, at: now });
  }
  if (recentSuggestionLog.size > 600) {
    const oldest = [...recentSuggestionLog.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 200);
    for (const [id] of oldest) recentSuggestionLog.delete(id);
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SUGGESTION_STORE_KEY, JSON.stringify([...recentSuggestionLog.entries()]));
    }
  } catch {
    /* storage full or unavailable */
  }
}

export async function getRecommendedTracks({
  userId,
  currentTrackId,
  excludeTrackIds = [],
  excludeTrackTitles = [],
  limit = 15,
  currentTrack: providedTrack,
  historyTracks = [],
  previousTrack,
  queueMode = 'balanced',
  signal,
}: {
  userId: string;
  currentTrackId: string;
  excludeTrackIds?: string[];
  excludeTrackTitles?: string[];
  limit?: number;
  currentTrack?: Track;
  historyTracks?: Track[];
  previousTrack?: Track;
  queueMode?: QueueMode;
  signal?: AbortSignal;
}): Promise<Track[]> {
  if (!userId || limit <= 0 || signal?.aborted) return [];
  const savedTrack = loadSavedOnlineTracks()[currentTrackId];
  const currentTrack =
    providedTrack?.id === currentTrackId
      ? providedTrack
      : savedTrack ?? (await loadImportedTrackMetadata(currentTrackId));
  if (!currentTrack || signal?.aborted) return [];

  const excluded = new Set([currentTrackId, ...excludeTrackIds]);
  const since = Date.now() - 7 * 86400000;
  const knownFeatures = loadAudioFeatures();
  const rapSeed = isRapSeed(currentTrack);
  const seedNeedsClip =
    rapSeed &&
    typeof currentTrack.energy !== 'number' && !knownFeatures[currentTrack.id] && !knownFeatures[featureKeyFor(currentTrack)];
  const [events, candidates, seedClip] = await Promise.all([
    loadPlaybackEvents(userId, since),
    fetchSmartShuffleRecommendations(
      currentTrack,
      excluded,
      new Set(excludeTrackTitles.map((title) => title.toLocaleLowerCase())),
      Math.max(limit * 3, 24),
      signal
    ),
    seedNeedsClip ? findPreviewClipFor(currentTrack, signal).catch(() => undefined) : Promise.resolve(undefined),
  ]);
  if (signal?.aborted) return [];
  // Measure energy and tempo of not-yet-heard songs from their short preview clips (time-boxed).
  // The playing song is measured first (its own clip is looked up when it has none), then as many candidates as time allows.
  // A rich radio for a non-rap seed is used as it is (see composeSmartQueue): measuring clips would only delay the queue.
  const radioFirst = !rapSeed && queueMode !== 'explore' && candidates.filter((t) => t.fromRadio).length >= Math.min(limit, 8);
  if (!radioFirst) {
    await warmPreviewFeatures([seedClip ? { ...currentTrack, previewUrl: seedClip } : currentTrack, ...candidates], 4500, 18);
  }
  if (signal?.aborted) return [];
  const recentEvents = events.filter((event) => event.created_at >= since);
  const now = Date.now();
  // If the playing song has no usable genre of its own, rank with the genre the catalog lookup found.
  const resolvedGenre = getResolvedSeedGenre(currentTrack.id);
  const [measuredSeed] = withMeasuredFeatures([currentTrack]);
  const rankingSeed: Track =
    resolvedGenre && !inferGenreFamily(measuredSeed)
      ? { ...measuredSeed, genre: resolvedGenre, genres: [resolvedGenre] }
      : measuredSeed;
  const strictPicked = recommendCandidates(
    rankingSeed,
    withMeasuredFeatures(candidates),
    recentEvents,
    [...excluded],
    limit,
    now,
    historyTracks.length > 0 ? historyTracks : candidates,
    excludeTrackTitles,
    previousTrack,
    currentSuggestionCounts(now),
    queueMode
  );
  // A queue that came out too short (strict gates left few songs) is topped up from a looser pass,
  // which still never lets in a song of a clearly different genre.
  let picked = strictPicked;
  const minUseful = Math.min(limit, 6);
  if (strictPicked.length < minUseful && queueMode !== 'explore') {
    const have = new Set(strictPicked.map((t) => t.id));
    const looser = recommendCandidates(
      rankingSeed,
      withMeasuredFeatures(candidates),
      recentEvents,
      [...excluded, ...have],
      limit,
      now,
      historyTracks.length > 0 ? historyTracks : candidates,
      excludeTrackTitles,
      previousTrack,
      currentSuggestionCounts(now),
      'explore'
    ).filter((t) => {
      if (have.has(t.id)) return false;
      const family = inferGenreFamily(rankingSeed);
      const scene =
        seedScene(rankingSeed.artist, rankingSeed.title) || (family === 'hiphop' ? 'modern-rap' : '');
      return !scene || scenesCompatible(scene, sceneOfArtist(t.artist, t.title));
    });
    picked = [...strictPicked, ...looser].slice(0, Math.max(minUseful, strictPicked.length));
  }
  if (radioFirst && picked.length > 0) {
    rememberSuggestions(picked, now);
    return picked;
  }
  const twisted = injectFavouriteTwist({
    picked,
    seed: rankingSeed,
    library: loadSavedOnlineTracks(),
    stats: loadFlowStats(),
    excludeIds: [...excluded],
    now,
  });
  rememberSuggestions(twisted, now);
  return twisted;
}

export function recordPlaybackEvent(
  userId: string,
  trackId: string,
  eventType: PlaybackEvent['event_type']
): void {
  const now = Date.now();
  const debounceKey = `${userId}:${trackId}:${eventType}`;
  if (eventType === 'like') {
    if (now - (recentEventWrites.get(debounceKey) ?? 0) < EVENT_DEBOUNCE_MS) return;
    recentEventWrites.set(debounceKey, now);
  }
  const event: PlaybackEvent = {
    id: `${userId}:${trackId}:${eventType}:${now}:${Math.random().toString(36).slice(2)}`,
    user_id: userId,
    track_id: trackId,
    event_type: eventType,
    created_at: now,
  };
  void savePlaybackEvent(event).catch((error: unknown) => {
    console.warn('Could not save local playback event', error);
  });
}
