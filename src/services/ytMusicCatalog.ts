import { cleanSongTitle } from './lyricsUtils';
import { sceneOfArtist, scenePeers, scenesCompatible, seedScene } from './sceneArtists.ts';
import { dedupeArtistAliases } from './artistAliases';
import { wideYoutubeThumb } from './artwork';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { AudioQualityTier, DataNetworkMode, Track } from '../types/music';
import { generateProceduralCover } from '../utils/artworkEngine';
import { decryptSaavnMediaUrl } from '../utils/saavnCrypto';
import {
  cleanYoutubeChannelName,
  filterOfficialArtistTracks,
  isCompilationOrJunkVideo,
  isOfficialArtistTrack,
} from './artistTrackFilter';
import {
  canonicalChannelKey,
  canonicalTrackTitle,
  dedupeCanonicalTracks,
  isGenericBeatOrCompilation,
  isInstrumentalOrLofiSeed,
  isUnwantedVariant,
} from './queueComposer';
import { compareGenres, familySearchTerm, inferGenreFamily } from './genreFamily';
import { extractYtNextContinuation, parseYtMusicSearchResponse, parseYtNextResponse } from './ytNextParser';
import { hostLabel, recordStreamAttempt } from './streamHealth';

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

// In-memory resolved direct audio stream cache (with 20 min TTL for signed CDN URLs)
const STREAM_CACHE_TTL_MS = 20 * 60 * 1000;
const resolvedStreamCache = new Map<string, { url: string; expiresAt: number }>();
const inFlightStreamResolutions = new Map<string, Promise<string | null>>();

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
  if (/(?:default[-_]?artist|artist[-_]?default|placeholder|no[-_]?image)/i.test(rawUrl)) {
    return '';
  }
  return rawUrl
    .replace(/^http:\/\//i, 'https://')
    .replace(/([_-])(?:50x50|150x150)(\.(?:jpg|jpeg|png|webp))/i, '$1500x500$2');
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
  const targetBitrate = getTargetSaavnBitrate(has320);
  const decrypted = decryptSaavnMediaUrl(encryptedUrl, targetBitrate);
  const preview = String(song.media_preview_url || more?.media_preview_url || '')
    .replace(/^http:\/\//i, 'https://')
    .trim();
  const audioUrl = decrypted || preview;
  if (!audioUrl) return null;

  const title = decodeHtmlEntities(String(song.song || song.title || song.name || 'Unknown Title'));

  const artistMapObj = more?.artistMap as
    | { primary_artists?: { id?: string; name: string }[]; artists?: { id?: string; name: string }[] }
    | undefined;
  const mappedArtists =
    artistMapObj?.primary_artists?.map((a) => a.name).filter(Boolean) ||
    artistMapObj?.artists?.map((a) => a.name).filter(Boolean) ||
    [];
  const artist = decodeHtmlEntities(
    mappedArtists.join(', ') ||
      String(song.primary_artists || song.singers || more?.music || 'Artist')
  );
  const officialArtistIdSet = new Set<string>();
  const rawPrimaryIds = String(song.primary_artists_id || '').split(',');
  for (const rawId of rawPrimaryIds) {
    const cleanId = rawId.trim();
    if (/^\d+$/.test(cleanId)) officialArtistIdSet.add(`saavn:${cleanId}`);
  }
  for (const a of artistMapObj?.primary_artists ?? []) {
    const cleanId = String(a?.id ?? '').trim();
    if (/^\d+$/.test(cleanId)) officialArtistIdSet.add(`saavn:${cleanId}`);
  }
  if (officialArtistIdSet.size === 0 && song.artistMap && typeof song.artistMap === 'object') {
    const creditNames = new Set(splitArtistCredits(artist).map((c) => normalizeTitleKey(c)));
    for (const [name, rawId] of Object.entries(song.artistMap as Record<string, unknown>)) {
      const cleanId = String(rawId ?? '').trim();
      if (/^\d+$/.test(cleanId) && creditNames.has(normalizeTitleKey(decodeHtmlEntities(name)))) {
        officialArtistIdSet.add(`saavn:${cleanId}`);
      }
    }
  }
  const officialArtistIds = officialArtistIdSet.size > 0 ? [...officialArtistIdSet] : undefined;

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
    previewUrl: preview || undefined,
    rawLrc: '',
    lyrics: [],
    isBuiltIn: false,
    cachedOffline: false,
    addedAt: Date.now(),
    sourceTier: 'ytmusic',
    sourceLabel: decrypted ? `Full-Length ${actualKbps}kbps` : 'Online Stream',
    artistId: normalizeTitleKey(artist),
    officialArtistIds,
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
  const artistsObj = song.artists as { primary?: { id?: string; name: string }[] } | undefined;
  const artist = decodeHtmlEntities(
    artistsObj?.primary?.map((a) => a.name).join(', ') ||
      String(song.primaryArtists || 'Artist')
  );
  const officialArtistIds = (artistsObj?.primary ?? [])
    .map((a) => String(a?.id ?? '').trim())
    .filter((id) => /^\d+$/.test(id))
    .map((id) => `saavn:${id}`);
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
    officialArtistIds: officialArtistIds.length > 0 ? officialArtistIds : undefined,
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
  const rankArtistResults = (matches: ArtistMatch[]): ArtistMatch[] => {
    const expected = normalizeTitleKey(cleanQuery);
    const deduped = new Map<string, ArtistMatch>();
    for (const match of matches) {
      const key = normalizeTitleKey(match.name);
      if (!key) continue;
      const existing = deduped.get(key);
      if (!existing) {
        deduped.set(key, match);
      }
    }
    const hasRealImage = (img: string) => Boolean(img) && !img.startsWith('data:image/svg+xml');
    const ranked = Array.from(deduped.values())
      .filter((match) => normalizeTitleKey(match.name) === expected)
      .sort((left, right) => {
        const leftHasImg = hasRealImage(left.imageUrl);
        const rightHasImg = hasRealImage(right.imageUrl);
        if (leftHasImg !== rightHasImg) return leftHasImg ? -1 : 1;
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
        const leftHasImg = hasRealImage(left.imageUrl);
        const rightHasImg = hasRealImage(right.imageUrl);
        if (leftHasImg !== rightHasImg) return leftHasImg ? -1 : 1;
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
      : null;
    if (topSongs !== null) {
      for (let idx = 0; idx < topSongs.length; idx++) {
        const t = mapDirectSaavnSongToTrack(topSongs[idx], idx, `art-${artistId}-p${startPage}`);
        if (t && isOfficialArtistTrack(t, artistName, artistId) && !seen.has(t.id)) {
          seen.add(t.id);
          tracks.push(t);
        }
      }

      // When the official artist ID returns its own catalog payload, NEVER mix in keyword-search or other channels.
      if (tracks.length > 0 || startPage > 0) {
        return {
          tracks,
          totalAvailable: tracks.length,
          nextPage: startPage + 1,
          hasMore: topSongs.length >= 25,
        };
      }
    }
  }

  const searchPage = Math.floor(startPage / Math.max(1, batchPages)) * 2 + 1;
  const [s1, s2, appleSongs, ytGlobal] = await Promise.all([
    fetchSaavnSongsPage(artistName, searchPage, 40, signal),
    fetchSaavnSongsPage(artistName, searchPage + 1, 40, signal),
    searchPage === 1 ? searchAppleOfficialSongs(artistName, 50, signal) : Promise.resolve([]),
    searchPage === 1 ? searchGlobalMusicProviders(artistName, 18, signal) : Promise.resolve([]),
  ]);

  // Only link YouTube video IDs onto official Apple catalog songs when the video's artist matches the official artist.
  const ytByKey = new Map<string, Track>();
  for (const yt of ytGlobal) {
    if (!isOfficialArtistTrack(yt, artistName)) continue;
    const key = stripTrackVariantKey(yt.title) || normalizeTitleKey(yt.title);
    if (key && !ytByKey.has(key)) ytByKey.set(key, yt);
  }
  const enrichedApple = appleSongs
    .filter((t) => isOfficialArtistTrack(t, artistName, artistId))
    .map((t) => {
      const key = stripTrackVariantKey(t.title) || normalizeTitleKey(t.title);
      const matchedYt = ytByKey.get(key);
      if (matchedYt && Math.abs((matchedYt.duration || t.duration) - t.duration) <= 35) {
        return { ...t, ytVideoId: matchedYt.ytVideoId, audioUrl: matchedYt.audioUrl || t.audioUrl };
      }
      return t;
    });

  // Strictly official catalog songs matching this artist ID (no Audius reuploads, no random YouTube channels).
  const combinedOfficial = [
    ...filterOfficialArtistTracks([...s1.tracks, ...s2.tracks], artistName, artistId),
    ...enrichedApple,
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
  return items
    .filter((item) => {
      const artwork = item.artwork as { '480x480'?: string; '150x150'?: string } | undefined;
      const user = item.user as { name?: string } | undefined;
      const dur = Number(item?.duration || 0);
      const title = String(item?.title || '');
      const artist = String(user?.name || '');
      const genre = String(item?.genre || '');
      const tags = metadataStrings(item?.mood, item?.moods, item?.tags);
      return (
        Boolean(item?.id && title) &&
        dur > 38 &&
        dur <= 540 &&
        Boolean(artwork?.['480x480'] || artwork?.['150x150']) &&
        !isCompilationOrJunkVideo(title, dur, artist, cleanQuery) &&
        !isGenericBeatOrCompilation(
          { title, artist, album: genre, duration: dur, genre, moodTags: tags },
          cleanQuery
        )
      );
    })
    .slice(0, limit)
    .map((item): Track => {
      const id = String(item.id);
      const title = String(item.title);
      const user = item.user as { name?: string } | undefined;
      const artist = String(user?.name || 'Audius Artist');
      const artwork = item.artwork as { '480x480'?: string; '150x150'?: string } | undefined;
      const dur = Number(item.duration) || 200;
      const genre = String(item.genre || '');
      return {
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
        coverUrl: artwork?.['480x480'] || artwork?.['150x150'] || '',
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

/** Covers from Piped/Invidious are often relative paths or dead proxy hosts: only trust known image hosts, else use YouTube's own thumbnail. */
function reliableYtCover(videoId: string, thumbnail: string): string {
  const t = (thumbnail || '').trim();
  const classic = /^[\w-]{6,15}$/.test(videoId) ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '';
  if (/^https?:\/\/(?:i\d?\.ytimg\.com|lh\d\.googleusercontent\.com|yt\d\.ggpht\.com|yt\d\.googleusercontent\.com|is\d-ssl\.mzstatic\.com|[\w.-]+\.mzstatic\.com)\//i.test(t)) {
    // YouTube Music hands out 60-226 px thumbnails: ask for the 544 px square of the same image so lists are sharp.
    if (/googleusercontent\.com|ggpht\.com/i.test(t)) {
      return t.replace(/=[wsh]\d[\w-]*$|-[wsh]\d[\w-]*-c[\w-]*$/i, '') + '=w544-h544-l90-rj';
    }
    if (/mzstatic\.com/i.test(t)) return t.replace(/\/\d+x\d+(?:bb|cc|sr)?(\.(?:jpg|png|webp))/i, '/600x600bb$1');
    return wideYoutubeThumb(t);
  }
  return classic || generateProceduralCover('', '', { label: 'GLOBAL' });
}

const loudnessDbByVideo = new Map<string, number>();
function rememberLoudness(videoId: string, db: number): void {
  loudnessDbByVideo.set(videoId, db);
  if (loudnessDbByVideo.size > 300) {
    const first = loudnessDbByVideo.keys().next().value;
    if (first) loudnessDbByVideo.delete(first);
  }
}
/** YouTube's measured loudness of a song (dB against its reference), once its player data has been fetched. */
export function getLoudnessDbFor(videoId?: string): number | null {
  return videoId && loudnessDbByVideo.has(videoId) ? (loudnessDbByVideo.get(videoId) as number) : null;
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
  params = { ...params, title: tidyVideoTitle(params.title, params.artist) };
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
    coverUrl: reliableYtCover(params.videoId, params.thumbnail),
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
        if (dur > 0 && dur < 40) continue;
        if (isCompilationOrJunkVideo(title, dur, artist, cleanQuery)) continue;
        tracks.push(
          makeYtGlobalTrack({
            videoId,
            title,
            artist,
            duration: dur || 220,
            thumbnail: item.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            sourceLabel: 'Global Music HD',
          })
        );
        if (tracks.length >= limit) break;
      }
      return tracks.length > 0 ? tracks : null;
    })
  );
  return winner ?? [];
}

/**
 * Invidious public search fallback across instances (parallel race).
 */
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
        if (dur > 0 && dur < 40) continue;
        if (isCompilationOrJunkVideo(title, dur, artist, cleanQuery)) continue;
        const thumb =
          item.videoThumbnails?.[0]?.url ||
          `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`;
        tracks.push(
          makeYtGlobalTrack({
            videoId: item.videoId,
            title,
            artist,
            duration: dur || 220,
            thumbnail: thumb,
            sourceLabel: 'Worldwide Stream',
          })
        );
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
      const data = extractYtInitialDataJson(html) as {
        contents?: {
          twoColumnSearchResultsRenderer?: {
            primaryContents?: {
              sectionListRenderer?: { contents?: unknown[] };
            };
          };
        };
      } | null;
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
          if (duration < 40) continue;
          const title = v.title?.runs?.map((r: { text?: string }) => r.text || '').join('') || cleanQuery;
          const rawArtist =
            v.ownerText?.runs?.map((r: { text?: string }) => r.text || '').join('') || 'Unknown artist';
          const artist = cleanYoutubeChannelName(rawArtist) || 'Unknown artist';
          if (isCompilationOrJunkVideo(title, duration, artist, cleanQuery)) continue;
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
              sourceLabel: 'Full song',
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
    return items
      .filter((item) => !isCompilationOrJunkVideo(item.title, Number(item.duration) || 225, item.artist, cleanQuery))
      .map((item) =>
        makeYtGlobalTrack({
          videoId: item.videoId,
          title: item.title,
          artist: cleanYoutubeChannelName(item.artist) || item.artist,
          duration: Number(item.duration) || 225,
          thumbnail: item.thumbnail,
          sourceLabel: 'Full song',
        })
      );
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
  const piped = await searchPipedCatalog(cleanQuery, limit, signal);
  if (piped.length > 0) return piped;
  if (signal?.aborted) return [];
  const nativeYt = await searchNativeOrProxyYt(cleanQuery, limit, signal);
  if (nativeYt.length > 0) return nativeYt;
  if (signal?.aborted) return [];
  return searchInvidiousCatalog(cleanQuery, limit, signal);
}

/**
 * Resolves a playable direct audio URL for any track across multi-provider fallback endpoints
 * (cached direct CDN -> Piped audioStreams -> Invidious adaptiveFormats), supporting AbortSignal.
 */
export function invalidateCachedStreamUrl(videoId?: string): void {
  if (videoId) resolvedStreamCache.delete(videoId);
}

export async function resolveTrackStreamUrl(
  track: Track,
  signal?: AbortSignal
): Promise<string | null> {
  if (track.audioUrl) return track.audioUrl;
  const videoId = track.ytVideoId;
  if (!videoId || signal?.aborted) return null;

  const cached = resolvedStreamCache.get(videoId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.url;
  }

  const awaitWithAbort = (promise: Promise<string | null>): Promise<string | null> => {
    if (!signal) return promise;
    return new Promise<string | null>((resolve) => {
      if (signal.aborted) {
        resolve(null);
        return;
      }
      const onAbort = () => resolve(null);
      signal.addEventListener('abort', onAbort, { once: true });
      promise.then(
        (url) => {
          signal.removeEventListener('abort', onAbort);
          resolve(signal.aborted ? null : url);
        },
        () => {
          signal.removeEventListener('abort', onAbort);
          resolve(null);
        }
      );
    });
  };

  // Deduplicate concurrent resolutions for the same videoId without tying shared task to first caller abort signal
  const existingPromise = inFlightStreamResolutions.get(videoId);
  if (existingPromise) {
    return awaitWithAbort(existingPromise);
  }

  const task = (async (): Promise<string | null> => {
    const tidyTitle = tidyVideoTitle(track.title, track.artist);
    const cleanTitle = stripTrackVariantKey(tidyTitle) || normalizeTitleKey(tidyTitle);
    const primaryArtist = splitArtistCredits(track.artist)[0] || track.artist;

    const pipedTasks = PIPED_INSTANCES.map(async (instance) => {
      const data = await httpGetJson<{
        audioStreams?: {
          url?: string;
          mimeType?: string;
          bitrate?: number;
        }[];
      }>(`${instance}/streams/${encodeURIComponent(videoId)}`, 2400);

      const streams = Array.isArray(data?.audioStreams) ? data.audioStreams : [];
      if (streams.length === 0) return null;

      const sorted = [...streams]
        .filter((s) => Boolean(s.url))
        .sort((a, b) => {
          const bDiff = (b.bitrate || 0) - (a.bitrate || 0);
          if (Math.abs(bDiff) >= 32000) return bDiff;
          const aMp4 = (a.mimeType || '').includes('mp4') ? 1 : 0;
          const bMp4 = (b.mimeType || '').includes('mp4') ? 1 : 0;
          if (aMp4 !== bMp4) return bMp4 - aMp4;
          return bDiff;
        });
      return sorted[0]?.url ?? null;
    });

    const invidiousTasks = INVIDIOUS_INSTANCES.map(async (instance) => {
      const data = await httpGetJson<{
        adaptiveFormats?: {
          url?: string;
          type?: string;
          bitrate?: string | number;
        }[];
      }>(`${instance}/api/v1/videos/${encodeURIComponent(videoId)}`, 2400);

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
      return audioOnly[0]?.url ?? null;
    });

    // Also race direct catalog audio match (JioSaavn / Audius) so English/global tracks can use Web Audio DSP + EQ + Offline Save
    const directCatalogPromise = (async (): Promise<string | null> => {
      // Symbol-only or very short titles ('!') cannot be matched safely by name; the exact video is used instead.
      if (!cleanTitle || cleanTitle.length < 2 || cleanTitle.startsWith('sym:')) return null;
      const artistQuery = primaryArtist.replace(/\$/g, 's').trim();
      const q = `${cleanTitle} ${artistQuery}`.trim();
      const [saavn, audius] = await Promise.all([
        fetchSaavnSongsPage(q, 1, 8).catch(() => ({ tracks: [] as Track[], total: 0 })),
        searchAudiusCatalog(q, 6).catch(() => [] as Track[]),
      ]);
      for (const cand of [...saavn.tracks, ...audius]) {
        if (!cand.audioUrl) continue;
        if (isLowQualityVariant(cand, track.title)) continue;
        const rawCandTitle = cand.title.replace(/^\d{1,2}\s*[-.)]\s*/, '');
        const candKey = stripTrackVariantKey(rawCandTitle) || normalizeTitleKey(rawCandTitle);
        if (!candKey || candKey !== cleanTitle) continue;
        const artistOk = !primaryArtist || primaryArtist === 'Artist' || isOfficialArtistTrack(cand, primaryArtist);
        if (!artistOk) continue;
        // Official exact title + exact artist copies (e.g. album version vs shortened YouTube upload) allow wider length difference.
        const maxDurDiff = 120;
        if (track.duration > 40 && cand.duration > 40 && Math.abs(cand.duration - track.duration) > maxDurDiff) {
          continue;
        }
        return cand.audioUrl;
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
          connectTimeout: 2500,
          readTimeout: 2500,
        });
        if (res.status < 200 || res.status >= 300) return null;
        type PlayerPayload = {
          streamingData?: { adaptiveFormats?: { url?: string; mimeType?: string; bitrate?: number }[] };
          playerConfig?: { audioConfig?: { loudnessDb?: number } };
        };
        const payload =
          typeof res.data === 'string' ? (JSON.parse(res.data) as PlayerPayload) : (res.data as PlayerPayload);
        const loud = Number(payload?.playerConfig?.audioConfig?.loudnessDb);
        if (Number.isFinite(loud)) rememberLoudness(videoId, loud);
        const formats = Array.isArray(payload?.streamingData?.adaptiveFormats)
          ? payload.streamingData.adaptiveFormats
          : [];
        const audio = formats
          .filter((f) => Boolean(f.url) && (f.mimeType || '').startsWith('audio/'))
          .sort((a, b) => {
            if (preferredAudioQuality === 'saver') {
              return (a.bitrate || 0) - (b.bitrate || 0);
            }
            const aMp4 = (a.mimeType || '').includes('mp4') ? 1 : 0;
            const bMp4 = (b.mimeType || '').includes('mp4') ? 1 : 0;
            if (aMp4 !== bMp4) return bMp4 - aMp4;
            return (b.bitrate || 0) - (a.bitrate || 0);
          });
        return audio[0]?.url ?? null;
      } catch {
        return null;
      }
    })();

    // Record which sources delivered a URL, so a dead source shows up in Signal Telemetry.
    const tracked = (label: string, promise: Promise<string | null>): Promise<string | null> =>
      promise.then(
        (url) => {
          recordStreamAttempt(label, Boolean(url));
          return url;
        },
        () => {
          recordStreamAttempt(label, false);
          return null;
        }
      );
    const bestUrl = await raceFirstTruthy([
      tracked('Catalog (JioSaavn / Audius)', directCatalogPromise),
      Capacitor.isNativePlatform() ? tracked('Stream (app)', nativeYtPromise) : nativeYtPromise,
      ...pipedTasks.map((t, i) => tracked(`Piped ${hostLabel(PIPED_INSTANCES[i])}`, t)),
      ...invidiousTasks.map((t, i) => tracked(`Invidious ${hostLabel(INVIDIOUS_INSTANCES[i])}`, t)),
    ]);
    recordStreamAttempt('Any source (per song)', Boolean(bestUrl));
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
  return awaitWithAbort(task);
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
    previewUrl?: string;
  }[];
}

/** A 30 s preview clip for one exact song (matched by title), so the playing song's energy can be measured. */
export async function findPreviewClipFor(track: Track, signal?: AbortSignal): Promise<string | undefined> {
  if (track.previewUrl) return track.previewUrl;
  const wanted = normalizeTitleKey(cleanSongTitle(track.title || ''));
  if (!wanted) return undefined;
  const artist = splitArtistCredits(track.artist || '')[0] ?? '';
  const results = await orFallback(searchAppleOfficialSongs(`${track.title} ${artist}`.trim(), 6, signal), [] as Track[], 4000);
  const hit = results.find((t) => t.previewUrl && normalizeTitleKey(cleanSongTitle(t.title)) === wanted);
  return hit?.previewUrl;
}

/** The official cover of one exact song (matched by title and artist) from the Apple catalog, or undefined. */
export async function findCoverFor(track: Track, signal?: AbortSignal): Promise<string | undefined> {
  const wanted = normalizeTitleKey(cleanSongTitle(track.title || ''));
  if (!wanted) return undefined;
  const artist = splitArtistCredits(track.artist || '')[0] ?? '';
  const artistKey = normalizeTitleKey(artist);
  const results = await orFallback(searchAppleOfficialSongs(`${track.title} ${artist}`.trim(), 8, signal), [] as Track[], 4500);
  const ok = (t: Track) => Boolean(t.coverUrl) && !t.coverUrl.startsWith('data:');
  const hit =
    results.find((t) => ok(t) && normalizeTitleKey(cleanSongTitle(t.title)) === wanted && artistKey && normalizeTitleKey(t.artist).includes(artistKey)) ??
    results.find((t) => ok(t) && normalizeTitleKey(cleanSongTitle(t.title)) === wanted);
  return hit?.coverUrl;
}

async function searchAppleOfficialSongs(
  cleanQuery: string,
  limit = 20,
  signal?: AbortSignal
): Promise<Track[]> {
  if (!cleanQuery || signal?.aborted) return [];
  const data = await httpGetJson<AppleSongSearchResponse>(
    `https://itunes.apple.com/search?term=${encodeURIComponent(cleanQuery)}&entity=song&media=music&limit=${limit}`,
    4500,
    signal,
    undefined,
    true
  );
  const results = Array.isArray(data?.results) ? data.results : [];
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
      ? item.artworkUrl100.replace(/\/\d+x\d+bb\./i, '/600x600bb.')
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
      previewUrl: item.previewUrl ? item.previewUrl.replace(/^http:\/\//i, 'https://') : undefined,
      rawLrc: '',
      lyrics: [],
      isBuiltIn: false,
      cachedOffline: false,
      addedAt: Date.now(),
      sourceTier: 'ytmusic',
      sourceLabel: 'Official Global Catalog',
      artistId: normalizeTitleKey(artist),
      officialArtistIds: item.artistId ? [`apple:${item.artistId}`] : undefined,
      albumId: item.collectionId ? String(item.collectionId) : normalizeTitleKey(item.collectionName || ''),
      genres: genre ? [genre] : [],
      releaseYear: Number.isFinite(releaseYear) ? releaseYear : undefined,
      playCount: 450000,
    });
  }
  return out;
}

