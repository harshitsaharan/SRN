import { PlaybackEvent, Track } from '../types/music';
import {
  loadImportedTrackMetadata,
  loadPlaybackEvents,
  savePlaybackEvent,
} from '../storage/indexedDb';
import { loadSavedOnlineTracks } from '../storage/localSettings';
import { extractPrimaryArtistName } from '../storage/followedArtists';
import { fetchSmartShuffleRecommendations, fetchStationMixFast } from './ytMusicCatalog';
import { recommendCandidates, scoreVibeSimilarity } from './recommendationAlgorithms';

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

function buildVibeQuery(track: Track): string {
  const haystack = `${track.title} ${track.album} ${track.genre} ${(track.genres ?? []).join(' ')} ${(track.moodTags ?? []).join(' ')}`.toLowerCase();
  const primaryArtist = extractPrimaryArtistName(track.artist);

  if (/\b(sad|heartbreak|bewafa|dard|broken|emotional|tanhai|judai)\b/.test(haystack)) {
    return 'sad emotional songs';
  }
  if (/\b(romantic|love|ishq|pyaar|pyar|dil|mohabbat)\b/.test(haystack)) {
    return 'romantic love songs';
  }
  if (/\b(hip[\s-]?hop|rap|drill|trap|banger|party|dance|hype)\b/.test(haystack)) {
    return track.genre || 'hip hop party mix';
  }
  if (/\b(lo-?fi|lofi|chill|acoustic|unplugged|ambient|mellow)\b/.test(haystack)) {
    return 'chill lo-fi acoustic mix';
  }
  return `${track.genre || ''} ${primaryArtist || track.title} vibe`.trim();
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
  const excludedTitleSet = new Set(
    excludeTrackTitles.map((title) => normalizeTitleKey(title)).filter(Boolean)
  );
  const seedVariantKey = normalizeTitleKey(currentTrack.title);
  if (seedVariantKey) excludedTitleSet.add(seedVariantKey);

  const since = Date.now() - 7 * 86400000;
  const vibeQuery = buildVibeQuery(currentTrack);

  const [events, smartCandidates, vibeMixTracks] = await Promise.all([
    loadPlaybackEvents(effectiveUserId, since),
    fetchSmartShuffleRecommendations(
      currentTrack,
      excluded,
      excludedTitleSet,
      Math.max(limit * 3, 24),
      signal
    ),
    !currentTrack.isBuiltIn && vibeQuery
      ? fetchStationMixFast(vibeQuery, signal).catch(() => [] as Track[])
      : Promise.resolve([] as Track[]),
  ]);
  if (signal?.aborted) return [];

  const candidateMap = new Map<string, Track>();
  const seenTitles = new Set<string>(excludedTitleSet);

  for (const track of [...smartCandidates, ...vibeMixTracks]) {
    if (excluded.has(track.id) || candidateMap.has(track.id)) continue;
    const titleKey = normalizeTitleKey(track.title);
    if (titleKey && seenTitles.has(titleKey)) continue;
    if (titleKey) seenTitles.add(titleKey);
    candidateMap.set(track.id, track);
  }

  let candidates = Array.from(candidateMap.values());
  if (candidates.length < Math.min(limit, 5)) {
    for (const track of [...smartCandidates, ...vibeMixTracks]) {
      if (excluded.has(track.id) || candidateMap.has(track.id)) continue;
      candidateMap.set(track.id, track);
    }
    candidates = Array.from(candidateMap.values());
  }

  // Keep tracks with clear vibe alignment or neutral metadata; drop strong vibe clashes
  const vibeFiltered = candidates.filter((cand) => scoreVibeSimilarity(currentTrack, cand) >= 0.25);
  const finalPool = vibeFiltered.length >= Math.min(limit, 4) ? vibeFiltered : candidates;

  if (signal?.aborted) return [];

  const recentEvents = events.filter((event) => event.created_at >= since);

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

  const ranked = recommendCandidates(
    currentTrack,
    finalPool,
    recentEvents,
    [...excluded],
    limit,
    Date.now(),
    Array.from(mergedHistoryMap.values())
  );
  return signal?.aborted ? [] : ranked;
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
