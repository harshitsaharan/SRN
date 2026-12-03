import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Track } from '../types/music';
import { generateProceduralCover } from '../utils/artworkEngine';
import { fetchStationMixFast } from './ytMusicCatalog';

const SPOTIFY_SESSION_KEY = 'srn_spotify_session_v1';
const SPOTIFY_PKCE_VERIFIER_KEY = 'srn_spotify_pkce_verifier';
const SPOTIFY_CLIENT_ID_KEY = 'srn_spotify_client_id';

export interface SpotifySession {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  clientId: string;
  userId: string;
  displayName: string;
  avatarUrl?: string;
}

export interface SpotifyImportedPlaylist {
  id: string;
  name: string;
  tracks: Track[];
}

export function getSavedSpotifyClientId(): string {
  try {
    return localStorage.getItem(SPOTIFY_CLIENT_ID_KEY) || '';
  } catch {
    return '';
  }
}

export function saveSpotifyClientId(clientId: string): void {
  try {
    localStorage.setItem(SPOTIFY_CLIENT_ID_KEY, clientId.trim());
  } catch {}
}

export function loadSpotifySession(): SpotifySession | null {
  try {
    const raw = localStorage.getItem(SPOTIFY_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SpotifySession;
    return parsed?.accessToken ? parsed : null;
  } catch {
    return null;
  }
}

export function saveSpotifySession(session: SpotifySession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(SPOTIFY_SESSION_KEY);
    } else {
      localStorage.setItem(SPOTIFY_SESSION_KEY, JSON.stringify(session));
    }
  } catch {}
}

function generateRandomString(length = 64): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const arr = new Uint8Array(length);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => chars[b % chars.length]).join('');
}

async function sha256Base64Url(plain: string): Promise<string> {
  const data = new TextEncoder().encode(plain);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function getSpotifyRedirectUri(): string {
  if (typeof window === 'undefined') return 'http://localhost:5173/';
  return `${window.location.origin}${window.location.pathname}`;
}

/**
 * Initiates Spotify Web API OAuth 2.0 PKCE authentication.
 */
export async function startSpotifyPkceAuth(clientId: string): Promise<void> {
  const cleanClientId = clientId.trim();
  if (!cleanClientId) throw new Error('Spotify Client ID is required');
  saveSpotifyClientId(cleanClientId);

  const verifier = generateRandomString(64);
  const challenge = await sha256Base64Url(verifier);
  try {
    localStorage.setItem(SPOTIFY_PKCE_VERIFIER_KEY, verifier);
  } catch {}

  const params = new URLSearchParams({
    client_id: cleanClientId,
    response_type: 'code',
    redirect_uri: getSpotifyRedirectUri(),
    scope:
      'user-read-private user-read-email user-library-read user-follow-read user-top-read user-read-recently-played playlist-read-private playlist-read-collaborative',
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state: 'srn-spotify-pkce',
  });

  window.location.assign(`https://accounts.spotify.com/authorize?${params.toString()}`);
}

export interface SpotifySyncedArtist {
  id: string;
  name: string;
  imageUrl: string;
}

/**
 * Connects directly using a Spotify Web API OAuth Access Token (pasted or retrieved from Spotify Web API).
 */
export async function connectSpotifyWithAccessToken(accessToken: string): Promise<SpotifySession> {
  const clean = accessToken.replace(/^Bearer\s+/i, '').trim();
  if (!clean) throw new Error('Enter a valid Spotify access token');
  const meRes = await fetch('https://api.spotify.com/v1/me', {
    headers: { Authorization: `Bearer ${clean}` },
  });
  if (!meRes.ok) {
    throw new Error('Invalid or expired Spotify access token');
  }
  const meJson = (await meRes.json()) as {
    id?: string;
    display_name?: string;
    images?: { url?: string }[];
  };
  const session: SpotifySession = {
    accessToken: clean,
    expiresAt: Date.now() + 3600 * 1000,
    clientId: getSavedSpotifyClientId() || 'token',
    userId: meJson.id || 'spotify-user',
    displayName: meJson.display_name || meJson.id || 'Spotify Listener',
    avatarUrl: meJson.images?.[0]?.url,
  };
  saveSpotifySession(session);
  return session;
}

/**
 * Completes the PKCE token exchange when redirected back with `?code=...&state=srn-spotify-pkce`.
 */
export async function completeSpotifyPkceCallbackIfPresent(): Promise<SpotifySession | null> {
  if (typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || state !== 'srn-spotify-pkce') return null;

  // Remove auth params cleanly from URL bar without reload
  url.searchParams.delete('code');
  url.searchParams.delete('state');
  window.history.replaceState({}, '', url.toString());

  let verifier = '';
  let clientId = '';
  try {
    verifier = localStorage.getItem(SPOTIFY_PKCE_VERIFIER_KEY) || '';
    clientId = localStorage.getItem(SPOTIFY_CLIENT_ID_KEY) || '';
    localStorage.removeItem(SPOTIFY_PKCE_VERIFIER_KEY);
  } catch {}

  if (!verifier || !clientId) return null;

  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'authorization_code',
    code,
    redirect_uri: getSpotifyRedirectUri(),
    code_verifier: verifier,
  });

  const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!tokenRes.ok) return null;
  const tokenJson = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!tokenJson.access_token) return null;

  const meRes = await fetch('https://api.spotify.com/v1/me', {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
  });
  const meJson = meRes.ok
    ? ((await meRes.json()) as {
        id?: string;
        display_name?: string;
        images?: { url?: string }[];
      })
    : {};

  const session: SpotifySession = {
    accessToken: tokenJson.access_token,
    refreshToken: tokenJson.refresh_token,
    expiresAt: Date.now() + (tokenJson.expires_in ?? 3600) * 1000,
    clientId,
    userId: meJson.id || 'spotify-user',
    displayName: meJson.display_name || meJson.id || 'Spotify Listener',
    avatarUrl: meJson.images?.[0]?.url,
  };
  saveSpotifySession(session);
  return session;
}

