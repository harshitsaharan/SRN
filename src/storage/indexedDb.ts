import { CustomFolder, PlaybackEvent, Playlist, Track } from '../types/music';
import { parseLrc } from '../utils/lrcParser';
import type { ArtistKnowledgeRecord, SongProfile } from '../services/musicIntelligenceProfile';

const DB_NAME = 'srn_web_audio_db';
const DB_VERSION = 3;
const STORE_TRACKS = 'tracks';
const STORE_PLAYLISTS = 'playlists';
const STORE_FOLDERS = 'folders';
const STORE_PLAYBACK_EVENTS = 'playback_events';
const STORE_SONG_PROFILES = 'song_profiles';
const STORE_ARTIST_KNOWLEDGE = 'artist_knowledge';
const STORE_RECOMMENDATION_CACHE = 'recommendation_cache';

export interface CachedRecommendationEntry {
  cacheKey: string;
  seedId: string;
  mode: 'auto_queue' | 'song_radio';
  tracks: Track[];
  expiresAt: number;
  createdAt: number;
}

export interface StoredTrackRecord {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  duration: number;
  bitrateKbps: number;
  sampleRate: number;
  channels: number;
  fileSizeBytes: number;
  format: string;
  coverUrl: string;
  audioBlob: Blob;
  rawLrc?: string;
  folderName?: string;
  cachedOffline: boolean;
  addedAt: number;
  artistId?: string;
  albumId?: string;
  genres?: string[];
  moodTags?: string[];
  energy?: number;
  tempo?: number;
  releaseYear?: number;
  playCount?: number;
  ytVideoId?: string;
  sourceTier?: Track['sourceTier'];
  sourceLabel?: string;
  language?: string;
}

// FIX: share ONE connection instead of opening (and never closing) a new one on every call.
let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_TRACKS)) {
        db.createObjectStore(STORE_TRACKS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_PLAYLISTS)) {
        db.createObjectStore(STORE_PLAYLISTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_FOLDERS)) {
        db.createObjectStore(STORE_FOLDERS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_PLAYBACK_EVENTS)) {
        const events = db.createObjectStore(STORE_PLAYBACK_EVENTS, { keyPath: 'id' });
        events.createIndex('by_user_created', ['user_id', 'created_at']);
        events.createIndex('by_user_track', ['user_id', 'track_id']);
      }
      if (!db.objectStoreNames.contains(STORE_SONG_PROFILES)) {
        db.createObjectStore(STORE_SONG_PROFILES, { keyPath: 'canonicalKey' });
      }
      if (!db.objectStoreNames.contains(STORE_ARTIST_KNOWLEDGE)) {
        db.createObjectStore(STORE_ARTIST_KNOWLEDGE, { keyPath: 'artistKey' });
      }
      if (!db.objectStoreNames.contains(STORE_RECOMMENDATION_CACHE)) {
        db.createObjectStore(STORE_RECOMMENDATION_CACHE, { keyPath: 'cacheKey' });
      }

      if (event.oldVersion < 2 && db.objectStoreNames.contains(STORE_TRACKS)) {
        const store = req.transaction?.objectStore(STORE_TRACKS);
        const cursorRequest = store?.openCursor();
        if (cursorRequest) {
          cursorRequest.onsuccess = () => {
            const cursor = cursorRequest.result;
            if (!cursor) return;
            const record = cursor.value as Partial<StoredTrackRecord>;
            const genre = typeof record.genre === 'string' ? record.genre : '';
            cursor.update({
              ...record,
              artistId: record.artistId || normalizeMetadataId(record.artist),
              albumId: record.albumId || normalizeMetadataId(record.album),
              genres: Array.isArray(record.genres) ? record.genres : genre ? [genre] : [],
              moodTags: Array.isArray(record.moodTags) ? record.moodTags : [],
              playCount: Number.isFinite(record.playCount) ? record.playCount : 0,
            });
            cursor.continue();
          };
        }
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Release the connection if another tab upgrades the DB, and reopen lazily next time.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
    req.onblocked = () => {
      // Another tab holds an old connection; the request will proceed once it closes.
    };
  });

  return dbPromise;
}

// FIX: also listen for `abort` (e.g. QuotaExceededError). Previously the promise never settled
// when storage was full, so "Save offline" hung forever.
function txComplete(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new DOMException('Transaction aborted', 'AbortError'));
  });
}

