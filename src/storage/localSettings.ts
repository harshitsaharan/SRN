import { EQ_PRESETS } from '../audio/dspPipeline';
import { AppSettings, FlowTrackStats, SearchHistoryItem, ShelfId, Track } from '../types/music';
import {
  createEmptyTasteModel,
  type UserTasteModel,
} from '../services/userTasteProfile';

const KEY_SETTINGS = 'srn_settings_v1';
const KEY_FAVORITES = 'srn_favorites_v1';
const KEY_BANNED = 'srn_banned_v1';
const KEY_RECENT = 'srn_recent_v1';
const KEY_FLOW_STATS = 'srn_flow_stats_v1';
const KEY_SEARCH_HISTORY = 'srn_search_history_v1';
const KEY_SAVED_ONLINE_TRACKS = 'srn_saved_online_tracks_v1';
const KEY_PLAYBACK_STATE = 'srn_playback_state_v1';
const KEY_SMART_SHUFFLE_MIGRATED = 'srn_smart_shuffle_default_v2';
const KEY_TASTE_MODEL = 'srn_taste_model_v1';

const LEGACY_KEYS: Record<string, string> = {
  [KEY_SETTINGS]: 'auris_settings_v1',
  [KEY_FAVORITES]: 'auris_favorites_v1',
  [KEY_BANNED]: 'auris_banned_v1',
  [KEY_RECENT]: 'auris_recent_v1',
  [KEY_FLOW_STATS]: 'auris_flow_stats_v1',
  [KEY_SEARCH_HISTORY]: 'auris_search_history_v1',
};

function readStorageItem(key: string): string | null {
  try {
    const val = localStorage.getItem(key);
    if (val !== null) return val;
    const legacyKey = LEGACY_KEYS[key];
    if (legacyKey) {
      const legacyVal = localStorage.getItem(legacyKey);
      if (legacyVal !== null) {
        localStorage.setItem(key, legacyVal);
        return legacyVal;
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

export interface PersistedPlaybackState {
  queueIds: string[];
  queueTracks: Record<string, Track>;
  currentIndex: number;
  currentTrackId: string | null;
  currentTime: number;
  flowActive: boolean;
  playlistMode: boolean;
  savedAt: number;
}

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
  volume: 0.92,
  muted: false,
  repeatMode: 'off',
  shuffleEnabled: true,
  smartShuffleEnabled: true,
  autoplaySimilar: true,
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
  const parsed = safeJsonParse<Partial<AppSettings>>(readStorageItem(KEY_SETTINGS), {});
  let migratedSmartShuffle = parsed.smartShuffleEnabled;
  try {
    if (localStorage.getItem(KEY_SMART_SHUFFLE_MIGRATED) !== '1') {
      localStorage.setItem(KEY_SMART_SHUFFLE_MIGRATED, '1');
      if (parsed.shuffleEnabled !== false) {
        migratedSmartShuffle = true;
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return {
    ...DEFAULT_SETTINGS,
    ...parsed,
    smartShuffleEnabled: migratedSmartShuffle ?? DEFAULT_SETTINGS.smartShuffleEnabled,
    autoplaySimilar:
      typeof parsed.autoplaySimilar === 'boolean'
        ? parsed.autoplaySimilar
        : DEFAULT_SETTINGS.autoplaySimilar,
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
  const parsed = safeJsonParse<unknown>(readStorageItem(key), []);
  return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
}

export const loadFavorites = () => loadIdList(KEY_FAVORITES);
export const saveFavorites = (ids: string[]) => localStorage.setItem(KEY_FAVORITES, JSON.stringify(ids));

export const loadBanned = () => loadIdList(KEY_BANNED);
export const saveBanned = (ids: string[]) => localStorage.setItem(KEY_BANNED, JSON.stringify(ids));

export const loadRecent = () => loadIdList(KEY_RECENT);
export const saveRecent = (ids: string[]) => localStorage.setItem(KEY_RECENT, JSON.stringify(ids.slice(0, 30)));

export function loadFlowStats(): Record<string, FlowTrackStats> {
  return safeJsonParse<Record<string, FlowTrackStats>>(readStorageItem(KEY_FLOW_STATS), {});
}

export function saveFlowStats(stats: Record<string, FlowTrackStats>): void {
  localStorage.setItem(KEY_FLOW_STATS, JSON.stringify(stats));
}

export function loadSearchHistory(): SearchHistoryItem[] {
  const parsed = safeJsonParse<unknown>(readStorageItem(KEY_SEARCH_HISTORY), []);
  return Array.isArray(parsed) ? (parsed as SearchHistoryItem[]).slice(0, 20) : [];
}

export function saveSearchHistory(items: SearchHistoryItem[]): void {
  localStorage.setItem(KEY_SEARCH_HISTORY, JSON.stringify(items.slice(0, 20)));
}

export function loadSavedOnlineTracks(): Record<string, Track> {
  const parsed = safeJsonParse<Record<string, Track>>(readStorageItem(KEY_SAVED_ONLINE_TRACKS), {});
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

export function loadPlaybackState(): PersistedPlaybackState | null {
  const parsed = safeJsonParse<Partial<PersistedPlaybackState> | null>(
    readStorageItem(KEY_PLAYBACK_STATE),
    null
  );
  if (!parsed || !Array.isArray(parsed.queueIds) || parsed.queueIds.length === 0) {
    return null;
  }
  return {
    queueIds: parsed.queueIds.filter((x): x is string => typeof x === 'string'),
    queueTracks: parsed.queueTracks && typeof parsed.queueTracks === 'object' ? parsed.queueTracks : {},
    currentIndex: typeof parsed.currentIndex === 'number' ? parsed.currentIndex : 0,
    currentTrackId: typeof parsed.currentTrackId === 'string' ? parsed.currentTrackId : null,
    currentTime: typeof parsed.currentTime === 'number' && Number.isFinite(parsed.currentTime)
      ? Math.max(0, parsed.currentTime)
      : 0,
    flowActive: Boolean(parsed.flowActive),
    playlistMode: Boolean(parsed.playlistMode),
    savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
  };
}

export function savePlaybackState(state: PersistedPlaybackState): void {
  try {
    localStorage.setItem(KEY_PLAYBACK_STATE, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadTasteModel(): UserTasteModel {
  const parsed = safeJsonParse<Partial<UserTasteModel> | null>(
    readStorageItem(KEY_TASTE_MODEL),
    null
  );
  if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) {
    return createEmptyTasteModel();
  }
  return {
    version: 1,
    artists: parsed.artists && typeof parsed.artists === 'object' ? parsed.artists : {},
    genres: parsed.genres && typeof parsed.genres === 'object' ? parsed.genres : {},
    subgenres: parsed.subgenres && typeof parsed.subgenres === 'object' ? parsed.subgenres : {},
    moods: parsed.moods && typeof parsed.moods === 'object' ? parsed.moods : {},
    eras: parsed.eras && typeof parsed.eras === 'object' ? parsed.eras : {},
    tracks: parsed.tracks && typeof parsed.tracks === 'object' ? parsed.tracks : {},
    updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
  };
}

export function saveTasteModel(model: UserTasteModel): void {
  try {
    localStorage.setItem(KEY_TASTE_MODEL, JSON.stringify(model));
  } catch {
    // Ignore storage quota errors
  }
}
