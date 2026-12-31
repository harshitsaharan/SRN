import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Cpu,
  Disc3,
  Home,
  Library,
  Lock,
  Moon,
  Palette,
  Plus,
  PlaySquare,
  Radio,
  Search,
  Settings,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  User,
  UserCheck,
  UserPlus,
  WifiOff,
} from 'lucide-react';
import { dspPipeline } from './audio/dspPipeline';
import { useAudioFeatureTracker } from './audio/useAudioFeatureTracker';
import type { DownloadJob } from './components/DownloadManagerModal';
import { HiddenYtAudioEngine, HiddenYtHandle } from './components/HiddenYtAudioEngine';
import { HomeView } from './components/HomeView';
import { MiniPlayer } from './components/MiniPlayer';
import { SrnLogo } from './components/SrnLogo';
import { TrackActionModal } from './components/TrackActionModal';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useScrollDock } from './hooks/useScrollDock';
import { hashSecret } from './services/accountAuth';
import { fetchRealLyricsForTrack } from './services/lyricsService';
import { submitListenBrainz } from './services/listenBrainz';
import { getRecommendedTracks, recordPlaybackEvent } from './services/playbackIntelligence';
import { avoidIdentityShuffle, extendQueueBatch } from './services/queueBuilder';
import {
  canonicalTrackTitle,
  dedupeCanonicalTracks,
  isTrackCompatibleWithAnchor,
} from './services/queueComposer';
import {
  addToUserQueueState,
  clearUpcomingState,
  playNextInQueueState,
  removeQueueIndexState,
  removeTrackIdFromQueueState,
  removeTrackIdsFromQueueState,
  reorderQueueState,
  selectPersistedQueueIds,
} from './services/queueState';
import { smartShuffle } from './services/recommendationAlgorithms';
import {
  fetchArtistProfileQuick,
  fetchStationMixFast,
  findCoverFor,
  getLoudnessDbFor,
  invalidateCachedStreamUrl,
  prefetchTrackStream,
  resolveAlternateTrackSource,
  resolveAlternateTrackStream,
  resolveTrackStreamUrl,
  setPreferredAudioQuality,
} from './services/ytMusicCatalog';
import {
  FollowedArtist,
  extractPrimaryArtistName,
  isArtistFollowed,
  loadFollowedArtists,
  saveFollowedArtists,
  toggleFollowedArtistList,
} from './storage/followedArtists';
import {
  clearOfflineCachedTracks,
  deleteStoredTrack,
  loadFolders,
  loadImportedTracks,
  loadPlaylists,
  saveAllFolders,
  saveAllPlaylists,
  saveImportedTrack,
  updateStoredTrackMeta,
} from './storage/indexedDb';
import {
  DEFAULT_SETTINGS,
  loadBanned,
  loadFavorites,
  loadFlowStats,
  loadPlaybackState,
  loadRecent,
  loadSavedOnlineTracks,
  loadSearchHistory,
  loadSettings,
  saveBanned,
  saveFavorites,
  saveFlowStats,
  savePlaybackState,
  saveRecent,
  saveSavedOnlineTracks,
  saveSearchHistory,
  saveSettings,
} from './storage/localSettings';
import {
  deleteProfileFromRegistry,
  loadSavedProfiles,
  saveProfileToRegistry,
  type UserProfile,
  createLocalProfileId,
} from './storage/profileRegistry';
import { cloudLocatorFor, flushCloudPush, getCloudLocator, setCloudLocator } from './services/cloudVault';
import {
  buildEncryptedBackupFile,
  deleteProfileVault,
  getMemorySessionKey,
  hasEncryptedProfileVault,
  restoreMemorySessionKey,
  setKeepSignedIn,
  hydrateActiveWorkingData,
  isSessionLocked,
  markSessionLocked,
  markSessionUnlocked,
  saveEncryptedProfileVault,
  saveProfileVaultWithPassword,
  setMemorySessionKey,
  wipeActiveWorkingDataFromDevice,
  type UserDataSnapshot,
} from './storage/profileVault';
import {
  AppSettings,
  CustomFolder,
  FlowTrackStats,
  InkPalette,
  NavTab,
  PlayOnlineMode,
  Playlist,
  SearchHistoryItem,
  Track,
} from './types/music';
import { isLikelyAiTrack } from './utils/aiBadge';
import { coverIdentityKey } from './services/artwork';
import { extractInkPaletteFromCover, generateProceduralCover } from './utils/artworkEngine';
import { parseLocalAudioFile } from './utils/audioMetadata';
import { parseLrc } from './utils/lrcParser';
import { saveTrackOfflineInApp } from './utils/offlineCache';
import { downloadSongToDevice } from './utils/songDownloader';

