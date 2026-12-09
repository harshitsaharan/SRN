import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { AudioQualityTier, DataNetworkMode, Track } from '../types/music';
import { generateProceduralCover, upgradeArtworkUrl } from '../utils/artworkEngine';
import { splitArtistCreditsList } from '../utils/artistCredits';
import { decryptSaavnMediaUrl } from '../utils/saavnCrypto';
import {
  cleanYoutubeChannelName,
  extractCleanSongTitle,
  filterOfficialArtistTracks,
  isCompilationOrJunkVideo,
  isOfficialArtistTrack,
} from './artistTrackFilter';
import { enrichTracksWithAudioFeatures } from './audioFeatureEnrichment';
import {
  computeVibeSimilarityScore,
  DEFAULT_VIBE_WEIGHTS,
  evaluateMusicalMatch,
  hasStrongMusicalEvidence,
  hasWesternLanguageContradiction,
  INDIC_GENRE_OR_LANG_RX,
  inferLanguageCode,
  inferTrackVibe,
  isAiOrJunkTrack,
  normalizeArtistKey,
} from './universalRecommendationEngine';
import {
  buildSongProfile,
  MUSICAL_TAXONOMY,
} from './musicIntelligenceProfile';
import { dedupeCanonicalTracks } from './trackCanonicalizer';

export interface ArtistMatch {
  id: string;
  name: string;
  imageUrl: string;
  token?: string;
  followers?: number;
  verified?: boolean;
}

export interface ArtistProfileDetails {
  imageUrl: string;
  biography: string;
  followers?: number;
  verified: boolean;
}

export interface CatalogSearchResult {
  tracks: Track[];
  totalAvailable: number;
  artists: ArtistMatch[];
  nextPage: number;
  hasMore: boolean;
}

export interface OfficialAlbum {
  id: string;
  title: string;
  artist: string;
  artworkUrl: string;
  trackCount: number;
  releaseDate: string;
  genre: string;
}

export interface CurrentChartResult {
  tracks: Track[];
  updatedAt: string;
  source: string;
}

const artistTokenById = new Map<string, string>();
const artistProfileCache = new Map<string, { details: ArtistProfileDetails; expiresAt: number }>();
const ARTIST_PROFILE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const STREAM_CACHE_TTL_MS = 20 * 60 * 1000;
const resolvedStreamCache = new Map<string, { url: string; expiresAt: number }>();
const inFlightStreamResolutions = new Map<string, Promise<string | null>>();

const STATION_CACHE_TTL_MS = 20 * 60 * 1000;
const stationMixCache = new Map<string, { tracks: Track[]; expiresAt: number }>();
const smartShuffleCache = new Map<string, { tracks: Track[]; expiresAt: number }>();

let preferredAudioQuality: AudioQualityTier = 'studio';
let preferredNetworkMode: DataNetworkMode = 'wifi';

export function setPreferredAudioQuality(
  quality: AudioQualityTier,
  networkMode: DataNetworkMode = 'wifi'
): void {
  if (preferredAudioQuality !== quality || preferredNetworkMode !== networkMode) {
    preferredAudioQuality = quality;
    preferredNetworkMode = networkMode;
    resolvedStreamCache.clear();
    stationMixCache.clear();
    smartShuffleCache.clear();
  }
}

function getTargetSaavnBitrate(has320: boolean): '320' | '160' | '96' {
  if (preferredAudioQuality === 'saver') return '96';
  if (preferredNetworkMode === 'cellular') return has320 ? '160' : '96';
  return has320 ? '320' : '160';
}

function upgradeLegacySaavnUrl(url: string, target: '320' | '160' | '96'): string {
  const https = url.replace(/^http:\/\//i, 'https://');
  if (target === '96') return https.replace(/_(160|320)\.mp4$/i, '_96.mp4');
  if (target === '160') return https.replace(/_(96|320)\.mp4$/i, '_160.mp4');
  return https.replace(/_(96|160)\.mp4$/i, '_320.mp4');
}

function compareStreamQuality(
  aBitrate: number,
  aIsMp4: boolean,
  bBitrate: number,
  bIsMp4: boolean
): number {
  if (preferredAudioQuality === 'saver') {
    if (aBitrate !== bBitrate) return aBitrate - bBitrate;
    return Number(bIsMp4) - Number(aIsMp4);
  }
  if (preferredNetworkMode === 'cellular') {
    const aCap = aBitrate <= 135000 ? 1 : 0;
    const bCap = bBitrate <= 135000 ? 1 : 0;
    if (aCap !== bCap) return bCap - aCap;
  }
  const bDiff = bBitrate - aBitrate;
  if (Math.abs(bDiff) >= 32000) return bDiff;
  if (aIsMp4 !== bIsMp4) return Number(bIsMp4) - Number(aIsMp4);
  return bDiff;
}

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

function metadataStrings(...values: unknown[]): string[] {
  for (const value of values) {
    if (typeof value === 'string') {
      const entries = value.split(/[,;|]/).map((item) => item.trim()).filter(Boolean);
      if (entries.length > 0) return entries;
    }
    if (Array.isArray(value)) {
      const entries = value
        .map((item) => {
          if (typeof item === 'string') return item.trim();
          if (item && typeof item === 'object' && 'name' in item) {
            return String((item as { name?: unknown }).name ?? '').trim();
          }
          return '';
        })
        .filter(Boolean);
      if (entries.length > 0) return entries;
    }
  }
  return [];
}

function metadataNumber(...values: unknown[]): number | undefined {
  for (const value of values) {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return undefined;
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

function raceFirstTruthy<T>(tasks: Promise<T | null>[]): Promise<T | null> {
  if (tasks.length === 0) return Promise.resolve(null);
  return new Promise<T | null>((resolve) => {
    let remaining = tasks.length;
    let settled = false;
    for (const p of tasks) {
      p.then(
        (val) => {
          if (settled) return;
          if (val !== null && val !== undefined && (!Array.isArray(val) || val.length > 0)) {
            settled = true;
            resolve(val);
            return;
          }
          remaining -= 1;
          if (remaining === 0) {
            settled = true;
            resolve(null);
          }
        },
        () => {
          if (settled) return;
          remaining -= 1;
          if (remaining === 0) {
            settled = true;
            resolve(null);
          }
        }
      );
    }
  });
}

function extractYtInitialDataJson(html: string): Record<string, unknown> | null {
  const markers = ['var ytInitialData =', 'window["ytInitialData"] =', 'ytInitialData ='];
  for (const marker of markers) {
    let idx = html.indexOf(marker);
    if (idx === -1) continue;
    idx = html.indexOf('{', idx + marker.length);
    if (idx === -1) continue;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = idx; i < html.length; i++) {
      const ch = html[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(html.slice(idx, i + 1)) as Record<string, unknown>;
          } catch {
            break;
          }
        }
      }
    }
  }
  return null;
}

async function httpGetJson<T = unknown>(
  url: string,
  timeoutMs = 5000,
  externalSignal?: AbortSignal,
  headers?: Record<string, string>,
  allowJavascriptContentType = false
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
      }).catch(() => null);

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
    if (!res.ok || (!ct.includes('json') && !(allowJavascriptContentType && ct.includes('javascript')))) {
      return null;
    }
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
  const proxyRes = await httpGetJson<Record<string, unknown>>(`/api/saavn?${qs}`, 5500, externalSignal);
  if (proxyRes) return proxyRes;
  if (externalSignal?.aborted) return null;
  return httpGetJson<Record<string, unknown>>(
    `https://www.jiosaavn.com/api.php?${qs}`,
    5500,
    externalSignal
  );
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
  const targetBitrate = getTargetSaavnBitrate(has320);
  const decrypted = decryptSaavnMediaUrl(encryptedUrl, targetBitrate);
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
  const rawLang = String(song.language || more?.language || '').trim().toLowerCase();
  const language =
    rawLang && !['unknown', 'instrumental', 'none', 'null'].includes(rawLang)
      ? rawLang
      : undefined;
  const rawGenres = metadataStrings(song.genre, more?.genre, song.genres, more?.genres);
  const genres =
    rawGenres.length > 0
      ? rawGenres
      : language
        ? [language.charAt(0).toUpperCase() + language.slice(1)]
        : [];
  const moodTags = metadataStrings(song.mood_tags, more?.mood_tags, song.moods, more?.moods);
  const releaseYear = metadataNumber(song.year, more?.year);
  const rawDur = Number(song.duration || more?.duration || 0);
  const dur = rawDur > 30 ? rawDur : 220;

  const rawImg = upgradeArtworkUrl(String(song.image || ''));
  if (!rawImg || !artist.trim() || artist === 'Artist' || title === 'Unknown Title') return null;
  const coverUrl = rawImg;

  const actualKbps = decrypted ? Number(targetBitrate) : 96;

  return {
    id: `saavn-${String(song.id || `${idx}-${tagHint}`)}`,
    title,
    artist,
    album,
    genre: genres[0] || 'Online Stream',
    duration: dur,
    bitrateKbps: actualKbps,
    sampleRate: 44100,
    channels: 2,
    fileSizeBytes: Math.round((actualKbps * 1000 * dur) / 8),
    format: decrypted ? `AAC / MP4 ${actualKbps}k` : 'AAC Preview',
    coverUrl,
    audioUrl,
    rawLrc: '',
    lyrics: [],
    isBuiltIn: false,
    cachedOffline: false,
    addedAt: Date.now(),
    sourceTier: 'ytmusic',
    sourceLabel: decrypted ? `Full-Length ${actualKbps}kbps` : 'Preview Clip (30s)',
    artistId: normalizeTitleKey(artist),
    albumId: normalizeTitleKey(album),
    genres,
    moodTags,
    releaseYear,
    playCount: metadataNumber(song.play_count, more?.play_count) ?? 0,
    language,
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
  const rawAudioUrl = dl[dl.length - 1]?.url || dl[dl.length - 1]?.link || '';
  if (!rawAudioUrl) return null;
  const targetBitrate = getTargetSaavnBitrate(true);
  const audioUrl = upgradeLegacySaavnUrl(rawAudioUrl, targetBitrate);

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
  const rawLang = String(song.language || '').trim().toLowerCase();
  const language =
    rawLang && !['unknown', 'instrumental', 'none', 'null'].includes(rawLang)
      ? rawLang
      : undefined;
  const rawGenres = metadataStrings(song.genre, song.genres);
  const genres =
    rawGenres.length > 0
      ? rawGenres
      : language
        ? [language.charAt(0).toUpperCase() + language.slice(1)]
        : [];
  const moodTags = metadataStrings(song.mood_tags, song.moods);
  const releaseYear = metadataNumber(song.year);
  const dur = Number(song.duration) > 30 ? Number(song.duration) : 220;
  const imgs = Array.isArray(song.image) ? (song.image as { url?: string; link?: string }[]) : [];
  const coverUrl = upgradeArtworkUrl(imgs[imgs.length - 1]?.url || imgs[imgs.length - 1]?.link || '');
  if (!coverUrl || !artist.trim() || artist === 'Artist' || title === 'Unknown Title') return null;

  const actualKbps = Number(targetBitrate);

  return {
    id: `saavn-${String(song.id || `${idx}-${tagHint}`)}`,
    title,
    artist,
    album,
    genre: genres[0] || 'Online Stream',
    duration: dur,
    bitrateKbps: actualKbps,
    sampleRate: 44100,
    channels: 2,
    fileSizeBytes: Math.round((actualKbps * 1000 * dur) / 8),
    format: `AAC / MP4 ${actualKbps}k`,
    coverUrl,
    audioUrl,
    rawLrc: '',
    lyrics: [],
    isBuiltIn: false,
    cachedOffline: false,
    addedAt: Date.now(),
    sourceTier: 'ytmusic',
    sourceLabel: `Full-Length ${actualKbps}kbps`,
    artistId: normalizeTitleKey(artist),
    albumId: normalizeTitleKey(album),
    genres,
    moodTags,
    releaseYear,
    playCount: metadataNumber(song.play_count) ?? 0,
    language,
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
  const json = await httpGetJson<{
    data?: { results?: Record<string, unknown>[]; total?: number };
    results?: Record<string, unknown>[];
  }>(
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
  const rankArtistResults = (matches: ArtistMatch[]): ArtistMatch[] => {
    const expected = normalizeTitleKey(cleanQuery);
    const deduped = new Map<string, ArtistMatch>();
    for (const match of matches) {
      const key = normalizeTitleKey(match.name);
      if (!key) continue;
      if (!deduped.has(key)) {
        deduped.set(key, match);
      }
    }
    const ranked = Array.from(deduped.values())
      .filter((match) => normalizeTitleKey(match.name) === expected)
      .sort((left, right) => {
        if (left.imageUrl.startsWith('data:image/svg+xml') && !right.imageUrl.startsWith('data:image/svg+xml')) return 1;
        if (!left.imageUrl.startsWith('data:image/svg+xml') && right.imageUrl.startsWith('data:image/svg+xml')) return -1;
        return right.name.length - left.name.length;
      });
    const others = Array.from(deduped.values())
      .filter((match) => normalizeTitleKey(match.name) !== expected)
      .sort((left, right) => {
        const leftName = normalizeTitleKey(left.name);
        const rightName = normalizeTitleKey(right.name);
        const leftStarts = leftName.startsWith(expected) ? 1 : 0;
        const rightStarts = rightName.startsWith(expected) ? 1 : 0;
        if (leftStarts !== rightStarts) return rightStarts - leftStarts;
        if (left.imageUrl.startsWith('data:image/svg+xml') !== right.imageUrl.startsWith('data:image/svg+xml')) {
          return left.imageUrl.startsWith('data:image/svg+xml') ? 1 : -1;
        }
        return leftName.length - rightName.length;
      });
    return [...ranked.slice(0, 1), ...others].slice(0, limit);
  };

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
          followers: metadataNumber(a.fan_count ?? a.followers),
          verified: a.isVerified === true || a.verified === true,
          imageUrl: img || '',
        };
      });
    if (mapped.length > 0) return rankArtistResults(mapped).slice(0, limit);
  }

  const json = await httpGetJson<{ data?: { results?: Record<string, unknown>[] } }>(
    `https://saavn.sumit.co/api/search/artists?query=${encodeURIComponent(cleanQuery)}&limit=${limit}`,
    4000,
    signal
  );
  const list = json?.data?.results || [];
  if (!Array.isArray(list)) return [];
  const mapped = list
    .filter((a) => a?.id && a?.name)
    .map((a) => {
      const imgs = Array.isArray(a.image) ? (a.image as { url?: string }[]) : [];
      const imageUrl = upgradeArtworkUrl(imgs[imgs.length - 1]?.url || '') || '';
      const id = String(a.id);
      const token = extractPermaToken(String(a.perma_url || ''));
      if (token) artistTokenById.set(id, token);
      return {
        id,
        name: decodeHtmlEntities(String(a.name)),
        imageUrl,
        token,
        followers: metadataNumber(a.fan_count ?? a.followers),
        verified: a.isVerified === true || a.verified === true,
      };
    });
  return rankArtistResults(mapped).slice(0, limit);
}

function getBiographyText(rawBio: unknown): string {
  let sections: unknown = rawBio;
  if (typeof rawBio === 'string') {
    try {
      sections = JSON.parse(rawBio) as unknown;
    } catch {
      sections = rawBio;
    }
  }

  const paragraphs = Array.isArray(sections)
    ? sections
        .map((section) => {
          if (typeof section === 'string') return section;
          if (!section || typeof section !== 'object') return '';
          const text = (section as Record<string, unknown>).text;
          return typeof text === 'string' ? text : '';
        })
        .filter(Boolean)
    : typeof sections === 'string'
      ? [sections]
      : [];

  return decodeHtmlEntities(
    paragraphs
      .join('\n\n')
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  ).slice(0, 1800);
}

