import type { FlowTrackStats, Track } from '../types/music';
import { inferGenreFamily, type GenreFamily } from './genreFamily.ts';

/**
 * Shelves built only from the listener's own history: blends (mixes of what they actually play),
 * and "dusty gems" (liked or often-played songs that have not been heard for a while).
 * No network needed, so Home has something personal even offline.
 */

export interface PersonalMix {
  id: string;
  title: string;
  subtitle: string;
  tracks: Track[];
  covers: string[];
  /** 0-359, used to tint the card so every blend looks different. */
  hue: number;
}

export interface PersonalShelves {
  blends: PersonalMix[];
  /** One mix per favourite artist: their best songs plus similar songs from the same kind of music. */
  mixtapes: PersonalMix[];
  dusty: Track[];
}

export interface PersonalShelfInput {
  tracks: Track[];
  flowStats: Record<string, FlowTrackStats | undefined>;
  favoriteIds: string[];
  bannedIds: string[];
  now?: number;
}

const DAY_MS = 86_400_000;
const FAMILY_LABEL: Partial<Record<GenreFamily, string>> = {
  hiphop: 'Hip-hop',
  rnb: 'R&B',
  pop: 'Pop',
  rock: 'Rock',
  metal: 'Metal',
  alt: 'Alt',
  electronic: 'Electronic',
  country: 'Country',
  latin: 'Latin',
  jazz: 'Jazz',
  classical: 'Classical',
};

function primaryArtist(track: Track): string {
  return (track.artist.split(/,|&| feat\.? | ft\.? | x /i)[0] ?? track.artist).trim().toLocaleLowerCase();
}

/** How much the listener seems to like a song: plays and likes count up, skips count down. */
export function tasteScore(stats: FlowTrackStats | undefined, liked: boolean): number {
  const plays = stats?.plays ?? 0;
  const skips = stats?.skips ?? 0;
  return plays + (liked ? 3 : 0) - skips * 1.5;
}

/** Orders songs so the same artist never plays back to back, with at most `perArtist` songs per artist. */
export function interleaveByArtist(scored: Array<{ track: Track; score: number }>, limit: number, perArtist = 3): Track[] {
  const byArtist = new Map<string, Array<{ track: Track; score: number }>>();
  for (const entry of scored) {
    const key = primaryArtist(entry.track);
    const list = byArtist.get(key) ?? [];
    list.push(entry);
    byArtist.set(key, list);
  }
  const queues = [...byArtist.values()]
    .map((list) => list.sort((a, b) => b.score - a.score).slice(0, perArtist))
    .sort((a, b) => b[0].score - a[0].score);
  const out: Track[] = [];
  let round = 0;
  while (out.length < limit) {
    let added = false;
    for (const queue of queues) {
      const entry = queue[round];
      if (!entry) continue;
      out.push(entry.track);
      added = true;
      if (out.length >= limit) break;
    }
    if (!added) break;
    round += 1;
  }
  return out;
}

function describeArtists(tracks: Track[]): string {
  const names: string[] = [];
  for (const track of tracks) {
    const name = track.artist.split(/,|&/)[0]?.trim();
    if (name && !names.some((n) => n.toLocaleLowerCase() === name.toLocaleLowerCase())) names.push(name);
    if (names.length === 3) break;
  }
  return names.length > 0 ? `${names.join(', ')} and more` : '';
}

function hueFor(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 360;
  return h;
}

function toMix(id: string, title: string, tracks: Track[]): PersonalMix {
  const covers: string[] = [];
  for (const track of tracks) {
    if (track.coverUrl && !covers.includes(track.coverUrl)) covers.push(track.coverUrl);
    if (covers.length === 4) break;
  }
  return { id, title, subtitle: describeArtists(tracks), tracks, covers, hue: hueFor(id) };
}