export async function saveImportedTrack(track: Track, audioBlob: Blob): Promise<void> {
  const db = await openDb();
  const record: StoredTrackRecord = {
    id: track.id,
    title: track.title,
    artist: track.artist,
    album: track.album,
    genre: track.genre,
    duration: track.duration,
    bitrateKbps: track.bitrateKbps,
    sampleRate: track.sampleRate,
    channels: track.channels,
    fileSizeBytes: track.fileSizeBytes,
    format: track.format,
    coverUrl: track.coverUrl,
    audioBlob,
    rawLrc: track.rawLrc,
    folderName: track.folderName,
    cachedOffline: track.cachedOffline,
    addedAt: track.addedAt,
    artistId: track.artistId || normalizeMetadataId(track.artist),
    albumId: track.albumId || normalizeMetadataId(track.album),
    genres: track.genres ?? (track.genre ? [track.genre] : []),
    moodTags: track.moodTags ?? [],
    energy: track.energy,
    tempo: track.tempo,
    releaseYear: track.releaseYear,
    playCount: track.playCount ?? 0,
    ytVideoId: track.ytVideoId,
    sourceTier: track.sourceTier,
    sourceLabel: track.sourceLabel,
    language: track.language,
  };
  const tx = db.transaction(STORE_TRACKS, 'readwrite');
  const done = txComplete(tx);
  tx.objectStore(STORE_TRACKS).put(record);
  await done;
}

export async function updateStoredTrackMeta(
  trackId: string,
  patch: Partial<Pick<StoredTrackRecord, 'rawLrc' | 'cachedOffline' | 'folderName' | 'title' | 'artist' | 'album'>>
): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_TRACKS, 'readwrite');
  const done = txComplete(tx);
  const store = tx.objectStore(STORE_TRACKS);
  const getReq = store.get(trackId);
  getReq.onsuccess = () => {
    const existing = getReq.result as StoredTrackRecord | undefined;
    if (existing) {
      store.put({ ...existing, ...patch });
    }
  };
  await done;
}

export async function deleteStoredTrack(trackId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_TRACKS, 'readwrite');
  const done = txComplete(tx);
  tx.objectStore(STORE_TRACKS).delete(trackId);
  await done;
}

export async function clearOfflineCachedTracks(): Promise<string[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_TRACKS, 'readwrite');
  const done = txComplete(tx);
  const store = tx.objectStore(STORE_TRACKS);
  const removedIds: string[] = [];
  const req = store.openCursor();
  req.onsuccess = () => {
    const cursor = req.result;
    if (!cursor) return;
    const rec = cursor.value as StoredTrackRecord;
    if (rec.cachedOffline && !rec.id.startsWith('local-')) {
      removedIds.push(rec.id);
      cursor.delete();
    }
    cursor.continue();
  };
  await done;
  return removedIds;
}

export async function loadImportedTracks(): Promise<Track[]> {
  const db = await openDb();
  const records = await new Promise<StoredTrackRecord[]>((resolve, reject) => {
    const tx = db.transaction(STORE_TRACKS, 'readonly');
    const req = tx.objectStore(STORE_TRACKS).getAll();
    req.onsuccess = () => resolve((req.result as StoredTrackRecord[]) || []);
    req.onerror = () => reject(req.error);
  });

  return records.map((rec) => ({
    id: rec.id,
    title: rec.title,
    artist: rec.artist,
    album: rec.album,
    genre: rec.genre,
    duration: rec.duration,
    bitrateKbps: rec.bitrateKbps,
    sampleRate: rec.sampleRate,
    channels: rec.channels,
    fileSizeBytes: rec.fileSizeBytes,
    format: rec.format,
    coverUrl: rec.coverUrl,
    audioUrl: URL.createObjectURL(rec.audioBlob),
    rawLrc: rec.rawLrc,
    lyrics: parseLrc(rec.rawLrc),
    isBuiltIn: false,
    folderName: rec.folderName,
    cachedOffline: rec.cachedOffline,
    addedAt: rec.addedAt,
    artistId: rec.artistId || normalizeMetadataId(rec.artist),
    albumId: rec.albumId || normalizeMetadataId(rec.album),
    genres: rec.genres ?? (rec.genre ? [rec.genre] : []),
    moodTags: rec.moodTags ?? [],
    energy: rec.energy,
    tempo: rec.tempo,
    releaseYear: rec.releaseYear,
    playCount: rec.playCount ?? 0,
    ytVideoId: rec.ytVideoId,
    sourceTier: rec.sourceTier,
    sourceLabel: rec.sourceLabel,
    language: rec.language,
  }));
}

