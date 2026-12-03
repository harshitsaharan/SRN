import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Track } from '../types/music';
import { generateProceduralCover } from '../utils/artworkEngine';
import { fetchStationMixFast } from './ytMusicCatalog';

const YT_SESSION_KEY = 'srn_ytmusic_session_v1';
const YT_PKCE_VERIFIER_KEY = 'srn_yt_pkce_verifier';
const YT_CLIENT_ID_KEY = 'srn_yt_client_id';

const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://pipedapi.in.projectsegfau.lt',
  'https://api.piped.private.coffee',
];

const INVIDIOUS_INSTANCES = [
  'https://inv.nadeko.net',
  'https://invidious.fdn.fr',
  'https://invidious.nerdvpn.de',
];

export interface YtMusicSession {
  mode: 'oauth' | 'channel' | 'quick';
  accessToken?: string;
  clientId?: string;
  channelId?: string;
  handle?: string;
  displayName: string;
  avatarUrl?: string;
  expiresAt: number;
}

export interface YtImportedPlaylist {
  id: string;
  name: string;
  tracks: Track[];
}

export interface YtSyncedArtist {
  id: string;
  name: string;
  imageUrl: string;
}

export function getSavedYtClientId(): string {
  try {
    return localStorage.getItem(YT_CLIENT_ID_KEY) || '';
  } catch {
    return '';
  }
}

export function saveYtClientId(clientId: string): void {
  try {
    localStorage.setItem(YT_CLIENT_ID_KEY, clientId.trim());
  } catch {}
}

export function loadYtSession(): YtMusicSession | null {
  try {
    const raw = localStorage.getItem(YT_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as YtMusicSession;
    return parsed?.displayName ? parsed : null;
  } catch {
    return null;
  }
}

export function saveYtSession(session: YtMusicSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(YT_SESSION_KEY);
    } else {
      localStorage.setItem(YT_SESSION_KEY, JSON.stringify(session));
    }
  } catch {}
}

async function getJsonCrossPlatform<T = unknown>(
  url: string,
  headers?: Record<string, string>,
  timeoutMs = 6000
): Promise<T | null> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await CapacitorHttp.get({
        url,
        headers: {
          Accept: 'application/json, text/plain, */*',
          ...(headers ?? {}),
        },
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
      });
      if (res.status < 200 || res.status >= 300) return null;
      return typeof res.data === 'string' ? (JSON.parse(res.data) as T) : (res.data as T);
    } catch {
      return null;
    }
  }
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(tid);
  }
}

function generateRandomVerifier(length = 64): string {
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

export function getYtRedirectUri(): string {
  if (typeof window === 'undefined') return 'http://localhost:5173/';
  return `${window.location.origin}${window.location.pathname}`;
}

export async function startYtOAuthPkce(clientId: string): Promise<void> {
  const clean = clientId.trim();
  if (!clean) throw new Error('Google OAuth Client ID is required');
  saveYtClientId(clean);

  const verifier = generateRandomVerifier(64);
  const challenge = await sha256Base64Url(verifier);
  try {
    localStorage.setItem(YT_PKCE_VERIFIER_KEY, verifier);
  } catch {}

  const params = new URLSearchParams({
    client_id: clean,
    redirect_uri: getYtRedirectUri(),
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/youtube.readonly',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    access_type: 'online',
    include_granted_scopes: 'true',
    state: 'srn-yt-pkce',
  });

  window.location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
}

export async function completeYtPkceCallbackIfPresent(): Promise<YtMusicSession | null> {
  if (typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || state !== 'srn-yt-pkce') return null;

  url.searchParams.delete('code');
  url.searchParams.delete('state');
  url.searchParams.delete('scope');
  window.history.replaceState({}, '', url.toString());

  let verifier = '';
  let clientId = '';
  try {
    verifier = localStorage.getItem(YT_PKCE_VERIFIER_KEY) || '';
    clientId = localStorage.getItem(YT_CLIENT_ID_KEY) || '';
    localStorage.removeItem(YT_PKCE_VERIFIER_KEY);
  } catch {}
  if (!verifier || !clientId) return null;

  const body = new URLSearchParams({
    client_id: clientId,
    code,
    code_verifier: verifier,
    grant_type: 'authorization_code',
    redirect_uri: getYtRedirectUri(),
  });

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!tokenRes.ok) return null;
  const tokenJson = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!tokenJson.access_token) return null;

  return connectYtWithAccessToken(tokenJson.access_token, clientId, tokenJson.expires_in);
}

