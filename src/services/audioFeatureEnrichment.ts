import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { Track } from '../types/music';

export interface ReccoAudioFeatures {
  id: string;
  acousticness?: number;
  danceability?: number;
  energy?: number;
  instrumentalness?: number;
  speechiness?: number;
  tempo?: number;
  valence?: number;
}

const FEATURE_CACHE_TTL_MS = 30 * 60 * 1000;
const NEGATIVE_CACHE_TTL_MS = 5 * 60 * 1000;
const trackFeatureCache = new Map<string, { features: Partial<Track> | null; expiresAt: number }>();
const inFlightLookups = new Map<string, Promise<Partial<Track> | null>>();

const GENERIC_GENRES = new Set([
  '',
  'online stream',
  'worldwide',
  'global stream',
  'official global catalog',
  'youtube music',
  'youtube music radio',
  'jiosaavn',
  'album',
  'unknown',
  'music',
  'english',
  'hindi',
  'punjabi',
  'tamil',
  'telugu',
  'korean',
  'spanish',
  'urdu',
]);

// Serialize & gently pace ReccoBeats requests so batch enrichment avoids 429 burst limits
let activeReccoCount = 0;
const reccoWaitQueue: Array<() => void> = [];
const RECCO_MAX_CONCURRENT = 3;

async function withReccoSlot<T>(task: () => Promise<T>): Promise<T> {
  if (activeReccoCount >= RECCO_MAX_CONCURRENT) {
    await new Promise<void>((resolve) => reccoWaitQueue.push(resolve));
  }
  activeReccoCount++;
  try {
    return await task();
  } finally {
    await new Promise<void>((r) => setTimeout(r, 85));
    activeReccoCount--;
    const next = reccoWaitQueue.shift();
    if (next) next();
  }
}

function cleanTitleForLookup(title: string): string {
  return title
    .replace(/[\(\[\{]([^\)\]\}]*)[\)\]\}]/g, (_whole: string, inner: string) => {
      const preservedVersion = inner
        .replace(/\b(?:official|music\s*video|lyric(?:s|al)?\s*video|full\s*(?:song|video|audio)|audio\s*only|audio|video|visualizer|teaser|trailer|hd|4k|uhd|hq)\b/gi, ' ')
        .replace(/[\s:,-]+/g, ' ')
        .trim();
      return preservedVersion ? ` ${preservedVersion} ` : ' ';
    })
    .replace(
      /\b(official\s*(music\s*)?(video|audio|lyric\s*video)|music\s*video|lyric(?:s|al)?\s*video|full\s*(song|video|audio)|audio\s*only|visualizer|teaser|trailer|hd|4k|uhd|hq)\b/gi,
      ' '
    )
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function primaryArtistForLookup(artist: string): string {
  return (
    artist
      .split(/[,&|•]|\bfeat(?:uring)?\.?\b|\bft\.?\b/i)[0]
      .replace(/\b(official|vevo|topic|music|records)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim() || artist.trim()
  );
}

function normalizeMatchToken(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitMetadataArtistCredits(artist: string): string[] {
  return artist
    .split(/\s*(?:,|;|&|\||\bfeat(?:uring)?\.?\b|\bft\.?\b)\s*/i)
    .map((part) =>
      normalizeMatchToken(
        part
          .replace(/\s*-\s*topic$/i, '')
          .replace(/\b(?:official|vevo|topic|music\s*channel|records)\b/gi, ' ')
          .replace(/\$/g, 's')
          .replace(/!/g, 'i')
      )
    )
    .filter(Boolean);
}

export function artistMatchesCredit(expectedArtist: string, candidateArtists: string[]): boolean {
  const expected = splitMetadataArtistCredits(expectedArtist)[0] || '';
  if (!expected || ['artist', 'unknown artist', 'local library', 'youtube music', 'global artist'].includes(expected)) {
    return false;
  }
  return candidateArtists.some((rawCandidate) =>
    splitMetadataArtistCredits(rawCandidate).some((candidate) => candidate === expected)
  );
}

export function metadataTitlesMatch(expectedTitle: string, candidateTitle: string): boolean {
  const expected = normalizeMatchToken(cleanTitleForLookup(expectedTitle));
  const candidate = normalizeMatchToken(cleanTitleForLookup(candidateTitle));
  return Boolean(expected && candidate && expected === candidate);
}

async function fetchJsonSafe<T = unknown>(url: string, timeoutMs = 4600): Promise<T | null> {
  const isRecco = url.includes('reccobeats');
  const attempt = async (): Promise<{ status: number; data: T | null }> => {
    if (Capacitor.isNativePlatform()) {
      const targetUrl = url.startsWith('/api/reccobeats')
        ? `https://api.reccobeats.com${url.slice('/api/reccobeats'.length)}`
        : url;
      const res = await CapacitorHttp.get({
        url: targetUrl,
        headers: { Accept: 'application/json' },
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
      });
      if (res.status < 200 || res.status >= 300) return { status: res.status, data: null };
      return {
        status: res.status,
        data: (typeof res.data === 'string' ? JSON.parse(res.data) : res.data) as T,
      };
    }

    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) return { status: res.status, data: null };
      return { status: res.status, data: (await res.json()) as T };
    } finally {
      clearTimeout(tid);
    }
  };

  try {
    if (!isRecco) {
      return (await attempt()).data;
    }
    return await withReccoSlot(async () => {
      const first = await attempt();
      if (first.status === 429) {
        await new Promise<void>((r) => setTimeout(r, 550));
        return (await attempt()).data;
      }
      return first.data;
    });
  } catch {
    return null;
  }
}

