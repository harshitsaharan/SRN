import React, { useRef, useState } from 'react';
import { FastForward, Heart, Loader2, Pause, Play } from 'lucide-react';
import { AppSettings, Track } from '../types/music';
import { ArtworkImage } from './ArtworkImage';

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
  onPrev,
  onNext,
  onToggleLike,
  onExpand,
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
    <div className="fixed bottom-[calc(76px+env(safe-area-inset-bottom))] lg:bottom-4 left-3 right-3 sm:left-6 sm:right-6 lg:left-72 z-30 pointer-events-none srn-gpu srn-slide-up">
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
        className={`pointer-events-auto relative mx-auto max-w-4xl rounded-full backdrop-blur-md overflow-hidden srn-card-interactive touch-pan-y ${
          isLight
            ? 'bg-white/95 border border-black/10 text-zinc-900 shadow-xl'
            : 'liquid-glass-pill text-white'
        }`}
      >
        <div className="flex items-center gap-2 px-2 py-1.5 pr-2.5">
          <button
            onClick={onTogglePlay}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-black shadow-md transition active:scale-90"
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isBuffering ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : isPlaying ? (
              <Pause className="h-4 w-4 fill-current" />
            ) : (
              <Play className="ml-0.5 h-4 w-4 fill-current" />
            )}
          </button>

          <button
            onClick={() => {
              if (Date.now() < suppressClickUntilRef.current) return;
              onExpand();
            }}
            className="flex min-w-0 flex-1 items-center gap-2 text-left group cursor-pointer active:scale-[0.98] transition-transform"
            aria-label="Open Now Playing"
          >
            <div className="relative h-8 w-8 shrink-0 overflow-hidden rounded-lg bg-zinc-900 shadow-md ring-1 ring-white/15 flex items-center justify-center">
              <ArtworkImage
                src={track.coverUrl}
                alt={track.title}
                fallbackTitle={track.title}
                fallbackArtist={track.artist}
                className="h-full w-full"
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                {!track.isBuiltIn && (
                  <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-[3px] bg-white/15 text-[8px] font-black shrink-0 opacity-75">
                    HQ
                  </span>
                )}
                <span className="text-[12.5px] font-bold truncate">{track.title}</span>
              </div>
              <div className="text-[10.5px] opacity-60 truncate">{track.artist}</div>
            </div>
          </button>

          <button
            onClick={onNext}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-white/75 transition hover:bg-white/10 hover:text-white active:scale-90"
            aria-label="Next track"
          >
            <FastForward className="h-3.5 w-3.5 fill-current" />
          </button>

          <button
            onClick={() => onToggleLike(track.id)}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full transition hover:bg-white/10 active:scale-90"
            aria-label={isLiked ? `Unlike ${track.title}` : `Like ${track.title}`}
            aria-pressed={isLiked}
          >
            <Heart className={`h-4 w-4 ${isLiked ? 'fill-rose-500 text-rose-500' : 'text-white/85'}`} />
          </button>
        </div>

        {/* Subtle bottom micro-progress / buffering line */}
        <div className="absolute bottom-0 inset-x-5 h-[2px] bg-white/10 rounded-full overflow-hidden">
          {isBuffering ? (
            <div
              className="h-full w-1/3 rounded-full animate-pulse"
              style={{ background: 'var(--ink-primary)' }}
            />
          ) : (
            <div
              className="h-full transition-[width] duration-300 ease-linear"
              style={{ width: `${progressPct}%`, background: 'var(--ink-primary)' }}
            />
          )}
        </div>
      </div>
    </div>
  );
});