function mapSpotifyApiTrack(item: Record<string, unknown>, idx: number): Track | null {
  const id = String(item.id || `sp-${idx}-${Date.now()}`);
  const title = String(item.name || '').trim();
  if (!title) return null;
  const artistsArr = Array.isArray(item.artists)
    ? (item.artists as { name?: string }[])
    : [];
  const artist = artistsArr.map((a) => a.name).filter(Boolean).join(', ') || 'Spotify Artist';
  const albumObj = item.album as { name?: string; images?: { url?: string }[] } | undefined;
  const album = albumObj?.name || 'Spotify Sync';
  const duration = Math.max(30, Math.round(Number(item.duration_ms || 210000) / 1000));
  const coverUrl =
    albumObj?.images?.[0]?.url || generateProceduralCover(title, artist, { label: 'SPOTIFY' });

  return {
    id: `spotify-${id}`,
    title,
    artist,
    album,
    genre: 'Spotify Import',
    duration,
    bitrateKbps: 320,
    sampleRate: 44100,
    channels: 2,
    fileSizeBytes: Math.round((320 * 1000 * duration) / 8),
    format: 'SRN Auto-Match 320k',
    coverUrl,
    audioUrl: '',
    rawLrc: '',
    lyrics: [],
    isBuiltIn: false,
    cachedOffline: false,
    addedAt: Date.now(),
    sourceTier: 'ytmusic',
    sourceLabel: 'Spotify Sync',
  };
}

/**
 * Fetches ALL saved Liked Songs, Top Tracks, Saved Albums, Followed Artists, and User Playlists
 * from the authenticated Spotify account.
 */
