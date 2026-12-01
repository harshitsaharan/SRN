import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Track } from '../types/music';
import { generateProceduralCover } from '../utils/artworkEngine';
import { parseLrc } from '../utils/lrcParser';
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

const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

function buildFallbackLrc(title: string, artist: string, durationSec: number): string {
  const stanzas: Array<[string, string]> = [
    [`${title} — Intro`, `${title} — शुरुआत की धुन`],
    ['Drifting through the midnight resonance', 'रात की खामोशी में गूंजती है यह सदा'],
    ['Every frequency carries a new horizon', 'हर एक सुर में छुपा है एक नया सफर'],
    [`${artist} — Studio Session`, `${artist} — स्टूडियो सेशन`],
    ['Hold the rhythm in the evening light', 'दिल की धड़कन के साथ चलती है यह लय'],
    ['Waves of sound dissolving into glass', 'संगीत की लहरों में खो जाने दो आज'],
    ['Echoes rising through the late night air', 'आसमान के तारों से रोशन है हर पल'],
    ['Outro — Smooth Fade', 'समापन — स्मूथ फेड'],
  ];
  const step = Math.max(10, Math.floor(durationSec / stanzas.length));
  return stanzas
    .map(([en, tr], idx) => {
      const t = idx * step;
      const mins = Math.floor(t / 60)
        .toString()
        .padStart(2, '0');
      const secs = (t % 60).toString().padStart(2, '0');
      return `[${mins}:${secs}.00]${en} || ${tr}`;
    })
    .join('\n');
}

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

async function fetchJioSaavnDirect(params: Record<string, string>): Promise<Record<string, unknown> | null> {
  const qs = new URLSearchParams(params).toString();
  const directUrl = `https://www.jiosaavn.com/api.php?${qs}`;

  if (Capacitor.isNativePlatform()) {
    try {
      const res = await CapacitorHttp.get({
        url: directUrl,
        headers: {
          'User-Agent': MOBILE_UA,
          Accept: 'application/json, text/plain, */*',
        },
        connectTimeout: 7000,
        readTimeout: 7000,
      });
      if (res.status < 200 || res.status >= 300) return null;
      if (typeof res.data === 'string') {
        return JSON.parse(res.data) as Record<string, unknown>;
      }
      return (res.data as Record<string, unknown>) ?? null;
    } catch {
      return null;
    }
  }

  // Browser / Vite dev proxy path
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 6500);
    const res = await fetch(`/api/saavn?${qs}`, { signal: ctrl.signal });
    clearTimeout(tid);
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('application/json')) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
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

  const album = decodeHtmlEntities(
    String(song.album || more?.album || 'Single')
  );
  const rawDur = Number(song.duration || more?.duration || 0);
  const dur = rawDur > 45 ? rawDur : 220;

  const rawImg = upgradeArtworkUrl(String(song.image || ''));
  const coverUrl =
    rawImg || generateProceduralCover(title, artist, { label: decrypted ? '320 KBPS' : 'PREVIEW' });
  const rawLrc = buildFallbackLrc(title, artist, dur);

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
    rawLrc,
    lyrics: parseLrc(rawLrc),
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
  const dur = Number(song.duration) > 45 ? Number(song.duration) : 220;
  const imgs = Array.isArray(song.image) ? (song.image as { url?: string; link?: string }[]) : [];
  const coverUrl =
    upgradeArtworkUrl(imgs[imgs.length - 1]?.url || imgs[imgs.length - 1]?.link || '') ||
    generateProceduralCover(title, artist, { label: '320 KBPS' });
  const rawLrc = buildFallbackLrc(title, artist, dur);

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
    rawLrc,
    lyrics: parseLrc(rawLrc),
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
  limit = 40
): Promise<{ tracks: Track[]; total: number }> {
  // 1. Primary: Official JioSaavn API directly via CapacitorHttp (Android) or /api/saavn (Web Dev)
  const direct = await fetchJioSaavnDirect({
    __call: 'search.getResults',
    p: String(page),
    q: cleanQuery,
    _format: 'json',
    _marker: '0',
    ctx: 'web6dot0',
    n: String(limit),
  });
  if (direct && Array.isArray(direct.results)) {
    const total = Number(direct.total || direct.results.length || 0);
    const tracks = (direct.results as Record<string, unknown>[])
      .map((song, idx) => mapDirectSaavnSongToTrack(song, idx, `${cleanQuery.slice(0, 8)}-p${page}`))
      .filter((t): t is Track => t !== null);
    if (tracks.length > 0) return { tracks, total };
  }

  // 2. Fallback: Public wrapper mirror (for hosted static web environments without /api/saavn)
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(
      `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(cleanQuery)}&page=${page}&limit=${limit}`,
      { signal: ctrl.signal }
    );
    clearTimeout(tid);
    if (res.ok) {
      const json = await res.json();
      const list = json?.data?.results || json?.results || [];
      const total = Number(json?.data?.total || list.length || 0);
      if (Array.isArray(list)) {
        const tracks = list
          .map((song: Record<string, unknown>, idx: number) =>
            mapLegacySaavnSongToTrack(song, idx, `${cleanQuery.slice(0, 8)}-p${page}`)
          )
          .filter((t): t is Track => t !== null);
        if (tracks.length > 0) return { tracks, total };
      }
    }
  } catch {
    // ignore and fall back to Audius / YouTube
  }

  return { tracks: [], total: 0 };
}

