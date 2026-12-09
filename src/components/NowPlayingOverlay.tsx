import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArtworkImage } from './ArtworkImage';
import {
  ArrowDownToLine,
  ArrowLeft,
  Ban,
  CheckCircle2,
  ChevronRight,
  CloudDownload,
  Copy,
  Cpu,
  Download,
  Gauge,
  Headphones,
  Heart,
  ImageDown,
  Infinity as InfinityIcon,
  ListMusic,
  Loader2,
  MessageSquareQuote,
  Mic2,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AppSettings, Track } from '../types/music';
import { saveCoverArtwork } from '../utils/aiBadge';
import { formatTime } from '../utils/lrcParser';
import { LyricShareModal } from './LyricShareModal';
import { QueuePanel } from './QueueDrawer';
import { SpectrumVisualizer } from './SpectrumVisualizer';
import { SyncedLyricsPanel } from './SyncedLyricsPanel';

interface NowPlayingOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  track: Track | null;
  tracksById: Record<string, Track>;
  queueIds: string[];
  currentIndex: number;
  flowActive: boolean;
  isPlaying: boolean;
  isBuffering?: boolean;
  currentTime: number;
  duration: number;
  isLiked: boolean;
  settings: AppSettings;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (time: number) => void;
  onToggleLike: (id: string) => void;
  onBanTrack: (id: string) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onCycleSing: () => void;
  onOpenDsp: () => void;
  onOpenTelemetry: () => void;
  onAttachLrcFile: (trackId: string, rawLrc: string) => void;
  onPlayAtIndex: (idx: number) => void;
  onReorderQueue: (fromIdx: number, toIdx: number) => void;
  onRemoveAtIndex: (idx: number) => void;
  onClearUpcoming: () => void;
  onShuffleUpcoming: () => void;
  onSaveQueue: (name: string) => void;
  onDownloadUpcoming: () => void;
  onToggleShuffle: () => void;
  smartShuffleLoading?: boolean;
  smartMatchNotice?: string | null;
  recommendationMode?: 'auto_queue' | 'song_radio';
  onRefreshSmartShuffle?: () => void;
  onOpenSleepTimer?: () => void;
  sleepTimerActive?: boolean;
  onShareTrack?: (track: Track) => void;
  onStartRadio?: (track: Track) => void;
  onDownloadTrack?: (track: Track) => Promise<void> | void;
  onSaveOffline?: (track: Track) => Promise<void> | void;
  onRemoveOffline?: (trackId: string) => void;
  isSavingOffline?: boolean;
  autoplaySimilar?: boolean;
  onToggleAutoplaySimilar?: () => void;
  onNotify?: (message: string) => void;
  lyricsLoading?: boolean;
  onRetryFetchLyrics?: () => void;
}