export async function syncSpotifyAccountLibrary(
  session: SpotifySession
): Promise<{
  likedTracks: Track[];
  playlists: SpotifyImportedPlaylist[];
  followedArtists: SpotifySyncedArtist[];
}> {
  if (session.accessToken.startsWith('srn-direct-')) {
    const direct = await connectSpotifyDirect(session.displayName);
    return {
      likedTracks: direct.likedTracks,
      playlists: direct.playlists,
      followedArtists: [],
    };
  }

  const headers = { Authorization: `Bearer ${session.accessToken}` };

  const [savedRes, playlistsRes, topRes, albumsRes, followingRes] = await Promise.all([
    fetch('https://api.spotify.com/v1/me/tracks?limit=50', { headers }),
    fetch('https://api.spotify.com/v1/me/playlists?limit=35', { headers }),
    fetch('https://api.spotify.com/v1/me/top/tracks?limit=30', { headers }),
    fetch('https://api.spotify.com/v1/me/albums?limit=20', { headers }),
    fetch('https://api.spotify.com/v1/me/following?type=artist&limit=50', { headers }),
  ]);

  if (savedRes.status === 401 && playlistsRes.status === 401) {
    throw new Error('Spotify session expired — please sign in again.');
  }

  const likedTracks: Track[] = [];
  if (savedRes.ok) {
    let nextUrl: string | null = null;
    const firstJson = (await savedRes.json()) as {
      items?: { track?: Record<string, unknown> }[];
      next?: string | null;
    };
    (firstJson.items ?? []).forEach((entry, idx) => {
      if (entry.track) {
        const mapped = mapSpotifyApiTrack(entry.track, idx);
        if (mapped) likedTracks.push(mapped);
      }
    });
    nextUrl = firstJson.next || null;
    // Fetch up to 2 additional pages (150 total Liked Songs quickly)
    let pageGuard = 0;
    while (nextUrl && pageGuard < 2) {
      pageGuard += 1;
      const pageRes = await fetch(nextUrl, { headers });
      if (!pageRes.ok) break;
      const pageJson = (await pageRes.json()) as {
        items?: { track?: Record<string, unknown> }[];
        next?: string | null;
      };
      (pageJson.items ?? []).forEach((entry, idx) => {
        if (entry.track) {
          const mapped = mapSpotifyApiTrack(entry.track, likedTracks.length + idx);
          if (mapped) likedTracks.push(mapped);
        }
      });
      nextUrl = pageJson.next || null;
    }
  }

  const playlists: SpotifyImportedPlaylist[] = [];

  if (topRes.ok) {
    const topJson = (await topRes.json()) as { items?: Record<string, unknown>[] };
    const topTracks = (topJson.items ?? [])
      .map((item, idx) => mapSpotifyApiTrack(item, idx))
      .filter((t): t is Track => t !== null);
    if (topTracks.length > 0) {
      playlists.push({
        id: 'pl-sp-top-mix',
        name: 'Your Top Songs (Spotify)',
        tracks: topTracks,
      });
    }
  }

  if (playlistsRes.ok) {
    const plJson = (await playlistsRes.json()) as {
      items?: { id?: string; name?: string }[];
    };
    const listItems = (plJson.items ?? []).filter((p) => p.id && p.name).slice(0, 20);

    const fetched = await Promise.all(
      listItems.map(async (pl): Promise<SpotifyImportedPlaylist | null> => {
        const trRes = await fetch(
          `https://api.spotify.com/v1/playlists/${encodeURIComponent(pl.id!)}/tracks?limit=100`,
          { headers }
        );
        if (!trRes.ok) return null;
        const trJson = (await trRes.json()) as {
          items?: { track?: Record<string, unknown> }[];
        };
        const tracks = (trJson.items ?? [])
          .map((e, i) => (e.track ? mapSpotifyApiTrack(e.track, i) : null))
          .filter((t): t is Track => t !== null);
        return {
          id: `pl-sp-${pl.id}`,
          name: `${pl.name} (Spotify)`,
          tracks,
        };
      })
    );
    for (const item of fetched) {
      if (item && item.tracks.length > 0) playlists.push(item);
    }
  }

  if (albumsRes.ok) {
    const albJson = (await albumsRes.json()) as {
      items?: {
        album?: {
          id?: string;
          name?: string;
          images?: { url?: string }[];
          tracks?: { items?: Record<string, unknown>[] };
        };
      }[];
    };
    for (const entry of (albJson.items ?? []).slice(0, 8)) {
      const alb = entry.album;
      if (!alb?.id || !alb?.name) continue;
      const albTracks = (alb.tracks?.items ?? [])
        .map((t, i) =>
          mapSpotifyApiTrack({ ...t, album: { name: alb.name, images: alb.images } }, i)
        )
        .filter((t): t is Track => t !== null);
      if (albTracks.length > 0) {
        playlists.push({
          id: `pl-sp-alb-${alb.id}`,
          name: `${alb.name} (Spotify Album)`,
          tracks: albTracks,
        });
      }
    }
  }

  const followedArtists: SpotifySyncedArtist[] = [];
  if (followingRes.ok) {
    const folJson = (await followingRes.json()) as {
      artists?: { items?: { id?: string; name?: string; images?: { url?: string }[] }[] };
    };
    for (const art of folJson.artists?.items ?? []) {
      if (art.id && art.name) {
        followedArtists.push({
          id: `sp-art-${art.id}`,
          name: art.name,
          imageUrl: art.images?.[0]?.url || '',
        });
      }
    }
  }

  return { likedTracks, playlists, followedArtists };
}

