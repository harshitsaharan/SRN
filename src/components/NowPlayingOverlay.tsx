import React, { useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Bot,
  Check,
  Cpu,
  Download,
  Gauge,
  HardDriveDownload,
  Headphones,
  Heart,
  ListMusic,
  MessageSquareQuote,
  Mic2,
  Moon,
  Pause,
  Play,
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
} from 'lucide-react';
import { AppSettings, Track } from '../types/music';
import { isLikelyAiTrack, saveCoverArtwork } from '../utils/aiBadge';
import { formatTime } from '../utils/lrcParser';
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

export const NowPlayingOverlay: React.FC<NowPlayingOverlayProps> = ({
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
  const [rightPane, setRightPane] = useState<'none' | 'lyrics' | 'queue'>('lyrics');

  if (!isOpen || !track) return null;

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const remaining = Math.max(0, duration - currentTime);

  const cycleRepeat = () => {
    const order: AppSettings['repeatMode'][] = ['off', 'all', 'one'];
    const next = order[(order.indexOf(settings.repeatMode) + 1) % order.length];
    onUpdateSettings({ repeatMode: next });
  };

  return (
    <div className="fixed inset-0 z-[35] flex flex-col bg-[#080910] text-white overflow-y-auto lg:overflow-hidden srn-slide-up srn-gpu">
      {/* Lightweight GPU-friendly ambient artwork backdrop (no heavy CSS blur filter lag) */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <img
          src={track.coverUrl}
          alt=""
          className="w-full h-full object-cover scale-105 opacity-[0.18]"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 25% 22%, var(--ink-glow), transparent 58%), linear-gradient(180deg, rgba(8,9,16,0.55) 0%, rgba(7,8,14,0.94) 72%, #07080e 100%)',
          }}
        />
      </div>

      {/* Top Bar */}
      <header className="relative z-10 flex items-center justify-between px-4 sm:px-8 pt-[max(0.85rem,env(safe-area-inset-top))] pb-3 shrink-0">
        <button
          onClick={onClose}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md text-xs font-semibold transition"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>

        <div className="hidden md:flex items-center gap-2 text-[11px] font-bold tracking-widest uppercase opacity-70">
          <span>SRN</span>
          <span>•</span>
          <span>Now Playing</span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          {onDownloadOffline && track.audioUrl.startsWith('http') && (
            <button
              onClick={() => onDownloadOffline(track)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition ${
                track.cachedOffline
                  ? 'bg-emerald-500/25 text-emerald-300'
                  : 'bg-white/10 hover:bg-white/20'
              }`}
              title={track.cachedOffline ? 'Saved Offline' : 'Download Song Offline'}
            >
              {track.cachedOffline ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <HardDriveDownload className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">{track.cachedOffline ? 'Saved' : 'Save'}</span>
            </button>
          )}
          {onShareTrack && (
            <button
              onClick={() => onShareTrack(track)}
              className="flex items-center gap-1.5 p-2 sm:px-3 sm:py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-medium transition"
              title="Share Track"
            >
              <Share2 className="w-3.5 h-3.5" />
            </button>
          )}
          {onOpenSleepTimer && (
            <button
              onClick={onOpenSleepTimer}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition ${
                sleepTimerActive
                  ? 'bg-[var(--ink-primary)] text-[var(--ink-on-primary)]'
                  : 'bg-white/10 hover:bg-white/20'
              }`}
              title="Sleep Timer"
            >
              <Moon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{sleepTimerActive ? 'Timer' : 'Sleep'}</span>
            </button>
          )}
          <button
            onClick={() => void saveCoverArtwork(track)}
            className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-medium transition"
            title="Save Cover Art"
          >
            <Download className="w-3.5 h-3.5" />
            Art
          </button>
          <button
            onClick={onOpenTelemetry}
            className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-mono transition"
            title="Inspect Signal Path & Bitrate Telemetry"
          >
            <Cpu className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
            {track.format.split(' ')[0]} • {track.bitrateKbps}k
          </button>
          <button
            onClick={onOpenDsp}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-medium transition"
          >
            <Sliders className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
            <span>EQ</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <div
        className={`relative z-10 flex-1 lg:min-h-0 px-4 sm:px-10 pb-[max(1.5rem,env(safe-area-inset-bottom))] grid gap-6 items-center ${
          rightPane === 'none'
            ? 'grid-cols-1 max-w-xl mx-auto w-full'
            : 'grid-cols-1 lg:grid-cols-12 max-w-6xl mx-auto w-full'
        }`}
      >
        {/* Left: Artwork + Transport + Audio Controls */}
        <div
          className={`flex flex-col justify-center gap-4 min-h-0 ${
            rightPane === 'none' ? '' : 'lg:col-span-5'
          }`}
        >
          {/* Album Art */}
          <div className="relative mx-auto w-full max-w-[320px] sm:max-w-[360px] aspect-square rounded-3xl overflow-hidden shadow-2xl border border-white/15">
            <img
              src={track.coverUrl}
              alt={track.title}
              className={`w-full h-full object-cover transition-transform duration-700 ${
                isPlaying ? 'scale-100' : 'scale-[0.96]'
              }`}
            />
            {settings.spatialEnabled && (
              <span className="absolute top-3 left-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold bg-black/60 backdrop-blur-md border border-white/20">
                <Headphones className="w-3 h-3 text-[var(--ink-primary)]" />
                SPATIAL ATMOS
              </span>
            )}
            {isLikelyAiTrack(track) && (
              <span className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-500/80 text-black backdrop-blur-md">
                <Bot className="w-3 h-3" />
                AI UPLOAD
              </span>
            )}
          </div>

          {/* Live Mini Spectrum */}
          <div className="mx-auto w-full max-w-[360px]">
            <SpectrumVisualizer isPlaying={isPlaying} height={36} barCount={36} />
          </div>

          {/* Track Metadata + Like / Ban */}
          <div className="flex items-center justify-between gap-3 mx-auto w-full max-w-[380px]">
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-bold truncate">{track.title}</h1>
              <p className="text-sm text-white/70 truncate">
                {track.artist} — <span className="opacity-75">{track.album}</span>
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={() => onToggleLike(track.id)}
                className="p-2 rounded-full bg-white/10 hover:bg-white/20 transition"
                title={isLiked ? 'Liked' : 'Like track'}
                aria-label="Like track"
              >
                <Heart
                  className="w-5 h-5"
                  style={isLiked ? { fill: 'var(--ink-primary)', color: 'var(--ink-primary)' } : undefined}
                />
              </button>
              <button
                onClick={() => onBanTrack(track.id)}
                className="p-2 rounded-full bg-white/10 hover:bg-red-500/30 text-white/80 hover:text-red-300 transition"
                title="Ban & skip track (down-ranks in Flow)"
                aria-label="Ban track"
              >
                <Ban className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Live Seekbar */}
          <div className="mx-auto w-full max-w-[380px] space-y-1">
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
                background: `linear-gradient(to right, var(--ink-seekbar) ${progressPct}%, rgba(255,255,255,0.22) ${progressPct}%)`,
              }}
            />
            <div className="flex justify-between text-[11px] font-mono text-white/65">
              <span>{formatTime(currentTime)}</span>
              <span>-{formatTime(remaining)}</span>
            </div>
          </div>

          {/* Transport Controls */}
          <div className="flex items-center justify-center gap-5 mx-auto w-full max-w-[380px]">
            <button
              onClick={onToggleShuffle}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-full transition text-[11px] font-semibold ${
                settings.shuffleEnabled ? 'text-[var(--ink-primary)] bg-white/10' : 'text-white/60 hover:text-white'
              }`}
              title={
                settings.shuffleEnabled
                  ? settings.smartShuffleEnabled
                    ? 'Smart Shuffle ✨ ON (click to turn off)'
                    : 'Shuffle ON (click for Smart Shuffle ✨)'
                  : 'Shuffle OFF (click for Shuffle)'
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
              className="p-2.5 rounded-full hover:bg-white/10 transition"
              aria-label="Previous track"
            >
              <SkipBack className="w-6 h-6 fill-white" />
            </button>

            <button
              onClick={onTogglePlay}
              className="w-14 h-14 rounded-full flex items-center justify-center shadow-2xl transition transform active:scale-95"
              style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? (
                <Pause className="w-6 h-6 fill-current" />
              ) : (
                <Play className="w-6 h-6 fill-current ml-0.5" />
              )}
            </button>

            <button
              onClick={onNext}
              className="p-2.5 rounded-full hover:bg-white/10 transition"
              aria-label="Next track"
            >
              <SkipForward className="w-6 h-6 fill-white" />
            </button>

            <button
              onClick={cycleRepeat}
              className={`p-2 rounded-full transition ${
                settings.repeatMode !== 'off'
                  ? 'text-[var(--ink-primary)] bg-white/10'
                  : 'text-white/60 hover:text-white'
              }`}
              title={`Repeat: ${settings.repeatMode}`}
              aria-label="Repeat mode"
            >
              {settings.repeatMode === 'one' ? (
                <Repeat1 className="w-4 h-4" />
              ) : (
                <Repeat className="w-4 h-4" />
              )}
            </button>
          </div>

          {/* Volume + Playback Speed / Pitch */}
          <div className="mx-auto w-full max-w-[380px] space-y-2.5 pt-1">
            <div className="flex items-center gap-3">
              <button
                onClick={() => onUpdateSettings({ muted: !settings.muted })}
                className="text-white/75 hover:text-white"
                aria-label={settings.muted ? 'Unmute' : 'Mute'}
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
                className="auris-slider flex-1"
                style={{
                  background: `linear-gradient(to right, #ffffff ${
                    (settings.muted ? 0 : settings.volume) * 100
                  }%, rgba(255,255,255,0.22) ${(settings.muted ? 0 : settings.volume) * 100}%)`,
                }}
              />
              <span className="text-[11px] font-mono w-9 text-right text-white/65">
                {Math.round((settings.muted ? 0 : settings.volume) * 100)}%
              </span>
            </div>

            {/* Speed & Pitch Control */}
            <div className="flex items-center justify-between gap-2 text-xs bg-white/[0.06] border border-white/10 rounded-xl px-3 py-2">
              <div className="flex items-center gap-2">
                <Gauge className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
                <span className="text-white/75">Speed</span>
                <select
                  value={settings.playbackRate}
                  onChange={(e) => onUpdateSettings({ playbackRate: parseFloat(e.target.value) })}
                  className="bg-zinc-900 border border-white/15 rounded-lg px-2 py-0.5 font-mono text-xs"
                  aria-label="Playback speed"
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
                className={`px-2 py-0.5 rounded-lg text-[11px] font-medium border transition ${
                  settings.preservesPitch
                    ? 'border-[var(--ink-primary)] text-[var(--ink-primary)] bg-[var(--ink-primary)]/15'
                    : 'border-white/15 text-white/70'
                }`}
              >
                {settings.preservesPitch ? 'Pitch Locked' : 'Varispeed Pitch'}
              </button>
            </div>
          </div>

          {/* Quick Feature Toggles */}
          <div className="flex flex-wrap items-center justify-center gap-2 mx-auto w-full max-w-[380px]">
            <button
              onClick={() => setRightPane(rightPane === 'lyrics' ? 'none' : 'lyrics')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition"
              style={
                rightPane === 'lyrics'
                  ? {
                      background: 'var(--ink-primary)',
                      color: 'var(--ink-on-primary)',
                      borderColor: 'var(--ink-primary)',
                    }
                  : { borderColor: 'rgba(255,255,255,0.18)' }
              }
            >
              <MessageSquareQuote className="w-3.5 h-3.5" />
              Lyrics
            </button>

            <button
              onClick={onCycleSing}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition"
              style={
                settings.singMode !== 'off'
                  ? {
                      background: 'var(--ink-primary)',
                      color: 'var(--ink-on-primary)',
                      borderColor: 'var(--ink-primary)',
                    }
                  : { borderColor: 'rgba(255,255,255,0.18)' }
              }
            >
              <Mic2 className="w-3.5 h-3.5" />
              {settings.singMode === 'off'
                ? 'Sing'
                : settings.singMode === 'soft'
                ? 'Sing: Soft'
                : 'Sing: Inst'}
            </button>

            <button
              onClick={() => onUpdateSettings({ automixEnabled: !settings.automixEnabled })}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition"
              style={
                settings.automixEnabled
                  ? {
                      background: 'var(--ink-primary)',
                      color: 'var(--ink-on-primary)',
                      borderColor: 'var(--ink-primary)',
                    }
                  : { borderColor: 'rgba(255,255,255,0.18)' }
              }
            >
              <Shuffle className="w-3.5 h-3.5" />
              Automix {settings.automixEnabled ? `${settings.automixDuration}s` : 'Off'}
            </button>

            <button
              onClick={() => setRightPane(rightPane === 'queue' ? 'none' : 'queue')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition"
              style={
                rightPane === 'queue'
                  ? {
                      background: 'var(--ink-primary)',
                      color: 'var(--ink-on-primary)',
                      borderColor: 'var(--ink-primary)',
                    }
                  : { borderColor: 'rgba(255,255,255,0.18)' }
              }
            >
              <ListMusic className="w-3.5 h-3.5" />
              Queue
            </button>
          </div>
        </div>

        {/* Right: Synced Lyrics or Queue */}
        {rightPane !== 'none' && (
          <div className="lg:col-span-7 h-[44vh] lg:h-[74vh] rounded-3xl bg-white/[0.06] border border-white/12 p-5 flex flex-col min-h-0 srn-gpu">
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
        )}
      </div>
    </div>
  );
};