export function buildPersonalShelves(input: PersonalShelfInput): PersonalShelves {
  const now = input.now ?? Date.now();
  const liked = new Set(input.favoriteIds);
  const banned = new Set(input.bannedIds);
  const seen = new Set<string>();

  const pool = input.tracks
    .filter((track) => {
      if (!track || banned.has(track.id) || seen.has(track.id)) return false;
      seen.add(track.id);
      return true;
    })
    .map((track) => {
      const stats = input.flowStats[track.id];
      const isLiked = liked.has(track.id);
      return { track, stats, isLiked, score: tasteScore(stats, isLiked) };
    })
    // A song with no signal at all says nothing about taste.
    .filter((entry) => entry.stats || entry.isLiked)
    .filter((entry) => entry.score > 0);

  const blends: PersonalMix[] = [];

  const everyday = interleaveByArtist(pool, 40);
  if (everyday.length >= 8 && new Set(everyday.map(primaryArtist)).size >= 3) {
    blends.push(toMix('blend-all', 'Your Blend', everyday));
  }

  // More everyday mixes, each only when there are enough songs and artists for it to feel like a real mix.
  const addMix = (id: string, title: string, entries: typeof pool, perArtist = 3) => {
    const tracks = interleaveByArtist(entries, 40, perArtist);
    if (tracks.length < 8 || new Set(tracks.map(primaryArtist)).size < 3) return;
    const ids = new Set(tracks.map((t) => t.id));
    // A mix that is mostly the same songs as one already shown adds nothing.
    const mostlyRepeats = blends.some((b) => {
      let shared = 0;
      for (const t of b.tracks) if (ids.has(t.id)) shared += 1;
      return shared / Math.min(ids.size, b.tracks.length) > 0.85;
    });
    if (!mostlyRepeats) blends.push(toMix(id, title, tracks));
  };
  addMix('blend-repeat', 'On Repeat', pool.filter((e) => (e.stats?.plays ?? 0) >= 2), 4);
  addMix('blend-liked', 'Liked Mix', pool.filter((e) => e.isLiked), 3);
  const thisYear = new Date(now).getFullYear();
  addMix('blend-throwback', 'Throwback', pool.filter((e) => typeof e.track.releaseYear === 'number' && e.track.releaseYear <= thisYear - 8));
  addMix('blend-power', 'Power Hour', pool.filter((e) => typeof e.track.energy === 'number' && e.track.energy >= 0.62));
  addMix('blend-slow', 'Slow Down', pool.filter((e) => typeof e.track.energy === 'number' && e.track.energy <= 0.4));

  const byFamily = new Map<GenreFamily, typeof pool>();
  for (const entry of pool) {
    const family = inferGenreFamily(entry.track);
    if (!family || !FAMILY_LABEL[family]) continue;
    const list = byFamily.get(family) ?? [];
    list.push(entry);
    byFamily.set(family, list);
  }
  const familyBlends = [...byFamily.entries()]
    .map(([family, list]) => ({ family, list, tracks: interleaveByArtist(list, 40) }))
    .filter(({ tracks }) => tracks.length >= 8 && new Set(tracks.map(primaryArtist)).size >= 3)
    .sort((a, b) => b.tracks.length - a.tracks.length)
    .slice(0, 5);
  for (const { family, tracks } of familyBlends) {
    // A family blend identical to the all-round blend adds nothing.
    if (blends[0] && tracks.length === blends[0].tracks.length && tracks.every((t) => blends[0].tracks.includes(t))) continue;
    blends.push(toMix(`blend-${family}`, `${FAMILY_LABEL[family]} Blend`, tracks));
  }

  const dusty = pool
    .filter((entry) => {
      const last = entry.stats?.lastPlayedAt ?? 0;
      const quiet = last === 0 ? entry.isLiked : now - last > 14 * DAY_MS;
      return quiet && (entry.isLiked || (entry.stats?.plays ?? 0) >= 2);
    })
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.track)
    .slice(0, 20);

  // Mixtapes: anchored on the artists the listener loves most.
  const artistTaste = new Map<string, { name: string; score: number; entries: typeof pool }>();
  for (const entry of pool) {
    const key = primaryArtist(entry.track);
    const name = (entry.track.artist.split(/,|&| feat\.? | ft\.? | x /i)[0] ?? entry.track.artist).trim();
    const row = artistTaste.get(key) ?? { name, score: 0, entries: [] };
    row.score += entry.score;
    row.entries.push(entry);
    artistTaste.set(key, row);
  }
  const mixtapes: PersonalMix[] = [];
  const usedSets: Array<Set<string>> = [];
  const seedArtists = [...artistTaste.entries()].filter(([, row]) => row.entries.length >= 1).sort((a, b) => b[1].score - a[1].score);
  for (const [seedKey, row] of seedArtists) {
    if (mixtapes.length >= 10) break;
    const seedFamily = inferGenreFamily(row.entries[0].track);
    const own = [...row.entries].sort((a, b) => b.score - a.score).slice(0, 4);
    const ownIds = new Set(own.map((e) => e.track.id));
    const similar = pool.filter(
      (e) => !ownIds.has(e.track.id) && primaryArtist(e.track) !== seedKey && (!seedFamily || inferGenreFamily(e.track) === seedFamily)
    );
    const tracks = interleaveByArtist([...own, ...similar], 30, 2);
    if (tracks.length < 8 || new Set(tracks.map(primaryArtist)).size < 3) continue;
    const ids = new Set(tracks.map((t) => t.id));
    const overlapsExisting = usedSets.some((other) => {
      let shared = 0;
      for (const id of ids) if (other.has(id)) shared += 1;
      return shared / Math.min(ids.size, other.size) > 0.7;
    });
    if (overlapsExisting) continue;
    usedSets.push(ids);
    mixtapes.push(toMix(`mixtape-${seedKey}`, `${row.name} Mixtape`, tracks));
  }

  return { blends, mixtapes, dusty: dusty.length >= 4 ? dusty : [] };
}