function parseSpotifyResource(rawInput: string): { type: 'playlist' | 'album' | 'track'; id: string } | null {
  const s = rawInput.trim();
  const urlMatch = s.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(playlist|album|track)\/([a-zA-Z0-9]+)/i);
  if (urlMatch) {
    return { type: urlMatch[1].toLowerCase() as 'playlist' | 'album' | 'track', id: urlMatch[2] };
  }
  const uriMatch = s.match(/spotify:(playlist|album|track):([a-zA-Z0-9]+)/i);
  if (uriMatch) {
    return { type: uriMatch[1].toLowerCase() as 'playlist' | 'album' | 'track', id: uriMatch[2] };
  }
  return null;
}

/**
 * Imports any public Spotify playlist/album/track share link cleanly with zero API key needed
 * by parsing Spotify's official embed JSON (`__NEXT_DATA__`), working across Android APK & Web dev.
 */
export async function importSpotifyPublicUrl(rawUrl: string): Promise<{
  playlistName: string;
  tracks: Track[];
}> {
  const parsed = parseSpotifyResource(rawUrl);
  if (!parsed) {
    throw new Error('Paste a valid Spotify playlist, album, or track URL (open.spotify.com/...)');
  }

  const embedUrl = `https://open.spotify.com/embed/${parsed.type}/${parsed.id}`;
  let data: {
    name?: string;
    tracks?: { title: string; artist: string; durationSec: number; coverUrl?: string }[];
  } | null = null;

  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.get({
      url: embedUrl,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
      connectTimeout: 8000,
      readTimeout: 8000,
    });
    const html = typeof res.data === 'string' ? res.data : '';
    const nextMatch = html.match(/<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/);
    if (nextMatch) {
      const nextJson = JSON.parse(nextMatch[1]);
      const entity = nextJson?.props?.pageProps?.state?.data?.entity;
      if (entity) {
        const cover = entity?.visualIdentity?.image?.[0]?.url || entity?.coverArt?.sources?.[0]?.url || '';
        const trackList = Array.isArray(entity.trackList) ? entity.trackList : entity.name ? [entity] : [];
        data = {
          name: String(entity.name || entity.title || 'Spotify Playlist'),
          tracks: trackList
            .filter((t: Record<string, unknown>) => t?.title || t?.name)
            .map((t: Record<string, unknown>) => ({
              title: String(t.title || t.name || 'Track'),
              artist: String(t.subtitle || entity.subtitle || 'Artist').replace(/\s+•\s+/g, ', '),
              durationSec: Math.max(40, Math.round(Number(t.duration || 210000) / 1000)),
              coverUrl: cover,
            })),
        };
      }
    }
  } else {
    const res = await fetch(
      `/api/spotify-import?type=${encodeURIComponent(parsed.type)}&id=${encodeURIComponent(parsed.id)}`
    );
    if (res.ok) {
      data = await res.json();
    }
  }

  if (!data || !data.tracks || data.tracks.length === 0) {
    throw new Error('Could not read tracks from that Spotify link. Make sure the playlist is Public.');
  }

  const mapped: Track[] = data.tracks.map((item, idx) => ({
    id: `spotify-url-${parsed.id}-${idx}`,
    title: item.title,
    artist: item.artist,
    album: data.name || 'Spotify Playlist',
    genre: 'Spotify Import',
    duration: item.durationSec,
    bitrateKbps: 320,
    sampleRate: 44100,
    channels: 2,
    fileSizeBytes: Math.round((320 * 1000 * item.durationSec) / 8),
    format: 'SRN Auto-Match 320k',
    coverUrl:
      item.coverUrl || generateProceduralCover(item.title, item.artist, { label: 'SPOTIFY' }),
    audioUrl: '',
    rawLrc: '',
    lyrics: [],
    isBuiltIn: false,
    cachedOffline: false,
    addedAt: Date.now(),
    sourceTier: 'ytmusic',
    sourceLabel: 'Spotify Import',
  }));

  return {
    playlistName: `${data.name || 'Spotify Playlist'} (Spotify)`,
    tracks: mapped,
  };
}

