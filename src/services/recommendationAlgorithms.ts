import type { PlaybackEvent, Track } from '../types/music';

type RandomSource = () => number;

export interface BuildSpotifyShuffleQueueOptions {
  currentTrack?: Track;
  tracks: Track[];
  recentHistory?: string[];
  events?: PlaybackEvent[];
  onlineRecommendations?: Track[];
  limit?: number;
  random?: RandomSource;
  now?: number;
  historyTracks?: Track[];
}

const normalize = (value?: string) => (value ?? '').trim().toLocaleLowerCase();

const primaryArtistName = (artist?: string) =>
  (artist ?? '')
    .split(/[,&|•]|\bfeat\.?\b|\bft\.?\b|\bx\b/i)[0]
    .replace(/\b(official|vevo|topic|music|records|label)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

const primaryArtistKey = (track: Track) =>
  normalize(primaryArtistName(track.artist)) ||
  normalize(track.artistId || track.artist) ||
  `track:${track.id}`;

const artistKey = (track: Track) => primaryArtistKey(track);

const GENERIC_ALBUMS = new Set([
  '',
  'single',
  'unknown',
  'online stream',
  'global music catalog',
  'worldwide',
]);

const albumKey = (track: Track) => {
  const key = normalize(track.albumId || track.album);
  return GENERIC_ALBUMS.has(key) ? '' : key;
};

const trackContentFingerprint = (track: Track): string => {
  const cleanTitle = normalize(track.title)
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(
      /\b(slowed|reverb|lofi|lo fi|remix|unplugged|acoustic|karaoke|instrumental|live|sped up|nightcore|8d|audio|video|official|version|edit)\b/g,
      ''
    )
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  const artist = primaryArtistKey(track);
  return cleanTitle && artist ? `${cleanTitle}::${artist}` : track.id;
};

const LANGUAGE_PATTERNS: Array<{ lang: string; pattern: RegExp }> = [
  { lang: 'punjabi', pattern: /\bpunjabi\b/i },
  { lang: 'haryanvi', pattern: /\bharyanvi\b/i },
  { lang: 'hindi', pattern: /\b(hindi|bollywood)\b/i },
  { lang: 'bhojpuri', pattern: /\bbhojpuri\b/i },
  { lang: 'tamil', pattern: /\btamil\b/i },
  { lang: 'telugu', pattern: /\btelugu\b/i },
  { lang: 'malayalam', pattern: /\bmalayalam\b/i },
  { lang: 'kannada', pattern: /\bkannada\b/i },
  { lang: 'marathi', pattern: /\bmarathi\b/i },
  { lang: 'gujarati', pattern: /\bgujarati\b/i },
  { lang: 'bengali', pattern: /\bbengali\b/i },
  { lang: 'rajasthani', pattern: /\brajasthani\b/i },
  { lang: 'urdu', pattern: /\burdu\b/i },
  { lang: 'korean', pattern: /\b(korean|k-?pop)\b/i },
  { lang: 'spanish', pattern: /\b(spanish|latin|reggaeton)\b/i },
  { lang: 'japanese', pattern: /\b(japanese|anime|j-?pop)\b/i },
  { lang: 'arabic', pattern: /\barabic\b/i },
  { lang: 'english', pattern: /\benglish\b/i },
];

function inferLanguageFromString(text: string): string {
  if (!text) return '';
  if (/[\u0A00-\u0A7F]/.test(text)) return 'punjabi';
  if (/[\u0900-\u097F]/.test(text)) return 'hindi';
  if (/[\u0B80-\u0BFF]/.test(text)) return 'tamil';
  if (/[\u0C00-\u0C7F]/.test(text)) return 'telugu';
  if (/[\u0C80-\u0CFF]/.test(text)) return 'kannada';
  if (/[\u0D00-\u0D7F]/.test(text)) return 'malayalam';
  if (/[\u0980-\u09FF]/.test(text)) return 'bengali';
  if (/[\uAC00-\uD7AF]/.test(text)) return 'korean';

  const lower = text.toLowerCase();
  for (const entry of LANGUAGE_PATTERNS) {
    if (entry.pattern.test(lower)) return entry.lang;
  }
  return '';
}

function normalizedLanguage(track: Track): string {
  const raw = normalize(track.language);
  if (raw && raw !== 'unknown' && raw !== 'instrumental') {
    return raw === 'kpop' ? 'korean' : raw;
  }
  const tokens = [
    ...(track.genres ?? []),
    track.genre ?? '',
    track.album ?? '',
    track.title ?? '',
    track.artist ?? '',
  ]
    .map(normalize)
    .filter(Boolean);

  for (const token of tokens) {
    const inferred = inferLanguageFromString(token);
    if (inferred) return inferred === 'k-pop' ? 'korean' : inferred;
  }
  return '';
}

function inferMoodsFromTrack(track: Track): Set<string> {
  const moods = new Set<string>();
  for (const m of track.moodTags ?? []) {
    const clean = normalize(m);
    if (clean) moods.add(clean);
  }
  const haystack = `${track.title} ${track.album} ${track.genre} ${(track.genres ?? []).join(' ')}`.toLowerCase();
  if (/\b(sad|heartbreak|bewafa|dard|broken|cry|pain|tanhai|judai|alone)\b/.test(haystack)) {
    moods.add('sad');
  }
  if (/\b(love|romantic|ishq|pyaar|pyar|dil|mohabbat|romance)\b/.test(haystack)) {
    moods.add('romantic');
  }
  if (/\b(hip[\s-]?hop|rap|gangsta|drill|trap|badmosh|mafia|jatt|gang)\b/.test(haystack)) {
    moods.add('hip hop');
  }
  if (/\b(party|dance|club|dj|bhangra|nach|disco|groove|banger)\b/.test(haystack)) {
    moods.add('party');
  }
  if (/\b(lo-?fi|lofi|chill|acoustic|unplugged|slowed|reverb|ambient)\b/.test(haystack)) {
    moods.add('chill');
  }
  if (/\b(workout|gym|pump|beast|power|cardio)\b/.test(haystack)) {
    moods.add('workout');
  }
  if (/\b(bhajan|aarti|chalisa|kirtan|sufi|gurbani|shabad|devotional|bhakti)\b/.test(haystack)) {
    moods.add('devotional');
  }

  if (typeof track.energy === 'number' && Number.isFinite(track.energy)) {
    if (track.energy >= 0.72) moods.add('party');
    else if (track.energy <= 0.32) moods.add('chill');
  }
  if (typeof track.tempo === 'number' && Number.isFinite(track.tempo)) {
    if (track.tempo >= 122) moods.add('party');
    else if (track.tempo <= 82) moods.add('chill');
  }

  return moods;
}

function shuffle<T>(values: T[], random: RandomSource): T[] {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function smartShuffle(
  tracks: Track[],
  recentHistory: string[] = [],
  random: RandomSource = Math.random,
  previousTrack?: Track
): Track[] {
  if (tracks.length < 2) return [...tracks];

  const uniqueTracks: Track[] = [];
  const seenIds = new Set<string>();
  const seenFingerprints = new Set<string>();
  for (const track of tracks) {
    const fp = trackContentFingerprint(track);
    if (seenIds.has(track.id) || seenFingerprints.has(fp)) continue;
    seenIds.add(track.id);
    seenFingerprints.add(fp);
    uniqueTracks.push(track);
  }
  if (uniqueTracks.length < 2) return uniqueTracks;

  const artistGroups = new Map<string, Track[]>();
  for (const track of shuffle(uniqueTracks, random)) {
    const key = artistKey(track) || track.id;
    const group = artistGroups.get(key) ?? [];
    group.push(track);
    artistGroups.set(key, group);
  }

  const jitter = 0.35;
  const targetPositions = new Map<string, number[]>();
  for (const [artist, group] of artistGroups) {
    const positions = group.map(
      (_, index) =>
        ((index + 0.5) / group.length) * uniqueTracks.length +
        (random() * 2 - 1) * jitter
    );
    targetPositions.set(artist, positions);
  }

  const recentSet = new Set(recentHistory);
  const recentFingerprints = new Set(
    uniqueTracks
      .filter((t) => recentSet.has(t.id))
      .map((t) => trackContentFingerprint(t))
  );

  const remaining = new Map<string, Track[]>(
    [...artistGroups].map(([artist, group]) => [artist, shuffle(group, random)])
  );
  const artistCounts = new Map(
    [...artistGroups].map(([artist, group]) => [artist, group.length])
  );
  const output: Track[] = [];

  while (output.length < uniqueTracks.length) {
    const previous =
      output[output.length - 1] ?? (output.length === 0 ? previousTrack : undefined);
    const position = output.length;
    let bestArtist = '';
    let bestScore = Number.POSITIVE_INFINITY;
    const availableGroups = [...remaining.entries()].filter(
      ([, group]) => group.length > 0
    );
    const previousArtist = previous ? artistKey(previous) : '';
    const previousAlbum = previous ? albumKey(previous) : '';
    const previousLang = previous ? normalizedLanguage(previous) : '';
    const otherArtistAvailable = availableGroups.some(
      ([artist]) => artist !== previousArtist
    );
    const artistCandidates = otherArtistAvailable
      ? availableGroups.filter(([artist]) => artist !== previousArtist)
      : availableGroups;
    const otherAlbumAvailable =
      Boolean(previousAlbum) &&
      artistCandidates.some(([, group]) => albumKey(group[0]) !== previousAlbum);

    for (const [artist, group] of artistCandidates) {
      const candidate = group[0];
      const candidateAlbum = albumKey(candidate);
      const candidateLang = normalizedLanguage(candidate);
      const candidateFp = trackContentFingerprint(candidate);
      const targets = targetPositions.get(artist) ?? [];
      const targetIndex = (artistCounts.get(artist) ?? group.length) - group.length;
      const target = targets[targetIndex] ?? position;

      const artistPenalty =
        previousArtist && previousArtist === artist ? 1_000 : 0;
      const albumPenalty =
        otherAlbumAvailable &&
        previousAlbum &&
        candidateAlbum &&
        previousAlbum === candidateAlbum
          ? 1_000
          : 0;
      const langClashPenalty =
        previousLang && candidateLang && previousLang !== candidateLang
          ? uniqueTracks.length * 0.75
          : 0;
      const isRecent = recentSet.has(candidate.id) || recentFingerprints.has(candidateFp);
      const recentPenalty = isRecent ? uniqueTracks.length * 1.25 : 0;

      const score =
        Math.abs(position - target) +
        artistPenalty +
        albumPenalty +
        langClashPenalty +
        recentPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestArtist = artist;
      }
    }

    if (!bestArtist) break;
    const group = remaining.get(bestArtist)!;
    output.push(group.shift()!);
  }

  return output;
}

function stringSet(track: Track, field: 'genres' | 'moodTags'): Set<string> {
  if (field === 'moodTags') {
    return inferMoodsFromTrack(track);
  }
  const values = track.genres ?? (track.genre ? [track.genre] : []);
  const genericGenres = new Set([
    'online stream',
    'worldwide',
    'global stream',
    'album',
    'unknown',
  ]);
  return new Set(
    values
      .map(normalize)
      .filter((value) => Boolean(value) && !genericGenres.has(value))
  );
}

function overlap(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 || right.size === 0) return 0;
  let matches = 0;
  for (const value of left) if (right.has(value)) matches++;
  return matches / Math.max(left.size, right.size);
}

