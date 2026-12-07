import type { FlowTrackStats, Track } from '../types/music';
import {
  buildSongProfile,
  type SongProfile,
} from './musicIntelligenceProfile.ts';

export interface TasteSignalBucket {
  affinity: number; // -1..+1 gradual preference score
  interactions: number;
  skips: number;
  lastUpdatedAt: number;
}

export interface TrackTasteStats {
  plays: number;
  completions: number;
  skips: number;
  replays: number;
  manualAdds: number;
  liked: boolean;
  maxCompletionRatio: number;
  lastPlayedAt: number;
}

export interface UserTasteModel {
  version: number;
  artists: Record<string, TasteSignalBucket>;
  genres: Record<string, TasteSignalBucket>;
  subgenres: Record<string, TasteSignalBucket>;
  moods: Record<string, TasteSignalBucket>;
  eras: Record<string, TasteSignalBucket>;
  tracks: Record<string, TrackTasteStats>;
  updatedAt: number;
}

export type TasteInteractionType =
  | 'play_start'
  | 'play_progress'
  | 'play_completed'
  | 'skip'
  | 'like'
  | 'unlike'
  | 'replay'
  | 'manual_queue_add';

const MODEL_VERSION = 1;
const HALF_LIFE_MS = 30 * 86_400_000; // 30-day decay keeps preferences evolving

export function createEmptyTasteModel(): UserTasteModel {
  return {
    version: MODEL_VERSION,
    artists: {},
    genres: {},
    subgenres: {},
    moods: {},
    eras: {},
    tracks: {},
    updatedAt: Date.now(),
  };
}

function clampAffinity(value: number): number {
  return Math.max(-0.85, Math.min(1, Math.round(value * 1000) / 1000));
}

function applyTimeDecay(bucket: TasteSignalBucket, now: number): number {
  const ageMs = Math.max(0, now - bucket.lastUpdatedAt);
  if (ageMs < 3600_000) return bucket.affinity;
  const decayFactor = Math.pow(0.5, ageMs / HALF_LIFE_MS);
  return bucket.affinity * decayFactor;
}

function updateBucket(
  map: Record<string, TasteSignalBucket>,
  key: string,
  delta: number,
  isSkip: boolean,
  now: number
): void {
  const cleanKey = key.trim().toLowerCase();
  if (!cleanKey) return;

  const existing = map[cleanKey];
  const decayedBase = existing ? applyTimeDecay(existing, now) : 0;
  const prevInteractions = existing?.interactions ?? 0;
  const prevSkips = existing?.skips ?? 0;

  // Step 10 rule: A single skip never penalizes an entire genre or artist.
  // Require >= 2 skips before applying any mild negative nudge on broad dimensions.
  let effectiveDelta = delta;
  if (isSkip && prevSkips === 0) {
    effectiveDelta = 0;
  }

  // Smooth diminishing step size as confidence grows so taste remains reversible
  const learningRate = 1 / (1 + prevInteractions * 0.12);
  const nextAffinity = clampAffinity(decayedBase + effectiveDelta * learningRate);

  map[cleanKey] = {
    affinity: nextAffinity,
    interactions: prevInteractions + (isSkip ? 0 : 1),
    skips: prevSkips + (isSkip ? 1 : 0),
    lastUpdatedAt: now,
  };
}

function pruneRecordSize<T extends { lastUpdatedAt?: number; lastPlayedAt?: number }>(
  record: Record<string, T>,
  maxEntries: number
): void {
  const keys = Object.keys(record);
  if (keys.length <= maxEntries) return;
  keys.sort((a, b) => {
    const ta = record[a]?.lastUpdatedAt ?? record[a]?.lastPlayedAt ?? 0;
    const tb = record[b]?.lastUpdatedAt ?? record[b]?.lastPlayedAt ?? 0;
    return ta - tb;
  });
  const toDelete = keys.length - maxEntries;
  for (let i = 0; i < toDelete; i++) {
    delete record[keys[i]];
  }
}