export async function fetchArtistProfileDetails(
  artist: ArtistMatch,
  signal?: AbortSignal
): Promise<ArtistProfileDetails | null> {
  const cacheKey = artist.id || artist.name.trim().toLowerCase();
  const cached = artistProfileCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.details;
  if (signal?.aborted) return null;

  let token = artist.token || artistTokenById.get(artist.id);
  if (!token) {
    const matches = await searchMatchingArtists(artist.name, 4, signal);
    const normalizedName = artist.name.trim().toLowerCase();
    const match =
      matches.find((candidate) => candidate.name.trim().toLowerCase() === normalizedName) ??
      matches[0];
    token = match?.token;
  }
  if (!token || signal?.aborted) return null;

  const raw = await fetchJioSaavnDirect(
    {
      __call: 'webapi.get',
      token,
      type: 'artist',
      n_song: '0',
      n_album: '0',
      api_version: '4',
      _format: 'json',
      _marker: '0',
      ctx: 'web6dot0',
    },
    signal
  );
  if (!raw || signal?.aborted) return null;

  const biography = getBiographyText(raw.bio);
  const fanCount = Number(raw.fan_count);
  const imageUrl = upgradeArtworkUrl(String(raw.image || '')) || artist.imageUrl;
  const details: ArtistProfileDetails = {
    imageUrl,
    biography,
    ...(Number.isFinite(fanCount) && fanCount > 0 ? { followers: fanCount } : {}),
    verified: raw.isVerified === true || String(raw.isVerified).toLowerCase() === 'true',
  };
  artistProfileCache.set(cacheKey, {
    details,
    expiresAt: Date.now() + ARTIST_PROFILE_CACHE_TTL_MS,
  });
  return details;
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
      if (t && isOfficialArtistTrack(t, artistName) && !seen.has(t.id)) {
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
  const [s1, s2, appleSongs, audius, ytGlobal] = await Promise.all([
    fetchSaavnSongsPage(artistName, searchPage, 40, signal),
    fetchSaavnSongsPage(artistName, searchPage + 1, 40, signal),
    searchPage === 1 ? searchAppleOfficialSongs(artistName, 25, signal) : Promise.resolve([]),
    searchPage === 1 ? searchAudiusCatalog(artistName, 12, signal) : Promise.resolve([]),
    searchPage === 1 ? searchGlobalMusicProviders(artistName, 18, signal) : Promise.resolve([]),
  ]);

  const ytByKey = new Map<string, Track>();
  for (const yt of ytGlobal) {
    const key = stripTrackVariantKey(yt.title) || normalizeTitleKey(yt.title);
    if (key && !ytByKey.has(key)) ytByKey.set(key, yt);
  }
  const enrichedApple = appleSongs
    .filter((t) => isOfficialArtistTrack(t, artistName))
    .map((t) => {
      const key = stripTrackVariantKey(t.title) || normalizeTitleKey(t.title);
      const matchedYt = ytByKey.get(key);
      if (matchedYt && Math.abs((matchedYt.duration || t.duration) - t.duration) <= 35) {
        return { ...t, ytVideoId: matchedYt.ytVideoId, audioUrl: matchedYt.audioUrl || t.audioUrl };
      }
      return t;
    });

  const combinedOfficial = [
    ...filterOfficialArtistTracks([...s1.tracks, ...s2.tracks, ...audius], artistName),
    ...enrichedApple,
    ...filterOfficialArtistTracks(ytGlobal, artistName),
  ];

  const seenTitleKeys = new Set<string>();
  for (const t of combinedOfficial) {
    const titleKey = stripTrackVariantKey(t.title) || normalizeTitleKey(t.title);
    if (!seen.has(t.id) && (!titleKey || !seenTitleKeys.has(titleKey))) {
      seen.add(t.id);
      if (titleKey) seenTitleKeys.add(titleKey);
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
  const cleanQueryLower = cleanQuery.toLowerCase();
  const out: Track[] = [];
  for (const item of items) {
    const artwork = item.artwork as { '1000x1000'?: string; '480x480'?: string; '150x150'?: string } | undefined;
    const user = item.user as { name?: string } | undefined;
    const dur = Number(item?.duration || 0);
    const title = String(item?.title || '').trim();
    const artist = String(user?.name || '').trim();
    const artUrl = artwork?.['1000x1000'] || artwork?.['480x480'] || artwork?.['150x150'] || '';
    if (
      !item?.id ||
      !title ||
      !artist ||
      dur <= 38 ||
      dur > 540 ||
      !artUrl ||
      isCompilationOrJunkVideo(title, dur, artist, cleanQuery)
    ) {
      continue;
    }
    const id = String(item.id);
    const genre = String(item.genre || '');
    const built: Track = {
      id: `audius-${id}`,
      title,
      artist,
      album: genre || 'Global Stream',
      genre: genre || 'Online Stream',
      duration: dur,
      bitrateKbps: 320,
      sampleRate: 44100,
      channels: 2,
      fileSizeBytes: Math.round((320 * 1000 * dur) / 8),
      format: 'MP3 / Stream',
      coverUrl: upgradeArtworkUrl(artUrl),
      audioUrl: `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(id)}/stream?app_name=SRN`,
      rawLrc: '',
      lyrics: [],
      isBuiltIn: false,
      cachedOffline: false,
      addedAt: Date.now(),
      sourceTier: 'ytmusic',
      sourceLabel: 'Global Full Stream',
      artistId: normalizeTitleKey(artist),
      albumId: normalizeTitleKey(genre || 'Global Stream'),
      genres: genre ? [genre] : [],
      moodTags: metadataStrings(item.mood, item.moods, item.tags),
      releaseYear: metadataNumber(item.release_date, item.year),
      playCount: metadataNumber(item.play_count) ?? 0,
    };
    if (isAiOrJunkTrack(built) || isLowQualityVariant(built, cleanQueryLower)) continue;
    out.push(built);
    if (out.length >= limit) break;
  }
  return out;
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
  const cleanedTitle = extractCleanSongTitle(params.title, params.artist);
  return {
    id: `yt-${params.videoId}`,
    title: cleanedTitle,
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
      generateProceduralCover(cleanedTitle, params.artist, { label: 'GLOBAL' }),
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

async function searchPipedCatalog(
  cleanQuery: string,
  limit = 16,
  signal?: AbortSignal
): Promise<Track[]> {
  if (signal?.aborted) return [];

  const winner = await raceFirstTruthy(
    PIPED_INSTANCES.slice(0, 3).map(async (instance) => {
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
        2500,
        signal
      );

      const items = Array.isArray(data?.items) ? data.items : [];
      const tracks: Track[] = [];
      for (const item of items) {
        if (item.type && item.type !== 'stream') continue;
        const videoId = extractVideoIdFromUrl(item.url);
        if (!videoId) continue;
        const dur = Number(item.duration || 0);
        const title = item.title || cleanQuery;
        const artist = cleanYoutubeChannelName(item.uploaderName || 'Global Artist');
        if (!Number.isFinite(dur) || dur < 40 || dur > 900) continue;
        if (isCompilationOrJunkVideo(title, dur, artist, cleanQuery)) continue;
        const rawThumb = item.thumbnail || '';
        const thumb = rawThumb.startsWith('http')
          ? rawThumb
          : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
        const built = makeYtGlobalTrack({
          videoId,
          title,
          artist,
          duration: dur,
          thumbnail: thumb,
          sourceLabel: 'Global Music HD',
        });
        if (isAiOrJunkTrack(built)) continue;
        tracks.push(built);
        if (tracks.length >= limit) break;
      }
      return tracks.length > 0 ? tracks : null;
    })
  );
  return winner ?? [];
}
  async function searchInvidiousCatalog(
  cleanQuery: string,
  limit = 14,
  signal?: AbortSignal
): Promise<Track[]> {
  if (signal?.aborted) return [];

  const winner = await raceFirstTruthy(
    INVIDIOUS_INSTANCES.slice(0, 2).map(async (instance) => {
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
        2500,
        signal
      );

      if (!Array.isArray(list)) return null;
      const tracks: Track[] = [];
      for (const item of list) {
        if (!item.videoId) continue;
        const dur = Number(item.lengthSeconds || 0);
        const title = item.title || cleanQuery;
        const artist = cleanYoutubeChannelName(item.author || 'Global Artist');
        if (!Number.isFinite(dur) || dur < 40 || dur > 900) continue;
        if (isCompilationOrJunkVideo(title, dur, artist, cleanQuery)) continue;
        const rawThumb = item.videoThumbnails?.[0]?.url || '';
        const thumb = rawThumb.startsWith('http')
          ? rawThumb
          : `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`;
        const built = makeYtGlobalTrack({
          videoId: item.videoId,
          title,
          artist,
          duration: dur,
          thumbnail: thumb,
          sourceLabel: 'Worldwide Stream',
        });
        if (isAiOrJunkTrack(built)) continue;
        tracks.push(built);
        if (tracks.length >= limit) break;
      }
      return tracks.length > 0 ? tracks : null;
    })
  );
  return winner ?? [];
}

async function searchNativeOrProxyYt(
  cleanQuery: string,
  limit: number,
  signal?: AbortSignal
): Promise<Track[]> {
  if (signal?.aborted) return [];
  try {
    if (Capacitor.isNativePlatform()) {
      let data: {
        contents?: {
          twoColumnSearchResultsRenderer?: {
            primaryContents?: {
              sectionListRenderer?: { contents?: unknown[] };
            };
          };
        };
      } | null = null;
      try {
        const ytRes = await CapacitorHttp.post({
          url: 'https://www.youtube.com/youtubei/v1/search?prettyPrint=false',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          },
          data: {
            context: {
              client: {
                clientName: 'WEB',
                clientVersion: '2.20250227.01.00',
                hl: 'en',
                gl: 'US',
              },
            },
            query: `${cleanQuery} official audio`,
          },
          connectTimeout: 5500,
          readTimeout: 5500,
        });
        if (signal?.aborted) return [];
        if (ytRes.status >= 200 && ytRes.status < 300) {
          data = typeof ytRes.data === 'string' ? JSON.parse(ytRes.data) : ytRes.data;
        }
      } catch {
        data = null;
      }

      if (!data && !signal?.aborted) {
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
        data = extractYtInitialDataJson(html) as typeof data;
      }
      if (!data) return [];
      const sections =
        (data.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents ||
          []) as { itemSectionRenderer?: { contents?: { videoRenderer?: Record<string, any> }[] } }[];
      const tracks: Track[] = [];
      for (const sec of sections) {
        const contents = sec?.itemSectionRenderer?.contents || [];
        for (const entry of contents) {
          const v = entry?.videoRenderer;
          if (!v?.videoId) continue;
          const lengthText = v.lengthText?.simpleText;
          if (!lengthText) continue;
          const duration = parseDurationText(lengthText);
          if (duration < 40 || duration > 900) continue;
          const title = v.title?.runs?.map((r: { text?: string }) => r.text || '').join('') || cleanQuery;
          const rawArtist =
            v.ownerText?.runs?.map((r: { text?: string }) => r.text || '').join('') || 'YouTube Music';
          const artist = cleanYoutubeChannelName(rawArtist) || 'YouTube Music';
          if (isCompilationOrJunkVideo(title, duration, artist, cleanQuery)) continue;
          const thumbs = v.thumbnail?.thumbnails || [];
          const thumbnail =
            thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;
          const built = makeYtGlobalTrack({
            videoId: v.videoId,
            title,
            artist,
            duration,
            thumbnail,
            sourceLabel: 'YouTube Music Full Song',
          });
          if (isAiOrJunkTrack(built)) continue;
          tracks.push(built);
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
    }>(`/api/yt-search?q=${encodeURIComponent(cleanQuery)}&limit=${limit}`, 5800, signal);
    const items = Array.isArray(data?.items) ? data.items : [];
    return items
      .filter((item) => !isCompilationOrJunkVideo(item.title, Number(item.duration) || 225, item.artist, cleanQuery))
      .map((item) =>
        makeYtGlobalTrack({
          videoId: item.videoId,
          title: item.title,
          artist: cleanYoutubeChannelName(item.artist) || item.artist,
          duration: Number(item.duration) || 225,
          thumbnail: item.thumbnail,
          sourceLabel: 'YouTube Music Full Song',
        })
      )
      .filter((built) => !isAiOrJunkTrack(built));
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
  const nativeYt = await searchNativeOrProxyYt(cleanQuery, limit, signal);
  if (nativeYt.length > 0) return nativeYt;
  if (signal?.aborted) return [];
  const piped = await searchPipedCatalog(cleanQuery, limit, signal);
  if (piped.length > 0) return piped;
  if (signal?.aborted) return [];
  return searchInvidiousCatalog(cleanQuery, limit, signal);
}

function awaitWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T | null> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.resolve(null);
  return new Promise<T | null>((resolve) => {
    const onAbort = () => resolve(null);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(signal.aborted ? null : val);
      },
      () => {
        signal.removeEventListener('abort', onAbort);
        resolve(null);
      }
    );
  });
}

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
    return awaitWithAbort(existingPromise, signal);
  }

  const task = (async (): Promise<string | null> => {
    const cleanedSong = extractCleanSongTitle(track.title, track.artist);
    const cleanTitle = stripTrackVariantKey(cleanedSong) || normalizeTitleKey(cleanedSong);
    const artistCredits = splitArtistCredits(track.artist);
    const primaryArtist =
      artistCredits.find(
        (c) => !/\b(productions?|beats?|records|music|official|tv|reupload|lyrics)\b/i.test(c)
      ) ||
      artistCredits[0] ||
      track.artist;

    const pipedTasks = PIPED_INSTANCES.map(async (instance) => {
      const data = await httpGetJson<{
        audioStreams?: {
          url?: string;
          mimeType?: string;
          bitrate?: number;
        }[];
      }>(`${instance}/streams/${encodeURIComponent(videoId)}`, 2600);

      const streams = Array.isArray(data?.audioStreams) ? data.audioStreams : [];
      if (streams.length === 0) return null;

      const sorted = [...streams]
        .filter((s) => Boolean(s.url))
        .sort((a, b) =>
          compareStreamQuality(
            a.bitrate || 0,
            (a.mimeType || '').includes('mp4'),
            b.bitrate || 0,
            (b.mimeType || '').includes('mp4')
          )
        );
      return sorted[0]?.url ?? null;
    });

    const invidiousTasks = INVIDIOUS_INSTANCES.map(async (instance) => {
      const data = await httpGetJson<{
        adaptiveFormats?: {
          url?: string;
          type?: string;
          bitrate?: string | number;
        }[];
      }>(`${instance}/api/v1/videos/${encodeURIComponent(videoId)}`, 2600);

      const formats = Array.isArray(data?.adaptiveFormats) ? data.adaptiveFormats : [];
      const audioOnly = formats
        .filter((f) => Boolean(f.url) && (f.type || '').startsWith('audio/'))
        .sort((a, b) =>
          compareStreamQuality(
            Number(a.bitrate || 0),
            (a.type || '').includes('audio/mp4'),
            Number(b.bitrate || 0),
            (b.type || '').includes('audio/mp4')
          )
        );
      return audioOnly[0]?.url ?? null;
    });

    const directCatalogPromise = (async (): Promise<string | null> => {
      if (!cleanTitle || cleanTitle.length < 2) return null;
      const q = `${cleanTitle} ${
        ['artist', 'unknown artist', 'youtube music', 'global artist'].includes(primaryArtist.toLowerCase())
          ? ''
          : primaryArtist
      }`.trim();
      const [saavn, audius] = await Promise.all([
        fetchSaavnSongsPage(q, 1, 5).catch(() => ({ tracks: [] as Track[], total: 0 })),
        searchAudiusCatalog(q, 5).catch(() => [] as Track[]),
      ]);
      for (const cand of [...saavn.tracks, ...audius]) {
        if (!cand.audioUrl) continue;
        if (isCompilationOrJunkVideo(cand.title, cand.duration, cand.artist, cleanedSong)) continue;
        if (isLowQualityVariant(cand, cleanedSong.toLowerCase())) continue;
        if (track.duration > 40 && cand.duration > 40 && Math.abs(cand.duration - track.duration) > 35) {
          continue;
        }
        const candClean = extractCleanSongTitle(cand.title, cand.artist);
        const candKey = stripTrackVariantKey(candClean) || normalizeTitleKey(candClean);
        if (!candKey) continue;
        const titleMatch =
          candKey === cleanTitle ||
          (cleanTitle.length >= 4 && (candKey.includes(cleanTitle) || cleanTitle.includes(candKey)));
        if (!titleMatch) continue;
        const matchesAnyCredit = artistCredits.some((c) => isOfficialArtistTrack(cand, c));
        const onlyUploaderCredits =
          artistCredits.length === 0 ||
          artistCredits.every((c) =>
            /\b(productions?|beats?|records|music|official|tv|3d\s*audio)\b/i.test(c)
          );
        if (matchesAnyCredit || (onlyUploaderCredits && candKey === cleanTitle)) {
          return cand.audioUrl;
        }
      }
      return null;
    })();

    const nativeYtPromise = (async (): Promise<string | null> => {
      if (!Capacitor.isNativePlatform()) return null;
      try {
        const res = await CapacitorHttp.post({
          url: 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 13; en_US) gzip',
          },
          data: {
            videoId,
            context: {
              client: {
                clientName: 'ANDROID_VR',
                clientVersion: '1.60.19',
                androidSdkVersion: 33,
                hl: 'en',
                gl: 'US',
              },
            },
          },
          connectTimeout: 2600,
          readTimeout: 2600,
        });
        if (res.status < 200 || res.status >= 300) return null;
        const payload =
          typeof res.data === 'string'
            ? (JSON.parse(res.data) as { streamingData?: { adaptiveFormats?: { url?: string; mimeType?: string; bitrate?: number }[] } })
            : (res.data as { streamingData?: { adaptiveFormats?: { url?: string; mimeType?: string; bitrate?: number }[] } });
        const formats = Array.isArray(payload?.streamingData?.adaptiveFormats)
          ? payload.streamingData.adaptiveFormats
          : [];
        const audio = formats
          .filter((f) => Boolean(f.url) && (f.mimeType || '').startsWith('audio/'))
          .sort((a, b) =>
            compareStreamQuality(
              a.bitrate || 0,
              (a.mimeType || '').includes('mp4'),
              b.bitrate || 0,
              (b.mimeType || '').includes('mp4')
            )
          );
        return audio[0]?.url ?? null;
      } catch {
        return null;
      }
    })();

    const bestUrl = await raceFirstTruthy([
      directCatalogPromise,
      nativeYtPromise,
      ...pipedTasks,
      ...invidiousTasks,
    ]);
    if (bestUrl) {
      resolvedStreamCache.set(videoId, {
        url: bestUrl,
        expiresAt: Date.now() + STREAM_CACHE_TTL_MS,
      });
      return bestUrl;
    }
    return null;
  })().finally(() => {
    inFlightStreamResolutions.delete(videoId);
  });

  inFlightStreamResolutions.set(videoId, task);
  return awaitWithAbort(task, signal);
}

export async function resolveTrackPlaybackSource(
  track: Track,
  signal?: AbortSignal
): Promise<{
  audioUrl: string;
  isPreview: boolean;
  streamBadge: 'FULL' | 'PREVIEW';
  sourceLabel: string;
  format: string;
  bitrateKbps: number;
} | null> {
  if (signal?.aborted) return null;

  const existingAudio = (track.audioUrl || '').trim();
  const trackIsPreview =
    /preview/i.test(track.format || '') ||
    /preview/i.test(track.sourceLabel || '') ||
    /\/preview\b|mzstatic\.com.*preview|saavncdn.*_preview/i.test(existingAudio);

  if (existingAudio && !trackIsPreview) {
    return {
      audioUrl: existingAudio,
      isPreview: false,
      streamBadge: 'FULL',
      sourceLabel: track.sourceLabel || 'Full-Length Stream',
      format: track.format || 'Audio Stream',
      bitrateKbps: track.bitrateKbps || 256,
    };
  }

  if (track.ytVideoId) {
    const resolvedYt = await resolveTrackStreamUrl(track, signal);
    if (signal?.aborted) return null;
    if (resolvedYt) {
      return {
        audioUrl: resolvedYt,
        isPreview: false,
        streamBadge: 'FULL',
        sourceLabel: 'Matched Full-Length Stream',
        format: 'Global Stream AAC',
        bitrateKbps: track.bitrateKbps >= 128 ? track.bitrateKbps : 256,
      };
    }
  }

  if (existingAudio) {
    return {
      audioUrl: existingAudio,
      isPreview: true,
      streamBadge: 'PREVIEW',
      sourceLabel: 'Preview Clip (30s)',
      format: 'AAC Preview',
      bitrateKbps: track.bitrateKbps || 96,
    };
  }

  return null;
}

export async function prefetchTrackStream(
  track: Track | undefined,
  signal?: AbortSignal
): Promise<string | null> {
  if (!track || track.isBuiltIn || signal?.aborted) return null;
  if (track.audioUrl) return track.audioUrl;
  if (!track.ytVideoId) return null;
  return resolveTrackStreamUrl(track, signal);
}

interface AppleSongSearchResponse {
  results?: {
    wrapperType?: string;
    kind?: string;
    trackId?: number;
    artistId?: number;
    collectionId?: number;
    trackName?: string;
    artistName?: string;
    collectionName?: string;
    artworkUrl100?: string;
    trackTimeMillis?: number;
    primaryGenreName?: string;
    releaseDate?: string;
  }[];
}

async function searchAppleOfficialSongs(
  cleanQuery: string,
  limit = 20,
  signal?: AbortSignal
): Promise<Track[]> {
  if (!cleanQuery || signal?.aborted) return [];
  const encoded = encodeURIComponent(cleanQuery);
  const [globalData, inData] = await Promise.all([
    httpGetJson<AppleSongSearchResponse>(
      `https://itunes.apple.com/search?term=${encoded}&entity=song&media=music&limit=${limit}`,
      4500,
      signal,
      undefined,
      true
    ),
    limit >= 4
      ? httpGetJson<AppleSongSearchResponse>(
          `https://itunes.apple.com/search?term=${encoded}&country=IN&entity=song&media=music&limit=${Math.min(limit, 12)}`,
          4500,
          signal,
          undefined,
          true
        )
      : Promise.resolve(null),
  ]);
  const rawResults = [
    ...(Array.isArray(globalData?.results) ? globalData.results : []),
    ...(Array.isArray(inData?.results) ? inData.results : []),
  ];
  const seenTrackIds = new Set<number>();
  const results = rawResults.filter((item) => {
    if (!item.trackId || seenTrackIds.has(item.trackId)) return false;
    seenTrackIds.add(item.trackId);
    return true;
  });
  const out: Track[] = [];
  for (const item of results) {
    if (
      item.wrapperType !== 'track' ||
      item.kind !== 'song' ||
      !item.trackId ||
      !item.trackName?.trim() ||
      !item.artistName?.trim()
    ) {
      continue;
    }
    const dur = Math.round((item.trackTimeMillis ?? 0) / 1000);
    if (dur < 38 || dur > 540) continue;
    const title = item.trackName.trim();
    const artist = item.artistName.trim();
    if (isCompilationOrJunkVideo(title, dur, artist, cleanQuery)) continue;
    const coverUrl = item.artworkUrl100
      ? upgradeArtworkUrl(item.artworkUrl100)
      : generateProceduralCover(title, artist);
    const releaseYear = item.releaseDate ? parseInt(item.releaseDate.slice(0, 4), 10) : undefined;
    const genre = item.primaryGenreName?.trim() || 'Worldwide';
    out.push({
      id: `apple-song-${item.trackId}`,
      title,
      artist,
      album: item.collectionName?.trim() || 'Single',
      genre,
      duration: dur,
      bitrateKbps: 256,
      sampleRate: 48000,
      channels: 2,
      fileSizeBytes: Math.round((256 * 1000 * dur) / 8),
      format: 'Global Stream AAC',
      coverUrl,
      audioUrl: '',
      rawLrc: '',
      lyrics: [],
      isBuiltIn: false,
      cachedOffline: false,
      addedAt: Date.now(),
      sourceTier: 'ytmusic',
      sourceLabel: 'Official Global Catalog',
      artistId: normalizeTitleKey(artist),
      albumId: item.collectionId ? String(item.collectionId) : normalizeTitleKey(item.collectionName || ''),
      genres: genre ? [genre] : [],
      releaseYear: Number.isFinite(releaseYear) ? releaseYear : undefined,
      playCount: 450000,
    });
  }
  return out;
}

