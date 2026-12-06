import { FlowTrackStats, Track } from '../types/music';

function normalizeArtistName(name: string): string {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function countLocalArtistPlays(
  artistName: string,
  flowStats: Record<string, FlowTrackStats>,
  tracksById: Record<string, Track>
): number {
  const expected = normalizeArtistName(artistName);
  if (!expected) return 0;

  return Object.entries(flowStats).reduce((total, [trackId, stats]) => {
    const track = tracksById[trackId];
    if (!track || !Number.isFinite(stats.plays) || stats.plays <= 0) return total;
    const creditedArtists = track.artist
      .split(/[,/&|•]|\b(?:feat(?:uring)?|ft)\.?\b/i)
      .map(normalizeArtistName)
      .filter(Boolean);
    return creditedArtists.includes(expected) ? total + stats.plays : total;
  }, 0);
}
