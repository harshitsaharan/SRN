export interface FollowedArtist {
  id: string;
  name: string;
  imageUrl: string;
  token?: string;
  followedAt: number;
}

const KEY_FOLLOWED_ARTISTS = 'srn_followed_artists_v1';

export function normalizeArtistKey(name: string): string {
  return name.trim().toLowerCase();
}

export function extractPrimaryArtistName(rawArtist: string): string {
  const first = rawArtist
    .split(/[,&|•/]/)[0]
    .replace(/\b(Official|VEVO|Music|Topic|feat\.?|ft\.?)\b/gi, '')
    .trim();
  return first || rawArtist.trim() || 'Artist';
}

export function loadFollowedArtists(): FollowedArtist[] {
  try {
    const raw = localStorage.getItem(KEY_FOLLOWED_ARTISTS);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is FollowedArtist =>
        Boolean(item && typeof item.name === 'string' && item.name.trim().length > 0)
    );
  } catch {
    return [];
  }
}

export function saveFollowedArtists(list: FollowedArtist[]): void {
  try {
    localStorage.setItem(KEY_FOLLOWED_ARTISTS, JSON.stringify(list));
  } catch {
    // Ignore storage write errors
  }
}

export function isArtistFollowed(list: FollowedArtist[], artistName: string): boolean {
  const key = normalizeArtistKey(artistName);
  if (!key) return false;
  return list.some((a) => normalizeArtistKey(a.name) === key);
}

export function toggleFollowedArtistList(
  current: FollowedArtist[],
  artist: { id?: string; name: string; imageUrl?: string; token?: string }
): { next: FollowedArtist[]; followed: boolean } {
  const cleanName = artist.name.trim();
  const key = normalizeArtistKey(cleanName);
  if (!key) return { next: current, followed: false };

  const exists = current.some((a) => normalizeArtistKey(a.name) === key);
  if (exists) {
    const next = current.filter((a) => normalizeArtistKey(a.name) !== key);
    saveFollowedArtists(next);
    return { next, followed: false };
  }

  const next: FollowedArtist[] = [
    {
      id: artist.id || `artist-${key.replace(/[^a-z0-9]+/g, '-')}`,
      name: cleanName,
      imageUrl: artist.imageUrl || '',
      token: artist.token,
      followedAt: Date.now(),
    },
    ...current,
  ];
  saveFollowedArtists(next);
  return { next, followed: true };
}
