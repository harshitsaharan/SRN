import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Clock,
  Disc3,
  Flame,
  Heart,
  Loader2,
  Play,
  Plus,
  Radio,
  Search,
  Shuffle,
  Sparkles,
  TrendingUp,
  User,
} from 'lucide-react';
import {
  ArtistMatch,
  fetchArtistDiscographyBatch,
  searchOnlineCatalogPage,
} from '../services/ytMusicCatalog';
import { AppSettings, FlowMood, FlowTrackStats, ShelfId, Track } from '../types/music';
import { formatTime } from '../utils/lrcParser';

const FLOW_MOODS: { id: FlowMood; label: string }[] = [
  { id: 'flow', label: 'Flow' },
  { id: 'chill', label: 'Chill' },
  { id: 'energy', label: 'Energy' },
  { id: 'focus', label: 'Focus' },
  { id: 'discovery', label: 'Discovery' },
];

const VIBE_STATIONS = [
  { label: 'Bollywood Hits', query: 'Trending Bollywood Hits 2025', gradient: 'from-rose-500 to-orange-500' },
  { label: 'Punjabi Bangers', query: 'Diljit Dosanjh Karan Aujla Hits', gradient: 'from-violet-600 to-fuchsia-500' },
  { label: 'Arijit Romance', query: 'Arijit Singh Romantic Hits', gradient: 'from-pink-600 to-rose-400' },
  { label: 'Midnight Lo-Fi', query: 'Hindi Lofi Chill Slowed Reverb', gradient: 'from-cyan-500 to-blue-600' },
  { label: 'Global Pop', query: 'The Weeknd Dua Lipa Top Hits', gradient: 'from-emerald-500 to-teal-600' },
  { label: '90s Evergreen', query: '90s Kumar Sanu Udit Narayan Hits', gradient: 'from-amber-500 to-red-500' },
];