const officialArtworkCache = new Map<string, { coverUrl: string; album?: string } | null>();

function needsOfficialHdArtwork(coverUrl?: string): boolean {
  if (!coverUrl || !coverUrl.trim()) return true;
  if (coverUrl.startsWith('data:image/svg+xml')) return true;
  if (/(?:i\.ytimg\.com|img\.youtube\.com)/i.test(coverUrl)) return true;
  return false;
}

function isCredibleArtworkMatch(
  cand: Track,
  cleanTitle: string,
  artistCredits: string[]
): boolean {
  if (!cand.coverUrl || needsOfficialHdArtwork(cand.coverUrl)) return false;
  if (isCompilationOrJunkVideo(cand.title, cand.duration, cand.artist, cleanTitle)) return false;
  if (isLowQualityVariant(cand, cleanTitle)) return false;
  const candClean = extractCleanSongTitle(cand.title, cand.artist);
  const candTitle = stripTrackVariantKey(candClean) || normalizeTitleKey(candClean);
  if (!candTitle || !cleanTitle) return false;
  const titleMatches =
    candTitle === cleanTitle ||
    (candTitle.length >= 4 && cleanTitle.includes(candTitle)) ||
    (cleanTitle.length >= 4 && candTitle.includes(cleanTitle));
  if (!titleMatches) return false;

  const usableCredits = artistCredits
    .map((c) => normalizeTitleKey(c))
    .filter(
      (c) =>
        c.length >= 2 &&
        !['artist', 'unknown artist', 'youtube music', 'global artist'].includes(c)
    );
  if (usableCredits.length === 0) return true;

  const candArtist = normalizeTitleKey(cand.artist);
  const creditMatches = usableCredits.some(
    (credit) =>
      candArtist.includes(credit) ||
      credit.includes(candArtist) ||
      isOfficialArtistTrack(cand, credit)
  );
  if (creditMatches) return true;

  // If channel/uploader name was a label/beatmaker/reuploader (not the actual performer),
  // accept an exact title match from Apple Music or JioSaavn official catalog.
  const onlyLabelLikeCredits = usableCredits.every((c) =>
    /\b(productions?|records|music|beats?|official|studio|films?|audio|video|tv)\b/i.test(c)
  );
  return onlyLabelLikeCredits && candTitle === cleanTitle;
}

export async function resolveOfficialHdArtwork(
  track: Track,
  signal?: AbortSignal
): Promise<{ coverUrl: string; album?: string } | null> {
  if (!track?.title || signal?.aborted) return null;
  const upgradedExisting = track.coverUrl ? upgradeArtworkUrl(track.coverUrl) : '';
  if (upgradedExisting && !needsOfficialHdArtwork(upgradedExisting)) {
    return upgradedExisting !== track.coverUrl ? { coverUrl: upgradedExisting } : null;
  }

  const artistCredits = splitArtistCredits(track.artist || '');
  const primaryArtist = artistCredits[0] || track.artist || '';
  const cleanedDisplay = extractCleanSongTitle(track.title, track.artist);
  const cleanTitle = stripTrackVariantKey(cleanedDisplay) || normalizeTitleKey(cleanedDisplay);
  if (!cleanTitle) return null;

  const cacheKey = `${cleanTitle}::${artistCredits.map(normalizeTitleKey).join('|')}`;
  if (officialArtworkCache.has(cacheKey)) {
    return officialArtworkCache.get(cacheKey) ?? null;
  }

  const meaningfulCredits = artistCredits.filter(
    (c) => !/\b(productions?|beats?|reupload|lyrical|lyrics|tv|3d\s*audio)\b/i.test(c)
  );
  const queryArtists = Array.from(
    new Set([
      meaningfulCredits[meaningfulCredits.length - 1] || '',
      primaryArtist,
      '',
    ])
  ).filter((a, idx, arr) => idx === 0 || (a !== arr[0] && Boolean(a)) || a === '');

  try {
    for (const qArtist of queryArtists.slice(0, 2)) {
      if (signal?.aborted) return null;
      const query = `${cleanTitle} ${
        ['artist', 'unknown artist', 'youtube music', 'global artist'].includes(qArtist.toLowerCase())
          ? ''
          : qArtist
      }`.trim();

      const [appleHits, saavnHits] = await Promise.all([
        searchAppleOfficialSongs(query, 8, signal).catch(() => [] as Track[]),
        fetchSaavnSongsPage(query, 1, 5, signal)
          .then((r) => r.tracks)
          .catch(() => [] as Track[]),
      ]);
      if (signal?.aborted) return null;

      const appleMatch = appleHits.find((cand) => isCredibleArtworkMatch(cand, cleanTitle, artistCredits));
      if (appleMatch?.coverUrl) {
        const resolved = {
          coverUrl: upgradeArtworkUrl(appleMatch.coverUrl),
          album: appleMatch.album && appleMatch.album !== 'Single' ? appleMatch.album : undefined,
        };
        if (officialArtworkCache.size > 250) officialArtworkCache.clear();
        officialArtworkCache.set(cacheKey, resolved);
        return resolved;
      }

      const saavnMatch = saavnHits.find((cand) => isCredibleArtworkMatch(cand, cleanTitle, artistCredits));
      if (saavnMatch?.coverUrl) {
        const resolved = {
          coverUrl: upgradeArtworkUrl(saavnMatch.coverUrl),
          album: saavnMatch.album || undefined,
        };
        if (officialArtworkCache.size > 250) officialArtworkCache.clear();
        officialArtworkCache.set(cacheKey, resolved);
        return resolved;
      }
    }

    officialArtworkCache.set(cacheKey, null);
    return null;
  } catch {
    return null;
  }
}

