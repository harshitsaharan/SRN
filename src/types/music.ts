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
  sourceTier?: 'lossless' | 'ytmusic' | 'local';
  sourceLabel?: string;
  isSmartPick?: boolean;
  smartSeedTitle?: string;
  artistId?: string;
  albumId?: string;
  genres?: string[];
  moodTags?: string[];
  valence?: number;
  acousticness?: number;
  danceability?: number;
  instrumentalness?: number;
  speechiness?: number;
  energy?: number;
  tempo?: number;
  releaseYear?: number;
  playCount?: number;
  language?: string;
}