export async function searchMatchingArtists(cleanQuery: string, limit = 4): Promise<ArtistMatch[]> {
  // 1. Direct JioSaavn Artist Search
  const direct = await fetchJioSaavnDirect({
    __call: 'search.getArtistResults',
    q: cleanQuery,
    _format: 'json',
    _marker: '0',
    ctx: 'web6dot0',
    n: String(limit),
  });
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

  // 2. Fallback wrapper mirror
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 4500);
    const res = await fetch(
      `https://saavn.sumit.co/api/search/artists?query=${encodeURIComponent(cleanQuery)}&limit=${limit}`,
      { signal: ctrl.signal }
    );
    clearTimeout(tid);
    if (!res.ok) return [];
    const json = await res.json();
    const list = json?.data?.results || [];
    if (!Array.isArray(list)) return [];
    return list
      .filter((a: Record<string, unknown>) => a?.id && a?.name)
      .map((a: Record<string, unknown>) => {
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
  } catch {
    return [];
  }
}

export async function fetchArtistDiscographyBatch(
  artistId: string,
  artistName: string,
  startPage = 0,
  batchPages = 5,
  artistToken?: string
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

  if (resolvedToken) {
    const direct = await fetchJioSaavnDirect({
      __call: 'webapi.get',
      token: resolvedToken,
      type: 'artist',
      p: String(startPage),
      n_song: '50',
      api_version: '4',
      _format: 'json',
      _marker: '0',
      ctx: 'web6dot0',
    });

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

  // Fallback to paginated song search across artist catalog + Audius/YT
  const searchPage = Math.floor(startPage / Math.max(1, batchPages)) * 2 + 1;
  const [s1, s2, audius] = await Promise.all([
    fetchSaavnSongsPage(artistName, searchPage, 40),
    fetchSaavnSongsPage(artistName, searchPage + 1, 40),
    searchPage === 1 ? searchAudiusCatalog(artistName, 12) : Promise.resolve([]),
  ]);

  for (const t of [...s1.tracks, ...s2.tracks]) {
    if (!seen.has(t.id)) {
      seen.add(t.id);
      tracks.push(t);
    }
  }

  if (tracks.length < 15) {
    for (const t of audius) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        tracks.push(t);
      }
    }
  }

  if (tracks.length < 10 && searchPage === 1) {
    const yt = await searchNativeOrProxyYt(artistName, 15);
    for (const t of yt) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        tracks.push(t);
      }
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

