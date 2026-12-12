import { useEffect, useRef, useState } from 'react';
import { getRecommendedTracks } from '../services/playbackIntelligence';
import type { QueueMode, Track } from '../types/music';

const CACHE_KEY = 'srn_because_played_v1';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

interface CachedShelf {
  seedId: string;
  at: number;
  tracks: Track[];
}

function readCache(seedId: string): Track[] | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedShelf;
    if (parsed.seedId !== seedId || Date.now() - parsed.at > CACHE_TTL_MS || !Array.isArray(parsed.tracks)) return null;
    return parsed.tracks;
  } catch {
    return null;
  }
}

function writeCache(seedId: string, tracks: Track[]): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ seedId, at: Date.now(), tracks } satisfies CachedShelf));
  } catch {
    // Storage full or blocked: the shelf just refetches next time.
  }
}

/**
 * "Because you played X": similar songs for the last song the listener heard, found by the same
 * recommendation engine the queue uses, so the Home shelf matches what the queue would play.
 */
export function useBecauseYouPlayed({
  seed,
  userId,
  excludeIds,
  historyTracks,
  queueMode,
  enabled,
}: {
  seed: Track | undefined;
  userId: string | undefined;
  excludeIds: string[];
  historyTracks: Track[];
  queueMode: QueueMode;
  enabled: boolean;
}): { tracks: Track[]; loading: boolean } {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);
  const latest = useRef({ excludeIds, historyTracks, queueMode });
  latest.current = { excludeIds, historyTracks, queueMode };

  const seedId = seed?.id;
  useEffect(() => {
    if (!enabled || !seed || !userId) {
      setTracks([]);
      return;
    }
    const cached = readCache(seed.id);
    if (cached) {
      setTracks(cached);
      return;
    }
    let cancelled = false;
    // Wait a moment so this does not compete with the rest of Home for the network.
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const recs = await getRecommendedTracks({
          userId,
          currentTrackId: seed.id,
          currentTrack: seed,
          previousTrack: seed,
          excludeTrackIds: latest.current.excludeIds,
          limit: 12,
          historyTracks: latest.current.historyTracks,
          queueMode: latest.current.queueMode,
        });
        if (cancelled) return;
        setTracks(recs);
        if (recs.length > 0) writeCache(seed.id, recs);
      } catch {
        if (!cancelled) setTracks([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // The seed id is what matters; the other inputs are read from the ref when the timer fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedId, userId, enabled]);

  return { tracks, loading };
}