/**
 * Fallback lookup for tracks without direct URLs or with expired CDN URLs:
 * enforces title + artist + duration sanity so official studio singles never match fan compilations.
 */
export async function resolveAlternateTrackSource(
  track: Track,
  signal?: AbortSignal
): Promise<{ audioUrl?: string; ytVideoId?: string } | null> {
  if (signal?.aborted) return null;
  const primaryArtist = splitArtistCredits(track.artist)[0] || track.artist;
  const tidyTitle = tidyVideoTitle(track.title, track.artist);
  const cleanTitle = stripTrackVariantKey(tidyTitle) || normalizeTitleKey(tidyTitle);
  const query = `${cleanTitle.startsWith('sym:') ? tidyTitle : cleanTitle || track.title} ${primaryArtist}`.trim();
  const [saavn, globalList] = await Promise.all([
    fetchSaavnSongsPage(query, 1, 8, signal),
    searchGlobalMusicProviders(query, 8, signal),
  ]);

  const isGoodMatch = (cand: Track): boolean => {
    if (cand.id === track.id) return false;
    if (isCompilationOrJunkVideo(cand.title, cand.duration, cand.artist, query)) return false;
    const candTitle = stripTrackVariantKey(cand.title) || normalizeTitleKey(cand.title);
    if (!candTitle || !cleanTitle) return false;
    // Short or symbol-only titles ("!", "Koi") match only exactly, never as a piece of a longer title.
    const exactOnly = cleanTitle.length < 4 || cleanTitle.startsWith('sym:');
    const titleMatches =
      candTitle === cleanTitle ||
      (!exactOnly && (candTitle.includes(cleanTitle) || cleanTitle.includes(candTitle)));
    if (!titleMatches) return false;
    const exactTitleAndArtist =
      candTitle === cleanTitle &&
      Boolean(primaryArtist && primaryArtist !== 'Artist' && isOfficialArtistTrack(cand, primaryArtist));
    const maxDurDiff = exactTitleAndArtist ? 120 : 50;
    if (track.duration > 40 && cand.duration > 40 && Math.abs(cand.duration - track.duration) > maxDurDiff) {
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

  let fallbackYtId: string | undefined;
  for (const cand of [...saavn.tracks, ...globalList].filter(isGoodMatch)) {
    if (signal?.aborted) return null;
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
  const key = title
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^a-z0-9\u0900-\u097F\u0A00-\u0A7F\uAC00-\uD7AF\u3040-\u30FF\s]/g, '')
    .trim();
  if (key) return key;
  // A title made only of symbols ("!", "?", "∞") must not become an empty key that matches every song.
  const symbols = title.replace(/\(.*?\)|\[.*?\]/g, '').replace(/\s+/g, '');
  return symbols ? `sym:${Array.from(symbols, (c) => c.codePointAt(0)!.toString(16)).join('-')}` : '';
}

/** "Trippie Redd - ! (Official Audio)" -> "!": drops the "Artist - " prefix and video-noise brackets of an upload title. */
function tidyVideoTitle(title: string, artist: string): string {
  let t = title.trim();
  const m = /^(.{1,60}?)\s+[-\u2013\u2014]\s+(.+)$/.exec(t);
  if (m) {
    const head = normalizeTitleKey(m[1]);
    const art = normalizeTitleKey(artist);
    if (head && art && (head === art || art.includes(head) || head.includes(art))) t = m[2].trim();
  }
  const cleaned = cleanSongTitle(t);
  return cleaned || t || title;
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

  // Reward when the official song title is the leading part of a "song + artist" search query
  if (cleanTitle.length >= 2 && queryLower.startsWith(cleanTitle) && cleanArtist && queryLower.includes(cleanArtist.split(' ')[0])) {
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

  // Strongly demote karaoke/covers/compilations/fan uploads unless explicitly searched
  const rawMeta = `${t} ${a}`;
  if (/\b(karaoke|instrumental version|tribute|sound-?alike|ringtone|cover version|8d audio)\b/i.test(rawMeta) &&
      !/\b(karaoke|instrumental|tribute|cover|8d)\b/i.test(queryLower)) {
    score -= 140;
  }
  if (/\b(remix|lofi|lo-fi|slowed|reverb|mashup|dj )\b/i.test(rawMeta) &&
      !/\b(remix|lofi|lo-fi|slowed|reverb|mashup|dj)\b/i.test(queryLower)) {
    score -= 45;
  }
  if (/(?:\|\s*lyrics\b|\(lyrics\)|\[lyrics\])/i.test(t) && !/\blyric/i.test(queryLower)) {
    score -= 40;
  }
  if (isCompilationOrJunkVideo(track.title, track.duration, track.artist, queryLower)) {
    score -= 200;
  }
  if (track.sourceLabel === 'Official Global Catalog') {
    score += 32;
  }

  // Popularity & stream quality tie-breakers
  if ((track.playCount ?? 0) > 0) {
    score += Math.min(20, Math.log10(Math.max(1, track.playCount ?? 1)) * 2.5);
  }
  if (track.audioUrl && track.bitrateKbps >= 256) score += 8;
  return score;
}

/**
 * Searches worldwide music across JioSaavn 320k, Official Apple Catalog, Piped/YouTube Music, Invidious, and Audius in parallel,
 * filtering out fan compilations and ranking authentic artist tracks first.
 */
/**
 * Resolves with the promise's value, or with `fallback` once `ms` has passed or `cutoff` fires (or the promise fails).
 * A slow or dead provider then costs the person its own results only, never the whole list.
 */
function orFallback<T>(promise: Promise<T>, fallback: T, ms: number, cutoff?: Promise<unknown>): Promise<T> {
  return new Promise<T>((resolve) => {
    const done = (v: T) => resolve(v);
    const timer = setTimeout(() => done(fallback), ms);
    cutoff?.then(() => done(fallback));
    promise.then(
      (v) => {
        clearTimeout(timer);
        done(v);
      },
      () => {
        clearTimeout(timer);
        done(fallback);
      }
    );
  });
}

/**
 * YouTube Music "Songs" search (the same filtered search the YT Music app runs): official songs with the right artist,
 * ranked by YouTube Music itself. Phone app only (no CORS there); any failure just returns an empty list.
 */
async function searchYtMusicSongs(query: string, limit: number): Promise<Track[]> {
  if (!Capacitor.isNativePlatform()) return [];
  try {
    const res = await CapacitorHttp.post({
      url: 'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://music.youtube.com',
        Referer: 'https://music.youtube.com/',
        'X-YouTube-Client-Name': '67',
        'X-YouTube-Client-Version': '1.20250101.01.00',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
      data: {
        context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20250101.01.00', hl: 'en', gl: 'US' }, user: { lockedSafetyMode: false } },
        query,
        params: 'EgWKAQIIAWoKEAkQChAFEAMQBA==',
      },
      connectTimeout: 4500,
      readTimeout: 4500,
    });
    const data = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
    const items = parseYtMusicSearchResponse(data, limit);
    recordStreamAttempt('Search: Songs', items.length > 0);
    const out: Track[] = [];
    for (const item of items) {
      if (item.duration > 0 && (item.duration < 40 || item.duration > 900)) continue;
      if (isCompilationOrJunkVideo(item.title, item.duration, item.artist, query)) continue;
      out.push(
        makeYtGlobalTrack({
          videoId: item.videoId,
          title: item.title,
          artist: cleanYoutubeChannelName(item.artist) || 'Unknown artist',
          duration: item.duration || 220,
          thumbnail: item.thumbnail,
          sourceLabel: 'Full song',
        })
      );
    }
    return out;
  } catch {
    recordStreamAttempt('Search: Songs', false);
    return [];
  }
}

let quickPicksCache: { at: number; tracks: Track[] } | null = null;

/**
 * YouTube Music's own Home feed songs ("Quick picks" and the song rows of its other shelves), the same source the
 * YouTube Music app and Auris use for recommendations. Phone app only; cached for 20 minutes.
 */
export async function fetchQuickPicks(excludeIds: Set<string> = new Set(), limit = 20): Promise<Track[]> {
  if (!Capacitor.isNativePlatform()) return [];
  if (!quickPicksCache || Date.now() - quickPicksCache.at > 20 * 60 * 1000) {
    try {
      const res = await CapacitorHttp.post({
        url: 'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://music.youtube.com',
          Referer: 'https://music.youtube.com/',
          'X-YouTube-Client-Name': '67',
          'X-YouTube-Client-Version': '1.20250101.01.00',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        },
        data: {
          context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20250101.01.00', hl: 'en', gl: 'IN' }, user: { lockedSafetyMode: false } },
          browseId: 'FEmusic_home',
        },
        connectTimeout: 6000,
        readTimeout: 6000,
      });
      const data = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
      const items = parseYtMusicSearchResponse(data, 60);
      const tracks = items
        .filter((i) => i.duration === 0 || (i.duration >= 60 && i.duration <= 600))
        .map((i) =>
          makeYtGlobalTrack({
            videoId: i.videoId,
            title: i.title,
            artist: cleanYoutubeChannelName(i.artist) || 'Unknown artist',
            duration: i.duration || 220,
            thumbnail: i.thumbnail,
            sourceLabel: 'Quick pick',
          })
        );
      recordStreamAttempt('Home: Quick picks', tracks.length > 0);
      if (tracks.length > 0) quickPicksCache = { at: Date.now(), tracks };
    } catch {
      recordStreamAttempt('Home: Quick picks', false);
    }
  }
  return (quickPicksCache?.tracks ?? []).filter((t) => !excludeIds.has(t.id)).slice(0, limit);
}

export async function searchOnlineCatalogPage(
  rawQuery: string,
  startPage = 1,
  signal?: AbortSignal
): Promise<CatalogSearchResult> {
  const cleanQuery = rawQuery.trim() || 'Global Top Hits';
  const queryLower = cleanQuery.toLowerCase();

  // The main JioSaavn page decides when results are ready; the other providers get a short grace window
  // after it (and a hard cap) instead of making every search wait for the slowest one.
  const emptyPage = { tracks: [] as Track[], total: 0 };
  const p1Promise = fetchSaavnSongsPage(cleanQuery, startPage, 35, signal);
  // The grace window only starts when the main page actually has results. If it failed or came back empty,
  // the other providers are the only source left, so they keep their full time.
  const grace = p1Promise.then(
    (page) => (page.tracks.length >= 5 ? new Promise((r) => setTimeout(r, 1800)) : new Promise(() => {})),
    () => new Promise(() => {})
  );
  const side = <T,>(promise: Promise<T>, fb: T) => orFallback(promise, fb, 6500, grace);
  const [p1, p2, artists, appleSongs, globalRaw, audiusTracks, ytmSongs] = await Promise.all([
    orFallback(p1Promise, emptyPage, 7000),
    startPage === 1 ? side(fetchSaavnSongsPage(cleanQuery, startPage + 1, 25, signal), emptyPage) : Promise.resolve(emptyPage),
    startPage === 1 ? side(searchMatchingArtists(cleanQuery, 4, signal), []) : Promise.resolve([]),
    startPage === 1 ? side(searchAppleOfficialSongs(cleanQuery, 20, signal), [] as Track[]) : Promise.resolve([] as Track[]),
    startPage === 1 ? side(searchGlobalMusicProviders(cleanQuery, 18, signal), [] as Track[]) : Promise.resolve([] as Track[]),
    startPage === 1 ? side(searchAudiusCatalog(cleanQuery, 10, signal), [] as Track[]) : Promise.resolve([] as Track[]),
    startPage === 1 ? side(searchYtMusicSongs(cleanQuery, 20), [] as Track[]) : Promise.resolve([] as Track[]),
  ]);
  // YouTube Music's own Songs search leads the global list (official songs, right artist), the other providers follow.
  const globalTracks = (() => {
    const seenVideo = new Set<string>();
    return [...ytmSongs, ...globalRaw].filter((t) => {
      if (!t.ytVideoId) return true;
      if (seenVideo.has(t.ytVideoId)) return false;
      seenVideo.add(t.ytVideoId);
      return true;
    });
  })();

  const ytByKey = new Map<string, Track>();
  for (const g of globalTracks) {
    if (isCompilationOrJunkVideo(g.title, g.duration, g.artist, cleanQuery)) continue;
    const rawKey = stripTrackVariantKey(g.title) || normalizeTitleKey(g.title);
    const artistFirst = normalizeTitleKey(g.artist).split(' ')[0] || '';
    if (rawKey) {
      const k1 = `${rawKey}::${artistFirst}`;
      if (!ytByKey.has(k1)) ytByKey.set(k1, g);
    }
    const dashParts = g.title.split(/\s[-–—|:]\s/);
    if (dashParts.length >= 2) {
      const strippedDash = stripTrackVariantKey(dashParts.slice(1).join(' ')) || normalizeTitleKey(dashParts.slice(1).join(' '));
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

  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const combined: Track[] = [];

  // Interleave authentic official catalog tracks + regional 320k + clean global streams
  const rawPool = [...p1.tracks, ...enrichedApple, ...globalTracks, ...p2.tracks, ...audiusTracks];

  // Every provider already ranks its own results by popularity. Keep that signal: a song near the top of
  // a provider's list, or found by several providers, is the famous one people mean by a title search.
  const popularityByKey = new Map<string, { best: number; providers: Set<number> }>();
  const keyOf = (t: Track) =>
    `${stripTrackVariantKey(t.title) || normalizeTitleKey(t.title)}::${normalizeTitleKey(t.artist).split(' ')[0] || ''}::${variantSignature(t.title)}`;
  [p1.tracks, enrichedApple, globalTracks, p2.tracks].forEach((list, providerIdx) => {
    list.forEach((t, rank) => {
      const key = keyOf(t);
      const entry = popularityByKey.get(key) ?? { best: 0, providers: new Set<number>() };
      entry.best = Math.max(entry.best, Math.max(0, 36 - rank * 4));
      entry.providers.add(providerIdx === 3 ? 0 : providerIdx);
      popularityByKey.set(key, entry);
    });
  });
  const popularityBonus = new Map<string, number>();

  for (const t of rawPool) {
    if (seenIds.has(t.id)) continue;
    if (isCompilationOrJunkVideo(t.title, t.duration, t.artist, cleanQuery)) continue;
    if (isLowQualityVariant(t, queryLower)) continue;
    const dedupeKey = `${stripTrackVariantKey(t.title) || normalizeTitleKey(t.title)}::${normalizeTitleKey(t.artist).split(' ')[0] || ''}::${variantSignature(t.title)}`;
    if (dedupeKey.length > 4 && seenKeys.has(dedupeKey)) continue;
    seenIds.add(t.id);
    if (dedupeKey.length > 4) seenKeys.add(dedupeKey);
    const pop = popularityByKey.get(dedupeKey);
    if (pop) popularityBonus.set(t.id, pop.best + (pop.providers.size - 1) * 14);
    combined.push(t);
  }

  // Synthesize an official international artist profile card when JioSaavn lacks one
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
        id: matchingAppleTrack.officialArtistIds?.[0]?.startsWith('apple:')
          ? `apple-artist-${matchingAppleTrack.officialArtistIds[0].slice('apple:'.length)}`
          : `apple-artist-${normalizeTitleKey(matchingAppleTrack.artist)}`,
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
  let queryTracks = combined;
  if (exactArtist) {
    const strictOfficial = filterOfficialArtistTracks(combined, exactArtist.name, exactArtist.id).filter(
      (t) => !t.id.startsWith('audius-')
    );
    const catalogOnly = strictOfficial.filter((t) => t.id.startsWith('saavn-') || t.id.startsWith('apple-song-'));
    queryTracks =
      catalogOnly.length > 0
        ? catalogOnly
        : strictOfficial.length > 0
          ? strictOfficial
          : combined;
  }
  queryTracks.sort(
    (a, b) =>
      scoreTrackRelevance(b, queryLower) + (popularityBonus.get(b.id) ?? 0) -
      (scoreTrackRelevance(a, queryLower) + (popularityBonus.get(a.id) ?? 0))
  );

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
}

export async function searchOnlineCatalog(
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
      artworkUrl: (result.artworkUrl100 ?? '')
        .replace(/\/\d+x\d+bb\./i, '/600x600bb.')
        .replace(/^http:\/\//i, 'https://'),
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
            (title.length >= 10 && expectedTitle.length >= 10 &&
              (title.startsWith(expectedTitle) || expectedTitle.startsWith(title)));
          const creditedLeadArtist = expectedArtist.split(',')[0].trim();
          return (
            titleMatch &&
            (artist.includes(creditedLeadArtist) ||
              creditedLeadArtist.split(/\s+/).filter((word) => word.length > 3).every((word) => artist.includes(word)))
          );
        })
        .sort((left, right) => {
          const leftExact = normalizeTitleKey(left.title) === expectedTitle ? 1 : 0;
          const rightExact = normalizeTitleKey(right.title) === expectedTitle ? 1 : 0;
          if (leftExact !== rightExact) return rightExact - leftExact;
          return right.bitrateKbps - left.bitrateKbps;
        })[0];
      const artwork = album.artworkUrl || playable?.coverUrl || '';
      const duration = (song.trackTimeMillis ?? 0) / 1000 || playable?.duration || 0;
      const previewUrl = (song.previewUrl ?? '').replace(/^http:\/\//i, 'https://');
      resolved[index] = {
        id: `apple-album-${album.id}-${song.trackId}`,
        title: song.trackName!,
        artist: song.artistName!,
        album: song.collectionName || album.title,
        genre: album.genre || playable?.genre || 'Album',
        duration,
        bitrateKbps: playable?.bitrateKbps ?? 256,
        sampleRate: playable?.sampleRate ?? 44100,
        channels: playable?.channels ?? 2,
        fileSizeBytes: playable?.fileSizeBytes ?? 0,
        format: playable?.format ?? 'Global Stream AAC',
        coverUrl: artwork,
        // Never the 30 s preview clip as the playable file: when no full stream matched, the player looks one up when the song starts.
        audioUrl: playable?.audioUrl || '',
        previewUrl: previewUrl || undefined,
        rawLrc: playable?.rawLrc,
        lyrics: playable?.lyrics ?? [],
        isBuiltIn: false,
        cachedOffline: false,
        addedAt: Date.now(),
        ytVideoId: playable?.ytVideoId,
        sourceTier: playable?.sourceTier ?? 'ytmusic',
        sourceLabel: playable?.audioUrl ? 'Official album · matched full-length stream' : 'Official album',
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
  const query = `${song.name} ${song.artistName}`;
  const saavn = await fetchSaavnSongsPage(query, 1, 8, signal);
  let match = saavn.tracks.find((track) => isChartTrackMatch(track, song));

  if (!match && allowGlobalFallback && !signal?.aborted) {
    const globalTracks = await searchGlobalMusicProviders(query, 8, signal);
    match = globalTracks.find((track) => isChartTrackMatch(track, song));
  }
  if (!match || signal?.aborted) return null;

  const coverUrl = song.artworkUrl100
    ? song.artworkUrl100.replace(/\/\d+x\d+bb\./i, '/600x600bb.')
    : match.coverUrl;
  return {
    ...match,
    title: song.name,
    artist: song.artistName,
    album: match.album || 'Chart track',
    coverUrl,
    sourceLabel: 'Apple Music chart · playable catalog match',
  };
}

/**
 * Loads Apple's current country charts and resolves each entry to a playable catalog stream.
 * The worldwide list is a rank-weighted aggregate of several country charts, not a single-country list.
 */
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
  const latestUpdatedAt = availableFeeds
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
  return dedupeArtistAliases(rawArtist
    .split(/[,&|•]|\bfeat\.?\b|\bft\.?\b|\bx\b/i)
    .map((part) =>
      part
        .replace(/\b(Official|VEVO|Music|Topic|Records|Label)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((name) => name.length >= 2 && !['artist', 'various artists', 'local library'].includes(name.toLowerCase())));
}

function inferTrackLanguageHint(track: Track): string {
  const direct = (track.language || '').trim().toLowerCase();
  if (direct && !['unknown', 'instrumental', 'none'].includes(direct)) return direct;
  const text = `${track.genre || ''} ${(track.genres ?? []).join(' ')} ${track.album || ''} ${track.title || ''}`;
  for (const entry of RADIO_LANGUAGE_PATTERNS) {
    if (entry.pattern.test(text)) return entry.lang;
  }
  return '';
}

function detectRadioMoods(track: Track): string[] {
  const haystack = `${track.title} ${track.album} ${track.genre} ${(track.genres ?? []).join(' ')} ${(track.moodTags ?? []).join(' ')}`.toLowerCase();
  const moods: string[] = [];
  if (/\b(sad|heartbreak|bewafa|dard|broken|cry|pain|tanhai|judai|alone)\b/.test(haystack)) moods.push('sad');
  if (/\b(love|romantic|ishq|pyaar|pyar|dil|mohabbat|romance)\b/.test(haystack)) moods.push('romantic');
  if (/\b(hip[\s-]?hop|rap|gangsta|drill|trap|badmosh|mafia|jatt|gang|bandook|boom)\b/.test(haystack)) moods.push('hip hop');
  if (/\b(party|dance|club|dj|bhangra|nach|disco|groove|banger)\b/.test(haystack)) moods.push('party');
  if (/\b(lo-?fi|lofi|chill|acoustic|unplugged|slowed|reverb|ambient)\b/.test(haystack)) moods.push('chill');
  if (/\b(workout|gym|pump|beast|power|cardio)\b/.test(haystack)) moods.push('workout');
  if (/\b(bhajan|aarti|chalisa|kirtan|sufi|gurbani|shabad|devotional|bhakti)\b/.test(haystack)) moods.push('devotional');
  if (/\b(k-?pop|kpop|bts|blackpink|jung kook|twice|stray kids)\b/.test(haystack)) moods.push('k-pop');
  return moods;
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

/** Musical variants named in a title (also inside brackets), so "Song (Live)" and "Song" stay separate results. */
function variantSignature(title: string): string {
  const found = title
    .toLowerCase()
    .match(/\b(slowed|reverb|lofi|lo-fi|remix|unplugged|acoustic|karaoke|instrumental|live|sped up|nightcore|8d|edit|mashup)\b/g);
  return found ? Array.from(new Set(found)).sort().join('+') : '';
}

function isLowQualityVariant(candidate: Track, seedOrQuery: Track | string): boolean {
  if (isGenericBeatOrCompilation(candidate, seedOrQuery)) return true;
  const seedTitleLower =
    typeof seedOrQuery === 'string'
      ? seedOrQuery.toLowerCase()
      : `${seedOrQuery.title} ${seedOrQuery.artist} ${seedOrQuery.album}`.toLowerCase();
  const metaLower = `${candidate.title} ${candidate.artist}`.toLowerCase();
  if (
    /\b(karaoke|ringtone|8d audio|reaction (?:video|to)|reacts? to|tutorial|interview|tribute|sound-?alike|cover version|8-?bit|chiptune|emulation|bootleg|zzang|top\s*\d+|best\s+of(?!\s+(?:me|you|us|both|my|him|her|them|it|the)\b)|jukebox|full\s+album|compilation|megamix)\b/i.test(
      metaLower
    ) &&
    !/\b(karaoke|8d|tribute|cover|top\s*\d+|best\s+of|jukebox|compilation)\b/i.test(seedTitleLower)
  ) {
    return true;
  }
  const seedIsEditOrRemix =
    (typeof seedOrQuery !== 'string' && isInstrumentalOrLofiSeed(seedOrQuery)) ||
    /\b(slowed|reverb|lofi|lo-fi|chill|remix|sped up|mashup|nightcore|unplugged|acoustic)\b/i.test(
      seedTitleLower
    );
  if (
    !seedIsEditOrRemix &&
    /\b(slowed|reverb|sped up|8d|nightcore|mash[\s-]?up|techno remix|dj remix)\b/i.test(metaLower)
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
  const expectedWords = expectedArtistKey.split(/\s+/).filter(Boolean);
  const exact = matches.find((m) => {
    const k = normalizeTitleKey(m.name);
    if (!k) return false;
    if (k === expectedArtistKey) return true;
    const candidateWords = k.split(/\s+/).filter(Boolean);
    return (
      k.length >= 4 &&
      expectedWords.length > 0 &&
      candidateWords.length === expectedWords.length &&
      candidateWords.every((w) => expectedWords.includes(w))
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
        const lang = String(more?.language || item.language || '').trim().toLowerCase();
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

/**
 * The best of several credible candidates for the seed song, not just the first: Auris's matcher scores them, because a
 * search routinely answers with the single, an edit and a lyric video in whatever order the backend likes.
 * Exact title, the same kind of version (no remix for a normal song), a runtime close to the seed's and the same
 * lead artist all count; ties keep the search order.
 */
export function pickBestSeedMatch(candidates: Track[], seed: Track, cleanTitle: string): Track | undefined {
  const wantTitle = normalizeTitleKey(cleanSongTitle(cleanTitle || seed.title));
  const wantArtist = normalizeTitleKey(splitArtistCredits(seed.artist || '')[0] ?? '');
  let best: Track | undefined;
  let bestScore = -Infinity;
  candidates.forEach((t, index) => {
    let score = -index * 0.01;
    if (normalizeTitleKey(cleanSongTitle(t.title)) === wantTitle) score += 3;
    score += isUnwantedVariant(seed, t) ? -3 : 1;
    if (seed.duration > 0 && t.duration > 0) {
      const gap = Math.abs(seed.duration - t.duration);
      score += gap <= 3 ? 2 : gap <= 8 ? 1 : gap > 25 ? -2 : 0;
    }
    if (wantArtist && normalizeTitleKey(splitArtistCredits(t.artist || '')[0] ?? '') === wantArtist) score += 1;
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  });
  return best;
}

function isCredibleSeedMatch(cand: Track, seedTitleKey: string, seedArtistKey: string): boolean {
  const candTitle = stripTrackVariantKey(cand.title) || normalizeTitleKey(cand.title);
  if (!candTitle || !seedTitleKey) return false;
  const titleMatch =
    candTitle === seedTitleKey ||
    (candTitle.length >= 6 && seedTitleKey.includes(candTitle)) ||
    (seedTitleKey.length >= 6 && candTitle.includes(seedTitleKey));
  if (!titleMatch) return false;
  if (!seedArtistKey || seedArtistKey === 'artist' || seedArtistKey === 'local library') return true;
  const candArtist = normalizeTitleKey(cand.artist);
  if (candArtist === seedArtistKey) return true;
  const seedWords = seedArtistKey.split(/\s+/).filter((w) => w.length >= 2);
  const candWords = new Set(candArtist.split(/\s+/).filter(Boolean));
  return seedWords.length > 0 && seedWords.every((w) => candWords.has(w));
}

/**
 * Spotify-style Smart Shuffle discovery: analyzes the seed track's language,
 * artist scene, moods, and collaborating artists to assemble a diverse online radio pool.
 */
/**
 * YouTube Music radio for one video: the songs YouTube plays after it. This is a hint about what sounds
 * alike; it is unofficial, so any failure just returns an empty list.
 */
const YT_MUSIC_NEXT_BODY = (videoId: string, continuation?: string) => ({
  context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20250101.01.00', hl: 'en', gl: 'US' }, user: { lockedSafetyMode: false } },
  ...(continuation ? { continuation } : { videoId, playlistId: `RDAMVM${videoId}` }),
  isAudioOnly: true,
});

async function requestYtNext(videoId: string, signal?: AbortSignal, continuation?: string): Promise<unknown> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.post({
      url: 'https://music.youtube.com/youtubei/v1/next?prettyPrint=false',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://music.youtube.com',
        Referer: 'https://music.youtube.com/',
        'X-YouTube-Client-Name': '67',
        'X-YouTube-Client-Version': '1.20250101.01.00',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
      data: YT_MUSIC_NEXT_BODY(videoId, continuation),
      connectTimeout: 4500,
      readTimeout: 4500,
    });
    return typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
  }
  const qs = continuation
    ? `v=${encodeURIComponent(videoId)}&continuation=${encodeURIComponent(continuation)}`
    : `v=${encodeURIComponent(videoId)}`;
  return httpGetJson<unknown>(`/api/yt-next?${qs}`, 4500, signal);
}

// Keep each seed song's YouTube radio session (tracks + next-page continuation token) so extending past
// 10/20/30 songs reads deeper into the exact same continuous radio instead of drifting onto another song's mix.
const RADIO_SESSION_TTL_MS = 6 * 60 * 60 * 1000;
const RADIO_SESSION_MAX_ENTRIES = 15;
interface RadioSession {
  tracks: Track[];
  seenIds: Set<string>;
  continuation: string;
  updatedAt: number;
}
const radioSessionCache = new Map<string, RadioSession>();

function trimRadioSessionCache(): void {
  if (radioSessionCache.size <= RADIO_SESSION_MAX_ENTRIES) return;
  const oldest = [...radioSessionCache.entries()]
    .sort((a, b) => a[1].updatedAt - b[1].updatedAt)
    .slice(0, radioSessionCache.size - RADIO_SESSION_MAX_ENTRIES);
  for (const [key] of oldest) radioSessionCache.delete(key);
}

function itemsToRadioTracks(
  items: ReturnType<typeof parseYtNextResponse>,
  startRank: number
): Track[] {
  return items.map((item, idx) => {
    const base = makeYtGlobalTrack({
      videoId: item.videoId,
      title: item.title,
      artist: item.artist,
      duration: item.duration,
      thumbnail: item.thumbnail,
      sourceLabel: 'Radio',
    });
    return {
      ...base,
      album: item.album || base.album,
      releaseYear: item.releaseYear ?? base.releaseYear,
      isVideo: item.isVideo,
      radioRank: startRank + idx,
      fromRadio: true,
    };
  });
}

function relatedToTracks(
  videoIds: Array<{ videoId: string; title: string; artist: string; duration: number; thumbnail: string }>,
  seedVideoId: string,
  limit: number
): Track[] {
  const seen = new Set<string>([seedVideoId]);
  const out: Track[] = [];
  for (const item of videoIds) {
    if (!item.videoId || seen.has(item.videoId)) continue;
    if (item.duration > 0 && (item.duration < 40 || item.duration > 900)) continue;
    if (isCompilationOrJunkVideo(item.title, item.duration, item.artist, item.title)) continue;
    seen.add(item.videoId);
    out.push({
      ...makeYtGlobalTrack({
        videoId: item.videoId,
        title: item.title,
        artist: cleanYoutubeChannelName(item.artist) || 'Unknown artist',
        duration: item.duration || 220,
        thumbnail: item.thumbnail,
        sourceLabel: 'Radio',
      }),
      radioRank: out.length,
      fromRadio: true,
    });
    if (out.length >= limit) break;
  }
  return out;
}

/** Backup for the radio: videos that Piped / Invidious list as related to the seed (same YouTube similarity data). */
async function fetchRelatedFallback(videoId: string, limit: number, signal?: AbortSignal): Promise<Track[]> {
  const winner = await raceFirstTruthy([
    ...PIPED_INSTANCES.slice(0, 3).map(async (instance) => {
      const data = await httpGetJson<{
        relatedStreams?: { url?: string; title?: string; uploaderName?: string; thumbnail?: string; duration?: number; type?: string }[];
      }>(`${instance}/streams/${encodeURIComponent(videoId)}`, 4500, signal);
      const tracks = relatedToTracks(
        (data?.relatedStreams ?? [])
          .filter((r) => !r.type || r.type === 'stream')
          .map((r) => ({
            videoId: extractVideoIdFromUrl(r.url) ?? '',
            title: r.title ?? '',
            artist: r.uploaderName ?? '',
            duration: Number(r.duration || 0),
            thumbnail: r.thumbnail || '',
          })),
        videoId,
        limit
      );
      return tracks.length > 0 ? tracks : null;
    }),
    ...INVIDIOUS_INSTANCES.slice(0, 2).map(async (instance) => {
      const data = await httpGetJson<{
        recommendedVideos?: { videoId?: string; title?: string; author?: string; lengthSeconds?: number; videoThumbnails?: { url?: string }[] }[];
      }>(`${instance}/api/v1/videos/${encodeURIComponent(videoId)}?fields=recommendedVideos`, 4500, signal);
      const tracks = relatedToTracks(
        (data?.recommendedVideos ?? []).map((r) => ({
          videoId: r.videoId ?? '',
          title: r.title ?? '',
          artist: r.author ?? '',
          duration: Number(r.lengthSeconds || 0),
          thumbnail: r.videoThumbnails?.[0]?.url || '',
        })),
        videoId,
        limit
      );
      return tracks.length > 0 ? tracks : null;
    }),
  ]);
  return winner ?? [];
}

export async function fetchYtNextMix(
  videoId: string,
  limit = 50,
  signal?: AbortSignal,
  excludeIds?: ReadonlySet<string>
): Promise<Track[]> {
  if (!videoId || signal?.aborted) return [];

  const now = Date.now();
  let session = radioSessionCache.get(videoId);
  if (session && now - session.updatedAt > RADIO_SESSION_TTL_MS) {
    radioSessionCache.delete(videoId);
    session = undefined;
  }

  // Reuse the seed's continuous radio session when available, loading the next continuation page
  // whenever fewer than 15 unplayed/unexcluded songs remain in memory.
  if (session && session.tracks.length > 0) {
    const countUnused = () =>
      excludeIds ? session!.tracks.filter((t) => !excludeIds.has(t.id)).length : session!.tracks.length;
    if (countUnused() < 15 && session.continuation && !signal?.aborted) {
      try {
        const contData = await requestYtNext(videoId, signal, session.continuation);
        if (signal?.aborted) return session.tracks;
        const parsed = parseYtNextResponse(contData, videoId, 60);
        const fresh = parsed.filter((it) => !session!.seenIds.has(it.videoId));
        if (fresh.length > 0) {
          for (const it of fresh) session.seenIds.add(it.videoId);
          session.tracks.push(...itemsToRadioTracks(fresh, session.tracks.length));
        }
        const nextToken = extractYtNextContinuation(contData);
        session.continuation = nextToken && nextToken !== session.continuation ? nextToken : '';
      } catch {
        // Keep previously fetched radio tracks and stop retrying a dead token
        session.continuation = '';
      }
    }
    session.updatedAt = Date.now();
    return excludeIds ? session.tracks.filter((t) => !excludeIds.has(t.id)) : session.tracks;
  }

  // 1. YouTube's own radio, one retry because a first request on a cold mobile connection often times out.
  const radioStart = Date.now();
  for (let attempt = 0; attempt < 2 && !signal?.aborted; attempt++) {
    // A second try is only worth it when the first failed fast; after a long wait go straight to the backup.
    if (attempt === 1 && Date.now() - radioStart > 3000) break;
    try {
      const data = await requestYtNext(videoId, signal);
      if (signal?.aborted) return [];
      const parsed = parseYtNextResponse(data, videoId, Math.max(limit, 50));
      if (parsed.length > 0) {
        recordStreamAttempt('Queue radio', true);
        const built = itemsToRadioTracks(parsed, 0);
        const seenIds = new Set<string>([videoId, ...parsed.map((it) => it.videoId)]);
        const continuation = extractYtNextContinuation(data);
        session = { tracks: built, seenIds, continuation, updatedAt: Date.now() };
        radioSessionCache.set(videoId, session);
        trimRadioSessionCache();
        return excludeIds ? built.filter((t) => !excludeIds.has(t.id)) : built;
      }
    } catch {
      // Fall through to the retry / backup below.
    }
  }
  recordStreamAttempt('Queue radio', false);
  if (signal?.aborted) return [];

  // 2. Backup: related videos from Piped / Invidious.
  try {
    const related = await fetchRelatedFallback(videoId, limit, signal);
    recordStreamAttempt('Queue radio: backup (Piped/Invidious)', related.length > 0);
    return related;
  } catch {
    recordStreamAttempt('Queue radio: backup (Piped/Invidious)', false);
    return [];
  }
}

/**
 * Recent songs (this year or last) by the given artists, newest first and mixed across artists,
 * for the Home "New from your artists" shelf.
 */
export async function fetchFreshReleases(artists: string[], limit = 14, signal?: AbortSignal): Promise<Track[]> {
  const names = artists.map((a) => a.trim()).filter(Boolean).slice(0, 5);
  if (names.length === 0 || signal?.aborted) return [];
  const thisYear = new Date().getFullYear();
  const lists = await Promise.all(
    names.map(async (name) => {
      try {
        const found = await searchAppleOfficialSongs(name, 50, signal);
        const key = normalizeTitleKey(name);
        return found
          .filter((t) => (t.releaseYear ?? 0) >= thisYear - 1 && normalizeTitleKey(t.artist).includes(key))
          .sort((a, b) => (b.releaseYear ?? 0) - (a.releaseYear ?? 0));
      } catch {
        return [] as Track[];
      }
    })
  );
  const seen = new Set<string>();
  const out: Track[] = [];
  for (let round = 0; out.length < limit; round++) {
    let added = false;
    for (const list of lists) {
      const t = list[round];
      if (!t) continue;
      const dedupe = `${normalizeTitleKey(t.artist)}|${stripTrackVariantKey(t.title)}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      out.push(t);
      added = true;
      if (out.length >= limit) break;
    }
    if (!added && round > 60) break;
    if (lists.every((l) => round >= l.length)) break;
  }
  return out;
}

const GENERIC_CATALOG_GENRES = new Set(['', 'worldwide', 'unknown', 'online stream', 'global stream', 'album', 'single', 'soundtrack']);
const seedGenreCache = new Map<string, string>();

/** Genre found for a playing song by the last recommendation lookup (used to rank the same candidates). */
function describePickReason(seed: Track, candidate: Track): string {
  if (candidate.fromRadio) return 'Radio mix';
  if (normalizeTitleKey(splitArtistCredits(candidate.artist)[0] ?? '') === normalizeTitleKey(splitArtistCredits(seed.artist)[0] ?? '')) {
    return 'Same artist';
  }
  const relation = compareGenres(seed, candidate);
  if (relation === 'same') return 'Same genre';
  if (relation === 'near') return 'Close genre';
  return 'Search match';
}

export function getResolvedSeedGenre(seedId: string): string {
  return seedGenreCache.get(seedId) ?? '';
}

function resolveSeedGenreFromCatalog(seed: Track, artistSongs: Track[], primaryArtist: string): string {
  const usable = (value?: string) => {
    const v = (value ?? '').trim();
    return v && !GENERIC_CATALOG_GENRES.has(v.toLowerCase()) ? v : '';
  };
  const inferredOwn = inferGenreFamily({ artist: primaryArtist, title: seed.title, genre: '', genres: [] });
  const own = usable(seed.genres?.find((g) => usable(g))) || usable(seed.genre);
  // If a core rap artist's single track is tagged Pop / Alternative / Latin, don't treat it as a Pop seed.
  if (own && !(inferredOwn === 'hiphop' && /^(?:pop|latin|alternative)$/i.test(own))) return own;
  const seedTitleKey = stripTrackVariantKey(seed.title);
  const exact = artistSongs.find((t) => usable(t.genre) && stripTrackVariantKey(t.title) === seedTitleKey);
  if (exact) {
    const g = usable(exact.genre);
    if (g && !(inferredOwn === 'hiphop' && /^(?:pop|latin|alternative)$/i.test(g))) return g;
  }
  const artistKey = normalizeTitleKey(primaryArtist);
  const counts = new Map<string, number>();
  for (const t of artistSongs) {
    const genre = usable(t.genre);
    if (!genre || !normalizeTitleKey(t.artist).includes(artistKey)) continue;
    counts.set(genre, (counts.get(genre) ?? 0) + 1);
  }
  let best = '';
  let bestCount = 0;
  for (const [genre, count] of counts) {
    if (count > bestCount) {
      best = genre;
      bestCount = count;
    }
  }
  if (best && !(inferredOwn === 'hiphop' && /^(?:pop|latin|alternative)$/i.test(best))) return best;
  return inferredOwn === 'hiphop' ? 'Hip-Hop/Rap' : best;
}

export async function fetchSmartShuffleRecommendations(
  seedTrack: Track,
  excludeIds: Set<string>,
  excludeTitles: Set<string>,
  limit = 12,
  signal?: AbortSignal
): Promise<Track[]> {
  const artistCredits = splitArtistCredits(seedTrack.artist);
  const primaryArtist = artistCredits[0] || seedTrack.artist.trim();
  const featuredArtists = artistCredits.slice(1);
  const initialLanguage = inferTrackLanguageHint(seedTrack);
  const moodHints = detectRadioMoods(seedTrack);

  const seedSceneHint = seedScene(primaryArtist, seedTrack.title);
  const skipRegionalSaavnForSeed = new Set([
    'modern-rap',
    'classic-rap',
    'throwback-pop-rap',
    'global-pop',
    'rnb',
    'edm',
    'rock',
    'kpop',
    'latin',
  ]).has(seedSceneHint);

  const hasValidArtist = Boolean(primaryArtist && primaryArtist.toLowerCase() !== 'local library');
  const cleanTitleQuery = stripTrackVariantKey(seedTrack.title);
  const seedArtistKey = normalizeTitleKey(primaryArtist);

  // The seed's YouTube video: its own id, or the best credible match for artist + title.
  const seedVideoIdPromise: Promise<string> = seedTrack.ytVideoId
    ? Promise.resolve(seedTrack.ytVideoId)
    : hasValidArtist
      ? // YouTube Music's own Songs search finds the official song itself (right artist, right version), so its radio is the
        // right one; the Piped / YouTube search is the backup.
        (async () => {
          const q = `${primaryArtist} ${cleanTitleQuery || seedTrack.title}`.trim();
          const official = await orFallback(searchYtMusicSongs(q, 6), [] as Track[], 4500).catch(() => [] as Track[]);
          const hit = pickBestSeedMatch(
            official.filter((t) => t.ytVideoId && isCredibleSeedMatch(t, cleanTitleQuery, seedArtistKey)),
            seedTrack,
            cleanTitleQuery
          );
          if (hit?.ytVideoId) return [hit];
          return searchGlobalMusicProviders(q, 8, signal);
        })()
          .then(
            (found) =>
              pickBestSeedMatch(
                found.filter(
                  (t) =>
                    t.ytVideoId &&
                    !isLowQualityVariant(t, seedTrack) &&
                    isCredibleSeedMatch(t, cleanTitleQuery, seedArtistKey)
                ),
                seedTrack,
                cleanTitleQuery
              )?.ytVideoId ?? ''
          )
          .catch(() => '')
      : Promise.resolve('');
  const radioPromise = seedVideoIdPromise.then((id) =>
    id ? fetchYtNextMix(id, 50, signal, excludeIds) : ([] as Track[])
  );

  const sidePromise = Promise.all([
    hasValidArtist && !skipRegionalSaavnForSeed
      ? orFallback(fetchArtistRadioContext(primaryArtist, signal), null, 6000)
      : Promise.resolve(null),
    !initialLanguage && !skipRegionalSaavnForSeed && seedTrack.title
      ? fetchSaavnSongsPage(
          `${cleanTitleQuery || seedTrack.title} ${
            /\b(karaoke|dj|remix|zzang)\b/i.test(primaryArtist) ? '' : primaryArtist
          }`.trim(),
          1,
          5,
          signal
        )
      : Promise.resolve({ tracks: [] as Track[], total: 0 }),
    hasValidArtist ? searchAppleOfficialSongs(primaryArtist, 25, signal) : Promise.resolve([] as Track[]),
  ]);
  const radioTracks = await radioPromise;
  if (signal?.aborted) return [];
  // Fast path: for a non-rap seed a rich YouTube radio IS the queue, so there is no need to wait for the artist,
  // Apple and keyword lookups (the slowest part of loading the queue).
  if (radioTracks.length >= 10) {
    const early = radioTracks
      .filter(
        (t) =>
          !excludeIds.has(t.id) &&
          !excludeTitles.has(t.title.toLocaleLowerCase()) &&
          !excludeTitles.has(canonicalTrackTitle(t.title, t.artist)) &&
          !excludeTitles.has(canonicalTrackTitle(t.title)) &&
          !isLowQualityVariant(t, seedTrack) &&
          !isUnwantedVariant(seedTrack, t) &&
          !isCompilationOrJunkVideo(t.title, t.duration, t.artist, seedTrack.title)
      )
      .map((t) => ({
        ...t,
        smartReason: 'Radio mix',
        isSmartPick: true,
        smartSeedTitle: seedTrack.title,
      }));
    if (early.length >= 5) {
      void sidePromise.catch(() => undefined);
      return early;
    }
  }
  const [artistCtxInitial, exactSeedSearch, appleArtistRes] = await sidePromise;
  if (signal?.aborted) return [];

  // Real genre of the playing song: its own tag, else the official catalog's tag for this exact song,
  // else the most common tag among this artist's catalog songs. Never guessed from language alone.
  const seedGenre = resolveSeedGenreFromCatalog(seedTrack, appleArtistRes, primaryArtist);
  if (seedGenre) seedGenreCache.set(seedTrack.id, seedGenre);
  const seedWithGenre: Track = seedGenre
    ? { ...seedTrack, genre: seedGenre, genres: seedTrack.genres?.length ? seedTrack.genres : [seedGenre] }
    : seedTrack;
  const seedFamily = inferGenreFamily(seedWithGenre);

  const matchedSeedTrack = exactSeedSearch.tracks.find(
    (t) =>
      !isLowQualityVariant(t, seedTrack) &&
      !isCompilationOrJunkVideo(t.title, t.duration, t.artist, seedTrack.title) &&
      isCredibleSeedMatch(t, cleanTitleQuery, seedArtistKey)
  );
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
    '';

  const effectiveMoods =
    moodHints.length > 0
      ? moodHints
      : matchedSeedTrack
        ? detectRadioMoods(matchedSeedTrack)
        : [];

  // Select up to 2 best radio playlists (prioritizing matching language + scene mixes, rejecting off-topic soundtracks)
  const playlists = artistCtx?.playlists ?? [];
  const offThemePlaylist = /\b(marvel|avengers|disney|soundtrack|score|kids|nursery|lullaby|workout|marathon|sleep|asmr)\b/i;
  const scoredPlaylists = playlists
    .map((pl) => {
      const lowerTitle = pl.title.toLowerCase();
      let score = 0;
      if (effectiveLanguage && pl.language === effectiveLanguage) score += 40;
      else if (effectiveLanguage && pl.language && pl.language !== effectiveLanguage) score -= 25;
      if (!pl.isDedicated) score += 16;
      if (lowerTitle.includes('mix') || lowerTitle.includes('superhits') || lowerTitle.includes('hit')) score += 10;
      if (lowerTitle.startsWith("let's play")) score -= 6;
      if (offThemePlaylist.test(lowerTitle) && !effectiveMoods.some((m) => lowerTitle.includes(m))) {
        score -= 50;
      }
      for (const mood of effectiveMoods) {
        if (lowerTitle.includes(mood)) score += 18;
      }
      if (lowerTitle.includes('k-pop') && effectiveMoods.includes('k-pop')) score += 25;
      return { pl, score };
    })
    .filter((entry) => entry.score > -20)
    .sort((a, b) => b.score - a.score);

  const pickedPlaylists: RadioPlaylistRef[] = [];
  for (const { pl } of scoredPlaylists) {
    if (pickedPlaylists.length >= 2) break;
    if (!pickedPlaylists.some((existing) => existing.id === pl.id)) {
      pickedPlaylists.push(pl);
    }
  }

  // Discover collaborating / related artists from the seed song & artist's top songs
  const relatedArtistsSet = new Set<string>(featuredArtists);
  for (const song of artistCtx?.topSongs ?? []) {
    for (const credit of splitArtistCredits(song.artist)) {
      if (normalizeTitleKey(credit) !== normalizeTitleKey(primaryArtist)) {
        relatedArtistsSet.add(credit);
      }
    }
    if (relatedArtistsSet.size >= 3) break;
  }
  const coArtists = [...relatedArtistsSet].slice(0, 2);

  // Build targeted discovery queries
  const sceneQueries: string[] = [];
  if (effectiveLanguage && !seedFamily) {
    const moodPart = effectiveMoods[0] || 'top hits';
    sceneQueries.push(`${effectiveLanguage} ${moodPart}`);
  }
  if (hasValidArtist && pickedPlaylists.length === 0) {
    sceneQueries.push(`${primaryArtist} ${effectiveLanguage || 'hits'}`.trim());
  } else if (hasValidArtist && (artistCtx?.topSongs.length ?? 0) < 6) {
    sceneQueries.push(`${primaryArtist} hits`);
  }
  for (const coArtist of coArtists) {
    sceneQueries.push(`${coArtist} ${effectiveLanguage}`.trim());
  }

  // Non-rap Indian scenes (Punjabi, Bollywood...) go through JioSaavn: add real scene peers as keyword searches.
  if (!skipRegionalSaavnForSeed && (!seedFamily || (effectiveLanguage && effectiveLanguage !== 'english'))) {
    const peers = scenePeers(seedTrack.artist, seedTrack.id || seedTrack.title, 3);
    for (let i = 0; i < peers.length; i++) {
      sceneQueries.splice(Math.min(2 + i, sceneQueries.length), 0, `${peers[i]} ${effectiveLanguage}`.trim());
    }
  }

  const [playlistBatches, queryBatches] = await Promise.all([
    Promise.all(
      pickedPlaylists.map((pl) =>
        fetchSaavnPlaylistTracks(pl.id, pl.language || effectiveLanguage, signal)
      )
    ),
    // JioSaavn keyword searches ("<co-artist> hits") return Indian-catalog songs with fuzzy matches.
    // For English / Western scenes or English-language known-genre seeds they add regional filler, so skip them;
    // the genre-aware Apple / YouTube searches below cover those songs.
    skipRegionalSaavnForSeed || (seedFamily && (!effectiveLanguage || effectiveLanguage === 'english'))
      ? Promise.resolve([] as Track[][])
      : Promise.all(
          sceneQueries.slice(0, 5).map((q) =>
            fetchSaavnSongsPage(q, 1, 14, signal).then((r) => r.tracks)
          )
        ),
  ]);
  if (signal?.aborted) return [];

  // Interleave multi-artist playlist radio, co-artist queries, and seed artist's top hits
  let pool: Track[] = [
    ...radioTracks,
    ...(playlistBatches[0] ?? []),
    ...(queryBatches[0] ?? []),
    ...(playlistBatches[1] ?? []),
    ...(queryBatches[1] ?? []),
    ...(artistCtx?.topSongs.slice(0, 8) ?? []),
    ...(queryBatches[2] ?? []),
    ...(queryBatches[3] ?? []),
    ...(queryBatches[4] ?? []),
  ].filter(
    (t) =>
      !isLowQualityVariant(t, seedTrack) &&
      !isCompilationOrJunkVideo(t.title, t.duration, t.artist, seedTrack.title)
  );

  // Global Apple + YouTube enrichment for international or sparse-JioSaavn tracks (never promote generic lo-fi/beat spam)
  const needsGlobalPool = pool.length < 12 || (artistCtx?.topSongs.length ?? 0) === 0 || Boolean(seedFamily);
  if (needsGlobalPool && !signal?.aborted) {
    const seedGenreHint =
      seedTrack.genre && !['Online Stream', 'Worldwide', 'Unknown', 'Album', 'Single'].includes(seedTrack.genre)
        ? seedTrack.genre
        : '';
    const artistRadioQuery = effectiveMoods.includes('k-pop')
      ? `${resolvedArtist} k-pop hits`
      : `${resolvedArtist || cleanTitleQuery || seedTrack.title} ${effectiveLanguage || effectiveMoods[0] || ''}`.trim();

    const globalArtistRes = await searchGlobalMusicProviders(artistRadioQuery, Math.max(12, limit), signal);

    // Collaborators on this song's own album come first, so different songs lead to different peers.
    const seedAlbumKey = normalizeTitleKey(seedTrack.album || '');
    const albumMates = seedAlbumKey && !['single', 'online stream'].includes(seedAlbumKey)
      ? appleArtistRes.filter((t) => normalizeTitleKey(t.album) === seedAlbumKey)
      : [];
    const discoveredPeers = new Set<string>();
    const canSuggestPeer = (credit: string): boolean => {
      const sc = sceneOfArtist(credit);
      if (seedSceneHint && !scenesCompatible(seedSceneHint, sc)) return false;
      return true;
    };
    for (const song of [...albumMates, ...appleArtistRes]) {
      for (const credit of splitArtistCredits(song.artist)) {
        const creditKey = normalizeTitleKey(credit);
        if (creditKey && creditKey !== normalizeTitleKey(resolvedArtist) && canSuggestPeer(credit)) {
          discoveredPeers.add(credit);
        }
      }
      if (discoveredPeers.size >= 3) break;
    }
    for (const co of coArtists) {
      if (discoveredPeers.size >= 4) break;
      if (canSuggestPeer(co)) discoveredPeers.add(co);
    }
    // Rap seeds also search real peers from the same scene, so the queue has scene-mates to choose from.
    // An unknown (niche) artist still gets peers from the scene of its genre family.
    const familyScene =
      seedFamily === 'hiphop' ? 'modern-rap' : seedFamily === 'electronic' ? 'edm' : seedFamily === 'rnb' ? 'rnb' : undefined;
    const scenePeerNames = scenePeers(seedTrack.artist, seedTrack.id || seedTrack.title, 5, familyScene);
    // Genre peers are searched by the song's real genre, so a rap song never gets "english hits".
    const inferredGlobalGenre =
      familySearchTerm(seedFamily) ||
      seedGenreHint ||
      effectiveLanguage ||
      effectiveMoods[0] ||
      '';
    const genreMood = effectiveMoods.find(
      (m) => m !== 'hip hop' && !inferredGlobalGenre.toLowerCase().includes(m)
    );
    const seedYear = seedTrack.releaseYear;
    const eraGenreQuery =
      seedYear && seedYear >= 1985 && seedYear <= 2018 && inferredGlobalGenre
        ? `${seedYear} ${inferredGlobalGenre}`.trim()
        : '';
    const genreAppleQueries = inferredGlobalGenre
      ? [
          ...new Set(
            [
              eraGenreQuery,
              scenePeerNames.length < 4 ? `${inferredGlobalGenre} ${genreMood ?? 'hits'}`.trim() : '',
              discoveredPeers.size < 2 && scenePeerNames.length < 3 ? `${inferredGlobalGenre} hits` : '',
            ].filter(Boolean)
          ),
        ]
      : [];

    const peerFetchTasks: Promise<Track[]>[] = [...discoveredPeers]
      .slice(0, 3)
      .map(async (peer) => {
        const list = await searchAppleOfficialSongs(peer, 8, signal);
        if (!seedFamily) return list;
        // Collaborators from another genre (e.g. a pop singer featured once) only contribute matching-genre or collab songs.
        return list.filter(
          (t) =>
            compareGenres(seedWithGenre, t) === 'same' ||
            splitArtistCredits(t.artist).some((c) => normalizeTitleKey(c) === normalizeTitleKey(resolvedArtist))
        );
      })
      .concat(scenePeerNames.map((peer) => searchAppleOfficialSongs(peer, 6, signal)));
    for (const genreAppleQuery of genreAppleQueries) {
      if (genreAppleQuery.toLowerCase() === artistRadioQuery.toLowerCase()) continue;
      peerFetchTasks.push(searchAppleOfficialSongs(genreAppleQuery, 8, signal));
    }

    const extraGlobalBatches =
      peerFetchTasks.length > 0 && !signal?.aborted ? await Promise.all(peerFetchTasks) : [];
    const extraGlobalTracks = extraGlobalBatches.flat();

    // Link available YouTube videoIds onto Apple Official tracks for zero-lag stream playback
    const ytLookup = new Map<string, Track>();
    for (const g of [...globalArtistRes, ...extraGlobalTracks]) {
      if (!g.ytVideoId) continue;
      if (isLowQualityVariant(g, seedTrack)) continue;
      const tKey = stripTrackVariantKey(g.title) || normalizeTitleKey(g.title);
      const aFirst = normalizeTitleKey(g.artist).split(' ')[0] || '';
      if (tKey && !ytLookup.has(`${tKey}::${aFirst}`)) {
        ytLookup.set(`${tKey}::${aFirst}`, g);
      }
    }

    const enrichWithYt = (tracks: Track[]): Track[] =>
      tracks.map((a) => {
        if (a.ytVideoId || a.audioUrl) return a;
        const firstArtist = normalizeTitleKey(a.artist).split(' ')[0] || '';
        const titleKey = stripTrackVariantKey(a.title) || normalizeTitleKey(a.title);
        const ytMatch = ytLookup.get(`${titleKey}::${firstArtist}`);
        if (ytMatch && Math.abs((ytMatch.duration || a.duration) - a.duration) <= 35) {
          return { ...a, ytVideoId: ytMatch.ytVideoId, audioUrl: ytMatch.audioUrl || a.audioUrl };
        }
        return a;
      });

    const mergedGlobal = enrichWithYt([...extraGlobalTracks, ...appleArtistRes, ...globalArtistRes]);
    pool = [...pool, ...mergedGlobal];

    // Songs from other sources carry no genre. If the official catalog told us this artist's genre
    // (from any of its songs fetched above), use that: it is the artist's own evidence, not the seed's.
    const artistGenreVotes = new Map<string, Map<string, number>>();
    for (const t of [...appleArtistRes, ...extraGlobalTracks]) {
      const g = (t.genre || '').trim();
      if (!g || GENERIC_CATALOG_GENRES.has(g.toLowerCase())) continue;
      for (const credit of splitArtistCredits(t.artist)) {
        const key = normalizeTitleKey(credit);
        if (!key) continue;
        const votes = artistGenreVotes.get(key) ?? new Map<string, number>();
        votes.set(g, (votes.get(g) ?? 0) + 1);
        artistGenreVotes.set(key, votes);
      }
    }
    pool = pool.map((t) => {
      const hasOwn =
        (t.genres ?? []).some((g) => g && !GENERIC_CATALOG_GENRES.has(g.toLowerCase())) ||
        (t.genre && !GENERIC_CATALOG_GENRES.has(t.genre.toLowerCase()));
      if (hasOwn) return t;
      for (const credit of splitArtistCredits(t.artist)) {
        const votes = artistGenreVotes.get(normalizeTitleKey(credit));
        if (!votes) continue;
        const best = [...votes.entries()].sort((a, b) => b[1] - a[1])[0][0];
        return { ...t, genre: best, genres: [best] };
      }
      return t;
    });

    // Only query Audius if non-spam pool is very sparse; searchAudiusCatalog strips generic beat spam
    const cleanNonSpamCount = pool.filter((t) => !isLowQualityVariant(t, seedTrack)).length;
    if (cleanNonSpamCount < 4 && !signal?.aborted) {
      const audiusQuery = discoveredPeers.size > 0 ? [...discoveredPeers][0] : artistRadioQuery;
      const audius = await searchAudiusCatalog(audiusQuery, 8, signal);
      pool = [...pool, ...audius];
    }
  }

  const cleanPool = pool.filter(
    (candidate) =>
      !isLowQualityVariant(candidate, seedTrack) &&
      !isCompilationOrJunkVideo(candidate.title, candidate.duration, candidate.artist, seedTrack.title)
  );

  const deduped = dedupeCanonicalTracks(cleanPool, {
    seedTrack,
    excludeTrackIds: excludeIds,
    excludeTrackTitles: excludeTitles,
    suppressChannelStemSpam: true,
  });

  const langLabel = effectiveLanguage
    ? `${effectiveLanguage.charAt(0).toUpperCase()}${effectiveLanguage.slice(1)} Radio`
    : 'Smart Radio';

  // A candidate keeps only its own genre and mood tags. Copying the playing song's tags onto it would
  // make every unrelated song look like a perfect match.
  const annotated: Track[] = deduped
    .filter((candidate) => compareGenres(seedWithGenre, candidate) !== 'conflict')
    .map((candidate, rank) => {
    // A candidate's language comes from its own data. Only radio picks, which YouTube chose as
    // similar to the playing song, may inherit the song's language.
    const candLang =
      candidate.language || inferTrackLanguageHint(candidate) || (candidate.fromRadio ? effectiveLanguage : '') || undefined;

    return {
      ...candidate,
      language: candLang,
      radioRank: rank,
      smartReason: describePickReason(seedWithGenre, candidate),
      isSmartPick: true,
      smartSeedTitle: seedTrack.title,
      sourceLabel: `${langLabel} • ${primaryArtist || seedTrack.genre}`,
    };
  });

  // Cap any single primary artist AND channel while preserving authentic peer diversity
  const diversified: Track[] = [];
  const overflow: Track[] = [];
  const artistCounts = new Map<string, number>();
  const channelCounts = new Map<string, number>();
  for (const t of annotated) {
    const pArtist = (splitArtistCredits(t.artist)[0] || t.artist).toLowerCase();
    const chKey = canonicalChannelKey(t);
    const aCount = artistCounts.get(pArtist) ?? 0;
    const cCount = channelCounts.get(chKey) ?? 0;
    if (aCount < 2 && cCount < 2) {
      artistCounts.set(pArtist, aCount + 1);
      channelCounts.set(chKey, cCount + 1);
      diversified.push(t);
    } else {
      overflow.push(t);
    }
  }

  return [...diversified, ...overflow].slice(0, Math.max(limit * 2, 40));
}

// Fast Station Mix Cache (avoids slow multi-provider blocking when switching to Vibe Stations mid-playback)
const STATION_CACHE_TTL_MS = 20 * 60 * 1000;
const stationMixCache = new Map<string, { tracks: Track[]; expiresAt: number }>();

/**
 * Fetches a station / mood / radio mix across JioSaavn 320k and Global Music Providers,
 * ranking by relevance & track quality without letting unrelated bootlegs or beat spam jump ahead.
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

  const queryLower = cleanQuery.toLowerCase();
  const [saavn, apple, global] = await Promise.all([
    fetchSaavnSongsPage(cleanQuery, 1, 35, signal),
    searchAppleOfficialSongs(cleanQuery, 16, signal),
    searchGlobalMusicProviders(cleanQuery, 24, signal),
  ]);
  if (signal?.aborted) return [];

  let pool: Track[] = [...saavn.tracks, ...apple, ...global];
  if (pool.length < 12 && !signal?.aborted) {
    const audius = await searchAudiusCatalog(cleanQuery, 14, signal);
    pool = [...pool, ...audius];
  }

  const filtered = pool.filter((track) => {
    if (!track.audioUrl && !track.ytVideoId) return false;
    if (!track.coverUrl || track.coverUrl.startsWith('data:image/svg+xml')) return false;
    if (isCompilationOrJunkVideo(track.title, track.duration, track.artist, cleanQuery)) return false;
    if (isLowQualityVariant(track, cleanQuery)) return false;
    const artist = normalizeTitleKey(track.artist);
    const title = normalizeTitleKey(track.title);
    if (!title || !artist || ['artist', 'unknown artist', 'youtube music'].includes(artist)) {
      return false;
    }
    return true;
  });

  const unique = dedupeCanonicalTracks(filtered, { suppressChannelStemSpam: true });

  // Rank by query relevance & quality first; only use direct audioUrl as a gentle tie-breaker
  const scoringQuery = queryLower.replace(/\b(20\d{2}|top\s*\d+|viral\s*\d+|songs?|hits?)\b/g, ' ').replace(/\s+/g, ' ').trim() || queryLower;
  const ordered = [...unique]
    .sort((a, b) => {
      const aScore = scoreTrackRelevance(a, scoringQuery) + (a.audioUrl && !a.id.startsWith('audius-') ? 6 : 0);
      const bScore = scoreTrackRelevance(b, scoringQuery) + (b.audioUrl && !b.id.startsWith('audius-') ? 6 : 0);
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
}

function trackMatchesArtist(track: Track, artistName: string): boolean {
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
    if ((!track.audioUrl && !track.ytVideoId) || !track.coverUrl || track.coverUrl.startsWith('data:image/svg+xml')) {
      continue;
    }
    if (isLowQualityVariant(track, '')) continue;
    if (predicate && !predicate(track)) continue;
    const baseTitle = stripTrackVariantKey(track.title) || normalizeTitleKey(track.title);
    if (!baseTitle || seenTitles.has(baseTitle)) continue;
    seenTitles.add(baseTitle);
    out.push(track);
  }
  return out;
}

/**
 * Builds an authentic Artist Mix or multi-artist Vibe Station:
 * - Single artist: ~65-70% of that artist's real top songs + ~30-35% same-language scene & collaborator tracks.
 * - Multi-artist station: balanced round-robin mix of official songs from each named artist.
 */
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

  // Case 1: Single-artist Mix / Radio (e.g., "Sidhu Moose Wala Mix", "Arijit Singh Mix", "The Weeknd Mix")
  if (artists.length === 1) {
    const artist = artists[0];
    const [artistCtx, saavnSearch] = await Promise.all([
      fetchArtistRadioContext(artist, signal).catch(() => null),
      fetchSaavnSongsPage(artist, 1, 24, signal).catch(() => ({ tracks: [] as Track[], total: 0 })),
    ]);
    if (signal?.aborted) return [];

    let rawOwnPool: Track[] = [
      ...(artistCtx?.topSongs ?? []),
      ...saavnSearch.tracks,
    ];

    const seenTitles = new Set<string>();
    let exact = dedupeArtistMixPool(rawOwnPool, seenTitles, (track) =>
      isOfficialArtistTrack(track, artist)
    );

    if (exact.length < 10 && !signal?.aborted) {
      const [appleRes, globalRes, audiusRes] = await Promise.all([
        searchAppleOfficialSongs(artist, 14, signal).catch(() => [] as Track[]),
        searchGlobalMusicProviders(artist, 18, signal).catch(() => [] as Track[]),
        searchAudiusCatalog(artist, 10, signal).catch(() => [] as Track[]),
      ]);
      if (signal?.aborted) return [];
      const ytByKey = new Map<string, Track>();
      for (const g of globalRes) {
        if (!g.ytVideoId) continue;
        const tKey = stripTrackVariantKey(g.title) || normalizeTitleKey(g.title);
        const aFirst = normalizeTitleKey(g.artist).split(' ')[0] || '';
        if (tKey && !ytByKey.has(`${tKey}::${aFirst}`)) ytByKey.set(`${tKey}::${aFirst}`, g);
      }
      const enrichedApple = appleRes.map((a) => {
        const tKey = stripTrackVariantKey(a.title) || normalizeTitleKey(a.title);
        const aFirst = normalizeTitleKey(a.artist).split(' ')[0] || '';
        const yt = ytByKey.get(`${tKey}::${aFirst}`);
        return yt && Math.abs((yt.duration || a.duration) - a.duration) <= 35
          ? { ...a, ytVideoId: yt.ytVideoId, audioUrl: yt.audioUrl || a.audioUrl }
          : a;
      });
      exact = [
        ...exact,
        ...dedupeArtistMixPool([...enrichedApple, ...globalRes, ...audiusRes], seenTitles, (track) =>
          isOfficialArtistTrack(track, artist)
        ),
      ];
    }

    // Gather same-language, same-scene tracks from the artist's featured playlists & real co-artists
    const targetLang =
      artistCtx?.inferredLanguage ||
      exact.find((t) => Boolean(t.language))?.language ||
      '';

    const pickedPlaylists = (artistCtx?.playlists ?? [])
      .filter((pl) => !pl.isDedicated && (!targetLang || !pl.language || pl.language === targetLang))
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

    const fallbackGenre =
      exact.find((t) => t.genre && !['Worldwide', 'Online Stream', 'Unknown'].includes(t.genre))?.genre || '';
    const [plBatches, peerBatches] = await Promise.all([
      Promise.all(
        pickedPlaylists.map((pl) =>
          fetchSaavnPlaylistTracks(pl.id, pl.language || targetLang, signal).catch(() => [] as Track[])
        )
      ),
      coArtists.length > 0
        ? Promise.all(
            coArtists.slice(0, 2).map((peer) =>
              targetLang
                ? fetchSaavnSongsPage(`${peer} ${targetLang}`.trim(), 1, 12, signal)
                    .then((r) => r.tracks)
                    .catch(() => [] as Track[])
                : searchAppleOfficialSongs(peer, 10, signal).catch(() => [] as Track[])
            )
          )
        : targetLang
          ? Promise.all([
              fetchSaavnSongsPage(`${targetLang} top hits`, 1, 14, signal)
                .then((r) => r.tracks)
                .catch(() => [] as Track[]),
            ])
          : fallbackGenre
            ? Promise.all([
                searchAppleOfficialSongs(`${fallbackGenre} hits`, 12, signal).catch(() => [] as Track[]),
              ])
            : Promise.resolve([] as Track[][]),
    ]);
    if (signal?.aborted) return [];

    const rawScenePool = [...plBatches.flat(), ...peerBatches.flat()];
    const peerCounts = new Map<string, number>();
    const related = dedupeArtistMixPool(rawScenePool, seenTitles, (track) => {
      if (trackMatchesArtist(track, artist) || isOfficialArtistTrack(track, artist)) return false;
      if (isGenericBeatOrCompilation(track, artist)) return false;
      if (targetLang && track.language && track.language !== targetLang) return false;
      const pArtist = (splitArtistCredits(track.artist)[0] || track.artist).toLowerCase();
      const cnt = peerCounts.get(pArtist) ?? 0;
      if (cnt >= 2) return false;
      peerCounts.set(pArtist, cnt + 1);
      return true;
    }).map((track) => ({
      ...track,
      sourceLabel: `${artist} Mix`,
    }));

    // Weave ~2 artist hits followed by 1 matching scene track so the mix clearly centers on the artist
    const mix: Track[] = [];
    let eIdx = 0;
    let rIdx = 0;
    while (mix.length < limit && (eIdx < exact.length || rIdx < related.length)) {
      if (eIdx < exact.length) mix.push(exact[eIdx++]);
      if (mix.length < limit && eIdx < exact.length) mix.push(exact[eIdx++]);
      if (mix.length < limit && rIdx < related.length) mix.push(related[rIdx++]);
    }

    if (mix.length > 0) {
      stationMixCache.set(cacheKey, { tracks: mix, expiresAt: Date.now() + STATION_CACHE_TTL_MS });
    }
    return mix.slice(0, limit);
  }

  // Case 2: Multi-artist Vibe Station / Radio (interleave official hits from each listed artist)
  const perArtistCap = Math.max(4, Math.ceil(limit / artists.length) + 2);
  const groups = await Promise.all(
    artists.map(async (artist) => {
      const [artistCtx, saavn] = await Promise.all([
        fetchArtistRadioContext(artist, signal).catch(() => null),
        fetchSaavnSongsPage(artist, 1, 20, signal).catch(() => ({ tracks: [] as Track[], total: 0 })),
      ]);
      let candidates = [...(artistCtx?.topSongs ?? []), ...saavn.tracks];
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
      const title = stripTrackVariantKey(track.title) || normalizeTitleKey(track.title);
      if (!title || seenTitles.has(title)) continue;
      seenTitles.add(title);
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
  const trackImg = saavn.tracks.find((t) => isOfficialArtistTrack(t, clean))?.coverUrl || saavn.tracks[0]?.coverUrl || '';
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
    if (keys.length > 150) delete cache[keys[0]];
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
  const clean = name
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

  // Prefer matching artist portrait when the mix/playlist names an artist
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

  // Otherwise resolve top track artwork for the playlist/mix theme
  const saavn = await fetchSaavnSongsPage(name.trim(), 1, 3, signal).catch(() => ({ tracks: [], total: 0 }));
  const trackImg =
    saavn.tracks.find((t) => t.coverUrl && !t.coverUrl.startsWith('data:image/svg+xml'))?.coverUrl ||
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

/**
 * Fetches official Albums + "Fans Also Like" similar artists for an Artist Page.
 */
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

  // Filter & rank official studio albums ahead of 1-track singles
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

  // Collect direct similar artists from JioSaavn artist payload AND role-filtered collaborators from topSongs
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

  // Prefer JioSaavn's structured artistMap entries so lyricists/actors are excluded and real portraits come free
  if (Array.isArray(rawArtist?.topSongs)) {
    for (const song of rawArtist.topSongs as Record<string, unknown>[]) {
      const more = song.more_info as Record<string, unknown> | undefined;
      const artistMap = more?.artistMap as
        | {
            artists?: { id?: string; name?: string; role?: string; image?: string; perma_url?: string }[];
            primary_artists?: { id?: string; name?: string; role?: string; image?: string; perma_url?: string }[];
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

  // Supplement from scene playlists or track hints when direct/structured entries are sparse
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
    for (const t of tracksHint.filter((track) => Boolean(track.audioUrl) || !track.ytVideoId).slice(0, 20)) {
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
      ? await fetchArtistAvatarsBatch(missingAvatarNames, signal).catch(() => ({} as Record<string, ArtistMatch>))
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

  // Keep real portrait artists first so missing thumbnails never crowd the carousel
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
