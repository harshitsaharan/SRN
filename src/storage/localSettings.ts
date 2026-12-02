import { EQ_PRESETS } from '../audio/dspPipeline';
import { AppSettings, FlowTrackStats, SearchHistoryItem, ShelfId, Track } from '../types/music';

const KEY_SETTINGS = 'auris_settings_v1';
const KEY_FAVORITES = 'auris_favorites_v1';
const KEY_BANNED = 'auris_banned_v1';
const KEY_RECENT = 'auris_recent_v1';
const KEY_FLOW_STATS = 'auris_flow_stats_v1';
const KEY_OFFLINE_BUILTIN = 'auris_offline_builtin_v1';
const KEY_SEARCH_HISTORY = 'auris_search_history_v1';
const KEY_SAVED_ONLINE_TRACKS = 'srn_saved_online_tracks_v1';

export const DEFAULT_SHELF_ORDER: ShelfId[] = ['flow', 'quickPicks', 'recent', 'stats'];

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'oled',
  glassStyle: 'liquid',
  audioQuality: 'studio',
  dataNetworkMode: 'wifi',
  favoriteArtists: [],
  inkMode: 'auto',
  manualInk: {
    accent: '#fa2d48',
    seekbar: '#ffffff',
    lyrics: '#ff7092',
  },
  reducedMotion: false,
  shelfOrder: [...DEFAULT_SHELF_ORDER],
  hiddenShelves: [],
  bilingualLyrics: true,
  lyricOffset: 0,
  automixEnabled: true,
  automixDuration: 4,
  automixStyle: 'filterSweep',
  loudnessNormalization: true,
  eqPreset: 'Flat',
  eqGains: [...EQ_PRESETS.Flat],
  singMode: 'off',
  singMethod: 'bandLimited',
  spatialEnabled: false,
  playbackRate: 1.0,
  preservesPitch: true,
  volume: 0.85,
  muted: false,
  repeatMode: 'all',
  shuffleEnabled: true,
  smartShuffleEnabled: false,
  clickWheelSound: true,
  aiStrictMode: false,
  listenBrainzToken: '',
  flowTuner: {
    mood: 'flow',
    discoveryLevel: 50,
    excludedGenres: [],
  },
};

function safeJsonParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function loadSettings(): AppSettings {
  const parsed = safeJsonParse<Partial<AppSettings>>(localStorage.getItem(KEY_SETTINGS), {});
  return {
    ...DEFAULT_SETTINGS,
    ...parsed,
    manualInk: {
      ...DEFAULT_SETTINGS.manualInk,
      ...(parsed.manualInk ?? {}),
    },
    shelfOrder:
      Array.isArray(parsed.shelfOrder) && parsed.shelfOrder.length === DEFAULT_SHELF_ORDER.length
        ? parsed.shelfOrder
        : [...DEFAULT_SHELF_ORDER],
    hiddenShelves: Array.isArray(parsed.hiddenShelves) ? parsed.hiddenShelves : [],
    favoriteArtists: Array.isArray(parsed.favoriteArtists)
      ? parsed.favoriteArtists.filter((x): x is string => typeof x === 'string')
      : [],
    eqGains:
      Array.isArray(parsed.eqGains) && parsed.eqGains.length === 10
        ? parsed.eqGains
        : [...DEFAULT_SETTINGS.eqGains],
    flowTuner: {
      ...DEFAULT_SETTINGS.flowTuner,
      ...(parsed.flowTuner ?? {}),
      excludedGenres: Array.isArray(parsed.flowTuner?.excludedGenres)
        ? parsed.flowTuner.excludedGenres
        : [],
    },
  };
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(KEY_SETTINGS, JSON.stringify(settings));
}

export function loadIdList(key: string): string[] {
  const parsed = safeJsonParse<unknown>(localStorage.getItem(key), []);
  return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
}

export const loadFavorites = () => loadIdList(KEY_FAVORITES);
export const saveFavorites = (ids: string[]) => localStorage.setItem(KEY_FAVORITES, JSON.stringify(ids));

export const loadBanned = () => loadIdList(KEY_BANNED);
export const saveBanned = (ids: string[]) => localStorage.setItem(KEY_BANNED, JSON.stringify(ids));

export const loadRecent = () => loadIdList(KEY_RECENT);
export const saveRecent = (ids: string[]) => localStorage.setItem(KEY_RECENT, JSON.stringify(ids.slice(0, 30)));

export const loadOfflineBuiltinOverrides = (): Record<string, boolean> =>
  safeJsonParse<Record<string, boolean>>(localStorage.getItem(KEY_OFFLINE_BUILTIN), {});

export const saveOfflineBuiltinOverrides = (map: Record<string, boolean>) =>
  localStorage.setItem(KEY_OFFLINE_BUILTIN, JSON.stringify(map));

export function loadFlowStats(): Record<string, FlowTrackStats> {
  return safeJsonParse<Record<string, FlowTrackStats>>(localStorage.getItem(KEY_FLOW_STATS), {});
}

export function saveFlowStats(stats: Record<string, FlowTrackStats>): void {
  localStorage.setItem(KEY_FLOW_STATS, JSON.stringify(stats));
}

export function loadSearchHistory(): SearchHistoryItem[] {
  const parsed = safeJsonParse<unknown>(localStorage.getItem(KEY_SEARCH_HISTORY), []);
  return Array.isArray(parsed) ? (parsed as SearchHistoryItem[]).slice(0, 20) : [];
}

export function saveSearchHistory(items: SearchHistoryItem[]): void {
  localStorage.setItem(KEY_SEARCH_HISTORY, JSON.stringify(items.slice(0, 20)));
}

export function loadSavedOnlineTracks(): Record<string, Track> {
  const parsed = safeJsonParse<Record<string, Track>>(localStorage.getItem(KEY_SAVED_ONLINE_TRACKS), {});
  return parsed && typeof parsed === 'object' ? parsed : {};
}

export function saveSavedOnlineTracks(map: Record<string, Track>): void {
  try {
    const entries = Object.entries(map).slice(-200);
    localStorage.setItem(KEY_SAVED_ONLINE_TRACKS, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota errors
  }
}
