import type { AudioQualityTier, DataNetworkMode, GlassStyle } from '../types/music.ts';

export interface ProfileFollower {
  id: string;
  name: string;
  handle: string;
  avatarUrl?: string;
  addedAt: number;
}

export interface UserProfile {
  id?: string;
  name: string;
  email?: string;
  handle?: string;
  bio?: string;
  avatarUrl?: string;
  accentColor: string;
  passCode?: string;
  glassStyle?: GlassStyle;
  audioQuality?: AudioQualityTier;
  dataNetworkMode?: DataNetworkMode;
  inkMode?: 'auto' | 'manual';
  favoriteArtists?: string[];
  shareActivityOnProfile?: boolean;
  followers?: ProfileFollower[];
  lastLoginAt?: number;
  createdAt?: number;
  authProtected?: boolean;
  passwordHash?: string;
  passwordSalt?: string;
  pinHash?: string;
  pinSalt?: string;
  vaultSaltHex?: string;
  requireLoginOnLaunch?: boolean;
}

const PROFILES_STORAGE_KEY = 'srn_profiles_v1';

export function createLocalProfileId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `srn-${crypto.randomUUID()}`;
  }
  return `srn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function loadSavedProfiles(): UserProfile[] {
  try {
    const raw = localStorage.getItem(PROFILES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((p): p is UserProfile => Boolean(p && typeof p.name === 'string' && p.name.trim()));
  } catch {
    return [];
  }
}

export function normalizeEmail(email?: string): string {
  return (email ?? '').trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const clean = email.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
}

export function saveProfileToRegistry(profile: UserProfile): UserProfile[] {
  const existing = loadSavedProfiles();
  const normalizedName = profile.name.trim().toLowerCase();
  const cleanEmail = normalizeEmail(profile.email) || undefined;
  const enriched: UserProfile = {
    ...profile,
    id: profile.id || createLocalProfileId(),
    email: cleanEmail,
    handle:
      profile.handle ||
      `@${normalizedName.replace(/\s+/g, '').replace(/[^a-z0-9_]/g, '') || 'listener'}`,
    shareActivityOnProfile: profile.shareActivityOnProfile ?? true,
    followers: Array.isArray(profile.followers) ? profile.followers : [],
    createdAt: profile.createdAt ?? Date.now(),
    lastLoginAt: Date.now(),
  };
  const updated = [
    enriched,
    ...existing.filter((saved) => {
      if (profile.id && saved.id === enriched.id) return false;
      if (cleanEmail && normalizeEmail(saved.email) === cleanEmail) return false;
      if (!profile.id && !cleanEmail && saved.name.trim().toLowerCase() === normalizedName) return false;
      return true;
    }),
  ];
  localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(updated));
  return updated;
}

export function findProfileByIdentifier(identifier: string): UserProfile | undefined {
  const q = identifier.trim().toLowerCase();
  if (!q) return undefined;
  const list = loadSavedProfiles();
  const emailMatch = list.find((p) => normalizeEmail(p.email) === q);
  if (emailMatch) return emailMatch;
  const bareHandle = q.startsWith('@') ? q.slice(1) : q;
  return list.find((p) => {
    const name = p.name.trim().toLowerCase();
    const handle = (p.handle ?? '').trim().toLowerCase().replace(/^@/, '');
    return name === q || (handle && handle === bareHandle);
  });
}

export function deleteProfileFromRegistry(target: UserProfile): UserProfile[] {
  const updated = loadSavedProfiles().filter((profile) =>
    target.id && profile.id
      ? profile.id !== target.id
      : profile.name.trim().toLowerCase() !== target.name.trim().toLowerCase()
  );
  localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(updated));
  return updated;
}
