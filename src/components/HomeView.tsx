import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeft,
  ChevronRight,
  Heart,
  Infinity as InfinityIcon,
  LayoutGrid,
  Loader2,
  MoreHorizontal,
  Music,
  Play,
  Plus,
  Radio,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  ArtistMatch,
  OfficialAlbum,
  fetchCollectionCoverArt,
  fetchCurrentChartTracks,
  fetchArtistAvatarsBatch,
  fetchArtistDiscographyBatch,
  fetchArtistStationMix,
  fetchOfficialAlbumTracks,
  fetchStationMixFast,
  fetchQuickPicks,
  searchOnlineCatalogPage,
} from '../services/ytMusicCatalog';
import { extractPrimaryArtistName, FollowedArtist, isArtistFollowed } from '../storage/followedArtists';
import { ArtistAvatar, isUsableAvatarUrl } from './ArtistAvatar';
import { ArtistProfilePanel } from './ArtistProfilePanel';
import { PlaylistDetailData, PlaylistDetailView } from './PlaylistDetailView';
import { createPortal } from 'react-dom';
import { PersonalShelves, SongShelf } from './PersonalShelves';
import { RewindView } from './RewindView';
import { useFreshReleases } from '../hooks/useFreshReleases';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { buildPersonalShelves } from '../services/personalMixes';
import { useBecauseYouPlayed } from '../hooks/useBecauseYouPlayed';
import { AppSettings, FlowTrackStats, PlayOnlineMode, Track } from '../types/music';
import { countLocalArtistPlays } from '../utils/artistMetrics';
import { formatTime } from '../utils/lrcParser';

const POPULAR_RADIOS = [
  {
    id: 'arijit-radio',
    title: 'Arijit Singh Radio',
    subtitle: 'With Sachin-Jigar, Atif Aslam, Pritam and more',
    query: 'Arijit Singh Atif Aslam Pritam Best Hits',
    artists: ['Arijit Singh', 'Atif Aslam', 'Pritam'],
    accentBg: 'from-emerald-500/30 via-teal-500/20 to-zinc-900',
  },
  {
    id: 'kk-radio',
    title: 'KK Radio',
    subtitle: 'With Pritam, Mohit Chauhan, Emraan Hashmi hits',
    query: 'KK Pritam Mohit Chauhan Evergreen Hits',
    artists: ['KK', 'Pritam', 'Mohit Chauhan'],
    accentBg: 'from-sky-500/30 via-indigo-500/20 to-zinc-900',
  },
  {
    id: 'shreya-radio',
    title: 'Shreya Ghoshal Radio',
    subtitle: 'With Sunidhi Chauhan, Sonu Nigam, A.R. Rahman',
    query: 'Shreya Ghoshal Sonu Nigam A.R. Rahman Hits',
    artists: ['Shreya Ghoshal', 'Sonu Nigam', 'A.R. Rahman'],
    accentBg: 'from-rose-500/30 via-fuchsia-500/20 to-zinc-900',
  },
  {
    id: 'weeknd-radio',
    title: 'The Weeknd Radio',
    subtitle: 'With Bruno Mars, Dua Lipa, Travis Scott and more',
    query: 'The Weeknd Dua Lipa Bruno Mars Pop Hits',
    artists: ['The Weeknd', 'Dua Lipa', 'Bruno Mars'],
    accentBg: 'from-violet-500/30 via-purple-500/20 to-zinc-900',
  },
  {
    id: 'sidhu-radio',
    title: 'Sidhu Moose Wala Radio',
    subtitle: 'With Karan Aujla, AP Dhillon, Diljit Dosanjh',
    query: 'Sidhu Moose Wala Karan Aujla Diljit Dosanjh Punjabi',
    artists: ['Sidhu Moose Wala', 'Karan Aujla', 'Diljit Dosanjh'],
    accentBg: 'from-amber-500/30 via-orange-500/20 to-zinc-900',
  },
];