export async function loadImportedTrackMetadata(trackId: string): Promise<Track | undefined> {
  const db = await openDb();
  const record = await new Promise<StoredTrackRecord | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_TRACKS, 'readonly');
    const request = tx.objectStore(STORE_TRACKS).get(trackId);
    request.onsuccess = () => resolve(request.result as StoredTrackRecord | undefined);
    request.onerror = () => reject(request.error);
  });
  if (!record) return undefined;
  return {
    id: record.id,
    title: record.title,
    artist: record.artist,
    album: record.album,
    genre: record.genre,
    duration: record.duration,
    bitrateKbps: record.bitrateKbps,
    sampleRate: record.sampleRate,
    channels: record.channels,
    fileSizeBytes: record.fileSizeBytes,
    format: record.format,
    coverUrl: record.coverUrl,
    audioUrl: '',
    rawLrc: record.rawLrc,
    lyrics: parseLrc(record.rawLrc),
    isBuiltIn: false,
    folderName: record.folderName,
    cachedOffline: record.cachedOffline,
    addedAt: record.addedAt,
    artistId: record.artistId || normalizeMetadataId(record.artist),
    albumId: record.albumId || normalizeMetadataId(record.album),
    genres: record.genres ?? (record.genre ? [record.genre] : []),
    moodTags: record.moodTags ?? [],
    energy: record.energy,
    tempo: record.tempo,
    releaseYear: record.releaseYear,
    playCount: record.playCount ?? 0,
    ytVideoId: record.ytVideoId,
    sourceTier: record.sourceTier,
    sourceLabel: record.sourceLabel,
    language: record.language,
  };
}

function normalizeMetadataId(value?: string): string {
  return (value ?? '').trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

export async function savePlaybackEvent(event: PlaybackEvent): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_PLAYBACK_EVENTS, 'readwrite');
  const done = txComplete(tx);
  tx.objectStore(STORE_PLAYBACK_EVENTS).put(event);
  await done;
}

export async function loadPlaybackEvents(userId: string, since: number): Promise<PlaybackEvent[]> {
  const db = await openDb();
  return new Promise<PlaybackEvent[]>((resolve, reject) => {
    const tx = db.transaction(STORE_PLAYBACK_EVENTS, 'readonly');
    const request = tx.objectStore(STORE_PLAYBACK_EVENTS).index('by_user_created')
      .getAll(IDBKeyRange.bound([userId, since], [userId, Number.MAX_SAFE_INTEGER]));
    request.onsuccess = () => resolve((request.result as PlaybackEvent[]) || []);
    request.onerror = () => reject(request.error);
  });
}

const KEY_PLAYLISTS_LS = 'srn_playlists_v1';

export async function saveAllPlaylists(playlists: Playlist[]): Promise<void> {
  try {
    localStorage.setItem(KEY_PLAYLISTS_LS, JSON.stringify(playlists));
  } catch {
    // Ignore storage quota issues
  }
  const db = await openDb();
  const tx = db.transaction(STORE_PLAYLISTS, 'readwrite');
  const done = txComplete(tx);
  const store = tx.objectStore(STORE_PLAYLISTS);
  store.clear();
  for (const pl of playlists) {
    store.put(pl);
  }
  await done;
}

export async function loadPlaylists(): Promise<Playlist[]> {
  let lsPlaylists: Playlist[] = [];
  try {
    const raw = localStorage.getItem(KEY_PLAYLISTS_LS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) lsPlaylists = parsed as Playlist[];
    }
  } catch {
    // Ignore JSON parse error
  }

  try {
    const db = await openDb();
    const dbPlaylists = await new Promise<Playlist[]>((resolve, reject) => {
      const tx = db.transaction(STORE_PLAYLISTS, 'readonly');
      const req = tx.objectStore(STORE_PLAYLISTS).getAll();
      req.onsuccess = () => resolve((req.result as Playlist[]) || []);
      req.onerror = () => reject(req.error);
    });
    if (dbPlaylists.length > 0) {
      try {
        localStorage.setItem(KEY_PLAYLISTS_LS, JSON.stringify(dbPlaylists));
      } catch {
        // Ignore storage quota issues
      }
      return dbPlaylists;
    }
    if (lsPlaylists.length > 0) {
      void saveAllPlaylists(lsPlaylists).catch(() => {});
      return lsPlaylists;
    }
    return [];
  } catch {
    return lsPlaylists;
  }
}