function contentSimilarity(seed: Track, candidate: Track): number {
  const genreScore = overlap(
    stringSet(seed, 'genres'),
    stringSet(candidate, 'genres')
  );
  const moodScore = overlap(
    stringSet(seed, 'moodTags'),
    stringSet(candidate, 'moodTags')
  );
  const sameArtist =
    artistKey(seed) && artistKey(seed) === artistKey(candidate) ? 1 : 0;
  const seedLang = normalizedLanguage(seed);
  const candLang = normalizedLanguage(candidate);

  const languageAdjustment =
    seedLang && candLang
      ? seedLang === candLang
        ? 0.28
        : sameArtist
          ? -0.05
          : -0.55
      : 0;

  const yearScore =
    seed.releaseYear && candidate.releaseYear
      ? Math.max(0, 1 - Math.abs(seed.releaseYear - candidate.releaseYear) / 30)
      : 0;
  const energyScore =
    typeof seed.energy === 'number' && typeof candidate.energy === 'number'
      ? Math.max(0, 1 - Math.abs(seed.energy - candidate.energy))
      : 0;
  const tempoScore =
    typeof seed.tempo === 'number' && typeof candidate.tempo === 'number'
      ? Math.max(0, 1 - Math.abs(seed.tempo - candidate.tempo) / 120)
      : 0;

  const baseScore =
    genreScore * 0.35 +
    moodScore * 0.25 +
    sameArtist * 0.2 +
    yearScore * 0.1 +
    energyScore * 0.05 +
    tempoScore * 0.05 +
    languageAdjustment;

  return Math.max(0, Math.min(1, baseScore));
}

