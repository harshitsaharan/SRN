import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Check,
  ChevronDown,
  ChevronRight,
  Cpu,
  Download,
  FastForward,
  Gauge,
  HardDriveDownload,
  Headphones,
  ListMusic,
  MessageSquareQuote,
  Mic2,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Rewind,
  Share2,
  Shuffle,
  Sliders,
  Sparkles,
  Star,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AppSettings, Track } from '../types/music';
import { saveCoverArtwork } from '../utils/aiBadge';
import { formatTime } from '../utils/lrcParser';
import { QueuePanel } from './QueueDrawer';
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
  onToggleShuffle: () => void;
  smartShuffleLoading?: boolean;
  onRefreshSmartShuffle?: () => void;
  onOpenSleepTimer?: () => void;
  sleepTimerActive?: boolean;
  onDownloadOffline?: (track: Track) => void;
  onShareTrack?: (track: Track) => void;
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
  onToggleShuffle,
  smartShuffleLoading = false,
  onRefreshSmartShuffle,
  onOpenSleepTimer,
  sleepTimerActive = false,
  onDownloadOffline,
  onShareTrack,
  lyricsLoading = false,
  onRetryFetchLyrics,
}) => {
  const [mobilePane, setMobilePane] = useState<'player' | 'lyrics' | 'queue'>('player');
  const [desktopRightPane, setDesktopRightPane] = useState<'lyrics' | 'queue'>('lyrics');
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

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

  return (
    <div className="fixed inset-0 z-[35] flex flex-col bg-[#0b0a0c] text-white overflow-hidden srn-slide-up srn-gpu">
      {/* Ambient Warm Tint Gradient Backdrop */}
      <div
        className="fixed inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(620px circle at 50% 85%, var(--ink-glow), transparent 65%), linear-gradient(180deg, #16141a 0%, #09080b 100%)',
        }}
      />

      {/* MOBILE FULL-BLEED PLAYER VIEW (Screenshots #1, #4, #6) */}
      <div className="lg:hidden relative z-10 flex-1 flex flex-col min-h-0">
        {mobilePane !== 'player' ? (
          <div className="flex-1 flex flex-col min-h-0 px-4 pt-[max(0.85rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between gap-3 pb-3">
              <button
                onClick={() => setMobilePane('player')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 text-xs font-semibold"
              >
                <ArrowLeft className="w-4 h-4" />
                Back
              </button>
              <div className="text-center min-w-0 flex-1">
                <div className="text-xs font-bold truncate">{track.title}</div>
                <div className="text-[11px] opacity-60 truncate">{track.artist}</div>
              </div>
              <button
                onClick={() => setMobilePane(mobilePane === 'lyrics' ? 'queue' : 'lyrics')}
                className="px-3 py-1.5 rounded-full bg-white/10 text-xs font-semibold"
              >
                {mobilePane === 'lyrics' ? 'Queue' : 'Lyrics'}
              </button>
            </div>

            <div className="flex-1 min-h-0 rounded-3xl bg-white/[0.06] border border-white/12 p-4">
              {mobilePane === 'lyrics' ? (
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
                  onClearUpcoming={onClearUpcoming}
                  onShuffleUpcoming={onShuffleUpcoming}
                />
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col justify-between min-h-0">
            {/* Full-Bleed Upper Artwork fading into dark lower controls */}
            <div className="relative w-full h-[50vh] min-h-[280px] shrink-0 overflow-hidden">
              <img
                src={track.coverUrl}
                alt={track.title}
                className="w-full h-full object-cover"
              />
              {/* Top & Bottom Soft Vignettes */}
              <div
                className="absolute inset-0 pointer-events-none"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(0,0,0,0.52) 0%, rgba(0,0,0,0) 28%, rgba(11,10,12,0.35) 70%, #0b0a0c 100%)',
                }}
              />

              {/* Floating Top Header over Artwork */}
              <div className="absolute top-0 inset-x-0 px-4 pt-[max(0.85rem,env(safe-area-inset-top))] flex items-center justify-between">
                <button
                  onClick={onClose}
                  className="p-2 rounded-full bg-black/35 backdrop-blur-sm text-white active:scale-90 transition"
                  aria-label="Back"
                >
                  <ChevronDown className="w-6 h-6" />
                </button>
                <div className="text-center px-3">
                  <div className="text-[10px] font-bold tracking-[0.2em] uppercase text-white/70">
                    {flowActive ? 'Playing From Flow' : 'Playing From'}
                  </div>
                  <div className="text-xs font-bold text-white truncate max-w-[200px]">
                    {track.album || 'SRN Studio'}
                  </div>
                </div>
                <div className="w-10" />
              </div>
            </div>

            {/* Lower Apple Music Controls Block */}
            <div className="flex-1 flex flex-col justify-between px-6 pb-[max(1.2rem,env(safe-area-inset-bottom))] -mt-4 relative z-10">
              {/* Title + Artist + Star + More (...) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {!track.isBuiltIn && (
                        <span className="inline-flex items-center justify-center px-1 py-0.5 rounded bg-white/20 text-[9px] font-black shrink-0">
                          HQ
                        </span>
                      )}
                      <h1 className="text-xl font-black tracking-tight truncate">{track.title}</h1>
                    </div>
                    <p className="text-sm text-white/65 truncate font-medium">{track.artist}</p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => onToggleLike(track.id)}
                      className="p-2 rounded-full hover:bg-white/10 active:scale-90 transition"
                      aria-label="Favorite track"
                    >
                      <Star
                        className="w-5 h-5"
                        style={isLiked ? { fill: 'var(--ink-primary)', color: 'var(--ink-primary)' } : undefined}
                      />
                    </button>
                    <button
                      onClick={() => setMoreMenuOpen(true)}
                      className="p-2 rounded-full bg-white/10 hover:bg-white/20 active:scale-90 transition"
                      aria-label="More options"
                    >
                      <MoreHorizontal className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                {/* Live Lyric Preview Strip */}
                <button
                  onClick={() => setMobilePane('lyrics')}
                  className="w-full flex items-center justify-between gap-2 text-left py-1 text-xs font-medium text-white/80 hover:text-white transition"
                >
                  <span className="truncate">
                    {lyricsLoading
                      ? 'Loading synced lyrics...'
                      : activeLyricText || 'Tap to view synced lyrics'}
                  </span>
                  <ChevronRight className="w-4 h-4 shrink-0 opacity-70" />
                </button>
              </div>

              {/* Clean Pill Seekbar */}
              <div className="space-y-1.5">
                <input
                  type="range"
                  min={0}
                  max={duration || 1}
                  step={0.05}
                  value={currentTime}
                  onChange={(e) => onSeek(parseFloat(e.target.value))}
                  aria-label="Seek track position"
                  className="auris-slider w-full"
                  style={{
                    background: `linear-gradient(to right, #ffffff ${progressPct}%, rgba(255,255,255,0.22) ${progressPct}%)`,
                  }}
                />
                <div className="flex justify-between text-[11px] font-mono text-white/55">
                  <span>{formatTime(currentTime)}</span>
                  <span>-{formatTime(remaining)}</span>
                </div>
              </div>

              {/* Big Centered Transport Controls (Rewind - Play/Pause - FastForward) */}
              <div className="flex items-center justify-center gap-10 py-1">
                <button
                  onClick={onPrev}
                  className="p-2.5 text-white hover:opacity-80 active:scale-90 transition"
                  aria-label="Previous track"
                >
                  <Rewind className="w-8 h-8 fill-white" />
                </button>
                <button
                  onClick={onTogglePlay}
                  className="p-3 text-white hover:scale-105 active:scale-90 transition"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? (
                    <Pause className="w-11 h-11 fill-white" />
                  ) : (
                    <Play className="w-11 h-11 fill-white ml-1" />
                  )}
                </button>
                <button
                  onClick={onNext}
                  className="p-2.5 text-white hover:opacity-80 active:scale-90 transition"
                  aria-label="Next track"
                >
                  <FastForward className="w-8 h-8 fill-white" />
                </button>
              </div>

              {/* Slim Volume Slider */}
              <div className="flex items-center gap-2.5">
                <button
                  onClick={() => onUpdateSettings({ muted: !settings.muted })}
                  className="text-white/55 hover:text-white"
                  aria-label="Mute"
                >
                  {settings.muted || settings.volume === 0 ? (
                    <VolumeX className="w-3.5 h-3.5" />
                  ) : (
                    <Volume1 className="w-3.5 h-3.5" />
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
                  className="auris-slider flex-1"
                  style={{
                    background: `linear-gradient(to right, rgba(255,255,255,0.8) ${
                      (settings.muted ? 0 : settings.volume) * 100
                    }%, rgba(255,255,255,0.2) ${(settings.muted ? 0 : settings.volume) * 100}%)`,
                  }}
                />
                <Volume2 className="w-3.5 h-3.5 text-white/55" />
              </div>

              {/* Bottom 3 Utility Icons: Lyrics | DSP/Audio | Queue/Shuffle */}
              <div className="flex items-center justify-around pt-1">
                <button
                  onClick={() => setMobilePane('lyrics')}
                  className={`p-2 rounded-full transition ${
                    activeLyricText ? 'text-white' : 'text-white/60'
                  }`}
                  aria-label="Lyrics"
                >
                  <MessageSquareQuote className="w-5 h-5" />
                </button>
                <button
                  onClick={onOpenDsp}
                  className={`p-2 rounded-full transition ${
                    settings.singMode !== 'off' || settings.spatialEnabled
                      ? 'text-[var(--ink-primary)]'
                      : 'text-white/60 hover:text-white'
                  }`}
                  aria-label="Audio DSP and Equalizer"
                >
                  <Radio className="w-5 h-5" />
                </button>
                <button
                  onClick={() => setMobilePane('queue')}
                  className={`p-2 rounded-full transition ${
                    settings.shuffleEnabled ? 'text-white' : 'text-white/60'
                  }`}
                  aria-label="Queue and Shuffle"
                >
                  <ListMusic className="w-5 h-5" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* DESKTOP 2-COLUMN PRO LAYOUT */}
      <div className="hidden lg:flex relative z-10 flex-1 flex-col min-h-0">
        <header className="flex items-center justify-between px-8 py-4 shrink-0">
          <button
            onClick={onClose}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold transition"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
          <div className="text-[11px] font-bold tracking-[0.2em] uppercase opacity-70">
            Playing From • {track.album || 'SRN Studio'}
          </div>
          <div className="flex items-center gap-2">
            {onDownloadOffline && track.audioUrl.startsWith('http') && (
              <button
                onClick={() => onDownloadOffline(track)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold"
              >
                {track.cachedOffline ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <HardDriveDownload className="w-3.5 h-3.5" />}
                {track.cachedOffline ? 'Saved' : 'Save Offline'}
              </button>
            )}
            <button
              onClick={onOpenDsp}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold"
            >
              <Sliders className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
              EQ / DSP
            </button>
          </div>
        </header>

        <div className="flex-1 min-h-0 px-10 pb-8 grid grid-cols-12 gap-8 items-center max-w-6xl mx-auto w-full">
          <div className="col-span-5 flex flex-col justify-center gap-5">
            <div className="relative mx-auto w-full max-w-[340px] aspect-square rounded-3xl overflow-hidden shadow-2xl border border-white/15">
              <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" />
            </div>

            <div className="flex items-center justify-between gap-3 mx-auto w-full max-w-[360px]">
              <div className="min-w-0">
                <h1 className="text-2xl font-black truncate">{track.title}</h1>
                <p className="text-sm text-white/65 truncate">{track.artist}</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button onClick={() => onToggleLike(track.id)} className="p-2 rounded-full hover:bg-white/10">
                  <Star
                    className="w-5 h-5"
                    style={isLiked ? { fill: 'var(--ink-primary)', color: 'var(--ink-primary)' } : undefined}
                  />
                </button>
                <button onClick={() => setMoreMenuOpen(true)} className="p-2 rounded-full bg-white/10 hover:bg-white/20">
                  <MoreHorizontal className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="mx-auto w-full max-w-[360px] space-y-1.5">
              <input
                type="range"
                min={0}
                max={duration || 1}
                step={0.05}
                value={currentTime}
                onChange={(e) => onSeek(parseFloat(e.target.value))}
                className="auris-slider w-full"
                style={{
                  background: `linear-gradient(to right, #ffffff ${progressPct}%, rgba(255,255,255,0.22) ${progressPct}%)`,
                }}
              />
              <div className="flex justify-between text-[11px] font-mono text-white/55">
                <span>{formatTime(currentTime)}</span>
                <span>-{formatTime(remaining)}</span>
              </div>
            </div>

            <div className="flex items-center justify-center gap-7 mx-auto w-full max-w-[360px]">
              <button
                onClick={onToggleShuffle}
                className={`p-2 rounded-full transition ${
                  settings.shuffleEnabled ? 'text-[var(--ink-primary)] bg-white/10' : 'text-white/60 hover:text-white'
                }`}
                title="Shuffle / Smart Shuffle"
              >
                <Shuffle className="w-4 h-4" />
              </button>
              <button onClick={onPrev} className="p-2 hover:opacity-80">
                <Rewind className="w-7 h-7 fill-white" />
              </button>
              <button onClick={onTogglePlay} className="p-2 hover:scale-105 transition">
                {isPlaying ? <Pause className="w-10 h-10 fill-white" /> : <Play className="w-10 h-10 fill-white ml-0.5" />}
              </button>
              <button onClick={onNext} className="p-2 hover:opacity-80">
                <FastForward className="w-7 h-7 fill-white" />
              </button>
              <button
                onClick={cycleRepeat}
                className={`p-2 rounded-full transition ${
                  settings.repeatMode !== 'off' ? 'text-[var(--ink-primary)] bg-white/10' : 'text-white/60 hover:text-white'
                }`}
                title={`Repeat: ${settings.repeatMode}`}
              >
                {settings.repeatMode === 'one' ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="col-span-7 h-[74vh] rounded-3xl bg-white/[0.05] border border-white/12 p-5 flex flex-col min-h-0">
            <div className="flex items-center gap-2 pb-3 mb-2 border-b border-white/10">
              <button
                onClick={() => setDesktopRightPane('lyrics')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition ${
                  desktopRightPane === 'lyrics' ? 'bg-white text-black' : 'bg-white/10 text-white/75'
                }`}
              >
                Live Lyrics
              </button>
              <button
                onClick={() => setDesktopRightPane('queue')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition ${
                  desktopRightPane === 'queue' ? 'bg-white text-black' : 'bg-white/10 text-white/75'
                }`}
              >
                Up Next Queue
              </button>
            </div>
            <div className="flex-1 min-h-0">
              {desktopRightPane === 'lyrics' ? (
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
                  onClearUpcoming={onClearUpcoming}
                  onShuffleUpcoming={onShuffleUpcoming}
                />
              )}
            </div>
          </div>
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
                onClick={() => {
                  onToggleShuffle();
                }}
                className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15"
              >
                <Shuffle className="w-4 h-4 text-[var(--ink-primary)]" />
                <span>
                  {settings.shuffleEnabled
                    ? settings.smartShuffleEnabled
                      ? 'Smart Shuffle ✨'
                      : 'Shuffle On'
                    : 'Shuffle Off'}
                </span>
              </button>
              <button
                onClick={cycleRepeat}
                className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15"
              >
                {settings.repeatMode === 'one' ? (
                  <Repeat1 className="w-4 h-4 text-[var(--ink-primary)]" />
                ) : (
                  <Repeat className="w-4 h-4 text-[var(--ink-primary)]" />
                )}
                <span>Repeat: {settings.repeatMode.toUpperCase()}</span>
              </button>
              <button
                onClick={() => {
                  setMoreMenuOpen(false);
                  onOpenDsp();
                }}
                className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15"
              >
                <Sliders className="w-4 h-4 text-[var(--ink-primary)]" />
                <span>Audio DSP &amp; EQ</span>
              </button>
              <button
                onClick={onCycleSing}
                className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15"
              >
                <Mic2 className="w-4 h-4 text-[var(--ink-primary)]" />
                <span>Sing: {settings.singMode}</span>
              </button>
              <button
                onClick={() => onUpdateSettings({ spatialEnabled: !settings.spatialEnabled })}
                className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15"
              >
                <Headphones className="w-4 h-4 text-[var(--ink-primary)]" />
                <span>Spatial: {settings.spatialEnabled ? 'On' : 'Off'}</span>
              </button>
              <button
                onClick={() => onUpdateSettings({ automixEnabled: !settings.automixEnabled })}
                className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15"
              >
                <Sparkles className="w-4 h-4 text-[var(--ink-primary)]" />
                <span>Automix: {settings.automixEnabled ? `${settings.automixDuration}s` : 'Off'}</span>
              </button>
              {onDownloadOffline && track.audioUrl.startsWith('http') && (
                <button
                  onClick={() => {
                    setMoreMenuOpen(false);
                    onDownloadOffline(track);
                  }}
                  className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15"
                >
                  <HardDriveDownload className="w-4 h-4 text-emerald-400" />
                  <span>{track.cachedOffline ? 'Saved Offline' : 'Save Offline'}</span>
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
              {onShareTrack && (
                <button
                  onClick={() => {
                    setMoreMenuOpen(false);
                    onShareTrack(track);
                  }}
                  className="flex items-center gap-2 p-3 rounded-2xl bg-white/[0.07] hover:bg-white/15"
                >
                  <Share2 className="w-4 h-4 text-[var(--ink-primary)]" />
                  <span>Share Track</span>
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
                className="flex items-center gap-2 p-3 rounded-2xl bg-rose-500/15 text-rose-300 hover:bg-rose-500/25"
              >
                <Ban className="w-4 h-4" />
                <span>Skip &amp; Ban</span>
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1 px-3 py-2 rounded-2xl bg-white/[0.05] text-xs">
              <div className="flex items-center gap-2">
                <Gauge className="w-4 h-4 text-[var(--ink-primary)]" />
                <span>Playback Speed</span>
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
    </div>
  );
});
