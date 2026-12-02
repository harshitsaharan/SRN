import { CustomFolder, Playlist, Track } from '../types/music';
import { parseLrc } from '../utils/lrcParser';

const DB_NAME = 'srn_web_audio_db';
const DB_VERSION = 1;
const STORE_TRACKS = 'tracks';
const STORE_PLAYLISTS = 'playlists';
const STORE_FOLDERS = 'folders';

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
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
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
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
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
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_TRACKS, 'readwrite');
    tx.objectStore(STORE_TRACKS).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function updateStoredTrackMeta(
  trackId: string,
  patch: Partial<Pick<StoredTrackRecord, 'rawLrc' | 'cachedOffline' | 'folderName' | 'title' | 'artist' | 'album'>>
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_TRACKS, 'readwrite');
    const store = tx.objectStore(STORE_TRACKS);
    const getReq = store.get(trackId);
    getReq.onsuccess = () => {
      const existing = getReq.result as StoredTrackRecord | undefined;
      if (existing) {
        store.put({ ...existing, ...patch });
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteStoredTrack(trackId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_TRACKS, 'readwrite');
    tx.objectStore(STORE_TRACKS).delete(trackId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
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
  }));
}

const KEY_PLAYLISTS_LS = 'srn_playlists_v1';

export async function saveAllPlaylists(playlists: Playlist[]): Promise<void> {
  try {
    localStorage.setItem(KEY_PLAYLISTS_LS, JSON.stringify(playlists));
  } catch {
    // Ignore storage quota issues
  }
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PLAYLISTS, 'readwrite');
    const store = tx.objectStore(STORE_PLAYLISTS);
    store.clear();
    for (const pl of playlists) {
      store.put(pl);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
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
      } catch {}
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
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_FOLDERS, 'readwrite');
    const store = tx.objectStore(STORE_FOLDERS);
    store.clear();
    for (const f of folders) {
      store.put(f);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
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