export const NowPlayingOverlay: React.FC<NowPlayingOverlayProps> = React.memo(({
  isOpen,
  onClose,
  track,
  tracksById,
  queueIds,
  currentIndex,
  flowActive,
  isPlaying,
  isBuffering = false,
  currentTime,
  duration,
  isLiked,
  settings,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onToggleLike,
  onBanTrack,
  onUpdateSettings,
  onCycleSing,
  onOpenDsp,
  onOpenTelemetry,
  onAttachLrcFile,
  onPlayAtIndex,
  onReorderQueue,
  onRemoveAtIndex,
  onClearUpcoming,
  onShuffleUpcoming,
  onSaveQueue,
  onDownloadUpcoming,
  onToggleShuffle,
  smartShuffleLoading = false,
  smartMatchNotice = null,
  recommendationMode = 'auto_queue',
  onRefreshSmartShuffle,
  onOpenSleepTimer,
  sleepTimerActive = false,
  onShareTrack,
  onStartRadio,
  onDownloadTrack,
  onSaveOffline,
  onRemoveOffline,
  isSavingOffline = false,
  autoplaySimilar = true,
  onToggleAutoplaySimilar,
  onNotify,
  lyricsLoading = false,
  onRetryFetchLyrics,
}) => {
  const [rightPane, setRightPane] = useState<'lyrics' | 'queue'>('lyrics');
  const [mobileSubPane, setMobileSubPane] = useState<'none' | 'lyrics' | 'queue'>('none');
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [lyricCardOpen, setLyricCardOpen] = useState(false);
  const [artSwipeOffsetX, setArtSwipeOffsetX] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const upcomingQueueCount = useMemo(() => {
    const start = Math.max(0, currentIndex + 1);
    let count = 0;
    for (let i = start; i < queueIds.length; i++) {
      if (tracksById[queueIds[i]]) count++;
    }
    return count;
  }, [currentIndex, queueIds, tracksById]);
  const [heartBurstKey, setHeartBurstKey] = useState(0);
  const lastArtTapRef = useRef<number>(0);
  const artSwipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressArtTapUntilRef = useRef<number>(0);

  const handleDownloadNow = async () => {
    if (!track || !onDownloadTrack || downloading) return;
    setDownloading(true);
    try {
      await onDownloadTrack(track);
    } finally {
      setDownloading(false);
    }
  };

  useEffect(() => {
    if (heartBurstKey === 0) return;
    const tid = setTimeout(() => setHeartBurstKey(0), 820);
    return () => clearTimeout(tid);
  }, [heartBurstKey]);

  useEffect(() => {
    setMoreMenuOpen(false);
    setArtSwipeOffsetX(0);
  }, [track?.id]);

  useEffect(() => {
    if (!isOpen) {
      setMobileSubPane('none');
      setMoreMenuOpen(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (lyricCardOpen) {
        setLyricCardOpen(false);
      } else if (moreMenuOpen) {
        setMoreMenuOpen(false);
      } else if (mobileSubPane !== 'none') {
        setMobileSubPane('none');
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, lyricCardOpen, moreMenuOpen, mobileSubPane, onClose]);

  const activeLyricText = useMemo(() => {
    const lyrics = track?.lyrics;
    if (!lyrics || lyrics.length === 0) return null;
    const effective = currentTime + settings.lyricOffset;
    let low = 0;
    let high = lyrics.length - 1;
    let bestIdx = -1;

    while (low <= high) {
      const mid = (low + high) >> 1;
      if (lyrics[mid].time <= effective) {
        bestIdx = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }

    return bestIdx >= 0 ? lyrics[bestIdx].text : lyrics[0]?.text ?? null;
  }, [track?.lyrics, currentTime, settings.lyricOffset]);

  if (!isOpen || !track) return null;

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const remaining = Math.max(0, duration - currentTime);
  const bitrateBadge = track.bitrateKbps && track.bitrateKbps > 0 ? `${track.bitrateKbps}K` : '320K';

  const cycleRepeat = () => {
    const order: AppSettings['repeatMode'][] = ['off', 'all', 'one'];
    const next = order[(order.indexOf(settings.repeatMode) + 1) % order.length];
    onUpdateSettings({ repeatMode: next });
  };

  const handleArtworkTap = () => {
    if (!track || Date.now() < suppressArtTapUntilRef.current) return;
    const now = Date.now();
    if (now - lastArtTapRef.current < 320) {
      lastArtTapRef.current = 0;
      setHeartBurstKey((k) => k + 1);
      if (!isLiked) {
        onToggleLike(track.id);
        onNotify?.(`Added "${track.title}" to Favorites ♥`);
      } else {
        onNotify?.(`♥ Feeling "${track.title}"`);
      }
    } else {
      lastArtTapRef.current = now;
    }
  };

  const handleArtworkTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.changedTouches[0];
    if (!t || t.clientX <= 36) {
      artSwipeStartRef.current = null;
      return;
    }
    artSwipeStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleArtworkTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = artSwipeStartRef.current;
    const t = e.changedTouches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.25) {
      setArtSwipeOffsetX(Math.max(-54, Math.min(54, dx * 0.45)));
    }
  };

  const handleArtworkTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = artSwipeStartRef.current;
    artSwipeStartRef.current = null;
    setArtSwipeOffsetX(0);
    const t = e.changedTouches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) >= 56 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      suppressArtTapUntilRef.current = Date.now() + 300;
      if (dx < 0) onNext();
      else onPrev();
    }
  };

  const handleArtworkTouchCancel = () => {
    artSwipeStartRef.current = null;
    setArtSwipeOffsetX(0);
  };

  const handleCopyLyricQuote = async () => {
    if (!track) return;
    const line = activeLyricText || track.lyrics[0]?.text;
    const quote = line
      ? `"${line}" — ${track.title} (${track.artist})`
      : `Listening to "${track.title}" by ${track.artist} on SRN`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(quote);
        onNotify?.('Copied lyric quote to clipboard');
      } else {
        onNotify?.(quote);
      }
    } catch {
      onNotify?.(quote);
    }
    setMoreMenuOpen(false);
  };

  return (
    <div className="fixed inset-0 z-[35] flex flex-col bg-[#07070a] text-white overflow-y-auto lg:overflow-hidden srn-slide-up srn-gpu">
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <ArtworkImage
          src={track.coverUrl}
          alt=""
          fallbackTitle={track.title}
          fallbackArtist={track.artist}
          fitWideCover={false}
          className="w-full h-full scale-105 opacity-[0.14]"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(620px circle at 30% 25%, var(--ink-glow), transparent 60%), linear-gradient(180deg, rgba(8,8,12,0.55) 0%, rgba(5,5,8,0.95) 85%)',
          }}
        />
      </div>

      <header className="relative z-10 flex items-center justify-between px-4 sm:px-8 pt-[max(0.85rem,env(safe-area-inset-top))] pb-2 shrink-0">
        <button
          onClick={() => {
            if (mobileSubPane !== 'none') {
              setMobileSubPane('none');
            } else {
              onClose();
            }
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold active:scale-95 transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{mobileSubPane !== 'none' ? 'Player' : 'Back'}</span>
        </button>

        <div className="text-center min-w-0 px-2">
          <div className="text-[10px] font-bold tracking-[0.18em] uppercase text-white/55">
            {flowActive ? 'SRN Flow Radio' : 'Playing From'}
          </div>
          <div className="text-xs font-bold truncate max-w-[180px] sm:max-w-[260px]">
            {track.album && track.album !== 'Global Music Catalog'
              ? track.album
              : track.artist || 'SRN Studio'}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={onOpenDsp}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold transition"
            title="Audio DSP & Equalizer"
          >
            <Sliders className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
            <span className="hidden sm:inline">EQ</span>
          </button>
          <button
            onClick={() => setMoreMenuOpen(true)}
            className="p-2 rounded-full bg-white/10 hover:bg-white/20 transition"
            aria-label="More options"
            title="More options"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </div>
      </header>

      {mobileSubPane !== 'none' && (
        <div className="lg:hidden relative z-10 flex-1 min-h-0 px-4 pb-[max(1.2rem,env(safe-area-inset-bottom))] pt-2 flex flex-col">
          <div className="flex items-center gap-2 pb-3">
            <button
              onClick={() => setMobileSubPane('lyrics')}
              className={`flex-1 py-2 rounded-full text-xs font-bold transition ${
                mobileSubPane === 'lyrics' ? 'bg-white text-black' : 'bg-white/10 text-white/75'
              }`}
            >
              Synced Lyrics
            </button>
            <button
              onClick={() => setMobileSubPane('queue')}
              className={`flex-1 py-2 rounded-full text-xs font-bold transition ${
                mobileSubPane === 'queue' ? 'bg-white text-black' : 'bg-white/10 text-white/75'
              }`}
            >
              Up Next Queue ({upcomingQueueCount})
            </button>
          </div>
          <div className="flex-1 min-h-0 rounded-3xl bg-white/[0.06] border border-white/12 p-4">
            {mobileSubPane === 'lyrics' ? (
              <SyncedLyricsPanel
                track={track}
                currentTime={currentTime}
                lyricOffset={settings.lyricOffset}
                bilingualEnabled={settings.bilingualLyrics}
                isLoading={lyricsLoading}
                onRetryFetchLyrics={onRetryFetchLyrics}
                onSeek={onSeek}
                onChangeOffset={(next) => onUpdateSettings({ lyricOffset: next })}
                onToggleBilingual={() =>
                  onUpdateSettings({ bilingualLyrics: !settings.bilingualLyrics })
                }
                onAttachLrcFile={onAttachLrcFile}
                onOpenLyricCard={() => setLyricCardOpen(true)}
              />
            ) : (
              <QueuePanel
                tracksById={tracksById}
                queueIds={queueIds}
                currentIndex={currentIndex}
                flowActive={flowActive}
                smartShuffleEnabled={settings.shuffleEnabled && settings.smartShuffleEnabled}
                smartShuffleLoading={smartShuffleLoading}
                smartMatchNotice={smartMatchNotice}
                recommendationMode={recommendationMode}
                onStartSongRadio={onStartRadio}
                onRefreshSmartShuffle={onRefreshSmartShuffle}
                onPlayAtIndex={onPlayAtIndex}
                onReorderQueue={onReorderQueue}
                onRemoveAtIndex={onRemoveAtIndex}
                onClearUpcoming={onClearUpcoming}
                onShuffleUpcoming={onShuffleUpcoming}
                onSaveQueue={onSaveQueue}
                onDownloadUpcoming={onDownloadUpcoming}
                autoplaySimilar={autoplaySimilar}
                onToggleAutoplaySimilar={onToggleAutoplaySimilar}
              />
            )}
          </div>
        </div>
      )}

      <div
        className={`relative z-10 flex-1 lg:min-h-0 px-5 sm:px-10 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-2 grid gap-6 items-center max-w-6xl mx-auto w-full ${
          mobileSubPane !== 'none' ? 'hidden lg:grid' : 'grid'
        } grid-cols-1 lg:grid-cols-12`}
      >
        <div className="lg:col-span-5 flex flex-col justify-center gap-3.5 sm:gap-4 min-h-0">
          <div className="relative mx-auto w-full max-w-[270px] sm:max-w-[330px]">
            {isPlaying && (
              <div
                className="absolute -inset-4 rounded-[2rem] blur-2xl pointer-events-none srn-breath-glow"
                style={{ background: 'var(--ink-glow)' }}
              />
            )}
            <div
              onClick={handleArtworkTap}
              onTouchStart={handleArtworkTouchStart}
              onTouchMove={handleArtworkTouchMove}
              onTouchEnd={handleArtworkTouchEnd}
              onTouchCancel={handleArtworkTouchCancel}
              style={{
                transform: artSwipeOffsetX !== 0 ? `translateX(${artSwipeOffsetX}px)` : 'translateX(0px)',
                opacity: artSwipeOffsetX !== 0 ? Math.max(0.75, 1 - Math.abs(artSwipeOffsetX) / 140) : 1,
                transition:
                  artSwipeOffsetX !== 0
                    ? 'none'
                    : 'transform 180ms ease-out, opacity 180ms ease-out',
              }}
              title="Swipe artwork to skip • Double-tap to favorite"
              className="relative aspect-square w-full flex items-center justify-center rounded-3xl overflow-hidden bg-zinc-900 shadow-2xl border border-white/15 cursor-pointer select-none srn-card-interactive touch-pan-y"
            >
              <ArtworkImage
                src={track.coverUrl}
                alt={track.title}
                fallbackTitle={track.title}
                fallbackArtist={track.artist}
                draggable={false}
                className={`w-full h-full transition duration-500 ease-out ${
                  isPlaying ? 'brightness-100' : 'brightness-90'
                }`}
              />
              {settings.spatialEnabled && (
                <span className="absolute top-3 left-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-black/65 border border-white/20">
                  <Headphones className="w-3 h-3 text-[var(--ink-primary)]" />
                  SPATIAL
                </span>
              )}
              {heartBurstKey > 0 && (
                <div
                  key={heartBurstKey}
                  className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/15"
                >
                  <Heart
                    className="w-24 h-24 srn-heart-burst drop-shadow-[0_0_24px_rgba(250,45,72,0.85)]"
                    style={{ fill: 'var(--ink-primary)', color: 'var(--ink-primary)' }}
                  />
                </div>
              )}
            </div>
          </div>

          <div className="mx-auto w-full max-w-[330px]">
            <SpectrumVisualizer isPlaying={isPlaying} height={28} barCount={32} />
          </div>

          <div className="mx-auto w-full max-w-[360px] space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  {!track.isBuiltIn && (
                    <span className="inline-flex items-center justify-center px-1 py-0.5 rounded bg-white/15 text-[9px] font-black shrink-0">
                      {bitrateBadge}
                    </span>
                  )}
                  {track.cachedOffline && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[9px] font-extrabold shrink-0">
                      <CheckCircle2 className="w-2.5 h-2.5" />
                      OFFLINE
                    </span>
                  )}
                  <h1 className="text-xl sm:text-2xl font-black tracking-tight truncate">
                    {track.title}
                  </h1>
                </div>
                <p className="text-sm text-white/65 truncate font-medium">{track.artist}</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {(onSaveOffline || onRemoveOffline) && (track.audioUrl || track.ytVideoId || track.isBuiltIn) && (
                  <button
                    onClick={() => {
                      if (isSavingOffline) return;
                      if (track.cachedOffline && onRemoveOffline) {
                        onRemoveOffline(track.id);
                      } else if (onSaveOffline) {
                        void onSaveOffline(track);
                      }
                    }}
                    disabled={isSavingOffline}
                    className={`p-2.5 rounded-full active:scale-90 transition shrink-0 disabled:opacity-60 ${
                      track.cachedOffline
                        ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                        : 'bg-white/10 hover:bg-white/20'
                    }`}
                    title={
                      isSavingOffline
                        ? 'Saving offline...'
                        : track.cachedOffline
                        ? 'Saved Offline (Tap to Remove)'
                        : 'Save Offline in App'
                    }
                    aria-label="Save offline in app"
                  >
                    {isSavingOffline ? (
                      <Loader2 className="w-5 h-5 animate-spin text-[var(--ink-primary)]" />
                    ) : track.cachedOffline ? (
                      <CheckCircle2 className="w-5 h-5" />
                    ) : (
                      <CloudDownload className="w-5 h-5" />
                    )}
                  </button>
                )}
                {onDownloadTrack && (track.audioUrl || track.isBuiltIn) && (
                  <button
                    onClick={() => void handleDownloadNow()}
                    disabled={downloading}
                    className="p-2.5 rounded-full bg-white/10 hover:bg-white/20 active:scale-90 transition shrink-0 disabled:opacity-60"
                    title="Download Song to Device"
                    aria-label="Download song to device"
                  >
                    {downloading ? (
                      <Loader2 className="w-5 h-5 animate-spin text-[var(--ink-primary)]" />
                    ) : (
                      <ArrowDownToLine className="w-5 h-5" />
                    )}
                  </button>
                )}
                <button
                  onClick={() => onToggleLike(track.id)}
                  className="p-2.5 rounded-full bg-white/10 hover:bg-white/20 active:scale-90 transition shrink-0"
                  title={isLiked ? 'Favorited' : 'Favorite track'}
                  aria-label="Favorite track"
                >
                  <Heart
                    className="w-5 h-5"
                    style={isLiked ? { fill: 'var(--ink-primary)', color: 'var(--ink-primary)' } : undefined}
                  />
                </button>
              </div>
            </div>

            <button
              onClick={() => setMobileSubPane('lyrics')}
              className="lg:hidden w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.06] border border-white/10 text-left text-xs font-medium text-white/85"
            >
              <span className="truncate">
                {lyricsLoading
                  ? 'Fetching live synced lyrics...'
                  : activeLyricText || 'Tap to open synced lyrics'}
              </span>
              <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-65" />
            </button>
          </div>

          <div className="mx-auto w-full max-w-[360px] space-y-1">
            <input
              type="range"
              min={0}
              max={duration || 1}
              step={0.05}
              value={currentTime}
              onChange={(e) => onSeek(parseFloat(e.target.value))}
              aria-label="Seek track position"
              className="srn-slider w-full"
              style={{
                background: `linear-gradient(to right, #ffffff ${progressPct}%, rgba(255,255,255,0.22) ${progressPct}%)`,
              }}
            />
            <div className="flex justify-between items-center text-[11px] font-mono text-white/55">
              <span>{formatTime(currentTime)}</span>
              {isBuffering && (
                <span className="inline-flex items-center gap-1.5 font-sans text-[10px] font-semibold tracking-wide text-white/80 animate-pulse">
                  Loading audio...
                </span>
              )}
              <span>-{formatTime(remaining)}</span>
            </div>
          </div>

          <div className="flex items-center justify-between mx-auto w-full max-w-[340px]">
            <button
              onClick={onToggleShuffle}
              className={`flex items-center gap-1 px-2.5 py-2 rounded-full transition text-[11px] font-bold ${
                settings.shuffleEnabled
                  ? 'text-[var(--ink-primary)] bg-white/10'
                  : 'text-white/60 hover:text-white'
              }`}
              title={
                settings.shuffleEnabled
                  ? settings.smartShuffleEnabled
                    ? 'Smart Shuffle ON'
                    : 'Shuffle ON'
                  : 'Shuffle OFF'
              }
              aria-label="Shuffle"
            >
              <Shuffle className="w-4 h-4" />
              {settings.shuffleEnabled && settings.smartShuffleEnabled && (
                <Sparkles className="w-3 h-3" />
              )}
            </button>

            <button
              onClick={onPrev}
              className="p-2.5 rounded-full hover:bg-white/10 active:scale-90 transition"
              aria-label="Previous track"
            >
              <SkipBack className="w-6 h-6 fill-white" />
            </button>

            <button
              onClick={onTogglePlay}
              className="relative w-14 h-14 rounded-full flex items-center justify-center shadow-2xl transition transform active:scale-95"
              style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isBuffering ? (
                <Loader2 className="w-6 h-6 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-6 h-6 fill-current" />
              ) : (
                <Play className="w-6 h-6 fill-current ml-0.5" />
              )}
            </button>

            <button
              onClick={onNext}
              className="p-2.5 rounded-full hover:bg-white/10 active:scale-90 transition"
              aria-label="Next track"
            >
              <SkipForward className="w-6 h-6 fill-white" />
            </button>

            <button
              onClick={cycleRepeat}
              className={`p-2.5 rounded-full transition ${
                settings.repeatMode !== 'off'
                  ? 'text-[var(--ink-primary)] bg-white/10'
                  : 'text-white/60 hover:text-white'
              }`}
              title={
                settings.repeatMode === 'one'
                  ? 'Repeat: One (current track repeats when finished)'
                  : settings.repeatMode === 'all'
                    ? 'Repeat: All'
                    : 'Repeat: Off (autoplay / queue continues when finished)'
              }
              aria-label="Repeat mode"
            >
              {settings.repeatMode === 'one' ? (
                <Repeat1 className="w-4 h-4" />
              ) : (
                <Repeat className="w-4 h-4" />
              )}
            </button>
          </div>

          <div className="mx-auto w-full max-w-[360px] flex items-center gap-2.5">
            <button
              onClick={() => onUpdateSettings({ muted: !settings.muted })}
              className="text-white/65 hover:text-white"
              aria-label="Mute"
            >
              {settings.muted || settings.volume === 0 ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={settings.muted ? 0 : settings.volume}
              onChange={(e) =>
                onUpdateSettings({ volume: parseFloat(e.target.value), muted: false })
              }
              aria-label="Master volume"
              className="srn-slider flex-1"
              style={{
                background: `linear-gradient(to right, #ffffff ${
                  (settings.muted ? 0 : settings.volume) * 100
                }%, rgba(255,255,255,0.22) ${(settings.muted ? 0 : settings.volume) * 100}%)`,
              }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 mx-auto w-full max-w-[380px]">
            <button
              onClick={() => {
                setMobileSubPane('lyrics');
                setRightPane('lyrics');
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                rightPane === 'lyrics'
                  ? 'lg:bg-white lg:text-black lg:border-white border-white/20 bg-white/10'
                  : 'border-white/20 bg-white/5 hover:bg-white/15'
              }`}
            >
              <MessageSquareQuote className="w-3.5 h-3.5" />
              Lyrics
            </button>

            <button
              onClick={onCycleSing}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition"
              style={
                settings.singMode !== 'off'
                  ? {
                      background: 'var(--ink-primary)',
                      color: 'var(--ink-on-primary)',
                      borderColor: 'var(--ink-primary)',
                    }
                  : { borderColor: 'rgba(255,255,255,0.2)', backgroundColor: 'rgba(255,255,255,0.05)' }
              }
            >
              <Mic2 className="w-3.5 h-3.5" />
              {settings.singMode === 'off'
                ? 'Sing'
                : settings.singMode === 'soft'
                ? 'Sing Soft'
                : 'Inst'}
            </button>

            <button
              onClick={() => onUpdateSettings({ automixEnabled: !settings.automixEnabled })}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition"
              style={
                settings.automixEnabled
                  ? {
                      background: 'var(--ink-primary)',
                      color: 'var(--ink-on-primary)',
                      borderColor: 'var(--ink-primary)',
                    }
                  : { borderColor: 'rgba(255,255,255,0.2)', backgroundColor: 'rgba(255,255,255,0.05)' }
              }
            >
              <Sparkles className="w-3.5 h-3.5" />
              Mix {settings.automixEnabled ? `${settings.automixDuration}s` : 'Off'}
            </button>

            <button
              onClick={() => {
                setMobileSubPane('queue');
                setRightPane('queue');
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                rightPane === 'queue'
                  ? 'lg:bg-white lg:text-black lg:border-white border-white/20 bg-white/10'
                  : 'border-white/20 bg-white/5 hover:bg-white/15'
              }`}
            >
              <ListMusic className="w-3.5 h-3.5" />
              Queue
            </button>
          </div>
        </div>

        <div className="hidden lg:flex lg:col-span-7 h-[74vh] rounded-3xl bg-white/[0.06] border border-white/12 p-5 flex-col min-h-0 srn-gpu">
          {rightPane === 'lyrics' ? (
            <SyncedLyricsPanel
              track={track}
              currentTime={currentTime}
              lyricOffset={settings.lyricOffset}
              bilingualEnabled={settings.bilingualLyrics}
              isLoading={lyricsLoading}
              onRetryFetchLyrics={onRetryFetchLyrics}
              onSeek={onSeek}
              onChangeOffset={(next) => onUpdateSettings({ lyricOffset: next })}
              onToggleBilingual={() =>
                onUpdateSettings({ bilingualLyrics: !settings.bilingualLyrics })
              }
              onAttachLrcFile={onAttachLrcFile}
              onOpenLyricCard={() => setLyricCardOpen(true)}
            />
          ) : (
            <QueuePanel
              tracksById={tracksById}
              queueIds={queueIds}
              currentIndex={currentIndex}
              flowActive={flowActive}
              smartShuffleEnabled={settings.shuffleEnabled && settings.smartShuffleEnabled}
              smartShuffleLoading={smartShuffleLoading}
              smartMatchNotice={smartMatchNotice}
              recommendationMode={recommendationMode}
              onStartSongRadio={onStartRadio}
              onRefreshSmartShuffle={onRefreshSmartShuffle}
              onPlayAtIndex={onPlayAtIndex}
              onReorderQueue={onReorderQueue}
              onRemoveAtIndex={onRemoveAtIndex}
              onClearUpcoming={onClearUpcoming}
              onShuffleUpcoming={onShuffleUpcoming}
              onSaveQueue={onSaveQueue}
              onDownloadUpcoming={onDownloadUpcoming}
              autoplaySimilar={autoplaySimilar}
              onToggleAutoplaySimilar={onToggleAutoplaySimilar}
            />
          )}
        </div>
      </div>

      {moreMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 p-3 sm:p-6"
          onClick={() => setMoreMenuOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl liquid-glass-sheet p-5 space-y-4 text-white srn-slide-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/10">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-xl overflow-hidden shrink-0 bg-zinc-900">
                  <ArtworkImage
                    src={track.coverUrl}
                    alt={track.title}
                    fallbackTitle={track.title}
                    fallbackArtist={track.artist}
                    className="w-full h-full"
                  />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate">{track.title}</div>
                  <div className="text-xs text-white/60 truncate">{track.artist}</div>
                </div>
              </div>
              <button onClick={() => setMoreMenuOpen(false)} className="p-2 rounded-full bg-white/10">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
              {onStartRadio && !track.isBuiltIn && (
                <button
                  onClick={() => {
                    setMoreMenuOpen(false);
                    onStartRadio(track);
                  }}
                  className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15"
                >
                  <Radio className="w-4 h-4 text-[var(--ink-primary)]" />
                  <span>Start Song Radio</span>
                </button>
              )}
              {onToggleAutoplaySimilar && !flowActive && (
                <button
                  onClick={() => onToggleAutoplaySimilar()}
                  className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15"
                >
                  <InfinityIcon className="w-4 h-4 text-[var(--ink-primary)]" />
                  <span>Autoplay: {autoplaySimilar ? 'On' : 'Off'}</span>
                </button>
              )}
              {(onSaveOffline || onRemoveOffline) && (track.audioUrl || track.ytVideoId || track.isBuiltIn) && (
                <button
                  onClick={() => {
                    setMoreMenuOpen(false);
                    if (track.cachedOffline && onRemoveOffline) {
                      onRemoveOffline(track.id);
                    } else if (onSaveOffline) {
                      void onSaveOffline(track);
                    }
                  }}
                  disabled={isSavingOffline}
                  className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15 disabled:opacity-60"
                >
                  {track.cachedOffline ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <CloudDownload className="w-4 h-4 text-[var(--ink-primary)]" />
                  )}
                  <span>
                    {isSavingOffline
                      ? 'Saving Offline...'
                      : track.cachedOffline
                      ? 'Saved Offline ✓'
                      : 'Save Offline'}
                  </span>
                </button>
              )}
              {onDownloadTrack && (track.audioUrl || track.isBuiltIn) && (
                <button
                  onClick={() => {
                    setMoreMenuOpen(false);
                    void handleDownloadNow();
                  }}
                  disabled={downloading}
                  className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15 disabled:opacity-60"
                >
                  <ArrowDownToLine className="w-4 h-4 text-[var(--ink-primary)]" />
                  <span>{downloading ? 'Downloading...' : 'Download Song'}</span>
                </button>
              )}
              <button
                onClick={() => void handleCopyLyricQuote()}
                className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15"
              >
                <Copy className="w-4 h-4 text-[var(--ink-primary)]" />
                <span>Copy Lyric Quote</span>
              </button>
              <button
                onClick={() => {
                  setMoreMenuOpen(false);
                  setLyricCardOpen(true);
                }}
                className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15"
              >
                <ImageDown className="w-4 h-4 text-[var(--ink-primary)]" />
                <span>Share Lyric Card</span>
              </button>
              {onStartRadio && (
                <button
                  onClick={() => {
                    setMoreMenuOpen(false);
                    onStartRadio(track);
                  }}
                  className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15"
                >
                  <Radio className="w-4 h-4 text-[var(--ink-primary)]" />
                  <span>Start Song Radio</span>
                </button>
              )}
              {onShareTrack && (
                <button
                  onClick={() => {
                    setMoreMenuOpen(false);
                    onShareTrack(track);
                  }}
                  className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15"
                >
                  <Share2 className="w-4 h-4 text-[var(--ink-primary)]" />
                  <span>Share Song</span>
                </button>
              )}
              {onOpenSleepTimer && (
                <button
                  onClick={() => {
                    setMoreMenuOpen(false);
                    onOpenSleepTimer();
                  }}
                  className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15"
                >
                  <Moon className="w-4 h-4 text-[var(--ink-primary)]" />
                  <span>{sleepTimerActive ? 'Sleep Timer On' : 'Sleep Timer'}</span>
                </button>
              )}
              <button
                onClick={() => void saveCoverArtwork(track)}
                className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15"
              >
                <Download className="w-4 h-4 text-[var(--ink-primary)]" />
                <span>Save Cover Art</span>
              </button>
              <button
                onClick={() => onUpdateSettings({ spatialEnabled: !settings.spatialEnabled })}
                className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15"
              >
                <Headphones className="w-4 h-4 text-[var(--ink-primary)]" />
                <span>Spatial: {settings.spatialEnabled ? 'On' : 'Off'}</span>
              </button>
              <button
                onClick={() => {
                  setMoreMenuOpen(false);
                  onOpenTelemetry();
                }}
                className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15"
              >
                <Cpu className="w-4 h-4 text-[var(--ink-primary)]" />
                <span>Signal Telemetry</span>
              </button>
              <button
                onClick={() => {
                  setMoreMenuOpen(false);
                  onBanTrack(track.id);
                }}
                className="col-span-2 flex items-center justify-center gap-2 p-3 rounded-2xl bg-rose-500/15 text-rose-300 hover:bg-rose-500/25"
              >
                <Ban className="w-4 h-4" />
                <span>Skip &amp; Ban Track from Flow</span>
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1 px-3 py-2 rounded-2xl bg-white/[0.05] text-xs">
              <div className="flex items-center gap-2">
                <Gauge className="w-4 h-4 text-[var(--ink-primary)]" />
                <span>Speed</span>
                <select
                  value={settings.playbackRate}
                  onChange={(e) => onUpdateSettings({ playbackRate: parseFloat(e.target.value) })}
                  className="bg-zinc-900 border border-white/15 rounded-lg px-2 py-1 font-mono"
                >
                  {[0.5, 0.75, 0.9, 1.0, 1.1, 1.25, 1.5, 2.0].map((r) => (
                    <option key={r} value={r}>
                      {r.toFixed(2).replace(/\.00$/, '.0')}x
                    </option>
                  ))}
                </select>
              </div>
              <button
                onClick={() => onUpdateSettings({ preservesPitch: !settings.preservesPitch })}
                className="px-2.5 py-1 rounded-lg bg-white/10 font-semibold"
              >
                {settings.preservesPitch ? 'Pitch Lock' : 'Varispeed'}
              </button>
            </div>
          </div>
        </div>
      )}

      <LyricShareModal
        isOpen={lyricCardOpen}
        track={track}
        activeLyricText={activeLyricText}
        onClose={() => setLyricCardOpen(false)}
        onNotify={onNotify}
      />
    </div>
  );
});
