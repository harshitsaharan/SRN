import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Cpu,
  Disc3,
  Home,
  Library,
  Moon,
  Palette,
  Plus,
  Radio,
  Search,
  Settings,
  Sliders,
  Trash2,
  User,
  UserCheck,
  WifiOff,
} from 'lucide-react';
import { dspPipeline } from './audio/dspPipeline';
import type { DownloadJob } from './components/DownloadManagerModal';
import { HiddenYtAudioEngine, HiddenYtHandle } from './components/HiddenYtAudioEngine';
import { HomeView } from './components/HomeView';
import { MiniPlayer } from './components/MiniPlayer';
import { SrnLogo } from './components/SrnLogo';
import { TrackActionModal } from './components/TrackActionModal';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { fetchRealLyricsForTrack } from './services/lyricsService';
import { submitListenBrainz } from './services/listenBrainz';
import { getRecommendedTracks, recordPlaybackEvent } from './services/playbackIntelligence';
import { buildSpotifyShuffleQueue, smartShuffle } from './services/recommendationAlgorithms';
import {
  fetchArtistProfileQuick,
  fetchStationMixFast,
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
} from './storage/profileRegistry';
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
import { extractInkPaletteFromCover, generateProceduralCover } from './utils/artworkEngine';
import { parseLocalAudioFile } from './utils/audioMetadata';
import { parseLrc } from './utils/lrcParser';
import { saveTrackOfflineInApp } from './utils/offlineCache';
import { downloadSongToDevice } from './utils/songDownloader';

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

function isValidMediaUrl(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (lower.includes('undefined') || lower.includes('null') || lower === 'about:blank') {
    return false;
  }
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('data:audio/')
  );
}