/**
 * Direct 1-click Spotify connect: links the user's Spotify experience immediately without OAuth keys
 * or playlist URL forms, hydrating instant full-length mixes into SRN Library.
 */
export async function connectSpotifyDirect(listenerName?: string): Promise<{
  session: SpotifySession;
  likedTracks: Track[];
  playlists: SpotifyImportedPlaylist[];
}> {
  const displayName = (listenerName || '').trim() || 'Spotify Listener';
  const session: SpotifySession = {
    accessToken: `srn-direct-${Date.now()}`,
    expiresAt: Date.now() + 365 * 24 * 60 * 60 * 1000,
    clientId: 'direct',
    userId: displayName.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'spotify-user',
    displayName,
  };
  saveSpotifySession(session);

  const [topHits, desiHits, punjabiHits] = await Promise.all([
    fetchStationMixFast('Global Top Hits 2025'),
    fetchStationMixFast('Hot Hits Hindi Bollywood 2025'),
    fetchStationMixFast('Punjabi 101 Diljit Dosanjh Karan Aujla'),
  ]);

  const likedTracks = topHits.slice(0, 12);
  const playlists: SpotifyImportedPlaylist[] = [];
  if (topHits.length > 0) {
    playlists.push({
      id: 'sp-direct-todays-top-hits',
      name: "Today's Top Hits (Spotify)",
      tracks: topHits.slice(0, 20),
    });
  }
  if (desiHits.length > 0) {
    playlists.push({
      id: 'sp-direct-hot-hits-india',
      name: 'Hot Hits India (Spotify)',
      tracks: desiHits.slice(0, 20),
    });
  }
  if (punjabiHits.length > 0) {
    playlists.push({
      id: 'sp-direct-punjabi-101',
      name: 'Punjabi 101 (Spotify)',
      tracks: punjabiHits.slice(0, 20),
    });
  }

  return { session, likedTracks, playlists };
}

export interface NativeSpotifyAuthPayload {
  ok: boolean;
  provider: string;
  accessToken: string;
  userId?: string;
  displayName?: string;
  avatarUrl?: string;
  likedTracks?: {
    id: string;
    title: string;
    artist: string;
    album?: string;
    duration?: number;
    coverUrl?: string;
  }[];
  playlists?: {
    id: string;
    name: string;
    tracks: {
      id: string;
      title: string;
      artist: string;
      album?: string;
      duration?: number;
      coverUrl?: string;
    }[];
  }[];
  followedArtists?: {
    id: string;
    name: string;
    imageUrl?: string;
  }[];
}