async function searchAudiusCatalog(cleanQuery: string, limit = 15): Promise<Track[]> {
  try {
    const url = `https://discoveryprovider.audius.co/v1/tracks/search?query=${encodeURIComponent(
      cleanQuery
    )}&app_name=Auris`;
    let data: { data?: Record<string, unknown>[] } | null = null;

    if (Capacitor.isNativePlatform()) {
      const res = await CapacitorHttp.get({ url, connectTimeout: 5500, readTimeout: 5500 });
      if (res.status >= 200 && res.status < 300) {
        data = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
      }
    } else {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 5000);
      const res = await fetch(url, { signal: ctrl.signal });
      clearTimeout(tid);
      if (res.ok) data = await res.json();
    }

    const items = Array.isArray(data?.data) ? data.data : [];
    return items
      .filter((item) => item?.id && item?.title && Number(item?.duration || 0) > 30)
      .slice(0, limit)
      .map((item): Track => {
        const id = String(item.id);
        const title = String(item.title);
        const user = item.user as { name?: string } | undefined;
        const artist = String(user?.name || 'Audius Artist');
        const artwork = item.artwork as { '480x480'?: string; '150x150'?: string } | undefined;
        const dur = Number(item.duration) || 200;
        const rawLrc = buildFallbackLrc(title, artist, dur);
        return {
          id: `audius-${id}`,
          title,
          artist,
          album: String(item.genre || 'Audius Stream'),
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
          audioUrl: `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(id)}/stream?app_name=Auris`,
          rawLrc,
          lyrics: parseLrc(rawLrc),
          isBuiltIn: false,
          cachedOffline: false,
          addedAt: Date.now(),
          sourceTier: 'ytmusic',
          sourceLabel: 'Audius Full Stream',
        };
      });
  } catch {
    return [];
  }
}

function parseDurationText(text?: string): number {
  if (!text) return 225;
  const parts = text.split(':').map((n) => parseInt(n, 10));
  if (parts.some(Number.isNaN)) return 225;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 225;
}

async function searchNativeOrProxyYt(cleanQuery: string, limit: number): Promise<Track[]> {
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
        connectTimeout: 6000,
        readTimeout: 6000,
      });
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
          if (duration < 45) continue;
          const thumbs = v.thumbnail?.thumbnails || [];
          const thumbnail =
            thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;
          const rawLrc = buildFallbackLrc(title, artist, duration);
          tracks.push({
            id: `yt-${v.videoId}`,
            title,
            artist,
            album: 'YouTube Music',
            genre: 'YouTube Music',
            duration,
            bitrateKbps: 256,
            sampleRate: 48000,
            channels: 2,
            fileSizeBytes: Math.round((256 * 1000 * duration) / 8),
            format: 'YT Music Full Song',
            coverUrl: thumbnail,
            audioUrl: '',
            ytVideoId: v.videoId,
            rawLrc,
            lyrics: parseLrc(rawLrc),
            isBuiltIn: false,
            cachedOffline: false,
            addedAt: Date.now(),
            sourceTier: 'ytmusic',
            sourceLabel: 'YouTube Music Full Song',
          });
          if (tracks.length >= limit) return tracks;
        }
      }
      return tracks;
    }

    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(
      `/api/yt-search?q=${encodeURIComponent(cleanQuery)}&limit=${limit}`,
      { signal: ctrl.signal }
    );
    clearTimeout(tid);
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('application/json')) return [];
    const data = await res.json();
    const items = Array.isArray(data?.items) ? data.items : [];
    return items.map((item: {
      videoId: string;
      title: string;
      artist: string;
      duration: number;
      thumbnail: string;
    }): Track => {
      const dur = Number(item.duration) > 45 ? Number(item.duration) : 225;
      const rawLrc = buildFallbackLrc(item.title, item.artist, dur);
      return {
        id: `yt-${item.videoId}`,
        title: item.title,
        artist: item.artist,
        album: 'YouTube Music',
        genre: 'YouTube Music',
        duration: dur,
        bitrateKbps: 256,
        sampleRate: 48000,
        channels: 2,
        fileSizeBytes: Math.round((256 * 1000 * dur) / 8),
        format: 'YT Music Full Song',
        coverUrl:
          item.thumbnail ||
          generateProceduralCover(item.title, item.artist, { label: 'YT MUSIC' }),
        audioUrl: '',
        ytVideoId: item.videoId,
        rawLrc,
        lyrics: parseLrc(rawLrc),
        isBuiltIn: false,
        cachedOffline: false,
        addedAt: Date.now(),
        sourceTier: 'ytmusic',
        sourceLabel: 'YouTube Music Full Song',
      };
    });
  } catch {
    return [];
  }
}