const FEATURED_CHARTS: {
  id: string;
  title: string;
  subtitle: string;
  query: string;
  chartSource?: 'global' | 'india';
  gradient: string;
  tag: string;
}[] = [
  {
    id: 'top-global',
    title: 'Top Songs Global',
    subtitle: 'Live multi-region Apple chart aggregate',
    query: 'Global top songs chart trending',
    chartSource: 'global',
    gradient: 'from-indigo-500 via-fuchsia-500 to-rose-500',
    tag: 'GLOBAL',
  },
  {
    id: 'top-india',
    title: 'Top Songs India',
    subtitle: 'Live official India chart',
    query: 'India top songs chart trending Bollywood Punjabi',
    chartSource: 'india',
    gradient: 'from-emerald-400 via-teal-500 to-cyan-600',
    tag: 'INDIA',
  },
  {
    id: 'viral-global',
    title: 'Viral 50 Global',
    subtitle: 'Most viral songs climbing fast across charts worldwide',
    query: 'Viral 50 Global hit songs trending',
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

const VIBE_STATIONS: { label: string; query: string; artists: string[]; gradient: string }[] = [
  {
    label: 'Bollywood Hits',
    query: 'Bollywood hits',
    artists: ['Arijit Singh', 'Shreya Ghoshal', 'Pritam', 'Atif Aslam', 'Sunidhi Chauhan'],
    gradient: 'from-rose-500 to-orange-500',
  },
  {
    label: 'Punjabi Bangers',
    query: 'Punjabi latest hits',
    artists: ['Diljit Dosanjh', 'Karan Aujla', 'AP Dhillon', 'Sidhu Moose Wala', 'Shubh'],
    gradient: 'from-violet-600 to-fuchsia-500',
  },
  {
    label: 'Arijit Romance',
    query: 'Romantic Hindi songs',
    artists: ['Arijit Singh', 'Atif Aslam', 'Shreya Ghoshal', 'Armaan Malik', 'Jubin Nautiyal'],
    gradient: 'from-pink-600 to-rose-400',
  },
  {
    label: 'Midnight Lo-Fi',
    query: 'Hindi Lofi Chill Slowed Reverb',
    artists: [],
    gradient: 'from-cyan-500 to-blue-600',
  },
  {
    label: 'Global Pop',
    query: 'Global pop hits',
    artists: ['The Weeknd', 'Dua Lipa', 'Bruno Mars', 'Taylor Swift', 'Billie Eilish'],
    gradient: 'from-emerald-500 to-teal-600',
  },
  {
    label: '90s Evergreen',
    query: '90s Hindi hits',
    artists: ['Kumar Sanu', 'Udit Narayan', 'Alka Yagnik', 'Sonu Nigam', 'Lata Mangeshkar'],
    gradient: 'from-amber-500 to-red-500',
  },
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
  'KK',
  'Mohit Chauhan',
  'Sunidhi Chauhan',
  'Sonu Nigam',
  'A.R. Rahman',
  'Dua Lipa',
  'Bruno Mars',
];

const MOOD_CHIPS: { id: string; label: string; query: string; artists?: string[] }[] = [
  {
    id: 'all',
    label: 'All',
    query: 'Current India chart hits',
    artists: ['Arijit Singh', 'Diljit Dosanjh', 'Karan Aujla', 'Shreya Ghoshal'],
  },
  {
    id: 'punjabi',
    label: 'Punjabi',
    query: 'Punjabi latest top hits',
    artists: ['Sidhu Moose Wala', 'Karan Aujla', 'Diljit Dosanjh', 'AP Dhillon', 'Shubh'],
  },
  {
    id: 'hindi',
    label: 'Hindi',
    query: 'Bollywood Hindi superhits',
    artists: ['Arijit Singh', 'Shreya Ghoshal', 'Pritam', 'Atif Aslam'],
  },
  {
    id: 'english',
    label: 'English',
    query: 'English pop top hits worldwide',
    artists: ['The Weeknd', 'Dua Lipa', 'Bruno Mars', 'Taylor Swift'],
  },
  {
    id: 'haryanvi',
    label: 'Haryanvi',
    query: 'Haryanvi top hits Dhanda Nyoliwala Masoom Sharma',
    artists: ['Dhanda Nyoliwala', 'Masoom Sharma', 'Khasaa Aala Chahar'],
  },
  {
    id: 'chill',
    label: 'Chill',
    query: 'Hindi chill lofi hits',
  },
  {
    id: 'romantic',
    label: 'Romantic',
    query: 'Hindi romantic songs',
    artists: ['Arijit Singh', 'Atif Aslam', 'Shreya Ghoshal', 'Armaan Malik'],
  },
  {
    id: 'gym',
    label: 'Workout',
    query: 'Punjabi workout pump hits',
    artists: ['Sidhu Moose Wala', 'AP Dhillon', 'Karan Aujla', 'Badshah'],
  },
  {
    id: 'party',
    label: 'Party',
    query: 'Punjabi Bollywood party hits',
    artists: ['Badshah', 'Yo Yo Honey Singh', 'Diljit Dosanjh', 'Karan Aujla'],
  },
];

const ARTIST_SCENE_GROUPS: string[][] = [
  ['Arijit Singh', 'Atif Aslam', 'Pritam', 'Shreya Ghoshal', 'Armaan Malik', 'Jubin Nautiyal'],
  ['KK', 'Pritam', 'Mohit Chauhan', 'Shaan', 'Sonu Nigam'],
  ['Shreya Ghoshal', 'Sonu Nigam', 'A.R. Rahman', 'Sunidhi Chauhan', 'Arijit Singh'],
  ['Sidhu Moose Wala', 'Karan Aujla', 'Diljit Dosanjh', 'AP Dhillon', 'Shubh'],
  ['The Weeknd', 'Dua Lipa', 'Bruno Mars', 'Taylor Swift', 'Billie Eilish'],
  ['Dhanda Nyoliwala', 'Masoom Sharma', 'Khasaa Aala Chahar'],
  ['Badshah', 'Yo Yo Honey Singh', 'Diljit Dosanjh', 'Karan Aujla'],
  ['Kumar Sanu', 'Udit Narayan', 'Alka Yagnik', 'Sonu Nigam', 'Lata Mangeshkar'],
];

function getArtistScenePeers(artistName: string, tracksById: Record<string, Track>): string[] {
  const target = artistName.trim().toLowerCase();
  const peers: string[] = [];
  const seen = new Set<string>([target]);

  for (const group of ARTIST_SCENE_GROUPS) {
    if (!group.some((member) => member.toLowerCase() === target)) continue;
    for (const member of group) {
      const k = member.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        peers.push(member);
      }
      if (peers.length >= 2) return peers;
    }
  }

  for (const track of Object.values(tracksById)) {
    const credits = track.artist
      .split(/,|&|\bfeat\.?\b|\bft\.?\b/i)
      .map((c) => c.trim())
      .filter(Boolean);
    if (!credits.some((c) => c.toLowerCase() === target)) continue;
    for (const credit of credits) {
      const k = credit.toLowerCase();
      if (!seen.has(k) && credit.length >= 2) {
        seen.add(k);
        peers.push(credit);
      }
      if (peers.length >= 2) return peers;
    }
  }

  return peers;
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
  onPlayOnlineTrack?: (track: Track, contextTracks?: Track[], mode?: PlayOnlineMode) => void;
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
  /** Used to personalise the "Because you played" shelf. */
  userId?: string;
  /** 'radio' shows only the stations side of Home (the Radio tab). */
  mode?: 'home' | 'radio';
  onStartRadio?: (track: Track) => void;
  /** Songs saved for offline playback. */
  offlineTracks?: Track[];
  favoriteArtists?: string[];
  followedArtists?: FollowedArtist[];
  onToggleFollowArtist?: (artist: { id?: string; name: string; imageUrl?: string; token?: string }) => void;
}

export const HomeView: React.FC<HomeViewProps> = React.memo(({
  tracks,
  tracksById,
  recentIds,
  favoriteIds,
  bannedIds,
  flowStats,
  currentTrackId,
  isPlaying = false,
  settings,
  onStartFlow,
  onUpdateFlowTuner,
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
  userId,
  mode = 'home',
  onStartRadio,
  offlineTracks = [],
  favoriteArtists = [],
  followedArtists = [],
  onToggleFollowArtist,
}) => {
  const [trendingTracks, setTrendingTracks] = useState<Track[]>([]);
  const [trendingLoading, setTrendingLoading] = useState(true);
  const [trendingError, setTrendingError] = useState('');
  const [activeMixTracks, setActiveMixTracks] = useState<Track[]>([]);
  const [stationLoadingLabel, setStationLoadingLabel] = useState('');
  const [stationRetry, setStationRetry] = useState<{ query: string; label?: string; artists?: string[] } | null>(null);
  const [recentsGridMode, setRecentsGridMode] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [selectedArtist, setSelectedArtist] = useState<ArtistMatch | null>(null);
  const [artistTracks, setArtistTracks] = useState<Track[]>([]);
  const [artistLoading, setArtistLoading] = useState(false);
  const [artistError, setArtistError] = useState('');
  const [artistNextPage, setArtistNextPage] = useState(0);
  const [artistHasMore, setArtistHasMore] = useState(false);
  const [artistMoreLoading, setArtistMoreLoading] = useState(false);
  const [artistMoreError, setArtistMoreError] = useState('');
  const [selectedChart, setSelectedChart] = useState<(typeof FEATURED_CHARTS)[number] | null>(null);
  const [chartTracks, setChartTracks] = useState<Track[]>([]);
  const [chartLoading, setChartLoading] = useState(false);
  const [chartError, setChartError] = useState('');
  const [stationError, setStationError] = useState('');
  const [tasteRadioLoading, setTasteRadioLoading] = useState(false);
  const [tasteRadioError, setTasteRadioError] = useState('');
  const [activeMoodId, setActiveMoodId] = useState('all');
  const [flowSheetOpen, setFlowSheetOpen] = useState(false);
  const [flowTunerOpen, setFlowTunerOpen] = useState(false);
  const [flowChipLabel, setFlowChipLabel] = useState('Flow');
  const [moodTracks, setMoodTracks] = useState<Track[]>([]);
  const [moodLoading, setMoodLoading] = useState(false);
  const [artistAvatars, setArtistAvatars] = useState<Record<string, ArtistMatch>>({});
  const [collectionCovers, setCollectionCovers] = useState<Record<string, string>>({});
  const [selectedMix, setSelectedMix] = useState<PlaylistDetailData | null>(null);
  const [selectedAlbumView, setSelectedAlbumView] = useState<PlaylistDetailData | null>(null);
  const [selectedAlbumRef, setSelectedAlbumRef] = useState<OfficialAlbum | null>(null);
  const [topPicksSeed] = useState(() => Date.now());
  const homeFetchAbortRef = useRef<AbortController | null>(null);
  const trendingFetchAbortRef = useRef<AbortController | null>(null);
  const moodCacheRef = useRef<Record<string, Track[]>>({});

  const personalShelves = useMemo(
    () =>
      buildPersonalShelves({
        tracks: Object.values(tracksById),
        flowStats,
        favoriteIds,
        bannedIds,
      }),
    [tracksById, flowStats, favoriteIds, bannedIds]
  );
  const becauseSeed = useMemo(
    () =>
      recentIds
        .map((id) => tracksById[id])
        .find((t): t is Track => Boolean(t && (t.ytVideoId || t.audioUrl?.startsWith('http')))),
    [recentIds, tracksById]
  );
  const isOnline = useOnlineStatus();
  const because = useBecauseYouPlayed({
    seed: becauseSeed,
    userId,
    excludeIds: recentIds.slice(0, 40),
    historyTracks: Object.values(tracksById),
    queueMode: settings.queueMode,
    enabled: isOnline,
  });

  const radioMode = mode === 'radio';
  const [rewindOpen, setRewindOpen] = useState(false);
  const radioSeed = useMemo(
    () => (currentTrackId ? tracksById[currentTrackId] : undefined) ?? becauseSeed ?? undefined,
    [currentTrackId, tracksById, becauseSeed]
  );
  const playList = (list: Track[], start?: Track) => {
    const first = start ?? list[0];
    if (!first) return;
    if ((first.audioUrl?.startsWith('http') || first.ytVideoId) && onPlayOnlineTrack) {
      onPlayOnlineTrack(first, list, 'collection');
    } else {
      onPlayTrack(first.id);
    }
  };
  const shuffleList = (list: Track[]) => {
    if (list.length === 0) return;
    if (onShuffleOnlineTracks) onShuffleOnlineTracks(list);
    else onPlayTrack(list[0].id);
  };
  const freshArtists = useMemo(
    () => [...followedArtists.map((fa) => fa.name), ...favoriteArtists].filter((n, i, a) => a.indexOf(n) === i),
    [followedArtists, favoriteArtists]
  );
  const freshReleases = useFreshReleases(freshArtists, !radioMode && isOnline);
  const [quickPicks, setQuickPicks] = useState<Track[]>([]);
  useEffect(() => {
    if (radioMode || !isOnline) return;
    let cancelled = false;
    void fetchQuickPicks().then((list) => {
      if (!cancelled) setQuickPicks(list);
    });
    return () => {
      cancelled = true;
    };
  }, [radioMode, isOnline]);

  const isLight = settings.theme === 'light';
  const muted = isLight ? 'text-zinc-500' : 'text-zinc-400';
  const cardBg = isLight
    ? 'bg-white/85 border-black/10 hover:bg-white'
    : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]';

  useEffect(() => {
    if (!registerBackHandler) return;
    if (flowSheetOpen) {
      registerBackHandler(() => {
        setFlowSheetOpen(false);
        return true;
      });
    } else if (rewindOpen) {
      registerBackHandler(() => {
        setRewindOpen(false);
        return true;
      });
    } else if (selectedAlbumView) {
      registerBackHandler(() => {
        setSelectedAlbumView(null);
        setSelectedAlbumRef(null);
        return true;
      });
    } else if (selectedMix) {
      registerBackHandler(() => {
        setSelectedMix(null);
        return true;
      });
    } else if (selectedChart) {
      registerBackHandler(() => {
        setSelectedChart(null);
        return true;
      });
    } else if (selectedArtist) {
      registerBackHandler(() => {
        setSelectedArtist(null);
        return true;
      });
    } else {
      registerBackHandler(null);
    }
    return () => registerBackHandler(null);
  }, [flowSheetOpen, rewindOpen, selectedAlbumView, selectedArtist, selectedChart, selectedMix, registerBackHandler]);

  const orderedArtists = useMemo(() => {
    const merged = [
      ...followedArtists.map((fa) => fa.name),
      ...favoriteArtists,
      ...SPOTLIGHT_ARTISTS,
    ];
    const seen = new Set<string>();
    const list: { name: string; followed: boolean; imageUrl: string; id?: string; token?: string }[] = [];
    for (const a of merged) {
      const key = a.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const followedEntry = followedArtists.find((f) => f.name.trim().toLowerCase() === key);
      const fetchedAvatar = artistAvatars[key];
      list.push({
        name: a.trim(),
        followed: Boolean(followedEntry) || isArtistFollowed(followedArtists, a),
        imageUrl: followedEntry?.imageUrl || fetchedAvatar?.imageUrl || '',
        id: followedEntry?.id || fetchedAvatar?.id,
        token: followedEntry?.token || fetchedAvatar?.token,
      });
    }
    return list;
  }, [followedArtists, favoriteArtists, artistAvatars]);

  const tasteRadioArtists = useMemo(() => {
    const scores = new Map<string, { name: string; score: number }>();
    const addArtist = (name: string, score: number) => {
      const clean = extractPrimaryArtistName(name);
      if (!clean || clean === 'Artist') return;
      const key = clean.toLowerCase();
      const existing = scores.get(key);
      scores.set(key, { name: existing?.name ?? clean, score: (existing?.score ?? 0) + score });
    };

    followedArtists.forEach((artist) => addArtist(artist.name, 24));
    favoriteArtists.forEach((artist) => addArtist(artist, 20));
    favoriteIds.forEach((id) => {
      const track = tracksById[id];
      if (track) addArtist(track.artist, 12 + Math.min(12, (flowStats[id]?.plays ?? 0) * 2));
    });
    recentIds.slice(0, 15).forEach((id, index) => {
      const track = tracksById[id];
      if (track) addArtist(track.artist, Math.max(4, 16 - index));
    });
    Object.entries(flowStats)
      .sort(([, left], [, right]) => right.plays - left.plays || right.totalSecondsListened - left.totalSecondsListened)
      .slice(0, 30)
      .forEach(([id, stats]) => {
        const track = tracksById[id];
        if (track) addArtist(track.artist, Math.min(20, stats.plays * 2 + stats.totalSecondsListened / 300));
      });

    return [...scores.values()]
      .sort((left, right) => right.score - left.score)
      .slice(0, 5)
      .map((artist) => artist.name);
  }, [favoriteArtists, favoriteIds, flowStats, followedArtists, recentIds, tracksById]);

  const topMixCards = useMemo(() => {
    const baseArtists = [...tasteRadioArtists, ...SPOTLIGHT_ARTISTS]
      .filter((name, index, list) => list.findIndex((item) => item.toLowerCase() === name.toLowerCase()) === index);
    const offset = topPicksSeed % Math.max(1, baseArtists.length);
    return baseArtists.slice(offset).concat(baseArtists.slice(0, offset)).slice(0, 8).map((artist, index) => {
      const artistTrack = Object.values(tracksById).find(
        (track) =>
          extractPrimaryArtistName(track.artist).toLowerCase() === artist.toLowerCase() &&
          isUsableAvatarUrl(track.coverUrl)
      );
      const avatar = artistAvatars[artist.toLowerCase()]?.imageUrl;
      const peers = getArtistScenePeers(artist, tracksById);
      const featuredArtists = [artist, ...peers].slice(0, 3);
      return {
        id: `top-mix-${artist.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        title: `${artist} Mix`,
        subtitle: featuredArtists.length > 1
          ? `${featuredArtists.join(', ')} and more`
          : `${artist} essentials & similar vibe`,
        artist,
        coverUrl: isUsableAvatarUrl(avatar) ? avatar : artistTrack?.coverUrl || '',
        accent: ['#ff375f', '#7b8cff', '#f59e0b', '#14b8a6', '#ec4899'][index % 5],
      };
    });
  }, [artistAvatars, tasteRadioArtists, topPicksSeed, tracksById]);

  const loadTrendingChart = useCallback(async () => {
    trendingFetchAbortRef.current?.abort();
    const controller = new AbortController();
    trendingFetchAbortRef.current = controller;
    setTrendingLoading(true);
    setTrendingError('');
    try {
      const result = await fetchCurrentChartTracks('india', controller.signal, 12);
      if (controller.signal.aborted) return;
      setTrendingTracks(result.tracks);
      if (result.tracks.length === 0) setTrendingError('No playable India chart tracks are available right now.');
    } catch {
      if (!controller.signal.aborted) {
        setTrendingError('Could not load current India chart tracks. Check your connection and retry.');
      }
    } finally {
      if (!controller.signal.aborted) setTrendingLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTrendingChart();
    return () => trendingFetchAbortRef.current?.abort();
  }, [loadTrendingChart]);

  // Load real artist profile pictures (PFPs) cleanly for Top Artists & Followed Artists
  useEffect(() => {
    const controller = new AbortController();
    const names = Array.from(
      new Set([
        ...followedArtists.map((f) => f.name),
        ...favoriteArtists,
        ...tasteRadioArtists,
        ...SPOTLIGHT_ARTISTS,
        ...VIBE_STATIONS.flatMap((station) => station.artists),
      ])
    );
    void fetchArtistAvatarsBatch(names, controller.signal).then((map) => {
      if (controller.signal.aborted) return;
      setArtistAvatars((prev) => ({ ...prev, ...map }));
    });
    const collectionQueries = [
      ...VIBE_STATIONS.map((s) => ({ key: s.label.toLowerCase(), query: s.query })),
      ...FEATURED_CHARTS.map((c) => ({ key: c.title.toLowerCase(), query: c.query })),
    ];
    void Promise.all(
      collectionQueries.map(async ({ key, query }) => {
        const url = await fetchCollectionCoverArt(query, controller.signal).catch(() => '');
        return { key, url };
      })
    ).then((entries) => {
      if (controller.signal.aborted) return;
      const next: Record<string, string> = {};
      for (const { key, url } of entries) {
        if (url) next[key] = url;
      }
      if (Object.keys(next).length > 0) {
        setCollectionCovers((prev) => ({ ...prev, ...next }));
      }
    });
    return () => {
      controller.abort();
    };
  }, [followedArtists.length, favoriteArtists.join('|'), tasteRadioArtists.join('|')]);

  const handleLoadStation = async (query: string, label?: string, artists: string[] = []) => {
    homeFetchAbortRef.current?.abort();
    const controller = new AbortController();
    homeFetchAbortRef.current = controller;
    const stationName = label || 'this station';
    setStationRetry({ query, label, artists });
    setStationLoadingLabel(stationName);
    setStationError('');
    try {
      const tracksFast = artists.length > 0
        ? await fetchArtistStationMix(artists, controller.signal)
        : await fetchStationMixFast(query, controller.signal);
      if (controller.signal.aborted) return;
      if (tracksFast.length > 0) {
        setActiveMixTracks(tracksFast);
        if (onShuffleOnlineTracks) {
          onShuffleOnlineTracks(tracksFast);
          onNotify?.(`Playing ${stationName} mix`);
        } else {
          setStationError('Playback is unavailable right now. Try again.');
        }
      } else {
        setStationError(`No playable tracks were found for ${stationName}. Try again.`);
      }
    } catch {
      if (!controller.signal.aborted) {
        setStationError(`Could not load ${stationName}. Check your connection and try again.`);
      }
    } finally {
      if (!controller.signal.aborted) setStationLoadingLabel('');
    }
  };

  const handleStartTasteRadio = async () => {
    if (tasteRadioArtists.length === 0) {
      setTasteRadioError('Like a few songs, follow an artist, or pick favorite artists to build your radio.');
      return;
    }

    homeFetchAbortRef.current?.abort();
    const controller = new AbortController();
    homeFetchAbortRef.current = controller;
    setTasteRadioLoading(true);
    setTasteRadioError('');
    try {
      const mix = await fetchArtistStationMix(tasteRadioArtists, controller.signal, 40);
      if (controller.signal.aborted) return;
      if (mix.length === 0) {
        setTasteRadioError('No playable tracks were found for your listening interests. Try again later.');
        return;
      }
      setActiveMixTracks(mix);
      if (!onShuffleOnlineTracks) {
        setTasteRadioError('Playback is unavailable right now. Try again.');
        return;
      }
      onShuffleOnlineTracks(mix);
      onNotify?.(`Your radio is playing from ${tasteRadioArtists.join(', ')}`);
    } catch {
      if (!controller.signal.aborted) {
        setTasteRadioError('Could not build your radio. Check your connection and retry.');
      }
    } finally {
      if (!controller.signal.aborted) setTasteRadioLoading(false);
    }
  };

  const handleOpenMix = async (
    id: string,
    title: string,
    subtitle: string,
    coverUrl: string,
    accent: string,
    query: string,
    artists: string[] = []
  ) => {
    homeFetchAbortRef.current?.abort();
    const controller = new AbortController();
    homeFetchAbortRef.current = controller;
    setSelectedMix({
      id,
      title,
      subtitle,
      coverUrl,
      accent,
      tracks: [],
      loading: true,
    });
    try {
      const mix = artists.length > 0
        ? await fetchArtistStationMix(artists, controller.signal, 40)
        : await fetchStationMixFast(query, controller.signal);
      if (controller.signal.aborted) return;
      setSelectedMix({
        id,
        title,
        subtitle,
        coverUrl: coverUrl || mix[0]?.coverUrl || '',
        accent,
        tracks: mix,
        loading: false,
        error: mix.length === 0 ? 'No playable songs were found for this mix.' : undefined,
      });
    } catch {
      if (!controller.signal.aborted) {
        setSelectedMix({
          id,
          title,
          subtitle,
          coverUrl,
          accent,
          tracks: [],
          loading: false,
          error: 'Could not load this mix. Check your connection and retry.',
        });
      }
    }
  };

  const handleOpenChart = async (chart: (typeof FEATURED_CHARTS)[number]) => {
    homeFetchAbortRef.current?.abort();
    setStationLoadingLabel('');
    const controller = new AbortController();
    homeFetchAbortRef.current = controller;
    setSelectedChart(chart);
    setChartTracks([]);
    setChartError('');
    setChartLoading(true);
    try {
      let tracks: Track[];
      if (chart.chartSource) {
        const result = await fetchCurrentChartTracks(chart.chartSource, controller.signal);
        if (controller.signal.aborted) return;
        tracks = result.tracks;
      } else {
        const currentChartQuery = `${chart.query} ${new Date().getFullYear()}`;
        const primary = await fetchStationMixFast(currentChartQuery, controller.signal);
        if (controller.signal.aborted) return;
        tracks = primary;
        if (tracks.length < 12) {
          const extra = await searchOnlineCatalogPage(currentChartQuery, 1, controller.signal);
          if (controller.signal.aborted) return;
          const seen = new Set(tracks.map((track) => track.id));
          tracks = [...tracks, ...extra.tracks.filter((track) => !seen.has(track.id))];
        }
      }
      if (tracks.length === 0) {
        setChartError('No playable chart tracks are available right now. Check your connection and retry.');
      } else {
        setChartTracks(tracks);
      }
    } catch {
      if (!controller.signal.aborted) {
        setChartError('Could not load the latest catalog tracks. Check your connection and retry.');
      }
    } finally {
      if (!controller.signal.aborted) setChartLoading(false);
    }
  };

  const handleSelectMood = async (mood: (typeof MOOD_CHIPS)[number]) => {
    setActiveMoodId(mood.id);
    if (mood.id === 'all') {
      homeFetchAbortRef.current?.abort();
      setMoodLoading(false);
      setMoodTracks([]);
      setStationError('');
      return;
    }

    const cached = moodCacheRef.current[mood.id];
    if (cached && cached.length > 0) {
      setMoodTracks(cached);
      setActiveMixTracks(cached);
      setMoodLoading(false);
      setStationError('');
      return;
    }

    homeFetchAbortRef.current?.abort();
    const controller = new AbortController();
    homeFetchAbortRef.current = controller;
    setMoodLoading(true);
    setMoodTracks([]);
    setStationRetry({ query: mood.query, label: mood.label, artists: mood.artists });
    setStationError('');
    try {
      const tracksFast = mood.artists?.length
        ? await fetchArtistStationMix(mood.artists, controller.signal, 28)
        : await fetchStationMixFast(mood.query, controller.signal);
      if (controller.signal.aborted) return;
      if (tracksFast.length > 0) {
        moodCacheRef.current[mood.id] = tracksFast;
        setMoodTracks(tracksFast);
        setActiveMixTracks(tracksFast);
      } else {
        setStationError(`No playable tracks were found for ${mood.label}.`);
      }
    } catch {
      if (!controller.signal.aborted) {
        setStationError(`Could not load ${mood.label}. Check your connection and try again.`);
      }
    } finally {
      if (!controller.signal.aborted) setMoodLoading(false);
    }
  };

  const handleOpenAlbum = async (album: OfficialAlbum) => {
    homeFetchAbortRef.current?.abort();
    const controller = new AbortController();
    homeFetchAbortRef.current = controller;
    setSelectedAlbumRef(album);
    setSelectedAlbumView({
      id: album.id,
      title: album.title,
      subtitle: `${album.artist}${album.releaseDate ? ` · ${album.releaseDate.slice(0, 4)}` : ''}`,
      coverUrl: album.artworkUrl,
      accent: '#ec4899',
      kind: 'album',
      officialTrackCount: album.trackCount,
      tracks: [],
      loading: true,
    });
    try {
      const tracks = await fetchOfficialAlbumTracks(album, controller.signal);
      if (controller.signal.aborted) return;
      setSelectedAlbumView({
        id: album.id,
        title: album.title,
        subtitle: `${album.artist}${album.releaseDate ? ` · ${album.releaseDate.slice(0, 4)}` : ''}`,
        coverUrl: album.artworkUrl || tracks[0]?.coverUrl || '',
        accent: '#ec4899',
        kind: 'album',
        officialTrackCount: album.trackCount,
        tracks,
        error: tracks.length === 0 ? 'The official album tracklist is unavailable right now.' : undefined,
      });
    } catch {
      if (!controller.signal.aborted) {
        setSelectedAlbumView((current) =>
          current ? { ...current, loading: false, error: 'Could not load this album. Check your connection and retry.' } : current
        );
      }
    }
  };

  const handleOpenSpotlightArtist = async (artistName: string, hintArtist?: ArtistMatch) => {
    homeFetchAbortRef.current?.abort();
    setStationLoadingLabel('');
    const controller = new AbortController();
    homeFetchAbortRef.current = controller;
    setArtistLoading(true);
    setArtistError('');
    setArtistMoreError('');
    setSelectedArtist(
      hintArtist || {
        id: `spot-${artistName}`,
        name: artistName,
        imageUrl: '',
      }
    );
    setArtistTracks([]);
    setArtistHasMore(false);
    setArtistNextPage(0);
    try {
      const res = await searchOnlineCatalogPage(artistName, 1, controller.signal);
      if (controller.signal.aborted) return;
      const matched = hintArtist?.token ? hintArtist : res.artists[0];
      if (matched) {
        setSelectedArtist((prev) => ({
          ...(prev || matched),
          ...matched,
          imageUrl: matched.imageUrl || prev?.imageUrl || '',
        }));
        const batch = await fetchArtistDiscographyBatch(
          matched.id,
          matched.name,
          0,
          8,
          matched.token,
          controller.signal
        );
        if (controller.signal.aborted) return;
        setArtistTracks(batch.tracks.length > 0 ? batch.tracks : res.tracks);
        setArtistHasMore(batch.hasMore);
        setArtistNextPage(batch.nextPage);
      } else {
        setArtistTracks(res.tracks);
        setArtistHasMore(res.hasMore);
        setArtistNextPage(res.nextPage);
      }
      if (!res.artists[0] && res.tracks.length === 0) {
        setArtistError(`No songs found for ${artistName}. Try searching for the artist in Search.`);
      }
    } catch {
      if (!controller.signal.aborted) {
        setArtistError(`Could not load ${artistName}'s music. Check your connection and try again.`);
      }
    } finally {
      if (!controller.signal.aborted) setArtistLoading(false);
    }
  };

  const handleLoadMoreArtistTracks = async () => {
    if (!selectedArtist || artistMoreLoading || !artistHasMore) return;
    homeFetchAbortRef.current?.abort();
    const controller = new AbortController();
    homeFetchAbortRef.current = controller;
    setArtistMoreLoading(true);
    setArtistMoreError('');
    try {
      const batch = await fetchArtistDiscographyBatch(
        selectedArtist.id,
        selectedArtist.name,
        artistNextPage,
        8,
        selectedArtist.token,
        controller.signal
      );
      if (controller.signal.aborted) return;
      setArtistTracks((current) => {
        const ids = new Set(current.map((track) => track.id));
        return [...current, ...batch.tracks.filter((track) => !ids.has(track.id))];
      });
      setArtistHasMore(batch.hasMore);
      setArtistNextPage(batch.nextPage);
    } catch {
      if (!controller.signal.aborted) {
        setArtistMoreError(`Could not load more tracks for ${selectedArtist.name}. Try again.`);
      }
    } finally {
      if (!controller.signal.aborted) setArtistMoreLoading(false);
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

  const handleRetryStation = () => {
    if (stationRetry) {
      void handleLoadStation(stationRetry.query, stationRetry.label, stationRetry.artists);
    }
  };

  if (selectedAlbumView) {
    return (
      <PlaylistDetailView
        data={selectedAlbumView}
        currentTrackId={currentTrackId}
        isLight={isLight}
        onPlayTrack={(track, tracks) => onPlayOnlineTrack?.(track, tracks, 'collection')}
        onShuffle={(tracks) => onShuffleOnlineTracks?.(tracks)}
        onAddToQueue={onAddOnlineTrackToQueue}
        onOpenTrackMenu={onOpenTrackMenu}
        onRetry={selectedAlbumRef ? () => void handleOpenAlbum(selectedAlbumRef) : undefined}
      />
    );
  }

  if (selectedMix) {
    return (
      <PlaylistDetailView
        data={selectedMix}
        currentTrackId={currentTrackId}
        isLight={isLight}
        onPlayTrack={(track, tracks) => onPlayOnlineTrack?.(track, tracks, 'collection')}
        onShuffle={(tracks) => onShuffleOnlineTracks?.(tracks)}
        onAddToQueue={onAddOnlineTrackToQueue}
        onOpenTrackMenu={onOpenTrackMenu}
      />
    );
  }

  if (selectedChart) {
    const chartHeroCover =
      chartTracks[0]?.coverUrl ||
      collectionCovers[selectedChart.title.toLowerCase()] ||
      (selectedChart.chartSource === 'india' ? trendingTracks[0]?.coverUrl : '') ||
      '';
    return (
      <div className="space-y-4 srn-fade-in">
        <header className="space-y-3">
          <div className={`relative overflow-hidden rounded-2xl shadow-2xl border border-white/10 p-4 sm:p-5 bg-gradient-to-br ${selectedChart.gradient}`}>
            {chartHeroCover && (
              <img
                src={chartHeroCover}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="absolute inset-0 h-full w-full object-cover blur-2xl scale-110 opacity-45 pointer-events-none"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/55 to-black/25 pointer-events-none" />
            <div className="relative z-10 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="flex flex-col sm:flex-row sm:items-end gap-4 min-w-0 flex-1">
                {chartHeroCover && (
                  <div className="w-36 h-36 sm:w-40 sm:h-40 shrink-0 mx-auto sm:mx-0 overflow-hidden rounded-xl shadow-2xl border border-white/15 bg-zinc-900">
                    <img
                      src={chartHeroCover}
                      alt={selectedChart.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover object-center"
                    />
                  </div>
                )}
                <div className="min-w-0 text-center sm:text-left">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--ink-primary)] mb-1">
                    {selectedChart.tag}
                  </p>
                  <h1 className="text-xl sm:text-3xl font-black text-white leading-tight truncate">
                    {selectedChart.title}
                  </h1>
                </div>
              </div>
              {chartTracks.length > 0 && onShuffleOnlineTracks && (
                <button
                  onClick={() => onShuffleOnlineTracks(chartTracks)}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold shadow-lg transition active:scale-95 mx-auto sm:mx-0"
                  style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
                >
                  <Shuffle className="h-3.5 w-3.5" />
                  Play chart
                </button>
              )}
            </div>
          </div>
        </header>
        {chartLoading ? (
          <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm opacity-75">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--ink-primary)]" />
            Loading chart tracks...
          </div>
        ) : chartError ? (
          <div role="alert" className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.04] p-6 text-center">
            <p className="text-sm">{chartError}</p>
            <button
              onClick={() => void handleOpenChart(selectedChart)}
              className="rounded-full bg-white/10 px-4 py-2 text-xs font-bold hover:bg-white/15"
            >
              Retry
            </button>
          </div>
        ) : (
          <div className="space-y-1">
            {chartTracks.map((track, index) => (
              <button
                key={`${track.id}-${index}`}
                onClick={() => onPlayOnlineTrack?.(track, chartTracks, 'collection')}
                className="flex w-full items-center gap-2.5 rounded-xl p-1.5 pr-2.5 text-left transition hover:bg-white/[0.07]"
              >
                <span className={`w-5 shrink-0 text-center text-[11px] tabular-nums ${muted}`}>{index + 1}</span>
                <img
                  src={track.coverUrl}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="h-11 w-11 shrink-0 rounded-lg object-cover"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-bold">{track.title}</span>
                  <span className={`block truncate text-[11px] ${muted}`}>{track.artist}</span>
                </span>
                <Play className="h-3.5 w-3.5 shrink-0 fill-current opacity-75" />
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (selectedArtist) {
    return (
      <div className="space-y-5 srn-fade-in">
        <div className="flex flex-wrap items-center justify-between gap-3">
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

        <div className={`rounded-3xl border p-5 flex flex-wrap items-center justify-between gap-4 ${cardBg}`}>
          <div className="flex items-center gap-4 min-w-0">
            <ArtistAvatar
              src={selectedArtist.imageUrl}
              name={selectedArtist.name}
              className="w-16 h-16 sm:w-20 sm:h-20 rounded-full shadow-lg ring-2 ring-white/20 shrink-0"
              textClassName="text-xl sm:text-2xl"
            />
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-widest text-[var(--ink-primary)]">
                Artist Profile
              </div>
              <h2 className="text-2xl font-black tracking-tight truncate">{selectedArtist.name}</h2>
              <p className={`text-xs ${muted}`}>{artistTracks.length} playable tracks</p>
            </div>
          </div>

          {onToggleFollowArtist && (
            <button
              onClick={() => onToggleFollowArtist(selectedArtist)}
              className={`shrink-0 inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-extrabold transition active:scale-95 ${
                isArtistFollowed(followedArtists, selectedArtist.name)
                  ? 'bg-white text-black shadow-md'
                  : 'border border-white/25 bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              {isArtistFollowed(followedArtists, selectedArtist.name) ? (
                <>
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Following</span>
                </>
              ) : (
                <>
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Follow</span>
                </>
              )}
            </button>
          )}
        </div>

        <ArtistProfilePanel
          artist={selectedArtist}
          localPlays={countLocalArtistPlays(selectedArtist.name, flowStats, tracksById)}
          tracksHint={artistTracks}
          isLight={isLight}
          onSelectArtist={(sim) => void handleOpenSpotlightArtist(sim.name, sim)}
          onSelectAlbum={(album) => void handleOpenAlbum(album)}
        />

        {artistLoading ? (
          <div className="flex items-center justify-center py-12 gap-2 text-sm opacity-75">
            <Loader2 className="w-5 h-5 animate-spin text-[var(--ink-primary)]" />
            Loading {selectedArtist.name} hits...
          </div>
        ) : artistError ? (
          <div role="alert" className="rounded-2xl border border-white/10 bg-white/[0.04] p-6 text-center text-sm">
            {artistError}
          </div>
        ) : artistTracks.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-6 text-center text-sm">
            No playable tracks were found for this artist.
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
                    onClick={() => onPlayOnlineTrack?.(track, artistTracks, 'artist')}
                    className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 shadow"
                  >
                    <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" />
                  </button>
                  <button
                    onClick={() => onPlayOnlineTrack?.(track, artistTracks, 'artist')}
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
                        <MoreHorizontal className="w-4 h-4" />
                      </button>
                    ) : (
                      <>
                        {onDownloadTrack && (track.audioUrl || track.ytVideoId || !track.isBuiltIn) && (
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
        {artistHasMore && (
          <div className="flex justify-center">
            <button
              onClick={() => void handleLoadMoreArtistTracks()}
              disabled={artistMoreLoading}
              className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.08] px-4 py-2 text-xs font-bold transition hover:bg-white/[0.14] disabled:opacity-50"
            >
              {artistMoreLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {artistMoreLoading ? 'Loading more tracks…' : 'Load more tracks'}
            </button>
          </div>
        )}
        {artistMoreError && (
          <p role="alert" className="text-center text-xs text-rose-300">{artistMoreError}</p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 srn-fade-in -mt-1">
      {radioMode && (
        <section className="space-y-4">
          <div
            className="relative overflow-hidden rounded-3xl p-5 text-white shadow-xl"
            style={{ background: 'linear-gradient(135deg, #7c3aed 0%, #db2777 55%, #f97316 100%)' }}
          >
            <div className="absolute -right-8 -top-8 h-36 w-36 rounded-full bg-white/10 blur-2xl" />
            <div className="relative z-10 space-y-3">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-black/25 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider">
                <Radio className="h-3 w-3" />
                Radio
              </div>
              <h2 className="text-2xl font-black leading-tight">
                {radioSeed ? `More like ${radioSeed.title}` : 'Pick a station and just listen'}
              </h2>
              <p className="text-xs text-white/80">
                {radioSeed
                  ? `Starts with ${radioSeed.artist} and follows the vibe from there.`
                  : 'Stations follow a mood or an artist and keep going.'}
              </p>
              <div className="flex flex-wrap gap-2">
                {radioSeed && onStartRadio && (
                  <button
                    onClick={() => onStartRadio(radioSeed)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-black text-zinc-900 active:scale-95"
                  >
                    <Play className="h-3.5 w-3.5 fill-zinc-900" />
                    Start radio
                  </button>
                )}
                <button
                  onClick={onStartFlow}
                  className="inline-flex items-center gap-1.5 rounded-full bg-black/30 px-4 py-2 text-xs font-black active:scale-95"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  FLOW
                </button>
              </div>
            </div>
          </div>

          {orderedArtists.filter((a) => a.followed).length + favoriteArtists.length > 0 && (
            <div className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold tracking-tight">Your artist stations</h2>
              <div className="flex snap-x gap-3.5 overflow-x-auto pb-2">
                {orderedArtists
                  .filter((a) => a.followed || favoriteArtists.some((f) => f.trim().toLowerCase() === a.name.toLowerCase()))
                  .slice(0, 10)
                  .map((a) => (
                    <button
                      key={`station-${a.name}`}
                      onClick={() =>
                        void handleOpenMix(
                          `artist-radio-${a.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
                          `${a.name} Radio`,
                          `Songs and artists like ${a.name}`,
                          a.imageUrl,
                          '#ff375f',
                          a.name,
                          [a.name]
                        )
                      }
                      className="snap-start shrink-0 w-24 text-center active:scale-95 transition"
                    >
                      <div className="relative mx-auto h-24 w-24 overflow-hidden rounded-full ring-2 ring-white/15">
                        <ArtistAvatar src={a.imageUrl} name={a.name} className="h-full w-full" />
                        <span className="absolute bottom-1 right-1 grid h-6 w-6 place-items-center rounded-full bg-black/70">
                          <Radio className="h-3 w-3" />
                        </span>
                      </div>
                      <div className="mt-1.5 truncate text-[12px] font-bold">{a.name}</div>
                      <div className={`text-[10px] ${muted}`}>Radio</div>
                    </button>
                  ))}
              </div>
            </div>
          )}
        </section>
      )}

      {!radioMode && (
        <>
      {/* Offline: downloaded songs lead the page when there is no connection */}
      {!isOnline && (
        <div className="rounded-2xl border border-amber-400/30 bg-amber-400/10 px-3.5 py-2.5 text-xs font-semibold text-amber-200">
          You are offline. Downloaded songs below still play.
        </div>
      )}
      {!isOnline && (
        <SongShelf
          title="Downloaded"
          subtitle="Plays without internet"
          tracks={offlineTracks}
          currentTrackId={currentTrackId}
          mutedClass={muted}
          onPlayList={playList}
          onShuffleList={shuffleList}
        />
      )}

      {/* Top Picks for You (Apple Music Featured Tall Cards: Replay, FLOW, Personal Mixes) */}
      <section className="space-y-3" aria-label="Top Picks for You">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setRewindOpen(true)}
            className="flex w-full items-center justify-between text-left group"
          >
            <h2 className="inline-flex items-center gap-2 text-[19px] sm:text-[21px] font-black tracking-tight">
              <Sparkles className="w-4 h-4 text-white/90 shrink-0" />
              <span>Top Picks for You</span>
            </h2>
            <ChevronRight className={`w-4 h-4 transition-transform group-hover:translate-x-0.5 ${muted}`} />
          </button>
        </div>

        <div className="flex gap-3.5 overflow-x-auto pb-1.5 snap-x">
          {/* Replay Card -> 1:1 Square visual + below-card title & subtitle */}
          <button
            type="button"
            onClick={() => setRewindOpen(true)}
            className="snap-start shrink-0 w-[164px] sm:w-[186px] text-left srn-card-interactive group"
          >
            <div
              className="relative w-[164px] h-[164px] sm:w-[186px] sm:h-[186px] rounded-[14px] overflow-hidden shadow-xl border border-white/10"
              style={{
                background: 'linear-gradient(145deg, #ff512f 0%, #ff9900 48%, #d946ef 100%)',
              }}
            >
              <div
                className="absolute -right-6 -top-6 w-28 h-28 rounded-full blur-xl opacity-45 pointer-events-none"
                style={{ background: 'radial-gradient(circle, #fef08a 0%, transparent 70%)' }}
              />
              <div className="relative h-full flex flex-col justify-between p-3.5">
                <div className="flex justify-end">
                  <Music className="w-5 h-5 text-white drop-shadow group-hover:rotate-12 transition-transform" />
                </div>
                <div className="space-y-0.5">
                  <div className="text-[18px] font-black text-white leading-tight drop-shadow-sm">
                    Replay
                  </div>
                  <div className="text-[12px] leading-snug text-white/90 font-medium line-clamp-3">
                    Your top songs, artists, albums and genres
                  </div>
                </div>
              </div>
            </div>
            <div className="mt-2 text-[14px] font-bold truncate">Replay</div>
            <div className={`text-[12px] truncate ${muted}`}>
              Your top songs, artists, albums and genres
            </div>
          </button>

          {/* FLOW Card -> 1:1 Square iridescent silver visual + below-card title & subtitle */}
          <button
            type="button"
            onClick={() => (onUpdateFlowTuner ? setFlowSheetOpen(true) : onStartFlow())}
            className="snap-start shrink-0 w-[164px] sm:w-[186px] text-left srn-card-interactive group"
          >
            <div
              className="relative w-[164px] h-[164px] sm:w-[186px] sm:h-[186px] rounded-[14px] overflow-hidden shadow-xl border border-white/15"
              style={{
                background:
                  'linear-gradient(125deg, #d8d4d0 0%, #f5e6e0 22%, #e0c3fc 38%, #fde2b8 54%, #a8edea 68%, #e9d5ff 84%, #d6d3d1 100%)',
              }}
            >
              <div
                className="absolute inset-0 opacity-65 pointer-events-none"
                style={{
                  background:
                    'linear-gradient(115deg, transparent 22%, rgba(255,255,255,0.65) 45%, transparent 68%)',
                }}
              />
              <div className="relative h-full w-full flex items-center justify-center">
                <Music className="absolute w-20 h-20 text-white/55 drop-shadow-md -rotate-6 group-hover:scale-105 transition-transform" />
                <span className="relative z-10 text-[25px] sm:text-[28px] font-black tracking-tight text-zinc-950">
                  FLOW
                </span>
              </div>
            </div>
            <div className="mt-2 text-[14px] font-bold truncate">Flow</div>
            <div className={`text-[12px] truncate ${muted}`}>Your personal soundtrack</div>
          </button>

          {/* Personal Artist Mix Cards -> matching 1:1 Square + below-card title & subtitle */}
          {topMixCards.slice(0, 6).map((mix) => {
            const trendingArt = trendingTracks.find((t) =>
              t.artist.toLowerCase().includes(mix.artist.toLowerCase())
            )?.coverUrl;
            const fallbackCover =
              (isUsableAvatarUrl(mix.coverUrl) ? mix.coverUrl : '') ||
              (isUsableAvatarUrl(trendingArt) ? trendingArt : '') ||
              '';
            return (
              <button
                key={`pick-${mix.id}`}
                type="button"
                onClick={() =>
                  void handleOpenMix(
                    mix.id,
                    mix.title,
                    mix.subtitle,
                    fallbackCover,
                    mix.accent,
                    `${mix.artist} Mix`,
                    [mix.artist]
                  )
                }
                className="snap-start shrink-0 w-[164px] sm:w-[186px] text-left srn-card-interactive group"
              >
                <div className="relative w-[164px] h-[164px] sm:w-[186px] sm:h-[186px] rounded-[14px] overflow-hidden shadow-xl border border-white/10 bg-zinc-900">
                  <ArtistAvatar
                    src={fallbackCover}
                    name={mix.artist}
                    className="h-full w-full"
                    imgClassName="transition-transform duration-500 group-hover:scale-105"
                    textClassName="text-4xl opacity-80"
                  />
                </div>
                <div className="mt-2 text-[14px] font-bold truncate">{mix.title}</div>
                <div className={`text-[12px] truncate ${muted}`}>{mix.subtitle}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Recents — Apple Music Stacked Rows right under Top Picks */}
      <section className="space-y-2.5" aria-label="Recents">
        <div className="flex items-center justify-between">
          <div className="inline-flex items-center gap-1">
            <h2 className="text-[19px] sm:text-[21px] font-black tracking-tight">
              {recentTracks.length > 0 ? 'Recents' : 'Trending Hits'}
            </h2>
          </div>
          <div className="flex items-center gap-1">
            {recentTracks.length > 0 && (
              <button
                onClick={() => setHistoryOpen(true)}
                className="rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-[var(--ink-primary)] hover:bg-white/10"
              >
                History
              </button>
            )}
            <button
              onClick={() => setRecentsGridMode((v) => !v)}
              className="p-2 rounded-xl hover:bg-white/10 opacity-75 hover:opacity-100 transition"
              title="Toggle layout"
              aria-label="Toggle layout"
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
          </div>
        </div>

        {recentsGridMode ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {displayRecentPool.slice(0, 8).map((t) => {
              const isCurrent = t.id === currentTrackId;
              return (
                <button
                  key={t.id}
                  onClick={() =>
                    (t.audioUrl?.startsWith('http') || Boolean(t.ytVideoId)) && onPlayOnlineTrack
                      ? onPlayOnlineTrack(t, displayRecentPool, 'search')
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
          <div className="flex gap-4 overflow-x-auto pb-1 snap-x">
            {recentColumns.map((col, colIdx) => (
              <div
                key={colIdx}
                className={`snap-start shrink-0 w-[86vw] sm:w-[340px] divide-y ${
                  isLight ? 'divide-black/[0.07]' : 'divide-white/[0.08]'
                }`}
              >
                {col.map((t) => {
                  const isCurrent = t.id === currentTrackId;
                  const isLiked = favoriteIds.includes(t.id);
                  return (
                    <div
                      key={t.id}
                      className="flex items-center justify-between gap-3 py-2 group"
                    >
                      <button
                        onClick={() =>
                          (t.audioUrl?.startsWith('http') || Boolean(t.ytVideoId)) && onPlayOnlineTrack
                            ? onPlayOnlineTrack(t, displayRecentPool, 'search')
                            : onPlayTrack(t.id)
                        }
                        className="flex items-center gap-3 min-w-0 flex-1 text-left active:scale-[0.98] transition-transform"
                      >
                        <div className="relative w-12 h-12 rounded-[10px] overflow-hidden shrink-0 shadow bg-white/10">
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
                          <div className={`text-[12px] truncate ${muted}`}>{t.artist}</div>
                        </div>
                      </button>
                      <button
                        onClick={() => {
                          if (onOpenTrackMenu) {
                            onOpenTrackMenu(t);
                          } else if ((t.audioUrl?.startsWith('http') || Boolean(t.ytVideoId)) && onAddOnlineTrackToQueue) {
                            onAddOnlineTrackToQueue(t);
                          } else if (isLiked) {
                            onAddToQueue(t.id);
                          } else {
                            onToggleLike(t.id);
                          }
                        }}
                        className="p-2 rounded-full opacity-60 hover:opacity-100 hover:bg-white/10 transition shrink-0"
                        title="Add to Playlist & Options"
                        aria-label={`Options for ${t.title}`}
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </section>

      {flowSheetOpen && createPortal(
        <div
          className={`fixed inset-0 z-[70] overflow-y-auto overflow-x-hidden srn-slide-up ${
            isLight ? 'bg-zinc-50 text-zinc-900' : 'bg-[#0a0a0d] text-white'
          }`}
          role="dialog"
          aria-label="Flow"
        >
          <div className="relative mx-auto w-full max-w-xl px-4 pb-32 pt-[max(1rem,env(safe-area-inset-top))]">
            <div className="flex items-center justify-between">
              <button
                onClick={() => setFlowSheetOpen(false)}
                aria-label="Close Flow"
                className={`flex h-10 w-10 items-center justify-center rounded-full ${
                  isLight ? 'bg-black/[0.06]' : 'bg-white/10'
                } active:scale-95 transition`}
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <span className={`text-[11px] font-bold uppercase tracking-widest ${muted}`}>
                Endless Mix
              </span>
              <span className="w-10" />
            </div>

            <div className="mt-6 space-y-1">
              <h1 className="flex items-center gap-2.5 text-4xl font-black tracking-tight">
                <span>Flow</span>
                <InfinityIcon className="h-7 w-7 text-white/70" />
              </h1>
              <p className={`text-sm font-medium ${muted}`}>Your personal soundtrack</p>
              <div className={`text-xs ${muted}`}>
                Mode · {settings.flowTuner.mood === 'energy' ? 'Workout' : settings.flowTuner.mood === 'discovery' ? 'Discover' : settings.flowTuner.mood.charAt(0).toUpperCase() + settings.flowTuner.mood.slice(1)}
              </div>
            </div>

            <div className="mt-5 flex items-center gap-3">
              <button
                onClick={() => {
                  setFlowSheetOpen(false);
                  onStartFlow();
                }}
                className={`inline-flex flex-1 items-center justify-center gap-2 rounded-full py-3 text-sm font-extrabold shadow-lg active:scale-[0.98] transition ${
                  isLight ? 'bg-zinc-900 text-white' : 'bg-white text-black'
                }`}
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Play</span>
              </button>

              <button
                onClick={() => {
                  setFlowSheetOpen(false);
                  onStartFlow();
                }}
                aria-label="Shuffle Flow"
                className={`grid h-11 w-11 shrink-0 place-items-center rounded-full active:scale-95 transition ${
                  isLight ? 'bg-black/[0.06]' : 'bg-white/12'
                }`}
              >
                <Shuffle className="h-4 w-4" />
              </button>

              <button
                onClick={() =>
                  onNotify?.(`${favoriteIds.length} liked songs help tune your Flow`)
                }
                aria-label="Liked songs shaping Flow"
                className={`grid h-11 w-11 shrink-0 place-items-center rounded-full active:scale-95 transition ${
                  isLight ? 'bg-black/[0.06]' : 'bg-white/12'
                }`}
              >
                <Heart
                  className={`h-4 w-4 ${
                    favoriteIds.length > 0 ? 'fill-[var(--ink-primary)] text-[var(--ink-primary)]' : ''
                  }`}
                />
              </button>

              {onUpdateFlowTuner && (
                <button
                  onClick={() => setFlowTunerOpen((v) => !v)}
                  aria-label="Tune Flow discovery level"
                  className={`grid h-11 w-11 shrink-0 place-items-center rounded-full active:scale-95 transition ${
                    flowTunerOpen
                      ? 'bg-[var(--ink-primary)] text-[var(--ink-on-primary)]'
                      : isLight
                      ? 'bg-black/[0.06]'
                      : 'bg-white/12'
                  }`}
                >
                  <SlidersHorizontal className="h-4 w-4" />
                </button>
              )}
            </div>

            {/* Flow Mood Chips (Flow, Love, Workout, Chill, Sad, Focus, Party) */}
            <div className="mt-5 flex gap-2 overflow-x-auto pb-1">
              {(
                [
                  { id: 'Flow', mood: 'flow' },
                  { id: 'Love', mood: 'chill' },
                  { id: 'Workout', mood: 'energy' },
                  { id: 'Chill', mood: 'chill' },
                  { id: 'Sad', mood: 'focus' },
                  { id: 'Focus', mood: 'focus' },
                  { id: 'Party', mood: 'discovery' },
                ] as const
              ).map(({ id, mood }) => {
                const active = flowChipLabel === id;
                return (
                  <button
                    key={id}
                    onClick={() => {
                      setFlowChipLabel(id);
                      onUpdateFlowTuner?.({ mood });
                    }}
                    className={`shrink-0 rounded-full px-4 py-2 text-xs font-bold transition active:scale-95 ${
                      active
                        ? isLight
                          ? 'bg-zinc-900 text-white shadow'
                          : 'bg-white text-black shadow'
                        : isLight
                        ? 'bg-black/[0.06] text-zinc-700'
                        : 'bg-white/[0.09] text-white/85 hover:bg-white/15'
                    }`}
                  >
                    {id}
                  </button>
                );
              })}
            </div>

            {flowTunerOpen && onUpdateFlowTuner && (
              <div className={`mt-4 rounded-2xl p-4 space-y-2 ${isLight ? 'bg-black/[0.04]' : 'bg-white/[0.06] border border-white/10'}`}>
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>Familiar vs Discovery</span>
                  <span className="font-mono text-[var(--ink-primary)]">
                    {settings.flowTuner.discoveryLevel}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={settings.flowTuner.discoveryLevel}
                  onChange={(e) =>
                    onUpdateFlowTuner({ discoveryLevel: Number(e.target.value) })
                  }
                  className="srn-slider w-full"
                />
              </div>
            )}

            <div
              className={`mt-5 rounded-3xl p-6 text-center space-y-3 ${
                isLight ? 'bg-black/[0.04]' : 'bg-white/[0.05] border border-white/10'
              }`}
            >
              <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-white/10">
                <InfinityIcon className="h-7 w-7 text-[var(--ink-primary)]" />
              </div>
              <div className="text-base font-extrabold">
                {favoriteIds.length > 0
                  ? `Tuned from ${favoriteIds.length} favorite track${favoriteIds.length === 1 ? '' : 's'}`
                  : 'Ready to play your endless mix'}
              </div>
              <p className={`text-xs leading-relaxed ${muted}`}>
                Flow adapts continuously from your likes, recent plays, skips, and chosen mood without interrupting your vibe.
              </p>
            </div>
          </div>
        </div>
      , document.body)}

      {/* Quick Language & Mood Filter Pills */}
      <section className="space-y-3" aria-label="Language and mood filters">
        <div className="flex gap-2 overflow-x-auto pb-1">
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
                    : 'border-white/15 bg-white/[0.05] text-white/85 hover:bg-white/[0.12]'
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
        </div>

        {activeMoodId !== 'all' && (
          <div className="space-y-2.5 srn-fade-in">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm sm:text-base font-black tracking-tight flex items-center gap-1.5">
                <span>{MOOD_CHIPS.find((m) => m.id === activeMoodId)?.label || 'Curated'} Picks</span>
              </h2>
              {moodTracks.length > 0 && onShuffleOnlineTracks && (
                <button
                  onClick={() => {
                    onShuffleOnlineTracks(moodTracks);
                    onNotify?.(
                      `Playing ${MOOD_CHIPS.find((m) => m.id === activeMoodId)?.label || ''} mix`
                    );
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-extrabold shadow transition active:scale-95"
                  style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
                >
                  <Shuffle className="w-3 h-3" />
                  Shuffle Mix
                </button>
              )}
            </div>

            {moodLoading ? (
              <div className="flex gap-3 overflow-x-auto pb-1">
                {[0, 1, 2, 3].map((sk) => (
                  <div key={sk} className="w-32 shrink-0 space-y-1.5 animate-pulse">
                    <div className="w-32 h-32 rounded-xl bg-white/10" />
                    <div className="h-2.5 w-24 rounded bg-white/10" />
                  </div>
                ))}
              </div>
            ) : moodTracks.length > 0 ? (
              <div className="flex gap-3 overflow-x-auto pb-1 snap-x">
                {moodTracks.slice(0, 14).map((t) => {
                  const isCurrent = t.id === currentTrackId;
                  return (
                    <div key={`mood-${t.id}`} className="snap-start shrink-0 w-32 sm:w-36 group">
                      <button
                        onClick={() => onPlayOnlineTrack?.(t, moodTracks, 'collection')}
                        className="w-full text-left srn-card-interactive"
                      >
                        <div
                          className={`relative w-32 h-32 sm:w-36 sm:h-36 rounded-xl overflow-hidden shadow-lg border border-white/10 ${
                            isCurrent ? 'ring-2 ring-[var(--ink-primary)]' : ''
                          }`}
                        >
                          <img
                            src={t.coverUrl}
                            alt={t.title}
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                          <div className="absolute bottom-2 right-2 w-7 h-7 rounded-full bg-black/65 backdrop-blur-sm flex items-center justify-center shadow">
                            <Play className="w-3 h-3 text-white fill-white ml-0.5" />
                          </div>
                        </div>
                        <div
                          className={`mt-1.5 text-xs font-bold truncate ${
                            isCurrent ? 'text-[var(--ink-primary)]' : ''
                          }`}
                        >
                          {t.title}
                        </div>
                        <div className={`text-[11px] truncate ${muted}`}>{t.artist}</div>
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* Row 3: Popular artists (Circular PFPs + 1-Tap Follow / Following) */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-base sm:text-lg font-black tracking-tight">
            {followedArtists.length > 0 ? 'Popular & Following artists' : 'Popular artists'}
          </h2>
        </div>
        <div className="flex gap-2.5 overflow-x-auto pb-1.5 snap-x">
          {orderedArtists.map((artist) => (
            <div
              key={artist.name}
              className={`snap-start shrink-0 w-28 rounded-2xl border p-2 flex flex-col items-center text-center gap-1.5 transition ${
                artist.followed
                  ? 'border-[var(--ink-primary)]/45 bg-[var(--ink-primary)]/10'
                  : cardBg
              }`}
            >
              <button
                onClick={() =>
                  void handleOpenSpotlightArtist(artist.name, {
                    id: artist.id || `spot-${artist.name}`,
                    name: artist.name,
                    imageUrl: artist.imageUrl,
                    token: artist.token,
                  })
                }
                className="flex flex-col items-center gap-1.5 w-full group"
              >
                <ArtistAvatar
                  src={artist.imageUrl}
                  name={artist.name}
                  className="w-14 h-14 rounded-full border border-white/15 shadow-md shrink-0"
                  imgClassName="group-hover:scale-105 transition-transform"
                  textClassName="text-sm"
                />
                <div className="text-[11px] font-bold truncate w-full">{artist.name}</div>
              </button>

              {onToggleFollowArtist && (
                <button
                  onClick={() =>
                    onToggleFollowArtist({
                      id: artist.id,
                      name: artist.name,
                      imageUrl: artist.imageUrl,
                      token: artist.token,
                    })
                  }
                  className={`w-full py-1 px-2 rounded-full text-[10px] font-extrabold inline-flex items-center justify-center gap-1 transition active:scale-95 ${
                    artist.followed
                      ? 'bg-white text-black'
                      : 'bg-white/10 hover:bg-white/20 text-white border border-white/15'
                  }`}
                >
                  {artist.followed ? (
                    <>
                      <UserCheck className="w-2.5 h-2.5" />
                      <span>Following</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-2.5 h-2.5" />
                      <span>Follow</span>
                    </>
                  )}
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Trending in India */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-black tracking-tight">Trending in India</h2>
          </div>
          <button
            onClick={() => void loadTrendingChart()}
            disabled={trendingLoading}
            className="shrink-0 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1.5 text-[10px] font-bold transition hover:bg-white/10 disabled:opacity-50"
          >
            {trendingLoading ? 'Updating…' : 'Refresh'}
          </button>
        </div>

        <div className="flex gap-3.5 overflow-x-auto pb-1 snap-x">
          {trendingLoading ? (
            [0, 1, 2].map((skeleton) => (
                <div key={skeleton} className="shrink-0 w-40 sm:w-44 space-y-2 animate-pulse">
                  <div className="w-40 h-40 sm:w-44 sm:h-44 rounded-xl bg-white/10" />
                  <div className="h-3 w-28 rounded bg-white/10" />
                  <div className="h-2.5 w-20 rounded bg-white/5" />
                </div>
              ))
          ) : trendingError ? (
            <div role="alert" className="flex w-full items-center justify-between gap-3 rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-3 text-xs">
              <span>{trendingError}</span>
              <button onClick={() => void loadTrendingChart()} className="shrink-0 font-bold underline">
                Retry
              </button>
            </div>
          ) : trendingTracks.length === 0 ? (
            <p className={`py-6 text-sm ${muted}`}>No playable songs are available in the current chart.</p>
          ) : (
            trendingTracks.slice(0, 12).map((track) => {
                const isCurrent = track.id === currentTrackId;
                return (
                  <button
                    key={`tr-${track.id}`}
                    onClick={() => setSelectedMix({
                      id: 'trending-india',
                      title: 'Trending in India',
                      subtitle: 'The latest tracks trending across India',
                      coverUrl: trendingTracks[0]?.coverUrl || track.coverUrl,
                      accent: '#14b8a6',
                      tracks: trendingTracks,
                      loading: false,
                    })}
                    className="snap-start shrink-0 w-40 sm:w-44 text-left group srn-card-interactive"
                  >
                    <div
                      className={`relative w-40 h-40 sm:w-44 sm:h-44 rounded-xl overflow-hidden shadow-xl ${
                        isCurrent ? 'ring-2 ring-[var(--ink-primary)]' : ''
                      }`}
                    >
                      <img
                        src={track.coverUrl}
                        alt={track.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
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
              })
          )}
        </div>
      </section>

      {historyOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/70 p-3 sm:p-6"
          onClick={() => setHistoryOpen(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="listening-history-title"
            className={`w-full max-w-xl max-h-[85vh] flex flex-col rounded-3xl border p-5 shadow-2xl ${
              isLight ? 'border-black/10 bg-white text-zinc-900' : 'border-white/10 bg-zinc-950 text-white'
            }`}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-zinc-500/15">
              <div>
                <h2 id="listening-history-title" className="text-lg font-extrabold">Listening history</h2>
                <p className={`text-xs ${muted}`}>Your most recently played tracks</p>
              </div>
              <button
                onClick={() => setHistoryOpen(false)}
                className="p-2 rounded-full hover:bg-zinc-500/15"
                aria-label="Close listening history"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto divide-y divide-zinc-500/10">
              {recentTracks.map((track) => {
                const playedAt = flowStats[track.id]?.lastPlayedAt;
                return (
                  <div key={track.id} className="flex items-center gap-3 py-2.5">
                    <button
                      onClick={() => {
                        if ((track.audioUrl?.startsWith('http') || track.ytVideoId) && onPlayOnlineTrack) {
                          onPlayOnlineTrack(track, recentTracks);
                        } else {
                          onPlayTrack(track.id);
                        }
                        setHistoryOpen(false);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <img src={track.coverUrl} alt="" className="w-11 h-11 rounded-lg object-cover" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold">{track.title}</span>
                        <span className={`block truncate text-xs ${muted}`}>{track.artist}</span>
                      </span>
                    </button>
                    <span className={`hidden sm:block shrink-0 text-[10px] ${muted}`}>
                      {playedAt ? new Date(playedAt).toLocaleString() : 'Recently played'}
                    </span>
                    <button
                      onClick={() => {
                        if ((track.audioUrl?.startsWith('http') || track.ytVideoId) && onAddOnlineTrackToQueue) {
                          onAddOnlineTrackToQueue(track);
                        } else {
                          onAddToQueue(track.id);
                        }
                      }}
                      className="p-2 rounded-lg hover:bg-zinc-500/15"
                      aria-label={`Add ${track.title} to queue`}
                      title="Add to queue"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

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
                    (track.audioUrl?.startsWith('http') || track.ytVideoId) && onPlayOnlineTrack
                      ? onPlayOnlineTrack(track, displayRecentPool, 'search')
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
                    <div className="absolute bottom-2 right-2 w-7 h-7 rounded-full bg-black/65 backdrop-blur-sm flex items-center justify-center shadow">
                      <Play className="w-3 h-3 text-white fill-white ml-0.5" />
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

      {/* Personal shelves: blends, because-you-played, dusty gems */}
      <PersonalShelves
        shelves={personalShelves}
        because={becauseSeed && because.tracks.length > 0 ? { seed: becauseSeed, tracks: because.tracks } : null}
        currentTrackId={currentTrackId}
        mutedClass={muted}
        onPlayList={playList}
        onShuffleList={shuffleList}
        onOpenMix={(mix) =>
          setSelectedMix({
            id: mix.id,
            title: mix.title,
            subtitle: `${mix.tracks.length} songs${mix.subtitle ? ` · ${mix.subtitle}` : ''}`,
            coverUrl: mix.covers[0] ?? '',
            accent: `hsl(${mix.hue} 62% 46%)`,
            tracks: mix.tracks,
            kind: 'mix',
          })
        }
      />

      {isOnline && (
        <SongShelf
          title="Quick picks"
          subtitle="Fresh songs picked for you"
          tracks={quickPicks}
          currentTrackId={currentTrackId}
          mutedClass={muted}
          actionLabel="Play"
          onPlayList={playList}
          onShuffleList={shuffleList}
        />
      )}

      {isOnline && (
        <SongShelf
          title="Downloaded"
          subtitle="Saved on this device, plays without internet"
          tracks={offlineTracks}
          currentTrackId={currentTrackId}
          mutedClass={muted}
          onPlayList={playList}
          onShuffleList={shuffleList}
        />
      )}

      <SongShelf
        title="New from your artists"
        subtitle="Fresh songs from artists you follow or like"
        tracks={freshReleases}
        currentTrackId={currentTrackId}
        mutedClass={muted}
        actionLabel="Play"
        onPlayList={playList}
        onShuffleList={shuffleList}
      />
        </>
      )}

      {/* Vibe Stations (shown on Radio, hidden on Home) */}
      {radioMode && (
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-base sm:text-lg font-extrabold tracking-tight">Vibe Stations</h2>
          {(activeMixTracks.length > 0 || trendingTracks.length > 0) && onShuffleOnlineTracks && (
            <button
              onClick={() => onShuffleOnlineTracks(activeMixTracks.length > 0 ? activeMixTracks : trendingTracks)}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--ink-primary)] hover:underline"
            >
              <Shuffle className="w-3.5 h-3.5" />
              Shuffle Mix
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {VIBE_STATIONS.map((st) => {
            const artistCovers = st.artists
              .map((artist) => {
                const profile = artistAvatars[artist.toLowerCase()]?.imageUrl;
                if (profile && !profile.startsWith('data:image/svg+xml')) return profile;
                return Object.values(tracksById).find((track) =>
                  extractPrimaryArtistName(track.artist).toLowerCase() === artist.toLowerCase() &&
                  Boolean(track.coverUrl) &&
                  !track.coverUrl.startsWith('data:image/svg+xml')
                )?.coverUrl || '';
              })
              .filter((cover, index, list) => Boolean(cover) && list.indexOf(cover) === index)
              .slice(0, 3);
            const stationCover =
              collectionCovers[st.label.toLowerCase()] ||
              artistCovers[0] ||
              trendingTracks.find((track) =>
                st.artists.some((artist) => track.artist.toLowerCase().includes(artist.toLowerCase()))
              )?.coverUrl ||
              '';
            return (
              <button
                key={st.label}
                onClick={() => void handleOpenMix(
                  `vibe-${st.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
                  st.label,
                  st.artists.length > 0 ? `Featuring ${st.artists.slice(0, 3).join(', ')} and more` : 'Curated chill & lo-fi station mix',
                  stationCover,
                  '#ff375f',
                  st.query,
                  st.artists
                )}
                className={`relative h-28 sm:h-32 overflow-hidden rounded-2xl p-3 flex flex-col justify-end text-left text-white shadow-lg transition hover:scale-[1.02] active:scale-95 bg-gradient-to-br ${st.gradient}`}
              >
                {artistCovers.length > 1 ? (
                  <div className="absolute inset-0 flex opacity-70">
                    {artistCovers.map((cover, coverIndex) => (
                      <img
                        key={cover}
                        src={cover}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="h-full min-w-0 flex-1 object-cover object-[50%_22%]"
                        style={{ marginLeft: coverIndex > 0 ? '-10%' : 0 }}
                      />
                    ))}
                  </div>
                ) : stationCover ? (
                  <img
                    src={stationCover}
                    alt={st.label}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 h-full w-full object-cover object-[50%_22%] opacity-75"
                  />
                ) : null}
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-black/10" />
                <div className="relative z-10">
                  <div className="text-xs font-extrabold leading-tight drop-shadow">{st.label}</div>
                  <div className="text-[10px] opacity-85 mt-0.5 flex items-center gap-1">
                    {stationLoadingLabel === st.label ? (
                      <><Loader2 className="h-2.5 w-2.5 animate-spin" /> Loading mix</>
                    ) : (
                      <><Play className="w-2.5 h-2.5 fill-white" /> Open Mix</>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
        {stationError && (
          <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-3 text-xs">
            <span>{stationError}</span>
            <button onClick={handleRetryStation} className="shrink-0 font-bold underline">Retry</button>
          </div>
        )}
      </section>
      )}

      {/* Rewind banner shown on Radio tab (hidden on Home); modal portal mounts for both Home Replay & Radio Rewind */}
      {rewindOpen &&
        createPortal(
          <RewindView
            userId={userId ?? 'srn-default'}
            userName={userName}
            tracksById={tracksById}
            currentTrackId={currentTrackId}
            isLight={isLight}
            onClose={() => setRewindOpen(false)}
            onPlayList={(list, start) => {
              setRewindOpen(false);
              playList(list, start);
            }}
            onShuffleList={(list) => {
              setRewindOpen(false);
              shuffleList(list);
            }}
          />,
          document.body
        )}
      {radioMode && (
        <button
          onClick={() => setRewindOpen(true)}
          className="group relative flex w-full items-center gap-4 overflow-hidden rounded-3xl p-4 text-left text-white shadow-lg srn-card-interactive"
          style={{ background: 'linear-gradient(120deg, var(--ink-primary), #1b1230 90%)' }}
          aria-label="Open Rewind, your listening stats"
        >
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/20">
            <Sparkles className="h-7 w-7" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-bold uppercase tracking-widest text-white/70">Your listening</div>
            <div className="truncate text-xl font-black leading-tight">Rewind</div>
            <div className="truncate text-[12px] text-white/80">Top songs, artists, minutes and habits</div>
          </div>
          <Play className="h-5 w-5 shrink-0 fill-white" />
        </button>
      )}

      <section className={`rounded-3xl border p-4 sm:p-5 space-y-3 ${cardBg}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-[var(--ink-primary)]">
              Your listening interests
            </p>
            <h2 className="mt-0.5 text-base sm:text-lg font-black tracking-tight">Your Taste Radio</h2>
            <p className={`mt-0.5 text-xs ${muted}`}>A distinct radio mix for each top artist.</p>
          </div>
        </div>
        {tasteRadioArtists.length > 0 ? (
          <div className="flex gap-3 overflow-x-auto pb-1 snap-x">
            {tasteRadioArtists.map((artist, index) => {
              const profile = artistAvatars[artist.toLowerCase()];
              const trendingCover = trendingTracks.find((track) =>
                track.artist.toLowerCase().includes(artist.toLowerCase())
              )?.coverUrl;
              const cover =
                (isUsableAvatarUrl(profile?.imageUrl) ? profile?.imageUrl : '') ||
                (isUsableAvatarUrl(trendingCover) ? trendingCover : '') ||
                '';
              return (
                <button
                  key={artist}
                  type="button"
                  onClick={() => void handleOpenMix(
                    `taste-${artist.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
                    `${artist} Radio`,
                    `Tracks by ${artist} and artists in a similar vibe`,
                    cover,
                    ['#ec4899', '#7b8cff', '#14b8a6', '#f59e0b', '#ff375f'][index % 5],
                    `${artist} radio`,
                    [artist]
                  )}
                  className="snap-start w-36 shrink-0 text-left sm:w-40 group"
                >
                  <div className="relative h-36 w-36 overflow-hidden rounded-xl bg-gradient-to-br from-zinc-700 to-zinc-950 sm:h-40 sm:w-40 shadow-lg border border-white/10">
                    <ArtistAvatar
                      src={cover}
                      name={artist}
                      className="h-full w-full"
                      imgClassName="transition-transform duration-300 group-hover:scale-105"
                      textClassName="text-3xl opacity-80"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                    <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/65 backdrop-blur-sm border border-white/15 px-2 py-0.5 text-[8px] font-black uppercase text-white">
                      <Radio className="h-2.5 w-2.5" /> Radio
                    </span>
                  </div>
                  <div className="mt-1.5 truncate text-[13px] font-bold">{artist} Radio</div>
                  <div className={`mt-0.5 line-clamp-2 text-[11px] ${muted}`}>Personal mix for {artist}</div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className={`text-[11px] ${muted}`}>
            Like a few songs, follow an artist, or pick favorite artists to get started.
          </div>
        )}
        {tasteRadioError && (
          <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-3 text-xs">
            <span>{tasteRadioError}</span>
            {tasteRadioArtists.length > 0 && (
              <button onClick={() => void handleStartTasteRadio()} className="shrink-0 font-bold underline">
                Retry
              </button>
            )}
          </div>
        )}
      </section>

      {/* Popular radio & Featured Charts (shown on Radio, hidden on Home) */}
      {radioMode && (
      <>
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-base sm:text-lg font-extrabold tracking-tight">Popular radio</h2>
        </div>
        <div className="flex gap-3 overflow-x-auto pb-2 snap-x">
          {POPULAR_RADIOS.map((radio) => {
            const leadAvatar = artistAvatars[radio.artists[0].toLowerCase()]?.imageUrl;
            const leadTrending = trendingTracks.find((track) =>
              track.artist.toLowerCase().includes(radio.artists[0].toLowerCase())
            )?.coverUrl;
            const leadCover =
              (isUsableAvatarUrl(leadAvatar) ? leadAvatar : '') ||
              (isUsableAvatarUrl(leadTrending) ? leadTrending : '') ||
              '';
            return (
              <button
                key={radio.id}
                onClick={() => void handleOpenMix(
                  radio.id,
                  radio.title,
                  radio.subtitle,
                  leadCover,
                  '#ff375f',
                  radio.query,
                  radio.artists
                )}
                className="snap-start shrink-0 w-36 sm:w-40 text-left group srn-card-interactive"
              >
                <div
                  className={`relative w-36 h-36 sm:w-40 sm:h-40 rounded-xl overflow-hidden p-3 flex flex-col justify-between shadow-xl bg-gradient-to-br ${radio.accentBg} border border-white/10`}
                >
                  {leadCover && (
                    <ArtistAvatar
                      src={leadCover}
                      name={radio.artists[0]}
                      className="absolute inset-0 h-full w-full"
                      imgClassName="transition-transform duration-300 group-hover:scale-105"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-black/25" />
                  <div className="relative z-10 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 rounded-full bg-black/60 backdrop-blur-sm border border-white/15 px-2 py-0.5 text-[8px] font-extrabold uppercase tracking-wider text-white/90">
                      <Radio className="w-2.5 h-2.5" />
                      Radio
                    </span>
                  </div>
                  <div className="relative z-10 flex items-center gap-1 text-xs font-black text-white truncate drop-shadow">
                    {stationLoadingLabel === radio.title && <Loader2 className="h-3 w-3 shrink-0 animate-spin" />}
                    <span className="truncate">{radio.title}</span>
                  </div>
                </div>
                <div className="mt-1.5 text-[13px] font-bold truncate">{radio.title}</div>
                <div className={`text-[11px] line-clamp-2 leading-snug ${muted}`}>
                  {radio.subtitle}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-base sm:text-lg font-extrabold tracking-tight flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
            <span>Featured Charts</span>
          </h2>
        </div>
        <div className="flex gap-3 overflow-x-auto pb-2 snap-x">
          {FEATURED_CHARTS.map((chart) => {
            const chartCover =
              (chart.chartSource === 'india' ? trendingTracks[0]?.coverUrl : '') ||
              collectionCovers[chart.title.toLowerCase()] ||
              '';
            return (
              <button
                key={chart.id}
                onClick={() => void handleOpenChart(chart)}
                className="snap-start shrink-0 w-36 sm:w-40 text-left group srn-card-interactive"
                aria-label={`Open ${chart.title} tracklist`}
              >
                <div
                  className={`relative w-36 h-36 sm:w-40 sm:h-40 rounded-xl overflow-hidden p-3.5 flex flex-col justify-between shadow-xl bg-gradient-to-br ${chart.gradient} border border-white/10`}
                >
                  {chartCover && (
                    <img
                      src={chartCover}
                      alt={chart.title}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="absolute inset-0 h-full w-full object-cover object-top opacity-55 transition-transform duration-300 group-hover:scale-105"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-black/15" />
                  <div className="relative z-10 text-[9px] font-black uppercase tracking-widest text-white/90">
                    {chart.tag}
                  </div>
                  <div className="relative z-10">
                    <div className="text-base font-black text-white leading-tight drop-shadow">
                      {chart.title}
                    </div>
                  </div>
                </div>
                <div className="mt-1.5 text-[13px] font-bold truncate">{chart.title}</div>
                <div className={`text-[11px] line-clamp-2 leading-snug ${muted}`}>
                  {chart.subtitle}
                </div>
              </button>
            );
          })}
        </div>
      </section>
      </>
      )}
    </div>
  );
});
