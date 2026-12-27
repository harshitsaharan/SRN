import { hdCoverUrl } from '../services/artwork';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeft,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CloudDownload,
  Copy,
  Cpu,
  Download,
  FastForward,
  Gauge,
  Headphones,
  Heart,
  ImageDown,
  ListMusic,
  Loader2,
  MessageSquareQuote,
  Mic2,
  Moon,
  MoreHorizontal,
  Music,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Rewind,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Speaker,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AppSettings, Track } from '../types/music';
import { saveCoverArtwork } from '../utils/aiBadge';
import { formatTime } from '../utils/lrcParser';
import { LyricShareModal } from './LyricShareModal';
import { MarqueeText } from './MarqueeText';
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
  const [heartBurstKey, setHeartBurstKey] = useState(0);
  const [coverExpanded, setCoverExpanded] = useState(false);
  const [closing, setClosing] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [outputOpen, setOutputOpen] = useState(false);
  const [coverTint, setCoverTint] = useState<string | null>(null);
  const [outputName, setOutputName] = useState('This phone');
  const coverRef = useRef<HTMLDivElement>(null);
  const tapTimerRef = useRef<number | null>(null);
  const dragStartRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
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
    if (isOpen) {
      setClosing(false);
      setDragY(0);
      setCoverExpanded(false);
    } else {
      setCoverExpanded(false);
      setOutputOpen(false);
    }
  }, [isOpen, track?.id]);

  // Background takes the colour of the cover (purple cover, purple player; black-and-white cover, grey player).
  const tintCoverUrl = track?.coverUrl;
  useEffect(() => {
    setCoverTint(null);
    if (!isOpen || !tintCoverUrl) return;
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 24;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;
        let r = 0, g = 0, b = 0, w = 0;
        for (let i = 0; i < data.length; i += 4) {
          const max = Math.max(data[i], data[i + 1], data[i + 2]);
          const min = Math.min(data[i], data[i + 1], data[i + 2]);
          const weight = 0.15 + (max - min) / 255; // colourful pixels count more than flat grey
          r += data[i] * weight;
          g += data[i + 1] * weight;
          b += data[i + 2] * weight;
          w += weight;
        }
        if (cancelled || w === 0) return;
        // Keep the warm/rich cover hue vivid like Apple Music's full-bleed backdrop
        const k = 0.78;
        setCoverTint(`rgb(${Math.round((r / w) * k)}, ${Math.round((g / w) * k)}, ${Math.round((b / w) * k)})`);
      } catch {
        /* cover host does not allow reading pixels: keep the default backdrop */
      }
    };
    img.src = tintCoverUrl;
    return () => {
      cancelled = true;
    };
  }, [isOpen, tintCoverUrl]);

  useEffect(
    () => () => {
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    },
    []
  );

  // Best-effort name of the current sound output (labels are only exposed on some browsers/devices).
  useEffect(() => {
    if (!outputOpen) return;
    let cancelled = false;
    try {
      void navigator.mediaDevices?.enumerateDevices?.().then((list) => {
        if (cancelled) return;
        const outs = list.filter((d) => d.kind === 'audiooutput' && d.label);
        const preferred = outs.find((d) => d.deviceId === 'default') ?? outs[0];
        if (preferred?.label) setOutputName(preferred.label.replace(/^Default - /, ''));
      });
    } catch {
      /* no device list available */
    }
    return () => {
      cancelled = true;
    };
  }, [outputOpen]);

  useEffect(() => {
    if (heartBurstKey === 0) return;
    const tid = setTimeout(() => setHeartBurstKey(0), 820);
    return () => clearTimeout(tid);
  }, [heartBurstKey]);

  // Escape first closes the layers inside the player (song menu, lyric card, lyrics/queue pane).
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (lyricCardOpen) setLyricCardOpen(false);
      else if (moreMenuOpen) setMoreMenuOpen(false);
      else if (mobileSubPane !== 'none') setMobileSubPane('none');
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, lyricCardOpen, moreMenuOpen, mobileSubPane]);

  const activeLyricText = useMemo(() => {
    if (!track || track.lyrics.length === 0) return null;
    const effective = currentTime + settings.lyricOffset;
    let found: string | null = null;
    for (let i = 0; i < track.lyrics.length; i++) {
      if (effective >= track.lyrics[i].time) {
        found = track.lyrics[i].text;
      } else {
        break;
      }
    }
    return found ?? track.lyrics[0]?.text ?? null;
  }, [track, currentTime, settings.lyricOffset]);

  if (!isOpen || !track) return null;

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const remaining = Math.max(0, duration - currentTime);

  const cycleRepeat = () => {
    const order: AppSettings['repeatMode'][] = ['off', 'all', 'one'];
    const next = order[(order.indexOf(settings.repeatMode) + 1) % order.length];
    onUpdateSettings({ repeatMode: next });
  };

  const requestClose = () => {
    if (closing) return;
    setClosing(true);
    setDragY(0);
    closeTimerRef.current = window.setTimeout(onClose, 240);
  };

  const toggleCoverExpanded = () => {
    setCoverExpanded((prev) => !prev);
  };

  const handleHeaderTouchStart = (e: React.TouchEvent) => {
    dragStartRef.current = e.touches[0].clientY;
  };
  const handleHeaderTouchMove = (e: React.TouchEvent) => {
    if (dragStartRef.current === null) return;
    setDragY(Math.max(0, e.touches[0].clientY - dragStartRef.current));
  };
  const handleHeaderTouchEnd = () => {
    if (dragStartRef.current === null) return;
    dragStartRef.current = null;
    if (dragY > 110) requestClose();
    else setDragY(0);
  };

  const handleArtworkTap = () => {
    if (!track || Date.now() < suppressArtTapUntilRef.current) return;
    const now = Date.now();
    if (now - lastArtTapRef.current < 320) {
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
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
      // Single tap toggles full-bleed expanded art vs centered rounded cover; double-tap favorites.
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
      tapTimerRef.current = window.setTimeout(toggleCoverExpanded, 330);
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
    <div
      className={`fixed inset-0 z-[35] flex flex-col bg-[#07070a] text-white overflow-y-auto overscroll-none [@media(min-height:660px)]:overflow-hidden lg:overflow-hidden srn-gpu ${closing ? 'srn-player-close' : dragY > 0 ? '' : 'srn-player-open'}`}
      style={dragY > 0 ? { transform: `translate3d(0, ${dragY}px, 0) scale(${1 - Math.min(dragY, 300) / 3000})`, borderRadius: 28, transition: 'none' } : undefined}
    >
      {/* Lightweight GPU-friendly Ambient Backdrop */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <img
          key={`bg-${track.id}`}
          src={track.coverUrl}
          alt=""
          className="w-full h-full object-cover scale-125 opacity-[0.58] blur-3xl srn-fade-in"
        />
        <div
          className="absolute inset-0"
          style={{
            background: coverTint
              ? `linear-gradient(180deg, rgba(14,12,12,0.34) 0%, ${coverTint} 52%, rgba(14,10,10,0.88) 100%)`
              : 'radial-gradient(640px circle at 50% 24%, var(--ink-glow), transparent 62%), linear-gradient(180deg, rgba(12,10,12,0.34) 0%, rgba(10,10,14,0.58) 54%, rgba(7,7,10,0.92) 100%)',
            transition: 'background 0.6s ease',
          }}
        />
      </div>

      {/* Top Header (minimal: clean down chevron + PLAYING FROM; floats over cover when expanded) */}
      <header
        onTouchStart={handleHeaderTouchStart}
        onTouchMove={handleHeaderTouchMove}
        onTouchEnd={handleHeaderTouchEnd}
        onTouchCancel={handleHeaderTouchEnd}
        className={`relative z-20 flex items-center justify-between px-4 sm:px-8 pt-[max(2.35rem,calc(env(safe-area-inset-top)+0.75rem))] lg:pt-4 pb-2 shrink-0 ${
          mobileSubPane === 'none' && coverExpanded
            ? 'max-lg:absolute max-lg:top-0 max-lg:inset-x-0 max-lg:bg-gradient-to-b max-lg:from-black/60 max-lg:via-black/25 max-lg:to-transparent max-lg:pb-8'
            : ''
        }`}
      >
        {mobileSubPane !== 'none' ? (
          <button
            onClick={() => setMobileSubPane('none')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/12 backdrop-blur-md border border-white/15 hover:bg-white/20 text-xs font-semibold active:scale-95 transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Player</span>
          </button>
        ) : (
          <button
            onClick={() => {
              if (coverExpanded) setCoverExpanded(false);
              else requestClose();
            }}
            className="grid h-9 w-9 place-items-center rounded-full hover:bg-white/15 active:scale-95 transition"
            aria-label={coverExpanded ? 'Shrink artwork' : 'Minimize player'}
            title={coverExpanded ? 'Shrink artwork' : 'Minimize'}
          >
            <ChevronDown className="w-6 h-6" />
          </button>
        )}

        <div className="text-center min-w-0 px-2">
          <div className="text-[10px] font-bold tracking-[0.18em] uppercase text-white/65 drop-shadow">
            {flowActive ? 'SRN Flow Radio' : 'Playing From'}
          </div>
          <div className="text-xs font-bold truncate max-w-[190px] sm:max-w-[260px] text-white/95 drop-shadow">
            {track.album || 'Global Music Catalog'}
          </div>
        </div>

        {/* Show EQ & More on mobile Lyrics/Queue sub-pane and Desktop; keep main player view clean */}
        <div className={`${mobileSubPane !== 'none' ? 'flex' : 'hidden lg:flex'} items-center gap-1.5 shrink-0`}>
          <button
            onClick={onOpenDsp}
            className="grid h-9 w-9 sm:w-auto sm:px-3 sm:flex items-center justify-center gap-1.5 rounded-full bg-white/12 backdrop-blur-md border border-white/15 hover:bg-white/20 text-xs font-semibold transition active:scale-95"
            title="Audio DSP & Equalizer"
            aria-label="Audio DSP and Equalizer"
          >
            <Sliders className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
            <span className="hidden sm:inline">EQ</span>
          </button>
          <button
            onClick={() => setMoreMenuOpen(true)}
            className="grid h-9 w-9 place-items-center rounded-full bg-white/12 backdrop-blur-md border border-white/15 hover:bg-white/20 transition active:scale-95"
            aria-label="More options"
            title="More options"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </div>
        {mobileSubPane === 'none' && <span className="lg:hidden w-9 shrink-0" />}
      </header>

      {/* Mobile Full Lyrics / Queue Sub-Pane */}
      {mobileSubPane !== 'none' && (
        <div className="lg:hidden relative z-10 flex-1 min-h-0 min-w-0 px-3.5 pb-[max(1.2rem,env(safe-area-inset-bottom))] pt-2 flex flex-col">
          <div className="flex items-center gap-2.5 pb-3">
            <button
              onClick={() => setMobileSubPane('lyrics')}
              className={`flex-1 py-2.5 rounded-full text-[13px] font-bold transition ${
                mobileSubPane === 'lyrics'
                  ? 'bg-white text-black shadow-lg'
                  : 'bg-white/[0.11] text-white/80 border border-white/10'
              }`}
            >
              Synced Lyrics
            </button>
            <button
              onClick={() => setMobileSubPane('queue')}
              className={`flex-1 py-2.5 rounded-full text-[13px] font-bold transition ${
                mobileSubPane === 'queue'
                  ? 'bg-white text-black shadow-lg'
                  : 'bg-white/[0.11] text-white/80 border border-white/10'
              }`}
            >
              Up Next Queue ({queueIds.length})
            </button>
          </div>
          <div className="flex-1 min-h-0 min-w-0 overflow-hidden rounded-[28px] bg-white/[0.06] border border-white/20 backdrop-blur-xl shadow-2xl p-4">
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
                onRefreshSmartShuffle={onRefreshSmartShuffle}
                onPlayAtIndex={onPlayAtIndex}
                onReorderQueue={onReorderQueue}
                onRemoveAtIndex={onRemoveAtIndex}
                onBanTrack={onBanTrack}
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

      {/* Main Player Layout (Mobile full-bleed expanding cover + feathered controls; Desktop 2-column) */}
      <div
        className={`relative z-10 flex-1 min-h-0 max-lg:px-0 lg:px-10 pb-[max(1rem,env(safe-area-inset-bottom))] max-lg:pt-0 lg:pt-1 grid gap-3 lg:gap-6 items-stretch lg:items-center grid-rows-[minmax(0,1fr)] lg:grid-rows-none max-w-6xl mx-auto w-full ${
          mobileSubPane !== 'none' ? 'hidden lg:grid' : 'grid'
        } grid-cols-1 lg:grid-cols-12`}
      >
        {/* Left: Centered Rounded Cover (taps to expand full-bleed edge-to-edge) + Track Meta + Live Lyric + Transport */}
        <div
          className={`lg:col-span-5 flex flex-col lg:justify-center gap-2 sm:gap-3.5 min-h-0 max-lg:h-full ${
            coverExpanded ? 'max-lg:justify-start' : 'max-lg:justify-evenly'
          }`}
        >
          {/* Album Artwork (starts crisp centered rounded-2xl; single tap expands full-bleed 58svh edge-to-edge) */}
          <div className={`mx-auto w-full lg:max-w-[400px] ${!coverExpanded ? 'max-lg:px-5' : ''}`}>
          <div
            ref={coverRef}
            className={`relative mx-auto transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              coverExpanded
                ? 'w-full lg:w-full'
                : 'w-[min(86vw,390px,46svh)] lg:w-full'
            }`}
          >
            {isPlaying && !coverExpanded && (
              <div
                className="hidden lg:block absolute -inset-4 rounded-[2rem] blur-2xl pointer-events-none srn-breath-glow"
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
                ...(artSwipeOffsetX !== 0
                  ? {
                      transform: `translateX(${artSwipeOffsetX}px)`,
                      opacity: Math.max(0.75, 1 - Math.abs(artSwipeOffsetX) / 140),
                      transition: 'none',
                    }
                  : {}),
                ...(coverExpanded
                  ? {
                      WebkitMaskImage:
                        'linear-gradient(180deg, rgba(0,0,0,0.92) 0%, #000 12%, #000 84%, transparent 100%)',
                      maskImage:
                        'linear-gradient(180deg, rgba(0,0,0,0.92) 0%, #000 12%, #000 84%, transparent 100%)',
                    }
                  : {}),
              }}
              title="Tap to expand full-bleed • Swipe artwork to skip • Double-tap to favorite"
              className={`relative w-full overflow-hidden cursor-pointer select-none touch-pan-y transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                coverExpanded
                  ? 'max-lg:h-[58svh] lg:aspect-square rounded-none lg:rounded-2xl lg:shadow-[0_24px_65px_rgba(0,0,0,0.68)]'
                  : 'aspect-square rounded-2xl shadow-[0_24px_65px_rgba(0,0,0,0.68)]'
              }`}
            >
              <img
                key={`cover-${track.id}`}
                src={hdCoverUrl(track.coverUrl)}
                alt={track.title}
                draggable={false}
                className={`w-full h-full object-cover srn-cover-in transition-transform duration-700 ease-out ${
                  isPlaying || coverExpanded ? 'scale-100' : 'scale-[0.95]'
                }`}
              />
              {Math.abs(artSwipeOffsetX) > 16 && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30 backdrop-blur-[2px] transition-opacity">
                  <div className="grid h-14 w-14 place-items-center rounded-full bg-black/55 border border-white/25 text-white shadow-xl">
                    {artSwipeOffsetX < 0 ? (
                      <FastForward className="w-6 h-6 fill-white ml-0.5" />
                    ) : (
                      <Rewind className="w-6 h-6 fill-white mr-0.5" />
                    )}
                  </div>
                </div>
              )}
              {settings.spatialEnabled && (
                <span className="hidden lg:inline-flex top-3 left-3 absolute items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-black/65 backdrop-blur-md border border-white/20">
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
          </div>

          {/* Live Compact Spectrum */}
          <div className="hidden lg:block mx-auto w-full max-w-[330px]">
            <SpectrumVisualizer isPlaying={isPlaying} height={28} barCount={32} />
          </div>

          {/* Controls Container (overlaps cleanly into the soft bottom feather when expanded) */}
          <div
            className={`max-lg:px-6 flex flex-col gap-3 sm:gap-3.5 ${
              coverExpanded ? 'max-lg:-mt-12 max-lg:flex-1 max-lg:justify-evenly relative z-10' : ''
            }`}
          >

          {/* Track Title, Artist, Favorite, More & Live Inline Synced Lyric */}
          <div className="mx-auto w-full max-w-[380px] space-y-1">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h1 className="text-[22px] sm:text-[23px] font-extrabold tracking-tight leading-snug">
                  <MarqueeText text={track.title} />
                </h1>
                <div className="flex items-center gap-1.5 min-w-0 mt-0.5">
                  {track.cachedOffline && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[9px] font-extrabold shrink-0">
                      <CheckCircle2 className="w-2.5 h-2.5" />
                      OFFLINE
                    </span>
                  )}
                  <MarqueeText text={track.artist} className="text-[16px] text-white/75 font-medium min-w-0" />
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0 pt-0.5">
                <button
                  onClick={() => onToggleLike(track.id)}
                  className="p-2 rounded-full hover:bg-white/10 active:scale-90 transition shrink-0"
                  title={isLiked ? 'Favorited' : 'Favorite track'}
                  aria-label="Favorite track"
                >
                  <Heart
                    className="w-5 h-5"
                    style={isLiked ? { fill: 'var(--ink-primary)', color: 'var(--ink-primary)' } : undefined}
                  />
                </button>
                <button
                  onClick={() => setMoreMenuOpen(true)}
                  className="p-2 rounded-full hover:bg-white/10 active:scale-90 transition shrink-0"
                  aria-label="Song options"
                  title="Song options"
                >
                  <MoreHorizontal className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Live Inline Synced Lyric Line directly under Artist (Apple Music style) */}
            <button
              onClick={() => {
                setMobileSubPane('lyrics');
                setRightPane('lyrics');
              }}
              className={`w-full flex items-center gap-1 pt-0.5 pb-1 text-left text-[13.5px] font-medium text-white/85 hover:text-white transition ${
                rightPane === 'lyrics' ? 'lg:hidden' : ''
              }`}
              aria-label="Open full synced lyrics"
            >
              <span
                key={activeLyricText || (lyricsLoading ? 'loading' : 'tap')}
                className="srn-lyric-line-in inline-flex items-center gap-1.5 min-w-0 max-w-full"
              >
                {!lyricsLoading && activeLyricText && (
                  <Music className="w-3.5 h-3.5 shrink-0 text-white/75" />
                )}
                <span className="truncate">
                  {lyricsLoading
                    ? 'Getting the lyrics'
                    : activeLyricText || 'Tap to open synced lyrics'}
                </span>
                {!lyricsLoading && <ChevronRight className="w-3.5 h-3.5 shrink-0 text-white/60" />}
              </span>
            </button>
          </div>

          {/* Sleek Apple Music Pill Seekbar */}
          <div className="mx-auto w-full max-w-[380px] space-y-1.5">
            <input
              type="range"
              min={0}
              max={duration || 1}
              step={0.05}
              value={currentTime}
              onChange={(e) => onSeek(parseFloat(e.target.value))}
              aria-label="Seek track position"
              className="srn-apple-slider w-full"
              style={{
                background: `linear-gradient(to right, rgba(255,255,255,0.92) ${progressPct}%, rgba(255,255,255,0.22) ${progressPct}%)`,
              }}
            />
            <div className="flex justify-between text-[11px] font-mono tabular-nums text-white/55">
              <span>{formatTime(currentTime)}</span>
              <span>-{formatTime(remaining)}</span>
            </div>
          </div>

          {/* Transport: Previous, Play/Pause, Next */}
          <div className="flex items-center justify-center gap-12 mx-auto w-full max-w-[340px] py-1">
            <button
              onClick={onPrev}
              className="p-3 rounded-full active:scale-90 transition"
              aria-label="Previous track"
            >
              <SkipBack className="w-9 h-9 fill-white" />
            </button>

            <button
              onClick={onTogglePlay}
              className="relative w-16 h-16 rounded-full flex items-center justify-center transition transform active:scale-95"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isBuffering ? (
                <Loader2 className="w-10 h-10 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-11 h-11 fill-white" />
              ) : (
                <Play className="w-11 h-11 fill-white ml-1" />
              )}
            </button>

            <button
              onClick={onNext}
              className="p-3 rounded-full active:scale-90 transition"
              aria-label="Next track"
            >
              <SkipForward className="w-9 h-9 fill-white" />
            </button>
          </div>

          {/* Slim Volume Slider (Desktop; mobile uses hardware buttons or More Menu) */}
          <div className="hidden lg:flex mx-auto w-full max-w-[380px] items-center gap-2.5">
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

          {/* Clean 3-icon bottom row: Lyrics, Sound output, Queue (Shuffle & Repeat live in ••• menu) */}
          <div className="flex items-center justify-around mx-auto w-full max-w-[340px] px-2 pt-1 pb-1">
            <button
              onClick={() => {
                setMobileSubPane('lyrics');
                setRightPane('lyrics');
              }}
              className={`p-2.5 rounded-full active:scale-90 transition ${
                rightPane === 'lyrics' ? 'lg:bg-white/15 lg:text-white text-white/80' : 'text-white/75 hover:text-white'
              }`}
              aria-label="Lyrics"
              title="Lyrics"
            >
              <MessageSquareQuote className="w-6 h-6" />
            </button>

            <button
              onClick={() => setOutputOpen(true)}
              className="p-2.5 rounded-full text-white/75 hover:text-white active:scale-90 transition"
              aria-label="Sound output"
              title="Sound output"
            >
              <Speaker className="w-6 h-6" />
            </button>

            <button
              onClick={() => {
                setMobileSubPane('queue');
                setRightPane('queue');
              }}
              className={`p-2.5 rounded-full active:scale-90 transition ${
                rightPane === 'queue' ? 'lg:bg-white lg:text-black text-white' : 'text-white/75 hover:text-white'
              }`}
              aria-label="Queue"
              title="Queue"
            >
              <ListMusic className="w-6 h-6" />
            </button>
          </div>
          </div>
        </div>

        {/* Desktop Right Panel: Synced Lyrics or Queue */}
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
              onRefreshSmartShuffle={onRefreshSmartShuffle}
              onPlayAtIndex={onPlayAtIndex}
              onReorderQueue={onReorderQueue}
              onRemoveAtIndex={onRemoveAtIndex}
              onBanTrack={onBanTrack}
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

      {/* Liquid Glass Action Sheet (••• More Menu) */}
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
                <img src={track.coverUrl} alt={track.title} className="w-11 h-11 rounded-xl object-cover" />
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
              <button
                onClick={onToggleShuffle}
                className={`flex items-center gap-2 p-3 rounded-2xl transition ${
                  settings.shuffleEnabled ? 'bg-white/15 text-white' : 'bg-white/[0.07] hover:bg-white/15'
                }`}
              >
                <Shuffle className="w-4 h-4 text-[var(--ink-primary)]" />
                <span>
                  {settings.shuffleEnabled
                    ? settings.smartShuffleEnabled
                      ? 'Smart Shuffle: On'
                      : 'Shuffle: On'
                    : 'Shuffle: Off'}
                </span>
              </button>
              <button
                onClick={cycleRepeat}
                className={`flex items-center gap-2 p-3 rounded-2xl transition ${
                  settings.repeatMode !== 'off' ? 'bg-white/15 text-white' : 'bg-white/[0.07] hover:bg-white/15'
                }`}
              >
                {settings.repeatMode === 'one' ? (
                  <Repeat1 className="w-4 h-4 text-[var(--ink-primary)]" />
                ) : (
                  <Repeat className="w-4 h-4 text-[var(--ink-primary)]" />
                )}
                <span>
                  Repeat: {settings.repeatMode === 'off' ? 'Off' : settings.repeatMode === 'all' ? 'All' : 'One'}
                </span>
              </button>
              <button
                onClick={onCycleSing}
                className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15"
              >
                <Mic2 className="w-4 h-4 text-[var(--ink-primary)]" />
                <span>
                  Sing: {settings.singMode === 'off' ? 'Off' : settings.singMode === 'soft' ? 'Soft' : 'Instrumental'}
                </span>
              </button>
              <button
                onClick={() => onUpdateSettings({ automixEnabled: !settings.automixEnabled })}
                className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15"
              >
                <Sparkles className="w-4 h-4 text-[var(--ink-primary)]" />
                <span>Automix: {settings.automixEnabled ? `${settings.automixDuration}s` : 'Off'}</span>
              </button>
              {(onSaveOffline || onRemoveOffline) &&
                !track.id.startsWith('local-') &&
                (track.audioUrl || track.ytVideoId || track.isBuiltIn || track.cachedOffline) && (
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
              {onDownloadTrack && (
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
                <span>Share Song Card</span>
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

            <div className="flex items-center gap-2.5 px-3 py-2 rounded-2xl bg-white/[0.05] text-xs">
              <button
                onClick={() => onUpdateSettings({ muted: !settings.muted })}
                className="text-white/70 hover:text-white shrink-0"
                aria-label="Mute"
              >
                {settings.muted || settings.volume === 0 ? (
                  <VolumeX className="w-4 h-4 text-[var(--ink-primary)]" />
                ) : (
                  <Volume2 className="w-4 h-4 text-[var(--ink-primary)]" />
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
              <span className="text-[11px] font-mono text-white/60 w-8 text-right shrink-0">
                {Math.round((settings.muted ? 0 : settings.volume) * 100)}%
              </span>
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

      {outputOpen && (
        <div className="fixed inset-0 z-[60] flex items-end" role="dialog" aria-label="Sound output">
          <button
            className="absolute inset-0 bg-black/55 srn-fade-in"
            aria-label="Close sound output"
            onClick={() => setOutputOpen(false)}
          />
          <div className="relative w-full rounded-t-3xl bg-[#17171c] border-t border-white/10 px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] srn-slide-up">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/25" />
            <div className="text-base font-bold mb-3">Sound output</div>
            <div className="flex items-center gap-3 rounded-2xl bg-white/[0.07] px-4 py-3 mb-3">
              <Speaker className="w-6 h-6 text-[var(--ink-primary)] shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold truncate">{outputName}</div>
                <div className="text-xs text-white/55">Playing now</div>
              </div>
              <CheckCircle2 className="w-5 h-5 text-[var(--ink-primary)] shrink-0" />
            </div>
            <p className="text-xs text-white/50 mb-3 leading-relaxed">
              Bluetooth, headphones and speakers are switched from your phone&apos;s quick settings. SRN follows
              whichever output is active.
            </p>
            <button
              onClick={() => onUpdateSettings({ loudBoost: settings.loudBoost === false })}
              className={`w-full mb-2 flex items-center justify-between rounded-2xl px-4 py-3 text-left active:scale-[0.99] transition ${
                settings.loudBoost !== false ? 'bg-white text-black' : 'bg-white/10'
              }`}
            >
              <span>
                <span className="block text-sm font-bold">Loud &amp; clear</span>
                <span className={`block text-[11px] ${settings.loudBoost !== false ? 'text-black/60' : 'text-white/50'}`}>
                  Louder, fuller, protected from distortion.
                </span>
              </span>
              <span className="text-xs font-bold">{settings.loudBoost !== false ? 'On' : 'Off'}</span>
            </button>
            <div className="grid grid-cols-3 gap-2">
              <button
                onClick={() => onUpdateSettings({ spatialEnabled: !settings.spatialEnabled })}
                className={`flex flex-col items-center gap-1.5 rounded-2xl px-2 py-3 text-xs font-semibold active:scale-95 transition ${
                  settings.spatialEnabled ? 'bg-white text-black' : 'bg-white/10'
                }`}
              >
                <Headphones className="w-5 h-5" />
                Spatial {settings.spatialEnabled ? 'on' : 'off'}
              </button>
              <button
                onClick={() => {
                  setOutputOpen(false);
                  onOpenDsp();
                }}
                className="flex flex-col items-center gap-1.5 rounded-2xl bg-white/10 px-2 py-3 text-xs font-semibold active:scale-95 transition"
              >
                <Sliders className="w-5 h-5" />
                Equalizer
              </button>
              <button
                onClick={() => {
                  setOutputOpen(false);
                  onOpenSleepTimer?.();
                }}
                className={`flex flex-col items-center gap-1.5 rounded-2xl px-2 py-3 text-xs font-semibold active:scale-95 transition ${
                  sleepTimerActive ? 'bg-white text-black' : 'bg-white/10'
                }`}
              >
                <Moon className="w-5 h-5" />
                Sleep timer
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