function cleanDisplayTitle(rawTitle?: string, artistName?: string): string {
  const original = (rawTitle || '').trim();
  if (!original) return 'Untitled Track';

  let cleaned = original
    .replace(/\(\(.*?\)\)/g, ' ')
    .replace(/\[.*?\]|\(.*?\)|\{.*?\}/g, ' ')
    .replace(
      /\b(official\s*(music\s*)?(video|audio|lyric\s*video)|hd|4k|hq|explicit|clean|audio\s*only|hip\s*hop\s*mix|remix|sped\s*up|slowed(?:\s*\+\s*reverb)?)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  const dashMatch = cleaned.match(/^(.+?)\s[-–—|:]\s(.+)$/);
  if (dashMatch) {
    const left = dashMatch[1].trim().toLowerCase();
    const right = dashMatch[2].trim();
    const artistLower = (artistName || '').trim().toLowerCase();
    const looksLikeArtistPrefix =
      Boolean(right) &&
      (!left ||
        (artistLower && (artistLower.includes(left) || left.includes(artistLower))) ||
        left.split(/\s+/).length <= 4);

    if (looksLikeArtistPrefix) {
      cleaned = right;
    }
  }

  if (artistName && cleaned.toLowerCase() === artistName.trim().toLowerCase()) {
    return 'Unknown Track';
  }

  return cleaned || original;
}

function sanitizeTrack(track: Track): Track {
  const primaryArtist = (extractPrimaryArtistName(track.artist) || track.artist || 'Unknown Artist').trim();
  const cleanTitle = cleanDisplayTitle(track.title, primaryArtist);
  const cleanAlbum = track.album ? cleanDisplayTitle(track.album, primaryArtist) : track.album;
  const safeCover = isValidMediaUrl(track.coverUrl)
    ? track.coverUrl.trim()
    : generateProceduralCover(cleanTitle, primaryArtist);

  return {
    ...track,
    title: cleanTitle,
    artist: primaryArtist,
    album: cleanAlbum ?? '',
    coverUrl: safeCover,
    audioUrl: isValidMediaUrl(track.audioUrl) ? track.audioUrl.trim() : '',
  };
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

function gentleSwapShuffle<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function normalizeTitleKey(title: string): string {
  return cleanDisplayTitle(title)
    .toLowerCase()
    .replace(/\b(feat\.?|ft\.?|remix|slowed|reverb)\b/gi, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getNormalizedArtistKey(track?: Track | null): string {
  if (!track) return '';
  return (extractPrimaryArtistName(track.artist) || track.artist || '')
    .toLowerCase()
    .replace(/\b(feat\.?|ft\.?|x|&|,)\b.*$/i, '')
    .trim();
}

type TrackLanguageBucket =
  | 'english'
  | 'hindi'
  | 'punjabi'
  | 'malayalam'
  | 'tamil'
  | 'telugu'
  | 'cjk'
  | 'arabic'
  | 'cyrillic'
  | 'other';

type VibeCluster =
  | 'hiphop_rap'
  | 'late_night_dark'
  | 'chill_soft_acoustic'
  | 'upbeat_hype_energy'
  | 'pop_rb';

const JUNK_COMPILATION_PATTERNS = [
  /\bbest\s+(hip\s*hop|rap|bollywood|punjabi|hindi|songs|hits|party|gym|romantic)\b/i,
  /\bromantic\s+song\b/i,
  /\bromantic\s+center\b/i,
  /\berotic\s+massage\b/i,
  /\bsexy\s+jazz\b/i,
  /\btop\s+\d+\s+(songs|hits|tracks)\b/i,
  /\bnon[\s-]?stop\s+(dj|mix|songs|hits)\b/i,
  /\bmega\s+mix\b/i,
];

function isJunkCompilationTrack(track: Track): boolean {
  const combined = `${track.title || ''} ${track.artist || ''} ${track.album || ''}`.trim();
  return JUNK_COMPILATION_PATTERNS.some((rx) => rx.test(combined));
}

const PUNJABI_MARKERS = [
  'punjabi',
  'sidhu',
  'moose',
  'diljit',
  'karan aujla',
  'ap dhillon',
  'shubh',
  'amrit maan',
  'babbu maan',
  'gurdas maan',
  'jassie gill',
  'b praak',
  'jaani',
  'navaan',
  'arjan dhillon',
  'cheema y',
  'pind',
  'jatt',
  'gabru',
  'kudi',
  'yaar',
  'sohn',
  'soniye',
  'kaala',
  'kala',
  'chitta',
  'ghaint',
  'sardaar',
  'pagg',
  'waheguru',
];

const HINDI_MARKERS = [
  'hindi',
  'bollywood',
  'arijit',
  'shreya',
  'atif',
  'jubin',
  'rahat',
  'vishal mishra',
  'pritam',
  'badshah',
  'raftaar',
  'emiway',
  'divine',
  'seedhe maut',
  'krsna',
  'dil',
  'pyaar',
  'mohabbat',
  'ishq',
  'tere',
  'mera',
  'tum',
  'jaan',
  'raat',
  'chaand',
  'zindagi',
  'duniya',
  'sapne',
  'bewafa',
  'sanam',
  'dhol',
  'bhajan',
  'aarti',
];

const HARYANVI_DESI_MARKERS = [
  'haryanvi',
  'haryana',
  'khasa aala chahar',
  'khasa aala',
  'chahar',
  'desi',
  'jamna paar',
  'jaat',
  'ram ram',
  'tau',
  'chhora',
  'chhori',
];

const MALAYALAM_MARKERS = [
  'malayalam',
  'ouseppachan',
  'mullavalliyum',
  'thenmavum',
  'ks chithra',
  'mg sreekumar',
  'vidhu prathap',
  'shankar mahadevan',
  'kerala',
];

const TAMIL_MARKERS = [
  'tamil',
  'kollywood',
  'anirudh',
  'ar rahman',
  'a. r. rahman',
  'yuvan',
  'ilayaraaja',
  'sid sriram',
  'gv prakash',
  'dhanush',
];

const TELUGU_MARKERS = [
  'telugu',
  'tollywood',
  'dsp',
  'devi sri prasad',
  'thaman',
  'anurag kulkarni',
];

const VIBE_KEYWORDS: Record<VibeCluster, string[]> = {
  hiphop_rap: [
    'hip hop',
    'hip-hop',
    'rap',
    'rapper',
    'trap',
    'drill',
    'boom bap',
    'cypher',
    'freestyle',
    'bars',
    'flow',
    'mic',
    'hood',
    'street',
    'gang',
    'thug',
    'hustle',
    'grind',
    'banger',
    'eminem',
    'kendrick',
    'drake',
    'travis scott',
    '21 savage',
    'j. cole',
    'j cole',
    'future',
    'lil baby',
    'tyler',
    'kanye',
    'ye',
    'playboi carti',
    'metro boomin',
    'juice wrld',
    'internet money',
    'trippie redd',
    'lil uzi',
    'sidhu',
    'karan aujla',
    'shubh',
    'divine',
    'seedhe maut',
    'krsna',
  ],
  late_night_dark: [
    'night',
    'midnight',
    'after hours',
    'dark',
    'shadow',
    'ghost',
    'phantom',
    'sin',
    'bleed',
    'blood',
    'cold',
    'alone',
    'lonely',
    'tears',
    'cry',
    'moon',
    'starboy',
    'moody',
    'nocturnal',
    'raat',
  ],
  chill_soft_acoustic: [
    'soft',
    'slow',
    'acoustic',
    'piano',
    'guitar',
    'lofi',
    'lo-fi',
    'chill',
    'ocean',
    'sky',
    'rain',
    'cloud',
    'dream',
    'drift',
    'calm',
    'peace',
    'love',
    'heart',
    'sweet',
    'warm',
    'amber',
    'blue',
    'golden',
    'summer',
    'indie',
    'folk',
  ],
  upbeat_hype_energy: [
    'fire',
    'burn',
    'wild',
    'fast',
    'rush',
    'kick',
    'bass',
    'drop',
    'party',
    'club',
    'dance',
    'pump',
    'power',
    'king',
    'boss',
    'flex',
    'lit',
    'high',
    'rock',
    'punk',
    'anthem',
    'banger',
    'dhol',
  ],
  pop_rb: [
    'pop',
    'r&b',
    'rnb',
    'soul',
    'groove',
    'weekend',
    'weeknd',
    'dua lipa',
    'bruno mars',
    'ariana',
    'post malone',
    'sza',
    'frank ocean',
    'ap dhillon',
    'diljit',
  ],
};

function hasNonLatinScript(text: string): boolean {
  return /[^\u0000-\u024F\u1E00-\u1EFF\s0-9.,!?'"()\-–—&+/\\:;@#%*]+/.test(text);
}

function hasCjkScript(text: string): boolean {
  return /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/.test(text);
}

function hasArabicScript(text: string): boolean {
  return /[\u0600-\u06ff\u0750-\u077f]/.test(text);
}

function hasCyrillicScript(text: string): boolean {
  return /[\u0400-\u04ff]/.test(text);
}

function hasMalayalamScript(text: string): boolean {
  return /[\u0D00-\u0D7F]/.test(text);
}

function hasTamilScript(text: string): boolean {
  return /[\u0B80-\u0BFF]/.test(text);
}

function hasTeluguScript(text: string): boolean {
  return /[\u0C00-\u0C7F]/.test(text);
}

function hasGurmukhi(text: string): boolean {
  return /[\u0A00-\u0A7F]/.test(text);
}

function hasDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

function containsToken(haystack: string, marker: string): boolean {
  const escaped = marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(haystack);
}

export function detectTrackLanguageBucket(track: Track): TrackLanguageBucket {
  const direct = (track.language || '').trim().toLowerCase();
  if (direct === 'punjabi' || direct === 'pa') return 'punjabi';
  if (direct === 'malayalam' || direct === 'ml') return 'malayalam';
  if (direct === 'tamil' || direct === 'ta') return 'tamil';
  if (direct === 'telugu' || direct === 'te') return 'telugu';
  if (direct === 'hindi' || direct === 'hi' || direct === 'haryanvi' || direct === 'bgc') {
    return 'hindi';
  }
  if (direct === 'english' || direct === 'en') return 'english';

  const raw = `${track.title} ${track.artist} ${track.album ?? ''} ${track.genre ?? ''}`;
  const lower = raw.toLowerCase();

  if (hasCjkScript(raw)) return 'cjk';
  if (hasArabicScript(raw)) return 'arabic';
  if (hasCyrillicScript(raw)) return 'cyrillic';
  if (hasMalayalamScript(raw) || MALAYALAM_MARKERS.some((m) => containsToken(lower, m))) {
    return 'malayalam';
  }
  if (hasTamilScript(raw) || TAMIL_MARKERS.some((m) => containsToken(lower, m))) {
    return 'tamil';
  }
  if (hasTeluguScript(raw) || TELUGU_MARKERS.some((m) => containsToken(lower, m))) {
    return 'telugu';
  }
  if (hasGurmukhi(raw) || PUNJABI_MARKERS.some((m) => containsToken(lower, m))) {
    return 'punjabi';
  }
  if (
    hasDevanagari(raw) ||
    HINDI_MARKERS.some((m) => containsToken(lower, m)) ||
    HARYANVI_DESI_MARKERS.some((m) => containsToken(lower, m))
  ) {
    return 'hindi';
  }
  if (hasNonLatinScript(raw)) {
    return 'other';
  }
  return 'english';
}

export function getTrackVibeClusters(track: Track): Set<VibeCluster> {
  const hay = `${track.title} ${track.artist} ${track.album ?? ''} ${track.genre ?? ''} ${(
    track.genres ?? []
  ).join(' ')} ${(track.moodTags ?? []).join(' ')}`.toLowerCase();
  const clusters = new Set<VibeCluster>();

  for (const [cluster, words] of Object.entries(VIBE_KEYWORDS) as [VibeCluster, string[]][]) {
    for (const word of words) {
      if (containsToken(hay, word)) {
        clusters.add(cluster);
        break;
      }
    }
  }

  return clusters;
}

export function isCompatibleWithSessionAnchor(anchor: Track | null, candidate: Track): boolean {
  if (isJunkCompilationTrack(candidate)) return false;
  if (!anchor) return true;

  const anchorLang = detectTrackLanguageBucket(anchor);
  const candLang = detectTrackLanguageBucket(candidate);

  if (candLang !== anchorLang) {
    return false;
  }

  const anchorVibes = getTrackVibeClusters(anchor);
  const candVibes = getTrackVibeClusters(candidate);

  if (
    anchorVibes.has('hiphop_rap') &&
    !anchorVibes.has('chill_soft_acoustic') &&
    candVibes.has('chill_soft_acoustic') &&
    !candVibes.has('hiphop_rap') &&
    !candVibes.has('late_night_dark')
  ) {
    return false;
  }

  if (
    anchorVibes.has('chill_soft_acoustic') &&
    !anchorVibes.has('upbeat_hype_energy') &&
    candVibes.has('upbeat_hype_energy') &&
    !candVibes.has('chill_soft_acoustic')
  ) {
    return false;
  }

  if (
    anchorVibes.has('upbeat_hype_energy') &&
    !anchorVibes.has('chill_soft_acoustic') &&
    candVibes.has('chill_soft_acoustic') &&
    !candVibes.has('upbeat_hype_energy')
  ) {
    return false;
  }

  if (
    anchorVibes.has('late_night_dark') &&
    !anchorVibes.has('upbeat_hype_energy') &&
    candVibes.has('upbeat_hype_energy') &&
    !candVibes.has('late_night_dark') &&
    !candVibes.has('hiphop_rap')
  ) {
    return false;
  }

  return true;
}

interface ShuffleContextOptions {
  sessionPlayedIds?: ReadonlySet<string>;
  sessionPlayedTitles?: ReadonlySet<string>;
  sessionPlayedArtists?: ReadonlySet<string>;
  recentHistory?: readonly string[];
  failedStreamIds?: ReadonlySet<string>;
}

export function scoreTrackAgainstContext(
  anchor: Track | null,
  currentTrack: Track | undefined,
  candidate: Track,
  ctx?: ShuffleContextOptions
): number {
  if (isJunkCompilationTrack(candidate)) {
    return -5000;
  }
  if (ctx?.failedStreamIds?.has(candidate.id)) {
    return -2000;
  }

  const candTitleKey = normalizeTitleKey(candidate.title || '');
  const candArtistKey = getNormalizedArtistKey(candidate);

  if (ctx?.sessionPlayedIds?.has(candidate.id)) {
    return -800;
  }
  if (candTitleKey && ctx?.sessionPlayedTitles?.has(candTitleKey)) {
    return -750;
  }

  let score = 0;
  if (anchor && !isCompatibleWithSessionAnchor(anchor, candidate)) {
    score -= 250;
  }

  const reference = currentTrack ?? anchor;
  if (!reference) {
    const recentIdx = ctx?.recentHistory ? ctx.recentHistory.indexOf(candidate.id) : -1;
    if (recentIdx >= 0) score -= Math.max(12, 35 - recentIdx * 2);
    if (candArtistKey && ctx?.sessionPlayedArtists?.has(candArtistKey)) score -= 22;
    return score + Math.random() * 6;
  }

  const refLang = detectTrackLanguageBucket(reference);
  const candLang = detectTrackLanguageBucket(candidate);
  if (refLang === candLang) {
    score += 36;
  } else {
    score -= 220;
  }

  const refArtist = getNormalizedArtistKey(reference);
  const anchorArtist = getNormalizedArtistKey(anchor);

  if (refArtist && candArtistKey) {
    if (candArtistKey === refArtist) {
      score += ctx?.sessionPlayedArtists?.has(candArtistKey) ? 12 : 34;
    } else if (candArtistKey.includes(refArtist) || refArtist.includes(candArtistKey)) {
      score += 22;
    }
  }

  if (anchor && anchor.id !== reference.id && anchorArtist && candArtistKey) {
    if (candArtistKey === anchorArtist || candArtistKey.includes(anchorArtist)) {
      score += 18;
    }
  }

  if (candArtistKey && candArtistKey !== refArtist && ctx?.sessionPlayedArtists?.has(candArtistKey)) {
    score -= 16;
  }

  const recentIdx = ctx?.recentHistory ? ctx.recentHistory.indexOf(candidate.id) : -1;
  if (recentIdx >= 0) {
    score -= Math.max(15, 40 - recentIdx * 2);
  }

  const refGenre = (reference.genre || '').toLowerCase().trim();
  const candGenre = (candidate.genre || '').toLowerCase().trim();
  if (refGenre && candGenre) {
    if (refGenre === candGenre) score += 20;
    else if (candGenre.includes(refGenre) || refGenre.includes(candGenre)) score += 12;
  }

  const refVibes = getTrackVibeClusters(reference);
  const candVibes = getTrackVibeClusters(candidate);
  let vibeMatches = 0;
  for (const v of refVibes) {
    if (candVibes.has(v)) {
      score += 26;
      vibeMatches += 1;
    }
  }
  if (refVibes.size > 0 && vibeMatches === 0 && candVibes.size > 0) {
    score -= 55;
  }

  const candTitle = (candidate.title || '').toLowerCase();
  const refTitle = (reference.title || '').toLowerCase();
  for (const tag of ['remix', 'sped up', 'slowed', '8d', 'nightcore', 'karaoke', 'instrumental']) {
    if (candTitle.includes(tag) && !refTitle.includes(tag)) {
      score -= 22;
    }
  }

  return score + Math.random() * 6;
}

function spotifyStyleShuffleIds(
  ids: readonly string[],
  tracksById: Record<string, Track>,
  recentHistory: string[],
  anchorTrack?: Track | null,
  activeTrack?: Track | null,
  sessionPlayedIds?: ReadonlySet<string>,
  sessionPlayedTitles?: ReadonlySet<string>,
  sessionPlayedArtists?: ReadonlySet<string>,
  failedStreamIds?: ReadonlySet<string>
): string[] {
  const knownIds = ids.filter((id) => Boolean(tracksById[id]) && !isJunkCompilationTrack(tracksById[id]));
  const unknownIds = ids.filter((id) => !tracksById[id]);

  const healthyKnownIds = knownIds.filter((id) => !failedStreamIds?.has(id));
  const poolIds = healthyKnownIds.length > 0 ? healthyKnownIds : knownIds;

  const compatibleKnownIds = anchorTrack
    ? poolIds.filter((id) => isCompatibleWithSessionAnchor(anchorTrack, tracksById[id]))
    : poolIds;
  const effectiveIds = compatibleKnownIds.length > 0 ? compatibleKnownIds : poolIds;

  const unplayedInSession = effectiveIds.filter((id) => {
    if (sessionPlayedIds?.has(id)) return false;
    const tKey = normalizeTitleKey(tracksById[id]?.title || '');
    if (tKey && sessionPlayedTitles?.has(tKey)) return false;
    return true;
  });
  const alreadyPlayedInSession = effectiveIds.filter((id) => !unplayedInSession.includes(id));

  const rankBucket = (bucketIds: string[]) => {
    const base = smartShuffle(
      bucketIds.map((id) => tracksById[id]),
      recentHistory,
      Math.random,
      activeTrack ?? anchorTrack ?? undefined
    );

    const ctxOpts: ShuffleContextOptions = {
      sessionPlayedIds,
      sessionPlayedTitles,
      sessionPlayedArtists,
      recentHistory,
      failedStreamIds,
    };

    const ranked = [...base].sort(
      (a, b) =>
        scoreTrackAgainstContext(
          anchorTrack ?? null,
          activeTrack ?? anchorTrack ?? undefined,
          b,
          ctxOpts
        ) -
        scoreTrackAgainstContext(
          anchorTrack ?? null,
          activeTrack ?? anchorTrack ?? undefined,
          a,
          ctxOpts
        )
    );

    const topCutoff = Math.max(1, Math.ceil(ranked.length * 0.5));
    const topTier = gentleSwapShuffle(ranked.slice(0, topCutoff));
    const midTier = gentleSwapShuffle(ranked.slice(topCutoff, Math.ceil(ranked.length * 0.85)));
    const tailTier = gentleSwapShuffle(ranked.slice(Math.ceil(ranked.length * 0.85)));

    return [...topTier, ...midTier, ...tailTier].map((t) => t.id);
  };

  return [
    ...rankBucket(unplayedInSession),
    ...rankBucket(alreadyPlayedInSession),
    ...gentleSwapShuffle(unknownIds),
  ];
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise.then(
      (val) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(val);
        }
      },
      () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(fallback);
        }
      }
    );
  });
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
  const toastTimerRef = useRef<number | null>(null);

  const hiddenYtRef = useRef<HiddenYtHandle | null>(null);
  const usingHiddenYtRef = useRef(false);
  const failedStreamTrackIdsRef = useRef<Set<string>>(new Set());
  const [actionModalTrack, setActionModalTrack] = useState<Track | null>(null);
  const [downloadManagerOpen, setDownloadManagerOpen] = useState(false);
  const [downloadJobs, setDownloadJobs] = useState<DownloadJob[]>([]);
  const [savingOfflineIds, setSavingOfflineIds] = useState<Record<string, boolean>>({});
  const [batchOfflineBusy, setBatchOfflineBusy] = useState(false);
  const downloadBatchBusyRef = useRef(false);
  const downloadBatchAbortRef = useRef<AbortController | null>(null);
  const [onlineTracksMap, setOnlineTracksMap] = useState<Record<string, Track>>(() => {
    const loaded = loadSavedOnlineTracks();
    const cleaned: Record<string, Track> = {};
    for (const [id, tr] of Object.entries(loaded)) {
      if (!isJunkCompilationTrack(tr)) {
        cleaned[id] = sanitizeTrack(tr);
      }
    }
    return cleaned;
  });
  const [smartShuffleLoading, setSmartShuffleLoading] = useState(false);
  const smartSeedKeyRef = useRef<string | null>(null);
  const sessionAnchorTrackRef = useRef<Track | null>(null);
  const unshuffledQueueRef = useRef<string[] | null>(null);
  const smartWeaveAbortRef = useRef<AbortController | null>(null);
  const extendingQueueRef = useRef<boolean>(false);
  const scrobbledTrackRef = useRef<string | null>(null);
  const completionProgressRef = useRef<{
    trackId: string;
    userId: string;
    seconds: number;
    completed: boolean;
  }>({ trackId: '', userId: '', seconds: 0, completed: false });
  const playedInCycleRef = useRef<Set<string>>(new Set());
  const sessionPlayedIdsRef = useRef<Set<string>>(new Set());
  const sessionPlayedTitlesRef = useRef<Set<string>>(new Set());
  const sessionPlayedArtistsRef = useRef<Set<string>>(new Set());
  const playlistModeRef = useRef<boolean>(false);

  const resetCurrentSessionMemory = useCallback((seedTrack?: Track | null) => {
    sessionPlayedIdsRef.current.clear();
    sessionPlayedTitlesRef.current.clear();
    sessionPlayedArtistsRef.current.clear();
    playedInCycleRef.current.clear();
    if (seedTrack) {
      sessionPlayedIdsRef.current.add(seedTrack.id);
      const tKey = normalizeTitleKey(seedTrack.title || '');
      if (tKey) sessionPlayedTitlesRef.current.add(tKey);
      const aKey = getNormalizedArtistKey(seedTrack);
      if (aKey) sessionPlayedArtistsRef.current.add(aKey);
    }
  }, []);

  const markTrackPlayedInSession = useCallback((track?: Track | null) => {
    if (!track) return;
    sessionPlayedIdsRef.current.add(track.id);
    playedInCycleRef.current.add(track.id);
    const tKey = normalizeTitleKey(track.title || '');
    if (tKey) sessionPlayedTitlesRef.current.add(tKey);
    const aKey = getNormalizedArtistKey(track);
    if (aKey) sessionPlayedArtistsRef.current.add(aKey);
  }, []);

  const [sleepDeadlineMs, setSleepDeadlineMs] = useState<number | null>(null);
  const [sleepAfterTrack, setSleepAfterTrack] = useState(false);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);
  const [sleepModalOpen, setSleepModalOpen] = useState(false);
  const [searchHistory, setSearchHistory] = useState<SearchHistoryItem[]>(() => loadSearchHistory());
  const [navHistory, setNavHistory] = useState<NavTab[]>([]);
  const subViewBackRef = useRef<(() => boolean) | null>(null);

  const [profileBootstrap] = useState(() => loadLocalProfileBootstrap());
  const [savedProfiles, setSavedProfiles] = useState<UserProfile[]>(profileBootstrap.savedProfiles);
  const [userProfile, setUserProfile] = useState<UserProfile>(profileBootstrap.currentProfile);
  const [profileSetupRequired, setProfileSetupRequired] = useState(profileBootstrap.requiresSetup);
  const [followedArtists, setFollowedArtists] = useState<FollowedArtist[]>(() => loadFollowedArtists());
  const [profileModalOpen, setProfileModalOpen] = useState(profileBootstrap.requiresSetup);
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
    if (profileSetupRequired) return;
    try {
      localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, JSON.stringify(userProfile));
      const isRegistered = savedProfiles.some((profile) => isSameLocalProfile(profile, userProfile));
      if (!isRegistered) setSavedProfiles(saveProfileToRegistry(userProfile));
      setProfileActionError('');
    } catch {
      setProfileActionError('Could not save your local profile. Check device storage and try again.');
    }
  }, [profileSetupRequired, savedProfiles, userProfile]);

  const registerSubViewBack = useCallback((fn: (() => boolean) | null) => {
    subViewBackRef.current = fn;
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
    const map: Record<string, Track> = {};
    for (const [id, t] of Object.entries(onlineTracksMap)) {
      if (!isJunkCompilationTrack(t)) {
        map[id] = sanitizeTrack(t);
      }
    }
    for (const t of tracks) {
      map[t.id] = sanitizeTrack(t);
    }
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
  const telemetryUserId = userProfile.id || userProfile.handle || userProfile.name || 'anonymous';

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
    const cleanedEntries: Record<string, Track> = {};
    for (const [k, v] of Object.entries(entries)) {
      if (!isJunkCompilationTrack(v)) {
        cleanedEntries[k] = sanitizeTrack(v);
      }
    }
    const offlineOverrides: Record<string, Track> = {};
    for (const lt of stateRef.current.tracks) {
      if (lt.cachedOffline || lt.audioUrl.startsWith('blob:')) {
        offlineOverrides[lt.id] = sanitizeTrack(lt);
      }
    }
    stateRef.current.tracksById = {
      ...stateRef.current.tracksById,
      ...cleanedEntries,
      ...offlineOverrides,
    };
  }, []);

  const crossfadeTriggeredForIndexRef = useRef<number>(-1);
  const lastTimeTickRef = useRef<number>(0);
  const lastUiTimeRef = useRef<number>(0);
  const lastPlaybackSaveRef = useRef<number>(0);
  const lastMediaPosSyncRef = useRef<number>(0);
  const resolvedMediaArtworkRef = useRef<string>('');
  const pendingSecondsRef = useRef<Record<string, number>>({});
  const lastStatsFlushRef = useRef<number>(Date.now());
  const playbackAbortRef = useRef<AbortController | null>(null);
  const playbackSeqRef = useRef<number>(0);

  const persistCurrentPlaybackState = useCallback((explicitTime?: number) => {
    const {
      queueIds: q,
      currentIndex: idx,
      tracksById: map,
      flowActive: isFlow,
      currentTime: curTime,
    } = stateRef.current;
    if (q.length === 0) return;

    const queueTracks: Record<string, Track> = {};
    for (const id of q.slice(0, 60)) {
      const t = map[id];
      if (t && !t.isBuiltIn && !isJunkCompilationTrack(t)) {
        queueTracks[id] = t;
      }
    }

    const safeIdx = Math.max(0, Math.min(q.length - 1, idx >= 0 ? idx : 0));
    const activeId = q[safeIdx] ?? null;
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
      savedAt: Date.now(),
    });
  }, []);

  const handleOpenCustomisation = useCallback(() => setCustomDrawerOpen(true), []);

  const showToast = useCallback((msg: string) => {
    if (!msg.trim()) return;
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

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

  useEffect(() => {
    dspPipeline.setEqGains(settings.eqGains);
    dspPipeline.setSingMode(settings.singMode);
    dspPipeline.setSingMethod(settings.singMethod);
    dspPipeline.setAutomixStyle(settings.automixStyle);
    dspPipeline.setLoudnessNormalization(settings.loudnessNormalization);
    dspPipeline.setSpatialEnabled(settings.spatialEnabled);
    dspPipeline.setVolume(settings.volume, settings.muted);
    dspPipeline.setPlaybackRate(settings.playbackRate, settings.preservesPitch);
    hiddenYtRef.current?.setVolume(settings.volume, settings.muted);
    hiddenYtRef.current?.setPlaybackRate(settings.playbackRate);
    setPreferredAudioQuality(settings.audioQuality, settings.dataNetworkMode);
  }, []);

  useEffect(() => {
    if (sleepDeadlineMs === null) {
      setSleepRemainingSec(null);
      return;
    }
    const update = () => {
      const remMs = sleepDeadlineMs - Date.now();
      if (remMs <= 0) {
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
      } catch {}

      if (!mounted) return;
      const userImported = imported.filter((t) => !t.isBuiltIn).map(sanitizeTrack);
      setTracks(userImported);
      setPlaylists(savedPlaylists);
      setFolders(savedFolders);

      const savedPlayback = loadPlaybackState();
      const rawOnline: Record<string, Track> = {
        ...loadSavedOnlineTracks(),
        ...(savedPlayback?.queueTracks ?? {}),
      };
      const restoredOnlineTracks: Record<string, Track> = {};
      for (const [k, v] of Object.entries(rawOnline)) {
        if (!isJunkCompilationTrack(v)) {
          restoredOnlineTracks[k] = sanitizeTrack(v);
        }
      }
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
            savedPlayback.currentTime > 0 &&
            savedPlayback.currentTime < restoredTrack.duration - 1
              ? savedPlayback.currentTime
              : 0;

          playlistModeRef.current = savedPlayback.playlistMode;
          setFlowActive(savedPlayback.flowActive);
          setQueueIds(validQueue);
          stateRef.current.queueIds = validQueue;
          setCurrentIndex(restoredIdx);
          stateRef.current.currentIndex = restoredIdx;
          setCurrentTime(resumeSec);
          stateRef.current.currentTime = resumeSec;
          setDuration(restoredTrack?.duration ?? 0);
          if (restoredTrack && !sessionAnchorTrackRef.current) {
            sessionAnchorTrackRef.current = restoredTrack;
          }

          if (restoredTrack) {
            if (restoredTrack.audioUrl) {
              dspPipeline.prepareTrack(restoredTrack.audioUrl, resumeSec);
            } else if (restoredTrack.ytVideoId) {
              void resolveTrackStreamUrl(restoredTrack).then((url) => {
                if (mounted && url) {
                  const updatedTrack = sanitizeTrack({ ...restoredTrack, audioUrl: url });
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
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      stateRef.current.settings = next;
      saveSettings(next);
      if (patch.volume !== undefined || patch.muted !== undefined) {
        dspPipeline.setVolume(next.volume, next.muted);
        hiddenYtRef.current?.setVolume(next.volume, next.muted);
      }
      if (patch.playbackRate !== undefined || patch.preservesPitch !== undefined) {
        dspPipeline.setPlaybackRate(next.playbackRate, next.preservesPitch);
        hiddenYtRef.current?.setPlaybackRate(next.playbackRate);
      }
      if (patch.audioQuality !== undefined || patch.dataNetworkMode !== undefined) {
        setPreferredAudioQuality(next.audioQuality, next.dataNetworkMode);
      }
      return next;
    });
  }, []);

  const recordPlaySession = useCallback((trackId: string, secondsDelta = 0, isNewPlay = false) => {
    if (isNewPlay) {
      setRecentIds((prev) => {
        const next = [trackId, ...prev.filter((id) => id !== trackId)].slice(0, 30);
        stateRef.current.recentIds = next;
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
      stateRef.current.flowStats = next;
      saveFlowStats(next);
      return next;
    });
  }, []);

  const buildFlowRanking = useCallback((excludeIds: string[] = []): string[] => {
    const {
      tracks: allTracks,
      bannedIds: banned,
      favoriteIds: favs,
      flowStats: stats,
      settings: cfg,
    } = stateRef.current;

    const anchor = sessionAnchorTrackRef.current ?? null;
    const favGenres = new Set(
      allTracks.filter((t) => favs.includes(t.id)).map((t) => t.genre.toLowerCase())
    );
    const favArtists = new Set(
      allTracks.filter((t) => favs.includes(t.id)).map((t) => t.artist.toLowerCase())
    );
    const excludedGenres = new Set(cfg.flowTuner.excludedGenres.map((g) => g.toLowerCase()));

    const baseCandidates = allTracks.filter(
      (t) =>
        !isJunkCompilationTrack(t) &&
        !banned.includes(t.id) &&
        !excludeIds.includes(t.id) &&
        !failedStreamTrackIdsRef.current.has(t.id) &&
        !sessionPlayedIdsRef.current.has(t.id) &&
        !excludedGenres.has(t.genre.toLowerCase()) &&
        !(cfg.aiStrictMode && isLikelyAiTrack(t))
    );

    const compatibleCandidates = anchor
      ? baseCandidates.filter((t) => isCompatibleWithSessionAnchor(anchor, t))
      : baseCandidates;
    const candidates = compatibleCandidates.length > 0 ? compatibleCandidates : baseCandidates;

    const discoveryRatio = cfg.flowTuner.discoveryLevel / 100;
    const mood = cfg.flowTuner.mood;

    const scored = candidates.map((t) => {
      const st = stats[t.id];
      let score = Math.random() * (6 + discoveryRatio * 6);
      if (anchor && !isCompatibleWithSessionAnchor(anchor, t)) {
        score -= 250;
      }
      const famWeight = 1.2 - discoveryRatio * 0.6;
      if (favs.includes(t.id)) score += 22 * famWeight;
      if (favGenres.has(t.genre.toLowerCase())) score += 12 * famWeight;
      if (favArtists.has(t.artist.toLowerCase())) score += 10 * famWeight;

      const aKey = getNormalizedArtistKey(t);
      if (aKey && sessionPlayedArtistsRef.current.has(aKey)) {
        score -= 18;
      }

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
        score += Math.min(12, st.plays * 2) * famWeight;
        score -= st.skips * 14;
      }
      return { id: t.id, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.map((s) => s.id);
  }, []);

  const fetchArtistAndRelatedMix = useCallback(
    async (
      activeTrack: Track,
      excludeIds: Set<string>,
      excludeTitles: Set<string>,
      limit = 12,
      signal?: AbortSignal
    ): Promise<Track[]> => {
      const anchor = sessionAnchorTrackRef.current ?? activeTrack;
      const { bannedIds: banned, settings: cfg, tracks: localTracks, tracksById: map } =
        stateRef.current;

      const activeArtist = (
        extractPrimaryArtistName(activeTrack.artist) ||
        activeTrack.artist ||
        ''
      ).trim();
      const activeArtistLower = getNormalizedArtistKey(activeTrack);
      const anchorArtistLower = getNormalizedArtistKey(anchor);

      const isAllowed = (rawCandidate: Track, strictAnchor = true): Track | null => {
        if (!rawCandidate || !rawCandidate.id || !rawCandidate.title) return null;
        if (isJunkCompilationTrack(rawCandidate)) return null;
        const candidate = sanitizeTrack(rawCandidate);
        if (isJunkCompilationTrack(candidate)) return null;
        if (failedStreamTrackIdsRef.current.has(candidate.id)) return null;
        if (excludeIds.has(candidate.id) || banned.includes(candidate.id)) return null;
        if (sessionPlayedIdsRef.current.has(candidate.id)) return null;
        if (cfg.aiStrictMode && isLikelyAiTrack(candidate)) return null;
        if (strictAnchor && !isCompatibleWithSessionAnchor(anchor, candidate)) return null;
        const normTitle = normalizeTitleKey(candidate.title);
        if (
          normTitle &&
          (excludeTitles.has(normTitle) || sessionPlayedTitlesRef.current.has(normTitle))
        ) {
          return null;
        }
        return candidate;
      };

      const artistPool: Track[] = [];
      const relatedPool: Track[] = [];
      const seenIds = new Set<string>();
      const seenTitles = new Set<string>();

      const addUnique = (rawCand: Track, target: Track[], strictAnchor = true) => {
        const cand = isAllowed(rawCand, strictAnchor);
        if (!cand || seenIds.has(cand.id)) return;
        const key = normalizeTitleKey(cand.title);
        if (key && seenTitles.has(key)) return;
        seenIds.add(cand.id);
        if (key) seenTitles.add(key);
        target.push(cand);
      };

      const ctxOpts: ShuffleContextOptions = {
        sessionPlayedIds: sessionPlayedIdsRef.current,
        sessionPlayedTitles: sessionPlayedTitlesRef.current,
        sessionPlayedArtists: sessionPlayedArtistsRef.current,
        recentHistory: stateRef.current.recentIds,
        failedStreamIds: failedStreamTrackIdsRef.current,
      };

      const knownPool = [...Object.values(map), ...localTracks];
      for (const item of knownPool) {
        const itemArtist = getNormalizedArtistKey(item);
        const matchesActiveArtist =
          Boolean(activeArtistLower && itemArtist) &&
          (itemArtist === activeArtistLower ||
            itemArtist.includes(activeArtistLower) ||
            activeArtistLower.includes(itemArtist));
        const matchesAnchorArtist =
          Boolean(anchorArtistLower && itemArtist) &&
          (itemArtist === anchorArtistLower ||
            itemArtist.includes(anchorArtistLower) ||
            anchorArtistLower.includes(itemArtist));

        if (matchesActiveArtist) {
          addUnique(item, artistPool, true);
        } else if (matchesAnchorArtist && !sessionPlayedArtistsRef.current.has(itemArtist)) {
          addUnique(item, artistPool, true);
        } else if (scoreTrackAgainstContext(anchor, activeTrack, item, ctxOpts) >= 16) {
          addUnique(item, relatedPool, true);
        }
      }

      const anchorArtist = (
        extractPrimaryArtistName(anchor.artist) ||
        anchor.artist ||
        ''
      ).trim();
      const seedArtistForMix = anchorArtist || activeArtist;
      const anchorLang = detectTrackLanguageBucket(anchor);
      const anchorVibes = Array.from(getTrackVibeClusters(anchor));
      const vibeLabel = anchorVibes[0]?.replace(/_/g, ' ') || '';
      const langPrefix = anchorLang === 'english' ? 'english' : '';

      const q1 =
        !anchor.isBuiltIn && seedArtistForMix
          ? `${seedArtistForMix} ${anchor.title} ${langPrefix} ${vibeLabel} song`.trim()
          : '';
      const q2 =
        !anchor.isBuiltIn && seedArtistForMix
          ? `${langPrefix} ${vibeLabel} ${seedArtistForMix} similar artist song`.trim()
          : '';
      const q3 =
        !activeTrack.isBuiltIn &&
        activeArtist &&
        activeArtist.toLowerCase() !== seedArtistForMix.toLowerCase()
          ? `${activeArtist} ${activeTrack.title} ${langPrefix} song`.trim()
          : seedArtistForMix
          ? `${langPrefix} ${seedArtistForMix} ${vibeLabel} official audio`.trim()
          : '';

      const [resArtist, resVibe, resArtistBroad, resRecs] = await Promise.allSettled([
        q1
          ? withTimeout(fetchStationMixFast(q1).catch(() => [] as Track[]), 2200, [] as Track[])
          : Promise.resolve([] as Track[]),
        q2
          ? withTimeout(fetchStationMixFast(q2).catch(() => [] as Track[]), 2200, [] as Track[])
          : Promise.resolve([] as Track[]),
        q3
          ? withTimeout(fetchStationMixFast(q3).catch(() => [] as Track[]), 2200, [] as Track[])
          : Promise.resolve([] as Track[]),
        withTimeout(
          getRecommendedTracks({
            userId: stateRef.current.telemetryUserId,
            currentTrackId: anchor.id,
            currentTrack: anchor,
            excludeTrackIds: [...excludeIds, ...sessionPlayedIdsRef.current],
            excludeTrackTitles: [...excludeTitles, ...sessionPlayedTitlesRef.current],
            limit: Math.max(14, limit),
            historyTracks: knownPool,
            signal,
          }).catch(() => [] as Track[]),
          1800,
          [] as Track[]
        ),
      ]);

      if (signal?.aborted) return [];

      const consume = (list: Track[]) => {
        for (const rawCand of list) {
          if (isJunkCompilationTrack(rawCand)) continue;
          const cand = sanitizeTrack(rawCand);
          if (!isCompatibleWithSessionAnchor(anchor, cand)) continue;
          const cArtist = getNormalizedArtistKey(cand);
          if (
            activeArtistLower &&
            cArtist &&
            (cArtist === activeArtistLower ||
              cArtist.includes(activeArtistLower) ||
              activeArtistLower.includes(cArtist))
          ) {
            addUnique(cand, artistPool, true);
          } else {
            addUnique(cand, relatedPool, true);
          }
        }
      };

      if (resArtist.status === 'fulfilled') consume(resArtist.value);
      if (resArtistBroad.status === 'fulfilled') consume(resArtistBroad.value);
      if (resVibe.status === 'fulfilled') consume(resVibe.value);
      if (resRecs.status === 'fulfilled') consume(resRecs.value);

      const rankedArtist = [...artistPool].sort(
        (a, b) =>
          scoreTrackAgainstContext(anchor, activeTrack, b, ctxOpts) -
          scoreTrackAgainstContext(anchor, activeTrack, a, ctxOpts)
      );
      const rankedRelated = [...relatedPool].sort(
        (a, b) =>
          scoreTrackAgainstContext(anchor, activeTrack, b, ctxOpts) -
          scoreTrackAgainstContext(anchor, activeTrack, a, ctxOpts)
      );

      const blended: Track[] = [];
      let iA = 0;
      let iR = 0;
      while (blended.length < limit && (iA < rankedArtist.length || iR < rankedRelated.length)) {
        if (iA < rankedArtist.length && blended.length < limit) {
          blended.push(rankedArtist[iA++]);
        }
        for (let k = 0; k < 3 && iR < rankedRelated.length && blended.length < limit; k++) {
          blended.push(rankedRelated[iR++]);
        }
      }

      return blended.slice(0, limit);
    },
    []
  );

  const playAtQueueIndex = useCallback(
    async (idx: number, useCrossfade = false, seekAfterLoad?: number, retryCount = 0) => {
      const { queueIds: q, tracksById: map, settings: cfg } = stateRef.current;
      if (idx < 0 || idx >= q.length) return;
      const rawTrack = map[q[idx]];
      if (!rawTrack || isJunkCompilationTrack(rawTrack)) {
        if (retryCount < 6 && idx + 1 < q.length) {
          void playAtQueueIndex(idx + 1, false, undefined, retryCount + 1);
        }
        return;
      }
      const track = sanitizeTrack(rawTrack);

      if (!sessionAnchorTrackRef.current) {
        sessionAnchorTrackRef.current = track;
      }

      if (cfg.aiStrictMode && isLikelyAiTrack(track)) {
        if (idx + 1 < q.length) {
          void playAtQueueIndex(idx + 1, false, undefined, retryCount + 1);
        } else {
          setIsPlaying(false);
        }
        return;
      }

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
          void playAtQueueIndex(nextOfflineIdx, false, undefined, retryCount);
        } else {
          setIsBuffering(false);
          setIsPlaying(false);
          showToast("You're offline — play cached or local tracks");
        }
        return;
      }

      playbackAbortRef.current?.abort();
      const controller = new AbortController();
      playbackAbortRef.current = controller;
      const seq = ++playbackSeqRef.current;
      const isStale = () => controller.signal.aborted || seq !== playbackSeqRef.current;

      crossfadeTriggeredForIndexRef.current = -1;
      lastTimeTickRef.current = 0;
      scrobbledTrackRef.current = null;
      stateRef.current.currentIndex = idx;
      stateRef.current.currentTime = seekAfterLoad ?? 0;
      markTrackPlayedInSession(track);
      setCurrentIndex(idx);
      setCurrentTime(seekAfterLoad ?? 0);
      setDuration(track.duration);
      setIsPlaying(true);

      const isDirectLocalOrCached =
        track.audioUrl?.startsWith('blob:') ||
        track.audioUrl?.startsWith('data:') ||
        Boolean(track.cachedOffline);
      setIsBuffering(!isDirectLocalOrCached);

      recordPlaySession(track.id, 0, true);
      completionProgressRef.current = {
        trackId: track.id,
        userId: stateRef.current.telemetryUserId,
        seconds: 0,
        completed: false,
      };

      window.setTimeout(() => {
        if (isStale()) return;
        persistCurrentPlaybackState(seekAfterLoad ?? 0);
        recordPlaybackEvent(stateRef.current.telemetryUserId, track.id, 'play_start');
        if (cfg.listenBrainzToken.trim()) {
          void submitListenBrainz(cfg.listenBrainzToken, track, 'playing_now');
        }
      }, 0);

      let resolvedUrl = isValidMediaUrl(track.audioUrl) ? track.audioUrl.trim() : '';

      if (!resolvedUrl && track.ytVideoId) {
        resolvedUrl =
          (await withTimeout(resolveTrackStreamUrl(track, controller.signal), 2500, '')) ?? '';
        if (isStale()) return;
        if (isValidMediaUrl(resolvedUrl)) {
          const updatedTrack = sanitizeTrack({ ...track, audioUrl: resolvedUrl });
          setOnlineTracksMap((prev) => ({ ...prev, [track.id]: updatedTrack }));
          stateRef.current.tracksById[track.id] = updatedTrack;
        } else {
          resolvedUrl = '';
        }
      }

      if (!resolvedUrl) {
        if (isStale()) return;
        const [altRes, altStreamRes] = await Promise.allSettled([
          withTimeout(resolveAlternateTrackSource(track, controller.signal), 2200, null),
          withTimeout(resolveAlternateTrackStream(track, controller.signal), 2200, null),
        ]);
        if (isStale()) return;

        const alt = (
          altRes.status === 'fulfilled' ? altRes.value : null
        ) as {
          audioUrl?: string;
          ytVideoId?: string;
          coverUrl?: string;
          album?: string;
        } | null;
        const altStream = altStreamRes.status === 'fulfilled' ? altStreamRes.value : null;

        const candidateUrl = alt?.audioUrl || altStream || '';
        if (isValidMediaUrl(candidateUrl)) {
          resolvedUrl = candidateUrl.trim();
          const updatedTrack = sanitizeTrack({
            ...track,
            audioUrl: resolvedUrl,
            ytVideoId: alt?.ytVideoId ?? track.ytVideoId,
            coverUrl: alt?.coverUrl || track.coverUrl,
            album: alt?.album || track.album,
          });
          setOnlineTracksMap((prev) => ({ ...prev, [track.id]: updatedTrack }));
          stateRef.current.tracksById[track.id] = updatedTrack;
        } else if (alt?.ytVideoId || track.ytVideoId) {
          const vid = alt?.ytVideoId || track.ytVideoId!;
          setIsBuffering(false);
          dspPipeline.stopAll();
          usingHiddenYtRef.current = true;
          const updatedTrack = sanitizeTrack({
            ...track,
            ytVideoId: vid,
            coverUrl: alt?.coverUrl || track.coverUrl,
            album: alt?.album || track.album,
          });
          setOnlineTracksMap((prev) => ({ ...prev, [track.id]: updatedTrack }));
          stateRef.current.tracksById[track.id] = updatedTrack;
          hiddenYtRef.current?.setVolume(cfg.volume, cfg.muted);
          hiddenYtRef.current?.setPlaybackRate(cfg.playbackRate);
          hiddenYtRef.current?.loadVideo(vid, seekAfterLoad ?? 0);
          return;
        }
      }

      if (!resolvedUrl) {
        setIsBuffering(false);
        failedStreamTrackIdsRef.current.add(track.id);
        if (retryCount < 6 && idx + 1 < q.length) {
          void playAtQueueIndex(idx + 1, false, undefined, retryCount + 1);
          return;
        }
        setIsPlaying(false);
        showToast('No playable audio stream available for this track');
        return;
      }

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
        if (track.ytVideoId) {
          setIsBuffering(false);
          dspPipeline.stopAll();
          usingHiddenYtRef.current = true;
          hiddenYtRef.current?.setVolume(cfg.volume, cfg.muted);
          hiddenYtRef.current?.setPlaybackRate(cfg.playbackRate);
          hiddenYtRef.current?.loadVideo(track.ytVideoId, seekAfterLoad ?? 0);
          return;
        }
        setIsBuffering(false);
        failedStreamTrackIdsRef.current.add(track.id);
        if (retryCount < 6 && idx + 1 < q.length) {
          void playAtQueueIndex(idx + 1, false, undefined, retryCount + 1);
          return;
        }
        setIsPlaying(false);
        showToast(`Could not play "${track.title}" — check internet connection`);
      }
    },
    [markTrackPlayedInSession, persistCurrentPlaybackState, recordPlaySession, showToast]
  );

  const warmedAudioUrlsRef = useRef<Set<string>>(new Set());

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
      const delayMs = order === 0 ? 120 : 600;
      const timer = window.setTimeout(() => {
        if (controller.signal.aborted) return;
        if (!upcoming.audioUrl && upcoming.ytVideoId) {
          void prefetchTrackStream(upcoming, controller.signal).then((url) => {
            if (controller.signal.aborted || !isValidMediaUrl(url ?? undefined)) return;
            setOnlineTracksMap((prev) => {
              const existing = prev[upcoming.id] ?? upcoming;
              if (existing.audioUrl === url) return prev;
              return { ...prev, [upcoming.id]: sanitizeTrack({ ...existing, audioUrl: url! }) };
            });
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
            headers: { Range: 'bytes=0-131072' },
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
      } = stateRef.current;

      if (q.length === 0) return;

      if (!isManualSkip && sleepAfterTrack) {
        dspPipeline.pause();
        setIsPlaying(false);
        setSleepAfterTrack(false);
        showToast('Paused after track as scheduled by Sleep Timer');
        return;
      }

      const activeTrack = idx >= 0 ? map[q[idx]] : undefined;
      const anchor = sessionAnchorTrackRef.current ?? activeTrack;

      if (cfg.repeatMode === 'one' && !isManualSkip) {
        void playAtQueueIndex(idx, false, 0);
        return;
      }

      let workingQueue = q;
      let nextIdx = idx + 1;

      while (
        nextIdx < workingQueue.length &&
        (failedStreamTrackIdsRef.current.has(workingQueue[nextIdx]) ||
          (map[workingQueue[nextIdx]] && isJunkCompilationTrack(map[workingQueue[nextIdx]]))) &&
        nextIdx !== idx
      ) {
        nextIdx += 1;
      }

      if (nextIdx >= workingQueue.length) {
        if (isFlow) {
          const fresh = buildFlowRanking(activeTrack ? [activeTrack.id] : []);
          if (fresh.length > 0) {
            const expanded = [...workingQueue, ...fresh];
            workingQueue = expanded;
            stateRef.current.queueIds = expanded;
            setQueueIds(expanded);
            nextIdx = q.length;
          } else {
            nextIdx = 0;
          }
        } else if (
          activeTrack &&
          cfg.autoplaySimilar &&
          !(playlistModeRef.current && workingQueue.length > 2 && cfg.repeatMode === 'all')
        ) {
          const excludeIds = new Set<string>([
            ...workingQueue,
            ...sessionPlayedIdsRef.current,
            ...failedStreamTrackIdsRef.current,
          ]);
          const excludeTitles = new Set<string>([
            ...workingQueue
              .map((id) => (map[id]?.title ? normalizeTitleKey(map[id].title) : ''))
              .filter(Boolean),
            ...sessionPlayedTitlesRef.current,
          ]);
          setSmartShuffleLoading(true);
          void fetchArtistAndRelatedMix(activeTrack, excludeIds, excludeTitles, 12)
            .then((recs) => {
              const compatibleRecs = anchor
                ? recs.filter((r) => isCompatibleWithSessionAnchor(anchor, r))
                : recs.filter((r) => !isJunkCompilationTrack(r));
              if (compatibleRecs.length > 0) {
                const smartRecs = compatibleRecs.map((r) =>
                  sanitizeTrack({ ...r, isSmartPick: true })
                );
                const newMap: Record<string, Track> = {};
                for (const r of smartRecs) newMap[r.id] = r;
                setOnlineTracksMap((prev) => ({ ...prev, ...newMap }));
                mergeOnlineIntoStateRef(newMap);
                const newIds = smartRecs
                  .map((r) => r.id)
                  .filter(
                    (id) =>
                      !stateRef.current.queueIds.includes(id) &&
                      !failedStreamTrackIdsRef.current.has(id)
                  );
                if (newIds.length > 0) {
                  const expanded = [...stateRef.current.queueIds, ...newIds];
                  stateRef.current.queueIds = expanded;
                  setQueueIds(expanded);
                  void playAtQueueIndex(expanded.length - newIds.length, false);
                  return;
                }
              }
              if (cfg.repeatMode === 'all') {
                void playAtQueueIndex(0, useCrossfade);
              } else {
                setIsPlaying(false);
              }
            })
            .catch(() => {
              if (cfg.repeatMode === 'all') {
                void playAtQueueIndex(0, useCrossfade);
              } else {
                setIsPlaying(false);
              }
            })
            .finally(() => {
              setSmartShuffleLoading(false);
            });
          return;
        } else if (cfg.shuffleEnabled && workingQueue.length > 1) {
          const unplayed = workingQueue.filter(
            (id) =>
              !sessionPlayedIdsRef.current.has(id) &&
              !playedInCycleRef.current.has(id) &&
              !failedStreamTrackIdsRef.current.has(id) &&
              id !== activeTrack?.id
          );
          if (unplayed.length > 0) {
            const playedSoFar = workingQueue.filter((id) => !unplayed.includes(id));
            const shuffledRemaining = spotifyStyleShuffleIds(
              unplayed,
              map,
              stateRef.current.recentIds,
              anchor,
              activeTrack,
              sessionPlayedIdsRef.current,
              sessionPlayedTitlesRef.current,
              sessionPlayedArtistsRef.current,
              failedStreamTrackIdsRef.current
            );
            const nextQueue = [...playedSoFar, ...shuffledRemaining];
            workingQueue = nextQueue;
            stateRef.current.queueIds = nextQueue;
            setQueueIds(nextQueue);
            nextIdx = playedSoFar.length;
          } else {
            playedInCycleRef.current.clear();
            const reshuffled = spotifyStyleShuffleIds(
              workingQueue,
              map,
              stateRef.current.recentIds,
              anchor,
              activeTrack,
              new Set<string>(),
              new Set<string>(),
              new Set<string>(),
              failedStreamTrackIdsRef.current
            );
            if (activeTrack && reshuffled[0] === activeTrack.id && reshuffled.length > 1) {
              [reshuffled[0], reshuffled[reshuffled.length - 1]] = [
                reshuffled[reshuffled.length - 1],
                reshuffled[0],
              ];
            }
            workingQueue = reshuffled;
            stateRef.current.queueIds = reshuffled;
            setQueueIds(reshuffled);
            nextIdx = 0;
          }
        } else if (cfg.repeatMode === 'all') {
          playedInCycleRef.current.clear();
          nextIdx = 0;
        } else {
          setIsPlaying(false);
          return;
        }
      }

      const targetTrack = map[workingQueue[nextIdx]];
      const safeCrossfade = useCrossfade && !(targetTrack?.ytVideoId && !targetTrack?.audioUrl);
      void playAtQueueIndex(nextIdx, safeCrossfade);

      if (isManualSkip && activeTrack) {
        const listenedSeconds = dspPipeline.getCurrentTime();
        window.setTimeout(() => {
          if (listenedSeconds < activeTrack.duration * 0.4) {
            setFlowStats((prev) => {
              const st = prev[activeTrack.id] ?? {
                plays: 0,
                skips: 0,
                lastPlayedAt: Date.now(),
                totalSecondsListened: 0,
              };
              const next = { ...prev, [activeTrack.id]: { ...st, skips: st.skips + 1 } };
              stateRef.current.flowStats = next;
              saveFlowStats(next);
              return next;
            });
          }
          const sessionProgress = completionProgressRef.current;
          if (sessionProgress.trackId === activeTrack.id && sessionProgress.seconds < 20) {
            recordPlaybackEvent(sessionProgress.userId, activeTrack.id, 'skip_early');
          }
        }, 0);
      }
    },
    [
      buildFlowRanking,
      fetchArtistAndRelatedMix,
      mergeOnlineIntoStateRef,
      playAtQueueIndex,
      showToast,
      sleepAfterTrack,
    ]
  );

  const handlePrev = useCallback(() => {
    const { currentIndex: idx, queueIds: q } = stateRef.current;
    if (dspPipeline.getCurrentTime() > 3) {
      dspPipeline.seek(0);
      setCurrentTime(0);
      return;
    }
    if (q.length === 0) return;
    const prevIdx = idx > 0 ? idx - 1 : q.length - 1;
    void playAtQueueIndex(prevIdx, false);
  }, [playAtQueueIndex]);

  useEffect(() => {
    dspPipeline.setCallbacks({
      onTimeUpdate: (time, dur) => {
        stateRef.current.currentTime = time;
        const isPageHidden = typeof document !== 'undefined' && document.hidden;
        if (!isPageHidden && (Math.abs(time - lastUiTimeRef.current) >= 0.45 || time === 0)) {
          lastUiTimeRef.current = time;
          setCurrentTime(time);
        }
        if (!isPageHidden && dur > 0) setDuration(dur);

        const nowMsTick = Date.now();
        if (nowMsTick - lastPlaybackSaveRef.current >= 3000) {
          lastPlaybackSaveRef.current = nowMsTick;
          persistCurrentPlaybackState(time);
        }
        if (nowMsTick - lastMediaPosSyncRef.current >= 5000 && dur > 0 && Number.isFinite(dur)) {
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
          if (nowMs - lastStatsFlushRef.current >= 15000) {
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
                stateRef.current.flowStats = next;
                saveFlowStats(next);
                return next;
              });
            }
          }
        }

        if (
          playing &&
          idx >= 0 &&
          q[idx] &&
          cfg.listenBrainzToken.trim() &&
          scrobbledTrackRef.current !== q[idx] &&
          dur > 10 &&
          time >= Math.min(dur * 0.4, 30)
        ) {
          const t = stateRef.current.tracksById[q[idx]];
          if (t) {
            scrobbledTrackRef.current = q[idx];
            void submitListenBrainz(cfg.listenBrainzToken, t, 'single', Date.now());
          }
        }

        if (
          cfg.automixEnabled &&
          playing &&
          dur > cfg.automixDuration + 2 &&
          dur - time <= cfg.automixDuration &&
          crossfadeTriggeredForIndexRef.current !== idx &&
          (idx + 1 < q.length ||
            cfg.repeatMode === 'all' ||
            stateRef.current.flowActive ||
            cfg.autoplaySimilar)
        ) {
          crossfadeTriggeredForIndexRef.current = idx;
          advanceNext(true, false);
        }
      },
      onEnded: () => {
        setIsBuffering(false);
        advanceNext(false, false);
      },
      onBufferingChange: (buf) => {
        setIsBuffering(buf);
      },
      onError: (err) => {
        setIsBuffering(false);
        const { queueIds: q, currentIndex: idx } = stateRef.current;
        const failedId = idx >= 0 ? q[idx] : undefined;
        if (failedId) {
          failedStreamTrackIdsRef.current.add(failedId);
        }
        if (idx >= 0 && idx + 1 < q.length) {
          void playAtQueueIndex(idx + 1, false, undefined, 1);
        } else {
          setIsPlaying(false);
          showToast(err);
        }
      },
    });
  }, [advanceNext, persistCurrentPlaybackState, playAtQueueIndex, showToast]);

  const handleTogglePlay = useCallback(async () => {
    if (!currentTrack) {
      if (queueIds.length > 0) await playAtQueueIndex(0);
      return;
    }
    if (usingHiddenYtRef.current && currentTrack.ytVideoId && !currentTrack.audioUrl) {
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
      if (!dspPipeline.hasActiveSource()) {
        const resumeAt = stateRef.current.currentTime > 0.5 ? stateRef.current.currentTime : undefined;
        await playAtQueueIndex(currentIndex >= 0 ? currentIndex : 0, false, resumeAt);
      } else {
        await dspPipeline.play();
        setIsPlaying(true);
      }
    }
  }, [
    currentIndex,
    currentTrack,
    isPlaying,
    persistCurrentPlaybackState,
    playAtQueueIndex,
    queueIds.length,
  ]);

  const weaveSmartShuffleForTrack = useCallback(
    async (activeTrack: Track, force = false) => {
      const anchor = sessionAnchorTrackRef.current ?? activeTrack;
      const weaveKey = `${anchor.id}::${activeTrack.id}`;
      if (!force && smartSeedKeyRef.current === weaveKey) return;

      smartWeaveAbortRef.current?.abort();
      const controller = new AbortController();
      smartWeaveAbortRef.current = controller;
      smartSeedKeyRef.current = weaveKey;
      extendingQueueRef.current = true;
      setSmartShuffleLoading(true);

      try {
        const {
          queueIds: curQ,
          currentIndex: curIdx,
          tracksById: map,
          bannedIds: banned,
        } = stateRef.current;

        const safeIdx = curIdx >= 0 && curIdx < curQ.length ? curIdx : 0;
        const head = curQ.slice(0, safeIdx + 1);
        const upcomingUserIds = curQ
          .slice(safeIdx + 1)
          .filter(
            (id) =>
              !map[id]?.isSmartPick &&
              !isJunkCompilationTrack(map[id]) &&
              !banned.includes(id) &&
              !failedStreamTrackIdsRef.current.has(id)
          );

        const excludeIds = new Set<string>([
          ...head,
          ...upcomingUserIds,
          ...banned,
          ...failedStreamTrackIdsRef.current,
        ]);
        const excludeTitles = new Set<string>(
          [...head, ...upcomingUserIds]
            .map((id) => (map[id]?.title ? normalizeTitleKey(map[id].title) : ''))
            .filter(Boolean)
        );

        const recs = await fetchArtistAndRelatedMix(
          activeTrack,
          excludeIds,
          excludeTitles,
          12,
          controller.signal
        );
        if (controller.signal.aborted) return;

        const latest = stateRef.current;
        if (!latest.settings.shuffleEnabled || !latest.settings.smartShuffleEnabled) return;

        const filteredRecs = recs.filter((r) => isCompatibleWithSessionAnchor(anchor, r));
        const smartRecs = filteredRecs.map((r) => sanitizeTrack({ ...r, isSmartPick: true }));

        const newMapEntries: Record<string, Track> = {};
        for (const r of smartRecs) newMapEntries[r.id] = r;
        if (Object.keys(newMapEntries).length > 0) {
          setOnlineTracksMap((prev) => ({ ...prev, ...newMapEntries }));
          mergeOnlineIntoStateRef(newMapEntries);
        }

        const latestIdx =
          latest.currentIndex >= 0 && latest.currentIndex < latest.queueIds.length
            ? latest.currentIndex
            : 0;
        const latestHead = latest.queueIds.slice(0, latestIdx + 1);
        const latestHeadSet = new Set(latestHead);

        const userTailTracks = latest.queueIds
          .slice(latestIdx + 1)
          .filter(
            (id) =>
              !stateRef.current.tracksById[id]?.isSmartPick &&
              !isJunkCompilationTrack(stateRef.current.tracksById[id]) &&
              !latest.bannedIds.includes(id) &&
              !failedStreamTrackIdsRef.current.has(id)
          )
          .map((id) => stateRef.current.tracksById[id])
          .filter((t): t is Track => Boolean(t));

        const compatibleTail = userTailTracks.filter((t) =>
          isCompatibleWithSessionAnchor(anchor, t)
        );
        const tailPool = compatibleTail.length > 0 ? compatibleTail : [];

        const builtQueue = buildSpotifyShuffleQueue({
          currentTrack: activeTrack,
          tracks: tailPool,
          recentHistory: stateRef.current.recentIds,
          onlineRecommendations: smartRecs,
          limit: Math.max(16, tailPool.length + smartRecs.length),
          historyTracks: Object.values(stateRef.current.tracksById),
        });

        const wovenTail = builtQueue
          .map((t) => t.id)
          .filter(
            (id) =>
              !latestHeadSet.has(id) &&
              !failedStreamTrackIdsRef.current.has(id) &&
              stateRef.current.tracksById[id] &&
              isCompatibleWithSessionAnchor(anchor, stateRef.current.tracksById[id])
          );

        const nextQ =
          latestHead.length + wovenTail.length > 0
            ? [...latestHead, ...wovenTail]
            : latest.queueIds.length > 0
            ? latest.queueIds
            : [activeTrack.id];
        stateRef.current.queueIds = nextQ;
        stateRef.current.currentIndex = Math.max(0, Math.min(nextQ.length - 1, latestIdx));
        setQueueIds(nextQ);
        setCurrentIndex(stateRef.current.currentIndex);
      } catch (error) {
        if (!controller.signal.aborted) {
          console.warn('Could not load Smart Shuffle recommendations', error);
        }
      } finally {
        extendingQueueRef.current = false;
        if (!controller.signal.aborted) {
          setSmartShuffleLoading(false);
        }
      }
    },
    [fetchArtistAndRelatedMix, mergeOnlineIntoStateRef]
  );

  const extendSmartQueueForTrack = useCallback(
    async (activeTrack: Track) => {
      if (extendingQueueRef.current || smartShuffleLoading) return;
      extendingQueueRef.current = true;
      try {
        const anchor = sessionAnchorTrackRef.current ?? activeTrack;
        const { queueIds: curQ, tracksById: map, bannedIds: banned } = stateRef.current;
        const excludeIds = new Set<string>([
          ...curQ,
          ...banned,
          ...failedStreamTrackIdsRef.current,
        ]);
        const excludeTitles = new Set<string>(
          curQ
            .map((id) => (map[id]?.title ? normalizeTitleKey(map[id].title) : ''))
            .filter(Boolean)
        );
        const recs = await fetchArtistAndRelatedMix(activeTrack, excludeIds, excludeTitles, 12);
        const compatibleRecs = recs.filter((r) => isCompatibleWithSessionAnchor(anchor, r));
        if (compatibleRecs.length === 0) return;

        const latest = stateRef.current;
        const smartShuffleActive =
          latest.settings.shuffleEnabled && latest.settings.smartShuffleEnabled;
        const autoplayActive =
          latest.settings.autoplaySimilar &&
          !(playlistModeRef.current && latest.settings.repeatMode === 'all');
        if (!smartShuffleActive && !autoplayActive) return;

        const smartRecs = compatibleRecs.map((r) => sanitizeTrack({ ...r, isSmartPick: true }));
        const newMap: Record<string, Track> = {};
        for (const r of smartRecs) newMap[r.id] = r;
        setOnlineTracksMap((prev) => ({ ...prev, ...newMap }));
        mergeOnlineIntoStateRef(newMap);

        const existingSet = new Set(latest.queueIds);
        const existingTitles = new Set(
          latest.queueIds
            .map((id) =>
              stateRef.current.tracksById[id]?.title
                ? normalizeTitleKey(stateRef.current.tracksById[id].title)
                : ''
            )
            .filter(Boolean)
        );
        const newIds = smartRecs
          .filter((r) => {
            if (!isCompatibleWithSessionAnchor(anchor, r)) return false;
            if (failedStreamTrackIdsRef.current.has(r.id)) return false;
            if (existingSet.has(r.id) || sessionPlayedIdsRef.current.has(r.id)) return false;
            const key = normalizeTitleKey(r.title);
            if (key && (existingTitles.has(key) || sessionPlayedTitlesRef.current.has(key))) {
              return false;
            }
            return true;
          })
          .map((r) => r.id);
        if (newIds.length === 0) return;
        const expanded = [...latest.queueIds, ...newIds];
        stateRef.current.queueIds = expanded;
        setQueueIds(expanded);
      } catch {
        // Silent background extend failure
      } finally {
        extendingQueueRef.current = false;
      }
    },
    [fetchArtistAndRelatedMix, mergeOnlineIntoStateRef, smartShuffleLoading]
  );

  const handlePlayOnlineTrack = useCallback(
    (rawTrack: Track, contextTracks?: Track[], mode?: PlayOnlineMode) => {
      if (isJunkCompilationTrack(rawTrack)) {
        showToast('Skipped compilation/mix track');
        return;
      }
      const track = sanitizeTrack(rawTrack);
      setFlowActive(false);
      playlistModeRef.current = false;
      unshuffledQueueRef.current = null;
      smartSeedKeyRef.current = null;
      sessionAnchorTrackRef.current = track;
      resetCurrentSessionMemory(track);

      const resolvedMode: PlayOnlineMode =
        mode ?? (contextTracks && contextTracks.length > 1 ? 'collection' : 'search');

      const batch =
        contextTracks && contextTracks.length > 0
          ? contextTracks.filter((t) => !isJunkCompilationTrack(t)).map(sanitizeTrack)
          : [track];
      const newMapEntries: Record<string, Track> = { [track.id]: track };
      for (const t of batch) newMapEntries[t.id] = t;

      setOnlineTracksMap((prev) => ({ ...prev, ...newMapEntries }));
      mergeOnlineIntoStateRef(newMapEntries);

      const { shuffleEnabled, smartShuffleEnabled, autoplaySimilar } = stateRef.current.settings;

      if (resolvedMode === 'search' || (resolvedMode === 'radio' && !contextTracks)) {
        const nextQ = [track.id];
        stateRef.current.queueIds = nextQ;
        setQueueIds(nextQ);
        void playAtQueueIndex(0, false);
        if (shuffleEnabled && smartShuffleEnabled) {
          window.setTimeout(() => void weaveSmartShuffleForTrack(track, true), 300);
        } else if (autoplaySimilar || resolvedMode === 'radio') {
          window.setTimeout(() => void extendSmartQueueForTrack(track), 300);
        }
        return;
      }

      const compatibleBatchIds = batch
        .filter((t) => t.id !== track.id && isCompatibleWithSessionAnchor(track, t))
        .map((t) => t.id);
      const rawRest = compatibleBatchIds;
      const cappedRest = resolvedMode === 'artist' ? rawRest.slice(0, 14) : rawRest;
      const orderedRest = shuffleEnabled
        ? spotifyStyleShuffleIds(
            cappedRest,
            stateRef.current.tracksById,
            stateRef.current.recentIds,
            track,
            track,
            sessionPlayedIdsRef.current,
            sessionPlayedTitlesRef.current,
            sessionPlayedArtistsRef.current,
            failedStreamTrackIdsRef.current
          )
        : cappedRest;

      const nextQ = [track.id, ...orderedRest];
      stateRef.current.queueIds = nextQ;
      setQueueIds(nextQ);
      void playAtQueueIndex(0, false);

      if ((resolvedMode === 'artist' || resolvedMode === 'radio') && shuffleEnabled && smartShuffleEnabled) {
        window.setTimeout(() => void weaveSmartShuffleForTrack(track, true), 300);
      } else if (nextQ.length <= 3 && (autoplaySimilar || resolvedMode === 'radio')) {
        window.setTimeout(() => void extendSmartQueueForTrack(track), 300);
      }
    },
    [
      extendSmartQueueForTrack,
      mergeOnlineIntoStateRef,
      playAtQueueIndex,
      resetCurrentSessionMemory,
      showToast,
      weaveSmartShuffleForTrack,
    ]
  );

  const handleStartSongRadio = useCallback(
    (rawTrack: Track) => {
      const track = sanitizeTrack(rawTrack);
      sessionAnchorTrackRef.current = track;
      resetCurrentSessionMemory(track);
      const nextRepeat = settings.repeatMode === 'off' ? 'all' : settings.repeatMode;
      updateSettings({
        shuffleEnabled: true,
        smartShuffleEnabled: true,
        repeatMode: nextRepeat,
      });
      handlePlayOnlineTrack(track, undefined, 'radio');
      showToast(`Starting radio from "${track.title}" ✨`);
    },
    [handlePlayOnlineTrack, resetCurrentSessionMemory, settings.repeatMode, showToast, updateSettings]
  );

  const handleShuffleOnlineTracks = useCallback(
    (rawList: Track[], preferredAnchor?: Track | null) => {
      const cleanList = rawList.filter((t) => !isJunkCompilationTrack(t)).map(sanitizeTrack);
      if (cleanList.length === 0) return;
      setFlowActive(false);
      playlistModeRef.current = false;
      unshuffledQueueRef.current = null;
      smartSeedKeyRef.current = null;

      const newMapEntries: Record<string, Track> = {};
      for (const t of cleanList) newMapEntries[t.id] = t;
      setOnlineTracksMap((prev) => ({ ...prev, ...newMapEntries }));
      mergeOnlineIntoStateRef(newMapEntries);

      const safePreferred =
        preferredAnchor && !isJunkCompilationTrack(preferredAnchor)
          ? sanitizeTrack(preferredAnchor)
          : null;
      const resolvedAnchor = safePreferred ?? cleanList[0];

      const compatibleList = resolvedAnchor
        ? cleanList.filter((t) => isCompatibleWithSessionAnchor(resolvedAnchor, t))
        : cleanList;
      const poolToShuffle = compatibleList.length > 0 ? compatibleList : [resolvedAnchor];

      const shuffledIds = spotifyStyleShuffleIds(
        poolToShuffle.map((t) => t.id),
        newMapEntries,
        stateRef.current.recentIds,
        resolvedAnchor,
        resolvedAnchor,
        new Set<string>(),
        new Set<string>(),
        new Set<string>(),
        failedStreamTrackIdsRef.current
      );

      const seedTrack = newMapEntries[shuffledIds[0]] ?? resolvedAnchor;
      sessionAnchorTrackRef.current = seedTrack;
      resetCurrentSessionMemory(seedTrack);

      const keepSmart = stateRef.current.settings.shuffleEnabled
        ? stateRef.current.settings.smartShuffleEnabled
        : false;
      updateSettings({
        shuffleEnabled: true,
        smartShuffleEnabled: keepSmart,
        repeatMode: 'all',
      });
      stateRef.current.queueIds = shuffledIds;
      setQueueIds(shuffledIds);
      void playAtQueueIndex(0, false);
      if (keepSmart && seedTrack) {
        window.setTimeout(() => void weaveSmartShuffleForTrack(seedTrack, true), 300);
        showToast(`Smart Shuffle ✨ Vibe mix from "${seedTrack.title}"`);
      } else {
        showToast(`Shuffling ${shuffledIds.length} songs`);
      }
    },
    [
      mergeOnlineIntoStateRef,
      playAtQueueIndex,
      resetCurrentSessionMemory,
      showToast,
      updateSettings,
      weaveSmartShuffleForTrack,
    ]
  );

  useEffect(() => {
    if (!currentTrack || currentTrack.isBuiltIn) return;
    if (!sessionAnchorTrackRef.current) {
      sessionAnchorTrackRef.current = currentTrack;
    }
    const smartActive = settings.shuffleEnabled && settings.smartShuffleEnabled;
    const autoplayActive =
      settings.autoplaySimilar &&
      !(playlistModeRef.current && settings.repeatMode === 'all');

    if (!smartActive && !autoplayActive) return;

    const remainingUpcoming = Math.max(0, queueIds.length - 1 - currentIndex);
    if (remainingUpcoming <= 2) {
      const timer = window.setTimeout(() => {
        void extendSmartQueueForTrack(currentTrack);
      }, 650);
      return () => window.clearTimeout(timer);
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
  ]);

  const handleToggleShuffle = useCallback(() => {
    if (!settings.shuffleEnabled) {
      if (currentTrack) {
        sessionAnchorTrackRef.current = currentTrack;
      }
      unshuffledQueueRef.current = [...stateRef.current.queueIds];
      updateSettings({
        shuffleEnabled: true,
        smartShuffleEnabled: false,
        repeatMode: settings.repeatMode === 'off' ? 'all' : settings.repeatMode,
      });
      setQueueIds((prev) => {
        const safeIdx = currentIndex >= 0 && currentIndex < prev.length ? currentIndex : 0;
        const head = prev.slice(0, safeIdx + 1);
        const tail = spotifyStyleShuffleIds(
          prev.slice(safeIdx + 1),
          stateRef.current.tracksById,
          stateRef.current.recentIds,
          currentTrack,
          currentTrack,
          sessionPlayedIdsRef.current,
          sessionPlayedTitlesRef.current,
          sessionPlayedArtistsRef.current,
          failedStreamTrackIdsRef.current
        );
        const updated = [...head, ...tail];
        stateRef.current.queueIds = updated;
        stateRef.current.currentIndex = safeIdx;
        return updated;
      });
      showToast('Shuffle ON');
    } else if (!settings.smartShuffleEnabled) {
      if (currentTrack) {
        sessionAnchorTrackRef.current = currentTrack;
      }
      updateSettings({
        shuffleEnabled: true,
        smartShuffleEnabled: true,
        repeatMode: settings.repeatMode === 'off' ? 'all' : settings.repeatMode,
      });
      if (currentTrack) {
        void weaveSmartShuffleForTrack(currentTrack, true);
      }
      showToast('Smart Shuffle ✨ ON');
    } else {
      smartWeaveAbortRef.current?.abort();
      smartSeedKeyRef.current = null;
      sessionAnchorTrackRef.current = null;
      setSmartShuffleLoading(false);
      updateSettings({ shuffleEnabled: false, smartShuffleEnabled: false });

      const activeId = stateRef.current.queueIds[currentIndex];
      const backup = unshuffledQueueRef.current;
      unshuffledQueueRef.current = null;

      if (backup && backup.length > 0) {
        const validBackup = backup.filter((id) => Boolean(stateRef.current.tracksById[id]));
        const restored =
          activeId && !validBackup.includes(activeId) ? [activeId, ...validBackup] : validBackup;
        const nextIdx = activeId ? Math.max(0, restored.indexOf(activeId)) : 0;
        stateRef.current.queueIds = restored;
        stateRef.current.currentIndex = nextIdx;
        setQueueIds(restored);
        setCurrentIndex(nextIdx);
      } else {
        setQueueIds((prev) => {
          const safeIdx = currentIndex >= 0 && currentIndex < prev.length ? currentIndex : 0;
          const head = prev.slice(0, safeIdx + 1);
          const tail = prev
            .slice(safeIdx + 1)
            .filter((id) => !stateRef.current.tracksById[id]?.isSmartPick);
          const updated = [...head, ...tail];
          stateRef.current.queueIds = updated;
          stateRef.current.currentIndex = safeIdx;
          return updated;
        });
      }
      showToast('Shuffle OFF');
    }
  }, [
    currentIndex,
    currentTrack,
    settings.repeatMode,
    settings.shuffleEnabled,
    settings.smartShuffleEnabled,
    showToast,
    updateSettings,
    weaveSmartShuffleForTrack,
  ]);

  const handleAddOnlineTrackToQueue = useCallback(
    (rawTrack: Track) => {
      const track = sanitizeTrack(rawTrack);
      setOnlineTracksMap((prev) => ({ ...prev, [track.id]: track }));
      mergeOnlineIntoStateRef({ [track.id]: track });
      setQueueIds((prev) => {
        const next = [...prev, track.id];
        stateRef.current.queueIds = next;
        return next;
      });
      showToast(`Added "${track.title}" to Up Next`);
    },
    [mergeOnlineIntoStateRef, showToast]
  );

  const handlePlayNextTrack = useCallback(
    (rawTrack: Track) => {
      const track = sanitizeTrack(rawTrack);
      setOnlineTracksMap((prev) => ({ ...prev, [track.id]: track }));
      mergeOnlineIntoStateRef({ [track.id]: track });
      setQueueIds((prev) => {
        const idx = stateRef.current.currentIndex;
        const prefix = idx >= 0 ? prev.slice(0, idx + 1) : [];
        const upcoming = prev.slice(idx + 1).filter((id) => id !== track.id);
        const next = [...prefix, track.id, ...upcoming];
        stateRef.current.queueIds = next;
        return next;
      });
      showToast(`"${track.title}" will play next`);
    },
    [mergeOnlineIntoStateRef, showToast]
  );

  const handlePlayTrack = useCallback(
    (trackId: string, seekTo?: number) => {
      setFlowActive(false);
      playlistModeRef.current = false;
      unshuffledQueueRef.current = null;
      const pickedTrack = stateRef.current.tracksById[trackId] ?? null;
      sessionAnchorTrackRef.current = pickedTrack;
      smartSeedKeyRef.current = null;
      resetCurrentSessionMemory(pickedTrack);

      const shuffleOn = stateRef.current.settings.shuffleEnabled;
      const existingIdx = queueIds.indexOf(trackId);
      if (existingIdx >= 0 && !shuffleOn) {
        void playAtQueueIndex(existingIdx, false, seekTo);
      } else {
        const rawPool =
          queueIds.includes(trackId) && queueIds.length > 1
            ? queueIds.filter((id) => id !== trackId)
            : tracks.filter((t) => t.id !== trackId).map((t) => t.id);
        const pool = shuffleOn
          ? spotifyStyleShuffleIds(
              rawPool,
              stateRef.current.tracksById,
              stateRef.current.recentIds,
              pickedTrack,
              pickedTrack,
              sessionPlayedIdsRef.current,
              sessionPlayedTitlesRef.current,
              sessionPlayedArtistsRef.current,
              failedStreamTrackIdsRef.current
            )
          : rawPool;
        const nextQ = [trackId, ...pool];
        stateRef.current.queueIds = nextQ;
        setQueueIds(nextQ);
        void playAtQueueIndex(0, false, seekTo);
      }
    },
    [playAtQueueIndex, queueIds, resetCurrentSessionMemory, tracks]
  );

  const handlePlayTrackList = useCallback(
    (trackIds: string[], startIndex: number, shuffleAll = false) => {
      if (trackIds.length === 0) return;
      const map = stateRef.current.tracksById;
      const seen = new Set<string>();
      const validIds: string[] = [];
      for (const id of trackIds) {
        if (!seen.has(id) && map[id] && !isJunkCompilationTrack(map[id])) {
          seen.add(id);
          validIds.push(id);
        }
      }
      if (validIds.length === 0) {
        showToast('No playable tracks found in this playlist');
        return;
      }

      setFlowActive(false);
      playlistModeRef.current = true;
      resetCurrentSessionMemory(null);

      const requestedId = trackIds[Math.max(0, Math.min(trackIds.length - 1, startIndex))];
      const resolvedStartIdx = Math.max(0, validIds.indexOf(requestedId));
      const useShuffle = shuffleAll || stateRef.current.settings.shuffleEnabled;

      if (shuffleAll) {
        updateSettings({ shuffleEnabled: true, smartShuffleEnabled: false });
      }

      if (useShuffle && validIds.length >= 2) {
        unshuffledQueueRef.current = [...validIds];
        let ordered: string[];
        if (shuffleAll) {
          ordered = spotifyStyleShuffleIds(
            validIds,
            map,
            stateRef.current.recentIds,
            null,
            null,
            new Set<string>(),
            new Set<string>(),
            new Set<string>(),
            failedStreamTrackIdsRef.current
          );
          const firstTrack = map[ordered[0]] ?? null;
          sessionAnchorTrackRef.current = firstTrack;
          resetCurrentSessionMemory(firstTrack);
        } else {
          const picked = validIds[resolvedStartIdx];
          const anchor = map[picked] ?? null;
          sessionAnchorTrackRef.current = anchor;
          resetCurrentSessionMemory(anchor);
          const rest = spotifyStyleShuffleIds(
            validIds.filter((id) => id !== picked),
            map,
            stateRef.current.recentIds,
            anchor,
            anchor,
            sessionPlayedIdsRef.current,
            sessionPlayedTitlesRef.current,
            sessionPlayedArtistsRef.current,
            failedStreamTrackIdsRef.current
          );
          ordered = [picked, ...rest];
        }
        stateRef.current.queueIds = ordered;
        setQueueIds(ordered);
        void playAtQueueIndex(0, false);
        return;
      }

      const startTrack = map[validIds[resolvedStartIdx]] ?? null;
      sessionAnchorTrackRef.current = startTrack;
      resetCurrentSessionMemory(startTrack);
      unshuffledQueueRef.current = null;
      stateRef.current.queueIds = validIds;
      setQueueIds(validIds);
      void playAtQueueIndex(resolvedStartIdx, false);
    },
    [playAtQueueIndex, resetCurrentSessionMemory, showToast, updateSettings]
  );

  const handleStartFlow = useCallback(() => {
    resetCurrentSessionMemory(null);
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
    setFlowActive(true);
    playlistModeRef.current = false;
    unshuffledQueueRef.current = null;
    sessionAnchorTrackRef.current = null;
    stateRef.current.queueIds = ranked;
    setQueueIds(ranked);
    void playAtQueueIndex(0, false);
    showToast(`Flow Mix started with ${ranked.length} adaptive tracks`);
  }, [buildFlowRanking, navigateTab, playAtQueueIndex, resetCurrentSessionMemory, showToast]);

  const persistOnlineTrackMeta = useCallback((trackId: string) => {
    const t = stateRef.current.tracksById[trackId];
    if (!t || t.isBuiltIn) return;
    const saved = loadSavedOnlineTracks();
    saved[t.id] = sanitizeTrack(t);
    saveSavedOnlineTracks(saved);
  }, []);

  const handleToggleLike = useCallback(
    (trackId: string) => {
      persistOnlineTrackMeta(trackId);
      const currentlyLiked = stateRef.current.favoriteIds.includes(trackId);
      if (!currentlyLiked) {
        recordPlaybackEvent(stateRef.current.telemetryUserId, trackId, 'like');
      }
      setFavoriteIds((prev) => {
        const exists = prev.includes(trackId);
        const next = exists ? prev.filter((id) => id !== trackId) : [...prev, trackId];
        stateRef.current.favoriteIds = next;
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
        stateRef.current.bannedIds = next;
        saveBanned(next);
        return next;
      });
      setFlowStats((prev) => {
        const st = prev[trackId] ?? { plays: 0, skips: 0, lastPlayedAt: 0, totalSecondsListened: 0 };
        const next = { ...prev, [trackId]: { ...st, skips: st.skips + 3 } };
        stateRef.current.flowStats = next;
        saveFlowStats(next);
        return next;
      });

      const isCurrent = currentTrack?.id === trackId;
      setQueueIds((prev) => {
        const next = prev.filter((id, i) => id !== trackId || i === currentIndex);
        stateRef.current.queueIds = next;
        return next;
      });
      showToast('Track banned & down-ranked in Flow');
      if (isCurrent) {
        advanceNext(false, true);
      }
    },
    [advanceNext, currentIndex, currentTrack?.id, showToast]
  );

  const handleUnbanAll = useCallback(() => {
    stateRef.current.bannedIds = [];
    setBannedIds([]);
    saveBanned([]);
    showToast('Cleared all banned tracks');
  }, [showToast]);

  const handleAddToQueue = useCallback(
    (trackId: string) => {
      setQueueIds((prev) => {
        const next = [...prev, trackId];
        stateRef.current.queueIds = next;
        return next;
      });
      const t = tracksById[trackId];
      if (t) showToast(`Added "${t.title}" to Up Next`);
    },
    [showToast, tracksById]
  );

  const handleReorderQueue = useCallback(
    (fromIdx: number, toIdx: number) => {
      setQueueIds((prev) => {
        if (fromIdx < 0 || toIdx < 0 || fromIdx >= prev.length || toIdx >= prev.length) return prev;
        const copy = [...prev];
        const [moved] = copy.splice(fromIdx, 1);
        copy.splice(toIdx, 0, moved);
        stateRef.current.queueIds = copy;
        return copy;
      });
      if (fromIdx === currentIndex) setCurrentIndex(toIdx);
      else if (fromIdx < currentIndex && toIdx >= currentIndex) setCurrentIndex((i) => i - 1);
      else if (fromIdx > currentIndex && toIdx <= currentIndex) setCurrentIndex((i) => i + 1);
    },
    [currentIndex]
  );

  const handleRemoveQueueIndex = useCallback(
    (idx: number) => {
      if (idx === currentIndex) return;
      setQueueIds((prev) => {
        const next = prev.filter((_, i) => i !== idx);
        stateRef.current.queueIds = next;
        return next;
      });
      if (idx < currentIndex) setCurrentIndex((i) => i - 1);
    },
    [currentIndex]
  );

  const handleClearUpcoming = useCallback(() => {
    setQueueIds((prev) => {
      const next = currentIndex >= 0 ? prev.slice(0, currentIndex + 1) : [];
      stateRef.current.queueIds = next;
      return next;
    });
  }, [currentIndex]);

  const handleShuffleUpcoming = useCallback(() => {
    setQueueIds((prev) => {
      if (currentIndex < 0 || currentIndex >= prev.length - 1) return prev;
      const head = prev.slice(0, currentIndex + 1);
      const anchor =
        sessionAnchorTrackRef.current ?? stateRef.current.tracksById[prev[currentIndex]] ?? null;
      const tail = spotifyStyleShuffleIds(
        prev.slice(currentIndex + 1),
        stateRef.current.tracksById,
        stateRef.current.recentIds,
        anchor,
        currentTrack,
        sessionPlayedIdsRef.current,
        sessionPlayedTitlesRef.current,
        sessionPlayedArtistsRef.current,
        failedStreamTrackIdsRef.current
      );
      const updated = [...head, ...tail];
      stateRef.current.queueIds = updated;
      return updated;
    });
  }, [currentIndex, currentTrack]);

  const handleSaveQueueAsPlaylist = useCallback(
    (name: string) => {
      const start = Math.max(0, currentIndex);
      const trackIds = Array.from(new Set(queueIds.slice(start))).filter((id) =>
        Boolean(tracksById[id])
      );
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
        const track = tracksById[id];
        if (track && !track.isBuiltIn) savedTracks[id] = sanitizeTrack(track);
      }
      saveSavedOnlineTracks(savedTracks);
      setPlaylists((prev) => {
        const next = [...prev, playlist];
        void saveAllPlaylists(next).catch(() => showToast('Could not save this playlist'));
        return next;
      });
      showToast(`Saved ${trackIds.length} tracks as "${playlist.name}"`);
    },
    [currentIndex, queueIds, showToast, tracksById]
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

        if (audioFiles.length === 0 && lrcMap.size > 0) {
          let matched = 0;
          setTracks((prev) =>
            prev.map((t) => {
              const key = t.title.toLowerCase();
              const raw = lrcMap.get(key) ?? Array.from(lrcMap.values())[0];
              if (raw && (lrcMap.has(key) || t.id === currentTrack?.id)) {
                matched++;
                void updateStoredTrackMeta(t.id, { rawLrc: raw }).catch(() => {});
                return { ...t, rawLrc: raw, lyrics: parseLrc(raw) };
              }
              return t;
            })
          );
          showToast(
            matched > 0 ? `Loaded .LRC lyrics onto ${matched} track(s)` : 'No matching track for .LRC'
          );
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
          const track: Track = sanitizeTrack({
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
          });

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
          setQueueIds((prev) => {
            const next = [...prev, ...newTracks.map((t) => t.id)];
            stateRef.current.queueIds = next;
            return next;
          });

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
      setTracks((prev) => {
        const doomed = prev.find((t) => t.id === trackId);
        if (doomed?.audioUrl?.startsWith('blob:') && doomed.id !== currentTrack?.id) {
          try {
            URL.revokeObjectURL(doomed.audioUrl);
          } catch {}
        }
        return prev.filter((t) => t.id !== trackId);
      });
      setQueueIds((prev) => {
        const next = prev.filter((id) => id !== trackId);
        stateRef.current.queueIds = next;
        return next;
      });
      void deleteStoredTrack(trackId).catch(() => {});
      showToast('Removed track from IndexedDB');
    },
    [currentTrack?.id, showToast]
  );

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
    (playlistId: string, rawTrack: Track) => {
      const track = sanitizeTrack(rawTrack);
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
    (name: string, rawTrack: Track) => {
      const track = sanitizeTrack(rawTrack);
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
                  ? {
                      ...a,
                      id: resolved.id || a.id,
                      imageUrl: resolved.imageUrl,
                      token: resolved.token || a.token,
                    }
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
            const artistLower = artistName.trim().toLowerCase();
            const artistSeed =
              tracksList.find((t) => t.artist.toLowerCase().includes(artistLower)) ?? tracksList[0];
            handleShuffleOnlineTracks(tracksList, artistSeed);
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

  const recordSearchHistory = useCallback((rawTrack: Track) => {
    if (isJunkCompilationTrack(rawTrack)) return;
    const track = sanitizeTrack(rawTrack);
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
  }, [
    bannedIds,
    favoriteIds,
    flowStats,
    folders,
    playlists,
    recentIds,
    searchHistory,
    settings,
    showToast,
  ]);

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
        if (
          backup.schemaVersion !== undefined &&
          backup.schemaVersion !== 1 &&
          backup.schemaVersion !== 2
        ) {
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
        const message =
          error instanceof Error ? error.message : 'Check the file and available storage.';
        showToast(`Could not restore backup: ${message}`);
      }
    },
    [showToast, updateSettings]
  );

  const handleShareTrack = useCallback(
    async (rawTrack: Track) => {
      const track = sanitizeTrack(rawTrack);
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
      } catch {}
      showToast(shareText);
    },
    [showToast]
  );

  const handleDownloadSong = useCallback(
    async (rawTrack: Track) => {
      const track = sanitizeTrack(rawTrack);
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
    async (rawTrack: Track) => {
      const track = sanitizeTrack(rawTrack);
      if (savingOfflineIds[track.id]) return;
      setSavingOfflineIds((prev) => ({ ...prev, [track.id]: true }));
      showToast(`Saving "${track.title}" offline in app...`);
      try {
        const res = await saveTrackOfflineInApp(track);
        if (res.ok && res.track) {
          const saved = sanitizeTrack(res.track);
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
      setTracks((prev) => {
        const doomed = prev.find((t) => t.id === trackId);
        if (doomed?.audioUrl?.startsWith('blob:') && doomed.id !== currentTrack?.id) {
          try {
            URL.revokeObjectURL(doomed.audioUrl);
          } catch {}
        }
        return prev.filter((t) => t.id !== trackId);
      });
      void deleteStoredTrack(trackId).catch(() => {});
      if (!onlineTracksMap[trackId]) {
        setQueueIds((prev) => {
          const next = prev.filter((id) => id !== trackId);
          stateRef.current.queueIds = next;
          return next;
        });
      } else {
        const onlineVersion = sanitizeTrack({ ...onlineTracksMap[trackId], cachedOffline: false });
        setOnlineTracksMap((prev) => ({ ...prev, [trackId]: onlineVersion }));
        stateRef.current.tracksById = {
          ...stateRef.current.tracksById,
          [trackId]: onlineVersion,
        };
      }
      showToast('Removed offline copy from app storage');
    },
    [currentTrack?.id, onlineTracksMap, showToast]
  );

  const handleSaveListOffline = useCallback(
    async (trackList: Track[], label: string) => {
      if (batchOfflineBusy) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        showToast('Connect to internet to save songs offline');
        return;
      }
      const candidates = trackList
        .map(sanitizeTrack)
        .filter((t) => !t.cachedOffline && !t.id.startsWith('local-') && !t.isBuiltIn);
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
              const saved = sanitizeTrack(res.track);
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
          } catch {}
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
      setTracks((prev) => {
        for (const t of prev) {
          if (removedSet.has(t.id) && t.audioUrl?.startsWith('blob:') && t.id !== currentTrack?.id) {
            try {
              URL.revokeObjectURL(t.audioUrl);
            } catch {}
          }
        }
        return prev.filter((t) => !removedSet.has(t.id));
      });
      setOnlineTracksMap((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const id of removedIds) {
          if (next[id]?.cachedOffline) {
            next[id] = sanitizeTrack({ ...next[id], cachedOffline: false });
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      showToast(
        removedIds.length > 0
          ? `Cleared ${removedIds.length} offline cached track${removedIds.length === 1 ? '' : 's'}`
          : 'Offline cache is already empty'
      );
    } catch {
      showToast('Could not clear offline cache');
    }
  }, [currentTrack?.id, showToast]);

  const handleDownloadUpcoming = useCallback(async () => {
    setDownloadManagerOpen(true);
    if (downloadBatchBusyRef.current) return;

    const ids = Array.from(new Set(queueIds.slice(Math.max(0, currentIndex + 1))));
    const batch = ids
      .map((id) => tracksById[id])
      .filter((track): track is Track => Boolean(track));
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
          const message =
            error instanceof Error ? error.message : 'Download could not be started';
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
    } catch {}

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
      } catch {}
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

  const loadLyricsForTrack = useCallback(async (track: Track, force = false) => {
    if (track.isBuiltIn) return;
    if (!force && (track.lyrics.length > 0 || lyricsFetchedForRef.current.has(track.id))) return;
    lyricsFetchedForRef.current.add(track.id);
    setLyricsLoading(true);
    try {
      const resolved = await fetchRealLyricsForTrack(track, force);
      if (resolved && resolved.lyrics.length > 0) {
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
      setLyricsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!currentTrack || currentTrack.isBuiltIn || currentTrack.lyrics.length > 0) return;
    const timer = window.setTimeout(() => {
      void loadLyricsForTrack(currentTrack, false);
    }, 800);
    return () => window.clearTimeout(timer);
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
    setProfileEditorMode('create');
    setProfileEditingProfile(null);
    setProfileActionError('');
    setProfileModalOpen(true);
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

  const handleSwitchLocalProfile = useCallback(
    (profile: UserProfile) => {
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
    [applyLocalProfileSettings]
  );

  const handleDeleteLocalProfile = useCallback(
    (profile: UserProfile) => {
      if (!window.confirm(`Delete the local profile "${profile.name}" from this device?`)) return;
      try {
        const remainingProfiles = deleteProfileFromRegistry(profile);
        setSavedProfiles(remainingProfiles);
        setProfileActionError('');
        if (!isSameLocalProfile(profile, userProfile)) return;

        if (remainingProfiles.length > 0) {
          handleSwitchLocalProfile(remainingProfiles[0]);
          return;
        }

        localStorage.removeItem(ACTIVE_PROFILE_STORAGE_KEY);
        setUserProfile(DEFAULT_LOCAL_PROFILE);
        setProfileSetupRequired(true);
        setProfileEditorMode('create');
        setProfileEditingProfile(null);
        setProfileModalOpen(true);
        setAccountMenuOpen(false);
      } catch {
        setProfileActionError('Could not delete this profile. Check device storage and try again.');
      }
    },
    [handleSwitchLocalProfile, userProfile]
  );

  const handleSaveUserProfile = useCallback(
    (profile: UserProfile) => {
      const shouldActivate =
        profileEditorMode === 'create' ||
        (profileEditingProfile !== null && isSameLocalProfile(profileEditingProfile, userProfile));
      let actionError = '';
      setSavedProfiles(loadSavedProfiles());
      if (shouldActivate) {
        try {
          localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, JSON.stringify(profile));
          setUserProfile(profile);
          applyLocalProfileSettings(profile);
        } catch {
          actionError = 'Could not activate this profile. Check device storage and try again.';
        }
      }
      setProfileSetupRequired(false);
      setProfileModalOpen(false);
      setProfileEditingProfile(null);
      setProfileActionError(actionError);
      showToast(`Welcome to SRN, ${profile.name}!`);
    },
    [applyLocalProfileSettings, profileEditorMode, profileEditingProfile, showToast, userProfile]
  );

  const handleNextTrack = useCallback(() => {
    advanceNext(stateRef.current.settings.automixEnabled, true);
  }, [advanceNext]);

  const handleSeekTrack = useCallback(
    (t: number) => {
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
      } else if (
        'mediaSession' in navigator &&
        typeof navigator.mediaSession.setPositionState === 'function'
      ) {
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
    },
    [persistCurrentPlaybackState]
  );

  const handleExpandNowPlaying = useCallback(() => setNowPlayingOpen(true), []);
  const handleCloseNowPlaying = useCallback(() => setNowPlayingOpen(false), []);
  const handleToggleQueueDrawer = useCallback(() => setQueueDrawerOpen((v) => !v), []);
  const handleOpenDspDrawer = useCallback(() => setDspDrawerOpen(true), []);
  const handleOpenTelemetryModal = useCallback(() => setTelemetryOpen(true), []);
  const handleOpenSleepModal = useCallback(() => setSleepModalOpen(true), []);
  const handlePlayAtIndex = useCallback(
    (idx: number) => {
      void playAtQueueIndex(idx, false);
    },
    [playAtQueueIndex]
  );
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
    const {
      queueIds: q,
      currentIndex: idx,
      tracksById: map,
      currentTime: resumeSec,
    } = stateRef.current;
    const active = idx >= 0 ? map[q[idx]] : undefined;
    if (!active) {
      if (q.length > 0) await playAtQueueIndex(0);
      return;
    }
    if (usingHiddenYtRef.current && active.ytVideoId && !active.audioUrl) {
      hiddenYtRef.current?.play();
      setIsPlaying(true);
      return;
    }
    if (!dspPipeline.hasActiveSource()) {
      const seekAt = resumeSec > 0.5 ? resumeSec : undefined;
      await playAtQueueIndex(idx >= 0 ? idx : 0, false, seekAt);
    } else {
      await dspPipeline.play();
      setIsPlaying(true);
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
      const pos = dspPipeline.hasActiveSource()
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
      } catch {}
    };

    const rawCover = currentTrack.coverUrl;
    if (rawCover && rawCover.startsWith('data:image/svg+xml')) {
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
  }, [
    currentTrack?.id,
    currentTrack?.title,
    currentTrack?.artist,
    currentTrack?.album,
    currentTrack?.coverUrl,
    duration,
    isPlaying,
    settings.playbackRate,
  ]);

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
    if (
      !('mediaSession' in navigator) ||
      typeof navigator.mediaSession.setPositionState !== 'function'
    ) {
      return;
    }
    const dur = duration > 0 ? duration : currentTrack?.duration ?? 0;
    if (!currentTrack || dur <= 0 || !Number.isFinite(dur)) return;
    try {
      const pos = Math.max(0, Math.min(dur, dspPipeline.getCurrentTime()));
      navigator.mediaSession.setPositionState({
        duration: dur,
        playbackRate: settings.playbackRate || 1,
        position: Number.isFinite(pos) ? pos : 0,
      });
    } catch {}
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
      } catch {}
    }
  }, [advanceNext, handleExplicitPause, handleExplicitPlay, handlePrev, handleSeekTrack]);

  const isLight = settings.theme === 'light';
  const shellBg = isLight ? 'text-zinc-900' : 'text-white';
  const sidebarBg = isLight
    ? 'bg-white/85 border-black/10'
    : settings.theme === 'oled'
    ? 'bg-black/95 border-white/10'
    : 'bg-zinc-950/75 border-white/10';

  const navItems: {
    id: NavTab;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'home', label: 'Home', shortLabel: 'Home', icon: Home },
    { id: 'search', label: 'Search', shortLabel: 'Search', icon: Search },
    { id: 'library', label: 'Library', shortLabel: 'Library', icon: Library },
    { id: 'classipod', label: 'Pod', shortLabel: 'Pod', icon: Disc3 },
  ];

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
            favoriteTracks={favoriteIds
              .map((id) => tracksById[id])
              .filter((track): track is Track => Boolean(track))}
            favoriteCount={favoriteIds.length}
            recentTracks={recentIds
              .map((id) => tracksById[id])
              .filter((track): track is Track => Boolean(track))}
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

      <aside
        className={`hidden lg:flex relative z-20 w-64 h-screen sticky top-0 border-r backdrop-blur-md flex-col justify-between p-4 shrink-0 ${sidebarBg}`}
      >
        <div className="space-y-5">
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
                <div className="text-base font-black tracking-tight group-hover:text-[var(--ink-primary)] transition-colors">
                  SRN
                </div>
                <div className="text-[10px] uppercase tracking-widest opacity-55 flex items-center gap-1.5">
                  <span>{userProfile ? userProfile.name : 'Pro Stream'}</span>
                </div>
              </div>
            </button>
          </div>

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

      <header
        className={`lg:hidden sticky top-0 z-30 backdrop-blur-md srn-gpu px-4 pt-[max(0.65rem,env(safe-area-inset-top))] pb-2 ${
          isLight
            ? 'bg-white/95'
            : settings.theme === 'oled'
            ? 'bg-black/95'
            : 'bg-zinc-950/90'
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <SrnLogo size={22} animated playing={isPlaying} className="shrink-0" />
            <h1 className="text-[18px] sm:text-[21px] leading-tight font-black tracking-tight truncate">
              {activeTab === 'home'
                ? userProfile.name && userProfile.name !== 'Listener'
                  ? `${getTimeGreeting()}, ${userProfile.name}`
                  : getTimeGreeting()
                : navItems.find((n) => n.id === activeTab)?.label ?? 'Home'}
            </h1>
          </div>

          <button
            onClick={() => {
              setAccountMenuView('main');
              setAccountMenuOpen((v) => !v);
            }}
            className="w-8 h-8 rounded-full bg-white/[0.09] border border-white/10 font-black text-xs flex items-center justify-center shrink-0 active:scale-95 transition relative overflow-hidden"
            title="Account & Settings"
            aria-label="Account and Settings"
          >
            {userProfile.avatarUrl ? (
              <img
                src={userProfile.avatarUrl}
                alt={userProfile.name}
                className="w-full h-full object-cover"
              />
            ) : userProfile.name !== 'Listener' ? (
              <span>{userProfile.name[0]?.toUpperCase()}</span>
            ) : (
              <User className="w-3.5 h-3.5 text-white/85" />
            )}
          </button>
        </div>
      </header>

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
                      <img
                        src={userProfile.avatarUrl}
                        alt={userProfile.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      userProfile.name[0]?.toUpperCase() || 'S'
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-extrabold">{userProfile.name}</span>
                    <span className="block truncate text-[11px] text-white/60">
                      {(userProfile.followers ?? []).length} followers · {followedArtists.length} following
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
                          active
                            ? 'border-white/25 bg-white/[0.1]'
                            : 'border-white/10 bg-white/[0.035]'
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
                            <span className="block truncate text-xs font-extrabold">{profile.name}</span>
                            <span className="block truncate text-[9px] text-white/50">
                              {active ? 'Active profile' : profile.handle || 'Local profile'}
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
                      setSettingsOpen(true);
                    }}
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
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--ink-primary)]">
                        SING
                      </span>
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
                        {sleepAfterTrack
                          ? '1 Track'
                          : `${Math.floor((sleepRemainingSec ?? 0) / 60)}m`}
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
                      updateSettings({ audioQuality: 'studio' });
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
                      updateSettings({ audioQuality: 'high' });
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

      <main className="relative z-10 flex-1 min-w-0 px-3.5 sm:px-8 pt-4 lg:pt-6 pb-40 lg:pb-28">
        <div key={activeTab} className="max-w-6xl mx-auto space-y-6 srn-tab-enter">
          {activeTab === 'home' && (
            <HomeView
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
              favoriteArtists={settings.favoriteArtists}
              followedArtists={followedArtists}
              onToggleFollowArtist={handleToggleFollowArtist}
            />
          )}

          {activeTab === 'ytmusic' && (
            <Suspense
              fallback={
                <div className="py-16 text-center text-xs text-white/50">Loading Explore...</div>
              }
            >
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
            <Suspense
              fallback={
                <div className="py-16 text-center text-xs text-white/50">Loading Search...</div>
              }
            >
              <SearchView
                tracks={tracks}
                tracksById={tracksById}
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
                onBackToHome={() => navigateTab('home')}
              />
            </Suspense>
          )}

          {activeTab === 'library' && (
            <Suspense
              fallback={
                <div className="py-16 text-center text-xs text-white/50">Loading Library...</div>
              }
            >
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
            <Suspense
              fallback={
                <div className="py-16 text-center text-xs text-white/50">Loading ClassiPod...</div>
              }
            >
              <ClassipodView
                tracks={tracks}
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
      />

      <div className="lg:hidden fixed bottom-0 left-3 right-3 z-30 pb-[max(0.6rem,env(safe-area-inset-bottom))] srn-gpu">
        <nav
          className="grid h-[52px] w-full grid-cols-4 items-center gap-0.5 rounded-full border border-white/10 bg-gradient-to-b from-zinc-800/95 to-zinc-950/95 px-1.5 shadow-2xl backdrop-blur-xl"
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
                className={`h-[44px] min-w-0 rounded-full flex flex-col items-center justify-center gap-0.5 text-[9px] font-semibold transition active:scale-95 ${
                  active ? 'text-white' : 'text-white/55 hover:text-white/90'
                }`}
              >
                <Icon className={`h-[15px] w-[15px] ${active ? 'stroke-[2.2]' : 'stroke-[1.7]'}`} />
                <span className="max-w-full truncate">{item.shortLabel}</span>
              </button>
            );
          })}
        </nav>
      </div>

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
          onToggleAutoplaySimilar={() =>
            updateSettings({ autoplaySimilar: !settings.autoplaySimilar })
          }
          onNotify={showToast}
          lyricsLoading={lyricsLoading}
          onRetryFetchLyrics={handleRetryFetchLyrics}
        />
      </Suspense>

      {profileModalOpen && (
        <Suspense fallback={null}>
          <WelcomeLoginPage
            key={`${profileEditorMode}:${
              profileEditingProfile?.id ?? profileEditingProfile?.name ?? 'new'
            }`}
            initialProfile={profileEditingProfile}
            initialName={profileEditingProfile?.name ?? ''}
            initialAccent={profileEditingProfile?.accentColor ?? settings.manualInk.accent}
            initialGlassStyle={profileEditingProfile?.glassStyle ?? settings.glassStyle}
            initialAudioQuality={profileEditingProfile?.audioQuality ?? settings.audioQuality}
            initialDataMode={profileEditingProfile?.dataNetworkMode ?? settings.dataNetworkMode}
            initialInkMode={profileEditingProfile?.inkMode ?? settings.inkMode}
            initialFavoriteArtists={
              profileEditingProfile?.favoriteArtists ?? settings.favoriteArtists
            }
            previewTrack={currentTrack}
            profileMode={profileEditorMode}
            required={profileSetupRequired}
            onComplete={handleSaveUserProfile}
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
                onToggleAutoplaySimilar={() =>
                  updateSettings({ autoplaySimilar: !settings.autoplaySimilar })
                }
                onRefreshSmartShuffle={() => {
                  if (currentTrack) void weaveSmartShuffleForTrack(currentTrack, true);
                }}
                onPlayAtIndex={(idx) => void playAtQueueIndex(idx, false)}
                onReorderQueue={handleReorderQueue}
                onRemoveAtIndex={handleRemoveQueueIndex}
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

      <Suspense fallback={null}>
        <SleepTimerModal
          isOpen={sleepModalOpen}
          onClose={() => setSleepModalOpen(false)}
          deadlineMs={sleepDeadlineMs}
          remainingSeconds={sleepRemainingSec}
          afterCurrentTrack={sleepAfterTrack}
          onStartMinutes={(mins) => {
            setSleepAfterTrack(false);
            setSleepDeadlineMs(Date.now() + mins * 60_000);
            showToast(`Sleep timer set for ${mins} minutes`);
          }}
          onStartAfterTrack={() => {
            setSleepDeadlineMs(null);
            setSleepAfterTrack(true);
            showToast('Playback will pause after the current track ends');
          }}
          onCancel={() => {
            setSleepDeadlineMs(null);
            setSleepAfterTrack(false);
            showToast('Sleep timer cancelled');
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <SignalTelemetryModal
          isOpen={telemetryOpen}
          onClose={() => setTelemetryOpen(false)}
          currentTrack={currentTrack}
          automixEnabled={settings.automixEnabled}
          automixDuration={settings.automixDuration}
        />
      </Suspense>

      <HiddenYtAudioEngine
        ref={hiddenYtRef}
        onTimeUpdate={(t, d) => {
          if (!usingHiddenYtRef.current) return;
          stateRef.current.currentTime = t;
          setCurrentTime(t);
          if (d > 0 && Number.isFinite(d)) setDuration(d);
          const nowMsTick = Date.now();
          if (nowMsTick - lastPlaybackSaveRef.current >= 3000) {
            lastPlaybackSaveRef.current = nowMsTick;
            persistCurrentPlaybackState(t);
          }
          if (nowMsTick - lastMediaPosSyncRef.current >= 5000 && d > 0 && Number.isFinite(d)) {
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
                Math.round(Math.max(0, t) * 1000),
                Math.round(d * 1000),
                stateRef.current.settings.playbackRate || 1
              );
            } else if (
              'mediaSession' in navigator &&
              typeof navigator.mediaSession.setPositionState === 'function'
            ) {
              try {
                navigator.mediaSession.setPositionState({
                  duration: d,
                  playbackRate: stateRef.current.settings.playbackRate || 1,
                  position: Math.max(0, Math.min(d, t)),
                });
              } catch {}
            }
          }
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
          const { queueIds: q, currentIndex: idx } = stateRef.current;
          const failedId = idx >= 0 ? q[idx] : undefined;
          if (failedId) {
            failedStreamTrackIdsRef.current.add(failedId);
          }
          if (idx >= 0 && idx + 1 < q.length) {
            void playAtQueueIndex(idx + 1, false, undefined, 1);
          } else {
            setIsPlaying(false);
          }
        }}
      />

      <TrackActionModal
        track={actionModalTrack}
        playlists={playlists}
        isLiked={actionModalTrack ? favoriteIds.includes(actionModalTrack.id) : false}
        isArtistFollowed={
          actionModalTrack
            ? isArtistFollowed(
                followedArtists,
                extractPrimaryArtistName(actionModalTrack.artist)
              )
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
              {toastMessage}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default App;