export async function connectYtWithAccessToken(
  accessToken: string,
  clientId = '',
  expiresInSec = 3600
): Promise<YtMusicSession> {
  const clean = accessToken.replace(/^Bearer\s+/i, '').trim();
  if (!clean) throw new Error('Enter a valid Google / YouTube OAuth access token');

  const chData = await getJsonCrossPlatform<{
    items?: {
      id?: string;
      snippet?: {
        title?: string;
        customUrl?: string;
        thumbnails?: { high?: { url?: string }; default?: { url?: string } };
      };
    }[];
  }>('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
    Authorization: `Bearer ${clean}`,
  });

  const ch = chData?.items?.[0];
  if (!chData || !chData.items) {
    throw new Error('Could not authorize YouTube Music token (check scope youtube.readonly)');
  }

  const session: YtMusicSession = {
    mode: 'oauth',
    accessToken: clean,
    clientId: clientId || getSavedYtClientId() || 'token',
    channelId: ch?.id,
    handle: ch?.snippet?.customUrl,
    displayName: ch?.snippet?.title || 'YouTube Music Listener',
    avatarUrl: ch?.snippet?.thumbnails?.high?.url || ch?.snippet?.thumbnails?.default?.url,
    expiresAt: Date.now() + expiresInSec * 1000,
  };
  saveYtSession(session);
  return session;
}

