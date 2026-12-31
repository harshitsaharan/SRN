export interface LyricLine {
  time: number; // seconds
  text: string;
  translation?: string;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  duration: number; // seconds
  bitrateKbps: number;
  sampleRate: number;
  channels: number;
  fileSizeBytes: number;
  format: string; // e.g., 'WAV 16-bit PCM', 'MP3', 'FLAC', 'OGG', 'M4A'
  coverUrl: string; // data URL or blob URL
  audioUrl: string; // blob URL
  rawLrc?: string;
  lyrics: LyricLine[];
  isBuiltIn: boolean;
  folderName?: string;
  cachedOffline: boolean;
  addedAt: number;
  ytVideoId?: string;
  /** Short (about 30 s) preview clip, used only to measure energy and tempo of songs not yet heard. */
  previewUrl?: string;
  sourceTier?: 'lossless' | 'ytmusic' | 'local';
  sourceLabel?: string;
  isSmartPick?: boolean;
  smartSeedTitle?: string;
  /** Position of this track in the source-ordered candidate list (0 = best source match). */
  radioRank?: number;
  /** Picked by the YouTube Music radio mix for the playing song. */
  fromRadio?: boolean;
  /** True when the entry is a music-video cut rather than a catalogue audio track. */
  isVideo?: boolean;
  /** Short reason shown in the queue: why this song was picked. */
  smartReason?: string;
  artistId?: string;
  /** Provider-qualified official artist IDs (e.g. "saavn:3032508", "apple:12345") for strict artist-ID matching. */
  officialArtistIds?: string[];
  albumId?: string;
  genres?: string[];
  moodTags?: string[];
  energy?: number;
  tempo?: number;
  releaseYear?: number;
  playCount?: number;
  language?: string;
}

export type PlayOnlineMode = 'search' | 'artist' | 'collection' | 'radio';

export type PlaybackEventType = 'play_start' | 'play_completed' | 'skip_early' | 'like';

export interface PlaybackEvent {
  id: string;
  user_id: string;
  track_id: string;
  event_type: PlaybackEventType;
  created_at: number;
}

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface CustomFolder {
  id: string;
  name: string;
  trackIds: string[];
  isAutoImported: boolean;
  createdAt: number;
}

export type EqPresetName = 'Flat' | 'Bass Boost' | 'Vocal Clarity' | 'Treble' | 'Club' | 'Custom';

export interface EqBand {
  frequency: number;
  label: string;
  gain: number; // -12 to +12 dB
}

export type SingMode = 'off' | 'soft' | 'instrumental';

export type SingMethod = 'bandLimited' | 'original';

export type AutomixStyle = 'equalPower' | 'filterSweep' | 'bassSwap';

export type FlowMood = 'flow' | 'chill' | 'energy' | 'focus' | 'discovery';

export interface FlowTunerConfig {
  mood: FlowMood;
  discoveryLevel: number; // 0 (familiar) to 100 (discovery)
  excludedGenres: string[];
}

export interface SearchHistoryItem {
  id: string;
  title: string;
  subtitle: string;
  coverUrl: string;
  timestamp: number;
  track?: Track;
}

export type RepeatMode = 'off' | 'all' | 'one';

export type ThemeMode = 'dark' | 'light' | 'oled';

export type GlassStyle = 'liquid' | 'frosted';

export type AudioQualityTier = 'studio' | 'high' | 'saver';

export type DataNetworkMode = 'wifi' | 'cellular';

export type NavTab = 'home' | 'radio' | 'ytmusic' | 'search' | 'library' | 'classipod';

export type ShelfId = 'flow' | 'quickPicks' | 'recent' | 'stats';

export interface InkPalette {
  primary: string;
  secondary: string;
  bg: string;
  lyrics: string;
  glow: string;
  onPrimary: string;
}

export interface ManualInkColors {
  accent: string;
  seekbar: string;
  lyrics: string;
}

export interface FlowTrackStats {
  plays: number;
  skips: number;
  lastPlayedAt: number;
  totalSecondsListened: number;
}

export interface AppSettings {
  theme: ThemeMode;
  glassStyle: GlassStyle;
  audioQuality: AudioQualityTier;
  dataNetworkMode: DataNetworkMode;
  favoriteArtists: string[];
  inkMode: 'auto' | 'manual';
  manualInk: ManualInkColors;
  reducedMotion: boolean;
  shelfOrder: ShelfId[];
  hiddenShelves: ShelfId[];
  bilingualLyrics: boolean;
  lyricOffset: number; // -2.0 to +2.0 seconds
  automixEnabled: boolean;
  automixDuration: number; // 2 to 10 seconds
  automixStyle: AutomixStyle;
  loudnessNormalization: boolean;
  eqPreset: EqPresetName;
  eqGains: number[]; // 10 bands
  singMode: SingMode;
  singMethod: SingMethod;
  spatialEnabled: boolean;
  /** Louder, denser sound (about +5 dB) like streaming services' "loud" mode. On unless set to false. */
  loudBoost?: boolean;
  playbackRate: number; // 0.5 to 2.0
  preservesPitch: boolean;
  volume: number; // 0 to 1
  muted: boolean;
  repeatMode: RepeatMode;
  shuffleEnabled: boolean;
  smartShuffleEnabled: boolean;
  autoplaySimilar: boolean;
  /** How closely the smart queue sticks to the playing song: strict, balanced or explore. */
  queueMode: QueueMode;
  clickWheelSound: boolean;
  aiStrictMode: boolean;
  listenBrainzToken: string;
  flowTuner: FlowTunerConfig;
}

export type QueueMode = 'strict' | 'balanced' | 'explore';

export interface SignalTelemetry {
  sampleRate: number;
  channelCount: number;
  baseLatencyMs: number;
  activeDeck: 'A' | 'B';
  deckAGain: number;
  deckBGain: number;
  isCrossfading: boolean;
  compressorReductionDb: number;
  eqActive: boolean;
  eqGains: number[];
  singMode: SingMode;
  singMethod: SingMethod;
  automixStyle: AutomixStyle;
  loudnessNormalization: boolean;
  spatialEnabled: boolean;
  playbackRate: number;
  preservesPitch: boolean;
  trackBitrateKbps: number;
  trackFormat: string;
  trackSampleRate: number;
  contextState: AudioContextState | 'uninitialized';
}
