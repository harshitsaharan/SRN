import { Track } from '../types/music';
import { generateProceduralCover } from '../utils/artworkEngine';
import { parseLrc } from '../utils/lrcParser';

export interface ArtistMatch {
  id: string;
  name: string;
  imageUrl: string;
}

export interface CatalogSearchResult {
  tracks: Track[];
  totalAvailable: number;
  artists: ArtistMatch[];
  nextPage: number;
  hasMore: boolean;
}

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

function mapSaavnSongToTrack(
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
    imgs[imgs.length - 1]?.url ||
    imgs[imgs.length - 1]?.link ||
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
    audioUrl,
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
  const endpoints = [
    `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(cleanQuery)}&page=${page}&limit=${limit}`,
    `https://saavn.dev/api/search/songs?query=${encodeURIComponent(cleanQuery)}&page=${page}&limit=${limit}`,
  ];
  for (const url of endpoints) {
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 5500);
      const res = await fetch(url, { signal: ctrl.signal });
      clearTimeout(tid);
      if (!res.ok) continue;
      const json = await res.json();
      const list = json?.data?.results || json?.results || [];
      const total = Number(json?.data?.total || list.length || 0);
      if (!Array.isArray(list)) continue;

      const tracks = list
        .map((song: Record<string, unknown>, idx: number) =>
          mapSaavnSongToTrack(song, idx, `${cleanQuery.slice(0, 8)}-p${page}`)
        )
        .filter((t): t is Track => t !== null);
      return { tracks, total };
    } catch {
      // try next mirror
    }
  }
  return { tracks: [], total: 0 };
}

export async function searchMatchingArtists(cleanQuery: string, limit = 4): Promise<ArtistMatch[]> {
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
          imgs[imgs.length - 1]?.url ||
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
  batchPages = 5
): Promise<{ tracks: Track[]; totalAvailable: number; nextPage: number; hasMore: boolean; usedSearchFallback?: boolean }> {
  const pageIndices = Array.from({ length: batchPages }, (_, i) => startPage + i);
  const responses = await Promise.all(
    pageIndices.map(async (p) => {
      try {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 5500);
        const res = await fetch(
          `https://saavn.sumit.co/api/artists/${encodeURIComponent(artistId)}/songs?page=${p}`,
          { signal: ctrl.signal }
        );
        clearTimeout(tid);
        if (!res.ok) return { songs: [], total: 0 };
        const json = await res.json();
        return {
          songs: Array.isArray(json?.data?.songs) ? json.data.songs : [],
          total: Number(json?.data?.total || 0),
        };
      } catch {
        return { songs: [], total: 0 };
      }
    })
  );

  let totalAvailable = 0;
  const seen = new Set<string>();
  const tracks: Track[] = [];
  let nonEmptyPages = 0;

  for (const r of responses) {
    if (r.total > totalAvailable) totalAvailable = r.total;
    if (r.songs.length > 0) nonEmptyPages++;
    for (let idx = 0; idx < r.songs.length; idx++) {
      const t = mapSaavnSongToTrack(r.songs[idx], idx, `art-${artistId}`);
      if (t && !seen.has(t.id)) {
        seen.add(t.id);
        tracks.push(t);
      }
    }
  }

  // Some international/K-Pop/duo artists (e.g. Taylor Swift, BTS, Linkin Park) return 0 from /artists/{id}/songs
  // even though /search/songs has hundreds of their songs. Fall back seamlessly to paginated search + YT!
  if (tracks.length < 8) {
    const searchPage = Math.floor(startPage / batchPages) * 2 + 1;
    const [s1, s2, yt] = await Promise.all([
      fetchSaavnSongsPage(artistName, searchPage, 40),
      fetchSaavnSongsPage(artistName, searchPage + 1, 40),
      searchPage === 1 ? searchLocalYtProxy(artistName, 15) : Promise.resolve([]),
    ]);

    for (const t of [...s1.tracks, ...s2.tracks]) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        tracks.push(t);
      }
    }
    if (tracks.length < 20) {
      for (const t of yt) {
        if (!seen.has(t.id)) {
          seen.add(t.id);
          tracks.push(t);
        }
      }
    }

    const combinedTotal = Math.max(s1.total, s2.total, tracks.length);
    const nextSearchBatch = startPage + batchPages;
    return {
      tracks,
      totalAvailable: combinedTotal,
      nextPage: nextSearchBatch,
      hasMore: s2.tracks.length > 0 && (searchPage + 1) * 40 < combinedTotal,
      usedSearchFallback: true,
    };
  }

  const nextPage = startPage + batchPages;
  const hasMore = nonEmptyPages === batchPages && (totalAvailable === 0 || nextPage * 10 < totalAvailable);
  return { tracks, totalAvailable, nextPage, hasMore };
}

