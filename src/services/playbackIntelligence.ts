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

function normalizeArtistNameKey(artist: string): string {
  return artist
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const LANGUAGE_PATTERNS: Array<{ lang: string; pattern: RegExp }> = [
  { lang: 'punjabi', pattern: /\bpunjabi\b/i },
  { lang: 'haryanvi', pattern: /\bharyanvi\b/i },
  { lang: 'hindi', pattern: /\b(hindi|bollywood)\b/i },
  { lang: 'bhojpuri', pattern: /\bbhojpuri\b/i },
  { lang: 'tamil', pattern: /\btamil\b/i },
  { lang: 'telugu', pattern: /\btelugu\b/i },
  { lang: 'malayalam', pattern: /\bmalayalam\b/i },
  { lang: 'kannada', pattern: /\bkannada\b/i },
  { lang: 'marathi', pattern: /\bmarathi\b/i },
  { lang: 'gujarati', pattern: /\bgujarati\b/i },
  { lang: 'bengali', pattern: /\bbengali\b/i },
  { lang: 'rajasthani', pattern: /\brajasthani\b/i },
  { lang: 'urdu', pattern: /\burdu\b/i },
  { lang: 'korean', pattern: /\b(korean|k-?pop)\b/i },
  { lang: 'spanish', pattern: /\b(spanish|latin|reggaeton)\b/i },
  { lang: 'japanese', pattern: /\b(japanese|anime|j-?pop)\b/i },
  { lang: 'arabic', pattern: /\barabic\b/i },
  { lang: 'english', pattern: /\benglish\b/i },
];

function inferTrackLanguage(track: Track): string {
  const direct = (track.language || '').trim().toLowerCase();
  if (direct && !['unknown', 'instrumental', 'none'].includes(direct)) {
    return direct === 'kpop' ? 'korean' : direct;
  }
  const combined = `${track.genre || ''} ${(track.genres ?? []).join(' ')} ${track.album || ''} ${track.title || ''} ${track.artist || ''}`;
  if (/[\u0A00-\u0A7F]/.test(combined)) return 'punjabi';
  if (/[\u0900-\u097F]/.test(combined)) return 'hindi';
  if (/[\u0B80-\u0BFF]/.test(combined)) return 'tamil';
  if (/[\u0C00-\u0C7F]/.test(combined)) return 'telugu';
  if (/[\u0C80-\u0CFF]/.test(combined)) return 'kannada';
  if (/[\u0D00-\u0D7F]/.test(combined)) return 'malayalam';
  if (/[\u0980-\u09FF]/.test(combined)) return 'bengali';
  if (/[\uAC00-\uD7AF]/.test(combined)) return 'korean';

  const lower = combined.toLowerCase();
  for (const entry of LANGUAGE_PATTERNS) {
    if (entry.pattern.test(lower)) return entry.lang;
  }
  return '';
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
  const primaryArtist = extractPrimaryArtistName(currentTrack.artist);
  const seedLang = inferTrackLanguage(currentTrack);
  const seedArtistNorm = normalizeArtistNameKey(primaryArtist);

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
      ? fetchStationMixFast(
          `${primaryArtist} ${seedLang || 'Hits'}`.trim(),
          signal
        ).catch(() => [] as Track[])
      : Promise.resolve([] as Track[]),
  ]);
  if (signal?.aborted) return [];

  const filteredRadioTracks = artistRadioTracks.filter((track) => {
    const candLang = inferTrackLanguage(track);
    const candArtistNorm = normalizeArtistNameKey(track.artist);
    if (
      seedLang &&
      candLang &&
      candLang !== seedLang &&
      (!seedArtistNorm || !candArtistNorm.includes(seedArtistNorm))
    ) {
      return false;
    }
    return true;
  });

  const candidateMap = new Map<string, Track>();
  const seenTitles = new Set<string>(excludedTitleSet);

  for (const track of [...smartCandidates, ...filteredRadioTracks]) {
    if (excluded.has(track.id) || candidateMap.has(track.id)) continue;
    const titleKey = normalizeTitleKey(track.title);
    if (titleKey && seenTitles.has(titleKey)) continue;
    if (titleKey) seenTitles.add(titleKey);
    candidateMap.set(track.id, track);
  }

  let candidates = Array.from(candidateMap.values());

  // Soft fallback if title deduplication was too strict and left too few candidates
  if (candidates.length < Math.min(limit, 5)) {
    for (const track of [...smartCandidates, ...artistRadioTracks]) {
      if (excluded.has(track.id) || candidateMap.has(track.id)) continue;
      candidateMap.set(track.id, track);
    }
    candidates = Array.from(candidateMap.values());
  }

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
  for (const track of candidates) {
    if (!mergedHistoryMap.has(track.id)) {
      mergedHistoryMap.set(track.id, track);
    }
  }

  const ranked = recommendCandidates(
    currentTrack,
    candidates,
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