function clampUnit(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.min(1, value))
    : undefined;
}

function validBpm(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 35 && value <= 240
    ? value
    : undefined;
}

function deriveVerifiedMoodTags(feats: Partial<Track>): string[] {
  const tags: string[] = [];
  const { energy, valence, acousticness, danceability, instrumentalness, speechiness, tempo } = feats;

  if (valence !== undefined && energy !== undefined) {
    const isDanceableClub =
      (danceability === undefined || danceability >= 0.55) &&
      (acousticness === undefined || acousticness < 0.45);
    if (valence <= 0.36 && energy <= 0.58) {
      tags.push('sad', 'emotional');
    } else if (valence >= 0.65 && energy >= 0.65 && isDanceableClub) {
      tags.push('happy', 'energetic');
    }
  }
  if (acousticness !== undefined) {
    if (acousticness >= 0.45 && (energy === undefined || energy <= 0.78) && (danceability === undefined || danceability <= 0.56)) {
      tags.push('acoustic');
      if (valence === undefined || valence >= 0.25) {
        tags.push('romantic');
      } else {
        tags.push('sad', 'emotional');
      }
    }
  }
  if (energy !== undefined && energy <= 0.44 && (tempo === undefined || tempo <= 105)) {
    tags.push('chill');
  }
  if (instrumentalness !== undefined && instrumentalness >= 0.55) {
    tags.push('instrumental');
  }
  if (danceability !== undefined && energy !== undefined && danceability >= 0.66 && energy >= 0.68) {
    tags.push('party');
  }
  if (speechiness !== undefined && speechiness >= 0.17) {
    tags.push('rhythmic', 'hip hop');
  }
  return Array.from(new Set(tags));
}

async function lookupReccoBeatsId(
  cleanTitle: string,
  primaryArtist: string
): Promise<string | null> {
  if (!cleanTitle || cleanTitle.length < 2) return null;
  const searchBase = Capacitor.isNativePlatform()
    ? 'https://api.reccobeats.com'
    : '/api/reccobeats';
  const data = await fetchJsonSafe<{
    content?: {
      id?: string;
      trackTitle?: string;
      artists?: { name?: string }[];
    }[];
  }>(`${searchBase}/v1/track/search?searchText=${encodeURIComponent(cleanTitle)}&size=15`, 2600);

  const items = Array.isArray(data?.content) ? data.content : [];
  if (items.length === 0) return null;

  const artistVerified = items.find((item) => {
    const names = (item.artists || []).map((a) => a.name || '').filter(Boolean);
    if (!artistMatchesCredit(primaryArtist, names)) return false;
    return metadataTitlesMatch(cleanTitle, item.trackTitle || '');
  });
  return artistVerified?.id ?? null;
}