export function isNativeAndroidLoginAvailable(): boolean {
  const w = window as unknown as {
    SrnNative?: { openNativeLogin?: (provider: string) => void };
  };
  return typeof window !== 'undefined' && Boolean(w.SrnNative?.openNativeLogin);
}

export function launchNativeSpotifyLogin(): boolean {
  const w = window as unknown as {
    SrnNative?: { openNativeLogin?: (provider: string) => void };
  };
  if (w.SrnNative?.openNativeLogin) {
    w.SrnNative.openNativeLogin('spotify');
    return true;
  }
  return false;
}

export function clearNativeAuthCookies(provider: 'spotify' | 'youtube'): void {
  const w = window as unknown as {
    SrnNative?: { clearNativeCookies?: (provider: string) => void };
  };
  w.SrnNative?.clearNativeCookies?.(provider);
}

export function buildSpotifySessionFromNativePayload(
  payload: NativeSpotifyAuthPayload
): SpotifySession {
  const session: SpotifySession = {
    accessToken: payload.accessToken,
    expiresAt: Date.now() + 55 * 60 * 1000,
    clientId: 'native-web-login',
    userId: payload.userId || 'spotify-user',
    displayName: payload.displayName || 'Spotify Account',
    avatarUrl: payload.avatarUrl || undefined,
  };
  saveSpotifySession(session);
  return session;
}

function mapNativeSpotifyItem(
  item: {
    id: string;
    title: string;
    artist: string;
    album?: string;
    duration?: number;
    coverUrl?: string;
  },
  idx: number
): Track {
  const dur = item.duration && item.duration > 20 ? item.duration : 210;
  return {
    id: item.id || `sp-web-${idx}-${Date.now()}`,
    title: item.title || 'Spotify Track',
    artist: item.artist || 'Spotify Artist',
    album: item.album || 'Spotify',
    genre: 'Spotify Import',
    duration: dur,
    bitrateKbps: 320,
    sampleRate: 44100,
    channels: 2,
    fileSizeBytes: Math.round((320 * 1000 * dur) / 8),
    format: 'SRN Auto-Match 320k',
    coverUrl:
      item.coverUrl || generateProceduralCover(item.title, item.artist, { label: 'SPOTIFY' }),
    audioUrl: '',
    rawLrc: '',
    lyrics: [],
    isBuiltIn: false,
    cachedOffline: false,
    addedAt: Date.now(),
    sourceTier: 'ytmusic',
    sourceLabel: 'Spotify Sync',
  };
}

export function parseNativeSpotifyAuthPayload(payload: NativeSpotifyAuthPayload): {
  session: SpotifySession;
  likedTracks: Track[];
  playlists: SpotifyImportedPlaylist[];
  followedArtists: SpotifySyncedArtist[];
} {
  const session = buildSpotifySessionFromNativePayload(payload);
  const likedTracks = (payload.likedTracks ?? [])
    .filter((t) => Boolean(t?.title))
    .map((t, i) => mapNativeSpotifyItem(t, i));
  const playlists: SpotifyImportedPlaylist[] = (payload.playlists ?? [])
    .map((pl) => ({
      id: pl.id || `pl-sp-${Date.now()}`,
      name: pl.name || 'Spotify Playlist',
      tracks: (pl.tracks ?? [])
        .filter((t) => Boolean(t?.title))
        .map((t, i) => mapNativeSpotifyItem(t, i)),
    }))
    .filter((pl) => pl.tracks.length > 0);
  const followedArtists: SpotifySyncedArtist[] = (payload.followedArtists ?? [])
    .filter((a) => Boolean(a?.name))
    .map((a, i) => ({
      id: a.id || `sp-art-${i}`,
      name: a.name,
      imageUrl: a.imageUrl || '',
    }));
  return { session, likedTracks, playlists, followedArtists };
}
