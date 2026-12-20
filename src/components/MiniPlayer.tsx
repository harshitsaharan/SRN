import React, { useRef, useState } from 'react';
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
  /** Phone only: shrink into the slim bar that sits between the dock bubbles while the page is scrolled. */
  compact?: boolean;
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
  onPrev,
  onNext,
  onToggleLike,
  onExpand,
  compact = false,
}) => {
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickUntilRef = useRef(0);

  if (!track) return null;

  const isLight = settings.theme === 'light';
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.changedTouches[0];
    if (!t || t.clientX <= 36) {
      swipeStartRef.current = null;
      return;
    }
    swipeStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    const t = e.changedTouches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.25) {
      setDragOffsetX(Math.max(-28, Math.min(28, dx * 0.45)));
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    setDragOffsetX(0);
    const t = e.changedTouches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      suppressClickUntilRef.current = Date.now() + 280;
      if (dx < 0) onNext();
      else onPrev();
    }
  };

  const handleTouchCancel = () => {
    swipeStartRef.current = null;
    setDragOffsetX(0);
  };

  return (
    <div
      className={`fixed lg:bottom-4 sm:left-6 sm:right-6 lg:left-72 z-30 pointer-events-none transition-all duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        compact
          ? 'max-lg:bottom-[calc(10px+env(safe-area-inset-bottom))] max-lg:left-[74px] max-lg:right-[74px] sm:max-lg:left-[82px] sm:max-lg:right-[82px]'
          : 'bottom-[calc(76px+env(safe-area-inset-bottom))] left-3 right-3'
      }`}
    >
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        style={
          dragOffsetX !== 0
            ? { transform: `translateX(${dragOffsetX}px)`, transition: 'none' }
            : undefined
        }
        className={`pointer-events-auto relative mx-auto max-w-4xl rounded-full overflow-hidden touch-pan-y transition-[box-shadow,border-color,background-color] duration-[300ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.985] ${
          isLight
            ? 'bg-white/85 border border-black/10 text-zinc-900 shadow-xl backdrop-blur-2xl saturate-150'
            : 'liquid-glass-dock text-white'
        }`}
      >
        <div
          className={`flex items-center gap-2.5 transition-all duration-300 ${
            compact ? 'max-lg:h-[52px] max-lg:px-2 max-lg:pr-2.5 px-2.5 py-2 pr-3' : 'px-2.5 py-2 pr-3'
          }`}
        >
          <button
            onClick={() => {
              if (Date.now() < suppressClickUntilRef.current) return;
              onExpand();
            }}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left group cursor-pointer active:scale-[0.98] transition-transform"
            aria-label="Open Now Playing"
          >
            <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-full shadow-md ring-1 ring-white/15">
              <img
                src={track.coverUrl}
                alt={track.title}
                className="h-full w-full object-cover"
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[13px] font-bold tracking-tight truncate">{track.title}</span>
              </div>
              <div className={`text-[11px] opacity-65 truncate ${compact ? 'max-lg:hidden' : ''}`}>{track.artist}</div>
            </div>
          </button>

          <button
            onClick={onTogglePlay}
            className={`grid h-8 w-8 shrink-0 place-items-center rounded-full transition active:scale-90 ${
              isLight
                ? 'text-zinc-900 hover:bg-black/5'
                : 'text-white hover:bg-white/10'
            }`}
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isBuffering ? (
              <Loader2 className="h-[18px] w-[18px] animate-spin" />
            ) : isPlaying ? (
              <Pause className="h-[18px] w-[18px] fill-current" />
            ) : (
              <Play className="ml-0.5 h-[18px] w-[18px] fill-current" />
            )}
          </button>

          <button
            onClick={onNext}
            className={`grid h-8 w-8 shrink-0 place-items-center rounded-full transition active:scale-90 ${
              isLight
                ? 'text-zinc-700 hover:bg-black/5 hover:text-zinc-900'
                : 'text-white/85 hover:bg-white/10 hover:text-white'
            } ${compact ? 'max-lg:hidden' : ''}`}
            aria-label="Next track"
          >
            <FastForward className="h-4 w-4 fill-current" />
          </button>

          <button
            onClick={() => onToggleLike(track.id)}
            className={`hidden sm:grid h-8 w-8 shrink-0 place-items-center rounded-full transition active:scale-90 ${
              isLight ? 'hover:bg-black/5' : 'hover:bg-white/10'
            } ${compact ? 'max-lg:hidden' : ''}`}
            aria-label={isLiked ? `Unlike ${track.title}` : `Like ${track.title}`}
            aria-pressed={isLiked}
          >
            <Heart
              className={`h-4 w-4 ${
                isLiked ? 'fill-rose-500 text-rose-500' : isLight ? 'text-zinc-700' : 'text-white/85'
              }`}
            />
          </button>
        </div>

        {/* Subtle bottom micro-progress line */}
        <div
          className={`absolute bottom-0 inset-x-7 h-[1.5px] rounded-full overflow-hidden opacity-75 ${
            isLight ? 'bg-black/10' : 'bg-white/10'
          }`}
        >
          <div
            className="h-full transition-[width] duration-300 ease-linear"
            style={{ width: `${progressPct}%`, background: 'var(--ink-primary)' }}
          />
        </div>
      </div>
    </div>
  );
});