export async function resolveAlternateTrackSource(
  track: Track,
  signal?: AbortSignal
): Promise<{ audioUrl?: string; ytVideoId?: string; coverUrl?: string; album?: string } | null> {
  if (signal?.aborted) return null;
  const primaryArtist = splitArtistCredits(track.artist)[0] || track.artist;
  const cleanTitle = stripTrackVariantKey(track.title) || normalizeTitleKey(track.title);
  const query = `${cleanTitle || track.title} ${primaryArtist}`.trim();
  const [saavn, globalList] = await Promise.all([
    fetchSaavnSongsPage(query, 1, 8, signal),
    searchGlobalMusicProviders(query, 8, signal),
  ]);

  const isGoodMatch = (cand: Track): boolean => {
    if (cand.id === track.id) return false;
    if (isCompilationOrJunkVideo(cand.title, cand.duration, cand.artist, track.title || query)) return false;
    if (isLowQualityVariant(cand, track.title.toLowerCase())) return false;
    const candTitle = stripTrackVariantKey(cand.title) || normalizeTitleKey(cand.title);
    if (!candTitle || !cleanTitle) return false;
    const titleMatches =
      candTitle === cleanTitle ||
      candTitle.includes(cleanTitle) ||
      (cleanTitle.length >= 4 && cleanTitle.includes(candTitle));
    if (!titleMatches) return false;
    if (track.duration > 40 && cand.duration > 40 && Math.abs(cand.duration - track.duration) > 50) {
      return false;
    }
    const artistNorm = normalizeTitleKey(primaryArtist);
    if (!artistNorm || artistNorm === 'artist') return true;
    const candArtistNorm = normalizeTitleKey(cand.artist);
    const titleHasArtist = normalizeTitleKey(cand.title).includes(artistNorm);
    return (
      isOfficialArtistTrack(cand, primaryArtist) ||
      candArtistNorm.includes(artistNorm) ||
      titleHasArtist
    );
  };

  const candidates = [...saavn.tracks, ...globalList]
    .filter(isGoodMatch)
    .sort((a, b) => scoreTrackRelevance(b, query.toLowerCase()) - scoreTrackRelevance(a, query.toLowerCase()));

  let fallbackYtId: string | undefined;
  for (const cand of candidates) {
    if (signal?.aborted) return null;
    const betterCover =
      needsOfficialHdArtwork(track.coverUrl) && !needsOfficialHdArtwork(cand.coverUrl)
        ? upgradeArtworkUrl(cand.coverUrl)
        : undefined;
    const betterAlbum =
      (!track.album || track.album === 'Global Music Catalog') &&
      cand.album &&
      cand.album !== 'Global Music Catalog'
        ? cand.album
        : undefined;
    if (cand.audioUrl && cand.audioUrl !== track.audioUrl) {
      return {
        audioUrl: cand.audioUrl,
        ytVideoId: cand.ytVideoId,
        coverUrl: betterCover,
        album: betterAlbum,
      };
    }
    if (cand.ytVideoId && cand.ytVideoId !== track.ytVideoId) {
      if (!fallbackYtId) fallbackYtId = cand.ytVideoId;
      const resolved = await resolveTrackStreamUrl(cand, signal);
      if (resolved) {
        return {
          audioUrl: resolved,
          ytVideoId: cand.ytVideoId,
          coverUrl: betterCover,
          album: betterAlbum,
        };
      }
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
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreTrackRelevance(track: Track, queryLower: string): number {
  const t = track.title.toLowerCase();
  const cleanTitle = normalizeTitleKey(track.title);
  const a = track.artist.toLowerCase();
  const cleanArtist = normalizeTitleKey(track.artist);
  const combined = `${cleanTitle} ${cleanArtist}`;
  let score = 0;

  if (t === queryLower || cleanTitle === queryLower) score += 110;
  else if (t.startsWith(queryLower) || cleanTitle.startsWith(queryLower)) score += 65;
  else if (t.includes(queryLower)) score += 35;

  if (
    cleanTitle.length >= 2 &&
    queryLower.startsWith(cleanTitle) &&
    cleanArtist &&
    queryLower.includes(cleanArtist.split(' ')[0])
  ) {
    score += 70;
  }

  if (a === queryLower || cleanArtist === queryLower) score += 75;
  else if (a.includes(queryLower)) score += 35;

  const tokens = queryLower.split(/\s+/).filter((w) => w.length >= 2);
  let matchedTokens = 0;
  for (const tok of tokens) {
    const inTitle = cleanTitle.includes(tok) || t.includes(tok);
    const inArtist = cleanArtist.includes(tok) || a.includes(tok);
    if (inTitle) score += 14;
    if (inArtist) score += 16;
    if (inTitle || inArtist || combined.includes(tok)) matchedTokens++;
  }
  if (tokens.length > 0 && matchedTokens === tokens.length) {
    score += 40;
  }

  const rawMeta = `${t} ${a}`;
  if (
    /\b(karaoke|instrumental version|tribute|sound-?alike|ringtone|cover version|originally performed by|in the style of|8d audio)\b|[\(\[\-|]\s*[^)\]\n]{0,40}\bcover\b/i.test(rawMeta) &&
    !/\b(karaoke|instrumental|tribute|cover|8d)\b/i.test(queryLower)
  ) {
    score -= 160;
  }
  if (
    /\b(remix|lofi|lo-fi|slowed|reverb|sped up|nightcore|mashup|unplugged|bass boosted|dj |clean version|clean edit)\b|\(clean\)|\[clean\]/i.test(rawMeta) &&
    !/\b(remix|lofi|lo-fi|slowed|reverb|sped up|nightcore|mashup|unplugged|dj|clean)\b/i.test(queryLower)
  ) {
    score -= 65;
  }
  if (/(?:\|\s*lyrics\b|\(lyrics\)|\[lyrics\]|\blyric\s*video\b)/i.test(t) && !/\blyric/i.test(queryLower)) {
    score -= 45;
  }
  if (isCompilationOrJunkVideo(track.title, track.duration, track.artist, queryLower)) {
    score -= 220;
  }
  if (/[°•●★☆✦✧]/.test(track.artist)) {
    score -= 65;
  }
  if (track.sourceLabel === 'Official Global Catalog') {
    score += 42;
  } else if (/\bofficial\s+audio\b/i.test(t) || track.id.startsWith('saavn-')) {
    score += 18;
  }

  if ((track.playCount ?? 0) > 0) {
    score += Math.min(20, Math.log10(Math.max(1, track.playCount ?? 1)) * 2.5);
  }
  if (track.audioUrl && track.bitrateKbps >= 256) score += 8;

  return score;
}

export async function searchOnlineCatalogPage(
  rawQuery: string,
  startPage = 1,
  signal?: AbortSignal
): Promise<CatalogSearchResult> {
  const cleanQuery = rawQuery.trim() || 'Global Top Hits';
  const queryLower = cleanQuery.toLowerCase();

  const [p1, p2, artists, appleSongs, globalTracks, audiusTracks] = await Promise.all([
    fetchSaavnSongsPage(cleanQuery, startPage, 35, signal),
    startPage === 1 ? fetchSaavnSongsPage(cleanQuery, startPage + 1, 25, signal) : Promise.resolve({ tracks: [], total: 0 }),
    startPage === 1 ? searchMatchingArtists(cleanQuery, 4, signal) : Promise.resolve([]),
    startPage === 1 ? searchAppleOfficialSongs(cleanQuery, 20, signal) : Promise.resolve([]),
    startPage === 1 ? searchGlobalMusicProviders(cleanQuery, 18, signal) : Promise.resolve([]),
    startPage === 1 ? searchAudiusCatalog(cleanQuery, 10, signal) : Promise.resolve([]),
  ]);

  const orderedGlobalTracks = [...globalTracks].sort(
    (a, b) => scoreTrackRelevance(b, queryLower) - scoreTrackRelevance(a, queryLower)
  );
  const ytByKey = new Map<string, Track>();
  for (const g of orderedGlobalTracks) {
    if (isCompilationOrJunkVideo(g.title, g.duration, g.artist, cleanQuery)) continue;
    const rawKey = stripTrackVariantKey(g.title) || normalizeTitleKey(g.title);
    const artistFirst = normalizeTitleKey(g.artist).split(' ')[0] || '';
    if (rawKey) {
      const k1 = `${rawKey}::${artistFirst}`;
      if (!ytByKey.has(k1)) ytByKey.set(k1, g);
    }
    const dashParts = g.title.split(/\s[-–—|:]\s/);
    if (dashParts.length >= 2) {
      const strippedDash =
        stripTrackVariantKey(dashParts.slice(1).join(' ')) ||
        normalizeTitleKey(dashParts.slice(1).join(' '));
      if (strippedDash) {
        const k2 = `${strippedDash}::${artistFirst}`;
        if (!ytByKey.has(k2)) ytByKey.set(k2, g);
      }
    }
  }
  const enrichedApple = appleSongs.map((a) => {
    const firstArtist = normalizeTitleKey(a.artist).split(' ')[0] || '';
    const titleKey = stripTrackVariantKey(a.title) || normalizeTitleKey(a.title);
    const key = `${titleKey}::${firstArtist}`;
    const ytMatch = ytByKey.get(key);
    if (ytMatch && Math.abs((ytMatch.duration || a.duration) - a.duration) <= 35) {
      return { ...a, ytVideoId: ytMatch.ytVideoId, audioUrl: ytMatch.audioUrl || a.audioUrl };
    }
    return a;
  });

  const appleArtByKey = new Map<string, { coverUrl: string; album: string }>();
  const officialArtByKey = new Map<string, { coverUrl: string; album: string }>();
  for (const official of [...enrichedApple, ...p1.tracks]) {
    if (needsOfficialHdArtwork(official.coverUrl)) continue;
    const cleanOff = extractCleanSongTitle(official.title, official.artist);
    const key = `${stripTrackVariantKey(cleanOff) || normalizeTitleKey(cleanOff)}::${
      normalizeTitleKey(official.artist).split(' ')[0] || ''
    }`;
    const upgraded = upgradeArtworkUrl(official.coverUrl);
    if (upgraded.includes('mzstatic.com') && !appleArtByKey.has(key)) {
      appleArtByKey.set(key, { coverUrl: upgraded, album: official.album });
    }
    if (!officialArtByKey.has(key)) {
      officialArtByKey.set(key, {
        coverUrl: upgraded,
        album: official.album,
      });
    }
  }

  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const combined: Track[] = [];

  const rawPool = [...p1.tracks, ...enrichedApple, ...orderedGlobalTracks, ...p2.tracks, ...audiusTracks];
  for (const rawTrack of rawPool) {
    let t = rawTrack;
    if (seenIds.has(t.id)) continue;
    if (isAiOrJunkTrack(t)) continue;
    if (isCompilationOrJunkVideo(t.title, t.duration, t.artist, cleanQuery)) continue;
    if (isLowQualityVariant(t, queryLower)) continue;
    const cleanT = extractCleanSongTitle(t.title, t.artist);
    const dedupeKey = `${stripTrackVariantKey(cleanT) || normalizeTitleKey(cleanT)}::${
      normalizeTitleKey(t.artist).split(' ')[0] || ''
    }`;
    if (dedupeKey.length > 4 && seenKeys.has(dedupeKey)) continue;
    if (needsOfficialHdArtwork(t.coverUrl)) {
      const artHit = officialArtByKey.get(dedupeKey);
      if (artHit) {
        t = {
          ...t,
          coverUrl: artHit.coverUrl,
          album: t.album && t.album !== 'Global Music Catalog' ? t.album : artHit.album,
        };
      }
    } else if (/saavncdn\.com/i.test(t.coverUrl)) {
      const appleHit = appleArtByKey.get(dedupeKey);
      if (appleHit) {
        t = { ...t, coverUrl: appleHit.coverUrl };
      }
    }
    seenIds.add(t.id);
    if (dedupeKey.length > 4) seenKeys.add(dedupeKey);
    combined.push(t);
  }

  const queryNorm = normalizeTitleKey(cleanQuery);
  const cleanArtistQuery = normalizeTitleKey(
    cleanQuery.replace(/\b(songs?|top|hits|music|official|audio)\b/gi, ' ')
  );
  const mergedArtists = [...artists];
  if (
    startPage === 1 &&
    !mergedArtists.some(
      (ar) => normalizeTitleKey(ar.name) === queryNorm || normalizeTitleKey(ar.name) === cleanArtistQuery
    )
  ) {
    const matchingAppleTrack = enrichedApple.find((t) => {
      const aNorm = normalizeTitleKey(t.artist);
      return aNorm === queryNorm || (cleanArtistQuery.length >= 3 && aNorm === cleanArtistQuery);
    });
    if (matchingAppleTrack) {
      mergedArtists.unshift({
        id: `apple-artist-${normalizeTitleKey(matchingAppleTrack.artist)}`,
        name: matchingAppleTrack.artist,
        imageUrl: matchingAppleTrack.coverUrl,
        verified: true,
      });
    }
  }

  const exactArtist = mergedArtists.find(
    (artist) =>
      normalizeTitleKey(artist.name) === queryNorm ||
      (cleanArtistQuery.length >= 3 && normalizeTitleKey(artist.name) === cleanArtistQuery)
  );
  const filteredArtistTracks = exactArtist
    ? filterOfficialArtistTracks(combined, exactArtist.name)
    : combined;
  const queryTracks = filteredArtistTracks.length >= 3 ? filteredArtistTracks : combined;
  queryTracks.sort((a, b) => scoreTrackRelevance(b, queryLower) - scoreTrackRelevance(a, queryLower));

  if (startPage === 1 && !signal?.aborted) {
    const artTargets = queryTracks.slice(0, 6).filter((t) => needsOfficialHdArtwork(t.coverUrl));
    if (artTargets.length > 0) {
      const resolvedMap = new Map<string, { coverUrl: string; album?: string }>();
      await Promise.all(
        artTargets.map(async (t) => {
          const hit = await resolveOfficialHdArtwork(t, signal).catch(() => null);
          if (hit?.coverUrl) resolvedMap.set(t.id, hit);
        })
      );
      if (resolvedMap.size > 0) {
        for (let i = 0; i < queryTracks.length; i++) {
          const hit = resolvedMap.get(queryTracks[i].id);
          if (hit?.coverUrl) {
            queryTracks[i] = {
              ...queryTracks[i],
              coverUrl: hit.coverUrl,
              album:
                queryTracks[i].album && queryTracks[i].album !== 'Global Music Catalog'
                  ? queryTracks[i].album
                  : hit.album || queryTracks[i].album,
            };
          }
        }
      }
    }
  }

  const totalAvailable = Math.max(p1.total, p2.total, queryTracks.length);
  const nextPage = startPage === 1 ? 3 : startPage + 1;
  const hasMore = p1.tracks.length > 0 && (nextPage - 1) * 35 < totalAvailable;

  return {
    tracks: queryTracks,
    totalAvailable,
    artists: mergedArtists.slice(0, 4),
    nextPage,
    hasMore,
  };
}export async function searchOnlineCatalog(
  rawQuery: string,
  limit = 40,
  signal?: AbortSignal
): Promise<Track[]> {
  const res = await searchOnlineCatalogPage(rawQuery, 1, signal);
  return res.tracks.slice(0, limit);
}

interface AppleAlbumSearchResponse {
  results?: {
    collectionId?: number;
    collectionName?: string;
    artistName?: string;
    artworkUrl100?: string;
    trackCount?: number;
    releaseDate?: string;
    primaryGenreName?: string;
    collectionType?: string;
  }[];
}

interface AppleAlbumTracksResponse {
  results?: {
    wrapperType?: string;
    trackId?: number;
    trackName?: string;
    artistName?: string;
    collectionName?: string;
    trackNumber?: number;
    trackTimeMillis?: number;
    previewUrl?: string;
  }[];
}

export async function searchOfficialAlbums(
  query: string,
  signal?: AbortSignal
): Promise<OfficialAlbum[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery || signal?.aborted) return [];
  const response = await httpGetJson<AppleAlbumSearchResponse>(
    `https://itunes.apple.com/search?term=${encodeURIComponent(cleanQuery)}&entity=album&media=music&limit=30`,
    7000,
    signal,
    undefined,
    true
  );
  const expected = normalizeTitleKey(cleanQuery);
  const excludedTitle = /\b(karaoke|tribute|instrumental|cover version|ringtone|sound.?alike|unofficial)\b/i;
  const albums = (response?.results ?? [])
    .filter(
      (result) =>
        Number.isFinite(result.collectionId) &&
        result.collectionType === 'Album' &&
        Boolean(result.collectionName?.trim()) &&
        Boolean(result.artistName?.trim()) &&
        (result.trackCount ?? 0) > 0 &&
        !excludedTitle.test(result.collectionName ?? '')
    )
    .map((result): OfficialAlbum => ({
      id: String(result.collectionId),
      title: result.collectionName!.trim(),
      artist: result.artistName!.trim(),
      artworkUrl: upgradeArtworkUrl(result.artworkUrl100 ?? ''),
      trackCount: result.trackCount!,
      releaseDate: result.releaseDate ?? '',
      genre: result.primaryGenreName ?? '',
    }));

  const unique = new Map<string, OfficialAlbum>();
  for (const album of albums) {
    const key = `${normalizeTitleKey(album.title)}::${normalizeTitleKey(album.artist)}`;
    if (!unique.has(key)) unique.set(key, album);
  }
  return [...unique.values()]
    .sort((left, right) => {
      const leftExact = normalizeTitleKey(left.title) === expected ? 1 : 0;
      const rightExact = normalizeTitleKey(right.title) === expected ? 1 : 0;
      if (leftExact !== rightExact) return rightExact - leftExact;
      return right.trackCount - left.trackCount;
    })
    .slice(0, 12);
}

export async function fetchOfficialAlbumTracks(
  album: OfficialAlbum,
  signal?: AbortSignal
): Promise<Track[]> {
  const response = await httpGetJson<AppleAlbumTracksResponse>(
    `https://itunes.apple.com/lookup?id=${encodeURIComponent(album.id)}&entity=song&limit=200`,
    8000,
    signal,
    undefined,
    true
  );
  const officialTracks = (response?.results ?? [])
    .filter(
      (item) =>
        item.wrapperType === 'track' &&
        Number.isFinite(item.trackId) &&
        Boolean(item.trackName?.trim()) &&
        Boolean(item.artistName?.trim())
    )
    .sort((left, right) => (left.trackNumber ?? 0) - (right.trackNumber ?? 0));
  const resolved: Track[] = new Array(officialTracks.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(4, officialTracks.length) }, async () => {
    while (!signal?.aborted) {
      const index = nextIndex++;
      const song = officialTracks[index];
      if (!song) return;
      const query = `${song.trackName} ${song.artistName}`;
      const { tracks } = await fetchSaavnSongsPage(query, 1, 8, signal);
      if (signal?.aborted) return;
      const expectedTitle = normalizeTitleKey(song.trackName!);
      const expectedArtist = normalizeTitleKey(song.artistName!);
      const playable = tracks
        .filter((track) => {
          const title = normalizeTitleKey(track.title);
          const artist = normalizeTitleKey(track.artist);
          const titleMatch =
            title === expectedTitle ||
            (title.length >= 10 &&
              expectedTitle.length >= 10 &&
              (title.startsWith(expectedTitle) || expectedTitle.startsWith(title)));
          const creditedLeadArtist = expectedArtist.split(',')[0].trim();
          return (
            titleMatch &&
            (artist.includes(creditedLeadArtist) ||
              creditedLeadArtist
                .split(/\s+/)
                .filter((word) => word.length > 3)
                .every((word) => artist.includes(word)))
          );
        })
        .sort((left, right) => {
          const leftExact = normalizeTitleKey(left.title) === expectedTitle ? 1 : 0;
          const rightExact = normalizeTitleKey(right.title) === expectedTitle ? 1 : 0;
          if (leftExact !== rightExact) return rightExact - leftExact;
          return right.bitrateKbps - left.bitrateKbps;
        })[0];

      let ytFallback: Track | undefined;
      let ytResolvedUrl = '';
      if (!playable?.audioUrl && !signal?.aborted) {
        const globalMatches = await searchGlobalMusicProviders(query, 4, signal);
        ytFallback = globalMatches.find((g) => {
          const t = normalizeTitleKey(g.title);
          return (
            Boolean(g.ytVideoId || g.audioUrl) &&
            (t.includes(expectedTitle) || expectedTitle.includes(t))
          );
        });
        if (ytFallback && !signal?.aborted) {
          ytResolvedUrl =
            ytFallback.audioUrl || (await resolveTrackStreamUrl(ytFallback, signal)) || '';
        }
      }

      const artwork = album.artworkUrl || playable?.coverUrl || ytFallback?.coverUrl || '';
      const duration =
        (song.trackTimeMillis ?? 0) / 1000 || playable?.duration || ytFallback?.duration || 0;
      const previewUrl = (song.previewUrl ?? '').replace(/^http:\/\//i, 'https://');
      const hasFullStream = Boolean(playable?.audioUrl || ytResolvedUrl);
      const isPreviewOnly = !hasFullStream && Boolean(previewUrl);
      const resolvedAudioUrl = playable?.audioUrl || ytResolvedUrl || previewUrl;
      const resolvedYtId = playable?.ytVideoId || ytFallback?.ytVideoId;

      resolved[index] = {
        id: `apple-album-${album.id}-${song.trackId}`,
        title: song.trackName!,
        artist: song.artistName!,
        album: song.collectionName || album.title,
        genre: album.genre || playable?.genre || 'Album',
        duration,
        bitrateKbps:
          playable?.bitrateKbps ?? (hasFullStream ? 256 : isPreviewOnly ? 96 : 0),
        sampleRate: playable?.sampleRate ?? 44100,
        channels: playable?.channels ?? 2,
        fileSizeBytes: playable?.fileSizeBytes ?? 0,
        format: hasFullStream
          ? playable?.format || 'Global Stream AAC'
          : isPreviewOnly
            ? 'AAC Preview'
            : 'Unknown',
        coverUrl: artwork,
        audioUrl: resolvedAudioUrl,
        rawLrc: playable?.rawLrc,
        lyrics: playable?.lyrics ?? [],
        isBuiltIn: false,
        cachedOffline: false,
        addedAt: Date.now(),
        ytVideoId: resolvedYtId,
        sourceTier: playable?.sourceTier ?? 'ytmusic',
        sourceLabel: hasFullStream
          ? 'Official album · matched full-length stream'
          : isPreviewOnly
            ? 'Official album · preview stream'
            : 'Official album · stream unavailable',
        artistId: normalizeTitleKey(song.artistName!),
        albumId: album.id,
        genres: album.genre ? [album.genre] : [],
      };
    }
  });
  await Promise.all(workers);
  return signal?.aborted ? [] : resolved.filter((track): track is Track => Boolean(track));
}

const CHART_CACHE_TTL_MS = 15 * 60 * 1000;
const currentChartCache = new Map<string, { result: CurrentChartResult; expiresAt: number }>();

interface AppleChartSong {
  artistName: string;
  name: string;
  artworkUrl100: string;
}

interface AppleChartFeed {
  feed?: {
    updated?: string | { label?: string };
    results?: AppleChartSong[];
  };
}

interface ITunesChartFeed {
  feed?: {
    entry?: {
      'im:name'?: { label?: string };
      'im:artist'?: { label?: string };
      'im:image'?: { label?: string }[];
      'im:collection'?: { 'im:name'?: { label?: string } };
    }[];
  };
}

interface RankedChartSong {
  song: AppleChartSong;
  score: number;
}

async function fetchAppleCountryChart(
  country: string,
  signal?: AbortSignal
): Promise<{ country: string; data: AppleChartFeed | null }> {
  const legacy = await httpGetJson<ITunesChartFeed>(
    `https://itunes.apple.com/${country}/rss/topsongs/limit=50/json`,
    6500,
    signal,
    undefined,
    true
  );
  const results = (legacy?.feed?.entry || [])
    .map((entry) => {
      const name = entry['im:name']?.label;
      const artistName = entry['im:artist']?.label;
      if (!name || !artistName) return null;
      const artworkUrl100 = entry['im:image']?.at(-1)?.label || '';
      return { name, artistName, artworkUrl100 };
    })
    .filter((song): song is AppleChartSong => Boolean(song));
  if (results.length > 0) {
    return { country, data: { feed: { updated: new Date().toISOString(), results } } };
  }

  const data = await httpGetJson<AppleChartFeed>(
    `https://rss.marketingtools.apple.com/api/v2/${country}/music/most-played/50/songs.json`,
    6500,
    signal
  );
  return { country, data };
}

function isChartTrackMatch(track: Track, song: AppleChartSong): boolean {
  const expectedTitle = normalizeTitleKey(song.name);
  const foundTitle = normalizeTitleKey(track.title);
  if (
    !expectedTitle ||
    (expectedTitle !== foundTitle &&
      !expectedTitle.includes(foundTitle) &&
      !foundTitle.includes(expectedTitle))
  ) {
    return false;
  }

  const expectedArtist = normalizeTitleKey(song.artistName.split(/,|&| feat\.| featuring /i)[0]);
  return expectedArtist.length > 2 && normalizeTitleKey(track.artist).includes(expectedArtist);
}

async function findPlayableChartTrack(
  song: AppleChartSong,
  signal?: AbortSignal,
  allowGlobalFallback = false
): Promise<Track | null> {
  if (signal?.aborted) return null;
  const query = `${song.name} ${song.artistName}`;
  const saavn = await fetchSaavnSongsPage(query, 1, 8, signal);
  if (signal?.aborted) return null;
  let match = saavn.tracks.find((track) => isChartTrackMatch(track, song));

  if (!match && allowGlobalFallback && !signal?.aborted) {
    const globalTracks = await searchGlobalMusicProviders(query, 8, signal);
    if (signal?.aborted) return null;
    match = globalTracks.find((track) => isChartTrackMatch(track, song));
  }
  if (!match || signal?.aborted) return null;

  const coverUrl = song.artworkUrl100
    ? upgradeArtworkUrl(song.artworkUrl100)
    : upgradeArtworkUrl(match.coverUrl);
  return {
    ...match,
    title: song.name,
    artist: song.artistName,
    album: match.album || 'Chart track',
    coverUrl,
    sourceLabel: 'Apple Music chart · playable catalog match',
  };
}

export async function fetchCurrentChartTracks(
  chart: 'global' | 'india',
  signal?: AbortSignal,
  limit = 50
): Promise<CurrentChartResult> {
  const resultLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const cacheKey = `${chart}:${resultLimit}`;
  const cached = currentChartCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.result;

  const countries = chart === 'india' ? ['in'] : ['us', 'gb', 'au', 'ca', 'in', 'jp', 'br'];
  const feeds = await Promise.all(countries.map((country) => fetchAppleCountryChart(country, signal)));
  if (signal?.aborted) return { tracks: [], updatedAt: '', source: '' };

  const availableFeeds = feeds.filter((entry) => Array.isArray(entry.data?.feed?.results));
  if (availableFeeds.length === 0) {
    throw new Error('Current Apple Music charts are unavailable.');
  }

  const ranked = new Map<string, RankedChartSong>();
  const latestUpdatedAt =
    availableFeeds
      .map((entry) => {
        const updated = entry.data?.feed?.updated;
        return typeof updated === 'string' ? updated : updated?.label || '';
      })
      .filter(Boolean)
      .sort()
      .at(-1) || '';
  for (const { data } of availableFeeds) {
    const songs = data?.feed?.results || [];
    songs.forEach((song, index) => {
      if (!song?.name || !song.artistName) return;
      const key = `${normalizeTitleKey(song.name)}::${normalizeTitleKey(song.artistName)}`;
      const score = 1 / (index + 5);
      const existing = ranked.get(key);
      if (existing) existing.score += score;
      else ranked.set(key, { song, score });
    });
  }

  const candidates = Array.from(ranked.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, resultLimit);
  const tracks: Track[] = new Array(candidates.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(8, candidates.length) }, async () => {
    while (!signal?.aborted) {
      const index = nextIndex++;
      if (index >= candidates.length) return;
      const playable = await findPlayableChartTrack(
        candidates[index].song,
        signal,
        chart === 'global'
      );
      if (playable) tracks[index] = playable;
    }
  });
  await Promise.all(workers);
  if (signal?.aborted) return { tracks: [], updatedAt: '', source: '' };

  const resultTracks = tracks.filter((track): track is Track => Boolean(track));
  const source =
    chart === 'india'
      ? 'Official Apple India Top Songs chart'
      : `Apple country-chart aggregate (${availableFeeds.map((entry) => entry.country.toUpperCase()).join(', ')})`;
  const result = { tracks: resultTracks, updatedAt: latestUpdatedAt, source };
  if (resultTracks.length > 0) {
    currentChartCache.set(cacheKey, { result, expiresAt: Date.now() + CHART_CACHE_TTL_MS });
  }
  return result;
}

interface RadioPlaylistRef {
  id: string;
  title: string;
  language: string;
  isDedicated: boolean;
}

interface ArtistRadioContext {
  topSongs: Track[];
  playlists: RadioPlaylistRef[];
  inferredLanguage: string;
}

const RADIO_CACHE_TTL_MS = 25 * 60 * 1000;
const artistRadioContextCache = new Map<string, { data: ArtistRadioContext; expiresAt: number }>();
const radioPlaylistTracksCache = new Map<string, { tracks: Track[]; expiresAt: number }>();

const RADIO_LANGUAGE_PATTERNS: Array<{ lang: string; pattern: RegExp }> = [
  { lang: 'punjabi', pattern: /\bpunjabi\b/i },
  { lang: 'haryanvi', pattern: /\bharyanvi\b/i },
  { lang: 'hindi', pattern: /\b(hindi|bollywood)\b/i },
  { lang: 'bhojpuri', pattern: /\bbhojpuri\b/i },
  { lang: 'tamil', pattern: /\btamil\b/i },
  { lang: 'telugu', pattern: /\btelugu\b/i },
  { lang: 'malayalam', pattern: /\bmalayalam\b/i },
  { lang: 'kannada', pattern: /\bkannada\b/i },
  { lang: 'marathi', pattern: /\bmarathi\b/i },
  { lang: 'bengali', pattern: /\bbengali\b/i },
  { lang: 'gujarati', pattern: /\bgujarati\b/i },
  { lang: 'rajasthani', pattern: /\brajasthani\b/i },
  { lang: 'urdu', pattern: /\burdu\b/i },
  { lang: 'korean', pattern: /\b(korean|k-?pop)\b/i },
  { lang: 'spanish', pattern: /\b(spanish|latin|reggaeton)\b/i },
  { lang: 'english', pattern: /\b(english|international|pop)\b/i },
];

function splitArtistCredits(rawArtist: string): string[] {
  return splitArtistCreditsList(rawArtist, {
    includePipe: true,
    includeBullet: true,
    includeSlash: true,
    includeWith: true,
    includeAnd: true,
  })
    .map((part) =>
      part
        .replace(/\b(Official|VEVO|Music|Topic|Records|Label)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter(
      (name) =>
        name.length >= 2 &&
        !['artist', 'various artists', 'local library'].includes(name.toLowerCase())
    );
}

function inferLanguageFromText(text: string): string {
  const lower = text.toLowerCase();
  if (/[\u0A00-\u0A7F]/.test(text)) return 'punjabi';
  if (/[\u0900-\u097F]/.test(text)) return 'hindi';
  if (/[\u0B80-\u0BFF]/.test(text)) return 'tamil';
  if (/[\u0C00-\u0C7F]/.test(text)) return 'telugu';
  if (/[\u0C80-\u0CFF]/.test(text)) return 'kannada';
  if (/[\u0D00-\u0D7F]/.test(text)) return 'malayalam';
  if (/[\u0980-\u09FF]/.test(text)) return 'bengali';
  if (/[\uAC00-\uD7AF]/.test(text)) return 'korean';

  for (const entry of RADIO_LANGUAGE_PATTERNS) {
    if (entry.pattern.test(lower)) return entry.lang;
  }
  return '';
}

const LANG_CODE_TO_NAME: Record<string, string> = {
  hi: 'hindi',
  pa: 'punjabi',
  bgc: 'haryanvi',
  ur: 'urdu',
  ta: 'tamil',
  te: 'telugu',
  kn: 'kannada',
  ml: 'malayalam',
  bn: 'bengali',
  ko: 'korean',
  es: 'spanish',
  ja: 'japanese',
  ar: 'arabic',
  fr: 'french',
  pt: 'portuguese',
  bho: 'bhojpuri',
  mr: 'marathi',
  gu: 'gujarati',
  raj: 'rajasthani',
};

function inferTrackLanguageHint(track: Track): string {
  if (hasWesternLanguageContradiction(track)) {
    return 'english';
  }
  const titleArtistCode = inferLanguageCode(
    `${track.title || ''} ${track.album || ''} ${track.artist || ''}`
  );
  if (titleArtistCode !== 'en' && titleArtistCode !== 'unknown') {
    return LANG_CODE_TO_NAME[titleArtistCode] || titleArtistCode;
  }

  const text = `${track.genre || ''} ${(track.genres ?? []).join(' ')} ${track.album || ''} ${
    track.title || ''
  } ${track.artist || ''}`;
  const lowerText = text.toLowerCase();
  if (
    /\b(punjabi|bhangra|jatt|gabru|pind|mutiyar|yaari|mitran|sohneya|akhiyan|patiala|chandigarh|kudi|mundey|sanu|tenu|karda|kardi|naal|qismat|pendu|patlo|sardari|wakhra|gallan|nachde|gaddi)\b/.test(
      lowerText
    )
  ) {
    return 'punjabi';
  }
  if (
    /\b(zamana|zindagi|mohabbat|ishq|pyar|pyaar|dil|duniya|tanhai|bewafa|khwab|yaad|yaadein|safar|humdum|humdard|deewana|diwana|maahi|rabba|khuda|sanam|jaan|jaana|tera|mera|teri|meri|humko|tumko|ho\s+gaya|ho\s+gayi|nahi|kyu|karke|kehna|dhundhta|zimedari|ishqiya|fariyad|chahta|hoon|khamosh|khamoshi|alvida|dooriyan|dooriyaan|kali\s+raat|raat|awara|dhokha|barsaat|sukoon|junoon|rooh|ehsaas|arzoo|maula|duaa|sajna|naina|aankhon|chandni|kismat|kahani|saath)\b/.test(
      lowerText
    )
  ) {
    return 'hindi';
  }
  const direct = (track.language || '').trim().toLowerCase();
  if (direct && !['unknown', 'instrumental', 'none'].includes(direct)) return direct;
  return inferLanguageFromText(text);
}

function detectRadioMoods(track: Track): string[] {
  const poisonedIndic = hasWesternLanguageContradiction(track);
  const rawGenres = [track.genre || '', ...(track.genres ?? [])]
    .map((g) => g.trim())
    .filter(
      (g) =>
        Boolean(g) &&
        !/^(online stream|worldwide|global stream|official global catalog|youtube music|youtube music radio|jiosaavn|unknown|album|music)$/i.test(
          g
        ) &&
        !(poisonedIndic && INDIC_GENRE_OR_LANG_RX.test(g))
    );
  const metaHaystack = `${rawGenres.join(' ')} ${(track.moodTags ?? []).join(' ')}`.toLowerCase();
  const moods: string[] = [];
  const scan = (haystack: string, allowTitleLove: boolean) => {
    if (/\b(bhajan|aarti|chalisa|kirtan|sufi|gurbani|shabad|devotional|bhakti)\b/.test(haystack))
      moods.push('devotional');
    if (
      /\b(hip[\s-]?hop|rap|gangsta|drill|trap|badmosh|mafia|jatt|gang|bandook|boom)\b/.test(
        haystack
      )
    )
      moods.push('hip hop');
    if (/\b(sad|heartbreak|bewafa|dard|broken|cry|pain|tanhai|judai|alone|emotional)\b/.test(haystack))
      moods.push('sad');
    if (allowTitleLove && /\b(love|romantic|ishq|pyaar|pyar|dil|mohabbat|romance)\b/.test(haystack))
      moods.push('romantic');
    if (/\b(party|dance|club|dj|bhangra|nach|disco|groove|banger)\b/.test(haystack))
      moods.push('party');
    if (/\b(lo-?fi|lofi|chill|acoustic|unplugged|slowed|reverb|ambient|mellow)\b/.test(haystack))
      moods.push('chill');
    if (/\b(workout|gym|pump|beast|power|cardio)\b/.test(haystack)) moods.push('workout');
    if (/\b(k-?pop|kpop|bts|blackpink|jung kook|twice|stray kids)\b/.test(haystack))
      moods.push('k-pop');
  };

  scan(metaHaystack, true);
  if (
    moods.length === 0 &&
    rawGenres.length === 0 &&
    typeof track.energy !== 'number' &&
    typeof track.tempo !== 'number'
  ) {
    scan(`${track.title} ${track.album}`.toLowerCase(), false);
  }
  return Array.from(new Set(moods));
}

function stripTrackVariantKey(title: string): string {
  return normalizeTitleKey(title)
    .replace(
      /\b(slowed|reverb|lofi|lo fi|remix|unplugged|acoustic|karaoke|instrumental|live|sped up|nightcore|8d|audio|video|official|version|edit)\b/g,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function isLowQualityVariant(candidate: Track, seedTitleLower: string): boolean {
  const metaLower = `${candidate.title} ${candidate.artist}`.toLowerCase();
  if (/[°•●★☆✦✧]/.test(candidate.artist)) {
    return true;
  }
  if (
    /\b(karaoke|ringtone|8d\s*audio|reaction|tutorial|interview|tribute|sound-?alike|cover\s+version|(?:acoustic|piano|guitar|violin|flute|vocal|lofi|lo-?fi|female|male)\s+cover|cover\s+by|originally\s+performed\s+by|in\s+the\s+style\s+of|8-?bit|chiptune|emulation|bootleg|zzang|top\s*\d+|best\s+of|jukebox|full\s+album|compilation|megamix|beat\s*tape|type\s*beat|freestyle\s*beat|hip[\s-]?hop\s*beat|rap\s*beat|boom\s*bap\s*beat|underground\s+hip[\s-]?hop|gaming\s*(hip[\s-]?hop|music|mix)|hip[\s-]?hop\s*exercise)\b|[\(\[\-|]\s*[^)\]\n]{0,40}\bcover\b/i.test(
      metaLower
    ) &&
    !/\b(karaoke|8d|tribute|cover|top\s*\d+|best\s+of|jukebox|compilation|beat\s*tape|type\s*beat)\b/i.test(
      seedTitleLower
    )
  ) {
    return true;
  }
  const seedIsEditOrRemix =
    /\b(slowed|reverb|lofi|lo-fi|chill|remix|sped up|mashup|nightcore|unplugged|acoustic|clean|live|reprise|bass)\b/i.test(
      seedTitleLower
    );
  if (
    !seedIsEditOrRemix &&
    /\b(slowed\s*\+\s*reverb|slowed\s*(?:&|and)?\s*reverb|sped\s*up|8d|nightcore|bass\s*boost(?:ed)?|mash[\s-]?up|hip[\s-]?hop\s*mix|party\s*mix|dj\s*mix|reprise|female\s+version|male\s+version|clean\s+version|clean\s+edit)\b|\(clean\)|\[clean\]|[\(\[]\s*[^)\]\n]{0,30}\b(?:unplugged|acoustic|slowed|reverb|lofi|lo-?fi)\b/i.test(
      metaLower
    )
  ) {
    return true;
  }
  return false;
}

async function fetchSaavnPlaylistTracks(
  listId: string,
  fallbackLanguage?: string,
  signal?: AbortSignal
): Promise<Track[]> {
  if (!listId || signal?.aborted) return [];
  const cached = radioPlaylistTracksCache.get(listId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.tracks;
  }
  const raw = await fetchJioSaavnDirect(
    {
      __call: 'playlist.getDetails',
      listid: listId,
      _format: 'json',
      _marker: '0',
      ctx: 'web6dot0',
    },
    signal
  );
  const songs = Array.isArray(raw?.songs)
    ? (raw.songs as Record<string, unknown>[])
    : Array.isArray(raw?.list)
      ? (raw.list as Record<string, unknown>[])
      : [];
  const mapped = songs
    .map((song, idx) => mapDirectSaavnSongToTrack(song, idx, `radio-${listId}`))
    .filter((t): t is Track => t !== null)
    .map((t) =>
      !t.language && fallbackLanguage
        ? {
            ...t,
            language: fallbackLanguage,
            genres:
              t.genres && t.genres.length > 0
                ? t.genres
                : [fallbackLanguage.charAt(0).toUpperCase() + fallbackLanguage.slice(1)],
            genre:
              t.genre && t.genre !== 'Online Stream'
                ? t.genre
                : fallbackLanguage.charAt(0).toUpperCase() + fallbackLanguage.slice(1),
          }
        : t
    );
  if (mapped.length > 0) {
    radioPlaylistTracksCache.set(listId, {
      tracks: mapped,
      expiresAt: Date.now() + RADIO_CACHE_TTL_MS,
    });
  }
  return mapped;
}

async function fetchArtistRadioContext(
  artistName: string,
  signal?: AbortSignal
): Promise<ArtistRadioContext | null> {
  const cleanName = artistName.trim();
  if (!cleanName || signal?.aborted) return null;
  const cacheKey = cleanName.toLowerCase();
  const cached = artistRadioContextCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const matches = await searchMatchingArtists(cleanName, 3, signal);
  const expectedArtistKey = normalizeTitleKey(cleanName);
  const exact = matches.find((m) => {
    const k = normalizeTitleKey(m.name);
    return (
      k === expectedArtistKey ||
      (expectedArtistKey.length >= 4 &&
        k.split(/\s+/).every((w) => expectedArtistKey.includes(w)))
    );
  });
  const token = exact?.token || (exact?.id ? artistTokenById.get(exact.id) : undefined);
  if (!token || signal?.aborted) return null;

  const raw = await fetchJioSaavnDirect(
    {
      __call: 'webapi.get',
      token,
      type: 'artist',
      p: '0',
      n_song: '18',
      n_album: '0',
      api_version: '4',
      _format: 'json',
      _marker: '0',
      ctx: 'web6dot0',
    },
    signal
  );
  if (!raw || signal?.aborted) return null;

  const topSongs = (Array.isArray(raw.topSongs) ? (raw.topSongs as Record<string, unknown>[]) : [])
    .map((song, idx) => mapDirectSaavnSongToTrack(song, idx, `top-${cacheKey}`))
    .filter((t): t is Track => t !== null);

  const mapPlaylists = (arr: unknown, isDedicated: boolean): RadioPlaylistRef[] =>
    (Array.isArray(arr) ? arr : [])
      .map((entry): RadioPlaylistRef | null => {
        if (!entry || typeof entry !== 'object') return null;
        const item = entry as Record<string, unknown>;
        const more = (item.more_info as Record<string, unknown> | undefined) ?? undefined;
        const id = String(item.id || '').trim();
        const title = decodeHtmlEntities(String(item.title || '').trim());
        const lang = String(more?.language || item.language || '')
          .trim()
          .toLowerCase();
        if (!id || !title) return null;
        return { id, title, language: lang, isDedicated };
      })
      .filter((p): p is RadioPlaylistRef => p !== null);

  const dedicated = mapPlaylists(raw.dedicated_artist_playlist, true);
  const featured = mapPlaylists(raw.featured_artist_playlist, false);
  const playlists = [...dedicated, ...featured];

  const langCounts = new Map<string, number>();
  for (const s of topSongs) {
    if (s.language) langCounts.set(s.language, (langCounts.get(s.language) ?? 0) + 2);
  }
  for (const p of dedicated) {
    if (p.language) langCounts.set(p.language, (langCounts.get(p.language) ?? 0) + 3);
  }
  for (const p of featured.slice(0, 5)) {
    if (p.language) langCounts.set(p.language, (langCounts.get(p.language) ?? 0) + 1);
  }
  const inferredLanguage =
    [...langCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';

  const context: ArtistRadioContext = { topSongs, playlists, inferredLanguage };
  artistRadioContextCache.set(cacheKey, {
    data: context,
    expiresAt: Date.now() + RADIO_CACHE_TTL_MS,
  });
  return context;
}

function isCredibleSeedMatch(cand: Track, seedTitleKey: string, seedArtistKey: string): boolean {
  const candTitle = stripTrackVariantKey(cand.title) || normalizeTitleKey(cand.title);
  if (!candTitle || !seedTitleKey) return false;
  const titleMatch =
    candTitle === seedTitleKey ||
    (candTitle.length >= 4 && seedTitleKey.includes(candTitle)) ||
    (seedTitleKey.length >= 4 && candTitle.includes(seedTitleKey));
  if (!titleMatch) return false;
  if (!seedArtistKey || seedArtistKey === 'artist' || seedArtistKey === 'local library') return true;
  const candArtist = normalizeTitleKey(cand.artist);
  return candArtist.includes(seedArtistKey) || seedArtistKey.includes(candArtist);
}

function isHighEnergyMood(moods: string[]): boolean {
  return moods.some((m) => ['hip hop', 'party', 'workout'].includes(m));
}

function isLowEnergyOrEmotionalMood(moods: string[]): boolean {
  return moods.some((m) => ['sad', 'chill', 'romantic'].includes(m));
}

function scoreShuffleVibeMatch(params: {
  candidate: Track;
  seedTrack: Track;
  resolvedArtist: string;
  coArtists: string[];
  effectiveLanguage: string;
  effectiveMoods: string[];
}): number {
  const {
    candidate,
    seedTrack,
    resolvedArtist,
    coArtists,
    effectiveLanguage,
    effectiveMoods,
  } = params;

  let score = 0;
  const candArtistNorm = normalizeTitleKey(candidate.artist);
  const seedArtistNorm = normalizeTitleKey(resolvedArtist);
  const candTitleLower = candidate.title.toLowerCase();
  const candMoods = deriveEffectiveRadioMoods(candidate);
  const candLang = hasWesternLanguageContradiction(candidate)
    ? 'english'
    : inferTrackLanguageHint(candidate) ||
      candidate.language ||
      inferLanguageFromText(`${candidate.title} ${candidate.album} ${candidate.artist}`);

  if (effectiveMoods.length > 0) {
    const moodOverlap = effectiveMoods.filter((m) => candMoods.includes(m)).length;
    if (moodOverlap > 0) {
      score += moodOverlap * 34;
    } else if (candMoods.length > 0) {
      score -= 10;
    }

    const seedCalm = isLowEnergyOrEmotionalMood(effectiveMoods) && !isHighEnergyMood(effectiveMoods);
    const seedHype = isHighEnergyMood(effectiveMoods) && !isLowEnergyOrEmotionalMood(effectiveMoods);
    const candCalm = isLowEnergyOrEmotionalMood(candMoods) && !isHighEnergyMood(candMoods);
    const candHype = isHighEnergyMood(candMoods) && !isLowEnergyOrEmotionalMood(candMoods);

    if ((seedCalm && candHype) || (seedHype && candCalm)) {
      score -= 42;
    }

    if (
      effectiveMoods.includes('devotional') &&
      !candMoods.includes('devotional') &&
      !/\b(bhajan|aarti|shabad|gurbani|sufi|kirtan)\b/i.test(candTitleLower)
    ) {
      score -= 24;
    }
  }

  if (candidate.smartReason === 'Related track radio') {
    score += 24;
  }

  if (seedArtistNorm && candArtistNorm.includes(seedArtistNorm)) {
    score += 18;
  } else if (
    coArtists.some((peer) => {
      const pNorm = normalizeTitleKey(peer);
      return pNorm && candArtistNorm.includes(pNorm);
    })
  ) {
    score += 18;
  } else {
    score += 8;
  }

  if (effectiveLanguage) {
    if (candLang === effectiveLanguage) {
      score += 12;
    } else if (!candLang) {
      score += 5;
    } else if (
      effectiveLanguage === 'english' &&
      /^(hindi|punjabi|haryanvi|bhojpuri|tamil|telugu|kannada|malayalam|marathi|gujarati|bengali|urdu)$/i.test(
        candLang
      )
    ) {
      return -999;
    } else {
      score -= 18;
    }
  }

  if ((candidate.playCount ?? 0) > 0) {
    score += Math.min(12, Math.log10(Math.max(1, candidate.playCount ?? 1)) * 2);
  }
  if (candidate.audioUrl && candidate.bitrateKbps >= 160) {
    score += 8;
  }
  if (candidate.sourceLabel === 'Official Global Catalog') {
    score += 10;
  }

  const seedGenreNorm = normalizeTitleKey(seedTrack.genre || '');
  const candGenreNorm = normalizeTitleKey(candidate.genre || '');
  if (
    seedGenreNorm &&
    candGenreNorm &&
    !['online stream', 'worldwide', 'album', 'unknown'].includes(seedGenreNorm) &&
    (candGenreNorm.includes(seedGenreNorm) || seedGenreNorm.includes(candGenreNorm))
  ) {
    score += 16;
  }

  score += computeVibeSimilarityScore(seedTrack, candidate) * 65;

  return score;
}

export async function fetchYtNextMix(
  videoId: string,
  limit = 16,
  signal?: AbortSignal
): Promise<Track[]> {
  if (!videoId || signal?.aborted) return [];
  try {
    if (Capacitor.isNativePlatform()) {
      const res = await CapacitorHttp.post({
        url: 'https://www.youtube.com/youtubei/v1/next?prettyPrint=false',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        },
        data: {
          context: {
            client: {
              clientName: 'WEB',
              clientVersion: '2.20250227.01.00',
              hl: 'en',
              gl: 'US',
            },
          },
          videoId,
          playlistId: `RD${videoId}`,
        },
        connectTimeout: 4200,
        readTimeout: 4200,
      });
      if (signal?.aborted) return [];
      const data = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
      const contents =
        data?.contents?.twoColumnWatchNextResults?.playlist?.playlist?.contents || [];
      const tracks: Track[] = [];
      for (const entry of contents) {
        const pvr = entry?.playlistPanelVideoRenderer;
        if (!pvr?.videoId || pvr.videoId === videoId) continue;
        const title =
          pvr.title?.simpleText ||
          pvr.title?.runs?.map((r: { text?: string }) => r.text || '').join('') ||
          'YouTube Music Track';
        const rawArtist =
          pvr.shortBylineText?.runs?.map((r: { text?: string }) => r.text || '').join('') ||
          pvr.longBylineText?.runs?.map((r: { text?: string }) => r.text || '').join('') ||
          'Artist';
        const artist = cleanYoutubeChannelName(rawArtist) || rawArtist || 'Artist';
        const dur = parseDurationText(pvr.lengthText?.simpleText);
        if (dur < 45 || dur > 540) continue;
        if (/[°•●★☆✦✧]/.test(rawArtist)) continue;
        if (isCompilationOrJunkVideo(title, dur, artist, '')) continue;
        const thumbs = pvr.thumbnail?.thumbnails || [];
        const thumb =
          thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${pvr.videoId}/hqdefault.jpg`;
        const built = makeYtGlobalTrack({
          videoId: pvr.videoId,
          title,
          artist,
          duration: dur,
          thumbnail: thumb,
          sourceLabel: 'YouTube Music Radio',
        });
        if (isAiOrJunkTrack(built)) continue;
        tracks.push(built);
        if (tracks.length >= limit) break;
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
    }>(`/api/yt-next?v=${encodeURIComponent(videoId)}`, 4200, signal);
    const items = Array.isArray(data?.items) ? data.items : [];
    return items
      .filter((item) => {
        const dur = Number(item.duration) || 225;
        if (/[°•●★☆✦✧]/.test(item.artist || '')) return false;
        return !isCompilationOrJunkVideo(item.title, dur, item.artist, '');
      })
      .map((item) =>
        makeYtGlobalTrack({
          videoId: item.videoId,
          title: item.title,
          artist: cleanYoutubeChannelName(item.artist) || item.artist,
          duration: Number(item.duration) || 225,
          thumbnail: item.thumbnail,
          sourceLabel: 'YouTube Music Radio',
        })
      )
      .filter((built) => !isAiOrJunkTrack(built))
      .slice(0, limit);
  } catch {
    return [];
  }
}function deriveEffectiveRadioMoods(track: Track): string[] {
  const fromKeywords = detectRadioMoods(track);
  const bucket = inferTrackVibe(track);
  const combined = new Set<string>(fromKeywords);
  if (bucket === 'sad') combined.add('sad');
  else if (bucket === 'romantic') combined.add('romantic');
  else if (bucket === 'chill_lofi') combined.add('chill');
  else if (bucket === 'hiphop_urban') combined.add('hip hop');
  else if (bucket === 'party_hype') combined.add('party');
  else if (bucket === 'devotional_sufi') combined.add('devotional');
  return Array.from(combined);
}

export async function fetchSmartShuffleRecommendations(
  rawSeedTrack: Track,
  excludeIds: Set<string>,
  excludeTitles: Set<string>,
  limit = 12,
  signal?: AbortSignal
): Promise<Track[]> {
  const [enrichedSeed] = await enrichTracksWithAudioFeatures([rawSeedTrack], 1, signal).catch(() => [
    rawSeedTrack,
  ]);
  const seedTrack = enrichedSeed ?? rawSeedTrack;
  const artistCredits = splitArtistCredits(seedTrack.artist);
  const rawPrimaryArtist = artistCredits[0] || seedTrack.artist.trim();
  const isSpamChannelArtist =
    /\b(lyrical|lyrics|status|bgm|world|collection|t-?series|zeemusic|tips|elevator|topic)\b/i.test(
      rawPrimaryArtist
    ) || /[°•●★☆✦✧]/.test(rawPrimaryArtist);
  const dashSplitTitle = seedTrack.title.split(/\s[-–—|]\s/);
  const extractedArtistFromTitle =
    isSpamChannelArtist && dashSplitTitle.length >= 2
      ? dashSplitTitle[dashSplitTitle.length - 1]
          .replace(/\(.*?\)|\[.*?\]/g, '')
          .trim()
      : '';
  const primaryArtist = extractedArtistFromTitle || rawPrimaryArtist;
  const featuredArtists = artistCredits.slice(1);
  const seedTitleLower = seedTrack.title.toLowerCase();
  const initialLanguage = inferTrackLanguageHint(seedTrack);
  const moodHints = deriveEffectiveRadioMoods(seedTrack);
  const seedVibeBucket = inferTrackVibe(seedTrack);

  const hasValidArtist = Boolean(primaryArtist && primaryArtist.toLowerCase() !== 'local library');
  const cleanTitleQuery = stripTrackVariantKey(
    extractedArtistFromTitle && dashSplitTitle.length >= 2 ? dashSplitTitle[0] : seedTrack.title
  );
  const seedArtistKey = normalizeTitleKey(primaryArtist);

  const smartCacheKey = `${seedTrack.id}::${cleanTitleQuery}::${seedArtistKey}::${moodHints.join(
    ','
  )}::${Math.max(limit * 2, 24)}`;
  const cachedSmart = smartShuffleCache.get(smartCacheKey);

  const buildFilteredFromPool = async (rawPool: Track[], targetLimit: number): Promise<Track[]> => {
    const seenIds = new Set<string>(excludeIds);
    const seenVariantTitles = new Set<string>();
    for (const rawTitle of excludeTitles) {
      const variant = stripTrackVariantKey(rawTitle);
      if (variant) seenVariantTitles.add(variant);
      seenVariantTitles.add(rawTitle.toLowerCase().trim());
    }
    const seedVariant = stripTrackVariantKey(seedTrack.title);
    if (seedVariant) seenVariantTitles.add(seedVariant);

    const effectiveLanguage =
      initialLanguage ||
      inferLanguageFromText(
        `${seedTrack.title} ${seedTrack.album} ${seedTrack.genre} ${primaryArtist}`
      );
    const vibeLabel =
      moodHints[0]
        ? `${moodHints[0].charAt(0).toUpperCase()}${moodHints[0].slice(1)} Vibe`
        : effectiveLanguage
          ? `${effectiveLanguage.charAt(0).toUpperCase()}${effectiveLanguage.slice(1)} Vibe`
          : 'Smart Vibe';

    const unique: Track[] = [];
    for (const candidate of rawPool) {
      if (seenIds.has(candidate.id)) continue;
      if (isAiOrJunkTrack(candidate)) continue;
      if (/^(sad|happy|party|hip[\s-]?hop|chill|lo-?fi|romantic)\s+(vibe|gaana|song|music)(s)?$/i.test(candidate.title.trim())) {
        continue;
      }
      if (isLowQualityVariant(candidate, seedTitleLower)) continue;
      if (
        isCompilationOrJunkVideo(
          candidate.title,
          candidate.duration,
          candidate.artist,
          seedTrack.title
        )
      ) {
        continue;
      }

      const rawKey = normalizeTitleKey(candidate.title);
      const variantKey = stripTrackVariantKey(candidate.title);
      if ((rawKey && seenVariantTitles.has(rawKey)) || (variantKey && seenVariantTitles.has(variantKey))) {
        continue;
      }
      seenIds.add(candidate.id);
      if (rawKey) seenVariantTitles.add(rawKey);
      if (variantKey) seenVariantTitles.add(variantKey);

      const poisonedCand = hasWesternLanguageContradiction(candidate);
      const candLang = poisonedCand
        ? 'english'
        : inferTrackLanguageHint(candidate) ||
          candidate.language ||
          inferLanguageFromText(`${candidate.title} ${candidate.album} ${candidate.artist}`) ||
          undefined;
      const candGenres =
        candidate.genres && candidate.genres.length > 0
          ? poisonedCand
            ? candidate.genres.filter((g) => !INDIC_GENRE_OR_LANG_RX.test(g))
            : candidate.genres
          : undefined;
      const isYtRadio = candidate.sourceLabel === 'YouTube Music Radio';
      const candMoods =
        candidate.moodTags && candidate.moodTags.length > 0
          ? candidate.moodTags
          : undefined;

      unique.push({
        ...candidate,
        language: candLang,
        genres: candGenres,
        moodTags: candMoods,
        isSmartPick: true,
        smartSeedTitle: seedTrack.title,
        recommendationOrigin: isYtRadio ? 'yt_radio' : candidate.recommendationOrigin,
        smartReason: isYtRadio ? 'Related track radio' : undefined,
        sourceLabel: isYtRadio
          ? 'YouTube Music Radio'
          : `${vibeLabel} • Based on current track`,
      });
    }

    const enrichSlice = unique.slice(0, Math.min(14, unique.length));
    const enrichedCandidates =
      enrichSlice.length > 0
        ? await Promise.race([
            enrichTracksWithAudioFeatures(enrichSlice, 12, signal).catch(
              () => enrichSlice
            ),
            new Promise<Track[]>((resolve) => setTimeout(() => resolve(enrichSlice), 2400)),
          ])
        : enrichSlice;
    const remainder = unique.slice(enrichSlice.length);
    const rankingPool = [...enrichedCandidates, ...remainder];

    // Strict quality gate: never pad with clashing, unknown, or rejected tracks
    const strictQualified: { track: Track; vibeScore: number }[] = [];

    for (const candidate of rankingPool) {
      const match = evaluateMusicalMatch(seedTrack, candidate, DEFAULT_VIBE_WEIGHTS, 0.5);
      if (!hasStrongMusicalEvidence(seedTrack, candidate, match)) continue;

      const vibeScore = scoreShuffleVibeMatch({
        candidate,
        seedTrack,
        resolvedArtist: primaryArtist,
        coArtists: featuredArtists,
        effectiveLanguage,
        effectiveMoods: moodHints,
      });

      if (vibeScore <= 0) continue;

      strictQualified.push({
        track: {
          ...candidate,
          smartReason:
            match.matchedCharacteristics.length > 0
              ? `${match.matchedCharacteristics.slice(0, 3).join(', ')} (${Math.round(
                  match.similarity * 100
                )}%)`
              : candidate.smartReason || `${Math.round(match.similarity * 100)}% vibe match`,
        },
        vibeScore,
      });
    }

    strictQualified.sort((a, b) => b.vibeScore - a.vibeScore);
    const qualified = strictQualified.map((entry) => entry.track);

    const diversified: Track[] = [];
    const seedArtistKey = normalizeArtistKey(seedTrack.artist ?? '');
    const artistCounts = new Map<string, number>(seedArtistKey ? [[seedArtistKey, 1]] : []);
    let lastArtist = seedArtistKey;
    const remaining = [...qualified];
    while (remaining.length > 0 && diversified.length < targetLimit) {
      let pickIdx = remaining.findIndex((t) => {
        const pArtist = normalizeArtistKey(splitArtistCredits(t.artist)[0] || t.artist);
        return (artistCounts.get(pArtist) ?? 0) < 2 && pArtist !== lastArtist;
      });
      if (pickIdx === -1) {
        pickIdx = remaining.findIndex((t) => {
          const pArtist = normalizeArtistKey(splitArtistCredits(t.artist)[0] || t.artist);
          return (artistCounts.get(pArtist) ?? 0) < 2;
        });
      }
      if (pickIdx === -1) break;
      const [t] = remaining.splice(pickIdx, 1);
      const pArtist = normalizeArtistKey(splitArtistCredits(t.artist)[0] || t.artist);
      artistCounts.set(pArtist, (artistCounts.get(pArtist) ?? 0) + 1);
      lastArtist = pArtist;
      diversified.push(t);
    }

    const finalCandidates = diversified.slice(0, targetLimit);
    // Resolve official Full HD square album artwork for YouTube radio tracks within a tight non-blocking budget
    const artTargets = finalCandidates.filter((t) => needsOfficialHdArtwork(t.coverUrl)).slice(0, 6);
    if (artTargets.length > 0 && !signal?.aborted) {
      const resolvedMap = new Map<string, { coverUrl: string; album?: string }>();
      await Promise.race([
        Promise.allSettled(
          artTargets.map(async (t) => {
            const art = await resolveOfficialHdArtwork(t, signal);
            if (art?.coverUrl) resolvedMap.set(t.id, art);
          })
        ),
        new Promise<void>((resolve) => setTimeout(resolve, 1400)),
      ]);
      if (resolvedMap.size > 0) {
        return finalCandidates.map((t) => {
          const hit = resolvedMap.get(t.id);
          if (!hit) return t;
          return {
            ...t,
            coverUrl: hit.coverUrl,
            album: t.album && t.album !== 'Global Music Catalog' ? t.album : hit.album || t.album,
          };
        });
      }
    }

    return finalCandidates;
  };

  if (cachedSmart && cachedSmart.expiresAt > Date.now() && cachedSmart.tracks.length > 0) {
    const fromCache = await buildFilteredFromPool(cachedSmart.tracks, Math.max(limit * 2, 24));
    if (fromCache.length >= Math.min(8, limit)) {
      return fromCache;
    }
  }

  const [artistCtxInitial, exactSeedSearch, seedYtLookup, appleArtistSongs] = await Promise.all([
    hasValidArtist ? fetchArtistRadioContext(primaryArtist, signal) : Promise.resolve(null),
    !initialLanguage && seedTrack.title
      ? fetchSaavnSongsPage(
          `${cleanTitleQuery || seedTrack.title} ${
            /\b(karaoke|dj|remix|zzang)\b/i.test(primaryArtist) ? '' : primaryArtist
          }`.trim(),
          1,
          5,
          signal
        )
      : Promise.resolve({ tracks: [] as Track[], total: 0 }),
    !seedTrack.ytVideoId && seedTrack.title
      ? searchGlobalMusicProviders(`${cleanTitleQuery || seedTrack.title} ${primaryArtist}`.trim(), 3, signal).catch(
          () => [] as Track[]
        )
      : Promise.resolve([] as Track[]),
    hasValidArtist
      ? searchAppleOfficialSongs(primaryArtist, 14, signal).catch(() => [] as Track[])
      : Promise.resolve([] as Track[]),
  ]);
  if (signal?.aborted) return [];
  const matchedSeedTrack = exactSeedSearch.tracks.find(
    (t) =>
      !isLowQualityVariant(t, seedTitleLower) &&
      !isCompilationOrJunkVideo(t.title, t.duration, t.artist, seedTrack.title) &&
      isCredibleSeedMatch(t, cleanTitleQuery, seedArtistKey)
  );
  const matchedYtSeed = seedYtLookup.find(
    (t) =>
      Boolean(t.ytVideoId) &&
      !isLowQualityVariant(t, seedTitleLower) &&
      isCredibleSeedMatch(t, cleanTitleQuery, seedArtistKey)
  );
  const resolvedYtId = seedTrack.ytVideoId || matchedYtSeed?.ytVideoId || undefined;
  const matchedArtist = matchedSeedTrack ? splitArtistCredits(matchedSeedTrack.artist)[0] : '';
  const artistCtx =
    artistCtxInitial && (artistCtxInitial.playlists.length > 0 || artistCtxInitial.topSongs.length > 0)
      ? artistCtxInitial
      : matchedArtist && normalizeTitleKey(matchedArtist) !== seedArtistKey
        ? await fetchArtistRadioContext(matchedArtist, signal)
        : artistCtxInitial;
  if (signal?.aborted) return [];

  const resolvedArtist =
    artistCtx === artistCtxInitial || !matchedArtist ? primaryArtist : matchedArtist;

  const effectiveLanguage =
    initialLanguage ||
    matchedSeedTrack?.language ||
    artistCtx?.inferredLanguage ||
    inferLanguageFromText(
      `${seedTrack.title} ${seedTrack.album} ${seedTrack.genre} ${primaryArtist}`
    );

  const effectiveMoods =
    moodHints.length > 0
      ? moodHints
      : matchedSeedTrack
        ? deriveEffectiveRadioMoods(matchedSeedTrack)
        : [];

  const isCalmSeed =
    ['sad', 'romantic', 'chill_lofi', 'devotional_sufi'].includes(seedVibeBucket) ||
    ((seedTrack.acousticness ?? 0) >= 0.45 && (seedTrack.danceability ?? 0.5) <= 0.52);
  const playlists = artistCtx?.playlists ?? [];
  const offThemePlaylist =
    /\b(marvel|avengers|disney|soundtrack|score|kids|nursery|lullaby|workout|marathon|sleep|asmr)\b/i;
  const partyPlaylistRx = /\b(party|dance|bhangra|club|dj|remix|gym|workout|upbeat)\b/i;
  const scoredPlaylists = playlists
    .map((pl) => {
      const lowerTitle = pl.title.toLowerCase();
      let score = 0;
      if (effectiveLanguage && pl.language === effectiveLanguage) score += 20;
      if (effectiveLanguage === 'english' && pl.language && pl.language !== 'english') score -= 60;
      if (!pl.isDedicated) score += 16;
      if (
        lowerTitle.includes('mix') ||
        lowerTitle.includes('superhits') ||
        lowerTitle.includes('hit')
      )
        score += 10;
      if (lowerTitle.startsWith("let's play")) score -= 6;
      if (offThemePlaylist.test(lowerTitle) && !effectiveMoods.some((m) => lowerTitle.includes(m))) {
        score -= 40;
      }
      if (isCalmSeed && partyPlaylistRx.test(lowerTitle)) {
        score -= 45;
      }
      for (const mood of effectiveMoods) {
        if (lowerTitle.includes(mood)) score += 28;
      }
      if (lowerTitle.includes('k-pop') && effectiveMoods.includes('k-pop')) score += 25;
      return { pl, score };
    })
    .filter((entry) => entry.score > -25)
    .sort((a, b) => b.score - a.score);

  const pickedPlaylists: RadioPlaylistRef[] = [];
  for (const { pl } of scoredPlaylists) {
    if (pickedPlaylists.length >= 2) break;
    if (!pickedPlaylists.some((existing) => existing.id === pl.id)) {
      pickedPlaylists.push(pl);
    }
  }

  const relatedArtistsSet = new Set<string>(featuredArtists);
  for (const song of [...(artistCtx?.topSongs ?? []), ...appleArtistSongs]) {
    for (const credit of splitArtistCredits(song.artist)) {
      if (normalizeTitleKey(credit) !== normalizeTitleKey(primaryArtist)) {
        relatedArtistsSet.add(credit);
      }
    }
    if (relatedArtistsSet.size >= 4) break;
  }
  const coArtists = [...relatedArtistsSet].slice(0, 3);

  const sceneQueries: string[] = [];
  if (seedVibeBucket === 'hiphop_urban') {
    if (effectiveLanguage === 'hindi' || effectiveLanguage === 'punjabi') {
      sceneQueries.push(`${effectiveLanguage} rap`);
      sceneQueries.push(`desi hip hop`);
    } else if (effectiveLanguage === 'english') {
      sceneQueries.push(`${resolvedArtist || cleanTitleQuery} hip hop`);
    } else {
      sceneQueries.push(`${resolvedArtist || cleanTitleQuery} rap`);
      sceneQueries.push(`hip hop hits`);
    }
  } else if (effectiveMoods[0]) {
    sceneQueries.push(
      effectiveLanguage ? `${effectiveLanguage} ${effectiveMoods[0]} songs` : `${effectiveMoods[0]} songs`
    );
    if (effectiveMoods[1]) {
      sceneQueries.push(
        effectiveLanguage ? `${effectiveLanguage} ${effectiveMoods[1]} songs` : `best ${effectiveMoods[1]} songs`
      );
    } else if (effectiveLanguage) {
      sceneQueries.push(`best ${effectiveMoods[0]} songs`);
    }
  } else if (effectiveLanguage) {
    sceneQueries.push(`${effectiveLanguage} top hits`);
  }
  for (const coArtist of coArtists) {
    sceneQueries.push(`${coArtist} ${effectiveMoods[0] || effectiveLanguage || ''}`.trim());
  }

  const [playlistBatches, queryBatches, ytNextBatch] = await Promise.all([
    Promise.all(
      pickedPlaylists.map((pl) =>
        fetchSaavnPlaylistTracks(pl.id, pl.language, signal)
      )
    ),
    Promise.all(
      sceneQueries
        .slice(0, 3)
        .map((q) => fetchSaavnSongsPage(q, 1, 16, signal).then((r) => r.tracks))
    ),
    resolvedYtId
      ? fetchYtNextMix(resolvedYtId, 16, signal).catch(() => [] as Track[])
      : Promise.resolve([] as Track[]),
  ]);
  if (signal?.aborted) return [];

  let pool: Track[] = [
    ...(ytNextBatch ?? []),
    ...(playlistBatches[0] ?? []),
    ...(queryBatches[0] ?? []),
    ...(queryBatches[1] ?? []),
    ...(playlistBatches[1] ?? []),
    ...(artistCtx?.topSongs.slice(0, 10) ?? []),
    ...appleArtistSongs.slice(0, 6),
    ...(queryBatches[2] ?? []),
  ].filter(
    (t) =>
      !isAiOrJunkTrack(t) &&
      !isLowQualityVariant(t, seedTitleLower) &&
      !isCompilationOrJunkVideo(t.title, t.duration, t.artist, seedTrack.title)
  );

  const needsGlobalPool =
    pool.length < 16 ||
    (artistCtx?.topSongs.length ?? 0) === 0 ||
    effectiveLanguage === 'english';
  if (needsGlobalPool && !signal?.aborted) {
    const seedGenreHint =
      seedTrack.genre &&
      !['Online Stream', 'Worldwide', 'Unknown', 'Album'].includes(seedTrack.genre)
        ? seedTrack.genre
        : '';
    const vibeLangPrefix = effectiveLanguage === 'english' ? 'english ' : '';
    const peerQueries = coArtists.slice(0, 2).map((peer) => searchAppleOfficialSongs(peer, 8, signal));
    const vibeQuery =
      coArtists[0]
        ? `${coArtists[0]} ${seedGenreHint || effectiveMoods[0] || ''}`.trim()
        : effectiveMoods[0]
          ? `${vibeLangPrefix}${effectiveMoods[0]} ${seedGenreHint || ''} songs`.replace(/\s+/g, ' ').trim()
          : seedGenreHint
            ? `${vibeLangPrefix}${seedGenreHint} similar songs`.trim()
            : `${resolvedArtist || cleanTitleQuery || seedTrack.title} similar vibe`.trim();
    const artistRadioQuery = effectiveMoods.includes('k-pop')
      ? `${resolvedArtist} k-pop hits`
      : `${resolvedArtist || cleanTitleQuery || seedTrack.title} ${
          coArtists[0] || effectiveMoods[0] || effectiveLanguage || ''
        }`.trim();

    const [globalVibeRes, globalArtistRes, ...peerAppleResults] = await Promise.all([
      searchGlobalMusicProviders(vibeQuery, Math.max(12, limit), signal),
      artistRadioQuery && artistRadioQuery !== vibeQuery
        ? searchGlobalMusicProviders(artistRadioQuery, 12, signal)
        : Promise.resolve([] as Track[]),
      ...peerQueries,
    ]);
    pool = [...pool, ...peerAppleResults.flat(), ...globalVibeRes, ...globalArtistRes];

    if (pool.length < 10 && !signal?.aborted) {
      const audius = await searchAudiusCatalog(vibeQuery, 12, signal);
      pool = [...pool, ...audius];
    }
  }

  if (pool.length > 0) {
    smartShuffleCache.set(smartCacheKey, {
      tracks: pool,
      expiresAt: Date.now() + STATION_CACHE_TTL_MS,
    });
  }

  return await buildFilteredFromPool(pool, Math.max(limit * 2, 24));
}

/** Fills in the seed song's language (e.g. for YouTube results, which carry none). */
export async function resolveSeedLanguage(track: Track, signal?: AbortSignal): Promise<Track> {
  const known = (track.language || '').trim().toLowerCase();
  if (known && known !== 'unknown') return track;
  const hint = inferTrackLanguageHint(track);
  if (hint) return { ...track, language: hint };

  const artist = splitArtistCredits(track.artist)[0] || track.artist;
  const title = stripTrackVariantKey(track.title);
  const artistNorm = normalizeTitleKey(artist);
  const found = await fetchSaavnSongsPage(`${title} ${artist}`.trim(), 1, 5, signal).catch(() => null);
  const match = found?.tracks.find((t) => isCredibleSeedMatch(t, title, artistNorm));
  if (match?.language) return { ...track, language: match.language };

  // Fallback for punctuation/numeric titles (e.g. "!", "777") or missing track hits:
  // inspect dominant language across matching-artist catalog tracks on JioSaavn.
  if (artistNorm) {
    const artistPool =
      found?.tracks.some((t) => normalizeTitleKey(t.artist).includes(artistNorm))
        ? found.tracks
        : (await fetchSaavnSongsPage(artist, 1, 6, signal).catch(() => null))?.tracks ?? [];
    const matchingArtistLangs = artistPool
      .filter((t) => {
        const candArtist = normalizeTitleKey(t.artist);
        return candArtist === artistNorm || candArtist.includes(artistNorm);
      })
      .map((t) => (t.language || '').trim().toLowerCase())
      .filter((lang) => Boolean(lang && lang !== 'unknown'));
    if (matchingArtistLangs.length > 0) {
      const counts = new Map<string, number>();
      for (const l of matchingArtistLangs) counts.set(l, (counts.get(l) ?? 0) + 1);
      const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (top) return { ...track, language: top };
    }
  }
  return track;
}

const inFlightSeedDiscoveries = new Map<string, Promise<Track[]>>();

/**
 * Multi-strategy candidate discovery combining JioSaavn (search, artist radio, related playlists)
 * and YouTube Music (search + Next Mix radio graph) with request deduplication and graceful fallback.
 */
export async function discoverCandidatesForSeed(
  seedTrack: Track,
  mode: 'auto_queue' | 'song_radio',
  excludeIds: Set<string>,
  excludeTitles: Set<string>,
  limit = 24,
  signal?: AbortSignal
): Promise<Track[]> {
  if (!seedTrack?.title || signal?.aborted) return [];
  const flightKey = `${seedTrack.id}::${mode}`;
  const existingFlight = !signal ? inFlightSeedDiscoveries.get(flightKey) : undefined;
  if (existingFlight) {
    return existingFlight;
  }

  const task = (async (): Promise<Track[]> => {
    const profile = buildSongProfile(seedTrack);
    const seedTitleLower = seedTrack.title.toLowerCase();

    const primaryPromise = fetchSmartShuffleRecommendations(
      seedTrack,
      excludeIds,
      excludeTitles,
      Math.max(limit, 24),
      signal
    ).catch(() => [] as Track[]);

    // Build dynamic subgenre, adjacent style, and era discovery queries strictly from SongProfile metadata
    const subgenre = profile.subgenres.value?.[0] ?? '';
    const broadGenre = profile.genres.value?.[0] ?? '';
    const era = profile.era.value ?? '';
    const lang =
      profile.language.value && !['english', 'unknown'].includes(profile.language.value)
        ? profile.language.value
        : '';

    const primaryTracks = await primaryPromise;
    if (signal?.aborted) return [];

    const seedArtistKey = normalizeArtistKey(seedTrack.artist ?? '');
    const extraBatches: Track[][] = [];

    if (mode === 'auto_queue' && primaryTracks.length < 6 && !signal?.aborted) {
      const leadArtist = splitArtistCredits(seedTrack.artist)[0] || seedTrack.artist;
      const autoQueries: string[] = [];
      if (leadArtist && leadArtist.toLowerCase() !== 'local library') {
        autoQueries.push(`${leadArtist} similar artists`.trim());
      }
      if (subgenre || broadGenre) {
        autoQueries.push(`${lang ? `${lang} ` : ''}${subgenre || broadGenre}${era ? ` ${era}` : ''}`.trim());
      }
      if (autoQueries.length > 0) {
        const [appleExtras, ...ytExtras] = await Promise.all([
          leadArtist ? searchAppleOfficialSongs(leadArtist, 12, signal).catch(() => [] as Track[]) : Promise.resolve([] as Track[]),
          ...autoQueries.slice(0, 2).map((q) => searchGlobalMusicProviders(q, 10, signal).catch(() => [] as Track[])),
        ]);
        const flatYt = ytExtras.flat();
        const enrichedYt =
          flatYt.length > 0
            ? await Promise.race([
                enrichTracksWithAudioFeatures(flatYt.slice(0, 10), 8, signal).catch(() => flatYt),
                new Promise<Track[]>((resolve) => setTimeout(() => resolve(flatYt), 2000)),
              ])
            : flatYt;
        extraBatches.push(appleExtras, enrichedYt);
      }
    }

    if (mode === 'song_radio' && !signal?.aborted) {
      // 1. 2nd-hop collaborative YouTube Radio Mix expansion from top distinct related artists
      //    discovered in primaryTracks (avoids JioSaavn stock/SEO tracks titled like genre names).
      const hopSeeds: Track[] = [];
      const seenHopArtists = new Set<string>([seedArtistKey]);
      const prioritizedForHops = [
        ...primaryTracks.filter((t) => t.recommendationOrigin === 'yt_radio'),
        ...primaryTracks,
      ];
      for (const cand of prioritizedForHops) {
        if (!cand.ytVideoId || isAiOrJunkTrack(cand)) continue;
        const candArtistKey = normalizeArtistKey(cand.artist ?? '');
        if (!candArtistKey || seenHopArtists.has(candArtistKey)) continue;
        seenHopArtists.add(candArtistKey);
        hopSeeds.push(cand);
        if (hopSeeds.length >= 2) break;
      }

      if (hopSeeds.length > 0) {
        const hopResults = await Promise.all(
          hopSeeds.map((hopTrack) =>
            fetchYtNextMix(hopTrack.ytVideoId!, 14, signal).catch(() => [] as Track[])
          )
        );
        extraBatches.push(...hopResults);
      }

      // 2. If related-artist graph depth is still thin, query adjacent subgenre/artist on global YT catalog
      //    and JioSaavn curated playlists (never raw "<genre> songs" song search on JioSaavn).
      const distinctArtistsSoFar = new Set(
        [...primaryTracks, ...extraBatches.flat()]
          .filter((t) => !isAiOrJunkTrack(t))
          .map((t) => normalizeArtistKey(t.artist ?? ''))
          .filter(Boolean)
      );
      if (distinctArtistsSoFar.size < 8 && !signal?.aborted) {
        const taxNode = subgenre ? MUSICAL_TAXONOMY.find((n) => n.id === subgenre) : undefined;
        const adjacentSubgenre = taxNode?.adjacentSubgenres[0] ?? '';
        const topRelatedArtist =
          hopSeeds[0]?.artist?.split(',')[0]?.trim() ||
          primaryTracks.find((t) => {
            const ak = normalizeArtistKey(t.artist ?? '');
            return ak && ak !== seedArtistKey && !isAiOrJunkTrack(t);
          })?.artist?.split(',')[0]?.trim() ||
          '';

        const fallbackQueries: string[] = [];
        if (topRelatedArtist) {
          fallbackQueries.push(`${topRelatedArtist} ${subgenre || broadGenre || ''} radio`.trim());
        }
        if (adjacentSubgenre) {
          fallbackQueries.push(`${lang ? `${lang} ` : ''}${adjacentSubgenre}${era ? ` ${era}` : ''} official audio`.trim());
        } else if (subgenre || broadGenre) {
          fallbackQueries.push(`${lang ? `${lang} ` : ''}${subgenre || broadGenre}${era ? ` ${era}` : ''} official audio`.trim());
        }

        const globalExtras = await Promise.all(
          fallbackQueries.slice(0, 2).map((q) => searchGlobalMusicProviders(q, 10, signal).catch(() => [] as Track[]))
        );
        extraBatches.push(...globalExtras);
      }
    }

    const merged = [...primaryTracks, ...extraBatches.flat()].filter(
      (t) =>
        !excludeIds.has(t.id) &&
        !isAiOrJunkTrack(t) &&
        !isLowQualityVariant(t, seedTitleLower) &&
        !isCompilationOrJunkVideo(t.title, t.duration, t.artist, seedTrack.title)
    );

    return dedupeCanonicalTracks(merged, [seedTrack]).slice(0, Math.max(limit * 2, 36));
  })().finally(() => {
    inFlightSeedDiscoveries.delete(flightKey);
  });

  inFlightSeedDiscoveries.set(flightKey, task);
  return task;
}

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

  const queryLower = cleanQuery.toLowerCase();
  const [saavn, global] = await Promise.all([
    fetchSaavnSongsPage(cleanQuery, 1, 35, signal),
    searchGlobalMusicProviders(cleanQuery, 24, signal),
  ]);
  if (signal?.aborted) return [];

  const expectsEnglish = queryLower.startsWith('english ');
  const isEnglishCompatible = (track: Track): boolean => {
    const lang = (inferTrackLanguageHint(track) || track.language || '').trim().toLowerCase();
    return !lang || lang === 'english';
  };
  const filteredSaavn = expectsEnglish ? saavn.tracks.filter(isEnglishCompatible) : saavn.tracks;

  let pool: Track[] = [...filteredSaavn, ...(expectsEnglish ? global.filter(isEnglishCompatible) : global)];
  if (pool.length < 6 && !signal?.aborted) {
    const audius = await searchAudiusCatalog(cleanQuery, 10, signal);
    pool = [...pool, ...(expectsEnglish ? audius.filter(isEnglishCompatible) : audius)];
  }

  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();
  const unique = pool.filter((track) => {
    if (!track.audioUrl && !track.ytVideoId) return false;
    if (!track.coverUrl || track.coverUrl.startsWith('data:image/svg+xml')) return false;
    if (isAiOrJunkTrack(track)) return false;
    if (isCompilationOrJunkVideo(track.title, track.duration, track.artist, cleanQuery)) return false;
    if (isLowQualityVariant(track, queryLower)) return false;

    const artist = normalizeTitleKey(track.artist);
    const rawTitle = normalizeTitleKey(track.title);
    const variantTitle = stripTrackVariantKey(track.title);
    if (
      !rawTitle ||
      !artist ||
      ['artist', 'unknown artist', 'youtube music'].includes(artist) ||
      seenIds.has(track.id) ||
      seenTitles.has(rawTitle) ||
      (variantTitle && seenTitles.has(variantTitle))
    ) {
      return false;
    }
    seenIds.add(track.id);
    seenTitles.add(rawTitle);
    if (variantTitle) seenTitles.add(variantTitle);
    return true;
  });

  const scoringQuery =
    queryLower
      .replace(/\b(20\d{2}|top\s*\d+|viral\s*\d+|songs?|hits?)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || queryLower;
  const ordered = [...unique]
    .sort((a, b) => {
      const aScore =
        scoreTrackRelevance(a, scoringQuery) +
        (a.audioUrl && !a.id.startsWith('audius-') ? 6 : 0);
      const bScore =
        scoreTrackRelevance(b, scoringQuery) +
        (b.audioUrl && !b.id.startsWith('audius-') ? 6 : 0);
      return bScore - aScore;
    })
    .slice(0, 40);

  if (ordered.length > 0) {
    stationMixCache.set(cacheKey, {
      tracks: ordered,
      expiresAt: Date.now() + STATION_CACHE_TTL_MS,
    });
  }
  return ordered;
}function trackMatchesArtist(track: Track, artistName: string): boolean {
  const expected = normalizeTitleKey(artistName);
  const actual = normalizeTitleKey(track.artist);
  if (!expected || !actual) return false;
  if (actual.includes(expected)) return true;
  const words = expected.split(/\s+/).filter((word) => word.length > 2);
  return words.length > 1 && words.every((word) => actual.includes(word));
}

function dedupeArtistMixPool(
  tracks: Track[],
  seenTitles: Set<string>,
  predicate?: (track: Track) => boolean
): Track[] {
  const out: Track[] = [];
  for (const track of tracks) {
    if (
      (!track.audioUrl && !track.ytVideoId) ||
      !track.coverUrl ||
      track.coverUrl.startsWith('data:image/svg+xml')
    ) {
      continue;
    }
    if (isAiOrJunkTrack(track)) continue;
    if (isCompilationOrJunkVideo(track.title, track.duration, track.artist, '')) continue;
    if (isLowQualityVariant(track, '')) continue;
    if (predicate && !predicate(track)) continue;
    const rawTitle = normalizeTitleKey(track.title);
    const baseTitle = stripTrackVariantKey(track.title) || rawTitle;
    if (!baseTitle || seenTitles.has(baseTitle) || (rawTitle && seenTitles.has(rawTitle))) {
      continue;
    }
    seenTitles.add(baseTitle);
    if (rawTitle) seenTitles.add(rawTitle);
    out.push(track);
  }
  return out;
}

export async function fetchArtistStationMix(
  artistNames: string[],
  signal?: AbortSignal,
  limit = 40
): Promise<Track[]> {
  const artists = Array.from(new Set(artistNames.map((name) => name.trim()).filter(Boolean)));
  if (artists.length === 0 || signal?.aborted) return [];

  const cacheKey = `v2-radio:${artists.map((name) => name.toLowerCase()).join('|')}`;
  const cached = stationMixCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.tracks.slice(0, limit);

  if (artists.length === 1) {
    const artist = artists[0];
    const [artistCtx, saavnSearch] = await Promise.all([
      fetchArtistRadioContext(artist, signal).catch(() => null),
      fetchSaavnSongsPage(artist, 1, 24, signal).catch(() => ({
        tracks: [] as Track[],
        total: 0,
      })),
    ]);
    if (signal?.aborted) return [];

    const rawOwnPool: Track[] = [...(artistCtx?.topSongs ?? []), ...saavnSearch.tracks];

    const seenTitles = new Set<string>();
    let exact = dedupeArtistMixPool(rawOwnPool, seenTitles, (track) =>
      isOfficialArtistTrack(track, artist)
    );

    if (exact.length < 10 && !signal?.aborted) {
      const [globalRes, audiusRes] = await Promise.all([
        searchGlobalMusicProviders(artist, 18, signal).catch(() => [] as Track[]),
        searchAudiusCatalog(artist, 10, signal).catch(() => [] as Track[]),
      ]);
      if (signal?.aborted) return [];
      exact = [
        ...exact,
        ...dedupeArtistMixPool([...globalRes, ...audiusRes], seenTitles, (track) =>
          isOfficialArtistTrack(track, artist)
        ),
      ];
    }

    const targetLang =
      artistCtx?.inferredLanguage || exact.find((t) => Boolean(t.language))?.language || '';

    const pickedPlaylists = (artistCtx?.playlists ?? [])
      .filter((pl) => !pl.isDedicated)
      .slice(0, 2);
    if (pickedPlaylists.length === 0 && artistCtx?.playlists.length) {
      pickedPlaylists.push(artistCtx.playlists[0]);
    }

    const coArtists: string[] = [];
    const artistNorm = normalizeTitleKey(artist);
    for (const song of exact.slice(0, 12)) {
      for (const credit of splitArtistCredits(song.artist)) {
        const cNorm = normalizeTitleKey(credit);
        if (
          cNorm &&
          cNorm !== artistNorm &&
          !cNorm.includes(artistNorm) &&
          !/\b(various|unknown|karaoke|vevo|official|records)\b/i.test(credit) &&
          !coArtists.some((existing) => normalizeTitleKey(existing) === cNorm)
        ) {
          coArtists.push(credit);
        }
      }
      if (coArtists.length >= 3) break;
    }

    const [plBatches, peerBatches] = await Promise.all([
      Promise.all(
        pickedPlaylists.map((pl) =>
          fetchSaavnPlaylistTracks(pl.id, pl.language || targetLang, signal).catch(
            () => [] as Track[]
          )
        )
      ),
      coArtists.length > 0
        ? Promise.all(
            coArtists.slice(0, 2).map((peer) =>
              fetchSaavnSongsPage(`${peer} ${targetLang}`.trim(), 1, 12, signal)
                .then((r) => r.tracks)
                .catch(() => [] as Track[])
            )
          )
        : targetLang
          ? Promise.all([
              fetchSaavnSongsPage(`${targetLang} top hits`, 1, 14, signal)
                .then((r) => r.tracks)
                .catch(() => [] as Track[]),
            ])
          : Promise.resolve([] as Track[][]),
    ]);
    if (signal?.aborted) return [];

    const rawScenePool = [...plBatches.flat(), ...peerBatches.flat()];
    const peerCounts = new Map<string, number>();
    const seedHintLang =
      targetLang || (exact[0] ? inferTrackLanguageHint(exact[0]) : '') || '';
    const related = dedupeArtistMixPool(rawScenePool, seenTitles, (track) => {
      if (trackMatchesArtist(track, artist) || isOfficialArtistTrack(track, artist)) return false;
      if (seedHintLang) {
        const candHintLang = (inferTrackLanguageHint(track) || track.language || '').trim().toLowerCase();
        if (candHintLang && candHintLang !== seedHintLang) {
          const indic = new Set(['hindi', 'punjabi', 'urdu', 'haryanvi']);
          if (!(indic.has(seedHintLang) && indic.has(candHintLang))) return false;
        }
      }
      const pArtist = (splitArtistCredits(track.artist)[0] || track.artist).toLowerCase();
      const cnt = peerCounts.get(pArtist) ?? 0;
      if (cnt >= 2) return false;
      peerCounts.set(pArtist, cnt + 1);
      return true;
    }).map((track) => ({
      ...track,
      sourceLabel: `${artist} Mix`,
    }));

    const mix: Track[] = [];
    let eIdx = 0;
    let rIdx = 0;
    while (mix.length < limit && (eIdx < exact.length || rIdx < related.length)) {
      if (eIdx < exact.length) mix.push(exact[eIdx++]);
      if (mix.length < limit && eIdx < exact.length) mix.push(exact[eIdx++]);
      if (mix.length < limit && rIdx < related.length) mix.push(related[rIdx++]);
    }

    if (mix.length > 0) {
      stationMixCache.set(cacheKey, {
        tracks: mix,
        expiresAt: Date.now() + STATION_CACHE_TTL_MS,
      });
    }
    return mix.slice(0, limit);
  }

  const perArtistCap = Math.max(4, Math.ceil(limit / artists.length) + 2);
  const groups = await Promise.all(
    artists.map(async (artist) => {
      const [artistCtx, saavn] = await Promise.all([
        fetchArtistRadioContext(artist, signal).catch(() => null),
        fetchSaavnSongsPage(artist, 1, 20, signal).catch(() => ({
          tracks: [] as Track[],
          total: 0,
        })),
      ]);
      const candidates = [...(artistCtx?.topSongs ?? []), ...saavn.tracks];
      const exactSeen = new Set<string>();
      let exact = dedupeArtistMixPool(candidates, exactSeen, (track) =>
        isOfficialArtistTrack(track, artist)
      );

      if (exact.length < 4 && !signal?.aborted) {
        const [global, audius] = await Promise.all([
          searchGlobalMusicProviders(artist, 14, signal).catch(() => [] as Track[]),
          searchAudiusCatalog(artist, 8, signal).catch(() => [] as Track[]),
        ]);
        exact = [
          ...exact,
          ...dedupeArtistMixPool([...global, ...audius], exactSeen, (track) =>
            isOfficialArtistTrack(track, artist)
          ),
        ];
      }
      return exact.slice(0, perArtistCap);
    })
  );
  if (signal?.aborted) return [];

  const seenTitles = new Set<string>();
  const tracks: Track[] = [];
  for (let position = 0; tracks.length < limit; position++) {
    let foundAtPosition = false;
    for (const group of groups) {
      const track = group[position];
      if (!track) continue;
      foundAtPosition = true;
      const rawTitle = normalizeTitleKey(track.title);
      const title = stripTrackVariantKey(track.title) || rawTitle;
      if (!title || seenTitles.has(title) || (rawTitle && seenTitles.has(rawTitle))) continue;
      seenTitles.add(title);
      if (rawTitle) seenTitles.add(rawTitle);
      tracks.push(track);
      if (tracks.length >= limit) break;
    }
    if (!foundAtPosition) break;
  }

  if (tracks.length > 0) {
    stationMixCache.set(cacheKey, { tracks, expiresAt: Date.now() + STATION_CACHE_TTL_MS });
  }
  return tracks;
}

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

const ARTIST_PFP_CACHE_KEY = 'srn_artist_pfp_cache_v1';
const artistPfpMemCache = new Map<string, ArtistMatch>();

function loadArtistPfpStorage(): Record<string, ArtistMatch> {
  try {
    const raw = localStorage.getItem(ARTIST_PFP_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ArtistMatch>;
    const cleaned: Record<string, ArtistMatch> = {};
    for (const [key, entry] of Object.entries(parsed)) {
      if (
        entry &&
        entry.imageUrl &&
        !entry.imageUrl.startsWith('data:image/svg+xml') &&
        !entry.imageUrl.toLowerCase().includes('default-artist') &&
        !entry.imageUrl.toLowerCase().includes('artist-default')
      ) {
        cleaned[key] = entry;
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

function saveArtistPfpToStorage(key: string, match: ArtistMatch): void {
  try {
    const map = loadArtistPfpStorage();
    const keys = Object.keys(map);
    while (keys.length >= 150) {
      const oldest = keys.shift();
      if (oldest) delete map[oldest];
    }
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

  const saavn = await fetchSaavnSongsPage(clean, 1, 3, signal);
  const trackImg =
    saavn.tracks.find((t) => isOfficialArtistTrack(t, clean))?.coverUrl ||
    saavn.tracks[0]?.coverUrl ||
    '';
  const fallbackMatch: ArtistMatch = {
    id: first?.id || `artist-${key}`,
    name: first?.name || clean,
    token: first?.token,
    imageUrl: trackImg || '',
  };
  if (trackImg && !trackImg.startsWith('data:image/svg+xml')) {
    artistPfpMemCache.set(key, fallbackMatch);
    saveArtistPfpToStorage(key, fallbackMatch);
  }
  return fallbackMatch;
}

export async function fetchArtistAvatarsBatch(
  names: string[],
  signal?: AbortSignal
): Promise<Record<string, ArtistMatch>> {
  const unique = Array.from(new Set(names.map((n) => n.trim()).filter(Boolean)));
  const map: Record<string, ArtistMatch> = {};
  let cursor = 0;
  const workerCount = Math.min(3, unique.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (!signal?.aborted) {
        const idx = cursor++;
        const n = unique[idx];
        if (!n) return;
        const match = await fetchArtistProfileQuick(n, signal).catch(() => null);
        if (match) {
          map[n.toLowerCase()] = match;
          map[match.name.toLowerCase()] = match;
        }
      }
    })
  );
  return map;
}

const COLLECTION_COVER_CACHE_KEY = 'srn_collection_cover_cache_v1';
const collectionCoverMemCache = new Map<string, string>();

function loadCollectionCoverCache(): Record<string, string> {
  try {
    const raw = localStorage.getItem(COLLECTION_COVER_CACHE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveCollectionCoverCache(key: string, url: string): void {
  try {
    const cache = loadCollectionCoverCache();
    const keys = Object.keys(cache);
    while (keys.length >= 150) {
      const oldest = keys.shift();
      if (oldest) delete cache[oldest];
    }
    cache[key] = url;
    localStorage.setItem(COLLECTION_COVER_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchCollectionCoverArt(
  name: string,
  signal?: AbortSignal
): Promise<string> {
  const clean =
    name
      .replace(/\b(mix|radio|playlist|station|hits|top\s*50|viral\s*50)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim() || name.trim();
  if (!clean) return '';
  const key = name.trim().toLowerCase();

  const mem = collectionCoverMemCache.get(key);
  if (mem) return mem;

  const stored = loadCollectionCoverCache()[key];
  if (stored && !stored.startsWith('data:image/svg+xml')) {
    collectionCoverMemCache.set(key, stored);
    return stored;
  }

  const artists = await searchMatchingArtists(clean, 2, signal).catch(() => []);
  const artistMatch = artists.find(
    (a) =>
      a.imageUrl &&
      !a.imageUrl.startsWith('data:image/svg+xml') &&
      (clean.toLowerCase().includes(a.name.toLowerCase()) ||
        a.name.toLowerCase().includes(clean.toLowerCase()))
  );
  if (artistMatch?.imageUrl) {
    collectionCoverMemCache.set(key, artistMatch.imageUrl);
    saveCollectionCoverCache(key, artistMatch.imageUrl);
    return artistMatch.imageUrl;
  }

  const saavn = await fetchSaavnSongsPage(name.trim(), 1, 3, signal).catch(() => ({
    tracks: [],
    total: 0,
  }));
  const trackImg =
    saavn.tracks.find((t) => t.coverUrl && !t.coverUrl.startsWith('data:image/svg+xml'))
      ?.coverUrl ||
    artists[0]?.imageUrl ||
    '';
  if (trackImg && !trackImg.startsWith('data:image/svg+xml')) {
    collectionCoverMemCache.set(key, trackImg);
    saveCollectionCoverCache(key, trackImg);
    return trackImg;
  }
  return '';
}

export interface ArtistShowcaseData {
  albums: OfficialAlbum[];
  similarArtists: ArtistMatch[];
}

const artistShowcaseCache = new Map<string, { data: ArtistShowcaseData; expiresAt: number }>();

function artistNameMatches(candidate: string, target: string): boolean {
  const c = normalizeTitleKey(candidate);
  const t = normalizeTitleKey(target);
  if (!c || !t) return false;
  if (c.includes(t) || t.includes(c)) return true;
  const words = t.split(/\s+/).filter((w) => w.length >= 3);
  return words.length > 0 && words.every((w) => c.includes(w));
}

export async function fetchArtistShowcase(
  artist: ArtistMatch,
  tracksHint: Track[] = [],
  signal?: AbortSignal
): Promise<ArtistShowcaseData> {
  const cleanName = artist.name.trim();
  const cacheKey = cleanName.toLowerCase();
  const cached = artistShowcaseCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }
  if (!cleanName || signal?.aborted) {
    return { albums: [], similarArtists: [] };
  }

  const targetKey = normalizeTitleKey(cleanName);

  const [albumsRes, artistMatches] = await Promise.all([
    searchOfficialAlbums(cleanName, signal).catch(() => [] as OfficialAlbum[]),
    artist.token || artistTokenById.get(artist.id)
      ? Promise.resolve([] as ArtistMatch[])
      : searchMatchingArtists(cleanName, 4, signal).catch(() => [] as ArtistMatch[]),
  ]);
  if (signal?.aborted) return { albums: [], similarArtists: [] };

  const matchedProfile =
    artistMatches.find((m) => normalizeTitleKey(m.name) === targetKey) ?? artistMatches[0];
  const token =
    artist.token ||
    artistTokenById.get(artist.id) ||
    matchedProfile?.token ||
    (matchedProfile?.id ? artistTokenById.get(matchedProfile.id) : undefined);

  const rawArtist = token
    ? await fetchJioSaavnDirect(
        {
          __call: 'webapi.get',
          token,
          type: 'artist',
          p: '0',
          n_song: '18',
          n_album: '10',
          api_version: '4',
          _format: 'json',
          _marker: '0',
          ctx: 'web6dot0',
        },
        signal
      )
    : null;
  if (signal?.aborted) return { albums: [], similarArtists: [] };

  const matchingAlbums = albumsRes.filter((album) => artistNameMatches(album.artist, cleanName));
  const albumPool = matchingAlbums.length > 0 ? matchingAlbums : albumsRes;
  const albums = [...albumPool]
    .sort((left, right) => {
      const leftStudio = left.trackCount >= 4 ? 1 : 0;
      const rightStudio = right.trackCount >= 4 ? 1 : 0;
      if (leftStudio !== rightStudio) return rightStudio - leftStudio;
      if (right.trackCount !== left.trackCount) return right.trackCount - left.trackCount;
      return right.releaseDate.localeCompare(left.releaseDate);
    })
    .slice(0, 10);

  const directSimilar = new Map<string, ArtistMatch & { rank: number }>();
  const upsertSimilar = (entry: ArtistMatch, weight: number) => {
    const key = normalizeTitleKey(entry.name);
    if (
      !key ||
      key === targetKey ||
      key.includes(targetKey) ||
      key === 'various artists' ||
      key === 'unknown artist' ||
      entry.name.includes(',') ||
      entry.name.includes('&')
    ) {
      return;
    }
    const existing = directSimilar.get(key);
    const cleanImg =
      entry.imageUrl && !entry.imageUrl.startsWith('data:image/svg+xml')
        ? entry.imageUrl
        : existing?.imageUrl || '';
    directSimilar.set(key, {
      id: entry.id || existing?.id || `sim-${key}`,
      name: existing?.name || entry.name,
      token: entry.token || existing?.token,
      imageUrl: cleanImg,
      rank: (existing?.rank ?? 0) + weight,
    });
  };

  if (Array.isArray(rawArtist?.similarArtists)) {
    for (const rawEntry of rawArtist.similarArtists) {
      if (!rawEntry || typeof rawEntry !== 'object') continue;
      const item = rawEntry as Record<string, unknown>;
      const name = decodeHtmlEntities(String(item.name || item.title || '').trim());
      if (!name) continue;
      const id = String(item.id || item._id || '');
      const simToken = extractPermaToken(String(item.perma_url || item.url || ''));
      if (simToken && id) artistTokenById.set(id, simToken);
      const img = upgradeArtworkUrl(String(item.image || item.image_url || ''));
      upsertSimilar({ id, name, token: simToken, imageUrl: img }, 10);
    }
  }

  const noisyArtistCredit =
    /\b(karaoke|vevo|official|channel|records|music|topic|studios|lyrical|tribute|soundtrack|zzang|slowed|reverb|lofi)\b/i;

  if (Array.isArray(rawArtist?.topSongs)) {
    for (const song of rawArtist.topSongs as Record<string, unknown>[]) {
      const more = song.more_info as Record<string, unknown> | undefined;
      const artistMap = more?.artistMap as
        | {
            artists?: {
              id?: string;
              name?: string;
              role?: string;
              image?: string;
              perma_url?: string;
            }[];
            primary_artists?: {
              id?: string;
              name?: string;
              role?: string;
              image?: string;
              perma_url?: string;
            }[];
          }
        | undefined;
      const structured = [...(artistMap?.artists ?? []), ...(artistMap?.primary_artists ?? [])];
      if (structured.length > 0) {
        const lyricistNames = new Set(
          structured
            .filter((a) => /^(lyricist|starring|director)$/i.test(String(a.role || '').trim()))
            .map((a) => normalizeTitleKey(decodeHtmlEntities(String(a.name || ''))))
        );
        for (const a of structured) {
          const role = String(a.role || '').trim().toLowerCase();
          if (role === 'lyricist' || role === 'starring' || role === 'director') continue;
          const name = decodeHtmlEntities(String(a.name || '').trim());
          if (!name || noisyArtistCredit.test(name)) continue;
          const isSingerOnly = !lyricistNames.has(normalizeTitleKey(name));
          if (!isSingerOnly && role !== 'singer' && role !== 'music') continue;
          const id = String(a.id || '');
          const simToken = extractPermaToken(String(a.perma_url || ''));
          if (simToken && id) artistTokenById.set(id, simToken);
          const img = upgradeArtworkUrl(String(a.image || ''));
          const roleWeight = role === 'singer' ? 4 : role === 'music' ? 2 : 1;
          upsertSimilar({ id, name, token: simToken, imageUrl: img }, roleWeight);
        }
      }
    }
  }

  const peerNames = new Map<string, string>();
  const addPeerName = (rawName: string) => {
    for (const credit of splitArtistCredits(rawName)) {
      const clean = credit.trim();
      const key = normalizeTitleKey(clean);
      if (
        !key ||
        key === targetKey ||
        key.includes(targetKey) ||
        key === 'various artists' ||
        key === 'unknown artist' ||
        clean.length < 2 ||
        noisyArtistCredit.test(clean)
      ) {
        continue;
      }
      if (!peerNames.has(key) && !directSimilar.has(key)) {
        peerNames.set(key, clean);
      }
    }
  };

  if (directSimilar.size < 6 && !signal?.aborted) {
    const featuredPlaylists = Array.isArray(rawArtist?.featured_artist_playlist)
      ? (rawArtist.featured_artist_playlist as Record<string, unknown>[])
      : [];
    const firstPlId = String(featuredPlaylists[0]?.id || '').trim();
    if (firstPlId) {
      const plTracks = await fetchSaavnPlaylistTracks(firstPlId, '', signal).catch(() => []);
      for (const t of plTracks.slice(0, 20)) addPeerName(t.artist);
    }
    for (const t of tracksHint
      .filter((track) => Boolean(track.audioUrl) || !track.ytVideoId)
      .slice(0, 20)) {
      addPeerName(t.artist);
    }
  }
  if (signal?.aborted) return { albums, similarArtists: [] };

  const rankedDirect = Array.from(directSimilar.values()).sort((a, b) => b.rank - a.rank);
  const missingAvatarNames = [
    ...rankedDirect.filter((a) => !a.imageUrl).map((a) => a.name),
    ...Array.from(peerNames.values()),
  ].slice(0, 6);

  const avatarMap =
    missingAvatarNames.length > 0
      ? await fetchArtistAvatarsBatch(missingAvatarNames, signal).catch(
          () => ({} as Record<string, ArtistMatch>)
        )
      : ({} as Record<string, ArtistMatch>);
  if (signal?.aborted) return { albums, similarArtists: [] };

  const similarArtists: ArtistMatch[] = [];
  const addedKeys = new Set<string>();

  for (const sim of rankedDirect) {
    if (similarArtists.length >= 10) break;
    const k = normalizeTitleKey(sim.name);
    if (addedKeys.has(k)) continue;
    const resolved = avatarMap[sim.name.toLowerCase()];
    const resolvedImg =
      resolved?.imageUrl && !resolved.imageUrl.startsWith('data:image/svg+xml')
        ? resolved.imageUrl
        : '';
    const imageUrl = sim.imageUrl || resolvedImg || '';
    addedKeys.add(k);
    similarArtists.push({
      id: resolved?.id || sim.id,
      name: sim.name,
      token: sim.token || resolved?.token,
      imageUrl,
    });
  }

  for (const name of peerNames.values()) {
    if (similarArtists.length >= 10) break;
    const k = normalizeTitleKey(name);
    if (addedKeys.has(k)) continue;
    const resolved = avatarMap[name.toLowerCase()];
    if (!resolved) continue;
    const resolvedImg =
      resolved.imageUrl && !resolved.imageUrl.startsWith('data:image/svg+xml')
        ? resolved.imageUrl
        : '';
    addedKeys.add(k);
    similarArtists.push({ ...resolved, imageUrl: resolvedImg });
  }

  similarArtists.sort((a, b) => Number(Boolean(b.imageUrl)) - Number(Boolean(a.imageUrl)));

  const result: ArtistShowcaseData = {
    albums,
    similarArtists: similarArtists.slice(0, 10),
  };
  artistShowcaseCache.set(cacheKey, {
    data: result,
    expiresAt: Date.now() + ARTIST_PROFILE_CACHE_TTL_MS,
  });
  return result;
}

export async function fetchOnlineRecommendationsForShuffle(
  seedTracks: readonly Track[],
  excludeIds: ReadonlySet<string> = new Set<string>(),
  limit = 16,
  signal?: AbortSignal
): Promise<Track[]> {
  const seeds = seedTracks.filter(Boolean).slice(0, 3);
  if (seeds.length === 0 || signal?.aborted) return [];

  const combinedExcludeIds = new Set<string>(excludeIds);
  const excludeTitles = new Set<string>();
  for (const s of seedTracks) {
    combinedExcludeIds.add(s.id);
    if (s.title) excludeTitles.add(s.title);
  }

  const perSeedLimit = Math.max(8, Math.ceil((limit * 2) / seeds.length));
  const batches = await Promise.all(
    seeds.map((seed, idx) =>
      fetchSmartShuffleRecommendations(
        seed,
        combinedExcludeIds,
        excludeTitles,
        idx === 0 ? perSeedLimit + 4 : perSeedLimit,
        signal
      ).catch(() => [] as Track[])
    )
  );
  if (signal?.aborted) return [];

  const merged: Track[] = [];
  const seenIds = new Set<string>(combinedExcludeIds);
  const seenTitles = new Set<string>();
  for (const rawTitle of excludeTitles) {
    const v = stripTrackVariantKey(rawTitle);
    if (v) seenTitles.add(v);
    seenTitles.add(rawTitle.toLowerCase().trim());
  }

  const maxLen = Math.max(0, ...batches.map((b) => b.length));
  for (let i = 0; i < maxLen && merged.length < Math.max(limit * 2, 24); i++) {
    for (let bIdx = 0; bIdx < batches.length; bIdx++) {
      const cand = batches[bIdx][i];
      if (!cand || seenIds.has(cand.id)) continue;

      const rawKey = normalizeTitleKey(cand.title);
      const variantKey = stripTrackVariantKey(cand.title);
      if ((rawKey && seenTitles.has(rawKey)) || (variantKey && seenTitles.has(variantKey))) {
        continue;
      }

      seenIds.add(cand.id);
      if (rawKey) seenTitles.add(rawKey);
      if (variantKey) seenTitles.add(variantKey);

      merged.push({
        ...cand,
        isSmartPick: true,
        smartSeedTitle: seeds[bIdx]?.title || cand.smartSeedTitle,
      });

      if (merged.length >= Math.max(limit * 2, 24)) break;
    }
  }

  return merged;
}
