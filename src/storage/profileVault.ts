import {
  decryptWithKey,
  decryptWithPassword,
  deriveVaultKey,
  encryptWithKey,
  exportKeyJwk,
  importKeyJwk,
  encryptWithPassword,
  generateSaltHex,
  type EncryptedPayload,
} from '../services/accountAuth.ts';
import type {
  AppSettings,
  FlowTrackStats,
  Playlist,
  SearchHistoryItem,
  Track,
} from '../types/music.ts';
import { saveFollowedArtists, type FollowedArtist } from './followedArtists.ts';
import { saveAllPlaylists } from './indexedDb.ts';
import {
  saveBanned,
  saveFavorites,
  saveFlowStats,
  saveRecent,
  saveSavedOnlineTracks,
  saveSearchHistory,
  saveSettings,
} from './localSettings.ts';
import { loadSavedProfiles, type UserProfile } from './profileRegistry.ts';
import { queueCloudPush } from '../services/cloudVault.ts';

export interface UserDataSnapshot {
  version: 1;
  savedAt: number;
  profileId: string;
  settings: AppSettings;
  favoriteIds: string[];
  bannedIds: string[];
  recentIds: string[];
  flowStats: Record<string, FlowTrackStats>;
  searchHistory: SearchHistoryItem[];
  followedArtists: FollowedArtist[];
  playlists: Playlist[];
  savedOnlineTracks: Record<string, Track>;
  catalogueMode: 'worldwide' | 'hires';
}

interface EncryptedBackupEnvelope {
  srnBackup: 1;
  createdAt: number;
  handle?: string;
  payload: EncryptedPayload;
}

interface DecryptedBackupContent {
  version: 1;
  profile: UserProfile;
  snapshot: UserDataSnapshot;
}

const VAULT_PREFIX = 'srn_vault_v1_';
const LOCK_FLAG_KEY = 'srn_auth_locked_v1';
const SESSION_UNLOCK_KEY = 'srn_auth_session_unlocked_v1';
const ACTIVE_PROFILE_KEY = 'srn_user_profile_v1';

const WORKING_STORAGE_KEYS = [
  'srn_favorites_v1',
  'srn_banned_v1',
  'srn_recent_v1',
  'srn_flow_stats_v1',
  'srn_search_history_v1',
  'srn_saved_online_tracks_v1',
  'srn_playback_state_v1',
  'srn_followed_artists_v1',
  'srn_playlists_v1',
  'srn_catalogue_mode',
  ACTIVE_PROFILE_KEY,
];

let memoryVaultKey: CryptoKey | null = null;
let memoryVaultSalt = '';
let memoryProfileId = '';

const SESSION_KEY_STORE = 'srn_auth_session_key_v1';
const KEEP_SIGNED_IN_KEY = 'srn_keep_signed_in_v1';

function keepSignedInEnabled(): boolean {
  try {
    return localStorage.getItem(KEEP_SIGNED_IN_KEY) === '1';
  } catch {
    return false;
  }
}

function persistKeyCopy(profileId: string, key: CryptoKey, saltHex: string): void {
  void exportKeyJwk(key)
    .then((jwk) => {
      const payload = JSON.stringify({ profileId, saltHex, jwk });
      try {
        sessionStorage.setItem(SESSION_KEY_STORE, payload);
      } catch {
        /* ignore */
      }
      try {
        if (keepSignedInEnabled()) localStorage.setItem(SESSION_KEY_STORE, payload);
      } catch {
        /* ignore */
      }
    })
    .catch(() => {});
}

/**
 * "Stay signed in": when on, the vault key survives closing the app, so the password is only asked
 * after an explicit Lock & Sign Out. Trade-off: the key is kept on this device.
 */
export function setKeepSignedIn(enabled: boolean): void {
  try {
    if (enabled) {
      localStorage.setItem(KEEP_SIGNED_IN_KEY, '1');
      if (memoryVaultKey && memoryVaultSalt && memoryProfileId) {
        persistKeyCopy(memoryProfileId, memoryVaultKey, memoryVaultSalt);
      }
    } else {
      localStorage.removeItem(KEEP_SIGNED_IN_KEY);
      localStorage.removeItem(SESSION_KEY_STORE);
    }
  } catch {
    /* ignore */
  }
}

