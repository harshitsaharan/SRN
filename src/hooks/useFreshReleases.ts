import { useEffect, useState } from 'react';
import { fetchFreshReleases } from '../services/ytMusicCatalog';
import type { Track } from '../types/music';

const CACHE_KEY = 'srn_fresh_releases_v1';
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;

interface Cached {
  key: string;
  at: number;
  tracks: Track[];
}

function read(key: string): Track[] | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Cached;
    if (parsed.key !== key || Date.now() - parsed.at > CACHE_TTL_MS || !Array.isArray(parsed.tracks)) return null;
    return parsed.tracks;
  } catch {
    return null;
  }
}

/** New songs from the listener's own artists. Cached for 12 hours so Home does not refetch on every open. */
export function useFreshReleases(artists: string[], enabled: boolean): Track[] {
  const [tracks, setTracks] = useState<Track[]>([]);
  const key = artists.slice(0, 5).join('|').toLowerCase();

  useEffect(() => {
    if (!enabled || !key) {
      setTracks([]);
      return;
    }
    const cached = read(key);
    if (cached) {
      setTracks(cached);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const fresh = await fetchFreshReleases(key.split('|'), 14, controller.signal);
        if (controller.signal.aborted) return;
        setTracks(fresh);
        if (fresh.length > 0) {
          try {
            localStorage.setItem(CACHE_KEY, JSON.stringify({ key, at: Date.now(), tracks: fresh } satisfies Cached));
          } catch {
            // Storage full: refetch next time.
          }
        }
      } catch {
        if (!controller.signal.aborted) setTracks([]);
      }
    }, 2200);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [key, enabled]);

  return tracks;
}
