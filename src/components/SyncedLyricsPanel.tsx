import React, { useEffect, useRef } from 'react';
import { FileText, ImageDown, Languages, Loader2, Minus, Plus, RefreshCw, RotateCcw } from 'lucide-react';
import { Track } from '../types/music';
import { formatTime } from '../utils/lrcParser';

interface SyncedLyricsPanelProps {
  track: Track | null;
  currentTime: number;
  lyricOffset: number;
  bilingualEnabled: boolean;
  isLoading?: boolean;
  onRetryFetchLyrics?: () => void;
  onSeek: (time: number) => void;
  onChangeOffset: (nextOffset: number) => void;
  onToggleBilingual: () => void;
  onAttachLrcFile: (trackId: string, rawLrc: string) => void;
  onOpenLyricCard?: () => void;
  lightSurface?: boolean;
}

export const SyncedLyricsPanel: React.FC<SyncedLyricsPanelProps> = ({
  track,
  currentTime,
  lyricOffset,
  bilingualEnabled,
  isLoading = false,
  onRetryFetchLyrics,
  onSeek,
  onChangeOffset,
  onToggleBilingual,
  onAttachLrcFile,
  onOpenLyricCard,
  lightSurface = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const lyrics = track?.lyrics ?? [];
  const effectiveTime = currentTime + lyricOffset;

  let activeIdx = -1;
  for (let i = 0; i < lyrics.length; i++) {
    if (effectiveTime >= lyrics[i].time) {
      activeIdx = i;
    } else {
      break;
    }
  }

  useEffect(() => {
    // Scroll only the lyrics list itself. scrollIntoView also scrolls every scrollable ancestor,
    // which made the whole player jump up and down each time the lyric line changed.
    const container = containerRef.current;
    const line = activeIdx >= 0 ? lineRefs.current[activeIdx] : null;
    if (!container || !line || container.clientHeight === 0) return;
    const c = container.getBoundingClientRect();
    const l = line.getBoundingClientRect();
    const delta = l.top - c.top - (c.height / 2 - l.height / 2);
    if (Math.abs(delta) > 1) container.scrollBy({ top: delta, behavior: 'smooth' });
  }, [activeIdx, track?.id]);

  const handleLrcUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !track) return;
    const text = await file.text();
    onAttachLrcFile(track.id, text);
    e.target.value = '';
  };

  if (!track) {
    return (
      <div className="h-full flex items-center justify-center text-sm opacity-60">
        Select a track to view time-synced lyrics.
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {/* Lyrics Toolbar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 pb-3 mb-2 border-b ${
          lightSurface ? 'border-black/10' : 'border-white/10'
        }`}
      >
        <div className="flex items-center gap-1.5">
          <span className="text-xs opacity-70 mr-1">Offset:</span>
          <button
            onClick={() => onChangeOffset(Math.round((lyricOffset - 0.1) * 10) / 10)}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition"
            title="Shift lyrics -0.1s"
            aria-label="Decrease lyric offset by 0.1 seconds"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <span className="text-xs font-mono min-w-[46px] text-center font-semibold">
            {lyricOffset >= 0 ? `+${lyricOffset.toFixed(1)}s` : `${lyricOffset.toFixed(1)}s`}
          </span>
          <button
            onClick={() => onChangeOffset(Math.round((lyricOffset + 0.1) * 10) / 10)}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition"
            title="Shift lyrics +0.1s"
            aria-label="Increase lyric offset by 0.1 seconds"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          {Math.abs(lyricOffset) > 0.01 && (
            <button
              onClick={() => onChangeOffset(0)}
              className="p-1.5 rounded-lg hover:bg-white/10 opacity-70 hover:opacity-100"
              title="Reset offset"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onToggleBilingual}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition"
            style={
              bilingualEnabled
                ? {
                    background: 'var(--ink-primary)',
                    color: 'var(--ink-on-primary)',
                    borderColor: 'var(--ink-primary)',
                  }
                : { borderColor: 'rgba(255,255,255,0.18)' }
            }
          >
            <Languages className="w-3.5 h-3.5" />
            Bilingual
          </button>
          {onOpenLyricCard && (
            <button
              onClick={onOpenLyricCard}
              className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border border-white/20 hover:bg-white/10 transition"
              title="Create visual lyric share card"
            >
              <ImageDown className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
              Share Card
            </button>
          )}
          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border border-white/20 hover:bg-white/10 transition"
            title="Load .lrc lyric file for this track"
          >
            <FileText className="w-3.5 h-3.5" />
            Load .LRC
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".lrc,.txt"
            onChange={handleLrcUpload}
            className="hidden"
          />
        </div>
      </div>

      {/* Scrollable Lyric Lines */}
      {isLoading ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center px-6 gap-3 opacity-85">
          <Loader2 className="w-8 h-8 animate-spin text-[var(--ink-primary)]" />
          <div className="text-sm font-semibold">Fetching live synced lyrics...</div>
          <p className="text-xs opacity-65 max-w-xs">
            Matching "{track.title}" by {track.artist}
          </p>
        </div>
      ) : lyrics.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center px-6 gap-3 opacity-80">
          <FileText className="w-10 h-10 opacity-45" />
          <div className="text-sm font-semibold">Lyrics not found automatically</div>
          <p className="text-xs opacity-65 max-w-xs">
            Tap Retry to search again or load an <code className="font-mono">.lrc</code> file manually.
          </p>
          {onRetryFetchLyrics && (
            <button
              onClick={onRetryFetchLyrics}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-bold bg-white/10 hover:bg-white/20 transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Search Lyrics Again
            </button>
          )}
        </div>
      ) : (
        <div
          ref={containerRef}
          className="flex-1 overflow-y-auto pr-2 py-8 space-y-3 scroll-smooth"
        >
          {lyrics.map((line, i) => {
            const isActive = i === activeIdx;
            const isPast = i < activeIdx;
            return (
              <button
                key={`${line.time}-${i}`}
                ref={(el) => {
                  lineRefs.current[i] = el;
                }}
                onClick={() => onSeek(Math.max(0, line.time - lyricOffset))}
                className={`w-full text-left rounded-2xl px-3.5 py-2.5 transition-all duration-300 group cursor-pointer ${
                  isActive
                    ? 'scale-[1.02] bg-white/12 shadow-lg border border-white/15'
                    : isPast
                    ? 'opacity-40 hover:opacity-85 hover:bg-white/5'
                    : 'opacity-65 hover:opacity-95 hover:bg-white/5'
                }`}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span
                    className={`font-extrabold leading-snug transition-all ${
                      isActive ? 'text-xl sm:text-2xl drop-shadow' : 'text-base sm:text-lg'
                    }`}
                    style={isActive ? { color: 'var(--ink-lyrics)' } : undefined}
                  >
                    {line.text}
                  </span>
                  <span className="text-[11px] font-mono opacity-45 group-hover:opacity-80 shrink-0">
                    {formatTime(line.time)}
                  </span>
                </div>
                {bilingualEnabled && line.translation && (
                  <div
                    className={`mt-1 text-xs sm:text-sm font-medium ${
                      isActive ? 'opacity-90' : 'opacity-65'
                    }`}
                  >
                    {line.translation}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