export function setMemorySessionKey(profileId: string, key: CryptoKey | null, saltHex = ''): void {
  memoryProfileId = key ? profileId : '';
  memoryVaultKey = key;
  memoryVaultSalt = key ? saltHex : '';
  // Keep the session key for this browser session so a reload does not silently stop saving the vault.
  try {
    if (!key) {
      sessionStorage.removeItem(SESSION_KEY_STORE);
      localStorage.removeItem(SESSION_KEY_STORE);
    } else {
      persistKeyCopy(profileId, key, saltHex);
    }
  } catch {
    /* sessionStorage unavailable */
  }
}

/** After a page reload within an unlocked session: bring the vault key back into memory. */
export async function restoreMemorySessionKey(profileId: string): Promise<boolean> {
  if (getMemorySessionKey(profileId)) return true;
  try {
    let raw = sessionStorage.getItem(SESSION_KEY_STORE);
    if (!raw && keepSignedInEnabled()) raw = localStorage.getItem(SESSION_KEY_STORE);
    if (!raw) return false;
    const saved = JSON.parse(raw) as { profileId: string; saltHex: string; jwk: JsonWebKey };
    if (saved.profileId !== profileId || !saved.saltHex || !saved.jwk) return false;
    memoryVaultKey = await importKeyJwk(saved.jwk);
    memoryVaultSalt = saved.saltHex;
    memoryProfileId = profileId;
    return true;
  } catch {
    return false;
  }
}

export function getMemorySessionKey(profileId: string): { key: CryptoKey; saltHex: string } | null {
  if (!memoryVaultKey || !memoryVaultSalt || memoryProfileId !== profileId) return null;
  return { key: memoryVaultKey, saltHex: memoryVaultSalt };
}

export function markSessionUnlocked(profileId: string): void {
  try {
    localStorage.removeItem(LOCK_FLAG_KEY);
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(SESSION_UNLOCK_KEY, profileId);
    }
  } catch {
    // Ignore storage errors
  }
}