function mapYtItemToTrack(
  videoId: string,
  title: string,
  artist: string,
  coverUrl: string,
  duration = 215,
  album = 'YouTube Music'
): Track {
  return {
    id: `yt-${videoId}`,
    title: title || 'YouTube Track',
    artist: artist || 'YouTube Music',
    album,
    genre: 'YouTube Music',
    duration: duration > 25 ? duration : 215,
    bitrateKbps: 320,
    sampleRate: 48000,
    channels: 2,
    fileSizeBytes: Math.round((256 * 1000 * (duration > 25 ? duration : 215)) / 8),
    format: 'YouTube Music High Clarity',
    coverUrl:
      coverUrl ||
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` ||
      generateProceduralCover(title, artist, { label: 'YT MUSIC' }),
    audioUrl: '',
    ytVideoId: videoId,
    rawLrc: '',
    lyrics: [],
    isBuiltIn: false,
    cachedOffline: false,
    addedAt: Date.now(),
    sourceTier: 'ytmusic',
    sourceLabel: 'YouTube Music Sync',
  };
}

export async function syncYtAccountLibrary(session: YtMusicSession): Promise<{
  likedTracks: Track[];
  playlists: YtImportedPlaylist[];
  followedArtists: YtSyncedArtist[];
}> {
  if (session.mode === 'quick') {
    const q = await connectYtMusicQuick(session.displayName);
    return { likedTracks: q.likedTracks, playlists: q.playlists, followedArtists: [] };
  }
  if (session.mode === 'channel' && (session.channelId || session.handle)) {
    const ch = await syncYtChannelByHandle(session.handle || session.channelId || session.displayName);
    return { likedTracks: [], playlists: ch.playlists, followedArtists: [] };
  }
  if (!session.accessToken) {
    throw new Error('Reconnect your YouTube Music account to sync playlists.');
  }

  const headers = { Authorization: `Bearer ${session.accessToken}` };

  const [plJson, likedJson, subsJson] = await Promise.all([
    getJsonCrossPlatform<{
      items?: { id?: string; snippet?: { title?: string } }[];
    }>('https://www.googleapis.com/youtube/v3/playlists?part=snippet&mine=true&maxResults=25', headers),
    getJsonCrossPlatform<{
      items?: {
        snippet?: {
          title?: string;
          videoOwnerChannelTitle?: string;
          thumbnails?: { high?: { url?: string }; medium?: { url?: string } };
          resourceId?: { videoId?: string };
        };
      }[];
    }>('https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&playlistId=LL&maxResults=50', headers),
    getJsonCrossPlatform<{
      items?: {
        snippet?: {
          title?: string;
          resourceId?: { channelId?: string };
          thumbnails?: { high?: { url?: string }; default?: { url?: string } };
        };
      }[];
    }>('https://www.googleapis.com/youtube/v3/subscriptions?part=snippet&mine=true&maxResults=50', headers),
  ]);

  const likedTracks: Track[] = (likedJson?.items ?? [])
    .map((item) => {
      const vid = item.snippet?.resourceId?.videoId;
      if (!vid || !item.snippet?.title) return null;
      return mapYtItemToTrack(
        vid,
        item.snippet.title,
        (item.snippet.videoOwnerChannelTitle || 'Artist').replace(/ - Topic$/i, ''),
        item.snippet.thumbnails?.high?.url || item.snippet.thumbnails?.medium?.url || '',
        220,
        'Liked Music (YT)'
      );
    })
    .filter((t): t is Track => t !== null);

  const playlists: YtImportedPlaylist[] = [];
  const rawPlaylists = (plJson?.items ?? []).filter((p) => p.id && p.snippet?.title).slice(0, 15);
  await Promise.all(
    rawPlaylists.map(async (pl) => {
      const itemsRes = await getJsonCrossPlatform<{
        items?: {
          snippet?: {
            title?: string;
            videoOwnerChannelTitle?: string;
            thumbnails?: { high?: { url?: string }; medium?: { url?: string } };
            resourceId?: { videoId?: string };
          };
        }[];
      }>(
        `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&playlistId=${encodeURIComponent(
          pl.id!
        )}&maxResults=50`,
        headers
      );
      const tracks = (itemsRes?.items ?? [])
        .map((it) => {
          const vid = it.snippet?.resourceId?.videoId;
          if (!vid || !it.snippet?.title) return null;
          return mapYtItemToTrack(
            vid,
            it.snippet.title,
            (it.snippet.videoOwnerChannelTitle || 'Artist').replace(/ - Topic$/i, ''),
            it.snippet.thumbnails?.high?.url || it.snippet.thumbnails?.medium?.url || '',
            220,
            pl.snippet?.title || 'YT Music Playlist'
          );
        })
        .filter((t): t is Track => t !== null);
      if (tracks.length > 0) {
        playlists.push({
          id: `pl-yt-${pl.id}`,
          name: `${pl.snippet?.title} (YT Music)`,
          tracks,
        });
      }
    })
  );

  const followedArtists: YtSyncedArtist[] = (subsJson?.items ?? [])
    .filter((s) => s.snippet?.title)
    .map((s, i) => ({
      id: `yt-sub-${s.snippet?.resourceId?.channelId || i}`,
      name: (s.snippet?.title || '').replace(/ - Topic$/i, ''),
      imageUrl:
        s.snippet?.thumbnails?.high?.url || s.snippet?.thumbnails?.default?.url || '',
    }));

  return { likedTracks, playlists, followedArtists };
}

function extractYtPlaylistId(raw: string): string | null {
  const s = raw.trim();
  const match = s.match(/[?&]list=([a-zA-Z0-9_-]+)/);
  if (match) return match[1];
  if (/^(PL|OLAK5uy_|RD|UU|FL)[a-zA-Z0-9_-]{8,}$/.test(s)) return s;
  return null;
}

/**
 * Imports any public YouTube Music or YouTube Playlist URL without requiring API keys.
 */
export async function importYtMusicPlaylistUrl(rawUrl: string): Promise<{
  playlistName: string;
  tracks: Track[];
}> {
  const listId = extractYtPlaylistId(rawUrl);
  if (!listId) {
    throw new Error('Paste a valid YouTube / YouTube Music playlist URL (?list=...)');
  }

  for (const instance of PIPED_INSTANCES) {
    const data = await getJsonCrossPlatform<{
      name?: string;
      relatedStreams?: {
        url?: string;
        title?: string;
        uploaderName?: string;
        duration?: number;
        thumbnail?: string;
      }[];
    }>(`${instance}/playlists/${encodeURIComponent(listId)}`);

    const items = Array.isArray(data?.relatedStreams) ? data.relatedStreams : [];
    if (items.length > 0) {
      const tracks = items
        .map((it) => {
          const idMatch = (it.url || '').match(/[?&]v=([a-zA-Z0-9_-]{11})/);
          const vid = idMatch?.[1];
          if (!vid || !it.title) return null;
          return mapYtItemToTrack(
            vid,
            it.title,
            (it.uploaderName || 'YouTube Music').replace(/ - Topic$/i, ''),
            it.thumbnail || '',
            Number(it.duration) || 215,
            data?.name || 'YT Music Playlist'
          );
        })
        .filter((t): t is Track => t !== null);
      if (tracks.length > 0) {
        return {
          playlistName: `${data?.name || 'YouTube Playlist'} (YT Music)`,
          tracks,
        };
      }
    }
  }

  for (const instance of INVIDIOUS_INSTANCES) {
    const data = await getJsonCrossPlatform<{
      title?: string;
      videos?: {
        videoId?: string;
        title?: string;
        author?: string;
        lengthSeconds?: number;
        videoThumbnails?: { url?: string }[];
      }[];
    }>(`${instance}/api/v1/playlists/${encodeURIComponent(listId)}`);

    const items = Array.isArray(data?.videos) ? data.videos : [];
    if (items.length > 0) {
      const tracks = items
        .filter((v) => v.videoId && v.title)
        .map((v) =>
          mapYtItemToTrack(
            v.videoId!,
            v.title!,
            (v.author || 'YouTube Music').replace(/ - Topic$/i, ''),
            v.videoThumbnails?.[0]?.url || '',
            Number(v.lengthSeconds) || 215,
            data?.title || 'YT Music Playlist'
          )
        );
      if (tracks.length > 0) {
        return {
          playlistName: `${data?.title || 'YouTube Playlist'} (YT Music)`,
          tracks,
        };
      }
    }
  }

  throw new Error('Could not read tracks from that YouTube playlist. Make sure it is Unlisted or Public.');
}

/**
 * Syncs a YouTube / YT Music Channel (@handle or channel name) without API keys.
 */
export async function syncYtChannelByHandle(rawHandle: string): Promise<{
  session: YtMusicSession;
  playlists: YtImportedPlaylist[];
}> {
  const clean = rawHandle.trim();
  if (!clean) throw new Error('Enter your YouTube @handle or channel name');

  let channelName = clean.replace(/^@/, '');
  let channelAvatar = '';
  let channelId = '';

  for (const instance of PIPED_INSTANCES) {
    const data = await getJsonCrossPlatform<{
      items?: {
        url?: string;
        name?: string;
        thumbnail?: string;
      }[];
    }>(`${instance}/search?q=${encodeURIComponent(clean)}&filter=channels`);
    const ch = data?.items?.[0];
    if (ch?.url) {
      channelId = ch.url.replace(/^\/channel\//, '').split('/')[0];
      channelName = ch.name || channelName;
      channelAvatar = ch.thumbnail || '';
      break;
    }
  }

  // Pull top channel songs & mixes into Library immediately
  const channelTracks = await fetchStationMixFast(`${channelName} Official Audio`);
  const playlists: YtImportedPlaylist[] = [];
  if (channelTracks.length > 0) {
    playlists.push({
      id: `pl-yt-ch-${channelId || channelName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name: `${channelName} Mix (YT Music)`,
      tracks: channelTracks.slice(0, 24),
    });
  }

  const session: YtMusicSession = {
    mode: 'channel',
    channelId: channelId || undefined,
    handle: clean.startsWith('@') ? clean : `@${channelName.toLowerCase().replace(/\s+/g, '')}`,
    displayName: channelName,
    avatarUrl: channelAvatar || undefined,
    expiresAt: Date.now() + 180 * 24 * 60 * 60 * 1000,
  };
  saveYtSession(session);
  return { session, playlists };
}

