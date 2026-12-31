import type { Track } from '../types/music';
import { compareGenres } from './genreFamily.ts';
import { sceneOfArtist, scenesCompatible, seedScene } from './sceneArtists.ts';

export interface TwistStat {
  plays: number;
  skips: number;
  lastPlayedAt: number;
}

const DAY = 86400000;

function firstArtist(t: Track): string {
  return ((t.artist ?? '').split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0] ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Every few songs the queue gets a twist: a song the listener really likes (played often, rarely skipped,
 * not heard in the last two days) from the same genre and scene as the seed. A queue made only of
 * "similar" songs feels flat; a favourite in between keeps it personal without breaking the vibe.
 */
export function injectFavouriteTwist(options: {
  picked: Track[];
  seed: Track;
  library: Record<string, Track>;
  stats: Record<string, TwistStat | undefined>;
  excludeIds?: string[];
  now?: number;
  positions?: number[];
}): Track[] {
  const { picked, seed, library, stats, excludeIds = [], now = Date.now(), positions = [3, 8] } = options;
  if (picked.length < 4) return picked;
  const taken = new Set([seed.id, ...excludeIds, ...picked.map((t) => t.id)]);
  const seedArtist = firstArtist(seed);
  const sScene = seedScene(seed.artist, seed.title);
  const pickedArtists = new Set(picked.map(firstArtist));

  const favourites = Object.entries(stats)
    .map(([id, s]) => ({ track: library[id], s }))
    .filter((x): x is { track: Track; s: TwistStat } => Boolean(x.track && x.s))
    .filter(({ track, s }) => {
      if (taken.has(track.id)) return false;
      if (!track.id.startsWith('local-') && !track.audioUrl && !track.ytVideoId) return false;
      if (s.plays < 3 || s.skips / Math.max(1, s.plays) > 0.34) return false;
      if (now - s.lastPlayedAt < 2 * DAY) return false;
      const rel = compareGenres(seed, track);
      if (rel !== 'same' && rel !== 'near') return false;
      if (sScene && !scenesCompatible(sScene, sceneOfArtist(track.artist, track.title))) return false;
      const a = firstArtist(track);
      return a !== seedArtist && !pickedArtists.has(a);
    })
    .sort((a, b) => b.s.plays - 2 * b.s.skips - (a.s.plays - 2 * a.s.skips));

  if (favourites.length === 0) return picked;
  const out = [...picked];
  const used = new Set<string>();
  let inserted = 0;
  for (const pos of positions) {
    if (pos > out.length) break;
    const next = favourites.find(({ track }) => !used.has(firstArtist(track)));
    if (!next) break;
    used.add(firstArtist(next.track));
    out.splice(pos + inserted, 0, {
      ...next.track,
      isSmartPick: true,
      smartSeedTitle: seed.title,
    });
    inserted++;
  }
  return out.slice(0, picked.length);
}