export async function saveAllFolders(folders: CustomFolder[]): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_FOLDERS, 'readwrite');
  const done = txComplete(tx);
  const store = tx.objectStore(STORE_FOLDERS);
  store.clear();
  for (const f of folders) {
    store.put(f);
  }
  await done;
}

export async function loadFolders(): Promise<CustomFolder[]> {
  const db = await openDb();
  return new Promise<CustomFolder[]>((resolve, reject) => {
    const tx = db.transaction(STORE_FOLDERS, 'readonly');
    const req = tx.objectStore(STORE_FOLDERS).getAll();
    req.onsuccess = () => resolve((req.result as CustomFolder[]) || []);
    req.onerror = () => reject(req.error);
  });
}

export async function saveSongProfilesBatch(profiles: SongProfile[]): Promise<void> {
  if (profiles.length === 0 || typeof indexedDB === 'undefined') return;
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_SONG_PROFILES, 'readwrite');
    const done = txComplete(tx);
    const store = tx.objectStore(STORE_SONG_PROFILES);
    for (const p of profiles.slice(0, 60)) {
      if (p?.canonicalKey) store.put(p);
    }
    await done;
  } catch {
    // Graceful no-op in non-IDB environments or quota limit
  }
}

export async function loadSongProfileByKey(canonicalKey: string): Promise<SongProfile | null> {
  if (!canonicalKey || typeof indexedDB === 'undefined') return null;
  try {
    const db = await openDb();
    return await new Promise<SongProfile | null>((resolve) => {
      const tx = db.transaction(STORE_SONG_PROFILES, 'readonly');
      const req = tx.objectStore(STORE_SONG_PROFILES).get(canonicalKey);
      req.onsuccess = () => resolve((req.result as SongProfile | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function upsertArtistKnowledgeBatch(records: ArtistKnowledgeRecord[]): Promise<void> {
  if (records.length === 0 || typeof indexedDB === 'undefined') return;
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_ARTIST_KNOWLEDGE, 'readwrite');
    const done = txComplete(tx);
    const store = tx.objectStore(STORE_ARTIST_KNOWLEDGE);
    for (const rec of records.slice(0, 50)) {
      if (rec?.artistKey) store.put(rec);
    }
    await done;
  } catch {
    // Graceful no-op when IndexedDB is unavailable
  }
}

export async function loadAllArtistKnowledge(): Promise<Record<string, ArtistKnowledgeRecord>> {
  if (typeof indexedDB === 'undefined') return {};
  try {
    const db = await openDb();
    const list = await new Promise<ArtistKnowledgeRecord[]>((resolve) => {
      const tx = db.transaction(STORE_ARTIST_KNOWLEDGE, 'readonly');
      const req = tx.objectStore(STORE_ARTIST_KNOWLEDGE).getAll();
      req.onsuccess = () => resolve((req.result as ArtistKnowledgeRecord[]) || []);
      req.onerror = () => resolve([]);
    });
    const map: Record<string, ArtistKnowledgeRecord> = {};
    for (const item of list) {
      if (item?.artistKey) map[item.artistKey] = item;
    }
    return map;
  } catch {
    return {};
  }
}

export async function saveRecommendationCache(entry: CachedRecommendationEntry): Promise<void> {
  if (!entry?.cacheKey || typeof indexedDB === 'undefined') return;
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_RECOMMENDATION_CACHE, 'readwrite');
    const done = txComplete(tx);
    const store = tx.objectStore(STORE_RECOMMENDATION_CACHE);
    // Strip transient blob/object URLs and keep serializable metadata only
    const safeTracks = entry.tracks
      .filter((t) => !t.audioUrl?.startsWith('blob:'))
      .slice(0, 40);
    store.put({ ...entry, tracks: safeTracks });
    await done;
  } catch {
    // Ignore storage quota / IDB unavailable
  }
}

export async function loadRecommendationCache(
  cacheKey: string,
  allowExpiredOffline = false
): Promise<CachedRecommendationEntry | null> {
  if (!cacheKey || typeof indexedDB === 'undefined') return null;
  try {
    const db = await openDb();
    const entry = await new Promise<CachedRecommendationEntry | null>((resolve) => {
      const tx = db.transaction(STORE_RECOMMENDATION_CACHE, 'readonly');
      const req = tx.objectStore(STORE_RECOMMENDATION_CACHE).get(cacheKey);
      req.onsuccess = () => resolve((req.result as CachedRecommendationEntry | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
    if (!entry) return null;
    if (!allowExpiredOffline && entry.expiresAt < Date.now()) {
      return null;
    }
    return entry;
  } catch {
    return null;
  }
}