async function lookupItunesGenres(cleanTitle: string, primaryArtist: string): Promise<string[]> {
  if (!cleanTitle || !primaryArtist) return [];
  const term = `${cleanTitle} ${primaryArtist}`.slice(0, 80);
  const trackData = await fetchJsonSafe<{
    results?: { primaryGenreName?: string; trackName?: string; artistName?: string }[];
  }>(
    `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&limit=10`,
    2200
  );
  const verifiedTrack = trackData?.results?.find(
    (result) =>
      metadataTitlesMatch(cleanTitle, result.trackName || '') &&
      artistMatchesCredit(primaryArtist, result.artistName ? [result.artistName] : [])
  );
  const gTrack = String(verifiedTrack?.primaryGenreName || '').trim();
  const genres: string[] = [];
  if (gTrack && !GENERIC_GENRES.has(gTrack.toLowerCase())) {
    genres.push(gTrack);
  }

  // When track genre is missing or only marks Soundtrack/Film/Pop, also fetch artist's primary musical genre
  const needsArtistGenre =
    genres.length === 0 ||
    /^(soundtrack|film|bollywood|indian\s*pop|pop|original\s*score)$/i.test(genres[0]);
  if (needsArtistGenre && primaryArtist.length >= 2) {
    const artistData = await fetchJsonSafe<{
      results?: { primaryGenreName?: string; artistName?: string }[];
    }>(
      `https://itunes.apple.com/search?term=${encodeURIComponent(primaryArtist)}&entity=musicArtist&limit=1`,
      2200
    );
    const verifiedArtist = artistData?.results?.find((artist) =>
      artistMatchesCredit(primaryArtist, artist.artistName ? [artist.artistName] : [])
    );
    const gArtist = String(verifiedArtist?.primaryGenreName || '').trim();
    if (gArtist && !GENERIC_GENRES.has(gArtist.toLowerCase()) && !genres.includes(gArtist)) {
      genres.push(gArtist);
    }
  }
  return genres;
}

function getCacheKey(track: Track): string {
  const t = normalizeMatchToken(cleanTitleForLookup(track.title));
  const a = normalizeMatchToken(primaryArtistForLookup(track.artist));
  return `${t}::${a}`;
}

export function applyEnrichedFeatures(track: Track, patch: Partial<Track> | null): Track {
  if (!patch) return track;
  const mergedGenres = Array.from(
    new Set([...(track.genres ?? []), ...(patch.genres ?? [])].filter(Boolean))
  );
  const mergedMoods = Array.from(
    new Set([...(track.moodTags ?? []), ...(patch.moodTags ?? [])].filter(Boolean))
  );

  return {
    ...track,
    genres: mergedGenres,
    genre:
      GENERIC_GENRES.has((track.genre || '').trim().toLowerCase()) && mergedGenres[0]
        ? mergedGenres[0]
        : track.genre,
    moodTags: mergedMoods,
    energy: track.energy ?? patch.energy,
    tempo: track.tempo ?? patch.tempo,
    danceability: track.danceability ?? patch.danceability,
    acousticness: track.acousticness ?? patch.acousticness,
    instrumentalness: track.instrumentalness ?? patch.instrumentalness,
    valence: track.valence ?? patch.valence,
    speechiness: track.speechiness ?? patch.speechiness,
  };
}

/**
 * Enriches a list of tracks with real Spotify-grade audio features from ReccoBeats
 * (matched strictly by verified title + artist credit) and official Apple iTunes genres.
 * Never fabricates audio features; missing fields remain undefined.
 */