export function markSessionLocked(): void {
  memoryVaultKey = null;
  memoryVaultSalt = '';
  memoryProfileId = '';
  try {
    sessionStorage.removeItem(SESSION_KEY_STORE);
    localStorage.removeItem(SESSION_KEY_STORE);
  } catch {
    /* ignore */
  }
  try {
    localStorage.setItem(LOCK_FLAG_KEY, '1');
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(SESSION_UNLOCK_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function isSessionLocked(profile?: UserProfile | null): boolean {
  if (!profile?.authProtected || !profile.passwordHash) return false;
  try {
    if (localStorage.getItem(LOCK_FLAG_KEY) === '1') return true;
    if (profile.requireLoginOnLaunch) {
      const unlockedId =
        typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(SESSION_UNLOCK_KEY) : null;
      return !unlockedId || unlockedId !== profile.id;
    }
    return false;
  } catch {
    return Boolean(profile.requireLoginOnLaunch);
  }
}

export function vaultKeyForProfile(profileId: string): string {
  return `${VAULT_PREFIX}${profileId}`;
}

export function hasEncryptedProfileVault(profileId?: string): boolean {
  if (!profileId) return false;
  try {
    return Boolean(localStorage.getItem(vaultKeyForProfile(profileId)));
  } catch {
    return false;
  }
}

export function loadEncryptedProfileVault(profileId: string): EncryptedPayload | null {
  try {
    const raw = localStorage.getItem(vaultKeyForProfile(profileId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as EncryptedPayload;
    return parsed?.version === 1 && parsed.cipher === 'AES-GCM' ? parsed : null;
  } catch {
    return null;
  }
}

export async function saveEncryptedProfileVault(
  profileId: string,
  snapshot: UserDataSnapshot,
  key: CryptoKey,
  saltHex: string
): Promise<void> {
  const payload = await encryptWithKey(snapshot, key, saltHex);
  localStorage.setItem(vaultKeyForProfile(profileId), JSON.stringify(payload));
  try {
    const profile = loadSavedProfiles().find((p) => p.id === profileId);
    if (profile) queueCloudPush(profileId, profile as unknown as Record<string, unknown>, payload);
  } catch {
    /* cloud copy is best effort */
  }
}

export async function saveProfileVaultWithPassword(
  profileId: string,
  snapshot: UserDataSnapshot,
  password: string,
  existingSaltHex?: string
): Promise<{ key: CryptoKey; saltHex: string }> {
  const saltHex = existingSaltHex || generateSaltHex(16);
  const key = await deriveVaultKey(password, saltHex);
  await saveEncryptedProfileVault(profileId, snapshot, key, saltHex);
  setMemorySessionKey(profileId, key, saltHex);
  return { key, saltHex };
}

export async function decryptProfileVaultWithPassword(
  profileId: string,
  password: string
): Promise<{ snapshot: UserDataSnapshot | null; key: CryptoKey; saltHex: string }> {
  const payload = loadEncryptedProfileVault(profileId);
  if (!payload) {
    const saltHex = generateSaltHex(16);
    const key = await deriveVaultKey(password, saltHex);
    return { snapshot: null, key, saltHex };
  }
  const key = await deriveVaultKey(password, payload.saltHex, payload.iterations);
  const snapshot = await decryptWithKey<UserDataSnapshot>(payload, key);
  return { snapshot, key, saltHex: payload.saltHex };
}

export function deleteProfileVault(profileId?: string): void {
  if (!profileId) return;
  try {
    localStorage.removeItem(vaultKeyForProfile(profileId));
  } catch {
    // Ignore errors
  }
}

export async function wipeActiveWorkingDataFromDevice(): Promise<void> {
  try {
    await saveAllPlaylists([]);
  } catch {
    // Ignore IDB errors
  }
  try {
    for (const key of WORKING_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

export async function hydrateActiveWorkingData(
  profile: UserProfile,
  snapshot: UserDataSnapshot
): Promise<void> {
  try {
    localStorage.setItem(ACTIVE_PROFILE_KEY, JSON.stringify(profile));
    saveSettings(snapshot.settings);
    saveFavorites(snapshot.favoriteIds);
    saveBanned(snapshot.bannedIds);
    saveRecent(snapshot.recentIds);
    saveFlowStats(snapshot.flowStats);
    saveSearchHistory(snapshot.searchHistory);
    saveFollowedArtists(snapshot.followedArtists);
    saveSavedOnlineTracks(snapshot.savedOnlineTracks);
    localStorage.setItem('srn_catalogue_mode', snapshot.catalogueMode === 'hires' ? 'hires' : 'worldwide');
  } catch {
    // Ignore quota errors
  }
  try {
    await saveAllPlaylists(snapshot.playlists);
  } catch {
    // Ignore IDB errors
  }
}

export async function buildEncryptedBackupFile(
  profile: UserProfile,
  snapshot: UserDataSnapshot,
  password: string
): Promise<string> {
  const payload = await encryptWithPassword<DecryptedBackupContent>(
    {
      version: 1,
      profile,
      snapshot,
    },
    password
  );
  const envelope: EncryptedBackupEnvelope = {
    srnBackup: 1,
    createdAt: Date.now(),
    handle: profile.handle,
    payload,
  };
  return JSON.stringify(envelope, null, 2);
}

export async function parseAndDecryptBackupFile(
  rawText: string,
  password: string
): Promise<{ profile: UserProfile; snapshot: UserDataSnapshot; key: CryptoKey; saltHex: string }> {
  const parsed = JSON.parse(rawText) as EncryptedBackupEnvelope;
  if (parsed?.srnBackup !== 1 || !parsed.payload) {
    throw new Error('Invalid SRN encrypted backup file.');
  }
  const content = await decryptWithPassword<DecryptedBackupContent>(parsed.payload, password);
  if (!content?.profile?.name || !content?.snapshot) {
    throw new Error('Backup file is corrupted or incomplete.');
  }
  const saltHex = content.profile.vaultSaltHex || parsed.payload.saltHex || generateSaltHex(16);
  const key = await deriveVaultKey(password, saltHex);
  return {
    profile: { ...content.profile, vaultSaltHex: saltHex },
    snapshot: content.snapshot,
    key,
    saltHex,
  };
}
