import type { PlaybackEvent, QueueMode, Track } from '../types/music';
import {
  composeSmartQueue,
  normalizeCanonicalArtist,
  primaryArtistKey as composerPrimaryArtistKey,
  type QueueCandidateInput,
} from './queueComposer.ts';
import { compareGenres, inferGenreFamily } from './genreFamily.ts';

type RandomSource = () => number;

const normalize = (value?: string) => (value ?? '').trim().toLocaleLowerCase();
const primaryArtistName = (artist?: string) => normalizeCanonicalArtist(artist);
const primaryArtistKey = (track: Track) =>
  composerPrimaryArtistKey(track) || primaryArtistName(track.artist) || normalize(track.artistId || track.artist) || `track:${track.id}`;
const artistKey = (track: Track) => primaryArtistKey(track);
const albumKey = (track: Track) => normalize(track.albumId || track.album);

const KNOWN_LANGUAGE_HINTS = [
  'punjabi',
  'haryanvi',
  'hindi',
  'english',
  'tamil',
  'telugu',
  'malayalam',
  'kannada',
  'bhojpuri',
  'marathi',
  'gujarati',
  'bengali',
  'rajasthani',
  'urdu',
  'korean',
  'k-pop',
  'spanish',
  'latin',
  'japanese',
  'arabic',
];

function normalizedLanguage(track: Track): string {
  const raw = normalize(track.language);
  if (raw && raw !== 'unknown' && raw !== 'instrumental') {
    return raw === 'kpop' ? 'korean' : raw;
  }
  const tokens = [
    ...(track.genres ?? []),
    track.genre ?? '',
  ]
    .map(normalize)
    .filter(Boolean);
  for (const token of tokens) {
    for (const hint of KNOWN_LANGUAGE_HINTS) {
      if (token.includes(hint)) return hint === 'k-pop' ? 'korean' : hint;
    }
  }
  return '';
}

function shuffle<T>(values: T[], random: RandomSource): T[] {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function smartShuffle(
  tracks: Track[],
  recentHistory: string[] = [],
  random: RandomSource = Math.random,
  previousTrack?: Track
): Track[] {
  if (tracks.length < 2) return [...tracks];

  const artistGroups = new Map<string, Track[]>();
  for (const track of shuffle(tracks, random)) {
    const key = artistKey(track) || track.id;
    const group = artistGroups.get(key) ?? [];
    group.push(track);
    artistGroups.set(key, group);
  }

  const jitter = 0.35;
  const targetPositions = new Map<string, number[]>();
  for (const [artist, group] of artistGroups) {
    const positions = group.map((_, index) =>
      ((index + 0.5) / group.length) * tracks.length +
      (random() * 2 - 1) * jitter
    );
    targetPositions.set(artist, positions);
  }

  const recent = new Set(recentHistory);
  const remaining = new Map<string, Track[]>(
    [...artistGroups].map(([artist, group]) => [artist, shuffle(group, random)])
  );
  const artistCounts = new Map([...artistGroups].map(([artist, group]) => [artist, group.length]));
  const output: Track[] = [];

  while (output.length < tracks.length) {
    const previous = output[output.length - 1] ?? (output.length === 0 ? previousTrack : undefined);
    const position = output.length;
    let bestArtist = '';
    let bestScore = Number.POSITIVE_INFINITY;
    const availableGroups = [...remaining.entries()].filter(([, group]) => group.length > 0);
    const previousArtist = previous ? artistKey(previous) : '';
    const previousAlbum = previous ? albumKey(previous) : '';
    const otherArtistAvailable = availableGroups.some(([artist]) => artist !== previousArtist);
    const artistCandidates = otherArtistAvailable
      ? availableGroups.filter(([artist]) => artist !== previousArtist)
      : availableGroups;
    const otherAlbumAvailable =
      Boolean(previousAlbum) &&
      artistCandidates.some(([, group]) => albumKey(group[0]) !== previousAlbum);

    for (const [artist, group] of artistCandidates) {
      const candidate = group[0];
      const candidateAlbum = albumKey(candidate);
      const targets = targetPositions.get(artist) ?? [];
      const targetIndex = (artistCounts.get(artist) ?? group.length) - group.length;
      const target = targets[targetIndex] ?? position;
      const artistPenalty = previous && previousArtist === artist ? 1_000 : 0;
      const albumPenalty =
        otherAlbumAvailable && previousAlbum && candidateAlbum && previousAlbum === candidateAlbum
          ? 1_000
          : 0;
      const recentPenalty = recent.has(candidate.id) ? tracks.length * 0.75 : 0;
      const score = Math.abs(position - target) + artistPenalty + albumPenalty + recentPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestArtist = artist;
      }
    }

    if (!bestArtist) break;
    const group = remaining.get(bestArtist)!;
    output.push(group.shift()!);
  }

  return output;
}