export async function enrichTracksWithAudioFeatures(
  tracks: readonly Track[],
  maxLookups = 14,
  signal?: AbortSignal
): Promise<Track[]> {
  if (tracks.length === 0 || signal?.aborted) return [...tracks];

  const needResolution: { track: Track; key: string; cleanTitle: string; primaryArtist: string }[] = [];
  const resultsByKey = new Map<string, Partial<Track> | null>();

  for (const t of tracks) {
    const hasCoreAudio =
      typeof t.energy === 'number' &&
      typeof t.tempo === 'number' &&
      typeof t.valence === 'number';
    if (hasCoreAudio) continue;

    const key = getCacheKey(t);
    if (!key || key === '::') continue;

    const cached = trackFeatureCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      resultsByKey.set(key, cached.features);
      continue;
    }

    if (
      needResolution.length < maxLookups &&
      !needResolution.some((entry) => entry.key === key)
    ) {
      const cleanTitle = cleanTitleForLookup(t.title) || t.title.trim();
      const primaryArtist = primaryArtistForLookup(t.artist);
      needResolution.push({ track: t, key, cleanTitle, primaryArtist });
    }
  }

  if (needResolution.length > 0 && !signal?.aborted) {
    const idHits = await Promise.all(
      needResolution.map(async (entry) => {
        const existingInFlight = inFlightLookups.get(entry.key);
        if (existingInFlight) {
          const cachedVal = await existingInFlight;
          resultsByKey.set(entry.key, cachedVal);
          return null;
        }
        const existingGenres = [...(entry.track.genres ?? []), entry.track.genre || '']
          .map((g) => g.trim().toLowerCase())
          .filter((g) => Boolean(g) && !GENERIC_GENRES.has(g));
        const needGenre =
          existingGenres.length === 0 ||
          existingGenres.every((g) => /^(soundtrack|film|bollywood|pop)$/.test(g));
        const [reccoId, itunesGenres] = await Promise.all([
          lookupReccoBeatsId(entry.cleanTitle, entry.primaryArtist),
          needGenre ? lookupItunesGenres(entry.cleanTitle, entry.primaryArtist) : Promise.resolve([] as string[]),
        ]);
        return { ...entry, reccoId, itunesGenres };
      })
    );

    const activeLookups = idHits.filter(
      (h): h is NonNullable<typeof h> => Boolean(h)
    );
    const reccoIds = activeLookups.map((h) => h.reccoId).filter((id): id is string => Boolean(id));
    const featuresByReccoId = new Map<string, ReccoAudioFeatures>();

    if (reccoIds.length > 0 && !signal?.aborted) {
      const base = Capacitor.isNativePlatform()
        ? 'https://api.reccobeats.com'
        : '/api/reccobeats';
      const batch = await fetchJsonSafe<{ content?: ReccoAudioFeatures[] }>(
        `${base}/v1/audio-features?ids=${encodeURIComponent(reccoIds.join(','))}`,
        3000
      );
      for (const item of batch?.content || []) {
        if (item?.id) featuresByReccoId.set(item.id, item);
      }
    }

    for (const hit of activeLookups) {
      const feat = hit.reccoId ? featuresByReccoId.get(hit.reccoId) : undefined;
      const patch: Partial<Track> = {};
      if (feat) {
        patch.energy = clampUnit(feat.energy);
        patch.tempo = validBpm(feat.tempo);
        patch.danceability = clampUnit(feat.danceability);
        patch.acousticness = clampUnit(feat.acousticness);
        patch.instrumentalness = clampUnit(feat.instrumentalness);
        patch.valence = clampUnit(feat.valence);
        patch.speechiness = clampUnit(feat.speechiness);
        patch.moodTags = deriveVerifiedMoodTags(patch);
      }
      if (hit.itunesGenres.length > 0) {
        patch.genres = hit.itunesGenres;
      }

      const hasUseful =
        Object.values(patch).some((v) =>
          Array.isArray(v) ? v.length > 0 : v !== undefined
        );
      const val = hasUseful ? patch : null;
      resultsByKey.set(hit.key, val);
      trackFeatureCache.set(hit.key, {
        features: val,
        expiresAt: Date.now() + (val ? FEATURE_CACHE_TTL_MS : NEGATIVE_CACHE_TTL_MS),
      });
    }
  }

  return tracks.map((t) => {
    const key = getCacheKey(t);
    const patch = resultsByKey.get(key) ?? null;
    return applyEnrichedFeatures(t, patch);
  });
}