export function recommendCandidates(
  seed: Track,
  candidates: Track[],
  events: PlaybackEvent[],
  excludeTrackIds: string[] = [],
  limit = 15,
  now = Date.now(),
  historyTracks: Track[] = candidates
): Track[] {
  if (limit <= 0) return [];
  const excludedIds = new Set([seed.id, ...excludeTrackIds]);
  const excludedFingerprints = new Set<string>([trackContentFingerprint(seed)]);
  const historyById = new Map(historyTracks.map((track) => [track.id, track]));
  const seedLang = normalizedLanguage(seed);
  const seedArtist = artistKey(seed);

  for (const id of excludeTrackIds) {
    const histTrack = historyById.get(id);
    if (histTrack) excludedFingerprints.add(trackContentFingerprint(histTrack));
  }

  const recentSkips = new Set(
    events
      .filter(
        (event) =>
          event.event_type === 'skip_early' && event.created_at >= now - 7 * 86400000
      )
      .map((event) => event.track_id)
  );

  const seenIds = new Set<string>();
  const seenFingerprints = new Set<string>();
  const filtered: Track[] = [];
  const languageFallback: Track[] = [];

  for (const track of candidates) {
    if (
      excludedIds.has(track.id) ||
      recentSkips.has(track.id) ||
      seenIds.has(track.id)
    ) {
      continue;
    }
    const fingerprint = trackContentFingerprint(track);
    if (
      excludedFingerprints.has(fingerprint) ||
      seenFingerprints.has(fingerprint)
    ) {
      continue;
    }
    seenIds.add(track.id);
    seenFingerprints.add(fingerprint);

    const candLang = normalizedLanguage(track);
    if (
      seedLang &&
      candLang &&
      candLang !== seedLang &&
      artistKey(track) !== seedArtist
    ) {
      languageFallback.push(track);
      continue;
    }
    filtered.push(track);
  }

  const pool =
    filtered.length >= Math.min(limit, 4)
      ? filtered
      : [...filtered, ...languageFallback].slice(0, Math.max(limit * 2, 12));
  if (pool.length === 0) return [];

  const chronologicalEvents = [...events].sort(
    (a, b) => a.created_at - b.created_at
  );
  const likedTracks = new Set<string>();
  const completedTracks = new Set<string>();
  const localPlayCounts = new Map<string, number>();

  for (const event of chronologicalEvents) {
    const eventType = String(event.event_type);
    if (eventType === 'like') {
      likedTracks.add(event.track_id);
    } else if (eventType === 'unlike' || eventType === 'dislike') {
      likedTracks.delete(event.track_id);
    } else if (eventType === 'play_completed') {
      completedTracks.add(event.track_id);
    } else if (eventType === 'play_start') {
      localPlayCounts.set(
        event.track_id,
        (localPlayCounts.get(event.track_id) ?? 0) + 1
      );
    }
  }

  const skippedEvents = chronologicalEvents.filter(
    (event) => event.event_type === 'skip_early'
  );
  const playedArtists = new Set(
    chronologicalEvents
      .map((event) => historyById.get(event.track_id))
      .filter((track): track is Track => Boolean(track))
      .map(artistKey)
  );
  const artistAffinity = new Map<string, number>();
  const genreAffinity = new Map<string, number>();
  const artistSkipCounts = new Map<string, number>();
  const genreSkipCounts = new Map<string, number>();

  for (const event of skippedEvents) {
    const historicalTrack = historyById.get(event.track_id);
    if (!historicalTrack) continue;
    const artist = artistKey(historicalTrack);
    if (artist)
      artistSkipCounts.set(artist, (artistSkipCounts.get(artist) ?? 0) + 1);
    for (const genre of stringSet(historicalTrack, 'genres')) {
      genreSkipCounts.set(genre, (genreSkipCounts.get(genre) ?? 0) + 1);
    }
  }

  for (const trackId of likedTracks) {
    const historicalTrack = historyById.get(trackId);
    if (!historicalTrack) continue;
    const artist = artistKey(historicalTrack);
    if (artist)
      artistAffinity.set(artist, Math.max(artistAffinity.get(artist) ?? 0, 1));
    for (const genre of stringSet(historicalTrack, 'genres')) {
      genreAffinity.set(genre, Math.max(genreAffinity.get(genre) ?? 0, 1));
    }
  }

  for (const trackId of completedTracks) {
    const historicalTrack = historyById.get(trackId);
    if (!historicalTrack) continue;
    const artist = artistKey(historicalTrack);
    if (artist)
      artistAffinity.set(artist, Math.max(artistAffinity.get(artist) ?? 0, 0.6));
    for (const genre of stringSet(historicalTrack, 'genres')) {
      genreAffinity.set(genre, Math.max(genreAffinity.get(genre) ?? 0, 0.6));
    }
  }

  const scored = pool.map((track) => {
    const artist = artistKey(track);
    const genres = stringSet(track, 'genres');
    const content = contentSimilarity(seed, track);
    const skipPenalty =
      Math.min(artistSkipCounts.get(artist) ?? 0, 3) * 0.12 +
      [...genres].reduce(
        (total, genre) =>
          total + Math.min(genreSkipCounts.get(genre) ?? 0, 3) * 0.08,
        0
      );
    const behavior = Math.max(
      0,
      Math.min(
        1,
        (likedTracks.has(track.id) ? 0.75 : 0) +
          (completedTracks.has(track.id) ? 0.55 : 0) +
          (artistAffinity.get(artist) ?? 0) * 0.35 +
          [...genres].reduce(
            (total, genre) => total + (genreAffinity.get(genre) ?? 0) * 0.2,
            0
          ) -
          skipPenalty
      )
    );
    const exploration =
      (!playedArtists.has(artist) ? 0.65 : 0) +
      (artist && artist !== artistKey(seed) ? 0.2 : 0) +
      Math.min(
        Math.log1p(
          Math.max(0, track.playCount ?? 0) + (localPlayCounts.get(track.id) ?? 0)
        ) / 12,
        0.15
      );
    const coldStart = chronologicalEvents.length < 5;
    const score = coldStart
      ? content * 0.75 +
        Math.min(Math.log1p(Math.max(0, track.playCount ?? 0)) / 12, 0.25)
      : content * 0.45 +
        behavior * 0.35 +
        Math.min(1, exploration) * 0.2;
    return { track, score, exploration };
  });

  scored.sort((a, b) => b.score - a.score);
  const resultLength = Math.min(limit, pool.length);
  const maxExplorationSlots =
    chronologicalEvents.length < 5 ? 0 : Math.ceil(resultLength * 0.25);
  let usedExplorationSlots = 0;

  const exploratory = [...scored].sort((a, b) => b.exploration - a.exploration);
  const selected: Track[] = [];
  const selectedIds = new Set<string>();
  const artistPickCounts = new Map<string, number>();
  const uniqueArtistCount = new Set(pool.map(artistKey)).size;

  const maxPerArtist =
    uniqueArtistCount >= 5
      ? Math.max(2, Math.ceil(resultLength / 5))
      : uniqueArtistCount >= 3
        ? 2
        : resultLength;

  for (let index = 0; index < resultLength; index++) {
    const isExplorationSlot =
      usedExplorationSlots < maxExplorationSlots &&
      ((index + 1) % 4 === 0 || index === resultLength - 1);
    if (isExplorationSlot) usedExplorationSlots++;

    const primary = isExplorationSlot ? exploratory : scored;
    const secondary = isExplorationSlot ? scored : exploratory;
    const lastTrack = selected[selected.length - 1];
    const lastArtist = lastTrack ? artistKey(lastTrack) : '';

    const pick = (ordered: typeof scored) =>
      ordered.find(
        ({ track }) =>
          !selectedIds.has(track.id) &&
          (!lastArtist || artistKey(track) !== lastArtist) &&
          (artistPickCounts.get(artistKey(track)) ?? 0) < maxPerArtist
      ) ??
      ordered.find(
        ({ track }) =>
          !selectedIds.has(track.id) &&
          (!lastArtist || artistKey(track) !== lastArtist)
      ) ??
      ordered.find(({ track }) => !selectedIds.has(track.id));

    const picked = pick(primary) ?? pick(secondary);
    if (!picked) break;
    selected.push(picked.track);
    selectedIds.add(picked.track.id);
    const pickedArtist = artistKey(picked.track);
    artistPickCounts.set(
      pickedArtist,
      (artistPickCounts.get(pickedArtist) ?? 0) + 1
    );
  }
  return selected;
}

