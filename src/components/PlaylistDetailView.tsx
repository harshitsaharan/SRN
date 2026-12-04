import React from 'react';
import { Loader2, Play, Shuffle } from 'lucide-react';
import { Track } from '../types/music';
import { formatTime } from '../utils/lrcParser';

export interface PlaylistDetailData {
  id: string;
  title: string;
  subtitle: string;
  coverUrl: string;
  accent: string;
  tracks: Track[];
  loading?: boolean;
  error?: string;
  kind?: 'playlist' | 'album' | 'radio' | 'mix';
  officialTrackCount?: number;
}

interface PlaylistDetailViewProps {
  data: PlaylistDetailData;
  currentTrackId: string | null;
  isLight: boolean;
  onPlayTrack: (track: Track, tracks: Track[]) => void;
  onShuffle: (tracks: Track[]) => void;
  onRetry?: () => void;
}

export const PlaylistDetailView: React.FC<PlaylistDetailViewProps> = ({
  data,
  currentTrackId,
  isLight,
  onPlayTrack,
  onShuffle,
  onRetry,
}) => {
  const muted = isLight ? 'text-zinc-500' : 'text-white/55';
  const playableTracks = data.tracks.filter((track) => Boolean(track.audioUrl || track.ytVideoId));

  return (
    <div className="space-y-5 srn-fade-in">
      <header className="grid grid-cols-[112px_minmax(0,1fr)] items-end gap-4 sm:grid-cols-[180px_minmax(0,1fr)]">
        <div className="relative aspect-square overflow-hidden rounded-2xl shadow-2xl">
          {data.coverUrl ? (
            <img src={data.coverUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="h-full w-full bg-gradient-to-br from-zinc-700 to-zinc-950" />
          )}
          <div className="absolute left-0 top-3 h-9 w-1.5 rounded-r-full" style={{ background: data.accent }} />
        </div>
        <div className="min-w-0 pb-1">
          <p className="mb-1 text-[10px] font-black uppercase tracking-[0.18em] text-[var(--ink-primary)]">
            {data.kind === 'album' ? 'Album' : data.kind === 'radio' ? 'Radio' : 'Playlist'}
          </p>
          <h1 className="text-xl font-black leading-tight sm:text-3xl">{data.title}</h1>
          <p className={`mt-2 line-clamp-2 text-xs sm:text-sm ${muted}`}>{data.subtitle}</p>
          <p className={`mt-1 text-[11px] ${muted}`}>
            {data.kind === 'album' && data.officialTrackCount !== undefined
              ? `${data.officialTrackCount} original tracks · ${data.tracks.length} listed`
              : `${data.tracks.length} songs`}
          </p>
          {playableTracks.length > 0 && (
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => onPlayTrack(playableTracks[0], playableTracks)}
                className="inline-flex h-10 items-center gap-2 rounded-full px-5 text-xs font-black"
                style={{ background: data.accent, color: '#fff' }}
              >
                <Play className="h-4 w-4 fill-current" />
                Play
              </button>
              <button
                type="button"
                onClick={() => onShuffle(playableTracks)}
                className="grid h-10 w-10 place-items-center rounded-full border border-white/15 bg-white/[0.06]"
                aria-label={`Shuffle ${data.title}`}
              >
                <Shuffle className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </header>

      {data.loading ? (
        <div role="status" className={`flex items-center justify-center gap-2 py-12 text-sm ${muted}`}>
          <Loader2 className="h-5 w-5 animate-spin text-[var(--ink-primary)]" />
          Loading playlist…
        </div>
      ) : data.error ? (
        <div role="alert" className="rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-5 text-center text-sm">
          <p>{data.error}</p>
          {onRetry && (
            <button type="button" onClick={onRetry} className="mt-3 font-bold underline">
              Retry
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-1">
          {data.tracks.map((track, index) => (
            <button
              key={`${track.id}-${index}`}
              type="button"
              disabled={!track.audioUrl && !track.ytVideoId}
              onClick={() => onPlayTrack(track, playableTracks)}
              className={`flex w-full items-center gap-3 rounded-xl p-2 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
                track.id === currentTrackId ? 'bg-[var(--ink-primary)]/10' : 'hover:bg-white/[0.07]'
              }`}
            >
              <span className={`w-5 shrink-0 text-xs tabular-nums ${muted}`}>{index + 1}</span>
              <img src={track.coverUrl} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-lg object-cover" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold">{track.title}</span>
                <span className={`block truncate text-xs ${muted}`}>
                  {track.artist}{!track.audioUrl && !track.ytVideoId ? ' · No playable source' : ''}
                </span>
              </span>
              <span className={`hidden text-[11px] sm:block ${muted}`}>{formatTime(track.duration)}</span>
              <Play className="h-4 w-4 shrink-0" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
