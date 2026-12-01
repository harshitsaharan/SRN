import React from 'react';
import {
  BarChart3,
  Clock,
  Disc3,
  Heart,
  Play,
  Plus,
  Radio,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { AppSettings, FlowMood, FlowTrackStats, ShelfId, Track } from '../types/music';
import { formatTime } from '../utils/lrcParser';

const FLOW_MOODS: { id: FlowMood; label: string }[] = [
  { id: 'flow', label: 'Flow' },
  { id: 'chill', label: 'Chill' },
  { id: 'energy', label: 'Energy' },
  { id: 'focus', label: 'Focus' },
  { id: 'discovery', label: 'Discovery' },
];

interface HomeViewProps {
  tracks: Track[];
  tracksById: Record<string, Track>;
  recentIds: string[];
  favoriteIds: string[];
  bannedIds: string[];
  flowStats: Record<string, FlowTrackStats>;
  flowActive: boolean;
  currentTrackId: string | null;
  settings: AppSettings;
  onStartFlow: () => void;
  onPlayTrack: (trackId: string) => void;
  onAddToQueue: (trackId: string) => void;
  onToggleLike: (trackId: string) => void;
  onUnbanAll: () => void;
  onOpenCustomisation: () => void;
  onUpdateFlowTuner?: (patch: Partial<AppSettings['flowTuner']>) => void;
}

export const HomeView: React.FC<HomeViewProps> = React.memo(({
  tracks,
  tracksById,
  recentIds,
  favoriteIds,
  bannedIds,
  flowStats,
  flowActive,
  currentTrackId,
  settings,
  onStartFlow,
  onPlayTrack,
  onAddToQueue,
  onToggleLike,
  onUnbanAll,
  onOpenCustomisation,
  onUpdateFlowTuner,
}) => {
  const isLight = settings.theme === 'light';
  const cardBg = isLight
    ? 'bg-white/80 border-black/10 hover:bg-white'
    : settings.theme === 'oled'
    ? 'bg-zinc-950/90 border-white/10 hover:bg-zinc-900'
    : 'bg-white/[0.05] border-white/10 hover:bg-white/[0.09]';
  const muted = isLight ? 'text-zinc-500' : 'text-zinc-400';

  const recentTracks = recentIds
    .map((id) => tracksById[id])
    .filter((t): t is Track => Boolean(t));

  const totalSeconds = Object.values(flowStats).reduce((acc, s) => acc + s.totalSecondsListened, 0);
  const totalPlays = Object.values(flowStats).reduce((acc, s) => acc + s.plays, 0);

  const topTracks = [...tracks]
    .map((t) => ({ track: t, stats: flowStats[t.id] ?? { plays: 0, skips: 0, totalSecondsListened: 0 } }))
    .sort((a, b) => b.stats.plays - a.stats.plays || b.stats.totalSecondsListened - a.stats.totalSecondsListened)
    .slice(0, 4);

  const artistPlayTotals = new Map<string, number>();
  for (const t of tracks) {
    const plays = flowStats[t.id]?.plays ?? 0;
    artistPlayTotals.set(t.artist, (artistPlayTotals.get(t.artist) ?? 0) + plays);
  }
  const topArtist = Array.from(artistPlayTotals.entries()).sort((a, b) => b[1] - a[1])[0];

  const renderShelf = (shelfId: ShelfId) => {
    if (settings.hiddenShelves.includes(shelfId)) return null;

    if (shelfId === 'flow') {
      return (
        <section
          key="flow"
          className="relative rounded-3xl overflow-hidden border border-white/15 p-6 sm:p-8 shadow-2xl"
          style={{
            background:
              'linear-gradient(135deg, var(--ink-primary) 0%, var(--ink-secondary) 100%)',
            color: 'var(--ink-on-primary)',
          }}
        >
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-black/25 backdrop-blur-md text-xs font-semibold">
                <Radio className="w-3.5 h-3.5" />
                {flowActive ? 'Flow Active — Adapting Live' : 'Personal Endless Mix'}
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                Flow Personal Radio
              </h2>
              <p className="text-sm opacity-90 leading-relaxed">
                Dynamically ranks your library using favorites ({favoriteIds.length}), play history ({totalPlays} plays), and skips—automatically excluding banned tracks ({bannedIds.length}).
              </p>

              {/* Flow Moods & Tuner (from OreoMuncher45/Auris FlowStore) */}
              {onUpdateFlowTuner && (
                <div className="space-y-2.5 pt-1">
                  <div className="flex flex-wrap gap-1.5">
                    {FLOW_MOODS.map((m) => {
                      const active = settings.flowTuner.mood === m.id;
                      return (
                        <button
                          key={m.id}
                          onClick={() => onUpdateFlowTuner({ mood: m.id })}
                          className={`px-3 py-1 rounded-full text-xs font-semibold transition ${
                            active
                              ? 'bg-white text-zinc-950 shadow'
                              : 'bg-black/20 hover:bg-black/35 text-white'
                          }`}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-3 text-xs max-w-xs">
                    <span className="opacity-80 shrink-0">Familiar</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={settings.flowTuner.discoveryLevel}
                      onChange={(e) =>
                        onUpdateFlowTuner({ discoveryLevel: parseInt(e.target.value, 10) })
                      }
                      aria-label="Flow discovery balance"
                      className="auris-slider flex-1"
                    />
                    <span className="opacity-80 shrink-0">Discovery</span>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  onClick={onStartFlow}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white text-zinc-950 font-semibold text-sm shadow-lg hover:scale-[1.02] active:scale-95 transition"
                >
                  <Play className="w-4 h-4 fill-zinc-950" />
                  {flowActive ? 'Reshuffle Flow Mix' : 'Start Flow'}
                </button>
                {bannedIds.length > 0 && (
                  <button
                    onClick={onUnbanAll}
                    className="px-4 py-2.5 rounded-full bg-black/25 hover:bg-black/40 text-xs font-semibold transition"
                  >
                    Reset {bannedIds.length} Banned
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 shrink-0">
              {tracks
                .filter((t) => !bannedIds.includes(t.id))
                .slice(0, 4)
                .map((t) => (
                  <img
                    key={t.id}
                    src={t.coverUrl}
                    alt={t.title}
                    className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl object-cover shadow-lg border border-white/25"
                  />
                ))}
            </div>
          </div>
        </section>
      );
    }

    if (shelfId === 'quickPicks') {
      return (
        <section key="quickPicks" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold tracking-tight flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--ink-primary)]" />
              Quick Picks
            </h2>
            <span className={`text-xs ${muted}`}>{tracks.length} tracks ready</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            {tracks.slice(0, 8).map((track) => {
              const isCurrent = track.id === currentTrackId;
              const isLiked = favoriteIds.includes(track.id);
              return (
                <div
                  key={track.id}
                  className={`group rounded-2xl border p-3 flex items-center gap-3 transition ${cardBg} ${
                    isCurrent ? 'ring-2 ring-[var(--ink-primary)]' : ''
                  }`}
                >
                  <button
                    onClick={() => onPlayTrack(track.id)}
                    className="relative w-14 h-14 rounded-xl overflow-hidden shrink-0 shadow"
                    aria-label={`Play ${track.title}`}
                  >
                    <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                      <Play className="w-5 h-5 text-white fill-white" />
                    </div>
                  </button>
                  <div className="min-w-0 flex-1">
                    <button
                      onClick={() => onPlayTrack(track.id)}
                      className="text-sm font-semibold truncate block w-full text-left hover:text-[var(--ink-primary)] transition"
                    >
                      {track.title}
                    </button>
                    <div className={`text-xs truncate ${muted}`}>{track.artist}</div>
                    <div className={`text-[10px] font-mono mt-0.5 ${muted}`}>
                      {track.format.split(' ')[0]} • {track.bitrateKbps}k
                    </div>
                  </div>
                  <div className="flex flex-col gap-1 shrink-0">
                    <button
                      onClick={() => onToggleLike(track.id)}
                      className="p-1.5 rounded-lg hover:bg-zinc-500/15 transition"
                      title="Toggle Favorite"
                    >
                      <Heart
                        className="w-3.5 h-3.5"
                        style={
                          isLiked
                            ? { fill: 'var(--ink-primary)', color: 'var(--ink-primary)' }
                            : undefined
                        }
                      />
                    </button>
                    <button
                      onClick={() => onAddToQueue(track.id)}
                      className="p-1.5 rounded-lg hover:bg-zinc-500/15 transition"
                      title="Add to Queue"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      );
    }

    if (shelfId === 'recent') {
      return (
        <section key="recent" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold tracking-tight flex items-center gap-2">
              <Clock className="w-4 h-4 text-[var(--ink-primary)]" />
              Recently Played
            </h2>
          </div>
          {recentTracks.length === 0 ? (
            <div className={`rounded-2xl border p-5 text-sm ${cardBg} ${muted}`}>
              Press Play on any track to build your listening history.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
              {recentTracks.slice(0, 6).map((t) => (
                <button
                  key={t.id}
                  onClick={() => onPlayTrack(t.id)}
                  className={`group rounded-2xl border p-2.5 text-left transition ${cardBg}`}
                >
                  <div className="relative aspect-square rounded-xl overflow-hidden mb-2 shadow">
                    <img
                      src={t.coverUrl}
                      alt={t.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute bottom-2 right-2 w-8 h-8 rounded-full bg-black/70 backdrop-blur-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
                      <Play className="w-4 h-4 text-white fill-white ml-0.5" />
                    </div>
                  </div>
                  <div className="text-xs font-semibold truncate">{t.title}</div>
                  <div className={`text-[11px] truncate ${muted}`}>{t.artist}</div>
                </button>
              ))}
            </div>
          )}
        </section>
      );
    }

    if (shelfId === 'stats') {
      return (
        <section key="stats" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold tracking-tight flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[var(--ink-primary)]" />
              Replay Stats &amp; Affinity
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className={`rounded-2xl border p-4 space-y-1 ${cardBg}`}>
              <div className={`text-xs font-medium ${muted}`}>Total Listening Time</div>
              <div className="text-2xl font-bold font-mono">{formatTime(totalSeconds)}</div>
              <div className={`text-xs ${muted}`}>{totalPlays} completed / logged plays</div>
            </div>
            <div className={`rounded-2xl border p-4 space-y-1 ${cardBg}`}>
              <div className={`text-xs font-medium ${muted}`}>Top Artist</div>
              <div className="text-xl font-bold truncate">
                {topArtist && topArtist[1] > 0 ? topArtist[0] : tracks[0]?.artist ?? '—'}
              </div>
              <div className={`text-xs ${muted}`}>
                {topArtist && topArtist[1] > 0 ? `${topArtist[1]} plays` : 'Start listening to rank'}
              </div>
            </div>
            <div className={`rounded-2xl border p-4 space-y-2 ${cardBg}`}>
              <div className={`text-xs font-medium flex items-center gap-1.5 ${muted}`}>
                <TrendingUp className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
                Top Replay Tracks
              </div>
              <div className="space-y-1">
                {topTracks.map(({ track, stats }, i) => (
                  <button
                    key={track.id}
                    onClick={() => onPlayTrack(track.id)}
                    className="w-full flex items-center justify-between text-xs hover:text-[var(--ink-primary)] transition"
                  >
                    <span className="truncate pr-2">
                      {i + 1}. {track.title}
                    </span>
                    <span className={`font-mono text-[11px] shrink-0 ${muted}`}>
                      {stats.plays} plays
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      );
    }

    return null;
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Listen Now</h1>
          <p className={`text-sm ${muted}`}>
            Bit-perfect DSP playback with Adaptive Artwork Ink
          </p>
        </div>
        <button
          onClick={onOpenCustomisation}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-medium border transition ${
            isLight ? 'border-black/15 hover:bg-black/5' : 'border-white/15 hover:bg-white/10'
          }`}
        >
          <Disc3 className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
          Customize Shelves
        </button>
      </div>

      {settings.shelfOrder.map((shelfId) => renderShelf(shelfId))}
    </div>
  );
});