export function buildSpotifyShuffleQueue(
  options: BuildSpotifyShuffleQueueOptions
): Track[] {
  const {
    currentTrack,
    tracks,
    recentHistory = [],
    events = [],
    onlineRecommendations = [],
    limit = 60,
    random = Math.random,
    now = Date.now(),
    historyTracks,
  } = options;

  const combinedHistoryCatalog = historyTracks ?? [...tracks, ...onlineRecommendations];
  const seed =
    currentTrack ??
    tracks.find((t) => recentHistory.includes(t.id)) ??
    tracks[0] ??
    onlineRecommendations[0];

  const baseShuffled = smartShuffle(
    tracks.filter((t) => !currentTrack || t.id !== currentTrack.id),
    recentHistory,
    random,
    currentTrack
  );

  const recs = seed
    ? recommendCandidates(
        seed,
        [...onlineRecommendations, ...baseShuffled],
        events,
        [
          ...(currentTrack ? [currentTrack.id] : []),
          ...recentHistory,
        ],
        Math.max(12, Math.ceil(limit * 0.45)),
        now,
        combinedHistoryCatalog
      )
    : [];

  const merged: Track[] = [];
  const seenIds = new Set<string>(currentTrack ? [currentTrack.id] : []);
  const seenFingerprints = new Set<string>(
    currentTrack ? [trackContentFingerprint(currentTrack)] : []
  );

  const pushUnique = (track: Track | undefined) => {
    if (!track || merged.length >= limit) return;
    if (seenIds.has(track.id)) return;
    const fp = trackContentFingerprint(track);
    if (seenFingerprints.has(fp)) return;

    seenIds.add(track.id);
    seenFingerprints.add(fp);
    merged.push(track);
  };

  let recCursor = 0;
  let baseCursor = 0;
  while (
    merged.length < limit &&
    (recCursor < recs.length || baseCursor < baseShuffled.length)
  ) {
    if (recCursor < recs.length && (merged.length + 1) % 3 === 0) {
      const candidate = recs[recCursor++];
      const prev = merged[merged.length - 1] ?? currentTrack;
      if (prev && artistKey(prev) === artistKey(candidate)) {
        const altIdx = recs.slice(recCursor).findIndex(
          (r) => artistKey(r) !== artistKey(prev)
        );
        if (altIdx !== -1) {
          const [alt] = recs.splice(recCursor + altIdx, 1);
          pushUnique(alt);
          continue;
        }
      }
      pushUnique(candidate);
      continue;
    }

    if (baseCursor < baseShuffled.length) {
      const candidate = baseShuffled[baseCursor++];
      const prev = merged[merged.length - 1] ?? currentTrack;
      if (prev && artistKey(prev) === artistKey(candidate) && baseCursor < baseShuffled.length) {
        const swapIdx = baseShuffled.slice(baseCursor).findIndex(
          (c) => artistKey(c) !== artistKey(prev)
        );
        if (swapIdx !== -1) {
          const nextNonSame = baseShuffled.splice(baseCursor + swapIdx, 1)[0];
          baseShuffled.splice(baseCursor - 1, 0, nextNonSame);
          pushUnique(baseShuffled[baseCursor - 1]);
          continue;
        }
      }
      pushUnique(candidate);
    } else if (recCursor < recs.length) {
      pushUnique(recs[recCursor++]);
    } else {
      break;
    }
  }

  return merged;
}