/**
 * Fetches 2 paginated batches (up to 80 full-length 320kbps tracks per call) + matching Artists.
 * Uses direct JioSaavn API via CapacitorHttp on Android APK (and /api/saavn proxy on web dev),
 * with Audius & YouTube fallbacks.
 */
export async function searchOnlineCatalogPage(
  rawQuery: string,
  startPage = 1
): Promise<CatalogSearchResult> {
  const cleanQuery = rawQuery.trim() || 'Arijit Singh Hits';

  const [p1, p2, artists] = await Promise.all([
    fetchSaavnSongsPage(cleanQuery, startPage, 40),
    fetchSaavnSongsPage(cleanQuery, startPage + 1, 40),
    startPage === 1 ? searchMatchingArtists(cleanQuery, 4) : Promise.resolve([]),
  ]);

  const seen = new Set<string>();
  const tracks: Track[] = [];
  for (const t of [...p1.tracks, ...p2.tracks]) {
    if (!seen.has(t.id)) {
      seen.add(t.id);
      tracks.push(t);
    }
  }

  if (tracks.length < 15 && startPage === 1) {
    const [audius, ytList] = await Promise.all([
      searchAudiusCatalog(cleanQuery, 15),
      searchNativeOrProxyYt(cleanQuery, 10),
    ]);
    for (const t of [...audius, ...ytList]) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        tracks.push(t);
      }
    }
  }

  const totalAvailable = Math.max(p1.total, p2.total, tracks.length);
  const nextPage = startPage + 2;
  const hasMore = p1.tracks.length > 0 && p2.tracks.length > 0 && (nextPage - 1) * 40 < totalAvailable;

  return {
    tracks,
    totalAvailable,
    artists,
    nextPage,
    hasMore,
  };
}

export async function searchOnlineCatalog(rawQuery: string, limit = 40): Promise<Track[]> {
  const res = await searchOnlineCatalogPage(rawQuery, 1);
  return res.tracks.slice(0, limit);
}

function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^a-z0-9\s]/g, '')
    .trim();
}

/**
 * Spotify-style Smart Shuffle: discovers similar tracks based on the currently playing song's
 * artist, album/mood, and genre, strictly deduplicating against the active queue & bans.
 */
export async function fetchSmartShuffleRecommendations(
  seedTrack: Track,
  excludeIds: Set<string>,
  excludeTitles: Set<string>,
  limit = 6
): Promise<Track[]> {
  const primaryArtist =
    seedTrack.artist
      .split(/[,&|•-]/)[0]
      .replace(/Official|VEVO|Music|Topic/gi, '')
      .trim() || seedTrack.artist;

  const cleanAlbum =
    seedTrack.album &&
    !['Single', 'YouTube Music', 'Imported Collection', 'Online Stream'].includes(seedTrack.album)
      ? seedTrack.album
      : '';

  const queries: string[] = [];
  if (seedTrack.isBuiltIn) {
    queries.push(`${seedTrack.genre} chill mix`);
    queries.push(`${seedTrack.genre} instrumental`);
  } else {
    if (primaryArtist && primaryArtist !== 'Local Library') {
      queries.push(`${primaryArtist} hits`);
    }
    if (cleanAlbum) {
      queries.push(`${cleanAlbum} ${primaryArtist}`);
    } else {
      const shortTitle = normalizeTitleKey(seedTrack.title).split(' ').slice(0, 3).join(' ');
      queries.push(`${shortTitle} ${primaryArtist} romantic chill`.trim());
    }
  }

  const batches = await Promise.all(
    queries.map((q) => fetchSaavnSongsPage(q, 1, 20).then((r) => r.tracks))
  );

  let pool = batches.flat();
  if (pool.length < 3) {
    const [audius, fallbackYt] = await Promise.all([
      searchAudiusCatalog(queries[0] || seedTrack.title, limit),
      searchNativeOrProxyYt(queries[0] || seedTrack.title, limit),
    ]);
    pool = [...pool, ...audius, ...fallbackYt];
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
