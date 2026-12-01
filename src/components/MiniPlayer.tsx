import React from 'react';
import {
  Heart,
  ListMusic,
  Maximize2,
  Mic2,
  Pause,
  Play,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import { AppSettings, Track } from '../types/music';
import { formatTime } from '../utils/lrcParser';

interface MiniPlayerProps {
  track: Track | null;
  isPlaying: boolean;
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
  currentTime,
  duration,
  isLiked,
  settings,
  onTogglePlay,
  onPrev,
  onNext,
  onToggleLike,
  onExpand,
  onToggleQueue,
  onCycleSing,
  onToggleShuffle,
}) => {
  if (!track) return null;

  const isLight = settings.theme === 'light';
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="fixed bottom-[68px] lg:bottom-3 left-2.5 right-2.5 sm:left-6 sm:right-6 lg:left-72 z-30 pointer-events-none srn-gpu">
      <div
        className={`pointer-events-auto relative mx-auto max-w-5xl rounded-2xl border backdrop-blur-md shadow-2xl overflow-hidden ink-transition ${
          isLight
            ? 'bg-white/92 border-black/10 text-zinc-900'
            : settings.theme === 'oled'
            ? 'bg-zinc-950/95 border-white/15 text-white'
            : 'bg-zinc-900/90 border-white/15 text-white'
        }`}
        style={{
          boxShadow: `0 16px 38px -12px rgba(0,0,0,0.55), 0 0 24px -10px var(--ink-glow)`,
        }}
      >
        {/* Top micro progress bar */}
        <div className="h-[3px] w-full bg-zinc-500/15">
          <div
            className="h-full transition-[width] duration-300 ease-linear"
            style={{ width: `${progressPct}%`, background: 'var(--ink-seekbar)' }}
          />
        </div>

        <div className="flex items-center justify-between gap-3 px-3 py-2.5 sm:px-4">
          {/* Expandable Track Info */}
          <button
            onClick={onExpand}
            className="flex items-center gap-3 min-w-0 flex-1 text-left group cursor-pointer active:scale-[0.98] transition-transform"
            aria-label="Open full-bleed Now Playing view"
          >
            <div className="relative w-11 h-11 rounded-xl overflow-hidden shrink-0 shadow-md">
              <img
                src={track.coverUrl}
                alt={track.title}
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              {isPlaying && (
                <div className="absolute bottom-1 right-1 flex items-end gap-[2px] h-3 px-1 py-0.5 rounded bg-black/65">
                  <span className="w-[2px] h-full rounded-full bg-[var(--ink-primary)] srn-eq-bar" />
                  <span className="w-[2px] h-full rounded-full bg-white srn-eq-bar" style={{ animationDelay: '0.18s' }} />
                  <span className="w-[2px] h-full rounded-full bg-[var(--ink-primary)] srn-eq-bar" style={{ animationDelay: '0.35s' }} />
                </div>
              )}
              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                <Maximize2 className="w-4 h-4 text-white" />
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold truncate group-hover:text-[var(--ink-primary)] transition-colors">
                {track.title}
              </div>
              <div className="text-xs opacity-65 truncate flex items-center gap-2">
                <span>{track.artist}</span>
                <span className="hidden sm:inline font-mono text-[10px] opacity-75">
                  • {formatTime(currentTime)} / {formatTime(duration)}
                </span>
              </div>
            </div>
          </button>

          {/* Controls */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              onClick={() => onToggleLike(track.id)}
              className="hidden sm:flex p-2 rounded-full hover:bg-zinc-500/15 transition"
              title={isLiked ? 'Remove from Favorites' : 'Favorite track'}
              aria-label="Toggle favorite"
            >
              <Heart
                className="w-4 h-4 transition"
                style={isLiked ? { fill: 'var(--ink-primary)', color: 'var(--ink-primary)' } : undefined}
              />
            </button>

            <button
              onClick={onCycleSing}
              className={`hidden md:flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                settings.singMode !== 'off' ? 'border-transparent' : 'border-zinc-500/20 opacity-70 hover:opacity-100'
              }`}
              style={
                settings.singMode !== 'off'
                  ? { background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }
                  : undefined
              }
              title="Cycle Sing Vocal Canceller Mode"
            >
              <Mic2 className="w-3 h-3" />
              {settings.singMode === 'off'
                ? 'Sing'
                : settings.singMode === 'soft'
                ? 'Sing Soft'
                : 'Instrumental'}
            </button>

            {settings.automixEnabled && (
              <span
                className="hidden lg:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-zinc-500/15 opacity-75"
                title={`Automix crossfade (${settings.automixDuration}s)`}
              >
                <Shuffle className="w-2.5 h-2.5" />
                {settings.automixDuration}s
              </span>
            )}

            <button
              onClick={onToggleShuffle}
              className={`relative flex items-center gap-1 px-2 py-1.5 rounded-full transition text-[11px] font-semibold ${
                settings.shuffleEnabled
                  ? 'bg-[var(--ink-primary)]/15 text-[var(--ink-primary)]'
                  : 'opacity-65 hover:opacity-100 hover:bg-zinc-500/15'
              }`}
              title={
                settings.shuffleEnabled
                  ? settings.smartShuffleEnabled
                    ? 'Smart Shuffle ✨ ON (mixing similar songs — click to turn off)'
                    : 'Normal Shuffle ON (click for Smart Shuffle ✨)'
                  : 'Shuffle OFF (click for Shuffle)'
              }
              aria-label="Cycle Shuffle / Smart Shuffle"
            >
              <Shuffle className="w-4 h-4" />
              {settings.shuffleEnabled && settings.smartShuffleEnabled && (
                <>
                  <Sparkles className="w-3 h-3" />
                  <span className="hidden sm:inline">Smart</span>
                </>
              )}
            </button>

            <button
              onClick={onPrev}
              className="p-2 rounded-full hover:bg-zinc-500/15 transition"
              aria-label="Previous track"
            >
              <SkipBack className="w-4 h-4 fill-current" />
            </button>

            <button
              onClick={onTogglePlay}
              className="w-10 h-10 rounded-full flex items-center justify-center shadow-lg transition transform active:scale-95"
              style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>

            <button
              onClick={onNext}
              className="p-2 rounded-full hover:bg-zinc-500/15 transition"
              aria-label="Next track"
            >
              <SkipForward className="w-4 h-4 fill-current" />
            </button>

            <button
              onClick={onToggleQueue}
              className="p-2 rounded-full hover:bg-zinc-500/15 transition"
              title="Up Next Queue"
              aria-label="Toggle Up Next Queue"
            >
              <ListMusic className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});