export function applyTasteInteraction(
  model: UserTasteModel,
  track: Track,
  type: TasteInteractionType,
  options: {
    listenedSeconds?: number;
    durationSeconds?: number;
    now?: number;
  } = {}
): UserTasteModel {
  if (!track || !track.id) return model;
  const now = options.now ?? Date.now();
  const profile = buildSongProfile(track);

  const next: UserTasteModel = {
    version: MODEL_VERSION,
    artists: { ...model.artists },
    genres: { ...model.genres },
    subgenres: { ...model.subgenres },
    moods: { ...model.moods },
    eras: { ...model.eras },
    tracks: { ...model.tracks },
    updatedAt: now,
  };

  const duration = Math.max(
    1,
    options.durationSeconds && Number.isFinite(options.durationSeconds)
      ? options.durationSeconds
      : track.duration || 180
  );
  const listened = Math.max(0, options.listenedSeconds ?? 0);
  const completionRatio = Math.max(0, Math.min(1, listened / duration));

  const prevTrack = next.tracks[track.id] ?? {
    plays: 0,
    completions: 0,
    skips: 0,
    replays: 0,
    manualAdds: 0,
    liked: false,
    maxCompletionRatio: 0,
    lastPlayedAt: now,
  };

  const updatedTrack: TrackTasteStats = {
    ...prevTrack,
    maxCompletionRatio: Math.max(prevTrack.maxCompletionRatio, completionRatio),
    lastPlayedAt: now,
  };

  let artistDelta = 0;
  let genreDelta = 0;
  let subgenreDelta = 0;
  let moodDelta = 0;
  let eraDelta = 0;
  let isSkipSignal = false;

  switch (type) {
    case 'play_start': {
      updatedTrack.plays += 1;
      if (now - prevTrack.lastPlayedAt < 6 * 3600_000 && prevTrack.plays >= 1) {
        updatedTrack.replays += 1;
        artistDelta = 0.08;
        subgenreDelta = 0.08;
      }
      break;
    }
    case 'play_progress': {
      if (completionRatio >= 0.5) {
        artistDelta = 0.05;
        subgenreDelta = 0.06;
        moodDelta = 0.05;
      }
      break;
    }
    case 'play_completed': {
      updatedTrack.completions += 1;
      updatedTrack.maxCompletionRatio = Math.max(updatedTrack.maxCompletionRatio, 0.85);
      artistDelta = 0.16;
      genreDelta = 0.08;
      subgenreDelta = 0.16;
      moodDelta = 0.14;
      eraDelta = 0.1;
      break;
    }
    case 'skip': {
      // Distinguish deliberate early skips from near-end or mid-song transitions
      if (completionRatio < 0.55) {
        updatedTrack.skips += 1;
        isSkipSignal = true;
        // Mild negative delta ONLY when repeated across multiple songs (handled in updateBucket)
        const skipSeverity = completionRatio < 0.15 ? -0.1 : -0.05;
        artistDelta = skipSeverity;
        genreDelta = skipSeverity * 0.4;
        subgenreDelta = skipSeverity * 0.6;
        moodDelta = skipSeverity * 0.5;
      } else {
        artistDelta = 0.04;
        subgenreDelta = 0.05;
      }
      break;
    }
    case 'like': {
      updatedTrack.liked = true;
      artistDelta = 0.28;
      genreDelta = 0.14;
      subgenreDelta = 0.24;
      moodDelta = 0.2;
      eraDelta = 0.14;
      break;
    }
    case 'unlike': {
      updatedTrack.liked = false;
      artistDelta = -0.15;
      subgenreDelta = -0.12;
      moodDelta = -0.1;
      break;
    }
    case 'replay': {
      updatedTrack.replays += 1;
      artistDelta = 0.22;
      genreDelta = 0.1;
      subgenreDelta = 0.2;
      moodDelta = 0.16;
      break;
    }
    case 'manual_queue_add': {
      updatedTrack.manualAdds += 1;
      artistDelta = 0.2;
      genreDelta = 0.1;
      subgenreDelta = 0.18;
      moodDelta = 0.15;
      eraDelta = 0.1;
      break;
    }
  }

  next.tracks[track.id] = updatedTrack;

  if (profile.primaryArtist && artistDelta !== 0) {
    updateBucket(next.artists, profile.primaryArtist, artistDelta, isSkipSignal, now);
  }
  if (genreDelta !== 0) {
    for (const g of profile.genres.value ?? []) {
      updateBucket(next.genres, g, genreDelta, isSkipSignal, now);
    }
  }
  if (subgenreDelta !== 0) {
    for (const sg of profile.subgenres.value ?? []) {
      updateBucket(next.subgenres, sg, subgenreDelta, isSkipSignal, now);
    }
  }
  if (moodDelta !== 0) {
    for (const m of profile.mood.value ?? []) {
      updateBucket(next.moods, m, moodDelta, isSkipSignal, now);
    }
  }
  if (eraDelta !== 0 && profile.era.value) {
    updateBucket(next.eras, profile.era.value, eraDelta, isSkipSignal, now);
  }

  pruneRecordSize(next.artists, 200);
  pruneRecordSize(next.genres, 60);
  pruneRecordSize(next.subgenres, 100);
  pruneRecordSize(next.moods, 50);
  pruneRecordSize(next.eras, 20);
  pruneRecordSize(next.tracks, 400);

  return next;
}

