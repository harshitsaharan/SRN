import type { Track } from '../types/music';
import { inferTrackVibe } from './universalRecommendationEngine';

export interface AudioFeatureProfile {
  valence: number;
  acousticness: number;
  danceability: number;
  instrumentalness: number;
  speechiness: number;
  energy?: number;
  tempo?: number;
}

export type TrackWithAudioMeta = Track &
  Partial<AudioFeatureProfile> & {
    smartReason?: string;
    recommendationOrigin?: string;
  };

function clamp01(val: unknown, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  if (val < 0) return 0;
  if (val > 1) return 1;
  return Number(val.toFixed(3));
}

export function extractAudioFeatures(track: TrackWithAudioMeta): AudioFeatureProfile {
  const vibe = inferTrackVibe(track);
  const text = `${track.title} ${track.artist} ${track.album || ''} ${track.genre || ''}`.toLowerCase();

  let valence = 0.52;
  let acousticness = 0.25;
  let danceability = 0.55;
  let instrumentalness = 0.08;
  let speechiness = 0.08;
  let energy = typeof track.energy === 'number' ? track.energy : 0.6;

  switch (vibe) {
    case 'sad':
      valence = 0.22;
      acousticness = 0.52;
      danceability = 0.34;
      energy = track.energy ?? 0.35;
      break;
    case 'romantic':
      valence = 0.64;
      acousticness = 0.46;
      danceability = 0.48;
      energy = track.energy ?? 0.48;
      break;
    case 'chill_lofi':
      valence = 0.45;
      acousticness = 0.58;
      danceability = 0.44;
      instrumentalness = 0.24;
      energy = track.energy ?? 0.38;
      break;
    case 'hiphop_urban':
      valence = 0.54;
      acousticness = 0.14;
      danceability = 0.74;
      speechiness = 0.26;
      energy = track.energy ?? 0.72;
      break;
    case 'party_hype':
      valence = 0.82;
      acousticness = 0.08;
      danceability = 0.85;
      speechiness = 0.12;
      energy = track.energy ?? 0.88;
      break;
    case 'devotional_sufi':
      valence = 0.58;
      acousticness = 0.62;
      danceability = 0.38;
      energy = track.energy ?? 0.45;
      break;
    default:
      valence = 0.55;
      acousticness = 0.28;
      danceability = 0.56;
      energy = track.energy ?? 0.6;
      break;
  }

  if (/\b(unplugged|acoustic|piano|guitar|strings|sitar|flute)\b/i.test(text)) {
    acousticness = clamp01(acousticness + 0.22, acousticness);
    danceability = clamp01(danceability - 0.12, danceability);
  }
  if (/\b(instrumental|karaoke|beat|bgm|score|theme)\b/i.test(text)) {
    instrumentalness = clamp01(Math.max(instrumentalness, 0.78), instrumentalness);
    speechiness = 0.03;
  }
  if (/\b(rap|hip\s*hop|cypher|freestyle|diss|poetry|shayari)\b/i.test(text)) {
    speechiness = clamp01(Math.max(speechiness, 0.34), speechiness);
  }

  const profile: AudioFeatureProfile = {
    valence: clamp01(track.valence, valence),
    acousticness: clamp01(track.acousticness, acousticness),
    danceability: clamp01(track.danceability, danceability),
    instrumentalness: clamp01(track.instrumentalness, instrumentalness),
    speechiness: clamp01(track.speechiness, speechiness),
    energy: clamp01(energy, 0.6),
  };

  if (typeof track.tempo === 'number' && Number.isFinite(track.tempo) && track.tempo > 0) {
    profile.tempo = Math.round(track.tempo);
  }

  return profile;
}

export function buildFeaturePatch(
  track: TrackWithAudioMeta,
  rawFeatures?: Partial<AudioFeatureProfile> | null
): AudioFeatureProfile {
  const base = extractAudioFeatures(track);
  const src: Partial<AudioFeatureProfile> = rawFeatures ?? {};

  const patch: AudioFeatureProfile = {
    valence: clamp01(src.valence, base.valence),
    acousticness: clamp01(src.acousticness, base.acousticness),
    danceability: clamp01(src.danceability, base.danceability),
    instrumentalness: clamp01(src.instrumentalness, base.instrumentalness),
    speechiness: clamp01(src.speechiness, base.speechiness),
    energy: clamp01(src.energy, base.energy ?? 0.6),
  };

  if (typeof src.tempo === 'number' && Number.isFinite(src.tempo) && src.tempo > 0) {
    patch.tempo = Math.round(src.tempo);
  } else if (base.tempo !== undefined) {
    patch.tempo = base.tempo;
  }

  return patch;
}

export function applyFeaturesToTrack(
  track: TrackWithAudioMeta,
  rawFeatures?: Partial<AudioFeatureProfile> | null
): Track {
  const patch = buildFeaturePatch(track, rawFeatures);

  return {
    ...track,
    valence: patch.valence,
    acousticness: patch.acousticness,
    danceability: patch.danceability,
    instrumentalness: patch.instrumentalness,
    speechiness: patch.speechiness,
    energy: patch.energy,
    ...(patch.tempo !== undefined ? { tempo: patch.tempo } : {}),
  };
}

export async function enrichTracksWithAudioFeatures(
  tracks: Track[],
  concurrency = 4,
  signal?: AbortSignal
): Promise<Track[]> {
  if (!Array.isArray(tracks) || tracks.length === 0) return [];

  const results: Track[] = new Array(tracks.length);
  const workerCount = Math.max(1, Math.min(concurrency, tracks.length));
  let nextIndex = 0;

  const runWorker = async () => {
    while (nextIndex < tracks.length) {
      if (signal?.aborted) break;
      const idx = nextIndex++;
      const current = tracks[idx];
      if (!current) continue;
      results[idx] = applyFeaturesToTrack(current);
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

  for (let i = 0; i < tracks.length; i++) {
    if (!results[i]) {
      results[i] = applyFeaturesToTrack(tracks[i]);
    }
  }

  return results;
}