const AuthLockScreen = lazy(() =>
  import('./components/AuthLockScreen').then((m) => ({ default: m.AuthLockScreen }))
);
import type {
  AuthModalMode,
  AuthSuccessResult,
  PasswordConfiguredResult,
  SignUpSuccessResult,
} from './components/AuthLockScreen';
const AudioPipelineDrawer = lazy(() =>
  import('./components/AudioPipelineDrawer').then((m) => ({ default: m.AudioPipelineDrawer }))
);
const ClassipodView = lazy(() =>
  import('./components/ClassipodView').then((m) => ({ default: m.ClassipodView }))
);
const CustomisationDrawer = lazy(() =>
  import('./components/CustomisationDrawer').then((m) => ({ default: m.CustomisationDrawer }))
);
const DownloadManagerModal = lazy(() =>
  import('./components/DownloadManagerModal').then((m) => ({ default: m.DownloadManagerModal }))
);
const LibraryView = lazy(() =>
  import('./components/LibraryView').then((m) => ({ default: m.LibraryView }))
);
const NowPlayingOverlay = lazy(() =>
  import('./components/NowPlayingOverlay').then((m) => ({ default: m.NowPlayingOverlay }))
);
const QueuePanel = lazy(() =>
  import('./components/QueueDrawer').then((m) => ({ default: m.QueuePanel }))
);
const SearchView = lazy(() =>
  import('./components/SearchView').then((m) => ({ default: m.SearchView }))
);
const SettingsPage = lazy(() =>
  import('./components/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const SignalTelemetryModal = lazy(() =>
  import('./components/SignalTelemetryModal').then((m) => ({ default: m.SignalTelemetryModal }))
);
const SleepTimerModal = lazy(() =>
  import('./components/SleepTimerModal').then((m) => ({ default: m.SleepTimerModal }))
);
const UserProfileDashboard = lazy(() =>
  import('./components/UserProfileDashboard').then((m) => ({ default: m.UserProfileDashboard }))
);
const WelcomeLoginPage = lazy(() =>
  import('./components/WelcomeLoginPage').then((m) => ({ default: m.WelcomeLoginPage }))
);
const YtMusicView = lazy(() =>
  import('./components/YtMusicView').then((m) => ({ default: m.YtMusicView }))
);

const DEFAULT_INK: InkPalette = {
  primary: '#ff375f',
  secondary: '#7b8cff',
  bg: '#101218',
  lyrics: '#ff7092',
  glow: 'rgba(255, 55, 95, 0.35)',
  onPrimary: '#ffffff',
};

function safeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const ACTIVE_PROFILE_STORAGE_KEY = 'srn_user_profile_v1';
const DEFAULT_LOCAL_PROFILE: UserProfile = {
  id: 'srn-default',
  name: 'Listener',
  handle: '@listener',
  accentColor: '#fa2d48',
  passCode: 'SRN-STD-26',
};

function readActiveLocalProfile(): UserProfile | null {
  try {
    const raw = localStorage.getItem(ACTIVE_PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const profile = JSON.parse(raw) as UserProfile;
    return profile?.name?.trim() ? profile : null;
  } catch {
    return null;
  }
}

function isSameLocalProfile(left: UserProfile, right: UserProfile): boolean {
  if (left.id && right.id) return left.id === right.id;
  return left.name.trim().toLowerCase() === right.name.trim().toLowerCase();
}

function loadLocalProfileBootstrap() {
  const savedProfiles = loadSavedProfiles();
  const activeProfile = readActiveLocalProfile();
  const currentProfile = activeProfile ?? savedProfiles[0] ?? DEFAULT_LOCAL_PROFILE;
  const registered = savedProfiles.some((profile) => isSameLocalProfile(profile, currentProfile));
  return {
    savedProfiles: activeProfile && !registered ? [activeProfile, ...savedProfiles] : savedProfiles,
    currentProfile,
    requiresSetup: !activeProfile && savedProfiles.length === 0,
  };
}

function fisherYatesShuffle<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function smartShuffleIds(
  ids: readonly string[],
  tracksById: Record<string, Track>,
  recentHistory: string[],
  previousTrackId?: string
): string[] {
  const knownIds = ids.filter((id) => Boolean(tracksById[id]));
  const unknownIds = ids.filter((id) => !tracksById[id]);
  return [
    ...smartShuffle(
      knownIds.map((id) => tracksById[id]),
      recentHistory,
      Math.random,
      previousTrackId ? tracksById[previousTrackId] : undefined
    ).map((track) => track.id),
    ...fisherYatesShuffle(unknownIds),
  ];
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function App() {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [folders, setFolders] = useState<CustomFolder[]>([]);
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());

  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadFavorites());
  const [bannedIds, setBannedIds] = useState<string[]>(() => loadBanned());
  const [recentIds, setRecentIds] = useState<string[]>(() => loadRecent());
  const [flowStats, setFlowStats] = useState<Record<string, FlowTrackStats>>(() => loadFlowStats());
  const [flowActive, setFlowActive] = useState(false);

  const [queueIds, setQueueIds] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [dspDrawerOpen, setDspDrawerOpen] = useState(false);
  const [customDrawerOpen, setCustomDrawerOpen] = useState(false);
  const [queueDrawerOpen, setQueueDrawerOpen] = useState(false);
  const [telemetryOpen, setTelemetryOpen] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [autoInkPalette, setAutoInkPalette] = useState<InkPalette>(DEFAULT_INK);

  const isOnline = useOnlineStatus();
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastAction, setToastAction] = useState<{ label: string; run: () => void } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const hiddenYtRef = useRef<HiddenYtHandle | null>(null);
  const usingHiddenYtRef = useRef(false);
  const [actionModalTrack, setActionModalTrack] = useState<Track | null>(null);
  const [downloadManagerOpen, setDownloadManagerOpen] = useState(false);
  const [downloadJobs, setDownloadJobs] = useState<DownloadJob[]>([]);
  const [savingOfflineIds, setSavingOfflineIds] = useState<Record<string, boolean>>({});
  const [batchOfflineBusy, setBatchOfflineBusy] = useState(false);
  const downloadBatchBusyRef = useRef(false);
  const downloadBatchAbortRef = useRef<AbortController | null>(null);
  const [onlineTracksMap, setOnlineTracksMap] = useState<Record<string, Track>>(() =>
    loadSavedOnlineTracks()
  );
  const [smartShuffleLoading, setSmartShuffleLoading] = useState(false);
  const smartSeedRef = useRef<string | null>(null);
  const radioSeedTrackRef = useRef<Track | null>(null);
  const extendingQueueRef = useRef<boolean>(false);
  const scrobbledTrackRef = useRef<string | null>(null);
  const completionProgressRef = useRef<{
    trackId: string;
    userId: string;
    seconds: number;
    completed: boolean;
  }>({ trackId: '', userId: '', seconds: 0, completed: false });
  const playedInCycleRef = useRef<Set<string>>(new Set());
  const playlistModeRef = useRef<boolean>(false);
  const collectionModeRef = useRef<boolean>(false);
  const suppressAutoExtendRef = useRef<boolean>(false);
  const advanceSeqRef = useRef<number>(0);
  const advanceAbortRef = useRef<AbortController | null>(null);

  // Deadline-based Sleep Timer state
  const [sleepDeadlineMs, setSleepDeadlineMs] = useState<number | null>(null);
  const [sleepAfterTrack, setSleepAfterTrack] = useState(false);
  const sleepAfterTrackRef = useRef<boolean>(false);
  sleepAfterTrackRef.current = sleepAfterTrack;
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);
  const [sleepModalOpen, setSleepModalOpen] = useState(false);

  // Search history state
  const [searchHistory, setSearchHistory] = useState<SearchHistoryItem[]>(() => loadSearchHistory());

  // Navigation history + sub-view back stack (Android hardware Back & UI Back button)
  const [navHistory, setNavHistory] = useState<NavTab[]>([]);
  const subViewBackRef = useRef<(() => boolean) | null>(null);
  const [hasSubViewBack, setHasSubViewBack] = useState(false);

  const [profileBootstrap] = useState(() => loadLocalProfileBootstrap());
  const [savedProfiles, setSavedProfiles] = useState<UserProfile[]>(profileBootstrap.savedProfiles);
  const [userProfile, setUserProfile] = useState<UserProfile>(profileBootstrap.currentProfile);
  const [profileSetupRequired, setProfileSetupRequired] = useState(profileBootstrap.requiresSetup);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode | null>(() =>
    profileBootstrap.requiresSetup
      ? 'signup'
      : isSessionLocked(profileBootstrap.currentProfile)
      ? 'signin'
      : null
  );
  const [authTargetProfile, setAuthTargetProfile] = useState<UserProfile | null>(null);
  const [followedArtists, setFollowedArtists] = useState<FollowedArtist[]>(() => loadFollowedArtists());
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileEditorMode, setProfileEditorMode] = useState<'create' | 'edit'>(
    profileBootstrap.requiresSetup ? 'create' : 'edit'
  );
  const [profileEditingProfile, setProfileEditingProfile] = useState<UserProfile | null>(
    profileBootstrap.requiresSetup ? null : profileBootstrap.currentProfile
  );
  const [profileActionError, setProfileActionError] = useState('');
  const [profileDashboardOpen, setProfileDashboardOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [accountMenuView, setAccountMenuView] = useState<'main' | 'catalogue'>('main');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [catalogueMode, setCatalogueMode] = useState<'worldwide' | 'hires'>(() => {
    try {
      return localStorage.getItem('srn_catalogue_mode') === 'hires' ? 'hires' : 'worldwide';
    } catch {
      return 'worldwide';
    }
  });
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const lyricsFetchedForRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (profileSetupRequired || authModalMode === 'signin' || authModalMode === 'signup') return;
    try {
      localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, JSON.stringify(userProfile));
      const isRegistered = savedProfiles.some((profile) => isSameLocalProfile(profile, userProfile));
      if (!isRegistered) setSavedProfiles(saveProfileToRegistry(userProfile));
      setProfileActionError('');
    } catch {
      setProfileActionError('Could not save your local profile. Check device storage and try again.');
    }
  }, [authModalMode, profileSetupRequired, savedProfiles, userProfile]);

  const registerSubViewBack = useCallback((fn: (() => boolean) | null) => {
    subViewBackRef.current = fn;
    setHasSubViewBack(Boolean(fn));
  }, []);

  const navigateTab = useCallback(
    (nextTab: NavTab) => {
      if (nextTab === activeTab) return;
      if (nextTab === 'home') {
        setNavHistory([]);
      } else {
        setNavHistory((prev) => [...prev.slice(-15), activeTab]);
      }
      setActiveTab(nextTab);
    },
    [activeTab]
  );

  const tracksById = useMemo(() => {
    const map: Record<string, Track> = { ...onlineTracksMap };
    for (const t of tracks) map[t.id] = t;
    return map;
  }, [tracks, onlineTracksMap]);

  const offlineCachedTracks = useMemo(
    () => tracks.filter((t) => t.cachedOffline && !t.id.startsWith('local-')),
    [tracks]
  );

  const offlineStorageBytes = useMemo(
    () => offlineCachedTracks.reduce((sum, t) => sum + (t.fileSizeBytes ?? 0), 0),
    [offlineCachedTracks]
  );

  const currentTrack: Track | null =
    currentIndex >= 0 && queueIds[currentIndex] ? tracksById[queueIds[currentIndex]] ?? null : null;
  useAudioFeatureTracker(currentTrack, isPlaying);
  const telemetryUserId = userProfile.id || userProfile.handle || userProfile.name || 'anonymous';

  // Refs to keep DSP callbacks fresh without rebinding audio listeners
  const stateRef = useRef({
    tracks,
    tracksById,
    queueIds,
    currentIndex,
    currentTime,
    duration,
    settings,
    flowActive,
    favoriteIds,
    bannedIds,
    flowStats,
    recentIds,
    telemetryUserId,
    isPlaying,
  });
  stateRef.current = {
    tracks,
    tracksById,
    queueIds,
    currentIndex,
    currentTime,
    duration,
    settings,
    flowActive,
    favoriteIds,
    bannedIds,
    flowStats,
    recentIds,
    telemetryUserId,
    isPlaying,
  };

  const mergeOnlineIntoStateRef = useCallback((entries: Record<string, Track>) => {
    const offlineOverrides: Record<string, Track> = {};
    for (const lt of stateRef.current.tracks) {
      if (lt.cachedOffline || lt.audioUrl.startsWith('blob:')) {
        offlineOverrides[lt.id] = lt;
      }
    }
    stateRef.current.tracksById = {
      ...stateRef.current.tracksById,
      ...entries,
      ...offlineOverrides,
    };
  }, []);

  const crossfadeTriggeredForIndexRef = useRef<number>(-1);
  const trackStartedAtRef = useRef(0);
  const lastTimeTickRef = useRef<number>(0);
  const lastUiTimeRef = useRef<number>(0);
  const lastPlaybackSaveRef = useRef<number>(0);
  const lastMediaPosSyncRef = useRef<number>(0);
  const resolvedMediaArtworkRef = useRef<string>('');
  const pendingSecondsRef = useRef<Record<string, number>>({});
  const lastStatsFlushRef = useRef<number>(Date.now());
  const playbackAbortRef = useRef<AbortController | null>(null);
  const playbackSeqRef = useRef<number>(0);
  const errorRecoveryForKeyRef = useRef<string | null>(null);

  const cancelPendingAdvance = useCallback(() => {
    advanceSeqRef.current += 1;
    advanceAbortRef.current?.abort();
    advanceAbortRef.current = null;
  }, []);

  const persistCurrentPlaybackState = useCallback((explicitTime?: number) => {
    const {
      queueIds: q,
      currentIndex: idx,
      tracksById: map,
      flowActive: isFlow,
      currentTime: curTime,
    } = stateRef.current;
    if (q.length === 0) return;

    const safeIdx = Math.max(0, Math.min(q.length - 1, idx >= 0 ? idx : 0));
    const activeId = q[safeIdx] ?? null;

    const queueTracks: Record<string, Track> = {};
    for (const id of selectPersistedQueueIds(q, safeIdx, 80)) {
      const t = map[id];
      if (t && !t.isBuiltIn) {
        queueTracks[id] = t;
      }
    }
    const radioSeed = radioSeedTrackRef.current;
    if (radioSeed && !radioSeed.isBuiltIn && !queueTracks[radioSeed.id]) {
      queueTracks[radioSeed.id] = radioSeed;
    }
    const livePos = usingHiddenYtRef.current
      ? hiddenYtRef.current?.getCurrentTime() ?? curTime
      : dspPipeline.hasActiveSource()
      ? dspPipeline.getCurrentTime()
      : curTime;
    const savedPos =
      typeof explicitTime === 'number' && Number.isFinite(explicitTime)
        ? Math.max(0, explicitTime)
        : Math.max(0, Number.isFinite(livePos) ? livePos : curTime);

    savePlaybackState({
      queueIds: q,
      queueTracks,
      currentIndex: safeIdx,
      currentTrackId: activeId,
      currentTime: savedPos,
      flowActive: isFlow,
      playlistMode: playlistModeRef.current,
      radioSeedTrackId: radioSeed?.id ?? null,
      savedAt: Date.now(),
    });
  }, []);

  const handleOpenCustomisation = useCallback(() => setCustomDrawerOpen(true), []);

  const showToast = useCallback((msg: string, action?: { label: string; run: () => void }) => {
    if (!msg.trim()) return;
    setToastMessage(msg);
    setToastAction(action ?? null);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      setToastAction(null);
      toastTimerRef.current = null;
    }, action ? 7000 : 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Escape closes the top-most layer: modals and drawers first, then the full player.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const layers: Array<[boolean, () => void]> = [
        [sleepModalOpen, () => setSleepModalOpen(false)],
        [telemetryOpen, () => setTelemetryOpen(false)],
        [settingsOpen, () => setSettingsOpen(false)],
        [dspDrawerOpen, () => setDspDrawerOpen(false)],
        [customDrawerOpen, () => setCustomDrawerOpen(false)],
        [accountMenuOpen, () => setAccountMenuOpen(false)],
        [queueDrawerOpen, () => setQueueDrawerOpen(false)],
        [nowPlayingOpen, () => setNowPlayingOpen(false)],
      ];
      const top = layers.find(([open]) => open);
      if (top) {
        event.preventDefault();
        top[1]();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    sleepModalOpen,
    telemetryOpen,
    settingsOpen,
    dspDrawerOpen,
    customDrawerOpen,
    accountMenuOpen,
    queueDrawerOpen,
    nowPlayingOpen,
  ]);

  // Pre-warm Web Audio API context on earliest user interaction to eliminate Play delay
  useEffect(() => {
    const warm = () => {
      dspPipeline.warmUp();
    };
    window.addEventListener('pointerdown', warm, { once: true, passive: true });
    window.addEventListener('keydown', warm, { once: true });
    return () => {
      window.removeEventListener('pointerdown', warm);
      window.removeEventListener('keydown', warm);
    };
  }, []);

  // Apply initial DSP & audio quality bitrate settings on mount
  useEffect(() => {
    dspPipeline.setEqGains(settings.eqGains);
    dspPipeline.setSingMode(settings.singMode);
    dspPipeline.setSingMethod(settings.singMethod);
    dspPipeline.setAutomixStyle(settings.automixStyle);
    dspPipeline.setLoudnessNormalization(settings.loudnessNormalization);
    dspPipeline.setLoudBoost(settings.loudBoost !== false);
    dspPipeline.setSpatialEnabled(settings.spatialEnabled);
    dspPipeline.setVolume(settings.volume, settings.muted);
    dspPipeline.setPlaybackRate(settings.playbackRate, settings.preservesPitch);
    hiddenYtRef.current?.setVolume(settings.volume, settings.muted);
    hiddenYtRef.current?.setPlaybackRate(settings.playbackRate);
    setPreferredAudioQuality(settings.audioQuality, settings.dataNetworkMode);
  }, []);

  // Sleep Timer deadline watcher
  useEffect(() => {
    if (sleepDeadlineMs === null) {
      setSleepRemainingSec(null);
      return;
    }
    const update = () => {
      const remMs = sleepDeadlineMs - Date.now();
      if (remMs <= 0) {
        if (usingHiddenYtRef.current) {
          hiddenYtRef.current?.pause();
        }
        dspPipeline.pause();
        setIsPlaying(false);
        setSleepDeadlineMs(null);
        setSleepRemainingSec(null);
        showToast('Sleep timer expired — playback paused');
      } else {
        setSleepRemainingSec(Math.ceil(remMs / 1000));
      }
    };
    update();
    const tid = setInterval(update, 1000);
    return () => clearInterval(tid);
  }, [sleepDeadlineMs, showToast]);

  // Initialize persisted IndexedDB library & restore saved session if returning user (clean empty state for first-time users)
  useEffect(() => {
    let mounted = true;
    (async () => {
      let imported: Track[] = [];
      let savedPlaylists: Playlist[] = [];
      let savedFolders: CustomFolder[] = [];

      try {
        [imported, savedPlaylists, savedFolders] = await Promise.all([
          loadImportedTracks(),
          loadPlaylists(),
          loadFolders(),
        ]);
      } catch {
        // IndexedDB unavailable fallback
      }

      if (!mounted) return;
      // Exclude any legacy built-in demo tracks from starter state
      const userImported = imported.filter((t) => !t.isBuiltIn);
      setTracks(userImported);
      setPlaylists(savedPlaylists);
      setFolders(savedFolders);

      const savedPlayback = loadPlaybackState();
      const restoredOnlineTracks: Record<string, Track> = {
        ...loadSavedOnlineTracks(),
        ...(savedPlayback?.queueTracks ?? {}),
      };
      if (Object.keys(restoredOnlineTracks).length > 0) {
        setOnlineTracksMap((prev) => ({ ...restoredOnlineTracks, ...prev }));
      }

      const fullMap: Record<string, Track> = { ...restoredOnlineTracks };
      for (const t of userImported) fullMap[t.id] = t;
      stateRef.current.tracksById = fullMap;

      if (savedPlayback && savedPlayback.queueIds.length > 0) {
        const validQueue = savedPlayback.queueIds.filter((id) => Boolean(fullMap[id]));
        if (validQueue.length > 0) {
          let restoredIdx = savedPlayback.currentIndex;
          if (savedPlayback.currentTrackId) {
            const byIdIdx = validQueue.indexOf(savedPlayback.currentTrackId);
            if (byIdIdx >= 0) restoredIdx = byIdIdx;
          }
          restoredIdx = Math.max(0, Math.min(validQueue.length - 1, restoredIdx));
          const restoredTrack = fullMap[validQueue[restoredIdx]];
          const resumeSec =
            restoredTrack &&
            restoredTrack.duration > 0 &&
            savedPlayback.currentTime > 0 &&
            savedPlayback.currentTime < Math.max(0, restoredTrack.duration - 1)
              ? savedPlayback.currentTime
              : 0;

          playlistModeRef.current = savedPlayback.playlistMode;
          const restoredSeed = savedPlayback.radioSeedTrackId
            ? fullMap[savedPlayback.radioSeedTrackId] ??
              savedPlayback.queueTracks[savedPlayback.radioSeedTrackId] ??
              null
            : null;
          radioSeedTrackRef.current = restoredSeed;
          const hasUpcomingSmartPicks = validQueue
            .slice(restoredIdx + 1)
            .some((id) => Boolean(fullMap[id]?.isSmartPick));
          smartSeedRef.current =
            restoredSeed?.id ?? (hasUpcomingSmartPicks ? restoredTrack?.id ?? null : null);
          setFlowActive(savedPlayback.flowActive);
          setQueueIds(validQueue);
          stateRef.current.queueIds = validQueue;
          setCurrentIndex(restoredIdx);
          stateRef.current.currentIndex = restoredIdx;
          setCurrentTime(resumeSec);
          stateRef.current.currentTime = resumeSec;
          setDuration(restoredTrack?.duration ?? 0);

          if (restoredTrack) {
            if (restoredTrack.audioUrl) {
              dspPipeline.prepareTrack(restoredTrack.audioUrl, resumeSec);
            } else if (restoredTrack.ytVideoId) {
              void resolveTrackStreamUrl(restoredTrack).then((url) => {
                if (mounted && url) {
                  const updatedTrack = { ...restoredTrack, audioUrl: url };
                  setOnlineTracksMap((prev) => ({ ...prev, [restoredTrack.id]: updatedTrack }));
                  stateRef.current.tracksById[restoredTrack.id] = updatedTrack;
                  dspPipeline.prepareTrack(url, resumeSec);
                }
              });
            }
          }
        }
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  // Automatic Ink Color Engine + CSS custom properties sync
  useEffect(() => {
    let cancelled = false;
    if (!currentTrack) return;

    extractInkPaletteFromCover(currentTrack.coverUrl, settings.theme).then((palette) => {
      if (cancelled) return;
      setAutoInkPalette(palette);
    });

    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id, currentTrack?.coverUrl, settings.theme]);

  useEffect(() => {
    const root = document.documentElement;
    const isAuto = settings.inkMode === 'auto';
    const primary = isAuto ? autoInkPalette.primary : settings.manualInk.accent;
    const seekbar = isAuto ? autoInkPalette.primary : settings.manualInk.seekbar;
    const lyrics = isAuto ? autoInkPalette.lyrics : settings.manualInk.lyrics;
    const bg =
      settings.theme === 'oled'
        ? '#000000'
        : settings.theme === 'light'
        ? '#f4f5f8'
        : isAuto
        ? autoInkPalette.bg
        : '#101218';

    root.style.setProperty('--ink-primary', primary);
    root.style.setProperty('--ink-secondary', autoInkPalette.secondary);
    root.style.setProperty('--ink-bg', bg);
    root.style.setProperty('--ink-lyrics', lyrics);
    root.style.setProperty('--ink-seekbar', seekbar);
    root.style.setProperty('--ink-glow', isAuto ? autoInkPalette.glow : `${primary}55`);
    root.style.setProperty('--ink-on-primary', autoInkPalette.onPrimary);
  }, [autoInkPalette, settings.inkMode, settings.manualInk, settings.theme]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    const syncNext = { ...stateRef.current.settings, ...patch };
    stateRef.current.settings = syncNext;
    saveSettings(syncNext);
    if (patch.eqGains !== undefined) {
      dspPipeline.setEqGains(syncNext.eqGains);
    }
    if (patch.singMode !== undefined) {
      dspPipeline.setSingMode(syncNext.singMode);
    }
    if (patch.singMethod !== undefined) {
      dspPipeline.setSingMethod(syncNext.singMethod);
    }
    if (patch.automixStyle !== undefined) {
      dspPipeline.setAutomixStyle(syncNext.automixStyle);
    }
    if (patch.loudnessNormalization !== undefined) {
      dspPipeline.setLoudnessNormalization(syncNext.loudnessNormalization);
    }
    if (patch.loudBoost !== undefined) {
      dspPipeline.setLoudBoost(syncNext.loudBoost !== false);
    }
    if (patch.spatialEnabled !== undefined) {
      dspPipeline.setSpatialEnabled(syncNext.spatialEnabled);
    }
    if (patch.volume !== undefined || patch.muted !== undefined) {
      dspPipeline.setVolume(syncNext.volume, syncNext.muted);
      hiddenYtRef.current?.setVolume(syncNext.volume, syncNext.muted);
    }
    if (patch.playbackRate !== undefined || patch.preservesPitch !== undefined) {
      dspPipeline.setPlaybackRate(syncNext.playbackRate, syncNext.preservesPitch);
      hiddenYtRef.current?.setPlaybackRate(syncNext.playbackRate);
    }
    if (patch.audioQuality !== undefined || patch.dataNetworkMode !== undefined) {
      setPreferredAudioQuality(syncNext.audioQuality, syncNext.dataNetworkMode);
    }
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const recordPlaySession = useCallback((trackId: string, secondsDelta = 0, isNewPlay = false) => {
    if (isNewPlay) {
      setRecentIds((prev) => {
        const next = [trackId, ...prev.filter((id) => id !== trackId)].slice(0, 30);
        saveRecent(next);
        return next;
      });
    }
    setFlowStats((prev) => {
      const existing = prev[trackId] ?? {
        plays: 0,
        skips: 0,
        lastPlayedAt: 0,
        totalSecondsListened: 0,
      };
      const next = {
        ...prev,
        [trackId]: {
          plays: existing.plays + (isNewPlay ? 1 : 0),
          skips: existing.skips,
          lastPlayedAt: isNewPlay ? Date.now() : existing.lastPlayedAt,
          totalSecondsListened: existing.totalSecondsListened + secondsDelta,
        },
      };
      saveFlowStats(next);
      return next;
    });
  }, []);

  const buildFlowRanking = useCallback(
    (excludeIds: string[] = []): string[] => {
      const { tracks: allTracks, bannedIds: banned, favoriteIds: favs, flowStats: stats, settings: cfg } =
        stateRef.current;

      const favGenres = new Set(
        allTracks.filter((t) => favs.includes(t.id)).map((t) => t.genre.toLowerCase())
      );
      const favArtists = new Set(
        allTracks.filter((t) => favs.includes(t.id)).map((t) => t.artist.toLowerCase())
      );
      const excludedGenres = new Set(cfg.flowTuner.excludedGenres.map((g) => g.toLowerCase()));

      const candidates = allTracks.filter(
        (t) =>
          !banned.includes(t.id) &&
          !excludeIds.includes(t.id) &&
          !excludedGenres.has(t.genre.toLowerCase()) &&
          !(cfg.aiStrictMode && isLikelyAiTrack(t))
      );

      const discoveryRatio = cfg.flowTuner.discoveryLevel / 100; // 0 = familiar, 1 = discovery
      const mood = cfg.flowTuner.mood;

      const scored = candidates.map((t) => {
        const st = stats[t.id];
        let score = Math.random() * (14 + discoveryRatio * 24);
        const famWeight = 1.4 - discoveryRatio;
        if (favs.includes(t.id)) score += 32 * famWeight;
        if (favGenres.has(t.genre.toLowerCase())) score += 14 * famWeight;
        if (favArtists.has(t.artist.toLowerCase())) score += 14 * famWeight;

        const g = t.genre.toLowerCase();
        if (mood === 'chill' && (g.includes('lo-fi') || g.includes('ambient') || g.includes('chill'))) {
          score += 22;
        } else if (mood === 'energy' && (g.includes('synth') || g.includes('pop') || g.includes('dance'))) {
          score += 22;
        } else if (mood === 'focus' && (g.includes('classical') || g.includes('ambient') || g.includes('instrumental'))) {
          score += 22;
        } else if (mood === 'discovery' && (!st || st.plays === 0)) {
          score += 26;
        }

        if (st) {
          score += Math.min(20, st.plays * 3.5) * famWeight;
          score -= st.skips * 12;
        }
        return { id: t.id, score };
      });

      scored.sort((a, b) => b.score - a.score);
      return scored.map((s) => s.id);
    },
    []
  );

  const playAtQueueIndex = useCallback(
    async (
      idx: number,
      useCrossfade = false,
      seekAfterLoad?: number,
      retryCount = 0
    ) => {
      const { queueIds: q, tracksById: map, settings: cfg } = stateRef.current;
      if (idx < 0 || idx >= q.length) return;
      const track = map[q[idx]];
      if (!track) return;

      // AI Upload Strict Mode
      if (cfg.aiStrictMode && isLikelyAiTrack(track)) {
        showToast(`Skipped AI-flagged track: "${track.title}"`);
        if (idx + 1 < q.length) {
          void playAtQueueIndex(idx + 1, false, undefined, retryCount + 1);
        } else {
          setIsPlaying(false);
        }
        return;
      }

      // Smart Offline Mode Guard: skip online tracks automatically without stopping at retryCount < 3
      const isOfflinePlayable = (candidate: Track): boolean =>
        Boolean(
          candidate.cachedOffline ||
            candidate.isBuiltIn ||
            candidate.audioUrl?.startsWith('blob:') ||
            candidate.audioUrl?.startsWith('data:')
        );
      if (typeof navigator !== 'undefined' && !navigator.onLine && !isOfflinePlayable(track)) {
        let nextOfflineIdx = -1;
        for (let scanIdx = idx + 1; scanIdx < q.length; scanIdx += 1) {
          const cand = map[q[scanIdx]];
          if (cand && isOfflinePlayable(cand) && !(cfg.aiStrictMode && isLikelyAiTrack(cand))) {
            nextOfflineIdx = scanIdx;
            break;
          }
        }
        if (nextOfflineIdx >= 0) {
          const nextTrack = map[q[nextOfflineIdx]];
          showToast(`Offline mode — skipping to "${nextTrack.title}"`);
          void playAtQueueIndex(nextOfflineIdx, false, undefined, retryCount);
        } else {
          setIsBuffering(false);
          setIsPlaying(false);
          showToast("You're offline — play cached or local tracks");
        }
        return;
      }

      // Immediately abort any pending stream resolution, advance fetch, or download from previous rapid skips
      cancelPendingAdvance();
      playbackAbortRef.current?.abort();
      const controller = new AbortController();
      playbackAbortRef.current = controller;
      const seq = ++playbackSeqRef.current;
      const isStale = () => controller.signal.aborted || seq !== playbackSeqRef.current;

      // Optimistic UI update: immediately show title, artwork, reset/resume timestamp & loading state
      crossfadeTriggeredForIndexRef.current = -1;
      trackStartedAtRef.current = Date.now();
      dspPipeline.setTrackLoudness(getLoudnessDbFor(track.ytVideoId));
      lastTimeTickRef.current = 0;
      scrobbledTrackRef.current = null;
      stateRef.current.currentIndex = idx;
      stateRef.current.currentTime = seekAfterLoad ?? 0;
      playedInCycleRef.current.add(track.id);
      setCurrentIndex(idx);
      setCurrentTime(seekAfterLoad ?? 0);
      setDuration(track.duration);
      setIsPlaying(true);
      setIsBuffering(!track.audioUrl || !track.audioUrl.startsWith('blob:'));
      persistCurrentPlaybackState(seekAfterLoad ?? 0);
      recordPlaySession(track.id, 0, true);
      completionProgressRef.current = {
        trackId: track.id,
        userId: stateRef.current.telemetryUserId,
        seconds: 0,
        completed: false,
      };
      recordPlaybackEvent(stateRef.current.telemetryUserId, track.id, 'play_start');

      if (cfg.listenBrainzToken.trim()) {
        void submitListenBrainz(cfg.listenBrainzToken, track, 'playing_now');
      }

      let resolvedUrl = track.audioUrl;
      if (!resolvedUrl && track.ytVideoId) {
        resolvedUrl = (await resolveTrackStreamUrl(track, controller.signal)) ?? '';
        if (isStale()) return;
        if (resolvedUrl) {
          const updatedTrack = { ...track, audioUrl: resolvedUrl };
          setOnlineTracksMap((prev) => ({ ...prev, [track.id]: updatedTrack }));
          stateRef.current.tracksById[track.id] = updatedTrack;
        }
      }

      // Clean hidden background YT audio fallback if direct audio extractors are unavailable on this network
      if (!resolvedUrl && track.ytVideoId) {
        if (isStale()) return;
        setIsBuffering(true);
        dspPipeline.stopAll();
        usingHiddenYtRef.current = true;
        hiddenYtRef.current?.setVolume(cfg.volume, cfg.muted);
        hiddenYtRef.current?.setPlaybackRate(cfg.playbackRate);
        hiddenYtRef.current?.loadVideo(track.ytVideoId, seekAfterLoad ?? 0);
        return;
      }

      if (!resolvedUrl) {
        if (isStale()) return;
        const alt = await resolveAlternateTrackSource(track, controller.signal);
        if (isStale()) return;
        if (alt?.audioUrl) {
          resolvedUrl = alt.audioUrl;
          const updatedTrack = { ...track, audioUrl: alt.audioUrl, ytVideoId: alt.ytVideoId ?? track.ytVideoId };
          setOnlineTracksMap((prev) => ({ ...prev, [track.id]: updatedTrack }));
          stateRef.current.tracksById[track.id] = updatedTrack;
        } else if (alt?.ytVideoId) {
          setIsBuffering(true);
          dspPipeline.stopAll();
          usingHiddenYtRef.current = true;
          const updatedTrack = { ...track, ytVideoId: alt.ytVideoId };
          setOnlineTracksMap((prev) => ({ ...prev, [track.id]: updatedTrack }));
          stateRef.current.tracksById[track.id] = updatedTrack;
          hiddenYtRef.current?.setVolume(cfg.volume, cfg.muted);
          hiddenYtRef.current?.setPlaybackRate(cfg.playbackRate);
          hiddenYtRef.current?.loadVideo(alt.ytVideoId, seekAfterLoad ?? 0);
          return;
        }
      }

      if (!resolvedUrl) {
        setIsBuffering(false);
        if (retryCount < 3 && idx + 1 < q.length) {
          void playAtQueueIndex(idx + 1, false, undefined, retryCount + 1);
          return;
        }
        setIsPlaying(false);
        showToast("Couldn't load audio for this song. Check your connection.", {
          label: 'Retry',
          run: () => void playAtQueueIndex(idx, false),
        });
        return;
      }

      // Stop hidden YT player before playing direct Web Audio DSP track
      usingHiddenYtRef.current = false;
      hiddenYtRef.current?.stop();

      try {
        if (useCrossfade && cfg.automixEnabled) {
          await dspPipeline.crossfadeTo(resolvedUrl, cfg.automixDuration, controller.signal);
        } else {
          await dspPipeline.loadAndPlay(resolvedUrl, true, controller.signal);
        }
        if (isStale()) return;
        setIsBuffering(false);
        if (seekAfterLoad !== undefined && seekAfterLoad > 0) {
          dspPipeline.seek(seekAfterLoad);
          setCurrentTime(seekAfterLoad);
        }
      } catch {
        if (isStale()) return;
        // Try alternate multi-provider stream URL before falling back to hidden YT
        const alternateUrl = await resolveAlternateTrackStream(track, controller.signal);
        if (isStale()) return;
        if (alternateUrl) {
          try {
            const updatedTrack = { ...track, audioUrl: alternateUrl };
            setOnlineTracksMap((prev) => ({ ...prev, [track.id]: updatedTrack }));
            stateRef.current.tracksById[track.id] = updatedTrack;
            await dspPipeline.loadAndPlay(alternateUrl, true, controller.signal);
            if (isStale()) return;
            setIsBuffering(false);
            if (seekAfterLoad !== undefined && seekAfterLoad > 0) {
              dspPipeline.seek(seekAfterLoad);
              setCurrentTime(seekAfterLoad);
            }
            return;
          } catch {
            if (isStale()) return;
          }
        }
        if (track.ytVideoId) {
          setIsBuffering(true);
          dspPipeline.stopAll();
          usingHiddenYtRef.current = true;
          hiddenYtRef.current?.setVolume(cfg.volume, cfg.muted);
          hiddenYtRef.current?.setPlaybackRate(cfg.playbackRate);
          hiddenYtRef.current?.loadVideo(track.ytVideoId, seekAfterLoad ?? 0);
          return;
        }
        // Auto-recover expired or blocked direct streams by resolving an alternate provider match
        const recovered = await resolveAlternateTrackSource(track, controller.signal).catch(() => null);
        if (isStale()) return;
        if (recovered?.audioUrl) {
          try {
            const recoveredTrack = {
              ...track,
              audioUrl: recovered.audioUrl,
              ytVideoId: recovered.ytVideoId ?? track.ytVideoId,
            };
            setOnlineTracksMap((prev) => ({ ...prev, [track.id]: recoveredTrack }));
            stateRef.current.tracksById[track.id] = recoveredTrack;
            await dspPipeline.loadAndPlay(recovered.audioUrl, true, controller.signal);
            if (isStale()) return;
            setIsBuffering(false);
            if (seekAfterLoad !== undefined && seekAfterLoad > 0) {
              dspPipeline.seek(seekAfterLoad);
              setCurrentTime(seekAfterLoad);
            }
            return;
          } catch {
            if (isStale()) return;
          }
        } else if (recovered?.ytVideoId) {
          setIsBuffering(true);
          dspPipeline.stopAll();
          usingHiddenYtRef.current = true;
          const recoveredTrack = { ...track, ytVideoId: recovered.ytVideoId };
          setOnlineTracksMap((prev) => ({ ...prev, [track.id]: recoveredTrack }));
          stateRef.current.tracksById[track.id] = recoveredTrack;
          hiddenYtRef.current?.setVolume(cfg.volume, cfg.muted);
          hiddenYtRef.current?.setPlaybackRate(cfg.playbackRate);
          hiddenYtRef.current?.loadVideo(recovered.ytVideoId, seekAfterLoad ?? 0);
          return;
        }
        setIsBuffering(false);
        if (retryCount < 3 && idx + 1 < q.length) {
          showToast(`Skipping "${track.title}" — playing next track`);
          void playAtQueueIndex(idx + 1, false, undefined, retryCount + 1);
          return;
        }
        setIsPlaying(false);
        showToast(`Could not play "${track.title}" — check internet connection`, {
          label: 'Retry',
          run: () => void playAtQueueIndex(idx, false),
        });
      }
    },
    [persistCurrentPlaybackState, recordPlaySession, showToast]
  );

  const warmedAudioUrlsRef = useRef<Set<string>>(new Set());

  // Pre-fetch & warm the next 2 upcoming tracks while current song plays for gapless Next skips
  useEffect(() => {
    if (currentIndex < 0 || queueIds.length <= 1) return;
    const candidateIndices: number[] = [];
    for (const offset of [1, 2]) {
      const idx =
        currentIndex + offset < queueIds.length
          ? currentIndex + offset
          : settings.repeatMode === 'all' && queueIds.length > offset
          ? (currentIndex + offset) % queueIds.length
          : -1;
      if (idx >= 0 && idx !== currentIndex && !candidateIndices.includes(idx)) {
        candidateIndices.push(idx);
      }
    }
    if (candidateIndices.length === 0) return;

    const controller = new AbortController();
    const timers: number[] = [];

    candidateIndices.forEach((idx, order) => {
      const upcoming = tracksById[queueIds[idx]];
      if (!upcoming) return;
      const delayMs = order === 0 ? 450 : 1400;
      const timer = window.setTimeout(() => {
        if (controller.signal.aborted) return;
        if (!upcoming.audioUrl && upcoming.ytVideoId) {
          void prefetchTrackStream(upcoming, controller.signal).then((url) => {
            if (controller.signal.aborted || !url) return;
            setOnlineTracksMap((prev) => {
              const existing = prev[upcoming.id] ?? upcoming;
              if (existing.audioUrl === url) return prev;
              return { ...prev, [upcoming.id]: { ...existing, audioUrl: url } };
            });
            const refTrack = stateRef.current.tracksById[upcoming.id] ?? upcoming;
            if (refTrack.audioUrl !== url) {
              stateRef.current.tracksById[upcoming.id] = { ...refTrack, audioUrl: url };
            }
          });
        } else if (
          upcoming.audioUrl &&
          upcoming.audioUrl.startsWith('http') &&
          !warmedAudioUrlsRef.current.has(upcoming.audioUrl)
        ) {
          warmedAudioUrlsRef.current.add(upcoming.audioUrl);
          if (warmedAudioUrlsRef.current.size > 40) {
            const first = warmedAudioUrlsRef.current.values().next().value;
            if (first) warmedAudioUrlsRef.current.delete(first);
          }
          void fetch(upcoming.audioUrl, {
            method: 'GET',
            headers: { Range: 'bytes=0-65535' },
            signal: controller.signal,
          }).catch(() => {});
        }
      }, delayMs);
      timers.push(timer);
    });

    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      controller.abort();
    };
  }, [currentIndex, queueIds, settings.repeatMode, tracksById]);

  const advanceNext = useCallback(
    (useCrossfade = false, isManualSkip = false) => {
      const {
        queueIds: q,
        currentIndex: idx,
        settings: cfg,
        flowActive: isFlow,
        tracksById: map,
        bannedIds: banned,
      } = stateRef.current;

      if (q.length === 0) return;

      if (!isManualSkip && sleepAfterTrackRef.current) {
        if (usingHiddenYtRef.current) {
          hiddenYtRef.current?.pause();
        }
        dspPipeline.pause();
        setIsPlaying(false);
        sleepAfterTrackRef.current = false;
        setSleepAfterTrack(false);
        showToast('Paused after track as scheduled by Sleep Timer');
        return;
      }

      // Keep the existing skip statistic and record the recommendation event independently.
      const activeTrack = idx >= 0 ? map[q[idx]] : undefined;
      const listenedSeconds = usingHiddenYtRef.current
        ? hiddenYtRef.current?.getCurrentTime() ?? stateRef.current.currentTime
        : dspPipeline.getCurrentTime();
      if (isManualSkip && activeTrack && listenedSeconds < activeTrack.duration * 0.4) {
        setFlowStats((prev) => {
          const st = prev[activeTrack.id] ?? {
            plays: 0,
            skips: 0,
            lastPlayedAt: Date.now(),
            totalSecondsListened: 0,
          };
          const next = { ...prev, [activeTrack.id]: { ...st, skips: st.skips + 1 } };
          saveFlowStats(next);
          return next;
        });
      }
      const sessionProgress = completionProgressRef.current;
      if (
        isManualSkip &&
        activeTrack &&
        sessionProgress.trackId === activeTrack.id &&
        sessionProgress.seconds < 20
      ) {
        recordPlaybackEvent(
          sessionProgress.userId,
          activeTrack.id,
          'skip_early'
        );
      }

      if (cfg.repeatMode === 'one' && !isManualSkip) {
        void playAtQueueIndex(idx, false, 0);
        return;
      }

      let workingQueue = q;
      let nextIdx = idx + 1;

      if (nextIdx >= workingQueue.length) {
        suppressAutoExtendRef.current = false;
        const canFetchOnline = typeof navigator === 'undefined' || navigator.onLine;
        const shouldAutoplayExtend =
          canFetchOnline &&
          activeTrack &&
          !(playlistModeRef.current && (cfg.repeatMode === 'all' || cfg.repeatMode === 'one')) &&
          (cfg.autoplaySimilar ||
            (!playlistModeRef.current &&
              !collectionModeRef.current &&
              !activeTrack.isBuiltIn &&
              ((cfg.shuffleEnabled && cfg.smartShuffleEnabled) ||
                (workingQueue.length <= 2 && (cfg.shuffleEnabled || cfg.repeatMode === 'all')))));

        if (isFlow) {
          const fresh = buildFlowRanking(activeTrack ? [activeTrack.id] : []);
          if (fresh.length > 0) {
            const expanded = [...workingQueue, ...fresh];
            workingQueue = expanded;
            setQueueIds(expanded);
            stateRef.current.queueIds = expanded;
            nextIdx = q.length;
          } else {
            nextIdx = 0;
          }
        } else if (shouldAutoplayExtend && activeTrack) {
          const seed = activeTrack;
          const excludeIds = new Set<string>([...workingQueue, ...banned]);
          const excludeTitles = new Set<string>(
            workingQueue
              .map((id) => {
                const tr = map[id];
                return tr ? canonicalTrackTitle(tr.title, tr.artist) : '';
              })
              .filter(Boolean)
          );
          cancelPendingAdvance();
          const seq = advanceSeqRef.current;
          const controller = new AbortController();
          advanceAbortRef.current = controller;
          setSmartShuffleLoading(true);
          const fetchEndFor = (from: Track) =>
            getRecommendedTracks({
              userId: stateRef.current.telemetryUserId,
              currentTrackId: from.id,
              currentTrack: from,
              previousTrack: seed,
              excludeTrackIds: [...excludeIds],
              excludeTrackTitles: [...excludeTitles],
              limit: 10,
              historyTracks: Object.values(stateRef.current.tracksById),
              queueMode: stateRef.current.settings.queueMode,
              signal: controller.signal,
            });
          // Same rule as the background extension: stay with the song the user chose; only when its radio has run dry
          // follow the playing song's own radio. (Seeding from the last song alone made the queue drift into a new one.)
          const chosen = radioSeedTrackRef.current;
          const anchoredEnd = chosen && seed.isSmartPick && chosen.id !== seed.id ? chosen : null;
          const isEndCompatibleWithAnchor = (candidate: Track): boolean =>
            !anchoredEnd ||
            stateRef.current.settings.queueMode === 'explore' ||
            isTrackCompatibleWithAnchor(anchoredEnd, candidate);
          void (async () => {
            let found = anchoredEnd ? await fetchEndFor(anchoredEnd) : [];
            let fetchedEndOwn = false;
            const endSeedCompatible = !anchoredEnd || isEndCompatibleWithAnchor(seed);
            if (
              anchoredEnd &&
              endSeedCompatible &&
              !controller.signal.aborted &&
              found.filter((t) => t.fromRadio).length < 3
            ) {
              fetchedEndOwn = true;
              const ownAll = await fetchEndFor(seed);
              const ownCompat = ownAll.filter(isEndCompatibleWithAnchor);
              if (ownCompat.filter((t) => t.fromRadio).length > found.filter((t) => t.fromRadio).length) {
                found = ownCompat;
              } else if (found.length === 0) {
                found = ownCompat.length > 0 ? ownCompat : ownAll;
              }
            }
            if (found.length === 0 && !fetchedEndOwn && !controller.signal.aborted) {
              found = await fetchEndFor(seed);
            }
            return found;
          })()
            .then(async (recs) => {
              if (seq !== advanceSeqRef.current || controller.signal.aborted) return;
              let resolvedRecs = recs;
              if (resolvedRecs.length === 0 && !seed.isBuiltIn) {
                const station = await fetchStationMixFast(`${seed.artist} Hits`, controller.signal).catch(() => []);
                if (seq !== advanceSeqRef.current || controller.signal.aborted) return;
                resolvedRecs = dedupeCanonicalTracks(station, {
                  seedTrack: seed,
                  excludeTrackIds: excludeIds,
                  excludeTrackTitles: excludeTitles,
                  suppressChannelStemSpam: true,
                });
              }
              if (resolvedRecs.length === 0) {
                resolvedRecs = stateRef.current.tracks
                  .filter((t) => !excludeIds.has(t.id) && !stateRef.current.bannedIds.includes(t.id))
                  .slice(0, 8);
              }
              if (seq !== advanceSeqRef.current || controller.signal.aborted) return;
              if (resolvedRecs.length > 0) {
                const existingTracks = stateRef.current.queueIds
                  .map((id) => stateRef.current.tracksById[id])
                  .filter((t): t is Track => Boolean(t));
                const aurisFiltered = extendQueueBatch(
                  existingTracks,
                  resolvedRecs,
                  10,
                  chosen ?? seed
                );
                const finalRecs = aurisFiltered.length > 0 ? aurisFiltered : resolvedRecs;
                const newMap: Record<string, Track> = {};
                const seedLabel = (chosen ?? seed).title;
                for (const r of finalRecs) {
                  newMap[r.id] =
                    r.isBuiltIn || r.isSmartPick
                      ? r
                      : { ...r, isSmartPick: true, smartSeedTitle: seedLabel };
                }
                setOnlineTracksMap((prev) => ({ ...prev, ...newMap }));
                mergeOnlineIntoStateRef(newMap);
                const newIds = finalRecs
                  .map((r) => r.id)
                  .filter((id) => !stateRef.current.queueIds.includes(id));
                if (newIds.length > 0) {
                  const expanded = [...stateRef.current.queueIds, ...newIds];
                  setQueueIds(expanded);
                  stateRef.current.queueIds = expanded;
                  void playAtQueueIndex(expanded.length - newIds.length, false);
                  return;
                }
              }
              if (stateRef.current.settings.repeatMode === 'all') {
                void playAtQueueIndex(0, useCrossfade);
              } else {
                setIsPlaying(false);
              }
            })
            .catch(() => {
              if (seq !== advanceSeqRef.current || controller.signal.aborted) return;
              if (stateRef.current.settings.repeatMode === 'all') {
                void playAtQueueIndex(0, useCrossfade);
              } else {
                setIsPlaying(false);
              }
            })
            .finally(() => {
              if (seq === advanceSeqRef.current) {
                setSmartShuffleLoading(false);
                if (advanceAbortRef.current === controller) {
                  advanceAbortRef.current = null;
                }
              }
            });
          return;
        } else if (cfg.shuffleEnabled && workingQueue.length > 1) {
          // Ensure every song in the queue/playlist plays once before reshuffling or stopping
          const unplayed = workingQueue.filter(
            (id) => !playedInCycleRef.current.has(id) && id !== activeTrack?.id
          );
          if (unplayed.length > 0) {
            const playedSoFar = workingQueue.filter((id) => !unplayed.includes(id));
            const shuffledRemaining = smartShuffleIds(
              unplayed,
              map,
              stateRef.current.recentIds,
              activeTrack?.id
            );
            const nextQueue = [...playedSoFar, ...shuffledRemaining];
            workingQueue = nextQueue;
            setQueueIds(nextQueue);
            stateRef.current.queueIds = nextQueue;
            nextIdx = playedSoFar.length;
          } else if (cfg.repeatMode === 'all') {
            playedInCycleRef.current.clear();
            const reshuffled = smartShuffleIds(
              workingQueue,
              map,
              stateRef.current.recentIds,
              activeTrack?.id
            );
            if (activeTrack && reshuffled[0] === activeTrack.id && reshuffled.length > 1) {
              [reshuffled[0], reshuffled[reshuffled.length - 1]] = [
                reshuffled[reshuffled.length - 1],
                reshuffled[0],
              ];
            }
            workingQueue = reshuffled;
            setQueueIds(reshuffled);
            stateRef.current.queueIds = reshuffled;
            nextIdx = 0;
          } else {
            setIsPlaying(false);
            return;
          }
        } else if (cfg.repeatMode === 'all') {
          playedInCycleRef.current.clear();
          nextIdx = 0;
        } else {
          setIsPlaying(false);
          return;
        }
      }

      // Avoid cutting current song 4s early for a YouTube iframe-only track during automix
      const targetTrack = map[workingQueue[nextIdx]];
      const safeCrossfade = useCrossfade && !(targetTrack?.ytVideoId && !targetTrack?.audioUrl);
      void playAtQueueIndex(nextIdx, safeCrossfade);
    },
    [buildFlowRanking, cancelPendingAdvance, mergeOnlineIntoStateRef, playAtQueueIndex, showToast]
  );

  const handlePrev = useCallback(() => {
    const { currentIndex: idx, queueIds: q } = stateRef.current;
    const activePos = usingHiddenYtRef.current
      ? hiddenYtRef.current?.getCurrentTime() ?? stateRef.current.currentTime
      : dspPipeline.getCurrentTime();
    if (activePos > 3) {
      if (usingHiddenYtRef.current) {
        hiddenYtRef.current?.seekTo(0);
      } else {
        dspPipeline.seek(0);
      }
      stateRef.current.currentTime = 0;
      setCurrentTime(0);
      persistCurrentPlaybackState(0);
      return;
    }
    if (q.length === 0) return;
    const prevIdx = idx > 0 ? idx - 1 : q.length - 1;
    void playAtQueueIndex(prevIdx, false);
  }, [persistCurrentPlaybackState, playAtQueueIndex]);

  const shortStreamGuardRef = useRef('');
  const recoveryFnRef = useRef<((source: 'dsp' | 'yt', errMsg?: string) => Promise<void>) | null>(null);

  const handleEngineTimeUpdate = useCallback(
    (time: number, dur: number, allowAutomix: boolean) => {
        stateRef.current.currentTime = time;
        // A 30 s preview clip standing in for a full song: look for the real stream once per song.
        if (dur > 0 && dur < 45 && !usingHiddenYtRef.current) {
          const { queueIds: gq, currentIndex: gi, tracksById: gm } = stateRef.current;
          const gt = gi >= 0 && gq[gi] ? gm[gq[gi]] : undefined;
          if (gt && !gt.isBuiltIn && gt.duration > 100 && shortStreamGuardRef.current !== gt.id) {
            shortStreamGuardRef.current = gt.id;
            void recoveryFnRef.current?.('dsp');
          }
        }
        {
          const { queueIds: lq, currentIndex: li, tracksById: lm } = stateRef.current;
          const lt = li >= 0 && lq[li] ? lm[lq[li]] : undefined;
          dspPipeline.setTrackLoudness(getLoudnessDbFor(lt?.ytVideoId));
        }
        const isPageHidden = typeof document !== 'undefined' && document.hidden;
        if (!isPageHidden && (Math.abs(time - lastUiTimeRef.current) >= 0.45 || time === 0)) {
          lastUiTimeRef.current = time;
          setCurrentTime(time);
        }
        if (!isPageHidden && dur > 0) setDuration(dur);

        const nowMsTick = Date.now();
        if (nowMsTick - lastPlaybackSaveRef.current >= 2000) {
          lastPlaybackSaveRef.current = nowMsTick;
          persistCurrentPlaybackState(time);
        }
        if (nowMsTick - lastMediaPosSyncRef.current >= 4000 && dur > 0 && Number.isFinite(dur)) {
          lastMediaPosSyncRef.current = nowMsTick;
          const nativeBridge = (
            window as unknown as {
              SrnNative?: {
                updateMediaSession?: (
                  title: string,
                  artist: string,
                  album: string,
                  coverUrl: string,
                  isPlaying: boolean,
                  positionMs: number,
                  durationMs: number,
                  playbackRate: number
                ) => void;
              };
            }
          ).SrnNative;
          const activeTrack =
            stateRef.current.currentIndex >= 0
              ? stateRef.current.tracksById[stateRef.current.queueIds[stateRef.current.currentIndex]]
              : undefined;
          if (nativeBridge?.updateMediaSession && activeTrack) {
            nativeBridge.updateMediaSession(
              activeTrack.title,
              activeTrack.artist,
              activeTrack.album || 'SRN',
              resolvedMediaArtworkRef.current || activeTrack.coverUrl || '',
              stateRef.current.isPlaying,
              Math.round(Math.max(0, time) * 1000),
              Math.round(dur * 1000),
              stateRef.current.settings.playbackRate || 1
            );
          } else if (
            'mediaSession' in navigator &&
            typeof navigator.mediaSession.setPositionState === 'function'
          ) {
            try {
              navigator.mediaSession.setPositionState({
                duration: dur,
                playbackRate: stateRef.current.settings.playbackRate || 1,
                position: Math.max(0, Math.min(dur, time)),
              });
            } catch {}
          }
        }

        const {
          settings: cfg,
          currentIndex: idx,
          queueIds: q,
          isPlaying: playing,
        } = stateRef.current;

        // Accumulate listening seconds in memory and flush to React/localStorage every 10s
        if (playing && idx >= 0 && q[idx]) {
          const trackId = q[idx];
          const delta = time - lastTimeTickRef.current;
          if (delta > 0 && delta < 1.5) {
            pendingSecondsRef.current[trackId] = (pendingSecondsRef.current[trackId] ?? 0) + delta;
            const progress = completionProgressRef.current;
            if (progress.trackId === trackId && !progress.completed) {
              progress.seconds += delta;
              if (dur > 0 && progress.seconds >= dur * 0.75) {
                progress.completed = true;
                recordPlaybackEvent(progress.userId, trackId, 'play_completed');
              }
            }
          }
          lastTimeTickRef.current = time;

          const nowMs = Date.now();
          if (nowMs - lastStatsFlushRef.current >= 10000) {
            lastStatsFlushRef.current = nowMs;
            const pending = pendingSecondsRef.current;
            pendingSecondsRef.current = {};
            const entries = Object.entries(pending);
            if (entries.length > 0) {
              setFlowStats((prev) => {
                const next = { ...prev };
                for (const [id, secs] of entries) {
                  const existing = next[id] ?? {
                    plays: 0,
                    skips: 0,
                    lastPlayedAt: nowMs,
                    totalSecondsListened: 0,
                  };
                  next[id] = {
                    ...existing,
                    totalSecondsListened: existing.totalSecondsListened + secs,
                  };
                }
                saveFlowStats(next);
                return next;
              });
            }
          }
        }

        // ListenBrainz single scrobble at >= 40% or >= 30s
        if (
          playing &&
          idx >= 0 &&
          q[idx] &&
          cfg.listenBrainzToken.trim() &&
          scrobbledTrackRef.current !== q[idx] &&
          dur > 10 &&
          (time >= Math.min(dur * 0.4, 30))
        ) {
          const t = stateRef.current.tracksById[q[idx]];
          if (t) {
            scrobbledTrackRef.current = q[idx];
            void submitListenBrainz(cfg.listenBrainzToken, t, 'single', Date.now());
          }
        }

        // Dual-deck Automix trigger (never cut Repeat One, Sleep After Track, or unextended queue-end)
        const hasImmediateNext =
          idx + 1 < q.length || cfg.repeatMode === 'all' || stateRef.current.flowActive;
        if (
          allowAutomix &&
          cfg.automixEnabled &&
          cfg.repeatMode !== 'one' &&
          !sleepAfterTrackRef.current &&
          playing &&
          dur > cfg.automixDuration + 2 &&
          dur - time <= cfg.automixDuration &&
          // A new song must have really played first: stale time/duration from the previous deck must not skip it.
          time > 3 &&
          Date.now() - trackStartedAtRef.current > 4000 &&
          crossfadeTriggeredForIndexRef.current !== idx &&
          hasImmediateNext
        ) {
          crossfadeTriggeredForIndexRef.current = idx;
          advanceNext(true, false);
        }
    },
    [advanceNext, persistCurrentPlaybackState]
  );

  const handlePlaybackFailureRecovery = useCallback(
    async (source: 'dsp' | 'yt', errMsg?: string) => {
      const seqAtError = playbackSeqRef.current;
      const { queueIds: q, currentIndex: idx, tracksById: map, settings: cfg } = stateRef.current;
      const track = idx >= 0 && q[idx] ? map[q[idx]] : undefined;
      const isStale = () =>
        playbackSeqRef.current !== seqAtError ||
        stateRef.current.currentIndex !== idx ||
        stateRef.current.queueIds[idx] !== track?.id;

      const attemptKey = `${seqAtError}:${idx}:${track?.id ?? ''}`;
      if (track && !track.isBuiltIn && errorRecoveryForKeyRef.current !== attemptKey) {
        errorRecoveryForKeyRef.current = attemptKey;
        const resumeAt = stateRef.current.currentTime > 1 ? stateRef.current.currentTime : undefined;
        const controller = new AbortController();
        playbackAbortRef.current = controller;

        if (source === 'dsp') {
          invalidateCachedStreamUrl(track.ytVideoId);
          const altUrl = await resolveAlternateTrackStream(track, controller.signal).catch(() => null);
          if (isStale()) return;
          if (altUrl && altUrl !== track.audioUrl) {
            try {
              const updatedTrack = { ...track, audioUrl: altUrl };
              setOnlineTracksMap((prev) => ({ ...prev, [track.id]: updatedTrack }));
              stateRef.current.tracksById[track.id] = updatedTrack;
              await dspPipeline.loadAndPlay(altUrl, true, controller.signal);
              if (isStale()) return;
              setIsBuffering(false);
              setIsPlaying(true);
              if (resumeAt !== undefined) dspPipeline.seek(resumeAt);
              return;
            } catch {
              if (isStale()) return;
            }
          }
          if (track.ytVideoId) {
            setIsBuffering(true);
            dspPipeline.stopAll();
            usingHiddenYtRef.current = true;
            hiddenYtRef.current?.setVolume(cfg.volume, cfg.muted);
            hiddenYtRef.current?.setPlaybackRate(cfg.playbackRate);
            hiddenYtRef.current?.loadVideo(track.ytVideoId, resumeAt ?? 0);
            return;
          }
        }

        const recovered = await resolveAlternateTrackSource(track, controller.signal).catch(() => null);
        if (isStale()) return;
        if (recovered?.audioUrl) {
          try {
            const updatedTrack = {
              ...track,
              audioUrl: recovered.audioUrl,
              ytVideoId: recovered.ytVideoId ?? track.ytVideoId,
            };
            setOnlineTracksMap((prev) => ({ ...prev, [track.id]: updatedTrack }));
            stateRef.current.tracksById[track.id] = updatedTrack;
            usingHiddenYtRef.current = false;
            hiddenYtRef.current?.stop();
            await dspPipeline.loadAndPlay(recovered.audioUrl, true, controller.signal);
            if (isStale()) return;
            setIsBuffering(false);
            setIsPlaying(true);
            if (resumeAt !== undefined) dspPipeline.seek(resumeAt);
            return;
          } catch {
            if (isStale()) return;
          }
        } else if (recovered?.ytVideoId && recovered.ytVideoId !== track.ytVideoId) {
          setIsBuffering(true);
          dspPipeline.stopAll();
          usingHiddenYtRef.current = true;
          const updatedTrack = { ...track, ytVideoId: recovered.ytVideoId };
          setOnlineTracksMap((prev) => ({ ...prev, [track.id]: updatedTrack }));
          stateRef.current.tracksById[track.id] = updatedTrack;
          hiddenYtRef.current?.setVolume(cfg.volume, cfg.muted);
          hiddenYtRef.current?.setPlaybackRate(cfg.playbackRate);
          hiddenYtRef.current?.loadVideo(recovered.ytVideoId, resumeAt ?? 0);
          return;
        }
      }

      if (isStale()) return;
      setIsBuffering(false);
      if (errMsg) showToast(errMsg);
      if (idx >= 0 && idx + 1 < q.length) {
        void playAtQueueIndex(idx + 1, false, undefined, 1);
      } else if (
        cfg.repeatMode !== 'one' &&
        (stateRef.current.flowActive || cfg.autoplaySimilar || (cfg.repeatMode === 'all' && q.length > 1))
      ) {
        advanceNext(false, false);
      } else {
        setIsPlaying(false);
      }
    },
    [advanceNext, playAtQueueIndex, showToast]
  );

  recoveryFnRef.current = handlePlaybackFailureRecovery;

  // A cover that failed to load everywhere: look the song's official cover up and replace it for good.
  useEffect(() => {
    const tried = new Set<string>();
    const onFailed = (event: Event) => {
      const src = (event as CustomEvent<{ src?: string }>).detail?.src;
      if (!src || src.startsWith('data:') || tried.has(src)) return;
      tried.add(src);
      const key = coverIdentityKey(src);
      const matches = Object.values(stateRef.current.tracksById)
        .filter((t) => !t.isBuiltIn && t.coverUrl && !t.coverUrl.startsWith('data:') && coverIdentityKey(t.coverUrl) === key)
        .slice(0, 6);
      for (const t of matches) {
        void findCoverFor(t).then((fresh) => {
          if (!fresh || fresh === t.coverUrl) return;
          const updated = { ...(stateRef.current.tracksById[t.id] ?? t), coverUrl: fresh };
          stateRef.current.tracksById[t.id] = updated;
          setOnlineTracksMap((prev) => (prev[t.id] ? { ...prev, [t.id]: updated } : prev));
        });
      }
    };
    window.addEventListener('srn-cover-failed', onFailed);
    return () => window.removeEventListener('srn-cover-failed', onFailed);
  }, []);

  // Bind DSP pipeline callbacks once
  useEffect(() => {
    dspPipeline.setCallbacks({
      onTimeUpdate: (time, dur) => {
        handleEngineTimeUpdate(time, dur, true);
      },
      onEnded: () => {
        setIsBuffering(false);
        // 'ended' within seconds of starting a long song = broken/truncated stream, not a finished song:
        // recover (alternate stream) instead of racing through the rest of the queue.
        const st = stateRef.current;
        const cur = st.currentIndex >= 0 ? st.tracksById[st.queueIds[st.currentIndex]] : undefined;
        if (
          cur &&
          !cur.isBuiltIn &&
          cur.duration > 90 &&
          Date.now() - trackStartedAtRef.current < 8000 &&
          st.currentTime < 20 &&
          (st.settings.repeatMode !== 'one')
        ) {
          void recoveryFnRef.current?.('dsp');
          return;
        }
        advanceNext(false, false);
      },
      onBufferingChange: (buf) => {
        setIsBuffering(buf);
      },
      onError: (err) => {
        setIsBuffering(false);
        void handlePlaybackFailureRecovery('dsp', err);
      },
    });
  }, [advanceNext, handleEngineTimeUpdate, handlePlaybackFailureRecovery]);

  const handleTogglePlay = useCallback(async () => {
    if (!currentTrack) {
      if (queueIds.length > 0) await playAtQueueIndex(0);
      return;
    }
    if (usingHiddenYtRef.current && currentTrack.ytVideoId) {
      if (isPlaying) {
        hiddenYtRef.current?.pause();
        setIsPlaying(false);
        persistCurrentPlaybackState();
      } else {
        hiddenYtRef.current?.play();
        setIsPlaying(true);
      }
      return;
    }
    if (isPlaying) {
      dspPipeline.pause();
      setIsPlaying(false);
      persistCurrentPlaybackState();
    } else {
      const resumeAt = stateRef.current.currentTime > 0.5 ? stateRef.current.currentTime : undefined;
      if (!dspPipeline.hasActiveSource()) {
        await playAtQueueIndex(currentIndex >= 0 ? currentIndex : 0, false, resumeAt);
      } else {
        try {
          await dspPipeline.play();
          setIsPlaying(true);
        } catch {
          await playAtQueueIndex(currentIndex >= 0 ? currentIndex : 0, false, resumeAt);
        }
      }
    }
  }, [currentIndex, currentTrack, isPlaying, persistCurrentPlaybackState, playAtQueueIndex, queueIds.length]);

  const weaveSmartShuffleForTrack = useCallback(
    async (seedTrack: Track, force = false) => {
      if (!force && smartSeedRef.current === seedTrack.id) return;
      smartSeedRef.current = seedTrack.id;
      radioSeedTrackRef.current = seedTrack;
      setSmartShuffleLoading(true);
      try {
        const {
          queueIds: curQ,
          currentIndex: curIdx,
          tracksById: map,
          bannedIds: banned,
        } = stateRef.current;

        // Keep played history + current track + user's non-smart upcoming tracks
        const safeIdx = Math.max(0, curIdx);
        const head = curQ.slice(0, safeIdx + 1);
        const upcomingUserIds = curQ
          .slice(safeIdx + 1)
          .filter((id) => !map[id]?.isSmartPick && !banned.includes(id));

        const excludeIds = new Set<string>([...head, ...upcomingUserIds, ...banned]);
        const excludeTitles = new Set<string>(
          [...head, ...upcomingUserIds]
            .map((id) => {
              const tr = map[id];
              return tr ? canonicalTrackTitle(tr.title, tr.artist) : '';
            })
            .filter(Boolean)
        );

        const recs = await getRecommendedTracks({
          userId: stateRef.current.telemetryUserId,
          currentTrackId: seedTrack.id,
          currentTrack: seedTrack,
          previousTrack: seedTrack,
          excludeTrackIds: [...excludeIds],
          excludeTrackTitles: [...excludeTitles],
          limit: 12,
          historyTracks: Object.values(stateRef.current.tracksById),
          queueMode: stateRef.current.settings.queueMode,
        });
        if (recs.length === 0) {
          smartSeedRef.current = null;
          if (force) showToast('Could not find similar tracks right now');
          return;
        }

        // Re-check current state after async fetch so we never clobber a manual queue change
        const latest = stateRef.current;
        if (!force && (!latest.settings.shuffleEnabled || !latest.settings.smartShuffleEnabled)) return;
        const latestIdx = Math.max(0, latest.currentIndex);
        const activeId = latest.queueIds[latestIdx];
        if (activeId && activeId !== seedTrack.id && radioSeedTrackRef.current?.id !== seedTrack.id) {
          return;
        }

        const newMapEntries: Record<string, Track> = {};
        for (const r of recs) newMapEntries[r.id] = r;
        setOnlineTracksMap((prev) => ({ ...prev, ...newMapEntries }));
        mergeOnlineIntoStateRef(newMapEntries);

        const latestHead = latest.queueIds.slice(0, latestIdx + 1);
        const latestUserTail = latest.queueIds
          .slice(latestIdx + 1)
          .filter((id) => !stateRef.current.tracksById[id]?.isSmartPick && !latest.bannedIds.includes(id));

        // Weave Smart Shuffle recommendations into Up Next without dropping user-queued tracks
        const wovenTail: string[] = [];
        const smartSeen = new Set<string>([...latestHead, ...latestUserTail]);
        const smartIds = recs.map((r) => r.id).filter((id) => {
          if (smartSeen.has(id)) return false;
          smartSeen.add(id);
          return true;
        });
        let u = 0;
        let s = 0;
        while (u < latestUserTail.length || s < smartIds.length) {
          if (s < smartIds.length) wovenTail.push(smartIds[s++]);
          if (u < latestUserTail.length) wovenTail.push(latestUserTail[u++]);
          if (s < smartIds.length) wovenTail.push(smartIds[s++]);
          if (u < latestUserTail.length) wovenTail.push(latestUserTail[u++]);
        }

        const nextQ = [...latestHead, ...wovenTail];
        stateRef.current.queueIds = nextQ;
        setQueueIds(nextQ);
      } catch (error) {
        smartSeedRef.current = null;
        console.warn('Could not load Smart Shuffle recommendations', error);
        showToast('Smart Shuffle recommendations could not be loaded');
      } finally {
        setSmartShuffleLoading(false);
      }
    },
    [mergeOnlineIntoStateRef, showToast]
  );

  const extendSmartQueueForTrack = useCallback(async (seedTrack: Track) => {
    if (extendingQueueRef.current) return;
    extendingQueueRef.current = true;
    const anchorTrack = radioSeedTrackRef.current;
    const anchored =
      anchorTrack && seedTrack.isSmartPick && anchorTrack.id !== seedTrack.id ? anchorTrack : null;
    const expectedSeedId = anchored?.id ?? seedTrack.id;
    try {
      const { queueIds: curQ, tracksById: map, bannedIds: banned } = stateRef.current;
      const tailTrack = curQ.length > 0 ? map[curQ[curQ.length - 1]] : undefined;
      const excludeIds = new Set<string>([...curQ, ...banned]);
      const excludeTitles = new Set<string>(
        curQ
          .map((id) => {
            const tr = map[id];
            return tr ? canonicalTrackTitle(tr.title, tr.artist) : '';
          })
          .filter(Boolean)
      );
      const fetchFor = (seed: Track) =>
        getRecommendedTracks({
          userId: stateRef.current.telemetryUserId,
          currentTrackId: seed.id,
          currentTrack: seed,
          previousTrack: tailTrack ?? seed,
          excludeTrackIds: [...excludeIds],
          excludeTrackTitles: [...excludeTitles],
          limit: 10,
          historyTracks: Object.values(stateRef.current.tracksById),
          queueMode: stateRef.current.settings.queueMode,
        });
      // Stay anchored to the song the user actually chose: when the playing song is itself a smart pick,
      // extend from the chosen song first, so a long autoplay does not drift away song by song.
      const isCompatibleWithAnchor = (candidate: Track): boolean =>
        !anchored ||
        stateRef.current.settings.queueMode === 'explore' ||
        isTrackCompatibleWithAnchor(anchored, candidate);
      let recs = anchored ? await fetchFor(anchored) : [];
      // Stay anchored to the chosen song unless its radio has nearly run dry (< 3 radio tracks left).
      // Never fall back to an incompatible-scene collab song (e.g. a pop singer feat. a rapper).
      let fetchedOwn = false;
      const seedTrackCompatible = !anchored || isCompatibleWithAnchor(seedTrack);
      if (anchored && seedTrackCompatible && recs.filter((t) => t.fromRadio).length < 3) {
        fetchedOwn = true;
        const ownAll = await fetchFor(seedTrack);
        const ownCompat = ownAll.filter(isCompatibleWithAnchor);
        if (ownCompat.filter((t) => t.fromRadio).length > recs.filter((t) => t.fromRadio).length) {
          recs = ownCompat;
        } else if (recs.length === 0) {
          recs = ownCompat.length > 0 ? ownCompat : ownAll;
        }
      }
      if (recs.length === 0 && !fetchedOwn) recs = await fetchFor(seedTrack);
      // Only merge the last queued song's radio when very few radio picks remain (< 3) and it matches the anchor.
      if (
        recs.filter((t) => t.fromRadio).length < 3 &&
        tailTrack &&
        tailTrack.id !== seedTrack.id &&
        tailTrack.id !== anchored?.id &&
        !tailTrack.isBuiltIn &&
        (!anchored || isCompatibleWithAnchor(tailTrack))
      ) {
        const more = (await fetchFor(tailTrack).catch(() => [] as Track[])).filter(isCompatibleWithAnchor);
        const seen = new Set(recs.map((t) => t.id));
        recs = [...recs.filter((t) => t.fromRadio), ...more.filter((t) => t.fromRadio && !seen.has(t.id)), ...recs.filter((t) => !t.fromRadio)];
      }
      if (recs.length === 0) return;

      const latest = stateRef.current;
      const smartShuffleActive =
        latest.settings.shuffleEnabled &&
        latest.settings.smartShuffleEnabled &&
        !playlistModeRef.current &&
        !collectionModeRef.current;
      const autoplayActive =
        latest.settings.autoplaySimilar &&
        !playlistModeRef.current &&
        latest.settings.repeatMode !== 'one';
      if (suppressAutoExtendRef.current || (!smartShuffleActive && !autoplayActive)) return;
      const latestCur = latest.tracksById[latest.queueIds[latest.currentIndex]];
      const latestAnchor = radioSeedTrackRef.current;
      const latestSeedId =
        latestCur?.isSmartPick && latestAnchor ? latestAnchor.id : latestCur?.id;
      if (latestSeedId && latestSeedId !== expectedSeedId) return;

      const existingTitles = latest.queueIds
        .map((id) => {
          const tr = latest.tracksById[id];
          return tr ? canonicalTrackTitle(tr.title, tr.artist) : '';
        })
        .filter(Boolean);
      const dedupedRaw = dedupeCanonicalTracks(recs, {
        seedTrack,
        excludeTrackIds: latest.queueIds,
        excludeTrackTitles: existingTitles,
        suppressChannelStemSpam: true,
      });
      // Auris-style QueueBuilder.extend: de-dupe across audio/video cuts and reordered credits,
      // prefer catalogue audio over music videos, and enforce per-batch artist caps (4 seed, 2 peers).
      const existingTracks = latest.queueIds
        .map((id) => latest.tracksById[id])
        .filter((t): t is Track => Boolean(t));
      const aurisPicked = extendQueueBatch(existingTracks, dedupedRaw, 10, anchorTrack ?? seedTrack);
      const dedupedRecs = aurisPicked.length > 0 ? aurisPicked : dedupedRaw.slice(0, 3);
      if (dedupedRecs.length === 0) return;

      const newMap: Record<string, Track> = {};
      const seedLabel = (anchorTrack ?? seedTrack).title;
      for (const r of dedupedRecs) {
        newMap[r.id] =
          r.isBuiltIn || (r.isSmartPick && r.smartSeedTitle)
            ? r
            : { ...r, isSmartPick: true, smartSeedTitle: r.smartSeedTitle ?? seedLabel };
      }
      setOnlineTracksMap((prev) => ({ ...prev, ...newMap }));
      mergeOnlineIntoStateRef(newMap);

      const newIds = dedupedRecs.map((r) => r.id);
      const expanded = [...latest.queueIds, ...newIds];
      setQueueIds(expanded);
      stateRef.current.queueIds = expanded;
    } catch {
      // Silent background extend failure; advanceNext will retry at queue end
    } finally {
      extendingQueueRef.current = false;
    }
  }, [mergeOnlineIntoStateRef]);

  const handlePlayOnlineTrack = useCallback(
    (track: Track, contextTracks?: Track[], mode?: PlayOnlineMode) => {
      cancelPendingAdvance();
      setFlowActive(false);
      playlistModeRef.current = false;
      suppressAutoExtendRef.current = false;
      playedInCycleRef.current.clear();
      smartSeedRef.current = null;
      radioSeedTrackRef.current = track;

      const resolvedMode: PlayOnlineMode =
        mode ?? (contextTracks && contextTracks.length > 1 ? 'collection' : 'search');
      collectionModeRef.current = resolvedMode === 'collection';

      const batch = contextTracks && contextTracks.length > 0 ? contextTracks : [track];
      const newMapEntries: Record<string, Track> = { [track.id]: track };
      for (const t of batch) newMapEntries[t.id] = t;

      setOnlineTracksMap((prev) => ({ ...prev, ...newMapEntries }));
      mergeOnlineIntoStateRef(newMapEntries);

      const { shuffleEnabled, smartShuffleEnabled } = stateRef.current.settings;

      // When user plays a searched track or starts Song Radio with Smart Shuffle active, seed a fresh Spotify-style radio queue
      // A song picked from search results starts a radio queue from that song, always: the other search results are
      // not "songs like it" (searching "Lonely" returns twenty different songs called Lonely).
      if (resolvedMode === 'search' || (resolvedMode === 'radio' && !contextTracks && shuffleEnabled && smartShuffleEnabled)) {
        const nextQ = [track.id];
        stateRef.current.queueIds = nextQ;
        setQueueIds(nextQ);
        void playAtQueueIndex(0, false);
        void weaveSmartShuffleForTrack(track, true);
        return;
      }

      const rawRest = batch.filter((t) => t.id !== track.id).map((t) => t.id);
      const cappedRest = resolvedMode === 'artist' ? rawRest.slice(0, 10) : rawRest;
      const orderedRest = shuffleEnabled
        ? smartShuffleIds(cappedRest, stateRef.current.tracksById, stateRef.current.recentIds, track.id)
        : cappedRest;

      const fallbackIds =
        contextTracks && contextTracks.length > 0
          ? []
          : stateRef.current.queueIds.filter((id) => id !== track.id && !orderedRest.includes(id));

      const nextQ = [track.id, ...orderedRest, ...fallbackIds];
      stateRef.current.queueIds = nextQ;
      setQueueIds(nextQ);
      void playAtQueueIndex(0, false);

      if ((resolvedMode === 'artist' || resolvedMode === 'radio') && shuffleEnabled && smartShuffleEnabled) {
        void weaveSmartShuffleForTrack(track, true);
      }
    },
    [cancelPendingAdvance, mergeOnlineIntoStateRef, playAtQueueIndex, weaveSmartShuffleForTrack]
  );

  const handleStartSongRadio = useCallback(
    (track: Track) => {
      const nextRepeat = settings.repeatMode === 'off' ? 'all' : settings.repeatMode;
      updateSettings({
        shuffleEnabled: true,
        smartShuffleEnabled: true,
        repeatMode: nextRepeat,
      });
      stateRef.current.settings = {
        ...stateRef.current.settings,
        shuffleEnabled: true,
        smartShuffleEnabled: true,
        repeatMode: nextRepeat,
      };
      handlePlayOnlineTrack(track, undefined, 'radio');
      showToast(`Starting radio from "${track.title}" ✨`);
    },
    [handlePlayOnlineTrack, settings.repeatMode, showToast, updateSettings]
  );

  const handleShuffleOnlineTracks = useCallback(
    (list: Track[]) => {
      if (list.length === 0) return;
      cancelPendingAdvance();
      setFlowActive(false);
      playlistModeRef.current = false;
      collectionModeRef.current = false;
      suppressAutoExtendRef.current = false;
      playedInCycleRef.current.clear();
      smartSeedRef.current = null;
      const newMapEntries: Record<string, Track> = {};
      for (const t of list) newMapEntries[t.id] = t;
      setOnlineTracksMap((prev) => ({ ...prev, ...newMapEntries }));
      mergeOnlineIntoStateRef(newMapEntries);

      const shuffledIds = smartShuffle(list, stateRef.current.recentIds).map((track) => track.id);
      // Promote first track that already has a direct audioUrl so Vibe Stations start instantly
      const firstReadyIdx = shuffledIds.findIndex((id) => Boolean(newMapEntries[id]?.audioUrl));
      if (firstReadyIdx > 0) {
        const readyId = shuffledIds[firstReadyIdx];
        shuffledIds.splice(firstReadyIdx, 1);
        shuffledIds.unshift(readyId);
      }

      const seedTrack = newMapEntries[shuffledIds[0]] ?? list[0];
      radioSeedTrackRef.current = seedTrack;

      const keepSmart = stateRef.current.settings.shuffleEnabled
        ? stateRef.current.settings.smartShuffleEnabled
        : true;
      updateSettings({
        shuffleEnabled: true,
        smartShuffleEnabled: keepSmart,
        repeatMode: 'all',
      });
      setQueueIds(shuffledIds);
      stateRef.current.queueIds = shuffledIds;
      void playAtQueueIndex(0, false);
      if (keepSmart && seedTrack && list.length <= 15) {
        void weaveSmartShuffleForTrack(seedTrack, true);
        showToast(`Smart Shuffle ✨ Radio from "${seedTrack.title}"`);
      } else {
        showToast(`Auto-Shuffling ${shuffledIds.length} songs`);
      }
    },
    [mergeOnlineIntoStateRef, playAtQueueIndex, showToast, updateSettings, weaveSmartShuffleForTrack]
  );

  // Auto-trigger Smart Shuffle recommendations for non-smart seed tracks and keep upcoming queue stocked
  useEffect(() => {
    if (!currentTrack || currentTrack.isBuiltIn) return;
    if (suppressAutoExtendRef.current || playlistModeRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const smartActive =
      settings.shuffleEnabled && settings.smartShuffleEnabled && !collectionModeRef.current;
    const autoplayActive = settings.autoplaySimilar && settings.repeatMode !== 'one';

    if (!smartActive && !autoplayActive) return;

    const remainingUpcoming = Math.max(0, queueIds.length - 1 - currentIndex);
    if (smartActive && !currentTrack.isSmartPick && smartSeedRef.current !== currentTrack.id) {
      const timer = setTimeout(() => {
        void weaveSmartShuffleForTrack(currentTrack, false);
      }, 200);
      return () => clearTimeout(timer);
    }

    if (remainingUpcoming <= (smartActive ? 3 : 1)) {
      const timer = setTimeout(() => {
        void extendSmartQueueForTrack(currentTrack);
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [
    currentIndex,
    currentTrack,
    extendSmartQueueForTrack,
    queueIds.length,
    settings.autoplaySimilar,
    settings.repeatMode,
    settings.shuffleEnabled,
    settings.smartShuffleEnabled,
    weaveSmartShuffleForTrack,
  ]);

  const handleToggleShuffle = useCallback(() => {
    // 1 tap from OFF turns on Smart Shuffle (Spotify-style online recommendations) immediately.
    // Cycle: Off -> Smart Shuffle ON -> Standard Shuffle ON -> Off
    const { settings: cfg, queueIds: prevQ, currentIndex: curIdx, tracksById: map, recentIds: recents } =
      stateRef.current;
    suppressAutoExtendRef.current = false;
    collectionModeRef.current = false;

    if (!cfg.shuffleEnabled) {
      updateSettings({
        shuffleEnabled: true,
        smartShuffleEnabled: true,
        repeatMode: cfg.repeatMode === 'off' ? 'all' : cfg.repeatMode,
      });
      const activeTrack = curIdx >= 0 ? map[prevQ[curIdx]] : undefined;
      if (activeTrack) {
        void weaveSmartShuffleForTrack(activeTrack, true);
        showToast(`Smart Shuffle ✨ Radio based on "${activeTrack.title}"`);
      } else {
        showToast('Smart Shuffle ✨ ON');
      }
    } else if (cfg.smartShuffleEnabled) {
      smartSeedRef.current = null;
      updateSettings({
        shuffleEnabled: true,
        smartShuffleEnabled: false,
        repeatMode: cfg.repeatMode === 'off' ? 'all' : cfg.repeatMode,
      });
      const head = curIdx >= 0 ? prevQ.slice(0, curIdx + 1) : [];
      const nonSmartTail = (curIdx >= 0 ? prevQ.slice(curIdx + 1) : prevQ).filter(
        (id) => !map[id]?.isSmartPick
      );
      const tail = smartShuffleIds(
        nonSmartTail,
        map,
        recents,
        curIdx >= 0 ? prevQ[curIdx] : undefined
      );
      const updated = [...head, ...tail];
      stateRef.current.queueIds = updated;
      setQueueIds(updated);
      showToast('Standard Shuffle ON');
    } else {
      smartSeedRef.current = null;
      updateSettings({ shuffleEnabled: false, smartShuffleEnabled: false });
      const head = curIdx >= 0 ? prevQ.slice(0, curIdx + 1) : [];
      const tail = (curIdx >= 0 ? prevQ.slice(curIdx + 1) : prevQ).filter(
        (id) => !map[id]?.isSmartPick
      );
      const updated = [...head, ...tail];
      stateRef.current.queueIds = updated;
      setQueueIds(updated);
      showToast('Shuffle OFF');
    }
  }, [showToast, updateSettings, weaveSmartShuffleForTrack]);

  const handleAddOnlineTrackToQueue = useCallback(
    (track: Track) => {
      suppressAutoExtendRef.current = false;
      const manualTrack: Track = track.isSmartPick
        ? { ...track, isSmartPick: false, smartSeedTitle: undefined }
        : track;
      setOnlineTracksMap((prev) => ({ ...prev, [manualTrack.id]: manualTrack }));
      mergeOnlineIntoStateRef({ [manualTrack.id]: manualTrack });
      const res = addToUserQueueState(
        stateRef.current.queueIds,
        stateRef.current.currentIndex,
        manualTrack.id,
        (id) => Boolean(stateRef.current.tracksById[id]?.isSmartPick)
      );
      stateRef.current.queueIds = res.queueIds;
      setQueueIds(res.queueIds);
      showToast(`Added "${manualTrack.title}" to Up Next`);
    },
    [mergeOnlineIntoStateRef, showToast]
  );

  const handlePlayNextTrack = useCallback(
    (track: Track) => {
      suppressAutoExtendRef.current = false;
      const manualTrack: Track = track.isSmartPick
        ? { ...track, isSmartPick: false, smartSeedTitle: undefined }
        : track;
      setOnlineTracksMap((prev) => ({ ...prev, [manualTrack.id]: manualTrack }));
      mergeOnlineIntoStateRef({ [manualTrack.id]: manualTrack });
      const res = playNextInQueueState(
        stateRef.current.queueIds,
        stateRef.current.currentIndex,
        manualTrack.id
      );
      stateRef.current.queueIds = res.queueIds;
      setQueueIds(res.queueIds);
      showToast(`"${manualTrack.title}" will play next`);
    },
    [mergeOnlineIntoStateRef, showToast]
  );

  const handlePlayTrack = useCallback(
    (trackId: string, seekTo?: number) => {
      cancelPendingAdvance();
      setFlowActive(false);
      playlistModeRef.current = false;
      collectionModeRef.current = false;
      suppressAutoExtendRef.current = false;
      playedInCycleRef.current.clear();
      smartSeedRef.current = null;
      radioSeedTrackRef.current = stateRef.current.tracksById[trackId] ?? null;
      const { shuffleEnabled: shuffleOn } = stateRef.current.settings;
      const currentQueue = stateRef.current.queueIds;
      const existingIdx = currentQueue.indexOf(trackId);
      if (existingIdx >= 0 && !shuffleOn) {
        void playAtQueueIndex(existingIdx, false, seekTo);
      } else {
        const rawPool =
          currentQueue.includes(trackId) && currentQueue.length > 1
            ? currentQueue.filter((id) => id !== trackId)
            : stateRef.current.tracks.filter((t) => t.id !== trackId).map((t) => t.id);
        const pool = shuffleOn
          ? smartShuffleIds(
              rawPool,
              stateRef.current.tracksById,
              stateRef.current.recentIds,
              trackId
            )
          : rawPool;
        const nextQ = [trackId, ...pool];
        stateRef.current.queueIds = nextQ;
        setQueueIds(nextQ);
        void playAtQueueIndex(0, false, seekTo);
      }
    },
    [cancelPendingAdvance, playAtQueueIndex]
  );

  const handlePlayTrackList = useCallback(
    (trackIds: string[], startIndex: number, shuffleAll = false) => {
      if (trackIds.length === 0) return;
      const map = stateRef.current.tracksById;
      // Keep every unique indexed track in the playlist in original order
      const seen = new Set<string>();
      const validIds: string[] = [];
      for (const id of trackIds) {
        if (!seen.has(id) && map[id]) {
          seen.add(id);
          validIds.push(id);
        }
      }
      if (validIds.length === 0) {
        showToast('No playable tracks found in this playlist');
        return;
      }

      cancelPendingAdvance();
      setFlowActive(false);
      playlistModeRef.current = true;
      collectionModeRef.current = false;
      suppressAutoExtendRef.current = false;
      smartSeedRef.current = null;
      radioSeedTrackRef.current = null;
      playedInCycleRef.current.clear();

      const requestedId = trackIds[Math.max(0, Math.min(trackIds.length - 1, startIndex))];
      const resolvedStartIdx = Math.max(0, validIds.indexOf(requestedId));
      const useShuffle = shuffleAll || stateRef.current.settings.shuffleEnabled;

      if (shuffleAll) {
        updateSettings({ shuffleEnabled: true, smartShuffleEnabled: false });
      }

      if (useShuffle && validIds.length >= 2) {
        let ordered: string[];
        if (shuffleAll) {
          ordered = smartShuffleIds(validIds, map, stateRef.current.recentIds);
        } else {
          const picked = validIds[resolvedStartIdx];
          const rest = smartShuffleIds(
            validIds.filter((id) => id !== picked),
            map,
            stateRef.current.recentIds,
            picked
          );
          ordered = [picked, ...rest];
        }
        setQueueIds(ordered);
        stateRef.current.queueIds = ordered;
        void playAtQueueIndex(0, false);
        return;
      }

      setQueueIds(validIds);
      stateRef.current.queueIds = validIds;
      void playAtQueueIndex(resolvedStartIdx, false);
    },
    [playAtQueueIndex, showToast, updateSettings]
  );

  const handleStartFlow = useCallback(() => {
    const ranked = buildFlowRanking();
    if (ranked.length === 0) {
      if (stateRef.current.tracks.length === 0) {
        showToast('Search any song in the world first to build your Flow Mix!');
        navigateTab('search');
      } else {
        showToast('All tracks are banned — reset banned tracks to start Flow.');
      }
      return;
    }
    cancelPendingAdvance();
    setFlowActive(true);
    playlistModeRef.current = false;
    collectionModeRef.current = false;
    suppressAutoExtendRef.current = false;
    smartSeedRef.current = null;
    radioSeedTrackRef.current = null;
    playedInCycleRef.current.clear();
    setQueueIds(ranked);
    stateRef.current.queueIds = ranked;
    void playAtQueueIndex(0, false);
    showToast(`Flow Mix started with ${ranked.length} adaptive tracks`);
  }, [buildFlowRanking, navigateTab, playAtQueueIndex, showToast]);

  const persistOnlineTrackMeta = useCallback((trackId: string) => {
    const t = stateRef.current.tracksById[trackId];
    if (!t || t.isBuiltIn) return;
    const saved = loadSavedOnlineTracks();
    saved[t.id] = t;
    saveSavedOnlineTracks(saved);
  }, []);

  const handleToggleLike = useCallback(
    (trackId: string) => {
      persistOnlineTrackMeta(trackId);
      if (!stateRef.current.favoriteIds.includes(trackId)) {
        recordPlaybackEvent(stateRef.current.telemetryUserId, trackId, 'like');
      }
      setFavoriteIds((prev) => {
        const exists = prev.includes(trackId);
        const next = exists ? prev.filter((id) => id !== trackId) : [...prev, trackId];
        saveFavorites(next);
        return next;
      });
    },
    [persistOnlineTrackMeta]
  );

  const handleBanTrack = useCallback(
    (trackId: string) => {
      setBannedIds((prev) => {
        if (prev.includes(trackId)) return prev;
        const next = [...prev, trackId];
        saveBanned(next);
        return next;
      });
      setFlowStats((prev) => {
        const st = prev[trackId] ?? { plays: 0, skips: 0, lastPlayedAt: 0, totalSecondsListened: 0 };
        const next = { ...prev, [trackId]: { ...st, skips: st.skips + 3 } };
        saveFlowStats(next);
        return next;
      });

      const curIdx = stateRef.current.currentIndex;
      const curQ = stateRef.current.queueIds;
      const { queueIds: filteredQueue, currentIndex: nextIdx, wasCurrent: isCurrent } =
        removeTrackIdFromQueueState(curQ, curIdx, trackId);

      stateRef.current.queueIds = filteredQueue;
      stateRef.current.currentIndex = nextIdx;
      setQueueIds(filteredQueue);
      if (nextIdx !== curIdx) {
        setCurrentIndex(nextIdx);
      }
      showToast('Track banned & down-ranked in Flow');

      if (isCurrent) {
        cancelPendingAdvance();
        if (nextIdx >= 0 && nextIdx < filteredQueue.length) {
          void playAtQueueIndex(nextIdx, false);
        } else if (stateRef.current.flowActive) {
          const fresh = buildFlowRanking([trackId]);
          if (fresh.length > 0) {
            const expanded = [...filteredQueue, ...fresh];
            stateRef.current.queueIds = expanded;
            setQueueIds(expanded);
            void playAtQueueIndex(filteredQueue.length, false);
          } else {
            dspPipeline.stopAll();
            hiddenYtRef.current?.stop();
            usingHiddenYtRef.current = false;
            setIsPlaying(false);
            stateRef.current.currentIndex = -1;
            setCurrentIndex(-1);
          }
        } else if (filteredQueue.length > 0 && stateRef.current.settings.repeatMode === 'all') {
          void playAtQueueIndex(0, false);
        } else {
          dspPipeline.stopAll();
          hiddenYtRef.current?.stop();
          usingHiddenYtRef.current = false;
          setIsPlaying(false);
          stateRef.current.currentIndex = -1;
          setCurrentIndex(-1);
        }
      }
    },
    [buildFlowRanking, playAtQueueIndex, showToast]
  );

  const handleUnbanAll = useCallback(() => {
    setBannedIds([]);
    saveBanned([]);
    showToast('Cleared all banned tracks');
  }, [showToast]);

  const handleAddToQueue = useCallback(
    (trackId: string) => {
      suppressAutoExtendRef.current = false;
      const existing = stateRef.current.tracksById[trackId];
      if (existing?.isSmartPick) {
        const manualTrack: Track = { ...existing, isSmartPick: false, smartSeedTitle: undefined };
        setOnlineTracksMap((prev) => (prev[trackId] ? { ...prev, [trackId]: manualTrack } : prev));
        stateRef.current.tracksById[trackId] = manualTrack;
      }
      const res = addToUserQueueState(
        stateRef.current.queueIds,
        stateRef.current.currentIndex,
        trackId,
        (id) => Boolean(stateRef.current.tracksById[id]?.isSmartPick)
      );
      stateRef.current.queueIds = res.queueIds;
      setQueueIds(res.queueIds);
      const t = stateRef.current.tracksById[trackId];
      if (t) showToast(`Added "${t.title}" to Up Next`);
    },
    [showToast]
  );

  const handleReorderQueue = useCallback((fromIdx: number, toIdx: number) => {
    const prevIdx = stateRef.current.currentIndex;
    const res = reorderQueueState(stateRef.current.queueIds, prevIdx, fromIdx, toIdx);
    stateRef.current.queueIds = res.queueIds;
    stateRef.current.currentIndex = res.currentIndex;
    setQueueIds(res.queueIds);
    if (res.currentIndex !== prevIdx) setCurrentIndex(res.currentIndex);
  }, []);

  const handleRemoveQueueIndex = useCallback((idx: number) => {
    const prevIdx = stateRef.current.currentIndex;
    const res = removeQueueIndexState(stateRef.current.queueIds, prevIdx, idx);
    stateRef.current.queueIds = res.queueIds;
    stateRef.current.currentIndex = res.currentIndex;
    setQueueIds(res.queueIds);
    if (res.currentIndex !== prevIdx) setCurrentIndex(res.currentIndex);
  }, []);

  const handleClearUpcoming = useCallback(() => {
    cancelPendingAdvance();
    suppressAutoExtendRef.current = true;
    const prevIdx = stateRef.current.currentIndex;
    const res = clearUpcomingState(stateRef.current.queueIds, prevIdx);
    stateRef.current.queueIds = res.queueIds;
    stateRef.current.currentIndex = res.currentIndex;
    setQueueIds(res.queueIds);
    if (res.currentIndex !== prevIdx) setCurrentIndex(res.currentIndex);
  }, [cancelPendingAdvance]);

  const handleShuffleUpcoming = useCallback(() => {
    const prevQ = stateRef.current.queueIds;
    const curIdx = stateRef.current.currentIndex;
    if (curIdx < 0 || curIdx >= prevQ.length - 1) return;
    suppressAutoExtendRef.current = false;
    const head = prevQ.slice(0, curIdx + 1);
    const rawTail = prevQ.slice(curIdx + 1);
    const tail = avoidIdentityShuffle(
      rawTail,
      smartShuffleIds(rawTail, stateRef.current.tracksById, stateRef.current.recentIds, prevQ[curIdx])
    );
    const updated = [...head, ...tail];
    stateRef.current.queueIds = updated;
    setQueueIds(updated);
  }, []);

  const handleSaveQueueAsPlaylist = useCallback(
    (name: string) => {
      const q = stateRef.current.queueIds;
      const curIdx = stateRef.current.currentIndex;
      const map = stateRef.current.tracksById;
      const start = Math.max(0, curIdx);
      const trackIds = Array.from(new Set(q.slice(start))).filter((id) => Boolean(map[id]));
      if (trackIds.length === 0) {
        showToast('There are no playable tracks in the queue to save');
        return;
      }

      const now = Date.now();
      const playlist: Playlist = {
        id: `pl-${safeUuid()}`,
        name: name.trim(),
        trackIds,
        createdAt: now,
        updatedAt: now,
      };
      const savedTracks = loadSavedOnlineTracks();
      for (const id of trackIds) {
        const track = map[id];
        if (track && !track.isBuiltIn) savedTracks[id] = track;
      }
      saveSavedOnlineTracks(savedTracks, trackIds);
      setPlaylists((prev) => {
        const next = [...prev, playlist];
        void saveAllPlaylists(next).catch(() => showToast('Could not save this playlist'));
        return next;
      });
      showToast(`Saved ${trackIds.length} tracks as "${playlist.name}"`);
    },
    [showToast]
  );

  const handleCycleSing = useCallback(() => {
    const order: AppSettings['singMode'][] = ['off', 'soft', 'instrumental'];
    const next = order[(order.indexOf(settings.singMode) + 1) % order.length];
    dspPipeline.setSingMode(next);
    updateSettings({ singMode: next });
  }, [settings.singMode, updateSettings]);

  const handleAttachLrcFile = useCallback(
    (trackId: string, rawLrc: string) => {
      const parsed = parseLrc(rawLrc);
      setTracks((prev) =>
        prev.map((t) => (t.id === trackId ? { ...t, rawLrc, lyrics: parsed } : t))
      );
      setOnlineTracksMap((prev) => {
        const existing = prev[trackId];
        if (!existing) return prev;
        return { ...prev, [trackId]: { ...existing, rawLrc, lyrics: parsed } };
      });
      const existingTrack = stateRef.current.tracksById[trackId];
      if (existingTrack) {
        const updated = { ...existingTrack, rawLrc, lyrics: parsed };
        stateRef.current.tracksById[trackId] = updated;
        if (!existingTrack.isBuiltIn && !existingTrack.id.startsWith('local-')) {
          const saved = loadSavedOnlineTracks();
          saved[trackId] = updated;
          saveSavedOnlineTracks(saved);
        }
      }
      void updateStoredTrackMeta(trackId, { rawLrc }).catch(() => {});
      showToast(`Attached ${parsed.length} synced lyric lines`);
    },
    [showToast]
  );

  const handleImportFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      setIsImporting(true);
      try {
        const lrcMap = new Map<string, string>();
        const audioFiles: File[] = [];

        for (const f of files) {
          const ext = f.name.split('.').pop()?.toLowerCase() || '';
          const base = f.name.replace(/\.[^/.]+$/, '').toLowerCase();
          if (ext === 'lrc') {
            lrcMap.set(base, await f.text());
          } else if (
            ['mp3', 'flac', 'wav', 'ogg', 'm4a', 'aac', 'opus'].includes(ext) ||
            f.type.startsWith('audio/')
          ) {
            audioFiles.push(f);
          }
        }

        // If user imported only .lrc files, try matching existing tracks by title/filename
        if (audioFiles.length === 0 && lrcMap.size > 0) {
          const fallbackRaw = Array.from(lrcMap.values())[0];
          const trackUpdates = new Map<string, Track>();
          for (const t of stateRef.current.tracks) {
            const key = t.title.toLowerCase();
            const raw = lrcMap.get(key) ?? fallbackRaw;
            if (raw && (lrcMap.has(key) || t.id === currentTrack?.id)) {
              const updated = { ...t, rawLrc: raw, lyrics: parseLrc(raw) };
              trackUpdates.set(t.id, updated);
              stateRef.current.tracksById[t.id] = updated;
              void updateStoredTrackMeta(t.id, { rawLrc: raw }).catch(() => {});
            }
          }
          const onlineUpdates: Record<string, Track> = {};
          for (const [id, t] of Object.entries(onlineTracksMap)) {
            if (trackUpdates.has(id)) continue;
            const key = t.title.toLowerCase();
            const raw = lrcMap.get(key) ?? fallbackRaw;
            if (raw && (lrcMap.has(key) || id === currentTrack?.id)) {
              const updated = { ...t, rawLrc: raw, lyrics: parseLrc(raw) };
              onlineUpdates[id] = updated;
              stateRef.current.tracksById[id] = updated;
            }
          }
          const matched = trackUpdates.size + Object.keys(onlineUpdates).length;
          if (trackUpdates.size > 0) {
            setTracks((prev) => prev.map((t) => trackUpdates.get(t.id) ?? t));
          }
          if (Object.keys(onlineUpdates).length > 0) {
            setOnlineTracksMap((prev) => ({ ...prev, ...onlineUpdates }));
          }
          showToast(matched > 0 ? `Loaded .LRC lyrics onto ${matched} track(s)` : 'No matching track for .LRC');
          return;
        }

        const newTracks: Track[] = [];
        const folderTrackMap = new Map<string, string[]>();

        for (const file of audioFiles) {
          const audioUrl = URL.createObjectURL(file);
          const meta = await parseLocalAudioFile(file, audioUrl);
          const base = file.name.replace(/\.[^/.]+$/, '').toLowerCase();
          const rawLrc = lrcMap.get(base);
          const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
          const folderName = relPath && relPath.includes('/') ? relPath.split('/')[0] : undefined;

          const coverUrl = meta.coverUrl ?? generateProceduralCover(meta.title, meta.artist);
          const track: Track = {
            id: `local-${safeUuid()}`,
            title: meta.title,
            artist: meta.artist,
            album: meta.album,
            genre: meta.genre,
            duration: meta.duration,
            bitrateKbps: meta.bitrateKbps,
            sampleRate: meta.sampleRate,
            channels: meta.channels,
            fileSizeBytes: file.size,
            format: meta.format,
            coverUrl,
            audioUrl,
            rawLrc,
            lyrics: parseLrc(rawLrc),
            isBuiltIn: false,
            folderName,
            cachedOffline: true,
            addedAt: Date.now(),
          };

          await saveImportedTrack(track, file);
          newTracks.push(track);

          if (folderName) {
            const list = folderTrackMap.get(folderName) ?? [];
            list.push(track.id);
            folderTrackMap.set(folderName, list);
          }
        }

        if (newTracks.length > 0) {
          setTracks((prev) => [...prev, ...newTracks]);
          setQueueIds((prev) => [...prev, ...newTracks.map((t) => t.id)]);

          if (folderTrackMap.size > 0) {
            setFolders((prev) => {
              const next = [...prev];
              for (const [name, ids] of folderTrackMap.entries()) {
                const existing = next.find((f) => f.name === name);
                if (existing) {
                  existing.trackIds = Array.from(new Set([...existing.trackIds, ...ids]));
                } else {
                  next.push({
                    id: `folder-${safeUuid()}`,
                    name,
                    trackIds: ids,
                    isAutoImported: true,
                    createdAt: Date.now(),
                  });
                }
              }
              void saveAllFolders(next).catch(() => {});
              return next;
            });
          }

          showToast(`Imported ${newTracks.length} track(s) into IndexedDB`);
        }
      } finally {
        setIsImporting(false);
      }
    },
    [currentTrack?.id, showToast]
  );

  const handleDeleteImportedTrack = useCallback(
    (trackId: string) => {
      const doomedTrack =
        stateRef.current.tracks.find((t) => t.id === trackId) ?? stateRef.current.tracksById[trackId];
      const doomedBlobUrl = doomedTrack?.audioUrl?.startsWith('blob:') ? doomedTrack.audioUrl : null;
      setTracks((prev) => prev.filter((t) => t.id !== trackId));
      const { [trackId]: _removed, ...restMap } = stateRef.current.tracksById;
      stateRef.current.tracksById = restMap;

      const curIdx = stateRef.current.currentIndex;
      const curQ = stateRef.current.queueIds;
      const { queueIds: nextQueue, currentIndex: nextIdx, wasCurrent } =
        removeTrackIdFromQueueState(curQ, curIdx, trackId);
      stateRef.current.queueIds = nextQueue;
      stateRef.current.currentIndex = nextIdx;
      setQueueIds(nextQueue);
      if (nextIdx !== curIdx) setCurrentIndex(nextIdx);
      if (wasCurrent) {
        cancelPendingAdvance();
        if (nextQueue.length > 0 && nextIdx >= 0) {
          void playAtQueueIndex(nextIdx, false);
        } else {
          dspPipeline.stopAll();
          hiddenYtRef.current?.stop();
          usingHiddenYtRef.current = false;
          setIsPlaying(false);
        }
      }
      if (doomedBlobUrl) {
        window.setTimeout(() => {
          try {
            URL.revokeObjectURL(doomedBlobUrl);
          } catch {}
        }, wasCurrent ? 1500 : 0);
      }
      void deleteStoredTrack(trackId).catch(() => {});
      showToast('Removed track from IndexedDB');
    },
    [cancelPendingAdvance, playAtQueueIndex, showToast]
  );

  // Playlists CRUD
  const handleCreatePlaylist = useCallback((name: string): string => {
    const pl: Playlist = {
      id: `pl-${safeUuid()}`,
      name,
      trackIds: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    setPlaylists((prev) => {
      const next = [...prev, pl];
      void saveAllPlaylists(next).catch(() => {});
      return next;
    });
    return pl.id;
  }, []);

  const handleRenamePlaylist = useCallback((id: string, name: string) => {
    setPlaylists((prev) => {
      const next = prev.map((p) => (p.id === id ? { ...p, name, updatedAt: Date.now() } : p));
      void saveAllPlaylists(next).catch(() => {});
      return next;
    });
  }, []);

  const handleDeletePlaylist = useCallback((id: string) => {
    setPlaylists((prev) => {
      const next = prev.filter((p) => p.id !== id);
      void saveAllPlaylists(next).catch(() => {});
      return next;
    });
  }, []);

  const handleAddTrackToPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      persistOnlineTrackMeta(trackId);
      setPlaylists((prev) => {
        const next = prev.map((p) =>
          p.id === playlistId && !p.trackIds.includes(trackId)
            ? { ...p, trackIds: [...p.trackIds, trackId], updatedAt: Date.now() }
            : p
        );
        void saveAllPlaylists(next).catch(() => {});
        return next;
      });
      showToast('Added track to playlist');
    },
    [persistOnlineTrackMeta, showToast]
  );

  const handleAddOnlineTrackToPlaylist = useCallback(
    (playlistId: string, track: Track) => {
      setOnlineTracksMap((prev) => ({ ...prev, [track.id]: track }));
      mergeOnlineIntoStateRef({ [track.id]: track });
      const saved = loadSavedOnlineTracks();
      saved[track.id] = track;
      saveSavedOnlineTracks(saved);
      setPlaylists((prev) => {
        const next = prev.map((p) =>
          p.id === playlistId && !p.trackIds.includes(track.id)
            ? { ...p, trackIds: [...p.trackIds, track.id], updatedAt: Date.now() }
            : p
        );
        void saveAllPlaylists(next).catch(() => {});
        return next;
      });
      showToast(`Added "${track.title}" to playlist`);
    },
    [mergeOnlineIntoStateRef, showToast]
  );

  const handleCreatePlaylistAndAddTrack = useCallback(
    (name: string, track: Track) => {
      setOnlineTracksMap((prev) => ({ ...prev, [track.id]: track }));
      mergeOnlineIntoStateRef({ [track.id]: track });
      const saved = loadSavedOnlineTracks();
      saved[track.id] = track;
      saveSavedOnlineTracks(saved);
      const pl: Playlist = {
        id: `pl-${safeUuid()}`,
        name,
        trackIds: [track.id],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setPlaylists((prev) => {
        const next = [...prev, pl];
        void saveAllPlaylists(next).catch(() => {});
        return next;
      });
    },
    [mergeOnlineIntoStateRef]
  );

  const handleToggleFollowArtist = useCallback(
    (artist: { id?: string; name: string; imageUrl?: string; token?: string } | string) => {
      const payload = typeof artist === 'string' ? { name: artist } : artist;
      const { next, followed } = toggleFollowedArtistList(followedArtists, payload);
      setFollowedArtists(next);
      updateSettings({ favoriteArtists: next.map((a) => a.name) });

      if (followed && !payload.imageUrl) {
        void fetchArtistProfileQuick(payload.name)
          .then((resolved) => {
            if (!resolved.imageUrl) return;
            setFollowedArtists((prev) => {
              const updated = prev.map((a) =>
                a.name.trim().toLowerCase() === payload.name.trim().toLowerCase()
                  ? { ...a, id: resolved.id || a.id, imageUrl: resolved.imageUrl, token: resolved.token || a.token }
                  : a
              );
              saveFollowedArtists(updated);
              return updated;
            });
          })
          .catch(() => {});
      }
    },
    [followedArtists, updateSettings]
  );

  const handlePlayFollowedArtist = useCallback(
    (artistName: string) => {
      void fetchStationMixFast(`${artistName} Hits`)
        .then((tracksList) => {
          if (tracksList.length > 0) {
            handleShuffleOnlineTracks(tracksList);
          }
        })
        .catch(() => {});
    },
    [handleShuffleOnlineTracks]
  );

  const handleRemoveTrackFromPlaylist = useCallback((playlistId: string, trackId: string) => {
    setPlaylists((prev) => {
      const next = prev.map((p) =>
        p.id === playlistId
          ? { ...p, trackIds: p.trackIds.filter((id) => id !== trackId), updatedAt: Date.now() }
          : p
      );
      void saveAllPlaylists(next).catch(() => {});
      return next;
    });
  }, []);

  // Custom Folders CRUD
  const handleCreateFolder = useCallback((name: string) => {
    const folder: CustomFolder = {
      id: `folder-${safeUuid()}`,
      name,
      trackIds: [],
      isAutoImported: false,
      createdAt: Date.now(),
    };
    setFolders((prev) => {
      const next = [...prev, folder];
      void saveAllFolders(next).catch(() => {});
      return next;
    });
  }, []);

  const handleDeleteFolder = useCallback((id: string) => {
    setFolders((prev) => {
      const next = prev.filter((f) => f.id !== id);
      void saveAllFolders(next).catch(() => {});
      return next;
    });
  }, []);

  const handleAddTrackToFolder = useCallback(
    (folderId: string, trackId: string) => {
      persistOnlineTrackMeta(trackId);
      setFolders((prev) => {
        const next = prev.map((f) =>
          f.id === folderId && !f.trackIds.includes(trackId)
            ? { ...f, trackIds: [...f.trackIds, trackId] }
            : f
        );
        void saveAllFolders(next).catch(() => {});
        return next;
      });
      showToast('Added track to folder');
    },
    [persistOnlineTrackMeta, showToast]
  );

  const recordSearchHistory = useCallback((track: Track) => {
    setSearchHistory((prev) => {
      const entry: SearchHistoryItem = {
        id: track.id,
        title: track.title,
        subtitle: `${track.artist} • ${track.album}`,
        coverUrl: track.coverUrl,
        timestamp: Date.now(),
        track: track.isBuiltIn ? undefined : track,
      };
      const next = [entry, ...prev.filter((x) => x.id !== track.id)].slice(0, 20);
      saveSearchHistory(next);
      return next;
    });
  }, []);

  const handleRemoveSearchHistory = useCallback((id: string) => {
    setSearchHistory((prev) => {
      const next = prev.filter((x) => x.id !== id);
      saveSearchHistory(next);
      return next;
    });
  }, []);

  const handleClearSearchHistory = useCallback(() => {
    setSearchHistory([]);
    saveSearchHistory([]);
  }, []);

  const handleUpdateFlowTuner = useCallback(
    (patch: Partial<AppSettings['flowTuner']>) => {
      updateSettings({
        flowTuner: { ...settings.flowTuner, ...patch },
      });
    },
    [settings.flowTuner, updateSettings]
  );

  const handleExportBackup = useCallback(() => {
    const payload = {
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      settings,
      favoriteIds,
      bannedIds,
      playlists,
      folders,
      recentIds,
      flowStats,
      searchHistory,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `srn-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast('Exported SRN backup JSON');
  }, [bannedIds, favoriteIds, flowStats, folders, playlists, recentIds, searchHistory, settings, showToast]);

  const handleImportBackup = useCallback(
    async (jsonText: string) => {
      try {
        const parsed: unknown = JSON.parse(jsonText);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('The file is not an SRN backup.');
        }
        const backup = parsed as Record<string, unknown>;
        const isRecord = (value: unknown): value is Record<string, unknown> =>
          Boolean(value) && typeof value === 'object' && !Array.isArray(value);
        const isNumber = (value: unknown): value is number =>
          typeof value === 'number' && Number.isFinite(value) && value >= 0;
        const has = (key: string) => Object.prototype.hasOwnProperty.call(backup, key);
        const backupKeys = [
          'settings',
          'favoriteIds',
          'bannedIds',
          'playlists',
          'folders',
          'recentIds',
          'flowStats',
          'searchHistory',
        ];
        if (!backupKeys.some(has)) throw new Error('The file contains no SRN backup data.');
        if (backup.schemaVersion !== undefined && backup.schemaVersion !== 1 && backup.schemaVersion !== 2) {
          throw new Error('This backup version is not supported.');
        }

        const readStringList = (key: string): string[] | undefined => {
          if (!has(key)) return undefined;
          const value = backup[key];
          if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
            throw new Error(`The backup's ${key} data is invalid.`);
          }
          return value;
        };
        const importedSettings = has('settings') ? backup.settings : undefined;
        if (importedSettings !== undefined && !isRecord(importedSettings)) {
          throw new Error('The backup settings are invalid.');
        }
        const importedFavorites = readStringList('favoriteIds');
        const importedBanned = readStringList('bannedIds');
        const importedRecent = readStringList('recentIds')?.slice(0, 30);

        let importedPlaylists: Playlist[] | undefined;
        if (has('playlists')) {
          const values = backup.playlists;
          if (
            !Array.isArray(values) ||
            !values.every(
              (value) =>
                isRecord(value) &&
                typeof value.id === 'string' &&
                typeof value.name === 'string' &&
                Array.isArray(value.trackIds) &&
                value.trackIds.every((id) => typeof id === 'string') &&
                isNumber(value.createdAt) &&
                isNumber(value.updatedAt)
            )
          ) {
            throw new Error('The backup playlist data is invalid.');
          }
          importedPlaylists = values as Playlist[];
        }

        let importedFolders: CustomFolder[] | undefined;
        if (has('folders')) {
          const values = backup.folders;
          if (
            !Array.isArray(values) ||
            !values.every(
              (value) =>
                isRecord(value) &&
                typeof value.id === 'string' &&
                typeof value.name === 'string' &&
                Array.isArray(value.trackIds) &&
                value.trackIds.every((id) => typeof id === 'string') &&
                typeof value.isAutoImported === 'boolean' &&
                isNumber(value.createdAt)
            )
          ) {
            throw new Error('The backup folder data is invalid.');
          }
          importedFolders = values as CustomFolder[];
        }

        let importedStats: Record<string, FlowTrackStats> | undefined;
        if (has('flowStats')) {
          if (!isRecord(backup.flowStats)) throw new Error('The backup listening stats are invalid.');
          importedStats = {};
          for (const [id, value] of Object.entries(backup.flowStats)) {
            if (
              !isRecord(value) ||
              !isNumber(value.plays) ||
              !isNumber(value.skips) ||
              !isNumber(value.lastPlayedAt) ||
              !isNumber(value.totalSecondsListened)
            ) {
              throw new Error('The backup listening stats are invalid.');
            }
            importedStats[id] = {
              plays: value.plays,
              skips: value.skips,
              lastPlayedAt: value.lastPlayedAt,
              totalSecondsListened: value.totalSecondsListened,
            };
          }
        }

        let importedHistory: SearchHistoryItem[] | undefined;
        if (has('searchHistory')) {
          const values = backup.searchHistory;
          if (
            !Array.isArray(values) ||
            !values.every(
              (value) =>
                isRecord(value) &&
                typeof value.id === 'string' &&
                typeof value.title === 'string' &&
                typeof value.subtitle === 'string' &&
                typeof value.coverUrl === 'string' &&
                isNumber(value.timestamp)
            )
          ) {
            throw new Error('The backup search history is invalid.');
          }
          importedHistory = (values as SearchHistoryItem[]).slice(0, 20);
        }

        await Promise.all([
          importedPlaylists ? saveAllPlaylists(importedPlaylists) : Promise.resolve(),
          importedFolders ? saveAllFolders(importedFolders) : Promise.resolve(),
        ]);

        if (importedFavorites) {
          saveFavorites(importedFavorites);
          setFavoriteIds(importedFavorites);
        }
        if (importedBanned) {
          saveBanned(importedBanned);
          setBannedIds(importedBanned);
        }
        if (importedPlaylists) setPlaylists(importedPlaylists);
        if (importedFolders) setFolders(importedFolders);
        if (importedRecent) {
          saveRecent(importedRecent);
          setRecentIds(importedRecent);
        }
        if (importedStats) {
          saveFlowStats(importedStats);
          setFlowStats(importedStats);
        }
        if (importedHistory) {
          saveSearchHistory(importedHistory);
          setSearchHistory(importedHistory);
        }
        if (importedSettings) updateSettings(importedSettings as Partial<AppSettings>);

        const summary = [
          importedSettings && 'settings',
          importedPlaylists && `${importedPlaylists.length} playlists`,
          importedFolders && `${importedFolders.length} folders`,
          importedFavorites && `${importedFavorites.length} favorites`,
          importedBanned && `${importedBanned.length} hidden tracks`,
          importedRecent && `${importedRecent.length} recent tracks`,
          importedHistory && `${importedHistory.length} searches`,
          importedStats && `${Object.keys(importedStats).length} listening records`,
        ].filter(Boolean);
        showToast(`Backup restored: ${summary.join(', ') || 'settings updated'}`);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Check the file and available storage.';
        showToast(`Could not restore backup: ${message}`);
      }
    },
    [showToast, updateSettings]
  );

  const handleShareTrack = useCallback(
    async (track: Track) => {
      const shareText = `${track.title} — ${track.artist} (Playing on SRN Music Player)`;
      try {
        if (navigator.share) {
          await navigator.share({
            title: track.title,
            text: shareText,
            url: track.audioUrl.startsWith('http') ? track.audioUrl : undefined,
          });
          return;
        }
        if (navigator.clipboard) {
          await navigator.clipboard.writeText(shareText);
          showToast('Copied song info to clipboard');
          return;
        }
      } catch {
        // User cancelled or share unsupported
      }
      showToast(shareText);
    },
    [showToast]
  );

  const handleDownloadSong = useCallback(
    async (track: Track) => {
      showToast(`Preparing download for "${track.title}"...`);
      try {
        const res = await downloadSongToDevice(track);
        showToast(res.message);
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Could not start the download');
      }
    },
    [showToast]
  );

  const handleSaveTrackOffline = useCallback(
    async (track: Track) => {
      if (savingOfflineIds[track.id]) return;
      setSavingOfflineIds((prev) => ({ ...prev, [track.id]: true }));
      showToast(`Saving "${track.title}" offline in app...`);
      try {
        const res = await saveTrackOfflineInApp(track);
        if (res.ok && res.track) {
          const saved = res.track;
          setTracks((prev) =>
            prev.some((t) => t.id === saved.id)
              ? prev.map((t) => (t.id === saved.id ? saved : t))
              : [...prev, saved]
          );
          stateRef.current.tracksById = {
            ...stateRef.current.tracksById,
            [saved.id]: saved,
          };
        }
        showToast(res.message);
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Could not cache track offline');
      } finally {
        setSavingOfflineIds((prev) => {
          const next = { ...prev };
          delete next[track.id];
          return next;
        });
      }
    },
    [savingOfflineIds, showToast]
  );

  const handleRemoveOfflineTrack = useCallback(
    (trackId: string) => {
      const doomed = stateRef.current.tracks.find((t) => t.id === trackId);
      const doomedBlobUrl = doomed?.audioUrl?.startsWith('blob:') ? doomed.audioUrl : null;
      setTracks((prev) => prev.filter((t) => t.id !== trackId));
      void deleteStoredTrack(trackId).catch(() => {});
      const onlineBackup = onlineTracksMap[trackId];
      if (!onlineBackup) {
        const { [trackId]: _removed, ...restMap } = stateRef.current.tracksById;
        stateRef.current.tracksById = restMap;
        const curIdx = stateRef.current.currentIndex;
        const curQ = stateRef.current.queueIds;
        const { queueIds: nextQueue, currentIndex: nextIdx, wasCurrent } =
          removeTrackIdFromQueueState(curQ, curIdx, trackId);
        stateRef.current.queueIds = nextQueue;
        stateRef.current.currentIndex = nextIdx;
        setQueueIds(nextQueue);
        if (nextIdx !== curIdx) setCurrentIndex(nextIdx);
        if (wasCurrent) {
          cancelPendingAdvance();
          if (nextQueue.length > 0 && nextIdx >= 0) {
            void playAtQueueIndex(nextIdx, false);
          } else {
            dspPipeline.stopAll();
            hiddenYtRef.current?.stop();
            usingHiddenYtRef.current = false;
            setIsPlaying(false);
          }
        }
        if (doomedBlobUrl) {
          window.setTimeout(() => {
            try {
              URL.revokeObjectURL(doomedBlobUrl);
            } catch {}
          }, wasCurrent ? 1500 : 0);
        }
      } else {
        const onlineVersion = { ...onlineBackup, cachedOffline: false };
        setOnlineTracksMap((prev) => ({ ...prev, [trackId]: onlineVersion }));
        stateRef.current.tracksById = {
          ...stateRef.current.tracksById,
          [trackId]: onlineVersion,
        };
        if (doomedBlobUrl && trackId !== currentTrack?.id) {
          try {
            URL.revokeObjectURL(doomedBlobUrl);
          } catch {}
        }
      }
      showToast('Removed offline copy from app storage');
    },
    [cancelPendingAdvance, currentTrack?.id, onlineTracksMap, playAtQueueIndex, showToast]
  );

  const handleSaveListOffline = useCallback(
    async (trackList: Track[], label: string) => {
      if (batchOfflineBusy) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        showToast('Connect to internet to save songs offline');
        return;
      }
      const candidates = trackList.filter(
        (t) => !t.cachedOffline && !t.id.startsWith('local-') && !t.isBuiltIn
      );
      if (candidates.length === 0) {
        showToast(`"${label}" is already ready offline`);
        return;
      }
      setBatchOfflineBusy(true);
      showToast(`Saving ${candidates.length} track(s) from "${label}" offline...`);
      let savedCount = 0;
      try {
        for (const item of candidates) {
          try {
            const res = await saveTrackOfflineInApp(item);
            if (res.ok && res.track) {
              savedCount += 1;
              const saved = res.track;
              setTracks((prev) =>
                prev.some((t) => t.id === saved.id)
                  ? prev.map((t) => (t.id === saved.id ? saved : t))
                  : [...prev, saved]
              );
              stateRef.current.tracksById = {
                ...stateRef.current.tracksById,
                [saved.id]: saved,
              };
            }
          } catch {
            // Continue saving remaining songs
          }
        }
        showToast(
          savedCount > 0
            ? `Saved ${savedCount} song${savedCount === 1 ? '' : 's'} from "${label}" offline`
            : `Could not cache tracks from "${label}"`
        );
      } finally {
        setBatchOfflineBusy(false);
      }
    },
    [batchOfflineBusy, showToast]
  );

  const handleClearOfflineCache = useCallback(async () => {
    try {
      const removedIds = await clearOfflineCachedTracks();
      const removedSet = new Set(removedIds);
      const orphanRemovedSet = new Set(removedIds.filter((id) => !onlineTracksMap[id]));
      const blobUrlsToRevoke: { url: string; delayed: boolean }[] = [];
      for (const t of stateRef.current.tracks) {
        if (removedSet.has(t.id) && t.audioUrl?.startsWith('blob:')) {
          const isPlayingNow = t.id === currentTrack?.id;
          if (!isPlayingNow || orphanRemovedSet.has(t.id)) {
            blobUrlsToRevoke.push({ url: t.audioUrl, delayed: isPlayingNow });
          }
        }
      }
      setTracks((prev) => prev.filter((t) => !removedSet.has(t.id)));
      setOnlineTracksMap((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const id of removedIds) {
          if (next[id]?.cachedOffline) {
            next[id] = { ...next[id], cachedOffline: false };
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      const nextTracksById = { ...stateRef.current.tracksById };
      for (const id of removedIds) {
        if (onlineTracksMap[id]) {
          nextTracksById[id] = { ...onlineTracksMap[id], cachedOffline: false };
        } else {
          delete nextTracksById[id];
        }
      }
      stateRef.current.tracksById = nextTracksById;

      if (orphanRemovedSet.size > 0) {
        const curIdx = stateRef.current.currentIndex;
        const curQ = stateRef.current.queueIds;
        const { queueIds: nextQueue, currentIndex: nextIdx, wasCurrent } =
          removeTrackIdsFromQueueState(curQ, curIdx, orphanRemovedSet);
        if (nextQueue.length !== curQ.length) {
          stateRef.current.queueIds = nextQueue;
          stateRef.current.currentIndex = nextIdx;
          setQueueIds(nextQueue);
          if (nextIdx !== curIdx) setCurrentIndex(nextIdx);
          if (wasCurrent) {
            cancelPendingAdvance();
            if (nextQueue.length > 0 && nextIdx >= 0) {
              void playAtQueueIndex(nextIdx, false);
            } else {
              dspPipeline.stopAll();
              hiddenYtRef.current?.stop();
              usingHiddenYtRef.current = false;
              setIsPlaying(false);
            }
          }
        }
      }

      for (const entry of blobUrlsToRevoke) {
        window.setTimeout(() => {
          try {
            URL.revokeObjectURL(entry.url);
          } catch {}
        }, entry.delayed ? 1500 : 0);
      }

      showToast(
        removedIds.length > 0
          ? `Cleared ${removedIds.length} offline cached track${removedIds.length === 1 ? '' : 's'}`
          : 'Offline cache is already empty'
      );
    } catch {
      showToast('Could not clear offline cache');
    }
  }, [cancelPendingAdvance, currentTrack?.id, onlineTracksMap, playAtQueueIndex, showToast]);

  const handleDownloadUpcoming = useCallback(async () => {
    setDownloadManagerOpen(true);
    if (downloadBatchBusyRef.current) return;

    const ids = Array.from(new Set(queueIds.slice(Math.max(0, currentIndex + 1))));
    const batch = ids.map((id) => tracksById[id]).filter((track): track is Track => Boolean(track));
    if (batch.length === 0) {
      showToast('There are no upcoming tracks to download');
      return;
    }

    const batchId = Date.now();
    const jobs: DownloadJob[] = batch.map((track, index) => ({
      id: `${batchId}-${index}-${track.id}`,
      title: track.title,
      artist: track.artist,
      status: 'queued',
    }));
    setDownloadJobs(jobs);
    downloadBatchBusyRef.current = true;
    const controller = new AbortController();
    downloadBatchAbortRef.current = controller;

    try {
      for (let index = 0; index < batch.length; index += 1) {
        const track = batch[index];
        const jobId = jobs[index].id;
        if (controller.signal.aborted) {
          setDownloadJobs((current) =>
            current.map((job) =>
              job.status === 'queued'
                ? { ...job, status: 'cancelled', message: 'Cancelled before starting' }
                : job
            )
          );
          break;
        }
        setDownloadJobs((current) =>
          current.map((job) => (job.id === jobId ? { ...job, status: 'downloading' } : job))
        );
        try {
          const result = await downloadSongToDevice(track, { signal: controller.signal });
          setDownloadJobs((current) =>
            current.map((job) =>
              job.id === jobId
                ? {
                    ...job,
                    status: controller.signal.aborted
                      ? 'cancelled'
                      : result.ok
                        ? 'started'
                        : 'failed',
                    message: result.message,
                  }
                : job
            )
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Download could not be started';
          setDownloadJobs((current) =>
            current.map((job) =>
              job.id === jobId ? { ...job, status: 'failed', message } : job
            )
          );
        }
      }
    } finally {
      downloadBatchBusyRef.current = false;
      if (downloadBatchAbortRef.current === controller) downloadBatchAbortRef.current = null;
    }
  }, [currentIndex, queueIds, showToast, tracksById]);

  const handleCancelDownloadBatch = useCallback(() => {
    downloadBatchAbortRef.current?.abort();
  }, []);

  const handleGoBack = useCallback((): boolean => {
    if (authModalMode === 'signin' || (authModalMode === 'signup' && profileSetupRequired)) {
      return true;
    }
    if (authModalMode) {
      setAuthModalMode(null);
      setAuthTargetProfile(null);
      return true;
    }
    if (actionModalTrack) {
      setActionModalTrack(null);
      return true;
    }
    if (settingsOpen) {
      setSettingsOpen(false);
      return true;
    }
    if (accountMenuOpen) {
      setAccountMenuOpen(false);
      return true;
    }
    if (profileDashboardOpen) {
      setProfileDashboardOpen(false);
      return true;
    }
    if (profileModalOpen || profileSetupRequired) {
      if (!profileSetupRequired) {
        setProfileModalOpen(false);
        setProfileEditingProfile(null);
      }
      return true;
    }
    if (telemetryOpen) {
      setTelemetryOpen(false);
      return true;
    }
    if (sleepModalOpen) {
      setSleepModalOpen(false);
      return true;
    }
    if (dspDrawerOpen) {
      setDspDrawerOpen(false);
      return true;
    }
    if (customDrawerOpen) {
      setCustomDrawerOpen(false);
      return true;
    }
    if (queueDrawerOpen) {
      setQueueDrawerOpen(false);
      return true;
    }
    if (nowPlayingOpen) {
      setNowPlayingOpen(false);
      return true;
    }
    if (subViewBackRef.current && subViewBackRef.current()) {
      return true;
    }
    if (navHistory.length > 0) {
      const prevTab = navHistory[navHistory.length - 1];
      setNavHistory((prev) => prev.slice(0, -1));
      setActiveTab(prevTab);
      return true;
    }
    if (activeTab !== 'home') {
      setActiveTab('home');
      return true;
    }
    return false;
  }, [
    accountMenuOpen,
    activeTab,
    authModalMode,
    customDrawerOpen,
    dspDrawerOpen,
    navHistory,
    nowPlayingOpen,
    profileModalOpen,
    profileDashboardOpen,
    profileSetupRequired,
    queueDrawerOpen,
    settingsOpen,
    sleepModalOpen,
    telemetryOpen,
    actionModalTrack,
  ]);

  // Register global Android hardware Back handler for MainActivity.java
  useEffect(() => {
    const win = window as unknown as { __srnHandleBack?: () => boolean };
    win.__srnHandleBack = handleGoBack;
    return () => {
      delete win.__srnHandleBack;
    };
  }, [handleGoBack]);

  useEffect(() => {
    try {
      if (!window.history.state?.srnApp) {
        window.history.pushState({ srnApp: true }, '', window.location.href);
      }
    } catch {
      // Ignore history API restrictions in embedded shells.
    }

    let startX = 0;
    let startY = 0;
    const onTouchStart = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      startX = touch?.clientX ?? 0;
      startY = touch?.clientY ?? 0;
    };
    const onTouchEnd = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      if (!touch) return;
      const deltaX = touch.clientX - startX;
      const deltaY = Math.abs(touch.clientY - startY);
      if (startX <= 36 && deltaX >= 72 && deltaY < 80) {
        handleGoBack();
      }
    };
    const onPopState = () => {
      handleGoBack();
      try {
        window.history.pushState({ srnApp: true }, '', window.location.href);
      } catch {
        // Keep Android/system back handling available even if history is restricted.
      }
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('popstate', onPopState);
    };
  }, [handleGoBack]);

  // Automatically fetch real time-synced lyrics (LRCLIB / JioSaavn) when playing a track without lyrics
  // Returns true when lyrics were found. `lyricsFetchedForRef` now only marks a request that is in flight, so a
  // failed attempt (network blip, timeout) can be retried instead of the song staying without lyrics all session.
  const loadLyricsForTrack = useCallback(async (track: Track, force = false): Promise<boolean> => {
    if (track.isBuiltIn) return false;
    if (!force && (track.lyrics.length > 0 || lyricsFetchedForRef.current.has(track.id))) return false;
    if (lyricsFetchedForRef.current.has(track.id)) return false;
    lyricsFetchedForRef.current.add(track.id);
    setLyricsLoading(true);
    let found = false;
    try {
      const resolved = await fetchRealLyricsForTrack(track, force);
      if (resolved && resolved.lyrics.length > 0) {
        found = true;
        const refTrack = stateRef.current.tracksById[track.id] ?? track;
        stateRef.current.tracksById[track.id] = {
          ...refTrack,
          rawLrc: resolved.rawLrc,
          lyrics: resolved.lyrics,
        };
        setOnlineTracksMap((prev) => {
          const existing = prev[track.id] || stateRef.current.tracksById[track.id];
          if (!existing) return prev;
          return {
            ...prev,
            [track.id]: { ...existing, rawLrc: resolved.rawLrc, lyrics: resolved.lyrics },
          };
        });
        setTracks((prev) =>
          prev.map((t) =>
            t.id === track.id ? { ...t, rawLrc: resolved.rawLrc, lyrics: resolved.lyrics } : t
          )
        );
      }
    } finally {
      lyricsFetchedForRef.current.delete(track.id);
      setLyricsLoading(false);
    }
    return found;
  }, []);

  // Look for lyrics when a song starts; if nothing is found, try again a few times (12 s, 30 s, 60 s later).
  useEffect(() => {
    if (!currentTrack || currentTrack.isBuiltIn || currentTrack.lyrics.length > 0) return;
    const track = currentTrack;
    let cancelled = false;
    let timer: number | undefined;
    const delays = [0, 12000, 30000, 60000];
    const run = (attempt: number) => {
      if (cancelled || attempt >= delays.length) return;
      timer = window.setTimeout(() => {
        if (cancelled) return;
        void loadLyricsForTrack(track, attempt > 0).then((found) => {
          if (!found && !cancelled) run(attempt + 1);
        });
      }, delays[attempt]);
    };
    run(0);
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [currentTrack?.id, currentTrack?.lyrics.length, loadLyricsForTrack]);

  const applyLocalProfileSettings = useCallback(
    (profile: UserProfile) => {
      const tier = profile.audioQuality ?? stateRef.current.settings.audioQuality;
      const qualityPatch =
        tier === 'studio'
          ? { spatialEnabled: true, loudnessNormalization: true }
          : tier === 'high'
          ? { spatialEnabled: false, loudnessNormalization: true }
          : { spatialEnabled: false, loudnessNormalization: false };
      updateSettings({
        inkMode: profile.inkMode ?? 'auto',
        glassStyle: profile.glassStyle ?? stateRef.current.settings.glassStyle,
        audioQuality: tier,
        dataNetworkMode: profile.dataNetworkMode ?? stateRef.current.settings.dataNetworkMode,
        favoriteArtists: profile.favoriteArtists ?? stateRef.current.settings.favoriteArtists,
        manualInk: {
          accent: profile.accentColor,
          seekbar: profile.accentColor,
          lyrics: profile.accentColor,
        },
        ...qualityPatch,
      });
    },
    [updateSettings]
  );

  const openCreateLocalProfile = useCallback(() => {
    setAuthTargetProfile(null);
    setAuthModalMode('signup');
    setProfileActionError('');
    setAccountMenuOpen(false);
  }, []);

  const openEditLocalProfile = useCallback(
    (profile: UserProfile) => {
      const draft = isSameLocalProfile(profile, userProfile)
        ? {
            ...profile,
            accentColor: settings.manualInk.accent,
            glassStyle: settings.glassStyle,
            audioQuality: settings.audioQuality,
            dataNetworkMode: settings.dataNetworkMode,
            inkMode: settings.inkMode,
            favoriteArtists: settings.favoriteArtists,
          }
        : profile;
      setProfileEditorMode('edit');
      setProfileEditingProfile(draft);
      setProfileActionError('');
      setProfileModalOpen(true);
      setAccountMenuOpen(false);
    },
    [settings, userProfile]
  );

  const buildCurrentDataSnapshot = useCallback(
    (targetProfileId: string): UserDataSnapshot => ({
      version: 1,
      savedAt: Date.now(),
      profileId: targetProfileId,
      settings: stateRef.current.settings,
      favoriteIds: stateRef.current.favoriteIds,
      bannedIds: stateRef.current.bannedIds,
      recentIds: stateRef.current.recentIds,
      flowStats: stateRef.current.flowStats,
      searchHistory,
      followedArtists,
      playlists,
      savedOnlineTracks: onlineTracksMap,
      catalogueMode,
    }),
    [catalogueMode, followedArtists, onlineTracksMap, playlists, searchHistory]
  );

  // After a page reload inside an unlocked session the vault key is brought back from sessionStorage,
  // otherwise the vault would silently stop updating and the next lock would restore stale data.
  const [vaultKeyTick, setVaultKeyTick] = useState(0);
  useEffect(() => {
    if (!userProfile.authProtected || !userProfile.id || isSessionLocked(userProfile)) return;
    void restoreMemorySessionKey(userProfile.id).then((ok) => {
      if (ok) setVaultKeyTick((t) => t + 1);
    });
  }, [userProfile.id, userProfile.authProtected]);

  // "Stay signed in" follows the profile's launch-login setting. Accounts made before this setting
  // existed defaulted to asking on every launch; switch them once so login is not asked again and again.
  useEffect(() => {
    if (!userProfile.authProtected || !userProfile.id || isSessionLocked(userProfile)) return;
    let profile = userProfile;
    try {
      if (profile.requireLoginOnLaunch && localStorage.getItem('srn_signin_default_migrated_v1') !== '1') {
        profile = { ...profile, requireLoginOnLaunch: false };
        setSavedProfiles(saveProfileToRegistry(profile));
        setUserProfile(profile);
      }
      localStorage.setItem('srn_signin_default_migrated_v1', '1');
    } catch {
      /* ignore */
    }
    setKeepSignedIn(!profile.requireLoginOnLaunch);
  }, [userProfile.id, userProfile.authProtected, userProfile.requireLoginOnLaunch, vaultKeyTick]);

  // Keep AES-256 encrypted vault synced whenever user data changes while unlocked
  useEffect(() => {
    if (authModalMode === 'signin' || authModalMode === 'signup' || profileSetupRequired) return;
    if (!userProfile.authProtected || !userProfile.id) return;
    const session = getMemorySessionKey(userProfile.id);
    if (!session) return;
    const timer = window.setTimeout(() => {
      const snapshot = buildCurrentDataSnapshot(userProfile.id!);
      void saveEncryptedProfileVault(userProfile.id!, snapshot, session.key, session.saltHex).catch(() => {});
    }, 650);
    return () => window.clearTimeout(timer);
  }, [
    authModalMode,
    bannedIds,
    buildCurrentDataSnapshot,
    catalogueMode,
    favoriteIds,
    flowStats,
    followedArtists,
    onlineTracksMap,
    playlists,
    profileSetupRequired,
    recentIds,
    searchHistory,
    settings,
    userProfile,
    vaultKeyTick,
  ]);

  const handleLockSession = useCallback(async () => {
    try {
      dspPipeline.pause();
    } catch {}
    hiddenYtRef.current?.pause();
    setIsPlaying(false);

    let vaultSaved = false;
    if (userProfile.authProtected && userProfile.id) {
      const session = getMemorySessionKey(userProfile.id) ?? ((await restoreMemorySessionKey(userProfile.id)) ? getMemorySessionKey(userProfile.id) : null);
      if (session) {
        const snapshot = buildCurrentDataSnapshot(userProfile.id);
        try {
          await saveEncryptedProfileVault(userProfile.id, snapshot, session.key, session.saltHex);
          vaultSaved = true;
        } catch {
          vaultSaved = false;
        }
      }
    }
    await flushCloudPush();
    markSessionLocked();
    // Only remove the library from the device once it is safely in the encrypted vault.
    if (vaultSaved) await wipeActiveWorkingDataFromDevice();

    setPlaylists([]);
    setFavoriteIds([]);
    setBannedIds([]);
    setRecentIds([]);
    setFlowStats({});
    setSearchHistory([]);
    setFollowedArtists([]);
    setOnlineTracksMap({});
    stateRef.current.queueIds = [];
    stateRef.current.currentIndex = -1;
    setQueueIds([]);
    setCurrentIndex(-1);

    setAccountMenuOpen(false);
    setProfileDashboardOpen(false);
    setSettingsOpen(false);
    setAuthTargetProfile(userProfile);
    setAuthModalMode('signin');
    showToast('Account locked & signed out');
  }, [buildCurrentDataSnapshot, showToast, userProfile]);

  const handleAuthenticated = useCallback(
    async ({ profile, snapshot, key, saltHex }: AuthSuccessResult) => {
      // Save current account's encrypted vault before switching to another account
      if (
        userProfile.authProtected &&
        userProfile.id &&
        userProfile.id !== profile.id &&
        authModalMode === 'unlock-switch'
      ) {
        const prevSession = getMemorySessionKey(userProfile.id);
        if (prevSession) {
          const prevSnapshot = buildCurrentDataSnapshot(userProfile.id);
          await saveEncryptedProfileVault(
            userProfile.id,
            prevSnapshot,
            prevSession.key,
            prevSession.saltHex
          ).catch(() => {});
        }
      }

      const cleanProfile: UserProfile = {
        ...profile,
        authProtected: true,
        vaultSaltHex: profile.vaultSaltHex || saltHex,
        lastLoginAt: Date.now(),
      };
      const updatedProfiles = saveProfileToRegistry(cleanProfile);
      setSavedProfiles(updatedProfiles);
      setUserProfile(cleanProfile);
      setMemorySessionKey(cleanProfile.id!, key, saltHex);
      markSessionUnlocked(cleanProfile.id!);

      if (snapshot) {
        await hydrateActiveWorkingData(cleanProfile, snapshot);
        updateSettings(snapshot.settings);
        setFavoriteIds(snapshot.favoriteIds);
        setBannedIds(snapshot.bannedIds);
        setRecentIds(snapshot.recentIds);
        setFlowStats(snapshot.flowStats);
        setSearchHistory(snapshot.searchHistory);
        setFollowedArtists(snapshot.followedArtists);
        setPlaylists(snapshot.playlists);
        setOnlineTracksMap(snapshot.savedOnlineTracks);
        setCatalogueMode(snapshot.catalogueMode === 'hires' ? 'hires' : 'worldwide');
      } else {
        try {
          localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, JSON.stringify(cleanProfile));
        } catch {}
        applyLocalProfileSettings(cleanProfile);
        const initialSnapshot = buildCurrentDataSnapshot(cleanProfile.id!);
        await saveEncryptedProfileVault(cleanProfile.id!, initialSnapshot, key, saltHex).catch(() => {});
      }

      if (authModalMode === 'unlock-switch') {
        try {
          dspPipeline.pause();
        } catch {}
        hiddenYtRef.current?.pause();
        setIsPlaying(false);
        stateRef.current.queueIds = [];
        stateRef.current.currentIndex = -1;
        setQueueIds([]);
        setCurrentIndex(-1);
      }

      setProfileSetupRequired(false);
      setProfileModalOpen(false);
      setProfileEditingProfile(null);
      setAuthModalMode(null);
      setAuthTargetProfile(null);
      setAccountMenuOpen(false);
      showToast(`Signed in as ${cleanProfile.name}`);
    },
    [
      applyLocalProfileSettings,
      authModalMode,
      buildCurrentDataSnapshot,
      showToast,
      updateSettings,
      userProfile,
    ]
  );

  const handlePasswordConfigured = useCallback(
    async ({ updatedProfile: configuredProfile, rawPassword, key, saltHex }: PasswordConfiguredResult) => {
      // Profiles made before accounts existed have no id. Without one there is no vault to save into,
      // and locking would wipe the library with nothing to restore it from.
      const updatedProfile: UserProfile = configuredProfile.id
        ? configuredProfile
        : { ...configuredProfile, id: createLocalProfileId() };
      if (updatedProfile.email) {
        try {
          setCloudLocator(updatedProfile.id!, await cloudLocatorFor(updatedProfile.email, rawPassword));
        } catch {
          /* cloud copy is optional */
        }
      }
      const updatedList = saveProfileToRegistry(updatedProfile);
      setSavedProfiles(updatedList);
      if (isSameLocalProfile(updatedProfile, userProfile)) {
        setUserProfile(updatedProfile);
        try {
          localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, JSON.stringify(updatedProfile));
        } catch {}
      }
      if (updatedProfile.id) {
        setMemorySessionKey(updatedProfile.id, key, saltHex);
        markSessionUnlocked(updatedProfile.id);
        const snapshot = buildCurrentDataSnapshot(updatedProfile.id);
        await saveEncryptedProfileVault(updatedProfile.id, snapshot, key, saltHex).catch(() => {});
      }
      setAuthModalMode(null);
      setAuthTargetProfile(null);
      showToast('Account password & AES-256 vault enabled');
    },
    [buildCurrentDataSnapshot, showToast, userProfile]
  );

  const handleSignedUp = useCallback(
    async ({ profile, key, saltHex }: SignUpSuccessResult) => {
      if (userProfile.authProtected && userProfile.id && !profileSetupRequired) {
        const prevSession = getMemorySessionKey(userProfile.id);
        if (prevSession) {
          const prevSnapshot = buildCurrentDataSnapshot(userProfile.id);
          await saveEncryptedProfileVault(
            userProfile.id,
            prevSnapshot,
            prevSession.key,
            prevSession.saltHex
          ).catch(() => {});
        }
      }

      const isAdditionalAccount = savedProfiles.length > 0 && !profileSetupRequired;
      const updatedProfiles = saveProfileToRegistry(profile);
      setSavedProfiles(updatedProfiles);
      setUserProfile(profile);
      setMemorySessionKey(profile.id!, key, saltHex);
      markSessionUnlocked(profile.id!);

      const initialSnapshot: UserDataSnapshot = isAdditionalAccount
        ? {
            version: 1,
            savedAt: Date.now(),
            profileId: profile.id!,
            settings: {
              ...DEFAULT_SETTINGS,
              manualInk: {
                accent: profile.accentColor,
                seekbar: profile.accentColor,
                lyrics: profile.accentColor,
              },
            },
            favoriteIds: [],
            bannedIds: [],
            recentIds: [],
            flowStats: {},
            searchHistory: [],
            followedArtists: [],
            playlists: [],
            savedOnlineTracks: {},
            catalogueMode: 'worldwide',
          }
        : buildCurrentDataSnapshot(profile.id!);

      if (isAdditionalAccount) {
        await hydrateActiveWorkingData(profile, initialSnapshot);
        setFavoriteIds([]);
        setBannedIds([]);
        setRecentIds([]);
        setFlowStats({});
        setSearchHistory([]);
        setFollowedArtists([]);
        setPlaylists([]);
        setOnlineTracksMap({});
        try {
          dspPipeline.pause();
        } catch {}
        hiddenYtRef.current?.pause();
        setIsPlaying(false);
        stateRef.current.queueIds = [];
        stateRef.current.currentIndex = -1;
        setQueueIds([]);
        setCurrentIndex(-1);
      } else {
        try {
          localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, JSON.stringify(profile));
        } catch {}
      }

      await saveEncryptedProfileVault(profile.id!, initialSnapshot, key, saltHex).catch(() => {});
      applyLocalProfileSettings(profile);
      setProfileSetupRequired(false);
      setProfileModalOpen(false);
      setAuthModalMode(null);
      setAuthTargetProfile(null);
      setAccountMenuOpen(false);
      showToast(`Account created — welcome, ${profile.name}!`);
    },
    [
      applyLocalProfileSettings,
      buildCurrentDataSnapshot,
      profileSetupRequired,
      savedProfiles.length,
      showToast,
      userProfile,
    ]
  );

  const handleExportEncryptedBackup = useCallback(
    async (password: string) => {
      if (!userProfile.id) return;
      const snapshot = buildCurrentDataSnapshot(userProfile.id);
      const fileText = await buildEncryptedBackupFile(userProfile, snapshot, password);
      const blob = new Blob([fileText], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const slug = (userProfile.handle || userProfile.name).replace(/[^a-z0-9_-]/gi, '').toLowerCase() || 'account';
      a.href = url;
      a.download = `srn-backup-${slug}.srn`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setAuthModalMode(null);
      setAuthTargetProfile(null);
      showToast('Encrypted .srn backup downloaded');
    },
    [buildCurrentDataSnapshot, showToast, userProfile]
  );

  const handleSwitchLocalProfile = useCallback(
    async (profile: UserProfile) => {
      if (isSameLocalProfile(profile, userProfile)) {
        setAccountMenuOpen(false);
        return;
      }
      if (userProfile.authProtected && userProfile.id) {
        const currentSession = getMemorySessionKey(userProfile.id);
        if (currentSession) {
          const snap = buildCurrentDataSnapshot(userProfile.id);
          await saveEncryptedProfileVault(userProfile.id, snap, currentSession.key, currentSession.saltHex).catch(
            () => {}
          );
        }
      }
      if (profile.authProtected || (profile.id && hasEncryptedProfileVault(profile.id))) {
        setAuthTargetProfile(profile);
        setAuthModalMode('unlock-switch');
        setAccountMenuOpen(false);
        return;
      }
      const updated = { ...profile, lastLoginAt: Date.now() };
      try {
        const updatedProfiles = saveProfileToRegistry(updated);
        localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, JSON.stringify(updated));
        setSavedProfiles(updatedProfiles);
        setUserProfile(updated);
        applyLocalProfileSettings(updated);
        setProfileActionError('');
        setAccountMenuOpen(false);
      } catch {
        setProfileActionError('Could not switch profiles. Check device storage and try again.');
      }
    },
    [applyLocalProfileSettings, buildCurrentDataSnapshot, userProfile]
  );

  const handleDeleteLocalProfile = useCallback(
    (profile: UserProfile) => {
      if (!window.confirm(`Delete the local profile "${profile.name}" from this device?`)) return;
      try {
        deleteProfileVault(profile.id);
        const remainingProfiles = deleteProfileFromRegistry(profile);
        setSavedProfiles(remainingProfiles);
        setProfileActionError('');
        if (!isSameLocalProfile(profile, userProfile)) return;

        if (remainingProfiles.length > 0) {
          const next = remainingProfiles[0];
          if (next.authProtected) {
            setUserProfile(next);
            setAuthTargetProfile(next);
            setAuthModalMode('signin');
            setAccountMenuOpen(false);
            return;
          }
          void handleSwitchLocalProfile(next);
          return;
        }

        markSessionLocked();
        localStorage.removeItem(ACTIVE_PROFILE_STORAGE_KEY);
        setUserProfile(DEFAULT_LOCAL_PROFILE);
        setProfileSetupRequired(true);
        setProfileEditorMode('create');
        setProfileEditingProfile(null);
        setProfileModalOpen(false);
        setAuthTargetProfile(null);
        setAuthModalMode('signup');
        setAccountMenuOpen(false);
      } catch {
        setProfileActionError('Could not delete this profile. Check device storage and try again.');
      }
    },
    [handleSwitchLocalProfile, userProfile]
  );

  const handleSaveUserProfile = useCallback(
    async (profile: UserProfile, rawPassword?: string) => {
      const shouldActivate =
        profileEditorMode === 'create' ||
        (profileEditingProfile !== null && isSameLocalProfile(profileEditingProfile, userProfile));
      let actionError = '';
      let finalProfile = profile;

      if (rawPassword && profile.id) {
        try {
          const { hashHex, saltHex } = await hashSecret(rawPassword);
          finalProfile = {
            ...profile,
            authProtected: true,
            passwordHash: hashHex,
            passwordSalt: saltHex,
            vaultSaltHex: saltHex,
          };
          saveProfileToRegistry(finalProfile);

          // If this is the very first profile being created, keep existing library/preferences inside its vault.
          // If adding an extra account alongside an existing one, start a fresh isolated vault for it.
          const isSecondAccount = profileEditorMode === 'create' && savedProfiles.length > 0;
          const initialSnapshot: UserDataSnapshot = isSecondAccount
            ? {
                version: 1,
                savedAt: Date.now(),
                profileId: finalProfile.id!,
                settings: {
                  ...DEFAULT_SETTINGS,
                  glassStyle: finalProfile.glassStyle ?? DEFAULT_SETTINGS.glassStyle,
                  audioQuality: finalProfile.audioQuality ?? DEFAULT_SETTINGS.audioQuality,
                  dataNetworkMode: finalProfile.dataNetworkMode ?? DEFAULT_SETTINGS.dataNetworkMode,
                  inkMode: finalProfile.inkMode ?? DEFAULT_SETTINGS.inkMode,
                  favoriteArtists: finalProfile.favoriteArtists ?? [],
                  manualInk: {
                    accent: finalProfile.accentColor,
                    seekbar: finalProfile.accentColor,
                    lyrics: finalProfile.accentColor,
                  },
                },
                favoriteIds: [],
                bannedIds: [],
                recentIds: [],
                flowStats: {},
                searchHistory: [],
                followedArtists: [],
                playlists: [],
                savedOnlineTracks: {},
                catalogueMode: 'worldwide',
              }
            : buildCurrentDataSnapshot(finalProfile.id!);

          if (isSecondAccount) {
            await hydrateActiveWorkingData(finalProfile, initialSnapshot);
            setFavoriteIds([]);
            setBannedIds([]);
            setRecentIds([]);
            setFlowStats({});
            setSearchHistory([]);
            setFollowedArtists([]);
            setPlaylists([]);
            setOnlineTracksMap({});
          }

          await saveProfileVaultWithPassword(finalProfile.id!, initialSnapshot, rawPassword, saltHex);
          markSessionUnlocked(finalProfile.id!);
        } catch {
          actionError = 'Could not encrypt profile vault. Check browser storage permissions.';
        }
      }

      setSavedProfiles(loadSavedProfiles());
      if (shouldActivate) {
        try {
          localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, JSON.stringify(finalProfile));
          setUserProfile(finalProfile);
          applyLocalProfileSettings(finalProfile);
        } catch {
          actionError = 'Could not activate this profile. Check device storage and try again.';
        }
      }
      setProfileSetupRequired(false);
      setProfileModalOpen(false);
      setProfileEditingProfile(null);
      setAuthModalMode(null);
      setProfileActionError(actionError);
      showToast(`Welcome to SRN, ${finalProfile.name}!`);
    },
    [
      applyLocalProfileSettings,
      buildCurrentDataSnapshot,
      profileEditorMode,
      profileEditingProfile,
      savedProfiles.length,
      showToast,
      userProfile,
    ]
  );

  const handleNextTrack = useCallback(() => {
    advanceNext(stateRef.current.settings.automixEnabled, true);
  }, [advanceNext]);

  const handleSeekTrack = useCallback((t: number) => {
    if (usingHiddenYtRef.current) {
      hiddenYtRef.current?.seekTo(t);
    } else {
      dspPipeline.seek(t);
    }
    stateRef.current.currentTime = t;
    setCurrentTime(t);
    persistCurrentPlaybackState(t);
    const dur = usingHiddenYtRef.current
      ? hiddenYtRef.current?.getDuration() || stateRef.current.duration
      : dspPipeline.getDuration() || stateRef.current.duration;
    const nativeBridge = (
      window as unknown as {
        SrnNative?: {
          updateMediaSession?: (
            title: string,
            artist: string,
            album: string,
            coverUrl: string,
            isPlaying: boolean,
            positionMs: number,
            durationMs: number,
            playbackRate: number
          ) => void;
        };
      }
    ).SrnNative;
    const activeTrack =
      stateRef.current.currentIndex >= 0
        ? stateRef.current.tracksById[stateRef.current.queueIds[stateRef.current.currentIndex]]
        : undefined;
    if (nativeBridge?.updateMediaSession && activeTrack && dur > 0) {
      nativeBridge.updateMediaSession(
        activeTrack.title,
        activeTrack.artist,
        activeTrack.album || 'SRN',
        resolvedMediaArtworkRef.current || activeTrack.coverUrl || '',
        stateRef.current.isPlaying,
        Math.round(Math.max(0, t) * 1000),
        Math.round(dur * 1000),
        stateRef.current.settings.playbackRate || 1
      );
    } else if ('mediaSession' in navigator && typeof navigator.mediaSession.setPositionState === 'function') {
      if (dur > 0 && Number.isFinite(dur)) {
        try {
          navigator.mediaSession.setPositionState({
            duration: dur,
            playbackRate: stateRef.current.settings.playbackRate || 1,
            position: Math.max(0, Math.min(dur, t)),
          });
        } catch {}
      }
    }
  }, [persistCurrentPlaybackState]);

  const handleExpandNowPlaying = useCallback(() => setNowPlayingOpen(true), []);
  const handleCloseNowPlaying = useCallback(() => setNowPlayingOpen(false), []);
  const handleToggleQueueDrawer = useCallback(() => setQueueDrawerOpen((v) => !v), []);
  const handleOpenDspDrawer = useCallback(() => setDspDrawerOpen(true), []);
  const handleOpenTelemetryModal = useCallback(() => setTelemetryOpen(true), []);
  const handleOpenSleepModal = useCallback(() => setSleepModalOpen(true), []);
  const handlePlayAtIndex = useCallback((idx: number) => {
    void playAtQueueIndex(idx, false);
  }, [playAtQueueIndex]);
  const handleRefreshSmartShuffle = useCallback(() => {
    const idx = stateRef.current.currentIndex;
    const id = stateRef.current.queueIds[idx];
    const t = id ? stateRef.current.tracksById[id] : undefined;
    if (t) void weaveSmartShuffleForTrack(t, true);
  }, [weaveSmartShuffleForTrack]);
  const handleRetryFetchLyrics = useCallback(() => {
    const idx = stateRef.current.currentIndex;
    const id = stateRef.current.queueIds[idx];
    const t = id ? stateRef.current.tracksById[id] : undefined;
    if (t) void loadLyricsForTrack(t, true);
  }, [loadLyricsForTrack]);
  const handleOpenSearchTab = useCallback(() => navigateTab('search'), [navigateTab]);

  const handleExplicitPlay = useCallback(async () => {
    const { queueIds: q, currentIndex: idx, tracksById: map, currentTime: resumeSec } = stateRef.current;
    const active = idx >= 0 ? map[q[idx]] : undefined;
    if (!active) {
      if (q.length > 0) await playAtQueueIndex(0);
      return;
    }
    if (usingHiddenYtRef.current && active.ytVideoId) {
      hiddenYtRef.current?.play();
      setIsPlaying(true);
      return;
    }
    const seekAt = resumeSec > 0.5 ? resumeSec : undefined;
    if (!dspPipeline.hasActiveSource()) {
      await playAtQueueIndex(idx >= 0 ? idx : 0, false, seekAt);
    } else {
      try {
        await dspPipeline.play();
        setIsPlaying(true);
      } catch {
        await playAtQueueIndex(idx >= 0 ? idx : 0, false, seekAt);
      }
    }
  }, [playAtQueueIndex]);

  const handleExplicitPause = useCallback(() => {
    if (usingHiddenYtRef.current) {
      hiddenYtRef.current?.pause();
    }
    dspPipeline.pause();
    setIsPlaying(false);
    persistCurrentPlaybackState();
  }, [persistCurrentPlaybackState]);

  // Save queue & timestamp continuously on queue shifts, pause, app minimize, or tab/app close
  useEffect(() => {
    if (queueIds.length > 0 && currentIndex >= 0) {
      persistCurrentPlaybackState();
    }
  }, [currentIndex, queueIds, persistCurrentPlaybackState]);

  useEffect(() => {
    const handleSaveEvent = () => {
      persistCurrentPlaybackState();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        persistCurrentPlaybackState();
      }
    };
    window.addEventListener('beforeunload', handleSaveEvent);
    window.addEventListener('pagehide', handleSaveEvent);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('beforeunload', handleSaveEvent);
      window.removeEventListener('pagehide', handleSaveEvent);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [persistCurrentPlaybackState]);

  // Native Android (SrnMediaService) + Web Browser MediaSession lock screen metadata, artwork & seekbar sync
  useEffect(() => {
    if (!currentTrack) return;
    let cancelled = false;

    const nativeBridge = (
      window as unknown as {
        SrnNative?: {
          updateMediaSession?: (
            title: string,
            artist: string,
            album: string,
            coverUrl: string,
            isPlaying: boolean,
            positionMs: number,
            durationMs: number,
            playbackRate: number
          ) => void;
        };
      }
    ).SrnNative;

    const applyMetadata = (artworkSrc: string | null) => {
      if (cancelled) return;
      resolvedMediaArtworkRef.current = artworkSrc || '';
      const dur = duration > 0 ? duration : currentTrack.duration ?? 0;
      const pos = usingHiddenYtRef.current
        ? hiddenYtRef.current?.getCurrentTime() ?? stateRef.current.currentTime
        : dspPipeline.hasActiveSource()
        ? dspPipeline.getCurrentTime()
        : stateRef.current.currentTime;

      if (nativeBridge?.updateMediaSession) {
        nativeBridge.updateMediaSession(
          currentTrack.title,
          currentTrack.artist,
          currentTrack.album || 'SRN - Web Audio Player',
          artworkSrc || '',
          isPlaying,
          Math.round(Math.max(0, pos) * 1000),
          Math.round(Math.max(0, dur) * 1000),
          settings.playbackRate || 1
        );
        return;
      }

      if (!('mediaSession' in navigator)) return;
      try {
        const artwork = artworkSrc
          ? [
              { src: artworkSrc, sizes: '192x192' },
              { src: artworkSrc, sizes: '512x512' },
            ]
          : [];
        navigator.mediaSession.metadata = new MediaMetadata({
          title: currentTrack.title,
          artist: currentTrack.artist,
          album: currentTrack.album || 'SRN - Web Audio Player',
          artwork,
        });
        navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
      } catch {
        // Ignore MediaMetadata errors on unsupported browsers
      }
    };

    const rawCover = currentTrack.coverUrl;
    if (rawCover && rawCover.startsWith('data:image/svg+xml')) {
      // Rasterize SVG data URLs to PNG cleanly for Android/OS lock screen artwork
      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 256;
          canvas.height = 256;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, 256, 256);
            applyMetadata(canvas.toDataURL('image/png'));
            return;
          }
        } catch {}
        applyMetadata(null);
      };
      img.onerror = () => applyMetadata(null);
      img.src = rawCover;
    } else {
      applyMetadata(rawCover || null);
    }

    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id, currentTrack?.title, currentTrack?.artist, currentTrack?.album, currentTrack?.coverUrl, duration, isPlaying, settings.playbackRate]);

  // Native Android Lock Screen Action Dispatcher (window.__srnMediaAction)
  useEffect(() => {
    const win = window as unknown as {
      __srnMediaAction?: (action: string, value?: number) => void;
    };
    win.__srnMediaAction = (action: string, value = 0) => {
      if (action === 'play') {
        void handleExplicitPlay();
      } else if (action === 'pause') {
        handleExplicitPause();
      } else if (action === 'toggle') {
        if (stateRef.current.isPlaying) {
          handleExplicitPause();
        } else {
          void handleExplicitPlay();
        }
      } else if (action === 'next') {
        advanceNext(stateRef.current.settings.automixEnabled, true);
      } else if (action === 'prev') {
        handlePrev();
      } else if (action === 'seekto') {
        const targetSec = Math.max(0, value / 1000);
        handleSeekTrack(targetSec);
      }
    };
    return () => {
      delete win.__srnMediaAction;
    };
  }, [advanceNext, handleExplicitPause, handleExplicitPlay, handlePrev, handleSeekTrack]);

  useEffect(() => {
    if (!('mediaSession' in navigator) || typeof navigator.mediaSession.setPositionState !== 'function') {
      return;
    }
    const dur = duration > 0 ? duration : currentTrack?.duration ?? 0;
    if (!currentTrack || dur <= 0 || !Number.isFinite(dur)) return;
    try {
      const livePos = usingHiddenYtRef.current
        ? hiddenYtRef.current?.getCurrentTime() ?? stateRef.current.currentTime
        : dspPipeline.hasActiveSource()
        ? dspPipeline.getCurrentTime()
        : stateRef.current.currentTime;
      const pos = Math.max(0, Math.min(dur, livePos));
      navigator.mediaSession.setPositionState({
        duration: dur,
        playbackRate: settings.playbackRate || 1,
        position: Number.isFinite(pos) ? pos : 0,
      });
    } catch {
      // Ignore invalid position state on unsupported platforms
    }
  }, [currentTrack?.id, duration, isPlaying, settings.playbackRate]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const handlers: [MediaSessionAction, MediaSessionActionHandler | null][] = [
      ['play', () => { void handleExplicitPlay(); }],
      ['pause', () => { handleExplicitPause(); }],
      ['stop', () => { handleExplicitPause(); }],
      ['previoustrack', () => { handlePrev(); }],
      ['nexttrack', () => { advanceNext(stateRef.current.settings.automixEnabled, true); }],
      [
        'seekbackward',
        (details) => {
          const offset = details.seekOffset ?? 10;
          const curPos = usingHiddenYtRef.current
            ? hiddenYtRef.current?.getCurrentTime() ?? stateRef.current.currentTime
            : dspPipeline.getCurrentTime();
          handleSeekTrack(Math.max(0, curPos - offset));
        },
      ],
      [
        'seekforward',
        (details) => {
          const offset = details.seekOffset ?? 10;
          const activeTrack =
            stateRef.current.tracksById[stateRef.current.queueIds[stateRef.current.currentIndex]];
          const max =
            (usingHiddenYtRef.current
              ? hiddenYtRef.current?.getDuration()
              : dspPipeline.getDuration()) ||
            activeTrack?.duration ||
            stateRef.current.duration ||
            0;
          const curPos = usingHiddenYtRef.current
            ? hiddenYtRef.current?.getCurrentTime() ?? stateRef.current.currentTime
            : dspPipeline.getCurrentTime();
          handleSeekTrack(Math.min(max, curPos + offset));
        },
      ],
      [
        'seekto',
        (details) => {
          if (typeof details.seekTime === 'number') {
            handleSeekTrack(details.seekTime);
          }
        },
      ],
    ];
    for (const [action, handler] of handlers) {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // Ignore unsupported MediaSession action handlers
      }
    }
  }, [advanceNext, handleExplicitPause, handleExplicitPlay, handlePrev, handleSeekTrack]);

  const canGoBack =
    nowPlayingOpen ||
    settingsOpen ||
    profileDashboardOpen ||
    queueDrawerOpen ||
    dspDrawerOpen ||
    customDrawerOpen ||
    sleepModalOpen ||
    telemetryOpen ||
    hasSubViewBack ||
    navHistory.length > 0;

  const isLight = settings.theme === 'light';
  const shellBg = isLight
    ? 'text-zinc-900'
    : 'text-white';
  const sidebarBg = isLight
    ? 'bg-white/85 border-black/10'
    : settings.theme === 'oled'
    ? 'bg-black/95 border-white/10'
    : 'bg-zinc-950/75 border-white/10';

  const navItems: { id: NavTab; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'home', label: 'Home', shortLabel: 'Home', icon: Home },
    { id: 'radio', label: 'Radio', shortLabel: 'Radio', icon: Radio },
    { id: 'search', label: 'Search', shortLabel: 'Search', icon: Search },
    { id: 'library', label: 'Library', shortLabel: 'Library', icon: Library },
    { id: 'classipod', label: 'Pod', shortLabel: 'Pod', icon: Disc3 },
  ];

  const dockCompact = useScrollDock(
    Boolean(currentTrack) && !nowPlayingOpen && activeTab !== 'classipod' && activeTab !== 'search',
    activeTab
  );

  const hasNextTrack =
    queueIds.length > 0 &&
    (currentIndex + 1 < queueIds.length ||
      settings.repeatMode === 'all' ||
      flowActive ||
      settings.autoplaySimilar);

  return (
    <div
      data-glass={settings.glassStyle}
      className={`min-h-screen flex flex-col lg:flex-row ink-transition ${shellBg} ${
        settings.reducedMotion ? 'reduced-motion' : ''
      }`}
      style={{ backgroundColor: 'var(--ink-bg)' }}
    >
      {/* Lightweight GPU-Composited Animated Ambient Gradient */}
      {settings.theme !== 'oled' && (
        <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
          <div
            className="absolute -top-28 -left-24 w-[420px] h-[420px] rounded-full blur-3xl opacity-75 srn-aura-orb"
            style={{
              background: 'radial-gradient(circle, var(--ink-glow) 0%, transparent 70%)',
            }}
          />
          <div
            className="absolute -bottom-32 -right-24 w-[400px] h-[400px] rounded-full blur-3xl opacity-60 srn-aura-orb-reverse"
            style={{
              background: 'radial-gradient(circle, rgba(123,140,255,0.22) 0%, transparent 70%)',
            }}
          />
        </div>
      )}

      {profileDashboardOpen && (
        <Suspense fallback={null}>
          <UserProfileDashboard
            profile={userProfile}
            theme={settings.theme}
            followedArtists={followedArtists}
            favoriteTracks={favoriteIds.map((id) => tracksById[id]).filter((track): track is Track => Boolean(track))}
            favoriteCount={favoriteIds.length}
            recentTracks={recentIds.map((id) => tracksById[id]).filter((track): track is Track => Boolean(track))}
            playlists={playlists}
            tracksById={tracksById}
            totalPlays={Object.values(flowStats).reduce((total, stats) => total + (stats.plays || 0), 0)}
            totalListeningSeconds={Object.values(flowStats).reduce(
              (total, stats) => total + (stats.totalSecondsListened || 0),
              0
            )}
            onClose={() => setProfileDashboardOpen(false)}
            onEditPassStudio={() => {
              setProfileDashboardOpen(false);
              openEditLocalProfile(userProfile);
            }}
            onOpenSettings={() => {
              setProfileDashboardOpen(false);
              setSettingsOpen(true);
            }}
            onUpdateProfile={(updated) => {
              try {
                localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, JSON.stringify(updated));
              } catch {}
              setSavedProfiles(saveProfileToRegistry(updated));
              setUserProfile(updated);
              if (updated.accentColor && updated.accentColor !== userProfile.accentColor) {
                updateSettings({
                  manualInk: {
                    accent: updated.accentColor,
                    seekbar: updated.accentColor,
                    lyrics: updated.accentColor,
                  },
                });
              }
            }}
            onToggleFollowArtist={handleToggleFollowArtist}
            onPlayFollowedArtist={handlePlayFollowedArtist}
            onOpenLibrary={() => {
              setProfileDashboardOpen(false);
              navigateTab('library');
            }}
            onOpenSecuritySetup={() => {
              setProfileDashboardOpen(false);
              setAuthTargetProfile(userProfile);
              setAuthModalMode('set-password');
            }}
            onExportBackup={() => {
              setProfileDashboardOpen(false);
              setAuthTargetProfile(userProfile);
              setAuthModalMode('export-backup');
            }}
            onLockSession={() => {
              void handleLockSession();
            }}
            onOpenExplore={() => {
              setProfileDashboardOpen(false);
              navigateTab('ytmusic');
            }}
            onPlayTrack={(track, contextTracks) => {
              if (track.isBuiltIn) handlePlayTrack(track.id);
              else handlePlayOnlineTrack(track, contextTracks);
            }}
            onNotify={showToast}
          />
        </Suspense>
      )}

      {/* Left Sidebar (Desktop) */}
      <aside
        className={`hidden lg:flex relative z-20 w-64 h-screen sticky top-0 border-r backdrop-blur-md flex-col justify-between p-4 shrink-0 ${sidebarBg}`}
      >
        <div className="space-y-5">
          {/* Brand + Profile */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setProfileDashboardOpen(true)}
              className="flex items-center gap-2.5 text-left group srn-card-interactive"
              title="Open My Profile"
            >
              {userProfile.avatarUrl ? (
                <img
                  src={userProfile.avatarUrl}
                  alt={userProfile.name}
                  className="w-8 h-8 rounded-full object-cover border border-white/15 shrink-0 shadow-lg"
                />
              ) : (
                <SrnLogo size={30} animated playing={isPlaying} className="shrink-0 drop-shadow-lg" />
              )}
              <div>
                <div className="text-base font-black tracking-tight group-hover:text-[var(--ink-primary)] transition-colors">SRN</div>
                <div className="text-[10px] uppercase tracking-widest opacity-55 flex items-center gap-1.5">
                  <span>{userProfile ? userProfile.name : 'Pro Stream'}</span>
                </div>
              </div>
            </button>
          </div>

          {/* Primary Nav */}
          <nav className="flex flex-col gap-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => navigateTab(item.id)}
                  className={`flex items-center justify-start gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition ${
                    active ? 'shadow-sm' : 'opacity-70 hover:opacity-100 hover:bg-zinc-500/10'
                  }`}
                  style={
                    active
                      ? { background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }
                      : undefined
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Utility / DSP Quick Actions */}
        <div className="flex flex-col gap-2 pt-4 border-t border-zinc-500/15">
          <button
            onClick={handleStartFlow}
            className="flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold bg-zinc-500/10 hover:bg-zinc-500/15 transition"
          >
            <span className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-[var(--ink-primary)]" />
              Start Flow Mix
            </span>
            {flowActive && (
              <span className="w-2 h-2 rounded-full bg-emerald-400" title="Flow active" />
            )}
          </button>

          <button
            onClick={() => setDspDrawerOpen(true)}
            className="flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold bg-zinc-500/10 hover:bg-zinc-500/15 transition"
          >
            <span className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[var(--ink-primary)]" />
              Audio DSP &amp; EQ
            </span>
            {settings.singMode !== 'off' && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--ink-primary)] text-[var(--ink-on-primary)]">
                SING
              </span>
            )}
          </button>

          <button
            onClick={() => setTelemetryOpen(true)}
            className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold bg-zinc-500/10 hover:bg-zinc-500/15 transition"
          >
            <Cpu className="w-4 h-4 text-[var(--ink-primary)]" />
            Signal Telemetry
          </button>

          <button
            onClick={() => setSettingsOpen(true)}
            className="flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold bg-zinc-500/10 hover:bg-zinc-500/15 transition"
          >
            <span className="flex items-center gap-2">
              <Settings className="w-4 h-4 text-[var(--ink-primary)]" />
              Settings
            </span>
            <span className="text-[10px] opacity-65">
              {catalogueMode === 'hires' ? 'Hi-Res' : 'Worldwide'}
            </span>
          </button>

          <button
            onClick={() => setCustomDrawerOpen(true)}
            className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold bg-zinc-500/10 hover:bg-zinc-500/15 transition"
          >
            <Palette className="w-4 h-4 text-[var(--ink-primary)]" />
            Customisation Hub
          </button>

          <button
            onClick={() => setSleepModalOpen(true)}
            className="flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold bg-zinc-500/10 hover:bg-zinc-500/15 transition"
          >
            <span className="flex items-center gap-2">
              <Moon className="w-4 h-4 text-[var(--ink-primary)]" />
              Sleep Timer
            </span>
            {(sleepRemainingSec !== null || sleepAfterTrack) && (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--ink-primary)] text-[var(--ink-on-primary)]">
                {sleepAfterTrack
                  ? '1 Track'
                  : `${Math.floor((sleepRemainingSec ?? 0) / 60)}m`}
              </span>
            )}
          </button>
        </div>
      </aside>

      {/* Mobile & Tablet Clean Header (Apple Music bold Home title + Profile Avatar) */}
      <header
        className={`lg:hidden sticky top-0 z-30 backdrop-blur-xl srn-gpu px-4 pt-[max(0.65rem,env(safe-area-inset-top))] pb-2.5 ${
          isLight
            ? 'bg-white/90'
            : settings.theme === 'oled'
            ? 'bg-black/90'
            : 'bg-zinc-950/80'
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            {activeTab === 'home' ? (
              <div className="flex flex-col">
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] opacity-50 truncate">
                  {userProfile.name && userProfile.name !== 'Listener'
                    ? `${getTimeGreeting()} · ${userProfile.name}`
                    : getTimeGreeting()}
                </span>
                <h1 className="text-[28px] sm:text-[32px] leading-tight font-black tracking-tight">
                  Home
                </h1>
              </div>
            ) : (
              <div className="flex items-center gap-2.5 min-w-0">
                <SrnLogo size={22} animated playing={isPlaying} className="shrink-0" />
                <h1 className="text-[24px] sm:text-[26px] leading-tight font-black tracking-tight truncate">
                  {navItems.find((n) => n.id === activeTab)?.label ?? 'Home'}
                </h1>
              </div>
            )}
          </div>

          <button
            onClick={() => {
              setAccountMenuView('main');
              setAccountMenuOpen((v) => !v);
            }}
            className="w-9 h-9 rounded-full bg-white/[0.1] border border-white/15 font-black text-xs flex items-center justify-center shrink-0 active:scale-95 transition relative overflow-hidden shadow-md"
            title="Account & Settings"
            aria-label="Account and Settings"
          >
            {userProfile.avatarUrl ? (
              <img src={userProfile.avatarUrl} alt={userProfile.name} className="w-full h-full object-cover" />
            ) : userProfile.name !== 'Listener' ? (
              <span>{userProfile.name[0]?.toUpperCase()}</span>
            ) : (
              <User className="w-4 h-4 text-white/85" />
            )}
          </button>
        </div>
      </header>

      {/* Floating Liquid Glass Switch Account & Catalogue Popover (Matches Video Frames 00:21 - 00:28) */}
      {accountMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px]"
          onClick={() => setAccountMenuOpen(false)}
        >
          <div
            className="absolute top-[max(4rem,calc(env(safe-area-inset-top)+3.25rem))] right-3.5 w-[min(340px,calc(100vw-1.75rem))] max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-3xl liquid-glass-sheet p-4 text-white space-y-3 srn-popover-in"
            onClick={(e) => e.stopPropagation()}
          >
            {accountMenuView === 'main' ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    setProfileDashboardOpen(true);
                  }}
                  className="w-full flex items-center gap-3 rounded-2xl border border-white/15 bg-white/[0.07] p-2.5 text-left transition hover:bg-white/[0.11] active:scale-[0.99]"
                >
                  <span
                    className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full text-sm font-black shadow"
                    style={{ background: userProfile.accentColor || '#fa2d48', color: '#fff' }}
                  >
                    {userProfile.avatarUrl ? (
                      <img src={userProfile.avatarUrl} alt={userProfile.name} className="h-full w-full object-cover" />
                    ) : (
                      userProfile.name[0]?.toUpperCase() || 'S'
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="block truncate text-sm font-extrabold">{userProfile.name}</span>
                      {userProfile.authProtected ? (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300 shrink-0">
                          <Lock className="w-2.5 h-2.5" />
                          Protected
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300 shrink-0">
                          Unsecured
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-[11px] text-white/60">
                      {userProfile.email
                        ? userProfile.email
                        : `${(userProfile.followers ?? []).length} followers · ${followedArtists.length} following`}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-white/75 shrink-0">
                    View
                    <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </button>

                <div className="flex items-center justify-between gap-2 px-1">
                  <div>
                    <div className="text-[13px] font-extrabold text-white/85">Profiles on this device</div>
                    <div className="text-[10px] text-white/45 mt-0.5">Stored locally · instant switch</div>
                  </div>
                  <button
                    type="button"
                    onClick={openCreateLocalProfile}
                    className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1.5 text-[10px] font-extrabold text-black transition hover:scale-105 active:scale-95"
                    aria-label="Create a local profile"
                  >
                    <Plus className="h-3 w-3" />
                    Add
                  </button>
                </div>

                <div className="space-y-1.5">
                  {savedProfiles.map((profile) => {
                    const active = isSameLocalProfile(profile, userProfile);
                    return (
                      <div
                        key={profile.id ?? profile.name}
                        className={`flex items-center gap-1.5 rounded-2xl border px-2 py-1.5 transition ${
                          active ? 'border-white/25 bg-white/[0.1]' : 'border-white/10 bg-white/[0.035]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSwitchLocalProfile(profile)}
                          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl text-left"
                          aria-label={`Switch to ${profile.name}`}
                        >
                          <span
                            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-black shadow"
                            style={{ background: profile.accentColor || '#fa2d48', color: '#fff' }}
                          >
                            {profile.name[0]?.toUpperCase() || 'S'}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1 truncate text-xs font-extrabold">
                              <span className="truncate">{profile.name}</span>
                              {profile.authProtected && (
                                <Lock className="h-3 w-3 shrink-0 text-emerald-300" />
                              )}
                            </span>
                            <span className="block truncate text-[9px] text-white/50">
                              {active
                                ? userProfile.email || 'Active account'
                                : profile.email || profile.handle || 'Protected account'}
                            </span>
                          </span>
                          {active && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-300" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditLocalProfile(profile)}
                          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white"
                          aria-label={`Edit ${profile.name}`}
                          title="Edit profile"
                        >
                          <Settings className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteLocalProfile(profile)}
                          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/50 transition hover:bg-rose-400/15 hover:text-rose-200"
                          aria-label={`Delete ${profile.name}`}
                          title="Delete local profile"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                  {savedProfiles.length === 0 && (
                    <p className="rounded-2xl border border-dashed border-white/15 px-3 py-4 text-center text-[11px] text-white/55">
                      Create a local profile to personalize SRN on this device.
                    </p>
                  )}
                  {profileActionError && (
                    <p role="alert" className="px-2 text-[10px] font-semibold text-rose-200">
                      {profileActionError}
                    </p>
                  )}
                </div>

                <div className="space-y-0.5 border-t border-white/10 pt-1 text-xs font-semibold">
                  <button
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setProfileDashboardOpen(true);
                    }}
                    className="w-full flex items-center gap-3 px-2.5 py-2.5 rounded-xl hover:bg-white/10 transition text-left"
                  >
                    <User className="w-4 h-4 opacity-85" />
                    <span>My Profile</span>
                  </button>
                  <button
                    onClick={() => openEditLocalProfile(userProfile)}
                    className="w-full flex items-center gap-3 px-2.5 py-2.5 rounded-xl hover:bg-white/10 transition text-left"
                  >
                    <UserCheck className="w-4 h-4 opacity-85" />
                    <span>Manage Pass &amp; Studio</span>
                  </button>
                  <button
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setAuthTargetProfile(userProfile);
                      setAuthModalMode('set-password');
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2.5 rounded-xl hover:bg-white/10 transition text-left"
                  >
                    <span className="flex items-center gap-3">
                      <ShieldCheck className="w-4 h-4 text-emerald-300" />
                      <span>{userProfile.authProtected ? 'Security & Password' : 'Secure Account'}</span>
                    </span>
                    {!userProfile.authProtected && (
                      <span className="text-[10px] font-bold text-amber-300">Setup</span>
                    )}
                  </button>
                  {userProfile.authProtected && (
                    <button
                      onClick={() => {
                        void handleLockSession();
                      }}
                      className="w-full flex items-center gap-3 px-2.5 py-2.5 rounded-xl hover:bg-rose-500/15 text-rose-300 transition text-left"
                    >
                      <Lock className="w-4 h-4" />
                      <span>Lock &amp; Sign Out</span>
                    </button>
                  )}
                  <button
                    onClick={() => setAccountMenuView('catalogue')}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2.5 rounded-xl hover:bg-white/10 transition text-left"
                  >
                    <span className="flex items-center gap-3">
                      <Disc3 className="w-4 h-4 opacity-85" />
                      <span>Music catalogue</span>
                    </span>
                    <span className="text-[11px] text-white/65 font-semibold">
                      {catalogueMode === 'hires' ? 'Hi-Res' : 'Worldwide'}
                    </span>
                  </button>
                  <button
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setDspDrawerOpen(true);
                    }}
                    className="w-full flex items-center justify-between gap-3 px-2.5 py-2.5 rounded-xl hover:bg-white/10 transition text-left"
                  >
                    <span className="flex items-center gap-3">
                      <Sliders className="w-4 h-4 opacity-85" />
                      <span>Audio DSP &amp; 10-Band EQ</span>
                    </span>
                    {settings.singMode !== 'off' && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--ink-primary)]">SING</span>
                    )}
                  </button>
                  <button
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setSleepModalOpen(true);
                    }}
                    className="w-full flex items-center justify-between gap-3 px-2.5 py-2.5 rounded-xl hover:bg-white/10 transition text-left"
                  >
                    <span className="flex items-center gap-3">
                      <Moon className="w-4 h-4 opacity-85" />
                      <span>Sleep Timer</span>
                    </span>
                    {(sleepRemainingSec !== null || sleepAfterTrack) && (
                      <span className="text-[10px] font-mono text-[var(--ink-primary)]">
                        {sleepAfterTrack ? '1 Track' : `${Math.floor((sleepRemainingSec ?? 0) / 60)}m`}
                      </span>
                    )}
                  </button>
                  <button
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setSettingsOpen(true);
                    }}
                    className="w-full flex items-center gap-3 px-2.5 py-2.5 rounded-xl hover:bg-white/10 transition text-left"
                  >
                    <Settings className="w-4 h-4 opacity-85" />
                    <span>Settings</span>
                  </button>
                </div>
              </>
            ) : (
              /* Catalogue Selector Sub-View (Matches Video Frame 00:24 - 00:28) */
              <div className="space-y-3 srn-fade-in">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setAccountMenuView('main')}
                    className="p-1.5 rounded-full hover:bg-white/10 transition"
                    aria-label="Back to account menu"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="text-[15px] font-extrabold">Catalogue</div>
                </div>
                <p className="text-[11px] text-white/60 leading-relaxed px-1">
                  SRN applies your active music catalog routing live across Search &amp; Home.
                </p>

                <div className="space-y-2 pt-1">
                  <button
                    onClick={() => {
                      setCatalogueMode('worldwide');
                      try {
                        localStorage.setItem('srn_catalogue_mode', 'worldwide');
                      } catch {}
                      updateSettings({
                        audioQuality: 'studio',
                        spatialEnabled: true,
                        loudnessNormalization: true,
                      });
                      setAccountMenuView('main');
                      showToast('Switched to Worldwide Music Catalogue');
                    }}
                    className={`w-full p-3 rounded-2xl text-left transition flex items-start justify-between gap-3 ${
                      catalogueMode === 'worldwide'
                        ? 'bg-white/[0.11] border border-white/25'
                        : 'bg-white/[0.04] hover:bg-white/[0.08] border border-transparent'
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div className="text-xs font-extrabold">Worldwide All Music</div>
                      <div className="text-[11px] text-white/55 leading-snug">
                        Full-length songs across worldwide music catalogs in every language.
                      </div>
                    </div>
                    {catalogueMode === 'worldwide' && (
                      <Check className="w-4 h-4 text-white shrink-0 mt-0.5" />
                    )}
                  </button>

                  <button
                    onClick={() => {
                      setCatalogueMode('hires');
                      try {
                        localStorage.setItem('srn_catalogue_mode', 'hires');
                      } catch {}
                      updateSettings({
                        audioQuality: 'high',
                        spatialEnabled: false,
                        loudnessNormalization: true,
                      });
                      setAccountMenuView('main');
                      showToast('Prioritizing 320K Hi-Res Studio streams');
                    }}
                    className={`w-full p-3 rounded-2xl text-left transition flex items-start justify-between gap-3 ${
                      catalogueMode === 'hires'
                        ? 'bg-white/[0.11] border border-white/25'
                        : 'bg-white/[0.04] hover:bg-white/[0.08] border border-transparent'
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div className="text-xs font-extrabold">320K Hi-Res Direct</div>
                      <div className="text-[11px] text-white/55 leading-snug">
                        Uncolored 320kbps AAC direct CDN streams with Replay/Flow telemetry priority.
                      </div>
                    </div>
                    {catalogueMode === 'hires' && (
                      <Check className="w-4 h-4 text-white shrink-0 mt-0.5" />
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="relative z-10 flex-1 min-w-0 px-3.5 sm:px-8 pt-4 lg:pt-6 pb-40 lg:pb-28">
        <div key={activeTab} className="max-w-6xl mx-auto space-y-6 srn-tab-enter">
          {(activeTab === 'home' || activeTab === 'radio') && (
            <HomeView
              key={activeTab}
              mode={activeTab === 'radio' ? 'radio' : 'home'}
              onStartRadio={handleStartSongRadio}
              offlineTracks={offlineCachedTracks}
              tracks={tracks}
              tracksById={tracksById}
              recentIds={recentIds}
              favoriteIds={favoriteIds}
              bannedIds={bannedIds}
              flowStats={flowStats}
              flowActive={flowActive}
              currentTrackId={currentTrack?.id ?? null}
              isPlaying={isPlaying}
              settings={settings}
              onStartFlow={handleStartFlow}
              onPlayTrack={handlePlayTrack}
              onAddToQueue={handleAddToQueue}
              onPlayOnlineTrack={handlePlayOnlineTrack}
              onShuffleOnlineTracks={handleShuffleOnlineTracks}
              onAddOnlineTrackToQueue={handleAddOnlineTrackToQueue}
              onToggleLike={handleToggleLike}
              onUnbanAll={handleUnbanAll}
              onOpenCustomisation={handleOpenCustomisation}
              onUpdateFlowTuner={handleUpdateFlowTuner}
              onOpenSearch={handleOpenSearchTab}
              registerBackHandler={registerSubViewBack}
              onNotify={showToast}
              onDownloadTrack={handleDownloadSong}
              onOpenTrackMenu={setActionModalTrack}
              userName={userProfile?.name}
              userId={telemetryUserId}
              favoriteArtists={settings.favoriteArtists}
              followedArtists={followedArtists}
              onToggleFollowArtist={handleToggleFollowArtist}
            />
          )}

          {activeTab === 'ytmusic' && (
            <Suspense fallback={<div className="py-16 text-center text-xs text-white/50">Loading Explore...</div>}>
              <YtMusicView
                currentTrackId={currentTrack?.id ?? null}
                favoriteIds={favoriteIds}
                followedArtists={followedArtists}
                settings={settings}
                onPlayOnlineTrack={handlePlayOnlineTrack}
                onShuffleOnlineTracks={handleShuffleOnlineTracks}
                onAddOnlineTrackToQueue={handleAddOnlineTrackToQueue}
                onToggleLike={handleToggleLike}
                onToggleFollowArtist={handleToggleFollowArtist}
                onOpenTrackMenu={setActionModalTrack}
                registerBackHandler={registerSubViewBack}
              />
            </Suspense>
          )}

          {activeTab === 'search' && (
            <Suspense fallback={<div className="py-16 text-center text-xs text-white/50">Loading Search...</div>}>
              <SearchView
                tracks={tracks}
                tracksById={tracksById}
                currentTrackId={currentTrack?.id ?? null}
                flowStats={flowStats}
                playlists={playlists}
                followedArtists={followedArtists}
                settings={settings}
                searchHistory={searchHistory}
                onPlayTrack={(id, seekTo) => {
                  const t = tracksById[id];
                  if (t) recordSearchHistory(t);
                  handlePlayTrack(id, seekTo);
                }}
                onAddToQueue={handleAddToQueue}
                onPlayOnlineTrack={(track, ctx, mode) => {
                  recordSearchHistory(track);
                  handlePlayOnlineTrack(track, ctx, mode);
                }}
                onShuffleOnlineTracks={handleShuffleOnlineTracks}
                onAddOnlineTrackToQueue={handleAddOnlineTrackToQueue}
                onAddTrackToPlaylist={handleAddTrackToPlaylist}
                onAddOnlineTrackToPlaylist={handleAddOnlineTrackToPlaylist}
                onCreatePlaylist={handleCreatePlaylist}
                onToggleFollowArtist={handleToggleFollowArtist}
                onOpenTrackMenu={setActionModalTrack}
                onDownloadTrack={handleDownloadSong}
                onRemoveSearchHistory={handleRemoveSearchHistory}
                onClearSearchHistory={handleClearSearchHistory}
                registerBackHandler={registerSubViewBack}
                onBackToHome={() => {
                  handleGoBack();
                }}
              />
            </Suspense>
          )}

          {activeTab === 'library' && (
            <Suspense fallback={<div className="py-16 text-center text-xs text-white/50">Loading Library...</div>}>
              <LibraryView
                tracks={tracks}
                tracksById={tracksById}
                playlists={playlists}
                folders={folders}
                favoriteIds={favoriteIds}
                followedArtists={followedArtists}
                currentTrackId={currentTrack?.id ?? null}
                settings={settings}
                isImporting={isImporting}
                onImportFiles={handleImportFiles}
                onPlayTrackList={handlePlayTrackList}
                onAddToQueue={handleAddToQueue}
                onToggleLike={handleToggleLike}
                onToggleFollowArtist={handleToggleFollowArtist}
                onPlayFollowedArtist={handlePlayFollowedArtist}
                onDeleteImportedTrack={handleDeleteImportedTrack}
                onRemoveOffline={handleRemoveOfflineTrack}
                onCreatePlaylist={handleCreatePlaylist}
                onRenamePlaylist={handleRenamePlaylist}
                onDeletePlaylist={handleDeletePlaylist}
                onAddTrackToPlaylist={handleAddTrackToPlaylist}
                onRemoveTrackFromPlaylist={handleRemoveTrackFromPlaylist}
                onCreateFolder={handleCreateFolder}
                onDeleteFolder={handleDeleteFolder}
                onAddTrackToFolder={handleAddTrackToFolder}
                onSaveListOffline={handleSaveListOffline}
                batchOfflineBusy={batchOfflineBusy}
                registerBackHandler={registerSubViewBack}
              />
            </Suspense>
          )}

          {activeTab === 'classipod' && (
            <Suspense fallback={<div className="py-16 text-center text-xs text-white/50">Loading ClassiPod...</div>}>
              <ClassipodView
                tracks={tracks}
                tracksById={tracksById}
                playlists={playlists}
                favoriteIds={favoriteIds}
                currentTrack={currentTrack}
                isPlaying={isPlaying}
                currentTime={currentTime}
                duration={duration}
                settings={settings}
                onPlayTrackList={handlePlayTrackList}
                onStartFlow={handleStartFlow}
                onTogglePlay={handleTogglePlay}
                onPrev={handlePrev}
                onNext={() => advanceNext(settings.automixEnabled, true)}
                onSeek={handleSeekTrack}
                onUpdateSettings={updateSettings}
              />
            </Suspense>
          )}
        </div>
      </main>

      {/* Persistent Liquid Glass Mini Player */}
      <MiniPlayer
        track={currentTrack}
        isPlaying={isPlaying}
        isBuffering={isBuffering}
        currentTime={currentTime}
        duration={duration}
        isLiked={currentTrack ? favoriteIds.includes(currentTrack.id) : false}
        settings={settings}
        onTogglePlay={handleTogglePlay}
        onPrev={handlePrev}
        onNext={handleNextTrack}
        onToggleLike={handleToggleLike}
        onExpand={handleExpandNowPlaying}
        onToggleQueue={handleToggleQueueDrawer}
        onCycleSing={handleCycleSing}
        onToggleShuffle={handleToggleShuffle}
        compact={dockCompact}
      />

      {/* Bottom Soft Progressive Blur & Dark Fade Curtain: crisp & clear right above the pills, softly blurred below */}
      {!nowPlayingOpen && activeTab !== 'classipod' && (
        <div
          aria-hidden="true"
          className={`lg:hidden pointer-events-none fixed inset-x-0 bottom-0 z-20 transition-all duration-300 ${
            currentTrack && !dockCompact ? 'h-[164px]' : 'h-[104px]'
          }`}
          style={{
            backdropFilter: 'blur(18px) saturate(150%)',
            WebkitBackdropFilter: 'blur(18px) saturate(150%)',
            maskImage:
              'linear-gradient(to top, rgba(0,0,0,1) 0%, rgba(0,0,0,0.92) 52%, rgba(0,0,0,0.38) 78%, rgba(0,0,0,0) 100%)',
            WebkitMaskImage:
              'linear-gradient(to top, rgba(0,0,0,1) 0%, rgba(0,0,0,0.92) 52%, rgba(0,0,0,0.38) 78%, rgba(0,0,0,0) 100%)',
            background: isLight
              ? 'linear-gradient(to top, rgba(244,244,245,0.94) 0%, rgba(244,244,245,0.68) 54%, rgba(244,244,245,0.18) 82%, transparent 100%)'
              : 'linear-gradient(to top, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.64) 54%, rgba(0,0,0,0.16) 82%, transparent 100%)',
          }}
        />
      )}

      {/* Phone dock: while scrolling down with a song loaded, the tab bar folds into two water-glass bubbles
          (current tab on the left, search on the right) around the slim mini player. */}
      <div
        className={`lg:hidden fixed bottom-[calc(10px+env(safe-area-inset-bottom))] left-3 right-3 z-30 flex justify-between pointer-events-none transition-[opacity,transform] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          dockCompact ? 'opacity-100' : 'opacity-0 translate-y-6 scale-95'
        }`}
        aria-hidden={!dockCompact}
      >
        <button
          tabIndex={dockCompact ? 0 : -1}
          onClick={() => {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className={`grid h-[52px] w-[52px] place-items-center rounded-full shadow-xl active:scale-90 transition ${
            isLight
              ? 'bg-white/75 border border-black/10 text-[var(--ink-primary)] backdrop-blur-2xl saturate-150'
              : 'liquid-glass-dock text-[var(--ink-primary)]'
          } ${dockCompact ? 'pointer-events-auto' : 'pointer-events-none'}`}
          aria-label={`Back to top of ${navItems.find((n) => n.id === activeTab)?.label ?? 'page'}`}
        >
          {React.createElement(navItems.find((n) => n.id === activeTab)?.icon ?? Home, { className: 'h-[22px] w-[22px]' })}
        </button>
        <button
          tabIndex={dockCompact ? 0 : -1}
          onClick={() => navigateTab('search')}
          className={`grid h-[52px] w-[52px] place-items-center rounded-full shadow-xl active:scale-90 transition ${
            isLight
              ? 'bg-white/75 border border-black/10 text-zinc-900 backdrop-blur-2xl saturate-150'
              : 'liquid-glass-dock text-white/95'
          } ${dockCompact ? 'pointer-events-auto' : 'pointer-events-none'}`}
          aria-label="Search"
        >
          <Search className="h-[22px] w-[22px]" />
        </button>
      </div>

      {/* Mobile bottom navigation: Floating Liquid Water-Glass Pill Dock */}
      <div
        className={`lg:hidden fixed bottom-0 left-3 right-3 z-30 pb-[max(0.6rem,env(safe-area-inset-bottom))] transition-[opacity,transform] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          activeTab === 'search'
            ? 'hidden'
            : dockCompact
            ? 'translate-y-[120%] opacity-0 scale-95 pointer-events-none'
            : 'opacity-100'
        }`}
        aria-hidden={dockCompact || activeTab === 'search'}
      >
        <nav
          className={`grid h-[56px] w-full grid-cols-5 items-center gap-1 rounded-full px-1.5 ${
            isLight
              ? 'bg-white/85 border border-black/10 shadow-2xl backdrop-blur-2xl saturate-150 text-zinc-900'
              : 'liquid-glass-dock text-white'
          }`}
          aria-label="Mobile Navigation"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => navigateTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`h-[44px] min-w-0 rounded-full flex flex-col items-center justify-center gap-0.5 text-[9.5px] font-bold transition-all active:scale-95 ${
                  active
                    ? isLight
                      ? 'bg-black/[0.08] text-[var(--ink-primary)] shadow-inner'
                      : 'liquid-glass-lens text-[var(--ink-primary)]'
                    : isLight
                    ? 'text-zinc-600 hover:text-zinc-950'
                    : 'text-white/75 hover:text-white'
                }`}
              >
                <Icon
                  className={`h-[16px] w-[16px] transition-transform ${
                    active ? 'stroke-[2.3] scale-105 text-[var(--ink-primary)]' : 'stroke-[1.8]'
                  }`}
                />
                <span className="max-w-full truncate">{item.shortLabel}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Full-Bleed Morphing Now Playing Overlay */}
      <Suspense fallback={null}>
        <NowPlayingOverlay
          isOpen={nowPlayingOpen}
          onClose={handleCloseNowPlaying}
          track={currentTrack}
          tracksById={tracksById}
          queueIds={queueIds}
          currentIndex={currentIndex}
          flowActive={flowActive}
          isPlaying={isPlaying}
          isBuffering={isBuffering}
          currentTime={currentTime}
          duration={duration}
          isLiked={currentTrack ? favoriteIds.includes(currentTrack.id) : false}
          settings={settings}
          onTogglePlay={handleTogglePlay}
          onPrev={handlePrev}
          onNext={handleNextTrack}
          onSeek={handleSeekTrack}
          onToggleLike={handleToggleLike}
          onBanTrack={handleBanTrack}
          onUpdateSettings={updateSettings}
          onCycleSing={handleCycleSing}
          onOpenDsp={handleOpenDspDrawer}
          onOpenTelemetry={handleOpenTelemetryModal}
          onAttachLrcFile={handleAttachLrcFile}
          onPlayAtIndex={handlePlayAtIndex}
          onReorderQueue={handleReorderQueue}
          onRemoveAtIndex={handleRemoveQueueIndex}
          onClearUpcoming={handleClearUpcoming}
          onShuffleUpcoming={handleShuffleUpcoming}
          onSaveQueue={handleSaveQueueAsPlaylist}
          onDownloadUpcoming={handleDownloadUpcoming}
          onToggleShuffle={handleToggleShuffle}
          smartShuffleLoading={smartShuffleLoading}
          onRefreshSmartShuffle={handleRefreshSmartShuffle}
          onOpenSleepTimer={handleOpenSleepModal}
          sleepTimerActive={sleepDeadlineMs !== null || sleepAfterTrack}
          onShareTrack={handleShareTrack}
          onStartRadio={handleStartSongRadio}
          onDownloadTrack={handleDownloadSong}
          onSaveOffline={handleSaveTrackOffline}
          onRemoveOffline={handleRemoveOfflineTrack}
          isSavingOffline={currentTrack ? Boolean(savingOfflineIds[currentTrack.id]) : false}
          autoplaySimilar={settings.autoplaySimilar}
          onToggleAutoplaySimilar={() => updateSettings({ autoplaySimilar: !settings.autoplaySimilar })}
          onNotify={showToast}
          lyricsLoading={lyricsLoading}
          onRetryFetchLyrics={handleRetryFetchLyrics}
        />
      </Suspense>

      {/* Required first-run local profile setup and self-service profile editor */}
      {profileModalOpen && (
        <Suspense fallback={null}>
          <WelcomeLoginPage
            key={`${profileEditorMode}:${profileEditingProfile?.id ?? profileEditingProfile?.name ?? 'new'}`}
            initialProfile={profileEditingProfile}
            initialName={profileEditingProfile?.name ?? ''}
            initialAccent={profileEditingProfile?.accentColor ?? settings.manualInk.accent}
            initialGlassStyle={profileEditingProfile?.glassStyle ?? settings.glassStyle}
            initialAudioQuality={profileEditingProfile?.audioQuality ?? settings.audioQuality}
            initialDataMode={profileEditingProfile?.dataNetworkMode ?? settings.dataNetworkMode}
            initialInkMode={profileEditingProfile?.inkMode ?? settings.inkMode}
            initialFavoriteArtists={profileEditingProfile?.favoriteArtists ?? settings.favoriteArtists}
            previewTrack={currentTrack}
            profileMode={profileEditorMode}
            required={profileSetupRequired}
            onComplete={handleSaveUserProfile}
            onOpenSignIn={() => {
              setProfileModalOpen(false);
              setAuthTargetProfile(null);
              setAuthModalMode('signin');
            }}
            onCancel={
              profileSetupRequired
                ? undefined
                : () => {
                    setProfileModalOpen(false);
                    setProfileEditingProfile(null);
                  }
            }
          />
        </Suspense>
      )}

      {/* Password Authentication, Email Sign Up, Profile Switch Unlock, Security Setup, and Backup Modal */}
      {authModalMode && (
        <Suspense fallback={null}>
          <AuthLockScreen
            mode={authModalMode}
            savedProfiles={savedProfiles}
            activeProfile={userProfile}
            targetProfile={authTargetProfile}
            dismissible={
              authModalMode === 'unlock-switch' ||
              authModalMode === 'set-password' ||
              authModalMode === 'export-backup' ||
              (authModalMode === 'signup' && !profileSetupRequired)
            }
            onCancel={
              authModalMode === 'signin' || (authModalMode === 'signup' && profileSetupRequired)
                ? undefined
                : () => {
                    setAuthModalMode(null);
                    setAuthTargetProfile(null);
                  }
            }
            onAuthenticated={handleAuthenticated}
            onSignedUp={handleSignedUp}
            onPasswordConfigured={handlePasswordConfigured}
            onExportWithPassword={handleExportEncryptedBackup}
          />
        </Suspense>
      )}

      {/* Up Next Queue Slide-Over Drawer */}
      {queueDrawerOpen && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-black/50 backdrop-blur-sm"
          onClick={() => setQueueDrawerOpen(false)}
        >
          <div
            className={`w-full max-w-md h-full border-l p-5 backdrop-blur-2xl shadow-2xl srn-drawer-right ${
              isLight
                ? 'bg-white/95 text-zinc-900 border-zinc-200'
                : 'bg-zinc-950/95 text-white border-white/15'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <Suspense fallback={null}>
              <QueuePanel
                tracksById={tracksById}
                queueIds={queueIds}
                currentIndex={currentIndex}
                flowActive={flowActive}
                smartShuffleEnabled={settings.shuffleEnabled && settings.smartShuffleEnabled}
                smartShuffleLoading={smartShuffleLoading}
                autoplaySimilar={settings.autoplaySimilar}
                onToggleAutoplaySimilar={() => updateSettings({ autoplaySimilar: !settings.autoplaySimilar })}
                onRefreshSmartShuffle={() => {
                  if (currentTrack) void weaveSmartShuffleForTrack(currentTrack, true);
                }}
                onPlayAtIndex={(idx) => void playAtQueueIndex(idx, false)}
                onReorderQueue={handleReorderQueue}
                onRemoveAtIndex={handleRemoveQueueIndex}
                onBanTrack={handleBanTrack}
                onClearUpcoming={handleClearUpcoming}
                onShuffleUpcoming={handleShuffleUpcoming}
                onSaveQueue={handleSaveQueueAsPlaylist}
                onDownloadUpcoming={handleDownloadUpcoming}
                onClose={() => setQueueDrawerOpen(false)}
                isLight={isLight}
              />
            </Suspense>
          </div>
        </div>
      )}

      {/* Audio DSP Pipeline Drawer */}
      <Suspense fallback={null}>
        <AudioPipelineDrawer
          isOpen={dspDrawerOpen}
          onClose={() => setDspDrawerOpen(false)}
          settings={settings}
          isPlaying={isPlaying}
          onUpdateSettings={updateSettings}
          onOpenTelemetry={() => setTelemetryOpen(true)}
          onTestCrossfadeNow={() => advanceNext(true, true)}
          hasNextTrack={hasNextTrack}
        />
      </Suspense>

      {/* Customisation Hub Drawer */}
      <Suspense fallback={null}>
        <CustomisationDrawer
          isOpen={customDrawerOpen}
          onClose={() => setCustomDrawerOpen(false)}
          settings={settings}
          autoInkPalette={autoInkPalette}
          onUpdateSettings={updateSettings}
          onExportBackup={handleExportBackup}
          onImportBackup={handleImportBackup}
        />
      </Suspense>

      {/* Full Settings Page */}
      <Suspense fallback={null}>
        <SettingsPage
          isOpen={settingsOpen}
          settings={settings}
          userName={userProfile?.name}
          offlineCount={offlineCachedTracks.length}
          offlineBytes={offlineStorageBytes}
          onClose={() => setSettingsOpen(false)}
          onOpenProfile={() => {
            setSettingsOpen(false);
            setProfileDashboardOpen(true);
          }}
          onOpenPassStudio={() => {
            setSettingsOpen(false);
            openEditLocalProfile(userProfile);
          }}
          onOpenPlaybackDsp={() => {
            setSettingsOpen(false);
            setDspDrawerOpen(true);
          }}
          onOpenAppearance={() => {
            setSettingsOpen(false);
            setCustomDrawerOpen(true);
          }}
          onOpenSleepTimer={() => {
            setSettingsOpen(false);
            setSleepModalOpen(true);
          }}
          onOpenTelemetry={() => {
            setSettingsOpen(false);
            setTelemetryOpen(true);
          }}
          onClearOfflineCache={handleClearOfflineCache}
          onUpdateSettings={updateSettings}
        />
      </Suspense>

      {/* Sleep Timer Modal */}
      <Suspense fallback={null}>
        <SleepTimerModal
          isOpen={sleepModalOpen}
          onClose={() => setSleepModalOpen(false)}
          deadlineMs={sleepDeadlineMs}
          remainingSeconds={sleepRemainingSec}
          afterCurrentTrack={sleepAfterTrack}
          onStartMinutes={(mins) => {
            sleepAfterTrackRef.current = false;
            setSleepAfterTrack(false);
            setSleepDeadlineMs(Date.now() + mins * 60_000);
            showToast(`Sleep timer set for ${mins} minutes`);
          }}
          onStartAfterTrack={() => {
            setSleepDeadlineMs(null);
            sleepAfterTrackRef.current = true;
            setSleepAfterTrack(true);
            showToast('Playback will pause after the current track ends');
          }}
          onCancel={() => {
            setSleepDeadlineMs(null);
            sleepAfterTrackRef.current = false;
            setSleepAfterTrack(false);
            showToast('Sleep timer cancelled');
          }}
        />
      </Suspense>

      {/* Signal Path & Bitrate Telemetry Modal */}
      <Suspense fallback={null}>
        <SignalTelemetryModal
          isOpen={telemetryOpen}
          onClose={() => setTelemetryOpen(false)}
          currentTrack={currentTrack}
          automixEnabled={settings.automixEnabled}
          automixDuration={settings.automixDuration}
        />
      </Suspense>

      {/* Persistent Hidden Background YouTube Audio Engine (Pre-initialized on boot, zero visible video box) */}
      <HiddenYtAudioEngine
        ref={hiddenYtRef}
        onTimeUpdate={(t, d) => {
          if (!usingHiddenYtRef.current) return;
          handleEngineTimeUpdate(t, d, false);
        }}
        onStateChange={(st) => {
          if (!usingHiddenYtRef.current) return;
          if (st === 'playing') {
            setIsBuffering(false);
            setIsPlaying(true);
          } else if (st === 'paused') {
            setIsBuffering(false);
            setIsPlaying(false);
          } else if (st === 'buffering') {
            setIsBuffering(true);
          }
        }}
        onEnded={() => {
          if (!usingHiddenYtRef.current) return;
          setIsBuffering(false);
          advanceNext(false, false);
        }}
        onError={() => {
          if (!usingHiddenYtRef.current) return;
          setIsBuffering(false);
          void handlePlaybackFailureRecovery('yt');
        }}
      />

      {/* Unified Three-Dot Action Sheet & Add-to-Playlist Modal */}
      <TrackActionModal
        track={actionModalTrack}
        playlists={playlists}
        isLiked={actionModalTrack ? favoriteIds.includes(actionModalTrack.id) : false}
        isArtistFollowed={
          actionModalTrack
            ? isArtistFollowed(followedArtists, extractPrimaryArtistName(actionModalTrack.artist))
            : false
        }
        onClose={() => setActionModalTrack(null)}
        onPlayNow={(t) => {
          if (t.audioUrl.startsWith('http') || t.ytVideoId) {
            handlePlayOnlineTrack(t);
          } else {
            handlePlayTrack(t.id);
          }
        }}
        onPlayNext={handlePlayNextTrack}
        onAddToQueue={(t) => {
          if (t.audioUrl.startsWith('http') || t.ytVideoId) {
            handleAddOnlineTrackToQueue(t);
          } else {
            handleAddToQueue(t.id);
          }
        }}
        onToggleLike={handleToggleLike}
        onToggleFollowArtist={handleToggleFollowArtist}
        onStartRadio={handleStartSongRadio}
        onAddToPlaylist={handleAddOnlineTrackToPlaylist}
        onCreatePlaylistAndAdd={handleCreatePlaylistAndAddTrack}
        onDownloadTrack={handleDownloadSong}
        onSaveOffline={handleSaveTrackOffline}
        onRemoveOffline={handleRemoveOfflineTrack}
        isSavedOffline={
          actionModalTrack
            ? Boolean((tracksById[actionModalTrack.id] ?? actionModalTrack).cachedOffline)
            : false
        }
        isSavingOffline={
          actionModalTrack ? Boolean(savingOfflineIds[actionModalTrack.id]) : false
        }
      />

      <Suspense fallback={null}>
        <DownloadManagerModal
          isOpen={downloadManagerOpen}
          jobs={downloadJobs}
          onClose={() => setDownloadManagerOpen(false)}
          onClear={() => setDownloadJobs([])}
          onCancel={handleCancelDownloadBatch}
        />
      </Suspense>

      {(toastMessage || !isOnline) && (
        <div className="fixed left-1/2 -translate-x-1/2 bottom-[calc(134px+env(safe-area-inset-bottom))] lg:bottom-[84px] z-50 pointer-events-none flex flex-col items-center gap-1.5 w-[min(92vw,380px)]">
          {!isOnline && (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-zinc-950/90 px-3 py-1 text-[11px] font-semibold text-amber-200 shadow-lg backdrop-blur-xl">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span>Offline mode · Cached &amp; local songs ready</span>
            </div>
          )}
          {toastMessage && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-full border border-white/15 bg-zinc-950/92 px-4 py-2 text-center text-xs font-semibold text-white shadow-2xl backdrop-blur-xl srn-fade-in"
            >
              <span>{toastMessage}</span>
              {toastAction && (
                <button
                  type="button"
                  onClick={() => {
                    const action = toastAction;
                    setToastMessage(null);
                    setToastAction(null);
                    action.run();
                  }}
                  className="pointer-events-auto ml-3 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-extrabold text-white hover:bg-white/25"
                >
                  {toastAction.label}
                </button>
              )}
            </div>
          )}
        </div>
      )}

    </div>
  );
}

export default App;