const SPOTLIGHT_ARTISTS = [
  'Arijit Singh',
  'Diljit Dosanjh',
  'Atif Aslam',
  'Karan Aujla',
  'Shreya Ghoshal',
  'Sidhu Moose Wala',
  'Pritam',
  'The Weeknd',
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
  onPlayOnlineTrack?: (track: Track, contextTracks?: Track[]) => void;
  onShuffleOnlineTracks?: (tracks: Track[]) => void;
  onAddOnlineTrackToQueue?: (track: Track) => void;
  onToggleLike: (trackId: string) => void;
  onUnbanAll: () => void;
  onOpenCustomisation: () => void;
  onUpdateFlowTuner?: (patch: Partial<AppSettings['flowTuner']>) => void;
  onOpenSearch?: () => void;
  registerBackHandler?: (fn: (() => boolean) | null) => void;
  userName?: string;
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
  onPlayOnlineTrack,
  onShuffleOnlineTracks,
  onAddOnlineTrackToQueue,
  onToggleLike,
  onUnbanAll,
  onOpenCustomisation,
  onUpdateFlowTuner,
  onOpenSearch,
  registerBackHandler,
  userName,
}) => {
  const [trendingTracks, setTrendingTracks] = useState<Track[]>([]);
  const [trendingLoading, setTrendingLoading] = useState(true);
  const [activeStation, setActiveStation] = useState<string>('Bollywood Hits');
  const [selectedArtist, setSelectedArtist] = useState<ArtistMatch | null>(null);
  const [artistTracks, setArtistTracks] = useState<Track[]>([]);
  const [artistLoading, setArtistLoading] = useState(false);

  const isLight = settings.theme === 'light';
  const cardBg = isLight
    ? 'bg-white/85 border-black/10 hover:bg-white'
    : settings.theme === 'oled'
    ? 'bg-zinc-950/90 border-white/10 hover:bg-zinc-900'
    : 'bg-white/[0.05] border-white/10 hover:bg-white/[0.09]';
  const muted = isLight ? 'text-zinc-500' : 'text-zinc-400';

  // Register sub-view Back handler for Artist Discography inside Home
  useEffect(() => {
    if (!registerBackHandler) return;
    if (selectedArtist) {
      registerBackHandler(() => {
        setSelectedArtist(null);
        return true;
      });
    } else {
      registerBackHandler(null);
    }
    return () => registerBackHandler(null);
  }, [selectedArtist, registerBackHandler]);

  // Auto-load Trending Online Hits on Home
  useEffect(() => {
    let active = true;
    setTrendingLoading(true);
    searchOnlineCatalogPage('Trending Bollywood Punjabi Hits', 1)
      .then((res) => {
        if (!active) return;
        setTrendingTracks(res.tracks.slice(0, 24));
      })
      .finally(() => {
        if (active) setTrendingLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleLoadStation = async (label: string, query: string) => {
    setActiveStation(label);
    setTrendingLoading(true);
    try {
      const res = await searchOnlineCatalogPage(query, 1);
      setTrendingTracks(res.tracks.slice(0, 24));
      if (res.tracks.length > 0 && onShuffleOnlineTracks) {
        onShuffleOnlineTracks(res.tracks);
      }
    } finally {
      setTrendingLoading(false);
    }
  };

  const handleOpenSpotlightArtist = async (artistName: string) => {
    setArtistLoading(true);
    setSelectedArtist({
      id: `spot-${artistName}`,
      name: artistName,
      imageUrl: '',
    });
    setArtistTracks([]);
    try {
      const res = await searchOnlineCatalogPage(artistName, 1);
      const matched = res.artists[0];
      if (matched) {
        setSelectedArtist(matched);
        const batch = await fetchArtistDiscographyBatch(
          matched.id,
          matched.name,
          0,
          3,
          matched.token
        );
        setArtistTracks(batch.tracks.length > 0 ? batch.tracks : res.tracks);
      } else {
        setArtistTracks(res.tracks);
      }
    } finally {
      setArtistLoading(false);
    }
  };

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

  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? 'Good Morning' : hour < 17 ? 'Good Afternoon' : hour < 21 ? 'Good Evening' : 'Late Night Vibes';

  // Artist Detail Sub-View inside Home with Back Button
  if (selectedArtist) {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            onClick={() => setSelectedArtist(null)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-semibold border border-zinc-500/25 bg-zinc-500/10 hover:bg-zinc-500/20 transition"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Home
          </button>
          {artistTracks.length > 0 && onShuffleOnlineTracks && (
            <button
              onClick={() => onShuffleOnlineTracks(artistTracks)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold shadow-lg transition hover:scale-[1.02]"
              style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
            >
              <Shuffle className="w-3.5 h-3.5" />
              Shuffle {selectedArtist.name}
            </button>
          )}
        </div>

        <div className={`rounded-3xl border p-5 flex items-center gap-4 ${cardBg}`}>
          {selectedArtist.imageUrl ? (
            <img
              src={selectedArtist.imageUrl}
              alt={selectedArtist.name}
              className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover shadow-lg"
            />
          ) : (
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-[var(--ink-primary)]/20 flex items-center justify-center">
              <User className="w-8 h-8 text-[var(--ink-primary)]" />
            </div>
          )}
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-widest text-[var(--ink-primary)]">
              Artist Radio &amp; Top Songs
            </div>
            <h2 className="text-2xl font-extrabold tracking-tight truncate">{selectedArtist.name}</h2>
            <p className={`text-xs ${muted}`}>{artistTracks.length} playable full-length tracks</p>
          </div>
        </div>

        {artistLoading ? (
          <div className="flex items-center justify-center py-12 gap-2 text-sm opacity-75">
            <Loader2 className="w-5 h-5 animate-spin text-[var(--ink-primary)]" />
            Loading {selectedArtist.name} hits...
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {artistTracks.map((track) => {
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
                    onClick={() => onPlayOnlineTrack?.(track, artistTracks)}
                    className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 shadow"
                  >
                    <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                      <Play className="w-4 h-4 text-white fill-white" />
                    </div>
                  </button>
                  <button
                    onClick={() => onPlayOnlineTrack?.(track, artistTracks)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="text-sm font-semibold truncate">{track.title}</div>
                    <div className={`text-xs truncate ${muted}`}>
                      {track.artist} • {formatTime(track.duration)}
                    </div>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => onToggleLike(track.id)}
                      className="p-2 rounded-xl hover:bg-zinc-500/15"
                      title="Favorite"
                    >
                      <Heart
                        className="w-4 h-4"
                        style={isLiked ? { fill: 'var(--ink-primary)', color: 'var(--ink-primary)' } : undefined}
                      />
                    </button>
                    {onAddOnlineTrackToQueue && (
                      <button
                        onClick={() => onAddOnlineTrackToQueue(track)}
                        className="p-2 rounded-xl hover:bg-zinc-500/15"
                        title="Add to Up Next"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  const renderShelf = (shelfId: ShelfId) => {
    if (settings.hiddenShelves.includes(shelfId)) return null;

    if (shelfId === 'flow') {
      return (
        <section
          key="flow"
          className="relative rounded-3xl overflow-hidden border border-white/15 p-5 sm:p-7 shadow-2xl"
          style={{
            background:
              'linear-gradient(135deg, var(--ink-primary) 0%, var(--ink-secondary) 55%, #11131d 120%)',
            color: 'var(--ink-on-primary)',
          }}
        >
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="space-y-2.5 max-w-xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-black/30 backdrop-blur-md text-xs font-bold tracking-wide">
                <Radio className="w-3.5 h-3.5" />
                {flowActive ? 'SRN FLOW ACTIVE — ADAPTING LIVE' : 'SRN INFINITE RADIO MIX'}
              </div>
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight">
                Flow Personal Radio
              </h2>
              <p className="text-xs sm:text-sm opacity-90 leading-relaxed">
                Smart ranking using {favoriteIds.length} favorites, {totalPlays} plays, and live mood tuning. Never stops when a track ends.
              </p>

              {onUpdateFlowTuner && (
                <div className="space-y-2 pt-1">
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
                              : 'bg-black/25 hover:bg-black/40 text-white'
                          }`}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-3 text-xs max-w-xs">
                    <span className="opacity-85 shrink-0">Familiar</span>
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
                    <span className="opacity-85 shrink-0">Discovery</span>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  onClick={onStartFlow}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white text-zinc-950 font-bold text-sm shadow-lg hover:scale-[1.02] active:scale-95 transition"
                >
                  <Play className="w-4 h-4 fill-zinc-950" />
                  {flowActive ? 'Reshuffle Flow' : 'Play Flow Radio'}
                </button>
                {trendingTracks.length > 0 && onShuffleOnlineTracks && (
                  <button
                    onClick={() => onShuffleOnlineTracks(trendingTracks)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-black/30 hover:bg-black/45 text-white font-semibold text-xs backdrop-blur-md transition"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    Shuffle Online Hits
                  </button>
                )}
                {bannedIds.length > 0 && (
                  <button
                    onClick={onUnbanAll}
                    className="px-3.5 py-2 rounded-full bg-black/25 hover:bg-black/40 text-xs font-semibold transition"
                  >
                    Reset {bannedIds.length} Banned
                  </button>
                )}
              </div>
            </div>

            <div className="hidden sm:grid grid-cols-2 gap-2.5 shrink-0">
              {(trendingTracks.length >= 4 ? trendingTracks : tracks)
                .filter((t) => !bannedIds.includes(t.id))
                .slice(0, 4)
                .map((t) => (
                  <img
                    key={t.id}
                    src={t.coverUrl}
                    alt={t.title}
                    className="w-20 h-20 rounded-2xl object-cover shadow-xl border border-white/25"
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
              Studio &amp; Library Quick Picks
            </h2>
            <span className={`text-xs ${muted}`}>{tracks.length} local tracks</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
            {tracks.slice(0, 8).map((track) => {
              const isCurrent = track.id === currentTrackId;
              const isLiked = favoriteIds.includes(track.id);
              return (
                <div
                  key={track.id}
                  className={`group rounded-2xl border p-2.5 flex items-center gap-3 transition ${cardBg} ${
                    isCurrent ? 'ring-2 ring-[var(--ink-primary)]' : ''
                  }`}
                >
                  <button
                    onClick={() => onPlayTrack(track.id)}
                    className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 shadow"
                    aria-label={`Play ${track.title}`}
                  >
                    <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                      <Play className="w-4 h-4 text-white fill-white" />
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
                  <div className="flex flex-col gap-0.5 shrink-0">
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
            <div className={`rounded-2xl border p-4 text-xs sm:text-sm ${cardBg} ${muted}`}>
              Tap any trending track above or search your favorite artist to start building history.
            </div>
          ) : (
            <div className="flex gap-3 overflow-x-auto pb-2 snap-x">
              {recentTracks.slice(0, 10).map((t) => (
                <button
                  key={t.id}
                  onClick={() => onPlayTrack(t.id)}
                  className={`snap-start shrink-0 w-32 sm:w-36 group rounded-2xl border p-2.5 text-left transition ${cardBg}`}
                >
                  <div className="relative aspect-square rounded-xl overflow-hidden mb-2 shadow">
                    <img
                      src={t.coverUrl}
                      alt={t.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute bottom-1.5 right-1.5 w-7 h-7 rounded-full bg-black/75 backdrop-blur-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
                      <Play className="w-3.5 h-3.5 text-white fill-white ml-0.5" />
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
              <div className={`text-xs ${muted}`}>{totalPlays} logged plays</div>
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
    <div className="space-y-7 srn-fade-in">
      {/* Personalized Greeting + Clean Search Bar */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
              {userName ? `${greeting}, ${userName}` : greeting}
            </h1>
            <p className={`text-xs sm:text-sm ${muted}`}>
              SRN Studio — 320kbps Online + Live Lyrics + Audiophile DSP
            </p>
          </div>
          <button
            onClick={onOpenCustomisation}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-medium border transition ${
              isLight ? 'border-black/15 hover:bg-black/5' : 'border-white/15 hover:bg-white/10'
            }`}
          >
            <Disc3 className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
            <span className="hidden sm:inline">Customize</span>
          </button>
        </div>

        {onOpenSearch && (
          <button
            onClick={onOpenSearch}
            className={`w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl border text-left transition ${cardBg}`}
          >
            <Search className="w-4 h-4 text-[var(--ink-primary)] shrink-0" />
            <span className={`text-sm truncate ${muted}`}>
              Search songs, artists, albums or lyrics...
            </span>
          </button>
        )}
      </div>

      {/* Instant Mood & Vibe Radio Stations */}
      <section className="space-y-2.5">
        <div className="text-xs font-bold uppercase tracking-wider opacity-65">
          Instant Vibe Stations (1-Tap Play)
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {VIBE_STATIONS.map((st) => {
            const active = activeStation === st.label;
            return (
              <button
                key={st.label}
                onClick={() => void handleLoadStation(st.label, st.query)}
                className={`relative overflow-hidden rounded-2xl p-3 text-left text-white shadow-lg transition hover:scale-[1.02] active:scale-95 bg-gradient-to-br ${st.gradient} ${
                  active ? 'ring-2 ring-white' : ''
                }`}
              >
                <div className="text-xs font-extrabold leading-tight drop-shadow">{st.label}</div>
                <div className="text-[10px] opacity-85 mt-1 flex items-center gap-1">
                  <Play className="w-2.5 h-2.5 fill-white" />
                  Mix Radio
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Trending Online Tracks Horizontal Shelf */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold tracking-tight flex items-center gap-2">
            <Flame className="w-4 h-4 text-[var(--ink-primary)]" />
            {activeStation} • Online Hits
          </h2>
          {trendingTracks.length > 0 && onShuffleOnlineTracks && (
            <button
              onClick={() => onShuffleOnlineTracks(trendingTracks)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-zinc-500/15 hover:bg-zinc-500/25 transition"
            >
              <Shuffle className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
              Shuffle All ({trendingTracks.length})
            </button>
          )}
        </div>

        {trendingLoading ? (
          <div className={`rounded-2xl border p-6 flex items-center justify-center gap-2 text-xs ${cardBg}`}>
            <Loader2 className="w-4 h-4 animate-spin text-[var(--ink-primary)]" />
            Loading 320kbps online tracks...
          </div>
        ) : trendingTracks.length === 0 ? (
          <div className={`rounded-2xl border p-4 text-xs ${cardBg} ${muted}`}>
            Online trending feed unavailable right now — check internet or use Search.
          </div>
        ) : (
          <div className="flex gap-3 overflow-x-auto pb-2 snap-x">
            {trendingTracks.slice(0, 14).map((track) => {
              const isCurrent = track.id === currentTrackId;
              const isLiked = favoriteIds.includes(track.id);
              return (
                <div
                  key={track.id}
                  className={`snap-start shrink-0 w-36 sm:w-40 group rounded-2xl border p-2.5 transition ${cardBg} ${
                    isCurrent ? 'ring-2 ring-[var(--ink-primary)]' : ''
                  }`}
                >
                  <button
                    onClick={() => onPlayOnlineTrack?.(track, trendingTracks)}
                    className="relative w-full aspect-square rounded-xl overflow-hidden mb-2 shadow"
                  >
                    <img
                      src={track.coverUrl}
                      alt={track.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute bottom-1.5 right-1.5 w-8 h-8 rounded-full bg-black/75 backdrop-blur-md flex items-center justify-center shadow-lg">
                      <Play className="w-4 h-4 text-white fill-white ml-0.5" />
                    </div>
                  </button>
                  <button
                    onClick={() => onPlayOnlineTrack?.(track, trendingTracks)}
                    className="text-xs font-bold truncate block w-full text-left"
                  >
                    {track.title}
                  </button>
                  <div className={`text-[11px] truncate ${muted}`}>{track.artist}</div>
                  <div className="flex items-center justify-between mt-1.5 pt-1 border-t border-zinc-500/10">
                    <span className="text-[10px] font-mono opacity-60">{formatTime(track.duration)}</span>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => onToggleLike(track.id)}
                        className="p-1 rounded-lg hover:bg-zinc-500/15"
                        title="Favorite"
                      >
                        <Heart
                          className="w-3.5 h-3.5"
                          style={isLiked ? { fill: 'var(--ink-primary)', color: 'var(--ink-primary)' } : undefined}
                        />
                      </button>
                      {onAddOnlineTrackToQueue && (
                        <button
                          onClick={() => onAddOnlineTrackToQueue(track)}
                          className="p-1 rounded-lg hover:bg-zinc-500/15"
                          title="Add to Queue"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Spotlight Artists Pills */}
      <section className="space-y-2.5">
        <div className="text-xs font-bold uppercase tracking-wider opacity-65">
          Top Artists (Full Discography)
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {SPOTLIGHT_ARTISTS.map((artist) => (
            <button
              key={artist}
              onClick={() => void handleOpenSpotlightArtist(artist)}
              className={`shrink-0 inline-flex items-center gap-2 px-3.5 py-2 rounded-full border text-xs font-semibold transition ${cardBg}`}
            >
              <User className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
              {artist}
            </button>
          ))}
        </div>
      </section>

      {settings.shelfOrder.map((shelfId) => renderShelf(shelfId))}
    </div>
  );
});