export async function connectYtMusicQuick(listenerName?: string): Promise<{
  session: YtMusicSession;
  likedTracks: Track[];
  playlists: YtImportedPlaylist[];
}> {
  const displayName = (listenerName || '').trim() || 'YT Music Listener';
  const session: YtMusicSession = {
    mode: 'quick',
    displayName,
    expiresAt: Date.now() + 365 * 24 * 60 * 60 * 1000,
  };
  saveYtSession(session);

  const [supermix, bollywood, punjabi] = await Promise.all([
    fetchStationMixFast('YouTube Music Top Global Hits 2025'),
    fetchStationMixFast('Latest Hindi Songs 2025 Supermix'),
    fetchStationMixFast('Top Punjabi Songs 2025 Mix'),
  ]);

  const playlists: YtImportedPlaylist[] = [];
  if (supermix.length > 0) {
    playlists.push({
      id: 'pl-yt-supermix',
      name: 'My Supermix (YT Music)',
      tracks: supermix.slice(0, 20),
    });
  }
  if (bollywood.length > 0) {
    playlists.push({
      id: 'pl-yt-bollywood',
      name: 'Desi Replay Mix (YT Music)',
      tracks: bollywood.slice(0, 20),
    });
  }
  if (punjabi.length > 0) {
    playlists.push({
      id: 'pl-yt-punjabi',
      name: 'Punjabi Fire (YT Music)',
      tracks: punjabi.slice(0, 20),
    });
  }

  return {
    session,
    likedTracks: supermix.slice(0, 12),
    playlists,
  };
}

