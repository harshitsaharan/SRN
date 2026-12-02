import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeft,
  ChevronRight,
  Flame,
  Globe,
  LayoutGrid,
  Loader2,
  MoreVertical,
  Music,
  Play,
  Plus,
  Radio,
  Search,
  Shuffle,
  Sparkles,
  TrendingUp,
  User,
  X,
} from 'lucide-react';
import {
  ArtistMatch,
  fetchArtistDiscographyBatch,
  searchOnlineCatalogPage,
} from '../services/ytMusicCatalog';
import { AppSettings, FlowTrackStats, Track } from '../types/music';
import { formatTime } from '../utils/lrcParser';

const SIGNIN_PROMPT_HIDDEN_KEY = 'srn_hide_signin_prompt';

const POPULAR_RADIOS = [
  {
    id: 'arijit-radio',
    title: 'Arijit Singh Radio',
    subtitle: 'With Sachin-Jigar, Atif Aslam, Pritam and more',
    query: 'Arijit Singh Atif Aslam Pritam Best Hits',
    badgeBg: 'from-emerald-400 to-teal-600',
    accentBg: 'from-emerald-500/30 via-teal-500/20 to-zinc-900',
    initials: ['AS', 'PR', 'AT', 'SJ'],
  },
  {
    id: 'kk-radio',
    title: 'KK Radio',
    subtitle: 'With Pritam, Mohit Chauhan, Emraan Hashmi hits',
    query: 'KK Pritam Mohit Chauhan Evergreen Hits',
    badgeBg: 'from-sky-400 to-indigo-600',
    accentBg: 'from-sky-500/30 via-indigo-500/20 to-zinc-900',
    initials: ['KK', 'MC', 'PR', 'AR'],
  },
  {
    id: 'shreya-radio',
    title: 'Shreya Ghoshal Radio',
    subtitle: 'With Sunidhi Chauhan, Sonu Nigam, A.R. Rahman',
    query: 'Shreya Ghoshal Sonu Nigam A.R. Rahman Hits',
    badgeBg: 'from-rose-400 to-fuchsia-600',
    accentBg: 'from-rose-500/30 via-fuchsia-500/20 to-zinc-900',
    initials: ['SG', 'SN', 'SC', 'AR'],
  },
  {
    id: 'weeknd-radio',
    title: 'The Weeknd Radio',
    subtitle: 'With Bruno Mars, Dua Lipa, Travis Scott and more',
    query: 'The Weeknd Dua Lipa Bruno Mars Pop Hits',
    badgeBg: 'from-violet-400 to-purple-700',
    accentBg: 'from-violet-500/30 via-purple-500/20 to-zinc-900',
    initials: ['TW', 'DL', 'BM', 'TS'],
  },
  {
    id: 'sidhu-radio',
    title: 'Sidhu Moose Wala Radio',
    subtitle: 'With Karan Aujla, AP Dhillon, Diljit Dosanjh',
    query: 'Sidhu Moose Wala Karan Aujla Diljit Dosanjh Punjabi',
    badgeBg: 'from-amber-400 to-orange-600',
    accentBg: 'from-amber-500/30 via-orange-500/20 to-zinc-900',
    initials: ['SM', 'KA', 'DD', 'AP'],
  },
];