function stringSet(track: Track, field: 'genres' | 'moodTags'): Set<string> {
  const values = track[field] ?? (field === 'genres' && track.genre ? [track.genre] : []);
  const genericGenres = new Set(['online stream', 'worldwide', 'global stream', 'album', 'unknown', 'single']);
  return new Set(
    values.map(normalize).filter((value) => Boolean(value) && !genericGenres.has(value))
  );
}

function overlap(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 || right.size === 0) return 0;
  let matches = 0;
  for (const value of left) if (right.has(value)) matches++;
  return matches / Math.max(left.size, right.size);
}

function contentSimilarity(seed: Track, candidate: Track): number {
  const genreScore = overlap(stringSet(seed, 'genres'), stringSet(candidate, 'genres'));
  const moodScore = overlap(stringSet(seed, 'moodTags'), stringSet(candidate, 'moodTags'));
  const sameArtist = artistKey(seed) && artistKey(seed) === artistKey(candidate) ? 1 : 0;
  const seedLang = normalizedLanguage(seed);
  const candLang = normalizedLanguage(candidate);
  const languageAdjustment =
    seedLang && candLang
      ? seedLang === candLang
        ? 0.3
        : sameArtist
          ? 0
          : -0.25
      : 0;
  const yearScore =
    seed.releaseYear && candidate.releaseYear
      ? Math.max(0, 1 - Math.abs(seed.releaseYear - candidate.releaseYear) / (seed.releaseYear <= 2005 ? 15 : 22))
      : 0;
  const energyScore =
    typeof seed.energy === 'number' && typeof candidate.energy === 'number'
      ? Math.max(0, 1 - Math.abs(seed.energy - candidate.energy))
      : 0;
  const tempoScore =
    typeof seed.tempo === 'number' && typeof candidate.tempo === 'number'
      ? Math.max(0, 1 - Math.abs(seed.tempo - candidate.tempo) / 120)
      : 0;
  const relation = compareGenres(seed, candidate);
  // Real genre evidence from both sides. A source-order prior only helps songs that carry no tags,
  // and never beats a confirmed genre match.
  const familyScore = relation === 'same' ? 1 : relation === 'near' ? 0.4 : 0;
  // Position in the YouTube Music radio mix counts as a hint; for other untagged songs only a small prior.
  const priorWeight = candidate.fromRadio ? 2.5 : inferGenreFamily(candidate) ? 0 : 0.15;
  const sourcePrior =
    typeof candidate.radioRank === 'number' ? Math.max(0, 1 - candidate.radioRank / 30) * 0.35 : 0;
  const baseScore =
    genreScore * 0.2 +
    familyScore * 0.3 +
    moodScore * 0.15 +
    sameArtist * 0.12 +
    yearScore * 0.15 +
    energyScore * 0.05 +
    tempoScore * 0.05 +
    sourcePrior * priorWeight +
    languageAdjustment;
  return Math.max(0, Math.min(1, baseScore));
}

