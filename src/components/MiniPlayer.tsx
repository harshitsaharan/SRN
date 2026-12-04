import React from 'react';
import { FastForward, Heart, Loader2, Pause, Play } from 'lucide-react';
import { AppSettings, Track } from '../types/music';

interface MiniPlayerProps {
  track: Track | null;
  isPlaying: boolean;
  isBuffering?: boolean;
  currentTime: number;
  duration: number;
  isLiked: boolean;
  settings: AppSettings;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleLike: (id: string) => void;
  onExpand: () => void;
  onToggleQueue: () => void;
  onCycleSing: () => void;
  onToggleShuffle: () => void;
}

export const MiniPlayer: React.FC<MiniPlayerProps> = React.memo(({
  track,
  isPlaying,
  isBuffering = false,
  currentTime,
  duration,
  isLiked,
  settings,
  onTogglePlay,
  onNext,
  onToggleLike,
  onExpand,
}) => {
  if (!track) return null;

  const isLight = settings.theme === 'light';
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="fixed bottom-[calc(84px+env(safe-area-inset-bottom))] lg:bottom-4 left-3 right-3 sm:left-6 sm:right-6 lg:left-72 z-30 pointer-events-none srn-gpu srn-slide-up">
      <div
        className={`pointer-events-auto relative mx-auto max-w-4xl rounded-full backdrop-blur-md overflow-hidden srn-card-interactive ${
          isLight
            ? 'bg-white/95 border border-black/10 text-zinc-900 shadow-xl'
            : 'liquid-glass-pill text-white'
        }`}
      >
        <div className="flex items-center gap-2.5 px-2.5 py-2 pr-3">
          <button
            onClick={onTogglePlay}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-black shadow-md transition active:scale-90"
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isBuffering ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : isPlaying ? (
              <Pause className="h-5 w-5 fill-current" />
            ) : (
              <Play className="ml-0.5 h-5 w-5 fill-current" />
            )}
          </button>

          <button
            onClick={onExpand}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left group cursor-pointer active:scale-[0.98] transition-transform"
            aria-label="Open Now Playing"
          >
            <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg shadow-md ring-1 ring-white/15">
              <img
                src={track.coverUrl}
                alt={track.title}
                className="h-full w-full object-cover"
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                {!track.isBuiltIn && (
                  <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-[3px] bg-white/15 text-[8px] font-black shrink-0 opacity-75">
                    HQ
                  </span>
                )}
                <span className="text-[13px] font-bold truncate">{track.title}</span>
              </div>
              <div className="text-[11px] opacity-60 truncate">{track.artist}</div>
            </div>
          </button>

          <button
            onClick={onNext}
            className="grid h-9 w-8 shrink-0 place-items-center rounded-full text-white/75 transition hover:bg-white/10 hover:text-white active:scale-90"
            aria-label="Next track"
          >
            <FastForward className="h-4 w-4 fill-current" />
          </button>

          <button
            onClick={() => onToggleLike(track.id)}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full transition hover:bg-white/10 active:scale-90"
            aria-label={isLiked ? `Unlike ${track.title}` : `Like ${track.title}`}
            aria-pressed={isLiked}
          >
            <Heart className={`h-5 w-5 ${isLiked ? 'fill-rose-500 text-rose-500' : 'text-white/85'}`} />
          </button>
        </div>

        {/* Subtle bottom micro-progress line */}
        <div className="absolute bottom-0 inset-x-5 h-[2px] bg-white/10 rounded-full overflow-hidden">
          <div
            className="h-full transition-[width] duration-300 ease-linear"
            style={{ width: `${progressPct}%`, background: 'var(--ink-primary)' }}
          />
        </div>
      </div>
    </div>
  );
});
