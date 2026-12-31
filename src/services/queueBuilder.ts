/**
 * Queue builder helpers inspired by Auris (https://github.com/OreoMuncher45/Auris, GPL-3.0).
 * Keeps AutoPlay stations de-duplicated across reordered artist credits and audio/video cuts,
 * prefers catalogue audio over music videos, and applies per-batch artist caps.
 */
import type { Track } from '../types/music';

/** Maximum tracks by one artist in a single extension batch. */
export const PER_ARTIST_LIMIT = 2;

/** The seed artist gets more room per batch, but not the whole station. */
export const SEED_ARTIST_LIMIT = 4;

const NOISE_RX =
  /\((?:official|lyric|lyrics|lyrical|audio|video|visuali[sz]er|full song|hd|4k|feat\.?|ft\.?|featuring)[^)]*\)|\(from[^)]*\)|\[[^\]]*]|\b(?:official (?:video|audio|music video)|lyrical video|full video|4k video)\b/gi;
const TOPIC_RX = /\s*-\s*topic\b/gi;
const PUNCTUATION_RX = /[^\p{L}\p{N}]+/gu;
const SPACES_RX = /\s+/g;

/**
 * `Kesariya (From "Brahmastra") | Official Video` and `Kesariya` collapse to the same key.
 * Remix and cover markers stay intact so alternate recordings remain distinct.
 */
export function normalisedQueueTitle(raw: string): string {
  return (raw ?? '')
    .toLocaleLowerCase()
    .split(' | ')[0]
    .replace(NOISE_RX, ' ')
    .replace(PUNCTUATION_RX, ' ')
    .replace(SPACES_RX, ' ')
    .trim();
}

/** Splits a credit line into normalized artist tokens so billing order stops mattering. */
export function queueArtistSet(raw: string): Set<string> {
  const parts = (raw ?? '')
    .toLocaleLowerCase()
    .replace(TOPIC_RX, ' ')
    .split(/,|&|·|•|;|\bfeat\.?\b|\bft\.?\b|\bwith\b|\s+x\s+/i)
    .map((part) => part.replace(PUNCTUATION_RX, ' ').replace(SPACES_RX, ' ').trim())
    .filter(Boolean);
  return new Set(parts);
}

/**
 * Checks whether two queue entries are the same recording across audio/video IDs
 * and reordered multi-artist credits.
 */
export function isSameRecording(
  a: Pick<Track, 'id' | 'ytVideoId' | 'title' | 'artist'>,
  b: Pick<Track, 'id' | 'ytVideoId' | 'title' | 'artist'>
): boolean {
  if (a.id && b.id && a.id === b.id) return true;
  if (a.ytVideoId && b.ytVideoId && a.ytVideoId === b.ytVideoId) return true;
  const title = normalisedQueueTitle(a.title);
  if (!title || title !== normalisedQueueTitle(b.title)) return false;
  const left = queueArtistSet(a.artist);
  const right = queueArtistSet(b.artist);
  if (left.size === 0 && right.size === 0) return true;
  if (left.size === 0 || right.size === 0) return false;
  for (const name of left) {
    if (right.has(name)) return true;
  }
  return false;
}

/**
 * Selects up to `limit` tracks from `candidates` to append after `existing`:
 * - prefers catalogue audio cuts over music videos when any audio cuts exist,
 * - drops duplicates matching `isSameRecording`,
 * - applies per-batch artist caps (`SEED_ARTIST_LIMIT` for seed artist, `PER_ARTIST_LIMIT` for peers)
 *   using sorted credit keys so reordered billing counts as one artist.
 */
export function extendQueueBatch(
  existing: readonly Track[],
  candidates: readonly Track[],
  limit = 10,
  seedTrack?: Pick<Track, 'artist'>
): Track[] {
  if (limit <= 0 || candidates.length === 0) return [];
  const taken: Track[] = [...existing];
  const perArtist = new Map<string, number>();
  const seedRef = seedTrack ?? existing[existing.length - 1];
  const seedArtists = seedRef ? queueArtistSet(seedRef.artist) : new Set<string>();
  const out: Track[] = [];

  const runPass = (list: readonly Track[]) => {
    for (const candidate of list) {
      if (out.length >= limit) break;
      if (taken.some((item) => isSameRecording(item, candidate))) continue;

      const artists = queueArtistSet(candidate.artist);
      let blocked = false;
      for (const name of artists) {
        const cap = seedArtists.has(name) ? SEED_ARTIST_LIMIT : PER_ARTIST_LIMIT;
        if ((perArtist.get(name) ?? 0) >= cap) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      for (const name of artists) {
        perArtist.set(name, (perArtist.get(name) ?? 0) + 1);
      }

      taken.push(candidate);
      out.push(candidate);
    }
  };

  const songsOnly = candidates.filter((t) => !t.isVideo);
  if (songsOnly.length > 0) {
    runPass(songsOnly);
  }
  // Only fall back to video candidates (still deduped & capped) when no audio cut could be added.
  if (out.length === 0 && songsOnly.length < candidates.length) {
    runPass(candidates);
  }
  return out;
}

/** Never returns an unchanged permutation when at least two items can move. */
export function avoidIdentityShuffle<T>(original: readonly T[], shuffled: readonly T[]): T[] {
  if (original.length <= 1) return [...shuffled];
  const unchanged =
    original.length === shuffled.length && original.every((val, idx) => val === shuffled[idx]);
  if (!unchanged) return [...shuffled];
  return [...shuffled.slice(1), shuffled[0]];
}