export function recommendCandidates(
  seed: Track,
  candidates: Track[],
  events: PlaybackEvent[],
  excludeTrackIds: string[] = [],
  limit = 15,
  now = Date.now(),
  historyTracks: Track[] = candidates,
  excludeTrackTitles: string[] = [],
  previousTrack?: Track,
  recentSuggestions?: ReadonlyMap<string, number>,
  queueMode: QueueMode = 'balanced'
): Track[] {
  if (limit <= 0) return [];
  const excluded = new Set([seed.id, ...excludeTrackIds]);
  const recentSkips = new Set(
    events
      .filter((event) => event.event_type === 'skip_early' && event.created_at >= now - 7 * 86400000)
      .map((event) => event.track_id)
  );
  const filtered = candidates.filter(
    (track, index) =>
      !excluded.has(track.id) &&
      !recentSkips.has(track.id) &&
      candidates.findIndex((other) => other.id === track.id) === index
  );
  if (filtered.length === 0) return [];

  const affinityEvents = events.filter(
    (event) => event.event_type === 'like' || event.event_type === 'play_completed'
  );
  const skippedEvents = events.filter((event) => event.event_type === 'skip_early');
  const likedTracks = new Set(
    affinityEvents.filter((event) => event.event_type === 'like').map((event) => event.track_id)
  );
  const completedTracks = new Set(
    affinityEvents.filter((event) => event.event_type === 'play_completed').map((event) => event.track_id)
  );
  const localPlayCounts = new Map<string, number>();
  for (const event of events) {
    if (event.event_type === 'play_start') {
      localPlayCounts.set(event.track_id, (localPlayCounts.get(event.track_id) ?? 0) + 1);
    }
  }
  const historyById = new Map(historyTracks.map((track) => [track.id, track]));
  const playedArtists = new Set(
    events
      .map((event) => historyById.get(event.track_id))
      .filter((track): track is Track => Boolean(track))
      .map(artistKey)
  );
  const artistAffinity = new Map<string, number>();
  const genreAffinity = new Map<string, number>();
  const artistSkipCounts = new Map<string, number>();
  const genreSkipCounts = new Map<string, number>();
  for (const event of skippedEvents) {
    const historicalTrack = historyById.get(event.track_id);
    if (!historicalTrack) continue;
    const artist = artistKey(historicalTrack);
    if (artist) artistSkipCounts.set(artist, (artistSkipCounts.get(artist) ?? 0) + 1);
    for (const genre of stringSet(historicalTrack, 'genres')) {
      genreSkipCounts.set(genre, (genreSkipCounts.get(genre) ?? 0) + 1);
    }
  }
  for (const event of affinityEvents) {
    const historicalTrack = historyById.get(event.track_id);
    if (!historicalTrack) continue;
    const weight = event.event_type === 'like' ? 1 : 0.6;
    const artist = artistKey(historicalTrack);
    if (artist) artistAffinity.set(artist, Math.max(artistAffinity.get(artist) ?? 0, weight));
    for (const genre of stringSet(historicalTrack, 'genres')) {
      genreAffinity.set(genre, Math.max(genreAffinity.get(genre) ?? 0, weight));
    }
  }

  // Learn within the session: an artist whose songs were skipped early twice in the last 30 minutes is left
  // out of this queue (unless it is the artist being played); one early skip only lowers that artist's rank.
  const SESSION_MS = 30 * 60 * 1000;
  const sessionSkipCounts = new Map<string, number>();
  for (const event of skippedEvents) {
    if (event.created_at < now - SESSION_MS) continue;
    const skippedTrack = historyById.get(event.track_id);
    if (!skippedTrack) continue;
    const key = artistKey(skippedTrack);
    if (key) sessionSkipCounts.set(key, (sessionSkipCounts.get(key) ?? 0) + 1);
  }
  const seedArtist = artistKey(seed);
  const notSkippedAway = filtered.filter((track) => {
    const key = artistKey(track);
    return key === seedArtist || (sessionSkipCounts.get(key) ?? 0) < 2;
  });
  const usable = notSkippedAway.length >= 3 ? notSkippedAway : filtered;

  const coldStart = events.length < 5;
  const scoredInputs: QueueCandidateInput[] = usable.map((track) => {
    const artist = artistKey(track);
    const genres = stringSet(track, 'genres');
    const recentSkipPenalty = Math.min(0.4, (sessionSkipCounts.get(artist) ?? 0) * 0.2);
    const contentScore = Math.max(0, contentSimilarity(seed, track) - recentSkipPenalty);
    const skipPenalty =
      Math.min(artistSkipCounts.get(artist) ?? 0, 3) * 0.12 +
      [...genres].reduce(
        (total, genre) => total + Math.min(genreSkipCounts.get(genre) ?? 0, 3) * 0.08,
        0
      );
    const popularityBoost = Math.min(
      Math.log1p(Math.max(0, track.playCount ?? 0) + (localPlayCounts.get(track.id) ?? 0)) / 12,
      0.25
    );
    // Taste history only helps songs that actually fit the playing song's genre.
    const relation = compareGenres(seed, track);
    const tasteFit = relation === 'same' || !inferGenreFamily(seed) ? 1 : relation === 'near' ? 0.6 : 0.3;
    const rawBehaviorScore = coldStart
      ? popularityBoost
      : Math.max(
          0,
          Math.min(
            1,
            (likedTracks.has(track.id) ? 0.75 : 0) +
              (completedTracks.has(track.id) ? 0.55 : 0) +
              (artistAffinity.get(artist) ?? 0) * 0.35 +
              [...genres].reduce((total, genre) => total + (genreAffinity.get(genre) ?? 0) * 0.2, 0) -
              skipPenalty
          )
        );
    const behaviorScore = rawBehaviorScore * tasteFit;
    const timesSuggested = recentSuggestions?.get(track.id) ?? 0;
    const repeatPenalty = Math.min(0.6, timesSuggested * 0.2);
    const explorationScore = Math.min(
      1,
      (!playedArtists.has(artist) ? 0.65 : 0) +
        (artist && artist !== artistKey(seed) ? 0.2 : 0) +
        Math.min(popularityBoost, 0.15)
    );
    return {
      track,
      contentScore,
      behaviorScore,
      explorationScore,
      repeatPenalty,
    };
  });

  return composeSmartQueue({
    seedTrack: seed,
    candidates: scoredInputs,
    previousTrack,
    excludeTrackIds: excluded,
    excludeTrackTitles,
    limit,
    mode: queueMode,
  });
}