const FEATURED_CHARTS = [
  {
    id: 'top-global',
    title: 'Top Songs Global',
    subtitle: 'Your weekly update of the most played tracks globally',
    query: 'Global Top 50 Songs Trending 2025',
    gradient: 'from-indigo-500 via-fuchsia-500 to-rose-500',
    tag: 'GLOBAL',
  },
  {
    id: 'top-india',
    title: 'Top Songs India',
    subtitle: 'Your weekly update of the most played tracks in India',
    query: 'Top 50 India Bollywood Punjabi Trending Songs',
    gradient: 'from-emerald-400 via-teal-500 to-cyan-600',
    tag: 'INDIA',
  },
  {
    id: 'viral-global',
    title: 'Viral 50 Global',
    subtitle: 'Most viral songs climbing fast across charts worldwide',
    query: 'Viral 50 Global Hit Songs 2025',
    gradient: 'from-amber-400 via-orange-500 to-red-600',
    tag: 'VIRAL 50',
  },
  {
    id: 'punjabi-50',
    title: 'Punjabi Top 50',
    subtitle: 'Top Punjabi bangers and fresh chart toppers right now',
    query: 'Punjabi Top 50 Diljit Karan Aujla AP Dhillon',
    gradient: 'from-violet-500 via-purple-600 to-pink-600',
    tag: 'PUNJABI 50',
  },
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

const MOOD_CHIPS = [
  { id: 'all', label: 'All Hits', query: 'Trending Bollywood Punjabi Hits' },
  { id: 'romantic', label: 'Romantic', query: 'Arijit Singh Atif Aslam Love Songs' },
  { id: 'gym', label: 'Gym Pump', query: 'Sidhu Moose Wala AP Dhillon Workout Hits' },
  { id: 'drive', label: 'Long Drive', query: 'Punjabi Long Drive Car Songs 2025' },
  { id: 'night', label: 'Late Night', query: 'Midnight Hindi Chill Lofi Hits' },
  { id: 'party', label: 'Party', query: 'Badshah Honey Singh Diljit Party Hits' },
  { id: 'sad', label: 'Sad Vibes', query: 'Heartbreak Hindi Sad Songs Best' },
];

const STREAK_KEY = 'srn_streak_v1';

interface StreakRecord {
  days: number;
  lastDateKey: string;
}

function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getYesterdayDateKey(): string {
  const prev = new Date(Date.now() - 86_400_000);
  const y = prev.getFullYear();
  const m = String(prev.getMonth() + 1).padStart(2, '0');
  const d = String(prev.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function loadAndUpdateStreak(hasActivity: boolean): number {
  const today = getTodayDateKey();
  const yesterday = getYesterdayDateKey();
  let current: StreakRecord = { days: 1, lastDateKey: today };
  try {
    const raw = localStorage.getItem(STREAK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StreakRecord>;
      if (parsed.lastDateKey === today && typeof parsed.days === 'number') {
        current = { days: Math.max(1, parsed.days), lastDateKey: today };
      } else if (parsed.lastDateKey === yesterday && typeof parsed.days === 'number') {
        current = {
          days: hasActivity ? parsed.days + 1 : Math.max(1, parsed.days),
          lastDateKey: today,
        };
      } else if (hasActivity) {
        current = { days: 1, lastDateKey: today };
      } else if (typeof parsed.days === 'number') {
        current = { days: Math.max(1, parsed.days), lastDateKey: parsed.lastDateKey || today };
      }
    }
    localStorage.setItem(STREAK_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage restriction
  }
  return current.days;
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good Morning';
  if (hour < 17) return 'Good Afternoon';
  if (hour < 21) return 'Good Evening';
  return 'Late Night Session';
}

interface HomeViewProps {
  tracks: Track[];
  tracksById: Record<string, Track>;
  recentIds: string[];
  favoriteIds: string[];
  bannedIds: string[];
  flowStats: Record<string, FlowTrackStats>;
  flowActive: boolean;
  currentTrackId: string | null;
  isPlaying?: boolean;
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
  onNotify?: (message: string) => void;
  onDownloadTrack?: (track: Track) => void;
  onOpenTrackMenu?: (track: Track) => void;
  userName?: string;
  favoriteArtists?: string[];
  catalogueFeed?: 'youtube' | 'spotify';
  spotifyConnected?: boolean;
  onOpenSpotifyConnect?: () => void;
}

export const HomeView: React.FC<HomeViewProps> = React.memo(({
  tracks,
  tracksById,
  recentIds,
  favoriteIds,
  flowStats,
  currentTrackId,
  isPlaying = false,
  settings,
  onStartFlow,
  onPlayTrack,
  onAddToQueue,
  onPlayOnlineTrack,
  onShuffleOnlineTracks,
  onAddOnlineTrackToQueue,
  onToggleLike,
  registerBackHandler,
  onNotify,
  onDownloadTrack,
  onOpenTrackMenu,
  userName,
  favoriteArtists = [],
  catalogueFeed = 'youtube',
  spotifyConnected = false,
  onOpenSpotifyConnect,
}) => {
  const [trendingTracks, setTrendingTracks] = useState<Track[]>([]);
  const [trendingLoading, setTrendingLoading] = useState(false);
  const [recentsGridMode, setRecentsGridMode] = useState(false);
  const [selectedArtist, setSelectedArtist] = useState<ArtistMatch | null>(null);
  const [artistTracks, setArtistTracks] = useState<Track[]>([]);
  const [artistLoading, setArtistLoading] = useState(false);
  const [activeMoodId, setActiveMoodId] = useState('all');
  const [hideSignInPrompt, setHideSignInPrompt] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIGNIN_PROMPT_HIDDEN_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [confirmHideSignInOpen, setConfirmHideSignInOpen] = useState(false);

  const handleConfirmHideSignIn = () => {
    try {
      localStorage.setItem(SIGNIN_PROMPT_HIDDEN_KEY, '1');
    } catch {
      // ignore storage errors
    }
    setHideSignInPrompt(true);
    setConfirmHideSignInOpen(false);
  };

  // First-time clean empty state inline global search
  const [emptySearchQuery, setEmptySearchQuery] = useState('');
  const [emptySearchResults, setEmptySearchResults] = useState<Track[]>([]);
  const [emptySearchLoading, setEmptySearchLoading] = useState(false);
  const homeFetchAbortRef = useRef<AbortController | null>(null);

  const isFirstTimeEmpty =
    tracks.length === 0 && recentIds.length === 0 && !currentTrackId;

  const isLight = settings.theme === 'light';
  const muted = isLight ? 'text-zinc-500' : 'text-zinc-400';
  const cardBg = isLight
    ? 'bg-white/85 border-black/10 hover:bg-white'
    : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]';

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

  const orderedArtists = useMemo(() => {
    const merged = [...favoriteArtists, ...SPOTLIGHT_ARTISTS];
    const seen = new Set<string>();
    const list: { name: string; picked: boolean }[] = [];
    for (const a of merged) {
      const key = a.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      list.push({
        name: a.trim(),
        picked: favoriteArtists.some((f) => f.toLowerCase() === key),
      });
    }
    return list;
  }, [favoriteArtists]);

  useEffect(() => {
    // Keep clean zero-preloaded state on first-time launch with no saved session
    if (isFirstTimeEmpty) {
      setTrendingTracks([]);
      setTrendingLoading(false);
      return;
    }
    const controller = new AbortController();
    setTrendingLoading(true);
    const seedQuery =
      favoriteArtists.length > 0
        ? `${favoriteArtists.slice(0, 2).join(' ')} Hits`
        : 'Global Top Hits';
    searchOnlineCatalogPage(seedQuery, 1, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setTrendingTracks(res.tracks.slice(0, 24));
      })
      .finally(() => {
        if (!controller.signal.aborted) setTrendingLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [isFirstTimeEmpty, favoriteArtists.join('|')]);

  // Live debounced global search inside the clean first-time empty state
  useEffect(() => {
    if (!isFirstTimeEmpty) return;
    const clean = emptySearchQuery.trim();
    if (!clean) {
      setEmptySearchResults([]);
      setEmptySearchLoading(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setEmptySearchLoading(true);
      try {
        const res = await searchOnlineCatalogPage(clean, 1, controller.signal);
        if (!controller.signal.aborted) {
          setEmptySearchResults(res.tracks);
        }
      } finally {
        if (!controller.signal.aborted) {
          setEmptySearchLoading(false);
        }
      }
    }, 260);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isFirstTimeEmpty, emptySearchQuery]);

  const { totalPlays, totalMinutes } = useMemo(() => {
    let plays = 0;
    let seconds = 0;
    for (const s of Object.values(flowStats)) {
      plays += s.plays;
      seconds += s.totalSecondsListened;
    }
    return {
      totalPlays: plays,
      totalMinutes: Math.max(plays > 0 ? 1 : 0, Math.round(seconds / 60)),
    };
  }, [flowStats]);

  const streakDays = useMemo(
    () => loadAndUpdateStreak(Boolean(currentTrackId) || recentIds.length > 0),
    [currentTrackId, recentIds.length]
  );

  const greeting = useMemo(() => getTimeGreeting(), []);

  const handleLoadStation = async (query: string, label?: string) => {
    homeFetchAbortRef.current?.abort();
    const controller = new AbortController();
    homeFetchAbortRef.current = controller;
    setTrendingLoading(true);
    try {
      const res = await searchOnlineCatalogPage(query, 1, controller.signal);
      if (controller.signal.aborted) return;
      setTrendingTracks(res.tracks.slice(0, 24));
      if (res.tracks.length > 0 && onShuffleOnlineTracks) {
        onShuffleOnlineTracks(res.tracks);
        if (label) onNotify?.(`Playing ${label} mix`);
      }
    } finally {
      if (!controller.signal.aborted) setTrendingLoading(false);
    }
  };

  const handleSelectMood = async (mood: (typeof MOOD_CHIPS)[number]) => {
    homeFetchAbortRef.current?.abort();
    const controller = new AbortController();
    homeFetchAbortRef.current = controller;
    setActiveMoodId(mood.id);
    setTrendingLoading(true);
    try {
      const res = await searchOnlineCatalogPage(mood.query, 1, controller.signal);
      if (controller.signal.aborted) return;
      setTrendingTracks(res.tracks.slice(0, 24));
      if (mood.id !== 'all' && res.tracks.length > 0 && onShuffleOnlineTracks) {
        onShuffleOnlineTracks(res.tracks);
        onNotify?.(`${mood.label} mix loaded`);
      }
    } finally {
      if (!controller.signal.aborted) setTrendingLoading(false);
    }
  };

  const handleOpenSpotlightArtist = async (artistName: string) => {
    homeFetchAbortRef.current?.abort();
    const controller = new AbortController();
    homeFetchAbortRef.current = controller;
    setArtistLoading(true);
    setSelectedArtist({
      id: `spot-${artistName}`,
      name: artistName,
      imageUrl: '',
    });
    setArtistTracks([]);
    try {
      const res = await searchOnlineCatalogPage(artistName, 1, controller.signal);
      if (controller.signal.aborted) return;
      const matched = res.artists[0];
      if (matched) {
        setSelectedArtist(matched);
        const batch = await fetchArtistDiscographyBatch(
          matched.id,
          matched.name,
          0,
          3,
          matched.token,
          controller.signal
        );
        if (controller.signal.aborted) return;
        setArtistTracks(batch.tracks.length > 0 ? batch.tracks : res.tracks);
      } else {
        setArtistTracks(res.tracks);
      }
    } finally {
      if (!controller.signal.aborted) setArtistLoading(false);
    }
  };

  const recentTracks = recentIds
    .map((id) => tracksById[id])
    .filter((t): t is Track => Boolean(t));

  // If no listening history yet, populate Recents seamlessly with top trending + studio tracks so Home never looks empty
  const displayRecentPool: Track[] =
    recentTracks.length > 0
      ? recentTracks
      : trendingTracks.length > 0
      ? trendingTracks.slice(0, 12)
      : tracks;

  // Split into Apple Music-style 4-row vertical columns for horizontal swipe
  const recentColumns: Track[][] = [];
  for (let i = 0; i < displayRecentPool.length; i += 4) {
    recentColumns.push(displayRecentPool.slice(i, i + 4));
  }

  const handlePlayReplayMix = () => {
    const ranked = [...tracks]
      .sort((a, b) => (flowStats[b.id]?.plays ?? 0) - (flowStats[a.id]?.plays ?? 0));
    if (trendingTracks.length > 0 && onShuffleOnlineTracks) {
      onShuffleOnlineTracks([...ranked.slice(0, 2), ...trendingTracks]);
    } else if (ranked[0]) {
      onPlayTrack(ranked[0].id);
    }
  };

  if (selectedArtist) {
    return (
      <div className="space-y-5 srn-fade-in">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            onClick={() => setSelectedArtist(null)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-semibold border border-white/15 bg-white/[0.08] hover:bg-white/[0.14] transition"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
          {artistTracks.length > 0 && onShuffleOnlineTracks && (
            <button
              onClick={() => onShuffleOnlineTracks(artistTracks)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold shadow-lg transition active:scale-95"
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
              Artist Discography
            </div>
            <h2 className="text-2xl font-black tracking-tight truncate">{selectedArtist.name}</h2>
            <p className={`text-xs ${muted}`}>{artistTracks.length} playable tracks</p>
          </div>
        </div>

        {artistLoading ? (
          <div className="flex items-center justify-center py-12 gap-2 text-sm opacity-75">
            <Loader2 className="w-5 h-5 animate-spin text-[var(--ink-primary)]" />
            Loading {selectedArtist.name} hits...
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {artistTracks.map((track) => {
              const isCurrent = track.id === currentTrackId;
              return (
                <div
                  key={track.id}
                  className={`group rounded-2xl p-2.5 flex items-center gap-3 transition ${
                    isCurrent ? 'bg-white/[0.09]' : 'hover:bg-white/[0.05]'
                  }`}
                >
                  <button
                    onClick={() => onPlayOnlineTrack?.(track, artistTracks)}
                    className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 shadow"
                  >
                    <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" />
                  </button>
                  <button
                    onClick={() => onPlayOnlineTrack?.(track, artistTracks)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div
                      className={`text-sm font-semibold truncate ${
                        isCurrent ? 'text-[var(--ink-primary)]' : ''
                      }`}
                    >
                      {track.title}
                    </div>
                    <div className={`text-xs truncate ${muted}`}>
                      {track.artist} • {formatTime(track.duration)}
                    </div>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    {onOpenTrackMenu ? (
                      <button
                        onClick={() => onOpenTrackMenu(track)}
                        className="p-2 rounded-xl opacity-70 hover:opacity-100 hover:bg-white/10"
                        title="Add to Playlist & Options"
                        aria-label={`Options for ${track.title}`}
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                    ) : (
                      <>
                        {onDownloadTrack && track.audioUrl && (
                          <button
                            onClick={() => onDownloadTrack(track)}
                            className="p-2 rounded-xl opacity-65 hover:opacity-100 hover:bg-white/10"
                            title="Download Song to Device"
                            aria-label={`Download ${track.title}`}
                          >
                            <ArrowDownToLine className="w-4 h-4" />
                          </button>
                        )}
                        {onAddOnlineTrackToQueue && (
                          <button
                            onClick={() => onAddOnlineTrackToQueue(track)}
                            className="p-2 rounded-xl opacity-65 hover:opacity-100 hover:bg-white/10"
                            title="Add to Queue"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        )}
                      </>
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

  if (isFirstTimeEmpty) {
    return (
      <div className="space-y-6 srn-fade-in">
        {/* Clean First-Time Empty State with Active Global Search Bar */}
        <section
          className={`rounded-3xl border p-6 sm:p-8 space-y-5 text-center ${
            isLight ? 'bg-white/95 border-black/10 shadow-lg' : 'liquid-glass-sheet srn-shimmer-card'
          }`}
        >
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-[var(--ink-primary)]/15 text-[var(--ink-primary)] border border-[var(--ink-primary)]/25 mx-auto">
            <Globe className="w-3.5 h-3.5" />
            <span>Worldwide Music Player</span>
          </div>

          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-2xl sm:text-3xl font-black tracking-tight">
              Search any song in the world to start playing
            </h2>
            <p className={`text-xs sm:text-sm ${muted}`}>
              Hindi, Punjabi, English, K-Pop, Latin &amp; global full-length tracks — zero clutter, ready when you are.
            </p>
          </div>

          {/* Active Search Bar */}
          <div className="relative max-w-xl mx-auto">
            <Search className={`w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 ${muted}`} />
            <input
              type="text"
              autoFocus
              value={emptySearchQuery}
              onChange={(e) => setEmptySearchQuery(e.target.value)}
              placeholder="Search song, artist, lyrics worldwide..."
              className={`w-full pl-11 pr-10 py-3.5 rounded-full border text-sm font-semibold outline-none transition focus:ring-2 focus:ring-[var(--ink-primary)] ${
                isLight
                  ? 'bg-zinc-100 border-black/10 text-zinc-900 placeholder:text-zinc-500'
                  : 'bg-black/45 border-white/20 text-white placeholder:text-zinc-400'
              }`}
            />
            {emptySearchQuery && (
              <button
                onClick={() => setEmptySearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-full hover:bg-white/10"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Quick Language / Global Starters (only trigger search when clicked) */}
          {!emptySearchQuery.trim() && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {['Arijit Singh', 'The Weeknd', 'Diljit Dosanjh', 'BTS', 'Bad Bunny', 'Taylor Swift'].map(
                (tag) => (
                  <button
                    key={tag}
                    onClick={() => setEmptySearchQuery(tag)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition srn-card-interactive ${
                      isLight
                        ? 'border-black/10 bg-zinc-100 hover:bg-zinc-200 text-zinc-800'
                        : 'border-white/15 bg-white/[0.06] hover:bg-white/[0.14] text-white/85'
                    }`}
                  >
                    {tag}
                  </button>
                )
              )}
            </div>
          )}
        </section>

        {/* Live Search Results from Worldwide Catalog */}
        {emptySearchQuery.trim() && (
          <section className="space-y-3 srn-fade-in">
            {emptySearchLoading ? (
              <div className="flex items-center justify-center py-10 gap-2 text-sm opacity-75">
                <Loader2 className="w-5 h-5 animate-spin text-[var(--ink-primary)]" />
                Searching global music catalog...
              </div>
            ) : emptySearchResults.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-6 text-center text-xs opacity-70">
                No tracks found for &ldquo;{emptySearchQuery}&rdquo;. Try another song or artist name.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {emptySearchResults.slice(0, 24).map((track) => (
                  <div
                    key={track.id}
                    className={`rounded-2xl p-2.5 flex items-center gap-3 border transition ${cardBg}`}
                  >
                    <button
                      onClick={() => onPlayOnlineTrack?.(track, emptySearchResults)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left"
                    >
                      <img
                        src={track.coverUrl}
                        alt={track.title}
                        className="w-12 h-12 rounded-xl object-cover shrink-0 shadow"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold truncate">{track.title}</div>
                        <div className={`text-xs truncate ${muted}`}>
                          {track.artist} • {formatTime(track.duration)}
                        </div>
                      </div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      {onOpenTrackMenu ? (
                        <button
                          onClick={() => onOpenTrackMenu(track)}
                          className="p-2 rounded-full opacity-70 hover:opacity-100 hover:bg-white/10 transition shrink-0"
                          title="Track options & Add to Playlist"
                          aria-label={`Options for ${track.title}`}
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                      ) : (
                        onAddOnlineTrackToQueue && (
                          <button
                            onClick={() => onAddOnlineTrackToQueue(track)}
                            className="p-2 rounded-full opacity-70 hover:opacity-100 hover:bg-white/10 shrink-0"
                            title="Add to Queue"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 srn-fade-in">
      {catalogueFeed === 'spotify' && !spotifyConnected && !hideSignInPrompt && (
        <div
          className={`flex items-center justify-between gap-3 rounded-2xl px-4 py-2.5 border ${
            isLight
              ? 'bg-emerald-500/10 border-emerald-500/25 text-zinc-900'
              : 'bg-white/[0.06] border-white/10 text-white'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-6 h-6 rounded-full bg-[#1DB954] flex items-center justify-center shrink-0 shadow">
              <Music className="w-3.5 h-3.5 text-black" />
            </span>
            <span className="text-xs sm:text-sm font-bold truncate">Sign in to Spotify</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={onOpenSpotifyConnect}
              className="px-4 py-1.5 rounded-full bg-white text-black text-xs font-extrabold hover:scale-[1.03] active:scale-95 transition shadow-sm"
            >
              Sign in
            </button>
            <button
              onClick={() => setConfirmHideSignInOpen(true)}
              className="p-1.5 rounded-full opacity-65 hover:opacity-100 hover:bg-white/10 transition"
              title="Dismiss sign-in prompt"
              aria-label="Dismiss sign-in prompt"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {catalogueFeed === 'spotify' && (
        <div className="grid grid-cols-2 gap-2.5">
          <button
            onClick={handlePlayReplayMix}
            className={`flex items-center gap-2.5 rounded-xl p-2 pr-3 border text-left transition hover:scale-[1.01] active:scale-95 ${
              isLight
                ? 'bg-black/[0.04] border-black/10 hover:bg-black/[0.08]'
                : 'bg-white/[0.07] border-white/10 hover:bg-white/[0.12]'
            }`}
          >
            <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-amber-400 via-orange-500 to-fuchsia-600 flex items-center justify-center shrink-0 shadow">
              <Music className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-extrabold truncate">Replay</div>
              <div className={`text-[10px] truncate ${muted}`}>Your top mix</div>
            </div>
          </button>

          <button
            onClick={onStartFlow}
            className={`flex items-center gap-2.5 rounded-xl p-2 pr-3 border text-left transition hover:scale-[1.01] active:scale-95 ${
              isLight
                ? 'bg-black/[0.04] border-black/10 hover:bg-black/[0.08]'
                : 'bg-white/[0.07] border-white/10 hover:bg-white/[0.12]'
            }`}
          >
            <div
              className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0 shadow"
              style={{
                background:
                  'linear-gradient(135deg, #d8d4e8 0%, #f5e1e6 42%, #b8c0e6 100%)',
              }}
            >
              <span className="text-[10px] font-black tracking-wider text-zinc-900">FLOW</span>
            </div>
            <div className="min-w-0">
              <div className="text-xs font-extrabold truncate">FLOW</div>
              <div className={`text-[10px] truncate ${muted}`}>Infinite vibe</div>
            </div>
          </button>
        </div>
      )}

      {/* Compact Video-Accurate Top Picks Header + Whisper Stats/Mood Strip */}
      {catalogueFeed !== 'spotify' && (
        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold opacity-70 -mb-3">
          <div className="flex items-center gap-2 truncate">
            <span className="text-[var(--ink-primary)] font-bold uppercase tracking-wider truncate">
              {greeting}{userName ? `, ${userName}` : ''}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-500/15 text-amber-300 border border-amber-400/20 shrink-0">
              <Flame className="w-2.5 h-2.5 text-amber-400 fill-amber-400" />
              {streakDays}d
            </span>
          </div>
          <span className="font-mono text-[10px] shrink-0">
            {totalPlays} plays • {favoriteIds.length} liked
          </span>
        </div>
      )}

      {/* Top Picks / Trending songs horizontal cards */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg sm:text-xl font-extrabold tracking-tight flex items-center gap-2">
            {catalogueFeed === 'spotify' ? (
              <span>Trending songs</span>
            ) : (
              <>
                <Sparkles className="w-4 h-4 text-white/95" />
                <span>Top Picks for You</span>
                <ChevronRight className="w-4 h-4 opacity-55" />
              </>
            )}
          </h2>
        </div>

        <div className="flex gap-3.5 overflow-x-auto pb-2 snap-x">
          {catalogueFeed !== 'spotify' && (
            <>
              {/* Card 1: Replay Gradient Card */}
              <button
                onClick={handlePlayReplayMix}
                className="snap-start shrink-0 w-40 sm:w-44 text-left group srn-card-interactive"
              >
                <div className="relative w-40 h-40 sm:w-44 sm:h-44 rounded-2xl overflow-hidden p-4 flex flex-col justify-end shadow-xl bg-gradient-to-br from-amber-400 via-orange-500 to-fuchsia-600 srn-shimmer-card">
                  <Music className="w-4 h-4 text-white/90 absolute top-3.5 right-3.5 srn-float-soft" />
                  <div className="text-xl font-black text-white leading-tight drop-shadow">Replay</div>
                  <div className="text-[11px] font-semibold text-white/90 leading-snug mt-1">
                    Your top songs, artists, albums and genres
                  </div>
                </div>
                <div className="mt-2 text-[13px] font-bold truncate">Replay</div>
                <div className={`text-[11px] truncate ${muted}`}>Your top songs, artists, ...</div>
              </button>

              {/* Card 2: FLOW Iridescent Holographic Card */}
              <button
                onClick={onStartFlow}
                className="snap-start shrink-0 w-40 sm:w-44 text-left group srn-card-interactive"
              >
                <div
                  className="relative w-40 h-40 sm:w-44 sm:h-44 rounded-2xl overflow-hidden flex flex-col items-center justify-center shadow-xl srn-shimmer-card"
                  style={{
                    background:
                      'radial-gradient(circle at 22% 20%, rgba(255,214,230,0.96), transparent 55%), radial-gradient(circle at 80% 78%, rgba(196,181,253,0.94), transparent 55%), linear-gradient(135deg, #d8d4e8 0%, #f5e1e6 42%, #b8c0e6 100%)',
                  }}
                >
                  <span className="text-3xl font-black tracking-[0.14em] text-zinc-900/90 drop-shadow-sm select-none group-hover:scale-105 transition-transform">
                    FLOW
                  </span>
                </div>
                <div className="mt-2 text-[13px] font-bold truncate">Flow</div>
                <div className={`text-[11px] truncate ${muted}`}>Your personal soundtrack...</div>
              </button>
            </>
          )}

          {/* Card 3+: Live Trending Online Picks */}
          {trendingLoading
            ? [0, 1, 2].map((skeleton) => (
                <div key={skeleton} className="shrink-0 w-40 sm:w-44 space-y-2 animate-pulse">
                  <div className="w-40 h-40 sm:w-44 sm:h-44 rounded-2xl bg-white/10" />
                  <div className="h-3 w-28 rounded bg-white/10" />
                  <div className="h-2.5 w-20 rounded bg-white/5" />
                </div>
              ))
            : trendingTracks.slice(0, 10).map((track) => {
                const isCurrent = track.id === currentTrackId;
                return (
                  <button
                    key={track.id}
                    onClick={() => onPlayOnlineTrack?.(track, trendingTracks)}
                    className="snap-start shrink-0 w-40 sm:w-44 text-left group srn-card-interactive"
                  >
                    <div
                      className={`relative w-40 h-40 sm:w-44 sm:h-44 rounded-2xl overflow-hidden shadow-xl ${
                        isCurrent ? 'ring-2 ring-[var(--ink-primary)]' : ''
                      }`}
                    >
                      <img
                        src={track.coverUrl}
                        alt={track.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      <div className="absolute bottom-2.5 right-2.5 w-9 h-9 rounded-full bg-black/65 backdrop-blur-sm flex items-center justify-center shadow-lg">
                        {isCurrent && isPlaying ? (
                          <div className="flex items-end gap-[2px] h-3.5">
                            <span className="w-[2.5px] h-2 bg-white rounded-full srn-eq-bar" />
                            <span className="w-[2.5px] h-3.5 bg-[var(--ink-primary)] rounded-full srn-eq-bar" style={{ animationDelay: '0.18s' }} />
                            <span className="w-[2.5px] h-2.5 bg-white rounded-full srn-eq-bar" style={{ animationDelay: '0.32s' }} />
                          </div>
                        ) : (
                          <Play className="w-4 h-4 text-white fill-white ml-0.5" />
                        )}
                      </div>
                    </div>
                    <div
                      className={`mt-2 text-[13px] font-bold truncate ${
                        isCurrent ? 'text-[var(--ink-primary)]' : ''
                      }`}
                    >
                      {track.title}
                    </div>
                    <div className={`text-[11px] truncate ${muted}`}>{track.artist}</div>
                  </button>
                );
              })}
        </div>
      </section>

      {/* Recents — Compact Apple Music Stacked Horizontal Rows */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg sm:text-xl font-extrabold tracking-tight">
            {recentTracks.length > 0 ? 'Recents' : 'Trending Hits'}
          </h2>
          <button
            onClick={() => setRecentsGridMode((v) => !v)}
            className="p-2 rounded-xl hover:bg-white/10 opacity-75 hover:opacity-100 transition"
            title="Toggle layout"
            aria-label="Toggle layout"
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
        </div>

        {recentsGridMode ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {displayRecentPool.slice(0, 8).map((t) => {
              const isCurrent = t.id === currentTrackId;
              return (
                <button
                  key={t.id}
                  onClick={() =>
                    t.audioUrl.startsWith('http') && onPlayOnlineTrack
                      ? onPlayOnlineTrack(t, displayRecentPool)
                      : onPlayTrack(t.id)
                  }
                  className="text-left group active:scale-[0.97] transition-transform"
                >
                  <div className="aspect-square rounded-2xl overflow-hidden mb-1.5 shadow">
                    <img src={t.coverUrl} alt={t.title} className="w-full h-full object-cover" />
                  </div>
                  <div
                    className={`text-xs font-bold truncate ${
                      isCurrent ? 'text-[var(--ink-primary)]' : ''
                    }`}
                  >
                    {t.title}
                  </div>
                  <div className={`text-[11px] truncate ${muted}`}>{t.artist}</div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex gap-4 overflow-x-auto pb-2 snap-x">
            {recentColumns.map((col, colIdx) => (
              <div
                key={colIdx}
                className="snap-start shrink-0 w-[84vw] sm:w-[340px] space-y-2.5"
              >
                {col.map((t) => {
                  const isCurrent = t.id === currentTrackId;
                  const isLiked = favoriteIds.includes(t.id);
                  return (
                    <div
                      key={t.id}
                      className="flex items-center justify-between gap-3 py-1 rounded-xl group"
                    >
                      <button
                        onClick={() =>
                          t.audioUrl.startsWith('http') && onPlayOnlineTrack
                            ? onPlayOnlineTrack(t, displayRecentPool)
                            : onPlayTrack(t.id)
                        }
                        className="flex items-center gap-3 min-w-0 flex-1 text-left active:scale-[0.98] transition-transform"
                      >
                        <div className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 shadow bg-white/10">
                          <img
                            src={t.coverUrl}
                            alt={t.title}
                            className="w-full h-full object-cover"
                          />
                          {isCurrent && (
                            <div className="absolute inset-0 bg-black/50 flex items-end justify-center gap-0.5 pb-2">
                              <span
                                className={`w-1 h-3.5 rounded-full bg-[var(--ink-primary)] ${
                                  isPlaying ? 'srn-eq-bar' : 'scale-y-50'
                                }`}
                                style={{ animationDelay: '0ms' }}
                              />
                              <span
                                className={`w-1 h-4 rounded-full bg-[var(--ink-primary)] ${
                                  isPlaying ? 'srn-eq-bar' : 'scale-y-75'
                                }`}
                                style={{ animationDelay: '180ms' }}
                              />
                              <span
                                className={`w-1 h-3 rounded-full bg-[var(--ink-primary)] ${
                                  isPlaying ? 'srn-eq-bar' : 'scale-y-50'
                                }`}
                                style={{ animationDelay: '340ms' }}
                              />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-[14px] font-semibold truncate ${
                              isCurrent ? 'text-[var(--ink-primary)]' : ''
                            }`}
                          >
                            {t.title}
                          </div>
                          <div className={`text-xs truncate ${muted}`}>{t.artist}</div>
                        </div>
                      </button>
                      <button
                        onClick={() => {
                          if (onOpenTrackMenu) {
                            onOpenTrackMenu(t);
                          } else if (t.audioUrl.startsWith('http') && onAddOnlineTrackToQueue) {
                            onAddOnlineTrackToQueue(t);
                          } else if (isLiked) {
                            onAddToQueue(t.id);
                          } else {
                            onToggleLike(t.id);
                          }
                        }}
                        className="p-2 rounded-full opacity-65 hover:opacity-100 hover:bg-white/10 transition shrink-0"
                        title="Add to Playlist & Options"
                        aria-label={`Options for ${t.title}`}
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Listen Again (Matches Video Frame 00:04: User eyebrow + Horizontal Big Square Cards) */}
      {displayRecentPool.length > 0 && (
        <section className="space-y-3">
          <div>
            {userName && (
              <div className={`text-[11px] font-bold uppercase tracking-wider ${muted}`}>
                {userName}
              </div>
            )}
            <h2 className="text-lg sm:text-xl font-extrabold tracking-tight">Listen again</h2>
          </div>

          <div className="flex gap-3.5 overflow-x-auto pb-2 snap-x">
            {displayRecentPool.slice(0, 10).map((track) => {
              const isCurrent = track.id === currentTrackId;
              return (
                <button
                  key={`listen-${track.id}`}
                  onClick={() =>
                    (track.audioUrl.startsWith('http') || track.ytVideoId) && onPlayOnlineTrack
                      ? onPlayOnlineTrack(track, displayRecentPool)
                      : onPlayTrack(track.id)
                  }
                  className="snap-start shrink-0 w-36 sm:w-40 text-left group srn-card-interactive"
                >
                  <div
                    className={`relative w-36 h-36 sm:w-40 sm:h-40 rounded-2xl overflow-hidden shadow-xl ${
                      isCurrent ? 'ring-2 ring-[var(--ink-primary)]' : ''
                    }`}
                  >
                    <img
                      src={track.coverUrl}
                      alt={track.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute bottom-2 right-2 w-8 h-8 rounded-full bg-black/65 backdrop-blur-sm flex items-center justify-center shadow">
                      <Play className="w-3.5 h-3.5 text-white fill-white ml-0.5" />
                    </div>
                  </div>
                  <div
                    className={`mt-2 text-[13px] font-bold truncate ${
                      isCurrent ? 'text-[var(--ink-primary)]' : ''
                    }`}
                  >
                    {track.title}
                  </div>
                  <div className={`text-[11px] truncate ${muted}`}>Song • {track.artist}</div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Quick Mood Mix Strip */}
      <section className="flex gap-2 overflow-x-auto pb-1">
        {MOOD_CHIPS.map((mood) => {
          const active = activeMoodId === mood.id;
          return (
            <button
              key={mood.id}
              onClick={() => void handleSelectMood(mood)}
              className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold border transition active:scale-95 ${
                active
                  ? 'border-transparent shadow-md'
                  : isLight
                  ? 'border-black/10 bg-white/75 text-zinc-700 hover:bg-white'
                  : 'border-white/12 bg-white/[0.06] text-white/85 hover:bg-white/[0.12]'
              }`}
              style={
                active
                  ? { background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }
                  : undefined
              }
            >
              {mood.label}
            </button>
          );
        })}
      </section>

      {/* Instant Vibe Stations */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold tracking-tight">Vibe Stations</h2>
          {trendingTracks.length > 0 && onShuffleOnlineTracks && (
            <button
              onClick={() => onShuffleOnlineTracks(trendingTracks)}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--ink-primary)] hover:underline"
            >
              <Shuffle className="w-3.5 h-3.5" />
              Shuffle Mix
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {VIBE_STATIONS.map((st) => (
            <button
              key={st.label}
              onClick={() => void handleLoadStation(st.query, st.label)}
              className={`relative overflow-hidden rounded-2xl p-3.5 text-left text-white shadow-lg transition hover:scale-[1.02] active:scale-95 bg-gradient-to-br ${st.gradient}`}
            >
              <div className="text-xs font-extrabold leading-tight drop-shadow">{st.label}</div>
              <div className="text-[10px] opacity-85 mt-1 flex items-center gap-1">
                <Play className="w-2.5 h-2.5 fill-white" />
                Play Mix
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Top Artists Pills (Your Picked Artists First) */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold tracking-tight">
            {favoriteArtists.length > 0 ? 'Your Artists & Spotlight' : 'Top Artists'}
          </h2>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {orderedArtists.map((artist) => (
            <button
              key={artist.name}
              onClick={() => void handleOpenSpotlightArtist(artist.name)}
              className={`shrink-0 inline-flex items-center gap-2 px-3.5 py-2 rounded-full border text-xs font-semibold transition ${
                artist.picked
                  ? 'border-[var(--ink-primary)]/50 bg-[var(--ink-primary)]/15'
                  : cardBg
              }`}
            >
              <User className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
              <span>{artist.name}</span>
              {artist.picked && (
                <span className="text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-[var(--ink-primary)] text-[var(--ink-on-primary)]">
                  Pick
                </span>
              )}
            </button>
          ))}
        </div>
      </section>

      {/* Popular radio & Featured Charts (Spotify Catalogue feed sections) */}
      {catalogueFeed === 'spotify' && (
        <>
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg sm:text-xl font-extrabold tracking-tight">Popular radio</h2>
            </div>
            <div className="flex gap-3.5 overflow-x-auto pb-2 snap-x">
              {POPULAR_RADIOS.map((radio) => (
                <button
                  key={radio.id}
                  onClick={() => void handleLoadStation(radio.query, radio.title)}
                  className="snap-start shrink-0 w-40 sm:w-44 text-left group srn-card-interactive"
                >
                  <div
                    className={`relative w-40 h-40 sm:w-44 sm:h-44 rounded-xl overflow-hidden p-3.5 flex flex-col justify-between shadow-xl bg-gradient-to-br ${radio.accentBg} border border-white/10`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 text-[9px] font-extrabold uppercase tracking-widest text-white/80">
                        <Radio className="w-3 h-3" />
                        Radio
                      </span>
                      <span
                        className={`w-6 h-6 rounded-full bg-gradient-to-br ${radio.badgeBg} flex items-center justify-center text-[9px] font-black text-black shadow`}
                      >
                        {radio.initials[0]}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 my-1">
                      {radio.initials.slice(1).map((init) => (
                        <div
                          key={init}
                          className="h-11 rounded-lg bg-white/10 border border-white/10 flex items-center justify-center text-xs font-extrabold text-white/90"
                        >
                          {init}
                        </div>
                      ))}
                    </div>
                    <div className="text-xs font-black text-white truncate">{radio.title}</div>
                  </div>
                  <div className="mt-2 text-[13px] font-bold truncate">{radio.title}</div>
                  <div className={`text-[11px] line-clamp-2 leading-snug ${muted}`}>
                    {radio.subtitle}
                  </div>
                </button>
              ))}
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg sm:text-xl font-extrabold tracking-tight flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[var(--ink-primary)]" />
                <span>Featured Charts</span>
              </h2>
            </div>
            <div className="flex gap-3.5 overflow-x-auto pb-2 snap-x">
              {FEATURED_CHARTS.map((chart) => (
                <button
                  key={chart.id}
                  onClick={() => void handleLoadStation(chart.query, chart.title)}
                  className="snap-start shrink-0 w-40 sm:w-44 text-left group srn-card-interactive"
                >
                  <div
                    className={`relative w-40 h-40 sm:w-44 sm:h-44 rounded-xl overflow-hidden p-4 flex flex-col justify-between shadow-xl bg-gradient-to-br ${chart.gradient}`}
                  >
                    <div className="text-[10px] font-black uppercase tracking-widest text-white/85">
                      {chart.tag}
                    </div>
                    <div>
                      <div className="text-lg font-black text-white leading-tight drop-shadow">
                        {chart.title}
                      </div>
                      <div className="mt-2 inline-block px-2 py-0.5 rounded-md bg-black/30 text-[9px] font-extrabold uppercase tracking-wider text-white/90">
                        Weekly Music Charts
                      </div>
                    </div>
                  </div>
                  <div className="mt-2 text-[13px] font-bold truncate">{chart.title}</div>
                  <div className={`text-[11px] line-clamp-2 leading-snug ${muted}`}>
                    {chart.subtitle}
                  </div>
                </button>
              ))}
            </div>
          </section>
        </>
      )}

      {/* Hide Sign-In Prompt Confirmation Modal (Matches Video Frame 00:08) */}
      {confirmHideSignInOpen && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          onClick={() => setConfirmHideSignInOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-3xl p-5 bg-[#1c1d22] border border-white/10 text-white shadow-2xl space-y-4"
          >
            <div className="space-y-1.5">
              <h3 className="text-base font-extrabold">Hide sign-in prompt?</h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                You can always connect Spotify later from Settings or the Library tab.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <button
                onClick={handleConfirmHideSignIn}
                className="w-full py-2.5 rounded-full bg-white text-black text-xs font-extrabold hover:opacity-95 active:scale-[0.98] transition"
              >
                Dismiss
              </button>
              <button
                onClick={() => setConfirmHideSignInOpen(false)}
                className="w-full py-2.5 rounded-full bg-white/10 text-white text-xs font-bold hover:bg-white/15 active:scale-[0.98] transition"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
