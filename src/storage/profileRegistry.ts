import { AudioQualityTier, DataNetworkMode, GlassStyle } from '../types/music';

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
  handle?: string;
  bio?: string;
  avatarUrl?: string;
  pin?: string;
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

export function saveProfileToRegistry(profile: UserProfile): UserProfile[] {
  const existing = loadSavedProfiles();
  const normalizedName = profile.name.trim().toLowerCase();
  const enriched: UserProfile = {
    ...profile,
    id: profile.id || createLocalProfileId(),
    handle:
      profile.handle ||
      `@${normalizedName.replace(/\s+/g, '').replace(/[^a-z0-9_]/g, '') || 'listener'}`,
    shareActivityOnProfile: profile.shareActivityOnProfile ?? true,
    followers: Array.isArray(profile.followers) ? profile.followers : [],
    lastLoginAt: Date.now(),
  };
  const updated = [
    enriched,
    ...existing.filter((saved) =>
      profile.id
        ? saved.id !== enriched.id
        : saved.name.trim().toLowerCase() !== normalizedName
    ),
  ];
  localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(updated));
  return updated;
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
