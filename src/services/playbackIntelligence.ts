import { PlaybackEvent, Track } from '../types/music';
import {
  loadImportedTrackMetadata,
  loadPlaybackEvents,
  savePlaybackEvent,
} from '../storage/indexedDb';
import { loadSavedOnlineTracks } from '../storage/localSettings';
import { fetchSmartShuffleRecommendations } from './ytMusicCatalog';
import { recommendCandidates } from './recommendationAlgorithms';

const EVENT_DEBOUNCE_MS = 500;
const recentEventWrites = new Map<string, number>();

export async function getRecommendedTracks({
  userId,
  currentTrackId,
  excludeTrackIds = [],
  excludeTrackTitles = [],
  limit = 15,
  currentTrack: providedTrack,
  historyTracks = [],
  previousTrack,
}: {
  userId: string;
  currentTrackId: string;
  excludeTrackIds?: string[];
  excludeTrackTitles?: string[];
  limit?: number;
  currentTrack?: Track;
  historyTracks?: Track[];
  previousTrack?: Track;
}): Promise<Track[]> {
  if (!userId || limit <= 0) return [];
  const savedTrack = loadSavedOnlineTracks()[currentTrackId];
  const currentTrack =
    providedTrack?.id === currentTrackId
      ? providedTrack
      : savedTrack ?? (await loadImportedTrackMetadata(currentTrackId));
  if (!currentTrack) return [];

  const excluded = new Set([currentTrackId, ...excludeTrackIds]);
  const since = Date.now() - 7 * 86400000;
  const [events, candidates] = await Promise.all([
    loadPlaybackEvents(userId, since),
    fetchSmartShuffleRecommendations(
      currentTrack,
      excluded,
      new Set(excludeTrackTitles.map((title) => title.toLocaleLowerCase())),
      Math.max(limit * 3, 24)
    ),
  ]);
  const recentEvents = events.filter((event) => event.created_at >= since);
  return recommendCandidates(
    currentTrack,
    candidates,
    recentEvents,
    [...excluded],
    limit,
    Date.now(),
    historyTracks.length > 0 ? historyTracks : candidates,
    excludeTrackTitles,
    previousTrack
  );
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