export interface NativeYtAuthPayload {
  ok: boolean;
  provider: string;
  displayName?: string;
  handle?: string;
  avatarUrl?: string;
  likedTracks?: { videoId: string; title: string; artist: string; coverUrl?: string; album?: string }[];
  playlists?: {
    id: string;
    name: string;
    tracks: { videoId: string; title: string; artist: string; coverUrl?: string; album?: string }[];
  }[];
  followedArtists?: { id: string; name: string; imageUrl?: string }[];
}

export function launchNativeYtLogin(): boolean {
  const w = window as unknown as {
    SrnNative?: { openNativeLogin?: (provider: string) => void };
  };
  if (w.SrnNative?.openNativeLogin) {
    w.SrnNative.openNativeLogin('youtube');
    return true;
  }
  return false;
}

export function parseNativeYtAuthPayload(payload: NativeYtAuthPayload): {
  session: YtMusicSession;
  likedTracks: Track[];
  playlists: YtImportedPlaylist[];
  followedArtists: YtSyncedArtist[];
} {
  const session: YtMusicSession = {
    mode: 'channel',
    displayName: payload.displayName || 'YouTube Music Account',
    handle: payload.handle || undefined,
    avatarUrl: payload.avatarUrl || undefined,
    expiresAt: Date.now() + 90 * 24 * 60 * 60 * 1000,
  };
  saveYtSession(session);

  const likedTracks: Track[] = (payload.likedTracks ?? [])
    .filter((t) => Boolean(t.videoId && t.title))
    .map((t) =>
      mapYtItemToTrack(
        t.videoId,
        t.title,
        t.artist,
        t.coverUrl || '',
        220,
        t.album || 'Your Likes (YT Music)'
      )
    );

  const playlists: YtImportedPlaylist[] = (payload.playlists ?? [])
    .map((pl) => ({
      id: pl.id || `pl-yt-${Date.now()}`,
      name: pl.name || 'YouTube Music Playlist',
      tracks: (pl.tracks ?? [])
        .filter((t) => Boolean(t.videoId && t.title))
        .map((t) =>
          mapYtItemToTrack(t.videoId, t.title, t.artist, t.coverUrl || '', 220, pl.name)
        ),
    }))
    .filter((pl) => pl.tracks.length > 0);

  const followedArtists: YtSyncedArtist[] = (payload.followedArtists ?? [])
    .filter((a) => Boolean(a.name))
    .map((a, idx) => ({
      id: a.id || `yt-art-${idx}`,
      name: a.name,
      imageUrl: a.imageUrl || '',
    }));

  return { session, likedTracks, playlists, followedArtists };
}
