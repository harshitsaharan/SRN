import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Track } from '../types/music';
import { generateProceduralCover } from '../utils/artworkEngine';
import { decryptSaavnMediaUrl } from '../utils/saavnCrypto';

export interface ArtistMatch {
  id: string;
  name: string;
  imageUrl: string;
  token?: string;
}

export interface CatalogSearchResult {
  tracks: Track[];
  totalAvailable: number;
  artists: ArtistMatch[];
  nextPage: number;
  hasMore: boolean;
}

const artistTokenById = new Map<string, string>();

// In-memory resolved direct audio stream cache (with 20 min TTL for signed CDN URLs)
const STREAM_CACHE_TTL_MS = 20 * 60 * 1000;
const resolvedStreamCache = new Map<string, { url: string; expiresAt: number }>();
const inFlightStreamResolutions = new Map<string, Promise<string | null>>();

const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://pipedapi.in.projectsegfau.lt',
  'https://api.piped.private.coffee',
  'https://pipedapi.darkness.services',
];

const INVIDIOUS_INSTANCES = [
  'https://inv.nadeko.net',
  'https://invidious.fdn.fr',
  'https://invidious.nerdvpn.de',
  'https://yewtu.be',
];

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function upgradeArtworkUrl(rawUrl: string): string {
  if (!rawUrl) return '';
  return rawUrl
    .replace(/^http:\/\//i, 'https://')
    .replace(/([_-])(?:50x50|150x150)(\.(?:jpg|jpeg|png|webp))/i, '$1500x500$2');
}

function extractPermaToken(permaUrl?: string): string | undefined {
  if (!permaUrl) return undefined;
  const parts = permaUrl.split('/').filter(Boolean);
  return parts[parts.length - 1];
}

function makeTimeoutSignal(timeoutMs: number, externalSignal?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), timeoutMs);
  const onExternalAbort = () => ctrl.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      ctrl.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  return {
    signal: ctrl.signal,
    cleanup: () => {
      clearTimeout(tid);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

async function httpGetJson<T = unknown>(
  url: string,
  timeoutMs = 5000,
  externalSignal?: AbortSignal,
  headers?: Record<string, string>
): Promise<T | null> {
  if (externalSignal?.aborted) return null;

  if (Capacitor.isNativePlatform()) {
    let abortHandler: (() => void) | null = null;
    try {
      const abortPromise = externalSignal
        ? new Promise<null>((resolve) => {
            if (externalSignal.aborted) resolve(null);
            abortHandler = () => resolve(null);
            externalSignal.addEventListener('abort', abortHandler, { once: true });
          })
        : null;

      const reqPromise = CapacitorHttp.get({
        url,
        headers: {
          'User-Agent': MOBILE_UA,
          Accept: 'application/json, text/plain, */*',
          ...(headers ?? {}),
        },
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
      });

      const res = abortPromise
        ? await Promise.race([reqPromise, abortPromise])
        : await reqPromise;

      if (!res || externalSignal?.aborted) return null;
      if (res.status < 200 || res.status >= 300) return null;
      if (typeof res.data === 'string') {
        return JSON.parse(res.data) as T;
      }
      return (res.data as T) ?? null;
    } catch {
      return null;
    } finally {
      if (abortHandler && externalSignal) {
        externalSignal.removeEventListener('abort', abortHandler);
      }
    }
  }

  const { signal, cleanup } = makeTimeoutSignal(timeoutMs, externalSignal);
  try {
    const res = await fetch(url, { signal, headers });
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('json')) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    cleanup();
  }
}

async function fetchJioSaavnDirect(
  params: Record<string, string>,
  externalSignal?: AbortSignal
): Promise<Record<string, unknown> | null> {
  const qs = new URLSearchParams(params).toString();
  if (Capacitor.isNativePlatform()) {
    return httpGetJson<Record<string, unknown>>(
      `https://www.jiosaavn.com/api.php?${qs}`,
      5500,
      externalSignal
    );
  }
  return httpGetJson<Record<string, unknown>>(`/api/saavn?${qs}`, 5500, externalSignal);
}

function mapDirectSaavnSongToTrack(
  song: Record<string, unknown>,
  idx: number,
  tagHint: string
): Track | null {
  const more = (song.more_info as Record<string, unknown> | undefined) ?? undefined;
  const encryptedUrl = String(
    song.encrypted_media_url || more?.encrypted_media_url || ''
  ).trim();
  const has320 = String(song['320kbps'] ?? more?.['320kbps'] ?? 'true') !== 'false';
  const decrypted = decryptSaavnMediaUrl(encryptedUrl, has320);
  const preview = String(song.media_preview_url || more?.media_preview_url || '')
    .replace(/^http:\/\//i, 'https://')
    .trim();
  const audioUrl = decrypted || preview;
  if (!audioUrl) return null;

  const title = decodeHtmlEntities(String(song.song || song.title || song.name || 'Unknown Title'));

  const artistMapObj = more?.artistMap as
    | { primary_artists?: { name: string }[]; artists?: { name: string }[] }
    | undefined;
  const mappedArtists =
    artistMapObj?.primary_artists?.map((a) => a.name).filter(Boolean) ||
    artistMapObj?.artists?.map((a) => a.name).filter(Boolean) ||
    [];
  const artist = decodeHtmlEntities(
    mappedArtists.join(', ') ||
      String(song.primary_artists || song.singers || more?.music || 'Artist')
  );

  const album = decodeHtmlEntities(String(song.album || more?.album || 'Single'));
  const rawDur = Number(song.duration || more?.duration || 0);
  const dur = rawDur > 30 ? rawDur : 220;

  const rawImg = upgradeArtworkUrl(String(song.image || ''));
  const coverUrl =
    rawImg || generateProceduralCover(title, artist, { label: decrypted ? '320 KBPS' : 'PREVIEW' });

  return {
    id: `saavn-${String(song.id || `${idx}-${tagHint}`)}`,
    title,
    artist,
    album,
    genre: 'Online Stream',
    duration: dur,
    bitrateKbps: decrypted ? (has320 ? 320 : 160) : 96,
    sampleRate: 44100,
    channels: 2,
    fileSizeBytes: Math.round(((decrypted ? (has320 ? 320 : 160) : 96) * 1000 * dur) / 8),
    format: decrypted ? (has320 ? 'AAC / MP4 320k' : 'AAC / MP4 160k') : 'AAC Preview',
    coverUrl,
    audioUrl,
    rawLrc: '',
    lyrics: [],
    isBuiltIn: false,
    cachedOffline: false,
    addedAt: Date.now(),
    sourceTier: 'ytmusic',
    sourceLabel: decrypted ? 'Full-Length 320kbps' : 'Online Stream',
  };
}

function mapLegacySaavnSongToTrack(
  song: Record<string, unknown>,
  idx: number,
  tagHint: string
): Track | null {
  const dl = Array.isArray(song.downloadUrl)
    ? (song.downloadUrl as { url?: string; link?: string }[])
    : [];
  const audioUrl = dl[dl.length - 1]?.url || dl[dl.length - 1]?.link || '';
  if (!audioUrl) return null;

  const title = decodeHtmlEntities(String(song.name || song.title || 'Unknown Title'));
  const artistsObj = song.artists as { primary?: { name: string }[] } | undefined;
  const artist = decodeHtmlEntities(
    artistsObj?.primary?.map((a) => a.name).join(', ') ||
      String(song.primaryArtists || 'Artist')
  );
  const albumObj = song.album as { name?: string } | string | undefined;
  const album = decodeHtmlEntities(
    typeof albumObj === 'string' ? albumObj : albumObj?.name || 'Single'
  );
  const dur = Number(song.duration) > 30 ? Number(song.duration) : 220;
  const imgs = Array.isArray(song.image) ? (song.image as { url?: string; link?: string }[]) : [];
  const coverUrl =
    upgradeArtworkUrl(imgs[imgs.length - 1]?.url || imgs[imgs.length - 1]?.link || '') ||
    generateProceduralCover(title, artist, { label: '320 KBPS' });

  return {
    id: `saavn-${String(song.id || `${idx}-${tagHint}`)}`,
    title,
    artist,
    album,
    genre: 'Online Stream',
    duration: dur,
    bitrateKbps: 320,
    sampleRate: 44100,
    channels: 2,
    fileSizeBytes: Math.round((320 * 1000 * dur) / 8),
    format: 'AAC / MP4 320k',
    coverUrl,
    audioUrl: audioUrl.replace(/^http:\/\//i, 'https://'),
    rawLrc: '',
    lyrics: [],
    isBuiltIn: false,
    cachedOffline: false,
    addedAt: Date.now(),
    sourceTier: 'ytmusic',
    sourceLabel: 'Full-Length 320kbps',
  };
}

async function fetchSaavnSongsPage(
  cleanQuery: string,
  page: number,
  limit = 40,
  signal?: AbortSignal
): Promise<{ tracks: Track[]; total: number }> {
  if (signal?.aborted) return { tracks: [], total: 0 };

  const direct = await fetchJioSaavnDirect(
    {
      __call: 'search.getResults',
      p: String(page),
      q: cleanQuery,
      _format: 'json',
      _marker: '0',
      ctx: 'web6dot0',
      n: String(limit),
    },
    signal
  );
  if (direct && Array.isArray(direct.results)) {
    const total = Number(direct.total || direct.results.length || 0);
    const tracks = (direct.results as Record<string, unknown>[])
      .map((song, idx) => mapDirectSaavnSongToTrack(song, idx, `${cleanQuery.slice(0, 8)}-p${page}`))
      .filter((t): t is Track => t !== null);
    if (tracks.length > 0) return { tracks, total };
  }

  if (signal?.aborted) return { tracks: [], total: 0 };
  const json = await httpGetJson<{ data?: { results?: Record<string, unknown>[]; total?: number }; results?: Record<string, unknown>[] }>(
    `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(cleanQuery)}&page=${page}&limit=${limit}`,
    4500,
    signal
  );
  const list = json?.data?.results || json?.results || [];
  const total = Number(json?.data?.total || list.length || 0);
  if (Array.isArray(list)) {
    const tracks = list
      .map((song, idx) => mapLegacySaavnSongToTrack(song, idx, `${cleanQuery.slice(0, 8)}-p${page}`))
      .filter((t): t is Track => t !== null);
    if (tracks.length > 0) return { tracks, total };
  }

  return { tracks: [], total: 0 };
}

export async function searchMatchingArtists(
  cleanQuery: string,
  limit = 4,
  signal?: AbortSignal
): Promise<ArtistMatch[]> {
  if (signal?.aborted) return [];

  const direct = await fetchJioSaavnDirect(
    {
      __call: 'search.getArtistResults',
      q: cleanQuery,
      _format: 'json',
      _marker: '0',
      ctx: 'web6dot0',
      n: String(limit),
    },
    signal
  );
  if (direct && Array.isArray(direct.results)) {
    const mapped = (direct.results as Record<string, unknown>[])
      .filter((a) => a?.id && a?.name)
      .map((a) => {
        const id = String(a.id);
        const name = decodeHtmlEntities(String(a.name));
        const token = extractPermaToken(String(a.perma_url || ''));
        if (token) artistTokenById.set(id, token);
        const img = upgradeArtworkUrl(String(a.image || ''));
        return {
          id,
          name,
          token,
          imageUrl: img || generateProceduralCover(name, 'Artist', { label: 'ARTIST' }),
        };
      });
    if (mapped.length > 0) return mapped;
  }

  const json = await httpGetJson<{ data?: { results?: Record<string, unknown>[] } }>(
    `https://saavn.sumit.co/api/search/artists?query=${encodeURIComponent(cleanQuery)}&limit=${limit}`,
    4000,
    signal
  );
  const list = json?.data?.results || [];
  if (!Array.isArray(list)) return [];
  return list
    .filter((a) => a?.id && a?.name)
    .map((a) => {
      const imgs = Array.isArray(a.image) ? (a.image as { url?: string }[]) : [];
      const imageUrl =
        upgradeArtworkUrl(imgs[imgs.length - 1]?.url || '') ||
        generateProceduralCover(String(a.name), 'Artist', { label: 'ARTIST' });
      return {
        id: String(a.id),
        name: decodeHtmlEntities(String(a.name)),
        imageUrl,
      };
    });
}

export async function fetchArtistDiscographyBatch(
  artistId: string,
  artistName: string,
  startPage = 0,
  batchPages = 5,
  artistToken?: string,
  signal?: AbortSignal
): Promise<{
  tracks: Track[];
  totalAvailable: number;
  nextPage: number;
  hasMore: boolean;
  usedSearchFallback?: boolean;
}> {
  const resolvedToken = artistToken || artistTokenById.get(artistId);
  const seen = new Set<string>();
  const tracks: Track[] = [];
  let totalAvailable = 0;

  if (resolvedToken && !signal?.aborted) {
    const direct = await fetchJioSaavnDirect(
      {
        __call: 'webapi.get',
        token: resolvedToken,
        type: 'artist',
        p: String(startPage),
        n_song: '50',
        api_version: '4',
        _format: 'json',
        _marker: '0',
        ctx: 'web6dot0',
      },
      signal
    );

    const topSongs = Array.isArray(direct?.topSongs)
      ? (direct.topSongs as Record<string, unknown>[])
      : [];
    for (let idx = 0; idx < topSongs.length; idx++) {
      const t = mapDirectSaavnSongToTrack(topSongs[idx], idx, `art-${artistId}-p${startPage}`);
      if (t && !seen.has(t.id)) {
        seen.add(t.id);
        tracks.push(t);
      }
    }

    if (tracks.length >= 8) {
      const hasMore = topSongs.length >= 25;
      return {
        tracks,
        totalAvailable: tracks.length,
        nextPage: startPage + 1,
        hasMore,
      };
    }
  }

  const searchPage = Math.floor(startPage / Math.max(1, batchPages)) * 2 + 1;
  const [s1, s2, audius, ytGlobal] = await Promise.all([
    fetchSaavnSongsPage(artistName, searchPage, 40, signal),
    fetchSaavnSongsPage(artistName, searchPage + 1, 40, signal),
    searchPage === 1 ? searchAudiusCatalog(artistName, 12, signal) : Promise.resolve([]),
    searchPage === 1 ? searchGlobalMusicProviders(artistName, 15, signal) : Promise.resolve([]),
  ]);

  for (const t of [...s1.tracks, ...s2.tracks, ...audius, ...ytGlobal]) {
    if (!seen.has(t.id)) {
      seen.add(t.id);
      tracks.push(t);
    }
  }

  totalAvailable = Math.max(s1.total, s2.total, tracks.length);
  const nextSearchBatch = startPage + batchPages;
  return {
    tracks,
    totalAvailable,
    nextPage: nextSearchBatch,
    hasMore: s2.tracks.length > 0 && (searchPage + 1) * 40 < totalAvailable,
    usedSearchFallback: true,
  };
}

async function searchAudiusCatalog(
  cleanQuery: string,
  limit = 15,
  signal?: AbortSignal
): Promise<Track[]> {
  if (signal?.aborted) return [];
  const url = `https://discoveryprovider.audius.co/v1/tracks/search?query=${encodeURIComponent(
    cleanQuery
  )}&app_name=SRN`;
  const data = await httpGetJson<{ data?: Record<string, unknown>[] }>(url, 4500, signal);
  const items = Array.isArray(data?.data) ? data.data : [];
  return items
    .filter((item) => item?.id && item?.title && Number(item?.duration || 0) > 35)
    .slice(0, limit)
    .map((item): Track => {
      const id = String(item.id);
      const title = String(item.title);
      const user = item.user as { name?: string } | undefined;
      const artist = String(user?.name || 'Audius Artist');
      const artwork = item.artwork as { '480x480'?: string; '150x150'?: string } | undefined;
      const dur = Number(item.duration) || 200;
      return {
        id: `audius-${id}`,
        title,
        artist,
        album: String(item.genre || 'Global Stream'),
        genre: String(item.genre || 'Online Stream'),
        duration: dur,
        bitrateKbps: 320,
        sampleRate: 44100,
        channels: 2,
        fileSizeBytes: Math.round((320 * 1000 * dur) / 8),
        format: 'MP3 / Stream',
        coverUrl:
          artwork?.['480x480'] ||
          artwork?.['150x150'] ||
          generateProceduralCover(title, artist, { label: 'AUDIUS' }),
        audioUrl: `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(id)}/stream?app_name=SRN`,
        rawLrc: '',
        lyrics: [],
        isBuiltIn: false,
        cachedOffline: false,
        addedAt: Date.now(),
        sourceTier: 'ytmusic',
        sourceLabel: 'Global Full Stream',
      };
    });
}

function parseDurationText(text?: string): number {
  if (!text) return 225;
  const parts = text.split(':').map((n) => parseInt(n, 10));
  if (parts.some(Number.isNaN)) return 225;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 225;
}

function extractVideoIdFromUrl(urlStr?: string): string {
  if (!urlStr) return '';
  const vMatch = urlStr.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
  if (vMatch) return vMatch[1];
  const shortMatch = urlStr.match(/\/([a-zA-Z0-9_-]{11})(?:$|[/?#])/);
  return shortMatch ? shortMatch[1] : '';
}

function makeYtGlobalTrack(params: {
  videoId: string;
  title: string;
  artist: string;
  duration: number;
  thumbnail: string;
  sourceLabel?: string;
}): Track {
  const dur = params.duration > 40 ? params.duration : 225;
  return {
    id: `yt-${params.videoId}`,
    title: params.title,
    artist: params.artist,
    album: 'Global Music Catalog',
    genre: 'Worldwide',
    duration: dur,
    bitrateKbps: 256,
    sampleRate: 48000,
    channels: 2,
    fileSizeBytes: Math.round((256 * 1000 * dur) / 8),
    format: 'Global Stream AAC',
    coverUrl:
      params.thumbnail ||
      generateProceduralCover(params.title, params.artist, { label: 'GLOBAL' }),
    audioUrl: '',
    ytVideoId: params.videoId,
    rawLrc: '',
    lyrics: [],
    isBuiltIn: false,
    cachedOffline: false,
    addedAt: Date.now(),
    sourceTier: 'ytmusic',
    sourceLabel: params.sourceLabel || 'Global Full Song',
  };
}

/**
 * Queries Piped public music search API across resilient instances for full global coverage
 * (English, K-Pop, Latin, Hindi, Punjabi, J-Pop, Arabic, Afrobeats, etc.).
 */
async function searchPipedCatalog(
  cleanQuery: string,
  limit = 16,
  signal?: AbortSignal
): Promise<Track[]> {
  if (signal?.aborted) return [];

  for (const instance of PIPED_INSTANCES.slice(0, 3)) {
    if (signal?.aborted) return [];
    const data = await httpGetJson<{
      items?: {
        url?: string;
        title?: string;
        uploaderName?: string;
        thumbnail?: string;
        duration?: number;
        type?: string;
      }[];
    }>(
      `${instance}/search?q=${encodeURIComponent(cleanQuery)}&filter=music_songs`,
      3600,
      signal
    );

    const items = Array.isArray(data?.items) ? data.items : [];
    const tracks: Track[] = [];
    for (const item of items) {
      if (item.type && item.type !== 'stream') continue;
      const videoId = extractVideoIdFromUrl(item.url);
      if (!videoId) continue;
      const dur = Number(item.duration || 0);
      if (dur > 0 && dur < 40) continue;
      tracks.push(
        makeYtGlobalTrack({
          videoId,
          title: item.title || cleanQuery,
          artist: item.uploaderName || 'Global Artist',
          duration: dur || 220,
          thumbnail: item.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          sourceLabel: 'Global Music HD',
        })
      );
      if (tracks.length >= limit) break;
    }
    if (tracks.length > 0) return tracks;
  }
  return [];
}

/**
 * Invidious public search fallback across instances.
 */
async function searchInvidiousCatalog(
  cleanQuery: string,
  limit = 14,
  signal?: AbortSignal
): Promise<Track[]> {
  if (signal?.aborted) return [];

  for (const instance of INVIDIOUS_INSTANCES.slice(0, 2)) {
    if (signal?.aborted) return [];
    const list = await httpGetJson<
      {
        type?: string;
        videoId?: string;
        title?: string;
        author?: string;
        lengthSeconds?: number;
        videoThumbnails?: { url?: string }[];
      }[]
    >(
      `${instance}/api/v1/search?q=${encodeURIComponent(`${cleanQuery} audio`)}&type=video`,
      3600,
      signal
    );

    if (!Array.isArray(list)) continue;
    const tracks: Track[] = [];
    for (const item of list) {
      if (!item.videoId) continue;
      const dur = Number(item.lengthSeconds || 0);
      if (dur > 0 && dur < 40) continue;
      const thumb =
        item.videoThumbnails?.[0]?.url ||
        `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`;
      tracks.push(
        makeYtGlobalTrack({
          videoId: item.videoId,
          title: item.title || cleanQuery,
          artist: item.author || 'Global Artist',
          duration: dur || 220,
          thumbnail: thumb,
          sourceLabel: 'Worldwide Stream',
        })
      );
      if (tracks.length >= limit) break;
    }
    if (tracks.length > 0) return tracks;
  }
  return [];
}

async function searchNativeOrProxyYt(
  cleanQuery: string,
  limit: number,
  signal?: AbortSignal
): Promise<Track[]> {
  if (signal?.aborted) return [];
  try {
    if (Capacitor.isNativePlatform()) {
      const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
        `${cleanQuery} official audio`
      )}`;
      const res = await CapacitorHttp.get({
        url: ytUrl,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        connectTimeout: 4500,
        readTimeout: 4500,
      });
      if (signal?.aborted) return [];
      const html = typeof res.data === 'string' ? res.data : '';
      const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/);
      if (!match) return [];
      const data = JSON.parse(match[1]);
      const sections =
        data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents ||
        [];
      const tracks: Track[] = [];
      for (const sec of sections) {
        const contents = sec?.itemSectionRenderer?.contents || [];
        for (const entry of contents) {
          const v = entry?.videoRenderer;
          if (!v?.videoId) continue;
          const title = v.title?.runs?.map((r: { text?: string }) => r.text || '').join('') || cleanQuery;
          const artist =
            v.ownerText?.runs?.map((r: { text?: string }) => r.text || '').join('') || 'YouTube Music';
          const duration = parseDurationText(v.lengthText?.simpleText);
          if (duration < 40) continue;
          const thumbs = v.thumbnail?.thumbnails || [];
          const thumbnail =
            thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;
          tracks.push(
            makeYtGlobalTrack({
              videoId: v.videoId,
              title,
              artist,
              duration,
              thumbnail,
              sourceLabel: 'YouTube Music Full Song',
            })
          );
          if (tracks.length >= limit) return tracks;
        }
      }
      return tracks;
    }

    const data = await httpGetJson<{
      items?: {
        videoId: string;
        title: string;
        artist: string;
        duration: number;
        thumbnail: string;
      }[];
    }>(`/api/yt-search?q=${encodeURIComponent(cleanQuery)}&limit=${limit}`, 4500, signal);
    const items = Array.isArray(data?.items) ? data.items : [];
    return items.map((item) =>
      makeYtGlobalTrack({
        videoId: item.videoId,
        title: item.title,
        artist: item.artist,
        duration: Number(item.duration) || 225,
        thumbnail: item.thumbnail,
        sourceLabel: 'YouTube Music Full Song',
      })
    );
  } catch {
    return [];
  }
}

async function searchYtInnertubeJson(
  cleanQuery: string,
  limit = 16,
  signal?: AbortSignal
): Promise<Track[]> {
  if (signal?.aborted) return [];
  const payload = {
    context: {
      client: {
        clientName: 'WEB',
        clientVersion: '2.20241120.01.00',
        hl: 'en',
        gl: 'US',
      },
    },
    query: `${cleanQuery} official audio`,
  };
  try {
    let data: Record<string, unknown> | null = null;
    if (Capacitor.isNativePlatform()) {
      const res = await CapacitorHttp.post({
        url: 'https://www.youtube.com/youtubei/v1/search?prettyPrint=false',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        },
        data: payload,
        connectTimeout: 3500,
        readTimeout: 3500,
      });
      if (signal?.aborted) return [];
      if (res.status >= 200 && res.status < 300) {
        data = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
      }
    }
    if (!data) return [];

    const tracks: Track[] = [];
    const seen = new Set<string>();
    const walk = (node: unknown) => {
      if (!node || typeof node !== 'object' || tracks.length >= limit) return;
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
        return;
      }
      const obj = node as Record<string, unknown>;
      const v = obj.videoRenderer as Record<string, unknown> | undefined;
      if (v && typeof v.videoId === 'string' && !seen.has(v.videoId)) {
        const videoId = v.videoId;
        const durText = (v.lengthText as { simpleText?: string } | undefined)?.simpleText;
        const duration = parseDurationText(durText);
        if (duration >= 40) {
          seen.add(videoId);
          const titleRuns = (v.title as { runs?: { text?: string }[] } | undefined)?.runs || [];
          const title = titleRuns.map((r) => r.text || '').join('') || cleanQuery;
          const ownerRuns = (v.ownerText as { runs?: { text?: string }[] } | undefined)?.runs || [];
          const artist =
            ownerRuns.map((r) => r.text || '').join('').replace(/ - Topic$/i, '').trim() ||
            cleanQuery;
          const thumbs =
            ((v.thumbnail as { thumbnails?: { url?: string }[] } | undefined)?.thumbnails || []);
          const thumbnail =
            thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
          tracks.push(
            makeYtGlobalTrack({
              videoId,
              title,
              artist,
              duration,
              thumbnail,
              sourceLabel: 'YouTube Music Full Song',
            })
          );
        }
      }
      for (const k of Object.keys(obj)) {
        walk(obj[k]);
      }
    };
    walk(data);
    return tracks;
  } catch {
    return [];
  }
}

async function searchGlobalMusicProviders(
  cleanQuery: string,
  limit = 16,
  signal?: AbortSignal
): Promise<Track[]> {
  if (signal?.aborted) return [];
  // Race fast Innertube JSON, HTML/proxy YouTube, and top Piped/Invidious in parallel
  // instead of blocking sequentially for 10+ seconds on unreachable Piped mirrors!
  const [innertube, nativeYt, pipedFirst, invidFirst] = await Promise.all([
    searchYtInnertubeJson(cleanQuery, limit, signal),
    searchNativeOrProxyYt(cleanQuery, limit, signal),
    searchPipedCatalog(cleanQuery, limit, signal),
    searchInvidiousCatalog(cleanQuery, limit, signal),
  ]);
  const seen = new Set<string>();
  const merged: Track[] = [];
  for (const t of [...innertube, ...nativeYt, ...pipedFirst, ...invidFirst]) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    merged.push(t);
    if (merged.length >= limit) break;
  }
  return merged;
}

/**
 * Resolves a playable direct audio URL for any track across multi-provider fallback endpoints
 * in parallel with a fast timeout so rapid skips never hang for 15-30 seconds.
 */
export async function resolveTrackStreamUrl(
  track: Track,
  signal?: AbortSignal
): Promise<string | null> {
  if (track.audioUrl) return track.audioUrl;
  const videoId = track.ytVideoId;
  if (!videoId) return null;

  const cached = resolvedStreamCache.get(videoId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.url;
  }

  const existingPromise = inFlightStreamResolutions.get(videoId);
  if (existingPromise) {
    if (!signal) return existingPromise;
    return new Promise<string | null>((resolve) => {
      if (signal.aborted) {
        resolve(null);
        return;
      }
      const onAbort = () => resolve(null);
      signal.addEventListener('abort', onAbort, { once: true });
      existingPromise.then((url) => {
        signal.removeEventListener('abort', onAbort);
        resolve(signal.aborted ? null : url);
      });
    });
  }

  const raceEndpoint = async (url: string, isPiped: boolean): Promise<string> => {
    const { signal: fastSig, cleanup } = makeTimeoutSignal(2600, signal);
    try {
      if (isPiped) {
        const data = await httpGetJson<{
          audioStreams?: { url?: string; mimeType?: string; bitrate?: number }[];
        }>(url, 2600, fastSig);
        const streams = Array.isArray(data?.audioStreams) ? data.audioStreams : [];
        const high = streams.filter((s) => Boolean(s.url) && (s.bitrate || 0) >= 64000);
        const pool = high.length > 0 ? high : streams.filter((s) => Boolean(s.url));
        pool.sort((a, b) => {
          const bDiff = (b.bitrate || 0) - (a.bitrate || 0);
          if (Math.abs(bDiff) >= 32000) return bDiff;
          const aMp4 = (a.mimeType || '').includes('mp4') ? 1 : 0;
          const bMp4 = (b.mimeType || '').includes('mp4') ? 1 : 0;
          if (aMp4 !== bMp4) return bMp4 - aMp4;
          return bDiff;
        });
        if (pool[0]?.url) return pool[0].url;
      } else {
        const data = await httpGetJson<{
          adaptiveFormats?: { url?: string; type?: string; bitrate?: string | number }[];
        }>(url, 2600, fastSig);
        const formats = Array.isArray(data?.adaptiveFormats) ? data.adaptiveFormats : [];
        const audioOnly = formats
          .filter((f) => Boolean(f.url) && (f.type || '').startsWith('audio/'))
          .sort((a, b) => {
            const bDiff = Number(b.bitrate || 0) - Number(a.bitrate || 0);
            if (Math.abs(bDiff) >= 32000) return bDiff;
            const aMp4 = (a.type || '').includes('audio/mp4') ? 1 : 0;
            const bMp4 = (b.type || '').includes('audio/mp4') ? 1 : 0;
            if (aMp4 !== bMp4) return bMp4 - aMp4;
            return bDiff;
          });
        if (audioOnly[0]?.url) return audioOnly[0].url;
      }
      throw new Error('No audio stream');
    } finally {
      cleanup();
    }
  };

  const task = (async (): Promise<string | null> => {
    try {
      const candidates: Promise<string>[] = [
        ...PIPED_INSTANCES.slice(0, 3).map((inst) =>
          raceEndpoint(`${inst}/streams/${encodeURIComponent(videoId)}`, true)
        ),
        ...INVIDIOUS_INSTANCES.slice(0, 2).map((inst) =>
          raceEndpoint(`${inst}/api/v1/videos/${encodeURIComponent(videoId)}`, false)
        ),
      ];
      const bestUrl = await Promise.any(candidates);
      if (bestUrl) {
        resolvedStreamCache.set(videoId, {
          url: bestUrl,
          expiresAt: Date.now() + STREAM_CACHE_TTL_MS,
        });
        return bestUrl;
      }
      return null;
    } catch {
      return null;
    }
  })().finally(() => {
    inFlightStreamResolutions.delete(videoId);
  });

  inFlightStreamResolutions.set(videoId, task);
  return task;
}

/**
 * Pre-fetches and caches the upcoming track's direct audio stream URL without decoding audio yet.
 */
export async function prefetchTrackStream(
  track: Track | undefined,
  signal?: AbortSignal
): Promise<string | null> {
  if (!track || track.isBuiltIn || signal?.aborted) return null;
  if (track.audioUrl) return track.audioUrl;
  if (!track.ytVideoId) return null;
  return resolveTrackStreamUrl(track, signal);
}

/**
 * Fallback lookup for tracks without direct URLs (e.g. Spotify imports or expired CDN URLs):
 * returns either a direct audioUrl or a fallback ytVideoId for the hidden YT background engine.
 */
export async function resolveAlternateTrackSource(
  track: Track,
  signal?: AbortSignal
): Promise<{ audioUrl?: string; ytVideoId?: string } | null> {
  if (signal?.aborted) return null;
  const query = `${track.title} ${track.artist}`.trim();
  const [saavn, globalList] = await Promise.all([
    fetchSaavnSongsPage(query, 1, 6, signal),
    searchGlobalMusicProviders(query, 6, signal),
  ]);
  let fallbackYtId: string | undefined;
  for (const cand of [...saavn.tracks, ...globalList]) {
    if (signal?.aborted) return null;
    if (cand.id === track.id) continue;
    if (cand.audioUrl && cand.audioUrl !== track.audioUrl) {
      return { audioUrl: cand.audioUrl, ytVideoId: cand.ytVideoId };
    }
    if (cand.ytVideoId && cand.ytVideoId !== track.ytVideoId) {
      if (!fallbackYtId) fallbackYtId = cand.ytVideoId;
      const resolved = await resolveTrackStreamUrl(cand, signal);
      if (resolved) return { audioUrl: resolved, ytVideoId: cand.ytVideoId };
    }
  }
  return fallbackYtId ? { ytVideoId: fallbackYtId } : null;
}

export async function resolveAlternateTrackStream(
  track: Track,
  signal?: AbortSignal
): Promise<string | null> {
  const res = await resolveAlternateTrackSource(track, signal);
  return res?.audioUrl ?? null;
}

function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^a-z0-9\u0900-\u097F\u0A00-\u0A7F\uAC00-\uD7AF\u3040-\u30FF\s]/g, '')
    .trim();
}

function scoreTrackRelevance(track: Track, queryLower: string): number {
  const t = track.title.toLowerCase();
  const a = track.artist.toLowerCase();
  let score = 0;
  if (t === queryLower) score += 100;
  else if (t.startsWith(queryLower)) score += 60;
  else if (t.includes(queryLower)) score += 38;
  if (a.includes(queryLower)) score += 30;
  const tokens = queryLower.split(/\s+/).filter((w) => w.length >= 2);
  for (const tok of tokens) {
    if (t.includes(tok)) score += 14;
    if (a.includes(tok)) score += 10;
  }
  // Prefer direct pre-resolved high-bitrate audio slightly on ties
  if (track.audioUrl && track.bitrateKbps >= 256) score += 8;
  return score;
}

/**
 * Searches worldwide music across JioSaavn 320k, Piped/YouTube Music, Invidious, and Audius in parallel,
 * merging and ranking tracks across all languages and regions.
 */
export async function searchOnlineCatalogPage(
  rawQuery: string,
  startPage = 1,
  signal?: AbortSignal
): Promise<CatalogSearchResult> {
  const cleanQuery = rawQuery.trim() || 'Global Top Hits';
  const queryLower = cleanQuery.toLowerCase();

  const [p1, p2, artists, globalTracks, audiusTracks] = await Promise.all([
    fetchSaavnSongsPage(cleanQuery, startPage, 35, signal),
    startPage === 1 ? fetchSaavnSongsPage(cleanQuery, startPage + 1, 25, signal) : Promise.resolve({ tracks: [], total: 0 }),
    startPage === 1 ? searchMatchingArtists(cleanQuery, 4, signal) : Promise.resolve([]),
    startPage === 1 ? searchGlobalMusicProviders(cleanQuery, 18, signal) : Promise.resolve([]),
    startPage === 1 ? searchAudiusCatalog(cleanQuery, 10, signal) : Promise.resolve([]),
  ]);

  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const combined: Track[] = [];

  // Interleave top global + regional hits and score relevance so international & Hindi/Punjabi queries both rank accurately
  const rawPool = [...p1.tracks, ...globalTracks, ...p2.tracks, ...audiusTracks];
  for (const t of rawPool) {
    if (seenIds.has(t.id)) continue;
    const dedupeKey = `${normalizeTitleKey(t.title)}::${normalizeTitleKey(t.artist).split(' ')[0] || ''}`;
    if (dedupeKey.length > 4 && seenKeys.has(dedupeKey)) continue;
    seenIds.add(t.id);
    if (dedupeKey.length > 4) seenKeys.add(dedupeKey);
    combined.push(t);
  }

  combined.sort((a, b) => scoreTrackRelevance(b, queryLower) - scoreTrackRelevance(a, queryLower));

  const totalAvailable = Math.max(p1.total, p2.total, combined.length);
  const nextPage = startPage === 1 ? 3 : startPage + 1;
  const hasMore = p1.tracks.length > 0 && (nextPage - 1) * 35 < totalAvailable;

  return {
    tracks: combined,
    totalAvailable,
    artists,
    nextPage,
    hasMore,
  };
}

export async function searchOnlineCatalog(
  rawQuery: string,
  limit = 40,
  signal?: AbortSignal
): Promise<Track[]> {
  const res = await searchOnlineCatalogPage(rawQuery, 1, signal);
  return res.tracks.slice(0, limit);
}

/**
 * Spotify-style Smart Shuffle: discovers similar tracks based on the currently playing song's
 * artist, album/mood, and genre, strictly deduplicating against the active queue & bans.
 */
export async function fetchSmartShuffleRecommendations(
  seedTrack: Track,
  excludeIds: Set<string>,
  excludeTitles: Set<string>,
  limit = 6,
  signal?: AbortSignal
): Promise<Track[]> {
  const primaryArtist =
    seedTrack.artist
      .split(/[,&|•-]/)[0]
      .replace(/Official|VEVO|Music|Topic/gi, '')
      .trim() || seedTrack.artist;

  const cleanAlbum =
    seedTrack.album &&
    !['Single', 'YouTube Music', 'Global Music Catalog', 'Imported Collection', 'Online Stream'].includes(
      seedTrack.album
    )
      ? seedTrack.album
      : '';

  const queries: string[] = [];
  if (primaryArtist && primaryArtist !== 'Local Library') {
    queries.push(`${primaryArtist} hits`);
  }
  if (cleanAlbum) {
    queries.push(`${cleanAlbum} ${primaryArtist}`);
  } else {
    const shortTitle = normalizeTitleKey(seedTrack.title).split(' ').slice(0, 3).join(' ');
    queries.push(`${shortTitle} ${primaryArtist}`.trim());
  }

  const batches = await Promise.all(
    queries.map((q) => fetchSaavnSongsPage(q, 1, 18, signal).then((r) => r.tracks))
  );

  let pool = batches.flat();
  if (pool.length < 4 && !signal?.aborted) {
    const [audius, globalRes] = await Promise.all([
      searchAudiusCatalog(queries[0] || seedTrack.title, limit, signal),
      searchGlobalMusicProviders(queries[0] || seedTrack.title, limit, signal),
    ]);
    pool = [...pool, ...audius, ...globalRes];
  }

  const seenIds = new Set<string>(excludeIds);
  const seenTitles = new Set<string>(excludeTitles);
  const seedKey = normalizeTitleKey(seedTrack.title);
  if (seedKey) seenTitles.add(seedKey);

  const unique: Track[] = [];
  for (const candidate of pool) {
    if (seenIds.has(candidate.id)) continue;
    const tKey = normalizeTitleKey(candidate.title);
    if (tKey && seenTitles.has(tKey)) continue;
    seenIds.add(candidate.id);
    if (tKey) seenTitles.add(tKey);
    unique.push({
      ...candidate,
      isSmartPick: true,
      smartSeedTitle: seedTrack.title,
      sourceLabel: `Smart Pick • ${primaryArtist || seedTrack.genre}`,
    });
  }

  const withAudio = unique.filter((t) => Boolean(t.audioUrl));
  const withoutAudio = unique.filter((t) => !t.audioUrl);

  const shuffleArr = <T,>(arr: T[]) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };

  return [...shuffleArr(withAudio), ...shuffleArr(withoutAudio)].slice(0, limit);
}

// Fast Station Mix Cache (avoids slow multi-provider blocking when switching to Vibe Stations mid-playback)
const STATION_CACHE_TTL_MS = 20 * 60 * 1000;
const stationMixCache = new Map<string, { tracks: Track[]; expiresAt: number }>();

/**
 * Fetches a station / mood / radio mix via the fastest single-hop 320kbps provider first,
 * falling back to Audius / Piped only if needed, with 20-minute caching.
 */
export async function fetchStationMixFast(
  rawQuery: string,
  signal?: AbortSignal
): Promise<Track[]> {
  const cleanQuery = rawQuery.trim() || 'Global Top Hits';
  const cacheKey = cleanQuery.toLowerCase();
  const cached = stationMixCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() && cached.tracks.length > 0) {
    return cached.tracks;
  }

  const saavn = await fetchSaavnSongsPage(cleanQuery, 1, 24, signal);
  let pool = saavn.tracks;

  if (pool.length < 4 && !signal?.aborted) {
    const [audius, globalRes] = await Promise.all([
      searchAudiusCatalog(cleanQuery, 12, signal),
      searchGlobalMusicProviders(cleanQuery, 12, signal),
    ]);
    const seen = new Set(pool.map((t) => t.id));
    pool = [...pool, ...[...audius, ...globalRes].filter((t) => !seen.has(t.id))];
  }

  // Ensure tracks with instant direct 320kbps audioUrl come first
  const ordered = [
    ...pool.filter((t) => Boolean(t.audioUrl)),
    ...pool.filter((t) => !t.audioUrl),
  ];

  if (ordered.length > 0) {
    stationMixCache.set(cacheKey, {
      tracks: ordered,
      expiresAt: Date.now() + STATION_CACHE_TTL_MS,
    });
  }
  return ordered;
}

/**
 * Silently pre-warms station queries in the background so Vibe Stations start instantaneously on click.
 */
export function prewarmStationMixes(queries: string[]): void {
  const unique = Array.from(new Set(queries.map((q) => q.trim()).filter(Boolean)));
  unique.forEach((q, idx) => {
    const cacheKey = q.toLowerCase();
    const cached = stationMixCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return;
    setTimeout(() => {
      void fetchStationMixFast(q).catch(() => {});
    }, 600 + idx * 350);
  });
}

// Persistent Artist PFP Cache
const ARTIST_PFP_CACHE_KEY = 'srn_artist_pfp_cache_v1';
const artistPfpMemCache = new Map<string, ArtistMatch>();

function loadArtistPfpStorage(): Record<string, ArtistMatch> {
  try {
    const raw = localStorage.getItem(ARTIST_PFP_CACHE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, ArtistMatch>) : {};
  } catch {
    return {};
  }
}

function saveArtistPfpToStorage(key: string, match: ArtistMatch): void {
  try {
    const map = loadArtistPfpStorage();
    map[key] = match;
    localStorage.setItem(ARTIST_PFP_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota errors
  }
}

export async function fetchArtistProfileQuick(
  artistName: string,
  signal?: AbortSignal
): Promise<ArtistMatch> {
  const clean = artistName.trim();
  const key = clean.toLowerCase();
  const mem = artistPfpMemCache.get(key);
  if (mem && mem.imageUrl && !mem.imageUrl.startsWith('data:image/svg+xml')) {
    return mem;
  }

  const stored = loadArtistPfpStorage()[key];
  if (stored && stored.imageUrl && !stored.imageUrl.startsWith('data:image/svg+xml')) {
    artistPfpMemCache.set(key, stored);
    return stored;
  }

  const artists = await searchMatchingArtists(clean, 2, signal);
  const first = artists[0];
  if (first && first.imageUrl && !first.imageUrl.startsWith('data:image/svg+xml')) {
    artistPfpMemCache.set(key, first);
    saveArtistPfpToStorage(key, first);
    return first;
  }

  // Fallback to top track cover if artist endpoint returned no photo
  const saavn = await fetchSaavnSongsPage(clean, 1, 3, signal);
  const trackImg = saavn.tracks[0]?.coverUrl || '';
  const fallbackMatch: ArtistMatch = {
    id: first?.id || `artist-${key}`,
    name: first?.name || clean,
    token: first?.token,
    imageUrl: trackImg || generateProceduralCover(clean, 'Artist', { label: 'ARTIST' }),
  };
  artistPfpMemCache.set(key, fallbackMatch);
  if (trackImg && !trackImg.startsWith('data:image/svg+xml')) {
    saveArtistPfpToStorage(key, fallbackMatch);
  }
  return fallbackMatch;
}

export async function fetchArtistAvatarsBatch(
  names: string[],
  signal?: AbortSignal
): Promise<Record<string, ArtistMatch>> {
  const unique = Array.from(new Set(names.map((n) => n.trim()).filter(Boolean)));
  const results = await Promise.all(
    unique.map((n) => fetchArtistProfileQuick(n, signal).catch(() => null))
  );
  const map: Record<string, ArtistMatch> = {};
  for (const r of results) {
    if (r) map[r.name.toLowerCase()] = r;
  }
  return map;
}