export interface TasteAlignmentEvaluation {
  score: number; // -1..+1
  isRepeatedlySkipped: boolean;
  hasStrongPositiveAffinity: boolean;
  reasons: string[];
}

export function evaluateTasteAlignment(
  profile: SongProfile,
  tasteModel?: UserTasteModel | null,
  flowStats?: Record<string, FlowTrackStats>,
  now = Date.now()
): TasteAlignmentEvaluation {
  const reasons: string[] = [];
  let signalSum = 0;
  let signalCount = 0;
  let isRepeatedlySkipped = false;
  let hasStrongPositiveAffinity = false;

  const trackStats = tasteModel?.tracks[profile.trackId];
  const legacyFlow = flowStats?.[profile.trackId];

  if (trackStats) {
    if (trackStats.liked) {
      signalSum += 0.65;
      signalCount += 1;
      hasStrongPositiveAffinity = true;
    }
    if (trackStats.completions > 0 || trackStats.replays > 0) {
      signalSum += Math.min(0.45, trackStats.completions * 0.14 + trackStats.replays * 0.18);
      signalCount += 1;
      hasStrongPositiveAffinity = true;
    }
    if (trackStats.manualAdds > 0) {
      signalSum += Math.min(0.4, trackStats.manualAdds * 0.22);
      signalCount += 1;
      hasStrongPositiveAffinity = true;
    }
    if (trackStats.skips >= 2 && trackStats.completions === 0 && !trackStats.liked) {
      isRepeatedlySkipped = true;
      signalSum -= Math.min(0.7, trackStats.skips * 0.25);
      signalCount += 1;
    }
  } else if (legacyFlow) {
    if ((legacyFlow.skips ?? 0) >= 2 && (legacyFlow.plays ?? 0) <= 1) {
      isRepeatedlySkipped = true;
      signalSum -= 0.4;
      signalCount += 1;
    } else if ((legacyFlow.plays ?? 0) > 1) {
      signalSum += Math.min(0.35, (legacyFlow.plays - 1) * 0.12);
      signalCount += 1;
    }
  }

  if (tasteModel) {
    const artistBucket = profile.primaryArtist
      ? tasteModel.artists[profile.primaryArtist]
      : undefined;
    if (artistBucket) {
      const aff = applyTimeDecay(artistBucket, now);
      if (Math.abs(aff) >= 0.08) {
        signalSum += aff * 0.55;
        signalCount += 1;
        if (aff >= 0.25) hasStrongPositiveAffinity = true;
      }
    }

    const subgenreAffs = (profile.subgenres.value ?? [])
      .map((s) => tasteModel.subgenres[s])
      .filter((b): b is TasteSignalBucket => Boolean(b))
      .map((b) => applyTimeDecay(b, now));
    if (subgenreAffs.length > 0) {
      const avgSub = subgenreAffs.reduce((s, v) => s + v, 0) / subgenreAffs.length;
      signalSum += avgSub * 0.45;
      signalCount += 1;
      if (avgSub >= 0.22) hasStrongPositiveAffinity = true;
    }

    const moodAffs = (profile.mood.value ?? [])
      .map((m) => tasteModel.moods[m])
      .filter((b): b is TasteSignalBucket => Boolean(b))
      .map((b) => applyTimeDecay(b, now));
    if (moodAffs.length > 0) {
      const avgMood = moodAffs.reduce((s, v) => s + v, 0) / moodAffs.length;
      signalSum += avgMood * 0.35;
      signalCount += 1;
    }

    const eraBucket = profile.era.value ? tasteModel.eras[profile.era.value] : undefined;
    if (eraBucket) {
      const eraAff = applyTimeDecay(eraBucket, now);
      signalSum += eraAff * 0.25;
      signalCount += 1;
    }
  }

  const normalizedScore =
    signalCount > 0 ? Math.max(-1, Math.min(1, signalSum / Math.max(1, signalCount * 0.7))) : 0;

  if (hasStrongPositiveAffinity && normalizedScore >= 0.2) {
    reasons.push('Based on listening history');
  }

  return {
    score: normalizedScore,
    isRepeatedlySkipped,
    hasStrongPositiveAffinity,
    reasons,
  };
}
