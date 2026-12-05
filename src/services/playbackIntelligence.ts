import { PlaybackEvent, Track } from '../types/music';
import {
  loadImportedTrackMetadata,
  loadPlaybackEvents,
  savePlaybackEvent,
} from '../storage/indexedDb';
import { loadSavedOnlineTracks } from '../storage/localSettings';
import { extractPrimaryArtistName } from '../storage/followedArtists';
import { fetchSmartShuffleRecommendations, fetchStationMixFast } from './ytMusicCatalog';
import { recommendCandidates } from './recommendationAlgorithms';

const EVENT_DEBOUNCE_MS = 500;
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
  return title.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').trim();
}

export async function getRecommendedTracks({
  userId,
  currentTrackId,
  excludeTrackIds = [],
  excludeTrackTitles = [],
  limit = 15,
  currentTrack: providedTrack,
  historyTracks = [],
  signal,
}: {
  userId: string;
  currentTrackId: string;
  excludeTrackIds?: string[];
  excludeTrackTitles?: string[];
  limit?: number;
  currentTrack?: Track;
  historyTracks?: Track[];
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
  const excludedTitleSet = new Set(excludeTrackTitles.map((title) => normalizeTitleKey(title)));
  const since = Date.now() - 7 * 86400000;
  const primaryArtist = extractPrimaryArtistName(currentTrack.artist);

  const [events, smartCandidates, artistRadioTracks] = await Promise.all([
    loadPlaybackEvents(effectiveUserId, since),
    fetchSmartShuffleRecommendations(
      currentTrack,
      excluded,
      excludedTitleSet,
      Math.max(limit * 3, 24),
      signal
    ),
    !currentTrack.isBuiltIn && primaryArtist
      ? fetchStationMixFast(`${primaryArtist} Hits`, signal).catch(() => [] as Track[])
      : Promise.resolve([] as Track[]),
  ]);
  if (signal?.aborted) return [];

  // Merge smart shuffle recommendations + primary artist hits without duplicate IDs or titles
  const candidateMap = new Map<string, Track>();
  const seenTitles = new Set<string>(excludedTitleSet);

  for (const track of [...smartCandidates, ...artistRadioTracks]) {
    if (excluded.has(track.id) || candidateMap.has(track.id)) continue;
    const titleKey = normalizeTitleKey(track.title);
    if (titleKey && seenTitles.has(titleKey)) continue;
    if (titleKey) seenTitles.add(titleKey);
    candidateMap.set(track.id, track);
  }

  const candidates = Array.from(candidateMap.values());
  const recentEvents = events.filter((event) => event.created_at >= since);

  // Merge caller history, saved online tracks, current track, and candidates so behavioral affinity resolves past events
  const mergedHistoryMap = new Map<string, Track>();
  for (const track of Object.values(savedTracksMap)) {
    mergedHistoryMap.set(track.id, track);
  }
  for (const track of historyTracks) {
    mergedHistoryMap.set(track.id, track);
  }
  mergedHistoryMap.set(currentTrack.id, currentTrack);
  for (const track of candidates) {
    if (!mergedHistoryMap.has(track.id)) {
      mergedHistoryMap.set(track.id, track);
    }
  }

  return recommendCandidates(
    currentTrack,
    candidates,
    recentEvents,
    [...excluded],
    limit,
    Date.now(),
    Array.from(mergedHistoryMap.values())
  );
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
