import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, MoreVertical, Music2, Play, Plus, Shuffle } from 'lucide-react';
import { fetchCollectionCoverArt } from '../services/ytMusicCatalog';
import { Track } from '../types/music';
import { formatTime } from '../utils/lrcParser';
import { ArtworkImage } from './ArtworkImage';
import { SrnLogo } from './SrnLogo';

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
  onAddToQueue?: (track: Track) => void;
  onOpenTrackMenu?: (track: Track) => void;
}

function formatCollectionDuration(tracks: Track[]): string {
  const totalSec = tracks.reduce((sum, t) => sum + (Number.isFinite(t.duration) ? Math.max(0, t.duration) : 0), 0);
  if (totalSec <= 0) return '';
  const mins = Math.round(totalSec / 60);
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours > 0) return `${hours}h ${remMins}min`;
  return `${Math.max(1, mins)}min`;
}

export const PlaylistDetailView: React.FC<PlaylistDetailViewProps> = ({
  data,
  currentTrackId,
  isLight,
  onPlayTrack,
  onShuffle,
  onRetry,
  onAddToQueue,
  onOpenTrackMenu,
}) => {
  const muted = isLight ? 'text-zinc-500' : 'text-white/60';
  const playableTracks = useMemo(
    () => data.tracks.filter((track) => Boolean(track.audioUrl || track.ytVideoId)),
    [data.tracks]
  );

  const [fetchedCover, setFetchedCover] = useState('');
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const rawCover =
    (data.coverUrl && !data.coverUrl.startsWith('data:image/svg+xml') ? data.coverUrl : '') ||
    fetchedCover ||
    data.tracks.find((t) => t.coverUrl && !t.coverUrl.startsWith('data:image/svg+xml'))?.coverUrl ||
    '';

  useEffect(() => {
    setHeroImgFailed(false);
    setFetchedCover('');
    if (data.coverUrl && !data.coverUrl.startsWith('data:image/svg+xml')) return;
    const controller = new AbortController();
    void fetchCollectionCoverArt(data.title, controller.signal).then((url) => {
      if (!controller.signal.aborted && url) setFetchedCover(url);
    });
    return () => controller.abort();
  }, [data.id, data.title, data.coverUrl]);

  const totalDurationLabel = useMemo(() => formatCollectionDuration(data.tracks), [data.tracks]);

  const featuredArtistsLine = useMemo(() => {
    if (data.subtitle && data.subtitle.trim().length > 0) return data.subtitle;
    const names = Array.from(
      new Set(
        data.tracks
          .map((t) => t.artist.split(',')[0]?.trim())
          .filter(Boolean)
      )
    ).slice(0, 3);
    if (names.length === 0) return 'Curated collection';
    if (names.length === 1) return names[0];
    return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  }, [data.subtitle, data.tracks]);

  const kindLabel =
    data.kind === 'album'
      ? 'Album'
      : data.kind === 'radio'
      ? 'Made for you · Radio'
      : data.kind === 'playlist'
      ? 'Playlist'
      : 'Made for you';

  const thumbPreview =
    data.tracks.find((t) => t.coverUrl && !t.coverUrl.startsWith('data:image/svg+xml'))?.coverUrl ||
    rawCover;

  return (
    <div className="space-y-4 srn-fade-in">
      {/* Ambient backdrop + properly framed 1:1 artwork so faces/covers never crop */}
      <header className="space-y-3">
        <div
          className="relative overflow-hidden rounded-2xl border border-white/10 shadow-2xl p-4 sm:p-5"
          style={{
            background: `linear-gradient(145deg, ${data.accent}55 0%, #18181b 55%, #09090b 100%)`,
          }}
        >
          {rawCover && !heroImgFailed && (
            <img
              src={rawCover}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full object-cover blur-2xl scale-110 opacity-45 pointer-events-none"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/55 to-black/30 pointer-events-none" />

          <div className="relative z-10 flex flex-col sm:flex-row sm:items-end gap-4 sm:gap-5">
            <div className="relative w-40 h-40 sm:w-44 sm:h-44 shrink-0 mx-auto sm:mx-0 overflow-hidden rounded-xl shadow-2xl border border-white/15 bg-zinc-900">
              {rawCover && !heroImgFailed ? (
                <img
                  src={rawCover}
                  alt={data.title}
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="h-full w-full object-cover object-center"
                />
              ) : (
                <div className="h-full w-full flex items-center justify-center bg-gradient-to-br from-zinc-800 via-zinc-900 to-black">
                  <Music2 className="h-10 w-10 text-white/30" />
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-1.5 text-center sm:text-left">
              <h1 className="text-xl sm:text-3xl font-black tracking-tight text-white leading-tight drop-shadow-md">
                {data.title}
              </h1>
              <p className="text-xs sm:text-sm font-medium text-white/75 line-clamp-2">
                {featuredArtistsLine}
              </p>
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-xs pt-0.5">
                <SrnLogo size={16} animated={false} className="shrink-0" />
                <span className="font-bold text-white">{kindLabel}</span>
                <span className="text-white/50">·</span>
                <span className="tabular-nums text-white/70">
                  {data.kind === 'album' && data.officialTrackCount !== undefined
                    ? `${data.officialTrackCount} original tracks · ${data.tracks.length} listed`
                    : `${data.tracks.length} songs${totalDurationLabel ? ` · ${totalDurationLabel}` : ''}`}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Compact action toolbar */}
        {playableTracks.length > 0 && (
          <div className="flex items-center justify-between gap-3 px-0.5">
            <div className="flex items-center gap-2.5">
              {thumbPreview && (
                <div className="h-9 w-7 overflow-hidden rounded-md border border-white/15 bg-zinc-900 shadow shrink-0">
                  <img
                    src={thumbPreview}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </div>
              )}
              {onAddToQueue && (
                <button
                  type="button"
                  onClick={() => {
                    playableTracks.slice(0, 10).forEach((t) => onAddToQueue(t));
                  }}
                  className={`grid h-8 w-8 place-items-center rounded-full border transition active:scale-95 ${
                    isLight
                      ? 'border-black/15 text-zinc-700 hover:bg-black/5'
                      : 'border-white/20 text-white/80 hover:bg-white/10'
                  }`}
                  title="Add tracks to Up Next Queue"
                  aria-label={`Queue ${data.title}`}
                >
                  <Plus className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onShuffle(playableTracks)}
                className={`grid h-9 w-9 place-items-center rounded-full border transition active:scale-95 ${
                  isLight
                    ? 'border-black/15 bg-black/5 text-zinc-800 hover:bg-black/10'
                    : 'border-white/15 bg-white/[0.06] text-white/85 hover:bg-white/[0.12]'
                }`}
                title={`Shuffle ${data.title}`}
                aria-label={`Shuffle ${data.title}`}
              >
                <Shuffle className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onPlayTrack(playableTracks[0], playableTracks)}
                className="grid h-10 w-10 place-items-center rounded-full shadow-lg transition hover:scale-105 active:scale-95"
                style={{ background: data.accent || 'var(--ink-primary)', color: '#fff' }}
                title={`Play ${data.title}`}
                aria-label={`Play ${data.title}`}
              >
                <Play className="h-4 w-4 fill-current ml-0.5" />
              </button>
            </div>
          </div>
        )}
      </header>

      {data.loading ? (
        <div role="status" className={`flex items-center justify-center gap-2 py-10 text-sm ${muted}`}>
          <Loader2 className="h-4 w-4 animate-spin text-[var(--ink-primary)]" />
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
          {data.tracks.map((track, index) => {
            const isCurrent = track.id === currentTrackId;
            return (
              <div
                key={`${track.id}-${index}`}
                className={`flex w-full items-center gap-2.5 rounded-xl p-1.5 pr-2 transition ${
                  isCurrent ? 'bg-[var(--ink-primary)]/12' : 'hover:bg-white/[0.06]'
                }`}
              >
                <button
                  type="button"
                  disabled={!track.audioUrl && !track.ytVideoId}
                  onClick={() => onPlayTrack(track, playableTracks)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className={`w-5 shrink-0 text-center text-[11px] tabular-nums ${muted}`}>
                    {index + 1}
                  </span>
                  <div className="h-11 w-11 shrink-0 rounded-lg overflow-hidden bg-zinc-900">
                    <ArtworkImage
                      src={track.coverUrl}
                      alt={track.title}
                      fallbackTitle={track.title}
                      fallbackArtist={track.artist}
                      loading="lazy"
                      className="h-full w-full"
                    />
                  </div>
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block truncate text-[13px] font-bold ${
                        isCurrent ? 'text-[var(--ink-primary)]' : ''
                      }`}
                    >
                      {track.title}
                    </span>
                    <span className={`block truncate text-[11px] ${muted}`}>
                      {track.artist}
                      {!track.audioUrl && !track.ytVideoId ? ' · No playable source' : ''}
                    </span>
                  </span>
                  <span className={`hidden text-[11px] tabular-nums sm:block ${muted}`}>
                    {formatTime(track.duration)}
                  </span>
                </button>
                {onOpenTrackMenu ? (
                  <button
                    type="button"
                    onClick={() => onOpenTrackMenu(track)}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full opacity-65 hover:opacity-100 hover:bg-white/10"
                    aria-label={`Options for ${track.title}`}
                  >
                    <MoreVertical className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!track.audioUrl && !track.ytVideoId}
                    onClick={() => onPlayTrack(track, playableTracks)}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full opacity-75 hover:opacity-100 hover:bg-white/10 disabled:opacity-30"
                    aria-label={`Play ${track.title}`}
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
