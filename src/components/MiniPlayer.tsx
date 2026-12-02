import React from 'react';
import { FastForward, Loader2, Pause, Play } from 'lucide-react';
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
  settings,
  onTogglePlay,
  onNext,
  onExpand,
}) => {
  if (!track) return null;

  const isLight = settings.theme === 'light';
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="fixed bottom-[76px] lg:bottom-4 left-3 right-3 sm:left-6 sm:right-6 lg:left-72 z-30 pointer-events-none srn-gpu srn-slide-up">
      <div
        className={`pointer-events-auto relative mx-auto max-w-4xl rounded-full backdrop-blur-md overflow-hidden srn-card-interactive ${
          isLight
            ? 'bg-white/95 border border-black/10 text-zinc-900 shadow-xl'
            : 'liquid-glass-pill text-white'
        }`}
      >
        <div className="flex items-center justify-between gap-3 px-2.5 py-2 pr-4">
          {/* Circular Art + Track Title/Artist */}
          <button
            onClick={onExpand}
            className="flex items-center gap-3 min-w-0 flex-1 text-left group cursor-pointer active:scale-[0.98] transition-transform"
            aria-label="Open Now Playing"
          >
            <div className="relative w-10 h-10 rounded-full overflow-hidden shrink-0 shadow-md ring-1 ring-white/15">
              <img
                src={track.coverUrl}
                alt={track.title}
                className={`w-full h-full object-cover srn-spin-slow ${isPlaying ? '' : 'srn-spin-paused'}`}
              />
              {isPlaying && (
                <div className="absolute inset-0 bg-black/35 flex items-end justify-center pb-1.5 gap-[2px]">
                  <span className="w-[2px] h-2.5 rounded-full bg-white srn-eq-bar" />
                  <span className="w-[2px] h-3.5 rounded-full bg-[var(--ink-primary)] srn-eq-bar" style={{ animationDelay: '0.18s' }} />
                  <span className="w-[2px] h-2 rounded-full bg-white srn-eq-bar" style={{ animationDelay: '0.34s' }} />
                </div>
              )}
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

          {/* Apple-style Minimal Play + FastForward */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={onTogglePlay}
              className="p-2 rounded-full hover:bg-white/10 active:scale-90 transition relative"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isBuffering ? (
                <Loader2 className="w-5 h-5 animate-spin text-[var(--ink-primary)]" />
              ) : isPlaying ? (
                <Pause className="w-5 h-5 fill-current" />
              ) : (
                <Play className="w-5 h-5 fill-current ml-0.5" />
              )}
            </button>
            <button
              onClick={onNext}
              className="p-2 rounded-full hover:bg-white/10 active:scale-90 transition"
              aria-label="Next track"
            >
              <FastForward className="w-5 h-5 fill-current" />
            </button>
          </div>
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