async function searchLocalYtProxy(cleanQuery: string, limit: number): Promise<Track[]> {
  try {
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

async function searchPipedYt(cleanQuery: string, limit: number): Promise<Track[]> {
  const pipedMirrors = [
    'https://pipedapi.kavin.rocks',
    'https://pipedapi.adminforge.de',
    'https://api.piped.yt',
  ];
  for (const mirror of pipedMirrors) {
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 3500);
      const res = await fetch(
        `${mirror}/search?q=${encodeURIComponent(cleanQuery)}&filter=music_songs`,
        { signal: ctrl.signal }
      );
      clearTimeout(tid);
      if (!res.ok) continue;
      const data = await res.json();
      const items = Array.isArray(data?.items) ? data.items : [];
      const mapped: Track[] = items
        .filter((item: Record<string, unknown>) => item?.url && item?.title)
        .slice(0, limit)
        .map((item: Record<string, unknown>, idx: number): Track => {
          const vidMatch = String(item.url).match(/[?&]v=([a-zA-Z0-9_-]{11})/);
          const ytVideoId = vidMatch ? vidMatch[1] : undefined;
          const dur = Number(item.duration) > 45 ? Number(item.duration) : 225;
          const title = String(item.title);
          const artist = String(item.uploaderName || 'YouTube Music');
          const rawLrc = buildFallbackLrc(title, artist, dur);

          return {
            id: `yt-${ytVideoId || idx}-${cleanQuery.slice(0, 8)}`,
            title,
            artist,
            album: 'YouTube Music',
            genre: 'YouTube Music',
            duration: dur,
            bitrateKbps: 256,
            sampleRate: 48000,
            channels: 2,
            fileSizeBytes: Math.round((256 * 1000 * dur) / 8),
            format: 'YT Music Full Song',
            coverUrl:
              String(item.thumbnail || '') ||
              generateProceduralCover(title, artist, { label: 'YT MUSIC' }),
            audioUrl: '',
            ytVideoId,
            rawLrc,
            lyrics: parseLrc(rawLrc),
            isBuiltIn: false,
            cachedOffline: false,
            addedAt: Date.now(),
            sourceTier: 'ytmusic',
            sourceLabel: 'YouTube Music Full Song',
          };
        });
      if (mapped.length > 0) return mapped;
    } catch {
      // try next mirror
    }
  }
  return [];
}

/**
 * Fetches 2 paginated batches (up to 80 full-length 320kbps tracks per call) + matching Artists.
 * Supports Load More pagination across thousands of an artist's songs.
 */
export async function searchOnlineCatalogPage(
  rawQuery: string,
  startPage = 1
): Promise<CatalogSearchResult> {
  const cleanQuery = rawQuery.trim() || 'Arijit Singh Hits';

  const [p1, p2, artists, ytFallback] = await Promise.all([
    fetchSaavnSongsPage(cleanQuery, startPage, 40),
    fetchSaavnSongsPage(cleanQuery, startPage + 1, 40),
    startPage === 1 ? searchMatchingArtists(cleanQuery, 4) : Promise.resolve([]),
    startPage === 1 ? searchLocalYtProxy(cleanQuery, 15) : Promise.resolve([]),
  ]);

  const seen = new Set<string>();
  const tracks: Track[] = [];
  for (const t of [...p1.tracks, ...p2.tracks]) {
    if (!seen.has(t.id)) {
      seen.add(t.id);
      tracks.push(t);
    }
  }

  // Append YouTube Music full-length tracks whenever JioSaavn yields fewer than 25 songs
  if (tracks.length < 25) {
    const ytList = ytFallback.length > 0 ? ytFallback : await searchPipedYt(cleanQuery, 15);
    for (const t of ytList) {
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
    const fallbackYt = await searchLocalYtProxy(queries[0] || seedTrack.title, limit);
    pool = [...pool, ...fallbackYt];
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
