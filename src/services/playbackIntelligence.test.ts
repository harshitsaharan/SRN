import { fallbackCoverUrl, hdCoverUrl, wideYoutubeThumb } from './artwork.ts';
import { buildPersonalShelves } from './personalMixes.ts';
import { nextDockCompact } from '../hooks/useScrollDock.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import type { PlaybackEvent, Track } from '../types/music.ts';
import { recommendCandidates, smartShuffle } from './recommendationAlgorithms.ts';
import {
  cleanYoutubeChannelName,
  filterOfficialArtistTracks,
  isCompilationOrJunkVideo,
} from './artistTrackFilter.ts';
import {
  composeSmartQueue,
  dedupeCanonicalTracks,
  isGenericBeatOrCompilation,
} from './queueComposer.ts';
import { compareGenres, inferGenreFamilies, inferGenreFamily } from './genreFamily.ts';
import { extractYtNextContinuation, parseYtMusicSearchResponse, parseYtNextResponse } from './ytNextParser.ts';
import { getStreamHealth, hostLabel, recordStreamAttempt, resetStreamHealth, successRate } from './streamHealth.ts';
import { formatTime, parseLrc } from '../utils/lrcParser.ts';
import { decryptSaavnMediaUrl } from '../utils/saavnCrypto.ts';
import { buildRewind } from './rewindStats.ts';
import { dedupeArtistAliases } from './artistAliases.ts';
import { buildLyricsLookups, cleanPrimaryArtist, cleanSongTitle, pickFromLrcLib } from './lyricsUtils.ts';

function track(
  id: string,
  artist: string,
  overrides: Partial<Track> = {}
): Track {
  return {
    id,
    title: id,
    artist,
    album: `${artist} album`,
    genre: 'pop',
    duration: 180,
    bitrateKbps: 320,
    sampleRate: 44100,
    channels: 2,
    fileSizeBytes: 0,
    format: 'MP3',
    coverUrl: '',
    audioUrl: '',
    lyrics: [],
    isBuiltIn: false,
    cachedOffline: false,
    addedAt: 0,
    ...overrides,
  };
}

function event(
  trackId: string,
  eventType: PlaybackEvent['event_type'],
  createdAt = 1000
): PlaybackEvent {
  return {
    id: `${trackId}-${eventType}-${createdAt}`,
    user_id: 'listener',
    track_id: trackId,
    event_type: eventType,
    created_at: createdAt,
  };
}

test('smart shuffle separates artists and adjacent albums when possible', () => {
  const shuffled = smartShuffle(
    [
      track('a1', 'A', { album: 'album-a' }),
      track('a2', 'A', { album: 'album-a' }),
      track('b1', 'B', { album: 'album-b' }),
      track('b2', 'B', { album: 'album-c' }),
      track('c1', 'C', { album: 'album-d' }),
    ],
    [],
    () => 0.5
  );
  assert.equal(shuffled.length, 5);
  assert.equal(new Set(shuffled.map(({ id }) => id)).size, 5);
  for (let index = 1; index < shuffled.length; index++) {
    assert.notEqual(shuffled[index].artist, shuffled[index - 1].artist);
    assert.notEqual(shuffled[index].album, shuffled[index - 1].album);
  }

  const afterCurrent = smartShuffle(
    [track('next-a', 'A'), track('next-b', 'B')],
    [],
    () => 0.5,
    track('current', 'A')
  );
  assert.notEqual(afterCurrent[0].artist, 'A');
});

test('smart shuffle handles empty, tiny, and single-artist queues', () => {
  assert.deepEqual(smartShuffle([]), []);
  assert.deepEqual(smartShuffle([track('one', 'A')]).map(({ id }) => id), ['one']);
  const tiny = smartShuffle([track('one', 'A'), track('two', 'A')], [], () => 0.5);
  assert.deepEqual(new Set(tiny.map(({ id }) => id)), new Set(['one', 'two']));
  assert.equal(smartShuffle(
    [track('one', 'A'), track('two', 'A'), track('three', 'A')],
    [],
    () => 0.5
  ).length, 3);
});

test('recommendations omit recent early skips and duplicate queue IDs', () => {
  const seed = track('seed', 'A');
  const recommendations = recommendCandidates(
    seed,
    [track('okay', 'B'), track('skip', 'C'), track('okay', 'D')],
    [event('skip', 'skip_early')],
    ['already-queued'],
    10,
    2000
  );
  assert.deepEqual(recommendations.map(({ id }) => id), ['okay']);
});

test('likes influence recommendations and artist streaks are avoided', () => {
  const seed = track('seed', 'A', { genres: ['pop'], moodTags: ['bright'], releaseYear: 2020 });
  const candidates = [
    track('similar', 'B', { genres: ['pop'], moodTags: ['bright'], releaseYear: 2020 }),
    track('liked', 'C', { genres: ['pop'], moodTags: ['bright'], releaseYear: 2020 }),
    track('liked-two', 'C', { genres: ['rock'], moodTags: ['dark'], releaseYear: 1990 }),
    track('other', 'D', { genres: ['jazz'], moodTags: ['calm'], releaseYear: 1970 }),
  ];
  const recommendations = recommendCandidates(
    seed,
    candidates,
    [
      event('liked', 'like'),
      event('liked-two', 'play_completed'),
      event('other', 'like'),
      event('liked', 'play_start'),
      event('similar', 'play_start'),
    ],
    [],
    3,
    2000
  );
  assert.equal(recommendations[0].id, 'liked');
  for (let index = 1; index < recommendations.length; index++) {
    assert.notEqual(recommendations[index].artist, recommendations[index - 1].artist);
  }
});

test('cold start ranks by similarity and global play count', () => {
  const seed = track('seed', 'A', { genres: ['pop'] });
  const recommendations = recommendCandidates(
    seed,
    [
      track('similar-low-count', 'B', { genres: ['pop'], playCount: 0 }),
      track('unrelated-high-count', 'C', { genres: ['jazz'], playCount: 10000 }),
    ],
    [],
    [],
    2,
    2000
  );
  assert.equal(recommendations[0].id, 'similar-low-count');
});

test('artist track filtering excludes reactions, unrelated channels, and long videos', () => {
  const results = filterOfficialArtistTracks(
    [
      track('official', 'XXXTENTACION - Topic'),
      track('official-vevo', 'XXXTENTACIONVEVO'),
      track('feat', 'XXXTENTACION, Joey Bada$$'),
      track('wrong-channel', 'nomadseoul'),
      track('reaction', 'XXXTENTACION', { title: 'Reacting to 17 by XXXTENTACION' }),
      track('review', 'XXXTENTACION', { title: 'XXXTENTACION album review' }),
      track('live', 'XXXTENTACION', { title: 'XXXTENTACION live concert' }),
      track('long', 'XXXTENTACION', { duration: 84 * 60 }),
    ],
    'XXXTENTACION'
  );
  assert.deepEqual(results.map(({ id }) => id), ['official', 'official-vevo', 'feat']);
});

test('recommendations strongly favor matching language and diversify artists', () => {
  const seed = track('punjabi-seed', 'Sidhu Moose Wala', {
    genres: ['Punjabi'],
    language: 'punjabi',
  });
  const candidates = [
    track('hindi-pop', 'Arijit Singh', {
      genres: ['Hindi'],
      language: 'hindi',
      playCount: 9999999,
    }),
    track('punjabi-1', 'Karan Aujla', { genres: ['Punjabi'], language: 'punjabi', playCount: 1000 }),
    track('punjabi-2', 'Shubh', { genres: ['Punjabi'], language: 'punjabi', playCount: 950 }),
    track('punjabi-3', 'AP Dhillon', { genres: ['Punjabi'], language: 'punjabi', playCount: 900 }),
    track('punjabi-4', 'Diljit Dosanjh', { genres: ['Punjabi'], language: 'punjabi', playCount: 850 }),
    track('punjabi-same-1', 'Sidhu Moose Wala, Byg Byrd', {
      genres: ['Punjabi'],
      language: 'punjabi',
      playCount: 5000,
    }),
    track('punjabi-same-2', 'Sidhu Moose Wala', {
      genres: ['Punjabi'],
      language: 'punjabi',
      playCount: 4900,
    }),
    track('punjabi-same-3', 'Sidhu Moose Wala, Bohemia', {
      genres: ['Punjabi'],
      language: 'punjabi',
      playCount: 4800,
    }),
  ];

  const recommendations = recommendCandidates(seed, candidates, [], [], 6, 2000);
  // The Bollywood artist is outside the Punjabi scene, so it is left out while enough Punjabi songs remain.
  assert.ok(recommendations.length >= 5);
  assert.ok(recommendations.every((t) => t.language === 'punjabi'));
  // Primary artist streak (including featured collaborations) must not repeat back-to-back
  for (let i = 1; i < recommendations.length; i++) {
    const prevPrimary = recommendations[i - 1].artist.split(',')[0].trim();
    const currPrimary = recommendations[i].artist.split(',')[0].trim();
    assert.notEqual(currPrimary, prevPrimary);
  }
});

test('compilation filter blocks 20-minute top-10 fan uploads while keeping studio tracks', () => {
  assert.equal(
    isCompilationOrJunkVideo('XXXTENTACION Songs - Top 10', 20 * 60 + 45, 'OneWay Vibes', 'XXXTENTACION'),
    true
  );
  assert.equal(
    isCompilationOrJunkVideo('Top Punjabi Songs 2026 | Diljit Dosanjh, Karan Aujla', 2001, 'Oz studio', 'Punjabi Top 50 Diljit Karan Aujla AP Dhillon 2026'),
    true
  );
  assert.equal(
    isCompilationOrJunkVideo("Don't Cry (8-Bit XXXTENTACION Emulation)", 190, '8-Bit Arcade', 'XXXTENTACION'),
    true
  );
  assert.equal(
    isCompilationOrJunkVideo('Best of XXXTENTACION Playlist', 180, 'Fans Mix', 'XXXTENTACION'),
    true
  );
  assert.equal(
    isCompilationOrJunkVideo('Live My Life', 210, 'Justin Bieber', 'Live My Life'),
    false
  );
  assert.equal(
    isCompilationOrJunkVideo('SAD!', 167, 'XXXTENTACION', 'XXXTENTACION'),
    false
  );
  assert.equal(
    filterOfficialArtistTracks([track('ft', 'Diljit Dosanjh ft. Sia')], 'Sia').length,
    1
  );
  assert.equal(cleanYoutubeChannelName('XXXTENTACION - Topic'), 'XXXTENTACION');
});

test('recommendations expire early-skip penalty after 7 days and respect limit <= 0', () => {
  const now = 10 * 86400000;
  const seed = track('seed', 'A', { genres: ['pop'], language: 'english' });
  const oldSkipTrack = track('old-skip', 'B', { genres: ['pop'], language: 'english' });
  const freshSkipTrack = track('fresh-skip', 'C', { genres: ['pop'], language: 'english' });

  assert.deepEqual(recommendCandidates(seed, [oldSkipTrack], [], [], 0, now), []);

  const recs = recommendCandidates(
    seed,
    [oldSkipTrack, freshSkipTrack],
    [
      event('old-skip', 'skip_early', now - 8 * 86400000),
      event('fresh-skip', 'skip_early', now - 2 * 86400000),
    ],
    [],
    5,
    now
  );
  assert.deepEqual(recs.map((t) => t.id), ['old-skip']);
});

test('smartShuffle preserves all items even with blank albums and respects previousTrack artist', () => {
  const items = [
    track('t1', 'Artist One', { album: '' }),
    track('t2', 'Artist Two', { album: '' }),
    track('t3', 'Artist Three', { album: 'Album X' }),
  ];
  const out = smartShuffle(items, [], () => 0.42, track('prev', 'Artist One'));
  assert.equal(out.length, 3);
  assert.notEqual(out[0].artist, 'Artist One');
  assert.deepEqual(new Set(out.map((t) => t.id)), new Set(['t1', 't2', 't3']));
});

test('artist filter allows explicit user intent queries while blocking unrequested edits', () => {
  assert.equal(
    isCompilationOrJunkVideo('Blinding Lights (Slowed + Reverb)', 210, 'Fan Channel', 'Blinding Lights'),
    true
  );
  assert.equal(
    isCompilationOrJunkVideo('Blinding Lights (Slowed + Reverb)', 210, 'Fan Channel', 'Blinding Lights slowed reverb'),
    false
  );
  assert.equal(
    filterOfficialArtistTracks(
      [
        track('slowed', 'The Weeknd', { title: 'Blinding Lights (Slowed + Reverb)' }),
        track('studio', 'The Weeknd', { title: 'Blinding Lights' }),
      ],
      'The Weeknd'
    ).map((t) => t.id).join(','),
    'studio'
  );
});

test('lrcParser parses multi-timestamp, bilingual pairs, metadata tags, and formats edge times', () => {
  const parsed = parseLrc(
    '[ar:Artist]\n[00:45.10][00:12.30]Hello world || Namaste\n[01:02.500]Line two\n[01:02.505]Translation two'
  );
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].time, 12.3);
  assert.equal(parsed[0].text, 'Hello world');
  assert.equal(parsed[0].translation, 'Namaste');
  assert.equal(parsed[1].time, 45.1);
  assert.equal(parsed[2].text, 'Line two');
  assert.equal(parsed[2].translation, 'Translation two');

  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(-5), '0:00');
  assert.equal(formatTime(Number.NaN), '0:00');
  assert.equal(formatTime(125.9), '2:05');
});

test('saavnCrypto handles invalid/empty inputs gracefully without throwing', () => {
  assert.equal(decryptSaavnMediaUrl(''), '');
  assert.equal(decryptSaavnMediaUrl('not-valid-base64!!'), '');
  assert.equal(decryptSaavnMediaUrl('AAAA'), '');
});

test('queueComposer blocks Face 2 Face lo-fi/beat spam flood and selects authentic peer songs', () => {
  const seed = track('juice-face2face', 'Juice WRLD', {
    title: 'Face 2 Face',
    genres: ['Hip-Hop/Rap'],
    language: 'english',
    moodTags: ['sad', 'hiphop'],
    releaseYear: 2022,
    energy: 0.62,
  });

  const spamPool = [
    track('spam-1', 'Lo Fi Hip Hop', { title: 'Melodic Autumn Lofi Beat', genres: ['Hip-Hop/Rap'], language: 'english' }),
    track('spam-2', 'Beats De Rap', { title: 'Melancholy Rap Beat Instrumental', genres: ['Hip-Hop/Rap'], language: 'english' }),
    track('spam-3', 'Lo Fi Hip Hop', { title: 'Melodic Night Chillhop', genres: ['Hip-Hop/Rap'], language: 'english' }),
    track('spam-4', 'Beats De Rap', { title: 'Beats De Rap Sad Type Beat', genres: ['Hip-Hop/Rap'], language: 'english' }),
    track('spam-5', 'Coffe Lofi', { title: 'Mellow Study Beats 1 Hour Mix', genres: ['Hip-Hop/Rap'], language: 'english' }),
    track('spam-6', 'Lo-Fi Japan', { title: 'Melo Rain Sleep Beats', genres: ['Hip-Hop/Rap'], language: 'english' }),
    track('spam-7', 'Lo-Fi Japan', { title: 'Melo Rain Sleep Beats Pt 2', genres: ['Hip-Hop/Rap'], language: 'english' }),
  ];

  const authenticPeers = [
    track('juice-2', 'Juice WRLD', { title: 'Lucid Dreams', genres: ['Hip-Hop/Rap'], language: 'english', moodTags: ['sad', 'hiphop'], releaseYear: 2018, playCount: 900000 }),
    track('x-1', 'XXXTENTACION', { title: 'Jocelyn Flores', genres: ['Hip-Hop/Rap'], language: 'english', moodTags: ['sad', 'hiphop'], releaseYear: 2017, playCount: 850000 }),
    track('peep-1', 'Lil Peep', { title: 'Save That Shit', genres: ['Hip-Hop/Rap'], language: 'english', moodTags: ['sad', 'hiphop'], releaseYear: 2017, playCount: 700000 }),
    track('laroi-1', 'The Kid LAROI', { title: 'WITHOUT YOU', genres: ['Hip-Hop/Rap'], language: 'english', moodTags: ['sad', 'pop'], releaseYear: 2020, playCount: 650000 }),
    track('trippie-1', 'Trippie Redd', { title: 'Taking A Walk', genres: ['Hip-Hop/Rap'], language: 'english', moodTags: ['hiphop'], releaseYear: 2018, playCount: 550000 }),
    track('polog-1', 'Polo G', { title: 'RAPSTAR', genres: ['Hip-Hop/Rap'], language: 'english', moodTags: ['hiphop'], releaseYear: 2021, playCount: 600000 }),
  ];

  const queue = recommendCandidates(seed, [...spamPool, ...authenticPeers], [], [], 6, 5000, [], [], seed);
  assert.equal(queue.length, 6);
  for (const item of queue) {
    assert.ok(!item.id.startsWith('spam-'), `Expected spam track ${item.id} to be blocked`);
  }
  // Stage 1 immediately after seed should not repeat Juice WRLD on slot 0 since previousTrack === seed
  assert.notEqual(queue[0].artist, 'Juice WRLD');
  for (let i = 1; i < queue.length; i++) {
    assert.notEqual(queue[i].artist, queue[i - 1].artist);
  }
});

test('generic beat filter permits lo-fi candidates when seed itself is lo-fi/instrumental', () => {
  const lofiSeed = track('lofi-seed', 'ChilledCow', {
    title: 'Midnight Study Beats (Lo-Fi)',
    genres: ['Lo-Fi'],
    language: 'instrumental',
  });
  const lofiCandidate = track('lofi-cand', 'Lofi Girl', {
    title: 'Rainy Cafe Lofi Beat',
    genres: ['Lo-Fi'],
  });
  const compilationCandidate = track('comp-cand', 'Mixes', {
    title: 'Best of Lofi 1 Hour Compilation',
    duration: 3600,
    genres: ['Lo-Fi'],
  });

  assert.equal(isGenericBeatOrCompilation(lofiCandidate, lofiSeed), false);
  assert.equal(isGenericBeatOrCompilation(compilationCandidate, lofiSeed), true);

  const vocalSeed = track('vocal-seed', 'Lil Peep', {
    title: 'falling 4 me',
    genres: ['Alternative Hip-Hop'],
    language: 'english',
  });
  assert.equal(isGenericBeatOrCompilation(lofiCandidate, vocalSeed), true);
});

test('dedupeCanonicalTracks collapses official/lyric variants, ytVideoId dupes, and same-channel stem spam', () => {
  const seed = track('seed', 'Lil Peep', { title: 'falling 4 me' });
  const list = [
    track('s1', 'Juice WRLD', { title: 'All Girls Are The Same (Official Audio)', ytVideoId: 'vid-1' }),
    track('s2', 'Juice WRLD', { title: 'Juice WRLD - All Girls Are The Same [Lyrics]', ytVideoId: 'vid-2' }),
    track('s3', 'Juice WRLD', { title: 'All Girls Are The Same (Remastered 2023)', ytVideoId: 'vid-1' }),
    track('m1', 'Lo Fi Hip Hop', { title: 'Melo 1' }),
    track('m2', 'Lo Fi Hip Hop', { title: 'Melo 2' }),
    track('f1', 'Lil Peep', { title: 'Falling 4 Me (Remix)' }),
  ];

  const deduped = dedupeCanonicalTracks(list, { seedTrack: seed, suppressChannelStemSpam: true });
  assert.deepEqual(deduped.map((t) => t.id), ['s1', 'm1']);
});

test('queueComposer enforces per-channel and per-artist caps across VEVO/Topic aliases and prevents energy clash', () => {
  const seed = track('peep-seed', 'Lil Peep', {
    title: 'falling 4 me',
    genres: ['Hip-Hop/Rap'],
    moodTags: ['sad', 'chill'],
    language: 'english',
    energy: 0.35,
  });

  const candidates = [
    { track: track('x-vevo-1', 'XXXTENTACIONVEVO', { title: 'changes', genres: ['Hip-Hop/Rap'], moodTags: ['sad'], language: 'english', energy: 0.32 }), contentScore: 0.9, behaviorScore: 0.5, explorationScore: 0.3 },
    { track: track('x-topic-2', 'XXXTENTACION - Topic', { title: 'SAD!', genres: ['Hip-Hop/Rap'], moodTags: ['sad'], language: 'english', energy: 0.4 }), contentScore: 0.88, behaviorScore: 0.5, explorationScore: 0.3 },
    { track: track('x-official-3', 'XXXTENTACION', { title: 'Moonlight', genres: ['Hip-Hop/Rap'], moodTags: ['sad'], language: 'english', energy: 0.42 }), contentScore: 0.87, behaviorScore: 0.5, explorationScore: 0.3 },
    { track: track('tracy-1', 'Lil Tracy', { title: 'Heart', genres: ['Hip-Hop/Rap'], moodTags: ['sad'], language: 'english', energy: 0.38 }), contentScore: 0.82, behaviorScore: 0.5, explorationScore: 0.4 },
    { track: track('clash-workout', 'GymBro', { title: 'Hardstyle Beast Mode Workout', genres: ['Workout'], moodTags: ['workout'], language: 'english', energy: 0.98 }), contentScore: 0.95, behaviorScore: 0.4, explorationScore: 0.5 },
    { track: track('affinity-pop', 'Post Malone', { title: 'I Fall Apart', genres: ['Pop', 'Hip-Hop/Rap'], moodTags: ['sad'], language: 'english', energy: 0.45 }), contentScore: 0.65, behaviorScore: 0.98, explorationScore: 0.7 },
    { track: track('mello-1', 'Marshmello', { title: 'Spotlight', genres: ['Electronic', 'Hip-Hop/Rap'], moodTags: ['chill'], language: 'english', energy: 0.5 }), contentScore: 0.75, behaviorScore: 0.85, explorationScore: 0.8 },
    { track: track('peep-own-1', 'Lil Peep', { title: 'Star Shopping', genres: ['Hip-Hop/Rap'], moodTags: ['sad'], language: 'english', energy: 0.3 }), contentScore: 0.96, behaviorScore: 0.7, explorationScore: 0.2 },
    { track: track('peep-own-2', 'Lil Peep', { title: 'Awful Things', genres: ['Hip-Hop/Rap'], moodTags: ['sad'], language: 'english', energy: 0.5 }), contentScore: 0.94, behaviorScore: 0.6, explorationScore: 0.2 },
  ];

  const composed = composeSmartQueue({
    seedTrack: seed,
    previousTrack: seed,
    candidates,
    limit: 8,
  });

  assert.equal(composed.length, 8);
  // High-energy workout clash is pushed past non-clashing peer tracks into the tail (or filtered down)
  assert.notEqual(composed[0].id, 'clash-workout');
  assert.ok(!composed.slice(0, 6).some((t) => t.id === 'clash-workout'));
  // Per-artist cap across VEVO / - Topic / clean artist limits XXXTENTACION to <= 2 in first 7 slots
  const xCountFirst7 = composed.slice(0, 7).filter((t) => t.artist.toLowerCase().includes('xxxtentacion')).length;
  assert.ok(xCountFirst7 <= 2);
  // Seed artist capped at <= 2
  const peepCount = composed.filter((t) => t.artist === 'Lil Peep').length;
  assert.ok(peepCount <= 2);
  // Stage 3 includes high behavior/exploration affinity track
  assert.ok(composed.some((t) => t.id === 'affinity-pop'));
});

test('lyricsUtils preserves words like Musical Youth while cleaning ft., Topic, and Official labels', () => {
  assert.equal(cleanPrimaryArtist('Musical Youth'), 'Musical Youth');
  assert.equal(cleanPrimaryArtist('Tropicaliente Music, Guest'), 'Tropicaliente');
  assert.equal(cleanPrimaryArtist('Justin Bieber - Topic'), 'Justin Bieber');
  assert.equal(cleanPrimaryArtist('Arijit Singh Official'), 'Arijit Singh');

  assert.equal(cleanSongTitle('Peaches (ft. Daniel Caesar) [Official Video]'), 'Peaches');
  assert.equal(cleanSongTitle('Kesariya (From "Brahmastra") (feat. Arijit)'), 'Kesariya');

  const picked = pickFromLrcLib(
    [
      {
        artistName: 'Wrong Artist',
        duration: 180,
        plainLyrics: 'Some random plain lyrics line one\nSome random plain lyrics line two',
      },
      {
        artistName: 'Musical Youth',
        duration: 205,
        syncedLyrics: '[00:05.00]Pass the dutchie pon the left hand side\n[00:10.00]Line two of lyrics',
      },
    ],
    204,
    'Musical Youth',
    true
  );
  assert.ok(picked);
  assert.equal(picked?.synced, true);
  assert.equal(picked?.source, 'LRCLIB Synced');
});


const rapPeer = (id: string, artist: string, extra: Partial<Track> = {}) =>
  track(id, artist, { genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'], language: 'english', releaseYear: 2018, ...extra });

test('genre family: own tags and known rap artists are recognised, borrowed or generic tags are not', () => {
  assert.equal(inferGenreFamily({ artist: 'Kanye West', genre: 'Worldwide' }), 'hiphop');
  assert.equal(inferGenreFamily({ artist: 'Ed Sheeran', genre: 'Pop', genres: ['Pop'] }), 'pop');
  assert.equal(inferGenreFamily({ artist: 'Hugel', genre: 'Dance', genres: ['Dance'] }), 'electronic');
  assert.equal(inferGenreFamily({ artist: 'Someone', genre: 'Worldwide', genres: ['English'] }), '');
  assert.deepEqual(inferGenreFamilies({ artist: 'Marshmello', genre: 'Dance', genres: ['Electronic', 'Hip-Hop/Rap'] }), ['electronic', 'hiphop']);
  assert.equal(compareGenres({ artist: 'Kanye West', genre: 'Worldwide' }, { artist: 'Ed Sheeran', genre: 'Pop' }), 'conflict');
  assert.equal(compareGenres({ artist: 'Lil Peep', genre: 'Alternative' }, { artist: 'Trippie Redd', genre: 'Worldwide' }), 'same');
  assert.equal(compareGenres({ artist: 'Kanye West', genre: 'Worldwide' }, { artist: 'Nobody', genre: 'Worldwide' }), 'unknown');
});

test('rap seed with no genre tag never gets pop or dance songs, even with a pop-heavy liked history', () => {
  const seed = track('ok', 'Kanye West, Ye, Don Toliver', { title: 'OK', genre: 'Worldwide', language: 'english', releaseYear: 2025 });
  const rapPool = ['Future', 'Travis Scott', 'Kendrick Lamar', 'Drake', 'Playboi Carti', 'Lil Uzi Vert', 'Metro Boomin', 'Young Thug', 'Don Toliver', 'A$AP Rocky'].map(
    (a, i) => rapPeer(`rap-${i}`, a, { title: `Rap Song ${i}`, radioRank: i, releaseYear: 2020 + (i % 5) })
  );
  const offGenre = [
    track('pop-1', 'Doja Cat', { title: 'Kiss Me More', genre: 'Pop', genres: ['Pop'], language: 'english', radioRank: 0 }),
    track('pop-2', 'Ariana Grande', { title: 'hate that i made you love me', genre: 'Pop', genres: ['Pop'], language: 'english', radioRank: 1 }),
    track('dance-1', 'Hugel', { title: 'Jamaican Love', genre: 'Dance', genres: ['Dance'], language: 'english', radioRank: 2 }),
    track('pop-3', 'Ed Sheeran', { title: 'Shape of You', genre: 'Pop', genres: ['Pop'], language: 'english', radioRank: 3 }),
    track('unknown-1', 'Tame Impala', { title: 'Dracula', genre: 'Worldwide', language: 'english', radioRank: 4 }),
  ];
  // The listener liked and completed the pop songs before, which must not drag them into a rap queue.
  const events = [event('pop-1', 'like'), event('pop-2', 'like'), event('pop-3', 'play_completed'), event('dance-1', 'like'), event('pop-1', 'play_completed'), event('pop-2', 'play_completed')];
  const queue = recommendCandidates(seed, [...offGenre, ...rapPool], events, [], 14, 5000, [], [], seed);
  assert.ok(queue.length >= 8, `expected a full queue, got ${queue.length}`);
  for (const item of queue) {
    assert.ok(item.id.startsWith('rap-'), `${item.title} (${item.genre}) does not belong in a rap queue`);
  }
});

test('songs tagged only with the playing song genre by mistake are not trusted: untagged songs rank after confirmed ones', () => {
  const seed = rapPeer('seed', 'Lil Peep', { title: 'Life is Beautiful', genre: 'Hip-Hop/Rap' });
  const confirmed = ['Trippie Redd', 'Juice WRLD', 'Ski Mask', 'XXXTENTACION', 'Lil Tracy', 'Bones', 'Denzel Curry', 'Lil Uzi Vert'].map(
    (a, i) => rapPeer(`c-${i}`, a, { title: `Confirmed ${i}`, radioRank: 10 + i })
  );
  const untagged = track('u-1', 'Some Singer', { title: 'Unknown Vibe', genre: 'Worldwide', language: 'english', radioRank: 0 });
  const queue = recommendCandidates(seed, [untagged, ...confirmed], [], [], 8, 5000, [], [], seed);
  assert.ok(!queue.some((t) => t.id === 'u-1'), 'untagged song should be left out when enough confirmed songs exist');
});

test('songs suggested in earlier queues rank lower so different songs by one artist get different follow-ups', () => {
  const seedA = rapPeer('seed-a', 'Lil Peep', { title: 'Life is Beautiful' });
  const seedB = rapPeer('seed-b', 'Lil Peep', { title: 'haunt u' });
  const peers = Array.from({ length: 16 }, (_, i) =>
    rapPeer(`peer-${i}`, `Rap Artist ${i}`, { title: `Peer ${i}`, releaseYear: 2018, radioRank: i })
  );
  const first = recommendCandidates(seedA, peers, [], [], 6, 5000, [], [], seedA);
  const counts = new Map(first.map((t) => [t.id, 1]));
  const second = recommendCandidates(seedB, peers, [], [], 6, 5000, [], [], seedB, counts);
  const overlapTop3 = second.slice(0, 3).filter((t) => first.slice(0, 3).some((f) => f.id === t.id)).length;
  assert.equal(overlapTop3, 0, 'the next queue should open with fresh songs');
  assert.equal(second.length, 6);
});

test('a metal seed excludes pop songs and keeps rock and metal', () => {
  const seed = track('metal-seed', 'Metallica', { title: 'Enter Sandman', genre: 'Metal', genres: ['Metal'], language: 'english' });
  const pool = [
    ...['Iron Maiden', 'Megadeth', 'Slayer', 'Pantera', 'Black Sabbath', 'Judas Priest'].map((a, i) => track(`m-${i}`, a, { genre: 'Metal', genres: ['Metal'], language: 'english' })),
    track('r-1', 'Nirvana', { genre: 'Rock', genres: ['Rock'], language: 'english' }),
    track('p-1', 'Dua Lipa', { genre: 'Pop', genres: ['Pop'], language: 'english' }),
    track('p-2', 'Ed Sheeran', { genre: 'Pop', genres: ['Pop'], language: 'english' }),
  ];
  const queue = recommendCandidates(seed, pool, [], [], 8, 5000, [], [], seed);
  assert.ok(!queue.some((t) => t.id.startsWith('p-')));
  assert.ok(queue.length >= 6);
});

test('collab credits do not override real tags, and untagged pop/dance/rock acts are kept out of a rap queue', () => {
  assert.equal(inferGenreFamily({ artist: 'Jung Kook, Latto', genre: 'Pop', genres: ['Pop'] }), 'pop');
  assert.equal(inferGenreFamily({ artist: 'Jason Derulo, Nicki Minaj, Ty Dolla $ign', genre: 'Pop' }), 'pop');
  assert.equal(inferGenreFamily({ artist: 'Lil Peep', genre: 'Alternative', genres: ['Alternative'] }), 'hiphop');

  const seed = track('ok', 'Kanye West, Ye, Don Toliver', { title: 'OK', genre: 'Worldwide', language: 'english' });
  const rap = ['Travis Scott', 'Future', 'Drake', 'Kendrick Lamar'].map((a, i) => rapPeer(`rap-${i}`, a, { radioRank: i }));
  const intruders = [
    track('i-1', 'Tame Impala', { title: 'Dracula', genre: 'Worldwide', language: 'english' }),
    track('i-2', 'Hugel, SOLTO (FR)', { title: 'Jamaican Love', genre: 'Worldwide', language: 'english' }),
    track('i-3', 'Martin Garrix, Aitana', { title: 'Not Giving In', genre: 'Worldwide', language: 'english' }),
    track('i-4', 'Jung Kook, Latto', { title: 'Seven', genre: 'Pop', genres: ['Pop'], language: 'english' }),
    track('i-5', 'Jason Derulo, Nicki Minaj', { title: 'Swalla', genre: 'Pop', genres: ['Pop'], language: 'english' }),
  ];
  const queue = recommendCandidates(seed, [...intruders, ...rap], [], [], 10, 5000, [], [], seed);
  assert.deepEqual(queue.map((t) => t.id).sort(), ['rap-0', 'rap-1', 'rap-2', 'rap-3']);
});

const nextEntry = (videoId: string, title: string, byline: string, length: string) => ({
  playlistPanelVideoRenderer: {
    videoId,
    title: { runs: [{ text: title }] },
    shortBylineText: { runs: [{ text: byline }] },
    lengthText: { simpleText: length },
    thumbnail: { thumbnails: [{ url: '//i.ytimg.com/a.jpg' }, { url: `https://i.ytimg.com/vi/${videoId}/big.jpg` }] },
  },
});

test('YouTube Music radio response is parsed; the playing video, duplicates, junk and odd lengths are skipped', () => {
  const data = {
    contents: {
      twoColumnWatchNextResults: {
        playlist: {
          playlist: {
            contents: [
              nextEntry('SEED', 'Hide', 'Juice WRLD', '3:25'),
              nextEntry('a1', 'Lucid Dreams', 'Juice WRLD - Topic', '3:59'),
              nextEntry('a1', 'Lucid Dreams', 'Juice WRLD - Topic', '3:59'),
              nextEntry('a2', 'Star Shopping', 'Lil Peep', '2:20'),
              nextEntry('a3', 'Rap Mix 1 Hour Jukebox', 'Mix Channel', '3:10'),
              nextEntry('a4', 'Intro', 'Someone', '0:20'),
              nextEntry('a5', 'Podcast Length', 'Someone', '1:02:10'),
              { notASong: true },
            ],
          },
        },
      },
    },
  };
  const items = parseYtNextResponse(data, 'SEED', 10);
  assert.deepEqual(items.map((i) => i.videoId), ['a1', 'a2']);
  assert.equal(items[0].artist, 'Juice WRLD');
  assert.equal(items[0].duration, 239);
  assert.equal(items[0].thumbnail, 'https://i.ytimg.com/vi/a1/big.jpg');
  assert.deepEqual(parseYtNextResponse({}, 'SEED'), []);
  assert.deepEqual(parseYtNextResponse(null, 'SEED'), []);
});

test('radio picks with no genre tag stay and lead; the same untagged song from another source is dropped', () => {
  const seed = rapPeer('seed', 'Juice WRLD', { title: 'Hide' });
  const confirmed = ['Trippie Redd', 'Lil Uzi Vert', 'Ski Mask', 'Bones'].map((a, i) =>
    rapPeer(`c-${i}`, a, { title: `Confirmed ${i}`, radioRank: 20 + i })
  );
  const radioUntagged = track('radio-1', 'Nick Mira', { title: 'Radio Pick', genre: 'Worldwide', language: 'english', radioRank: 0, fromRadio: true });
  const otherUntagged = track('other-1', 'Nobody Known', { title: 'Search Pick', genre: 'Worldwide', language: 'english', radioRank: 1 });
  const queue = recommendCandidates(seed, [otherUntagged, ...confirmed, radioUntagged], [], [], 8, 5000, [], [], seed);
  assert.ok(queue.some((t) => t.id === 'radio-1'), 'radio pick should stay in the queue');
  assert.ok(!queue.some((t) => t.id === 'other-1'), 'untagged non-radio song should be dropped');
  assert.ok(queue.slice(0, 3).some((t) => t.id === 'radio-1'), 'radio pick should rank near the top');
});

test('a radio pick from a clearly different genre is still rejected', () => {
  const seed = rapPeer('seed', 'Juice WRLD', { title: 'Hide' });
  const rap = ['Trippie Redd', 'Lil Uzi Vert', 'Ski Mask'].map((a, i) => rapPeer(`c-${i}`, a, { radioRank: 10 + i }));
  const popRadio = track('radio-pop', 'Ed Sheeran', { title: 'Shape of You', genre: 'Worldwide', language: 'english', radioRank: 0, fromRadio: true });
  const queue = recommendCandidates(seed, [popRadio, ...rap], [], [], 8, 5000, [], [], seed);
  assert.ok(!queue.some((t) => t.id === 'radio-pop'));
});

test('credit lines that mix a pop act and a rapper follow the lead artist when untagged', () => {
  assert.equal(inferGenreFamily({ artist: 'Jung Kook, Latto', genre: 'Worldwide' }), 'pop');
  assert.equal(inferGenreFamily({ artist: 'Benny Blanco, BTS, Snoop Dogg', genre: 'Worldwide' }), 'pop');
  assert.equal(inferGenreFamily({ artist: 'Metro Boomin, Future', genre: 'Worldwide' }), 'hiphop');
  assert.equal(inferGenreFamily({ artist: 'Megan Thee Stallion, Dua Lipa', genre: 'Worldwide' }), 'hiphop');
  assert.equal(inferGenreFamily({ artist: 'Cold Hart & Lil Peep', genre: 'Worldwide' }), 'hiphop');
});

test('dedupe collapses one song listed twice with different bracket text but keeps other versions', () => {
  const a = track('d-a', 'Don Toliver', { title: 'Lose My Mind (from F1 The Movie)', duration: 195 });
  const b = track('d-b', 'Don Toliver', { title: 'Lose My Mind (feat. Doechii)', duration: 198 });
  const c = track('d-c', 'Don Toliver', { title: 'Lose My Mind - Extended', duration: 260 });
  const d = track('d-d', 'Don Toliver', { title: 'Another Song', duration: 200 });
  const out = dedupeCanonicalTracks([a, b, c, d]);
  assert.deepEqual(out.map((t) => t.id), ['d-a', 'd-c', 'd-d']);
});

test('kids and science-class songs tagged as rap never enter a music queue, unless the playing song is one', () => {
  const rapSeed = rapPeer('seed', '2pac', { title: 'All Eyez On Me' });
  const edu = [
    rapPeer('e-1', 'Fundamental Raps', { title: 'MUSCLE SONG' }),
    rapPeer('e-2', 'AsapSCIENCE', { title: 'Mitosis vs Meiosis' }),
    rapPeer('e-3', 'Neural Academy', { title: 'Parts of the Brain Song' }),
    rapPeer('e-4', 'Someone', { title: 'The Periodic Table Song' }),
  ];
  const rap = ['DMX', 'Eminem', 'Ice Cube', 'Snoop Dogg'].map((a, i) => rapPeer(`r-${i}`, a, { radioRank: i }));
  const queue = recommendCandidates(rapSeed, [...edu, ...rap], [], [], 10, 5000, [], [], rapSeed);
  assert.deepEqual(queue.map((t) => t.id).sort(), ['r-0', 'r-1', 'r-2', 'r-3']);

  const eduSeed = rapPeer('edu-seed', 'Kids Learning Tube', { title: 'Uranus' });
  const eduQueue = recommendCandidates(eduSeed, edu, [], [], 10, 5000, [], [], eduSeed);
  assert.ok(eduQueue.length >= 3, 'an educational seed keeps its own kind of songs');

  assert.equal(isGenericBeatOrCompilation(track('x', 'Study Songz', { title: 'Skeletal Bones' }), rapSeed), true);
  assert.equal(isGenericBeatOrCompilation(track('y', 'Kid Cudi', { title: 'Day N Nite' }), rapSeed), false);
  assert.equal(isGenericBeatOrCompilation(track('z', 'MGMT', { title: 'Kids' }), rapSeed), false);
});

test('with a full radio mix, rap-tagged outsiders are left out; with a thin radio they are kept as fill', () => {
  const seed = rapPeer('seed', 'Eazy-E', { title: 'Nutz on Ya Chin', releaseYear: 1993 });
  const radio = ['N.W.A', 'Dr. Dre', 'Ice Cube', 'Snoop Dogg', 'DMX', 'Eminem', '50 Cent', '2Pac', 'MC Ren', 'Warren G'].map((a, i) =>
    track(`rad-${i}`, a, { title: `Radio ${i}`, genre: 'Worldwide', language: 'english', radioRank: i, fromRadio: true })
  );
  const outsiders = [
    rapPeer('out-1', 'Wesley Willis', { title: 'Dave Grohl', radioRank: 30 }),
    rapPeer('out-2', 'Chance the Rapper', { title: 'Blessings', radioRank: 31 }),
  ];
  const ownArtist = rapPeer('own-1', 'Eazy-E', { title: 'Real Muthaphuckkin Gs', radioRank: 32 });
  const full = recommendCandidates(seed, [...outsiders, ownArtist, ...radio], [], [], 20, 5000, [], [], seed).map((t) => t.id);
  assert.ok(!full.includes('out-1') && !full.includes('out-2'), 'outsiders must be dropped when radio is rich');
  // A rich radio is the queue itself (as in Auris): songs that are not in the radio, even the seed artist's own, do not join.
  assert.equal(full.filter((id) => id.startsWith('rad-')).length, 10);

  const thin = recommendCandidates(seed, [...outsiders, ownArtist, ...radio.slice(0, 3)], [], [], 20, 5000, [], [], seed).map((t) => t.id);
  assert.ok(thin.includes('out-2'), 'with a thin radio, genre matches fill the queue');
});

test('an artist skipped early twice in the last 30 minutes is left out; older or single skips are not blocked', () => {
  const now = 10_000_000;
  const seed = rapPeer('seed', 'Travis Scott', { title: 'SICKO MODE' });
  const skipped1 = rapPeer('sk-1', 'Skipped Guy', { title: 'Skipped One' });
  const skipped2 = rapPeer('sk-2', 'Skipped Guy', { title: 'Skipped Two' });
  const fresh = rapPeer('sk-3', 'Skipped Guy', { title: 'Another Skipped Guy Song', radioRank: 1 });
  const others = ['Future', 'Drake', 'Kendrick Lamar', 'Playboi Carti'].map((a, i) => rapPeer(`o-${i}`, a, { radioRank: i }));
  const history = [skipped1, skipped2, seed];

  const recent = [event('sk-1', 'skip_early', now - 5 * 60_000), event('sk-2', 'skip_early', now - 8 * 60_000)];
  const blocked = recommendCandidates(seed, [fresh, ...others], recent, [], 10, now, history, [], seed).map((t) => t.id);
  assert.ok(!blocked.includes('sk-3'), 'artist skipped twice should be left out');
  assert.equal(blocked.length, 4);

  const old = [event('sk-1', 'skip_early', now - 60 * 60_000), event('sk-2', 'skip_early', now - 70 * 60_000)];
  const notBlocked = recommendCandidates(seed, [fresh, ...others], old, [], 10, now, history, [], seed).map((t) => t.id);
  assert.ok(notBlocked.includes('sk-3'), 'skips older than 30 minutes do not block');

  const single = [event('sk-1', 'skip_early', now - 5 * 60_000)];
  const oneSkip = recommendCandidates(seed, [fresh, ...others], single, [], 10, now, history, [], seed).map((t) => t.id);
  assert.ok(oneSkip.includes('sk-3'), 'one early skip only lowers the rank');
  assert.ok(oneSkip.indexOf('sk-3') > 0, 'and the skipped artist is not first');
});

test('queue modes: strict keeps only same-genre songs, explore keeps outsiders and neighbours, all reject conflicts', () => {
  const seed = rapPeer('seed', 'Eazy-E', { title: 'Nutz on Ya Chin', releaseYear: 1993 });
  const radio = ['N.W.A', 'Dr. Dre', 'Ice Cube', 'Snoop Dogg', 'DMX', 'Eminem', '50 Cent', '2Pac', 'MC Ren', 'Warren G'].map((a, i) =>
    track(`rad-${i}`, a, { title: `Radio ${i}`, genre: 'Worldwide', language: 'english', radioRank: i, fromRadio: true })
  );
  const outsider = rapPeer('out-1', 'Chance the Rapper', { title: 'Blessings', radioRank: 30 });
  const neighbour = track('rnb-1', 'Daniel Caesar', { title: 'Best Part', genre: 'R&B/Soul', genres: ['R&B/Soul'], language: 'english', radioRank: 31 });
  const pop = track('pop-1', 'Ed Sheeran', { title: 'Shape of You', genre: 'Pop', genres: ['Pop'], language: 'english', radioRank: 32 });
  const pool = [outsider, neighbour, pop, ...radio];
  const run = (mode: 'strict' | 'balanced' | 'explore') =>
    recommendCandidates(seed, pool, [], [], 20, 5000, [], [], seed, undefined, mode).map((t) => t.id);

  const strict = run('strict');
  const balanced = run('balanced');
  const explore = run('explore');

  for (const q of [strict, balanced, explore]) assert.ok(!q.includes('pop-1'), 'pop never enters a rap queue');
  assert.ok(!strict.includes('out-1') && !strict.includes('rnb-1'), 'strict: radio plus own artist only');
  assert.ok(!balanced.includes('out-1'), 'balanced: radio decides when it is rich');
  assert.ok(explore.includes('out-1') && explore.includes('rnb-1'), 'explore: outsiders and neighbouring genres allowed');
  assert.equal(strict.filter((id) => id.startsWith('rad-')).length, 10);
});

test('queue modes: strict allows more songs by the playing artist than explore', () => {
  const seed = rapPeer('seed', 'Juice WRLD', { title: 'Hide' });
  const own = Array.from({ length: 6 }, (_, i) => rapPeer(`own-${i}`, 'Juice WRLD', { title: `Own ${i}`, radioRank: i }));
  const others = ['Trippie Redd', 'Lil Uzi Vert', 'Ski Mask', 'Bones', 'Denzel Curry', 'Lil Tracy', 'Future', 'Drake'].map((a, i) =>
    rapPeer(`oth-${i}`, a, { title: `Other ${i}`, radioRank: 10 + i })
  );
  const count = (mode: 'strict' | 'explore') =>
    recommendCandidates(seed, [...own, ...others], [], [], 12, 5000, [], [], seed, undefined, mode).filter((t) => t.artist === 'Juice WRLD').length;
  assert.ok(count('explore') <= 1 + 1, 'explore: at most about one song of the playing artist');
  assert.ok(count('strict') >= count('explore'), 'strict never has fewer of them than explore');
});

test('stream health counts successes and failures per source and lists the most reliable first', () => {
  resetStreamHealth();
  assert.deepEqual(getStreamHealth(), []);
  recordStreamAttempt('Piped a', false, 1);
  recordStreamAttempt('Piped a', false, 2);
  recordStreamAttempt('Catalog', true, 3);
  recordStreamAttempt('Catalog', false, 4);
  recordStreamAttempt('Stream (app)', true, 5);
  recordStreamAttempt('   ', true);
  const health = getStreamHealth();
  assert.deepEqual(health.map((h) => h.source), ['Stream (app)', 'Catalog', 'Piped a']);
  const catalog = health.find((h) => h.source === 'Catalog')!;
  assert.equal(catalog.ok, 1);
  assert.equal(catalog.fail, 1);
  assert.equal(catalog.lastOkAt, 3);
  assert.equal(catalog.lastFailAt, 4);
  assert.equal(successRate(catalog), 0.5);
  assert.equal(successRate({ ok: 0, fail: 0 }), 0);
  assert.equal(hostLabel('https://pipedapi.kavin.rocks/streams/x'), 'pipedapi.kavin.rocks');
  assert.equal(hostLabel('not a url'), 'not a url');
  // returned rows are copies
  health[0].ok = 99;
  assert.notEqual(getStreamHealth()[0].ok, 99);
  resetStreamHealth();
});

test('an old song (before 2005) prefers songs from its own era over modern ones of the same genre', () => {
  const seed = rapPeer('seed', 'Eazy-E', { title: 'Nutz on Ya Chin', releaseYear: 1993 });
  const oldies = ['Ice Cube', 'Dr. Dre', 'DMX', 'Snoop Dogg'].map((a, i) => rapPeer(`old-${i}`, a, { releaseYear: 1993 + i }));
  const modern = ['Drake', 'Travis Scott', 'Lil Baby', 'Gunna'].map((a, i) => rapPeer(`new-${i}`, a, { releaseYear: 2019 + i }));
  const queue = recommendCandidates(seed, [...modern, ...oldies], [], [], 8, 5000, [], [], seed).map((t) => t.id);
  const firstFour = queue.slice(0, 4);
  assert.ok(firstFour.every((id) => id.startsWith('old-')), `expected old songs first, got ${firstFour}`);
});

test('a 1990s rap seed without radio keeps to its era and skips alt-tagged outsiders when rap peers exist', () => {
  const seed = rapPeer('seed', 'Eazy-E', { title: 'Sippin on a 40', releaseYear: 1995 });
  const oldRap = ['N.W.A', 'Dr. Dre', 'Ice Cube', 'Snoop Dogg', '2Pac', 'MC Ren', 'Warren G', 'DJ Quik', 'Bone Thugs-N-Harmony'].map((a, i) =>
    rapPeer(`old-${i}`, a, { title: `Old ${i}`, releaseYear: 1991 + (i % 6) })
  );
  const newRap = ['Chance the Rapper', 'Foogiano', 'Baby Osamaa', 'Post Malone'].map((a, i) =>
    rapPeer(`new-${i}`, a, { title: `New ${i}`, releaseYear: 2016 + i })
  );
  const outsider = track('alt-1', 'Wesley Willis', { title: 'Odd Song', genre: 'Alternative', genres: ['Alternative'], language: 'english', releaseYear: 1996 });

  const q = recommendCandidates(seed, [outsider, ...newRap, ...oldRap], [], [], 10, 5000, [], [], seed).map((t) => t.id);
  assert.ok(q.every((id) => !id.startsWith('new-')), 'songs from a far newer era are left out');
  assert.ok(!q.includes('alt-1'), 'a close-genre outsider stays out when enough rap peers exist');
  assert.ok(q.length >= 8);

  const thin = recommendCandidates(seed, [...newRap, ...oldRap.slice(0, 1)], [], [], 10, 5000, [], [], seed).map((t) => t.id);
  assert.ok(thin.some((id) => id.startsWith('new-')), 'with too few old songs, newer ones still fill the queue');

  const explore = recommendCandidates(seed, [...newRap, ...oldRap], [], [], 10, 5000, [], [], seed, undefined, 'explore').map((t) => t.id);
  assert.ok(explore.some((id) => id.startsWith('new-')), 'explore mode ignores era');
});

test('cover helpers ask for the big version and know the safe fallback', () => {
  assert.equal(wideYoutubeThumb('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'), 'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg');
  assert.equal(wideYoutubeThumb('https://i.ytimg.com/vi/dQw4w9WgXcQ/hq720.jpg?sqp=abc&rs=def'), 'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg');
  assert.equal(
    hdCoverUrl('https://is1-ssl.mzstatic.com/image/thumb/Music/x/y/z/cover.jpg/600x600bb.jpg'),
    'https://is1-ssl.mzstatic.com/image/thumb/Music/x/y/z/cover.jpg/1200x1200bb.jpg'
  );
  assert.equal(hdCoverUrl('https://lh3.googleusercontent.com/AbCdEf=w120-h120-l90-rj'), 'https://lh3.googleusercontent.com/AbCdEf=w1200-h1200-l90-rj');
  assert.equal(hdCoverUrl('https://example.com/cover.png'), 'https://example.com/cover.png');
  assert.equal(hdCoverUrl('data:image/svg+xml;base64,AAA'), 'data:image/svg+xml;base64,AAA');
  assert.equal(fallbackCoverUrl('https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg'), 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
  assert.ok(fallbackCoverUrl('https://is1-ssl.mzstatic.com/a/1200x1200bb.jpg')?.includes('/600x600bb.'));
  assert.equal(fallbackCoverUrl('https://example.com/cover.png'), null);
});

test('bottom dock shrinks when scrolling down, grows on scroll up or at the top, ignores jitter', () => {
  assert.equal(nextDockCompact(false, 50, 0), false, 'near the top never shrinks');
  assert.equal(nextDockCompact(false, 400, 340), true, 'scrolling down past the threshold shrinks');
  assert.equal(nextDockCompact(false, 120, 100), false, 'too early in the page');
  assert.equal(nextDockCompact(true, 396, 400), true, 'tiny movement keeps the state');
  assert.equal(nextDockCompact(true, 380, 400), false, 'scrolling up grows it back');
  assert.equal(nextDockCompact(true, 40, 300), false, 'top of the page always grows it');
  assert.equal(nextDockCompact(false, 404, 400), false, 'tiny movement keeps the state');
});

test('personal shelves: blends mix artists, ignore banned and unheard songs; dusty gems are old favourites', () => {
  const now = 100 * 86_400_000;
  const mk = (id: string, artist: string, extra: Partial<Track> = {}) =>
    track(id, artist, { title: `Song ${id}`, genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'], coverUrl: `c-${id}`, ...extra });
  const artists = ['A', 'B', 'C', 'D'];
  const tracks = Array.from({ length: 16 }, (_, i) => mk(`t${i}`, artists[i % 4]));
  const stats: Record<string, { plays: number; skips: number; lastPlayedAt: number; totalSecondsListened: number }> = {};
  tracks.forEach((t, i) => {
    stats[t.id] = { plays: 3 + (i % 3), skips: 0, lastPlayedAt: now - (i < 6 ? 40 : 2) * 86_400_000, totalSecondsListened: 100 };
  });
  const unheard = mk('never', 'Z');
  const banned = mk('ban', 'A');
  stats.ban = { plays: 20, skips: 0, lastPlayedAt: now, totalSecondsListened: 1 };
  const shelves = buildPersonalShelves({ tracks: [...tracks, unheard, banned], flowStats: stats, favoriteIds: [], bannedIds: ['ban'], now });

  assert.ok(shelves.blends.length >= 1 && shelves.blends[0].id === 'blend-all');
  const ids = shelves.blends[0].tracks.map((t) => t.id);
  assert.ok(!ids.includes('ban') && !ids.includes('never'));
  assert.ok(shelves.blends[0].tracks.every((t, i, arr) => i === 0 || t.artist !== arr[i - 1].artist), 'no same artist back to back');
  assert.ok(!shelves.blends.some((m) => m.id === 'blend-hiphop'), 'a genre blend equal to the main blend is not repeated');
  assert.equal(shelves.blends[0].covers.length, 4);
  assert.equal(shelves.dusty.length, 6, 'only songs untouched for 2+ weeks');
  assert.ok(shelves.dusty.every((t) => Number(t.id.slice(1)) < 6));

  const few = buildPersonalShelves({ tracks: tracks.slice(0, 3), flowStats: stats, favoriteIds: [], bannedIds: [], now });
  assert.equal(few.blends.length, 0, 'too little history makes no blend');
  assert.equal(few.dusty.length, 0);

  const skipped = buildPersonalShelves({
    tracks,
    flowStats: Object.fromEntries(tracks.map((t) => [t.id, { plays: 2, skips: 5, lastPlayedAt: now, totalSecondsListened: 5 }])),
    favoriteIds: [],
    bannedIds: [],
    now,
  });
  assert.equal(skipped.blends.length, 0, 'songs that are mostly skipped do not count as taste');
});

test('personal shelves: a listener with two tastes gets one blend per taste', () => {
  const now = 50 * 86_400_000;
  const six = ['A', 'B', 'C', 'D', 'E', 'F'];
  const tracks = Array.from({ length: 36 }, (_, i) => {
    const artist = six[i % 6];
    const rap = i % 6 < 3;
    return track(`m${i}`, artist, {
      title: `Mixed ${i}`,
      genre: rap ? 'Hip-Hop/Rap' : 'Pop',
      genres: [rap ? 'Hip-Hop/Rap' : 'Pop'],
      coverUrl: `cover-${i}`,
    });
  });
  const flowStats = Object.fromEntries(tracks.map((t) => [t.id, { plays: 4, skips: 0, lastPlayedAt: now - 86_400_000, totalSecondsListened: 50 }]));
  const ids = buildPersonalShelves({ tracks, flowStats, favoriteIds: [], bannedIds: [], now }).blends.map((m) => m.id);
  assert.deepEqual(ids.sort(), ['blend-all', 'blend-hiphop', 'blend-pop']);
});

test('lyrics lookups read artist and song from "Artist - Song (Official Video)" titles', () => {
  const a = buildLyricsLookups('Juice WRLD - Tell Me U Luv Me ft. Trippie Redd (Official Music Video)', 'Lyrical Lemonade');
  assert.deepEqual(a[0], { title: 'Tell Me U Luv Me', artist: 'Juice WRLD' });
  const b = buildLyricsLookups('Trippie Redd - ! (Official Audio)', 'Trippie Redd');
  assert.equal(b[0].artist, 'Trippie Redd');
  assert.equal(b[0].title, '!');
  const c = buildLyricsLookups('PTSD (feat. Juice WRLD, Lil Uzi Vert & Chance the Rapper)', 'G Herbo');
  assert.deepEqual(c[0], { title: 'PTSD', artist: 'G Herbo' });
  assert.equal(cleanSongTitle('Maps (Official Video)'), 'Maps');
  assert.equal(cleanSongTitle('Replay | Official Music Video'), 'Replay');
  assert.equal(cleanSongTitle('Life\'s A Mess ft. Halsey'), "Life's A Mess");
});

test('pickFromLrcLib rejects lyrics of a different song when the title does not match', () => {
  const wrong = pickFromLrcLib(
    [{ trackName: 'Completely Other Song', artistName: 'Maroon 5', duration: 190, syncedLyrics: '[00:01.00]wrong line here for sure\n[00:05.00]another wrong line here' }],
    185,
    'Maroon 5',
    false,
    'Maps'
  );
  assert.equal(wrong, null);
  const right = pickFromLrcLib(
    [{ trackName: 'Maps', artistName: 'Maroon 5', duration: 190, syncedLyrics: '[00:01.00]I miss the taste of a sweeter life\n[00:05.00]I miss the conversation' }],
    185,
    'Maroon 5',
    false,
    'Maps'
  );
  assert.equal(right?.synced, true);
});

test('artist aliases such as Ye are not treated as a separate co-artist of Kanye West', () => {
  assert.deepEqual(dedupeArtistAliases(['Kanye West', 'Ye', 'Don Toliver']), ['Kanye West', 'Don Toliver']);
  assert.deepEqual(dedupeArtistAliases(['Ye', 'Kanye West']), ['Ye']);
  assert.deepEqual(dedupeArtistAliases(['Drake', 'Future']), ['Drake', 'Future']);
});

test('queue for a rap seed keeps same-genre songs and drops untagged pop filler when enough rap exists', () => {
  const seed = track('seed-ok', 'Kanye West, Ye, Don Toliver', { genre: 'Hip-Hop/Rap', title: 'OK (feat. Don Toliver)' });
  const wrap = (t: Track, score: number) => ({ track: t, contentScore: score, behaviorScore: 0.5, explorationScore: 0.4 });
  const rap = ['Travis Scott', 'Future', 'Playboi Carti', 'Lil Uzi Vert', '21 Savage', 'Drake', 'Gunna', 'Young Thug'].map((a, i) =>
    wrap(track(`rap-${i}`, a, { title: `rap song ${i}`, genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'] }), 0.6)
  );
  const filler = ['DJ Snake', 'Sia', 'Maneskin', 'Sean Paul', 'Imanbek'].map((a, i) =>
    wrap(track(`filler-${i}`, a, { title: `pop hit ${i}`, genre: '', genres: [] }), 0.8)
  );
  const composed = composeSmartQueue({ seedTrack: seed, previousTrack: seed, candidates: [...filler, ...rap], limit: 8 });
  assert.equal(composed.length >= 6, true);
  assert.ok(!composed.some((t) => t.id.startsWith('filler-')), composed.map((t) => t.artist).join(', '));
});

test('untagged songs by well-known pop/dance/rock acts are treated as a different genre than a rap seed', () => {
  const seed = track('seed-r', 'Kanye West', { genre: 'Hip-Hop/Rap' });
  for (const artist of ['DJ Snake', 'Sia', 'Måneskin', 'Sean Paul', 'Imanbek']) {
    const rel = compareGenres(seed, track('c', artist, { genre: '', genres: [] }));
    assert.notEqual(rel, 'unknown', artist);
  }
});

test('rewind counts plays per period, ranks songs/artists/albums and estimates minutes', () => {
  const now = new Date(2026, 11, 15, 23, 59, 0).getTime();
  const at = (y: number, m: number, d: number, h: number) => new Date(y, m, d, h, 0, 0).getTime();
  const a = track('a', 'Prem Dhillon, The Kid LAROI', { album: 'Majhaestic', duration: 200 });
  const b = track('b', 'Prem Dhillon', { album: 'Majhaestic', duration: 180 });
  const c = track('c', 'Raka', { album: 'On My Own', duration: 120 });
  const lookup = (id: string) => ({ a, b, c }[id as 'a' | 'b' | 'c']);
  let n = 0;
  const ev = (id: string, type: PlaybackEvent['event_type'], ts: number): PlaybackEvent => ({ id: `e${n++}`, user_id: 'u', track_id: id, event_type: type, created_at: ts });
  const events = [
    ev('a', 'play_start', at(2026, 11, 14, 23)), ev('a', 'play_completed', at(2026, 11, 14, 23)),
    ev('a', 'play_start', at(2026, 11, 15, 23)), ev('a', 'play_completed', at(2026, 11, 15, 23)),
    ev('b', 'play_start', at(2026, 11, 15, 9)), ev('b', 'skip_early', at(2026, 11, 15, 9)),
    ev('c', 'play_start', at(2026, 3, 2, 9)), ev('c', 'play_completed', at(2026, 3, 2, 9)),
    ev('c', 'play_start', at(2025, 5, 2, 9)),
  ];
  const month = buildRewind(events, lookup, 'month', now);
  assert.equal(month.plays, 3);
  assert.equal(month.songs[0].track.id, 'a');
  assert.equal(month.songs[0].plays, 2);
  assert.equal(month.artists[0].name, 'Prem Dhillon');
  assert.equal(month.artists[0].plays, 3);
  assert.equal(month.albums[0].title, 'Majhaestic');
  assert.equal(month.minutes, Math.round((200 + 200 + 25) / 60));
  assert.equal(month.peakHour, 23);
  assert.equal(month.longestStreak, 2);
  const year = buildRewind(events, lookup, 'year', now);
  assert.equal(year.plays, 4);
  const all = buildRewind(events, lookup, 'all', now);
  assert.equal(all.plays, 5);
  assert.equal(all.songs.length, 3);
  assert.equal(buildRewind([], lookup, 'all', now).peakHour, null);
});

test('personal mixtapes are anchored on favourite artists and do not repeat each other', () => {
  const stats: Record<string, { plays: number; skips: number; lastPlayedAt: number; totalSecondsListened: number }> = {};
  const tracks: Track[] = [];
  const add = (artist: string, n: number, genre: string, plays: number) => {
    for (let i = 0; i < n; i++) {
      const t = track(`${artist}-${i}`, artist, { title: `${artist} ${i}`, genre, genres: [genre] });
      tracks.push(t);
      stats[t.id] = { plays, skips: 0, lastPlayedAt: 1000, totalSecondsListened: 100 };
    }
  };
  for (const a of ['Prem Dhillon', 'Karan Aujla', 'Sidhu Moose Wala', 'Raka', 'AP Dhillon']) add(a, 3, 'Hip-Hop/Rap', 5);
  for (const a of ['Sia', 'Adele', 'Dua Lipa', 'Ed Sheeran', 'Maroon 5']) add(a, 3, 'Pop', 4);
  const shelves = buildPersonalShelves({ tracks, flowStats: stats, favoriteIds: [], bannedIds: [], now: 5_000_000_000 });
  assert.ok(shelves.mixtapes.length >= 2, `mixtapes: ${shelves.mixtapes.length}`);
  for (const mix of shelves.mixtapes) {
    assert.ok(mix.title.endsWith('Mixtape'));
    assert.ok(mix.tracks.length >= 8);
  }
  const rapMix = shelves.mixtapes.find((m) => m.tracks.some((t) => t.artist === 'Prem Dhillon'));
  assert.ok(rapMix && !rapMix.tracks.some((t) => t.artist === 'Sia'), 'rap mixtape stays in its genre family');
});

test('modern rap seed keeps scene-mates and drops classic-rap artists when enough peers exist', async () => {
  const { scenePeers, sceneOfArtist, seedScene } = await import('./sceneArtists.ts');
  const seed = track('seed-ski', 'Ski Mask The Slump God', { genre: 'Hip-Hop/Rap', title: 'Save Me Pt. 2' });
  const wrap = (t: Track, score: number) => ({ track: t, contentScore: score, behaviorScore: 0.5, explorationScore: 0.4 });
  const modern = ['Trippie Redd', 'Juice WRLD', 'Pop Smoke', 'Don Toliver', 'XXXTENTACION', 'Lil Uzi Vert', 'NLE Choppa', 'Polo G'].map((a, i) =>
    wrap(track(`m-${i}`, a, { title: `modern ${i}`, genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'] }), 0.55)
  );
  const classic = ['Eminem', 'N.W.A', '50 Cent', 'T-Pain'].map((a, i) =>
    wrap(track(`c-${i}`, a, { title: `classic ${i}`, genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'] }), 0.9)
  );
  const composed = composeSmartQueue({ seedTrack: seed, previousTrack: seed, candidates: [...classic, ...modern], limit: 8 });
  assert.ok(!composed.some((t) => t.id.startsWith('c-')), composed.map((t) => t.artist).join(', '));
  assert.equal(seedScene('Kanye West, Ye'), 'modern-rap');
  assert.equal(sceneOfArtist('Eminem'), 'classic-rap');
  const peers = scenePeers('Ski Mask The Slump God', 'seed-a', 2);
  assert.equal(peers.length, 2);
  assert.ok(!peers.includes('Ski Mask The Slump God'));
});

test('scenes: punjabi seed rejects bollywood/pop, pop seed accepts edm, bridge artists never conflict', async () => {
  const { seedScene, sceneOfArtist, scenesCompatible } = await import('./sceneArtists.ts');
  assert.equal(seedScene('Sidhu Moose Wala'), 'punjabi');
  assert.equal(seedScene('Arijit Singh'), 'bollywood');
  assert.equal(scenesCompatible('punjabi', sceneOfArtist('Arijit Singh')), false);
  assert.equal(scenesCompatible('punjabi', sceneOfArtist('Divine')), true);
  assert.equal(scenesCompatible('global-pop', sceneOfArtist('Alan Walker')), true);
  assert.equal(scenesCompatible('global-pop', sceneOfArtist('Eminem')), false);
  assert.equal(scenesCompatible('punjabi', sceneOfArtist('Diljit Dosanjh')), true);
  assert.equal(scenesCompatible('bollywood', sceneOfArtist('Unknown Singer')), true);
});

test('queueState helpers keep currentIndex aligned across reorder, remove, play-next, clear, and persistence slicing', async () => {
  const {
    reorderQueueState,
    removeQueueIndexState,
    playNextInQueueState,
    clearUpcomingState,
    removeTrackIdFromQueueState,
    removeTrackIdsFromQueueState,
    selectPersistedQueueIds,
  } = await import('./queueState.ts');

  // Reorder moving active item and moving around active item
  assert.deepEqual(reorderQueueState(['a', 'b', 'c', 'd'], 1, 1, 3), {
    queueIds: ['a', 'c', 'd', 'b'],
    currentIndex: 3,
  });
  assert.deepEqual(reorderQueueState(['a', 'b', 'c', 'd'], 1, 3, 0), {
    queueIds: ['d', 'a', 'b', 'c'],
    currentIndex: 2,
  });
  assert.deepEqual(reorderQueueState(['a', 'b', 'c', 'd'], 2, 0, 3), {
    queueIds: ['b', 'c', 'd', 'a'],
    currentIndex: 1,
  });

  // Remove item before active, ignores removing active index directly, and removes after active
  assert.deepEqual(removeQueueIndexState(['a', 'b', 'c'], 2, 0), {
    queueIds: ['b', 'c'],
    currentIndex: 1,
  });
  assert.deepEqual(removeQueueIndexState(['a', 'b'], 1, 1), {
    queueIds: ['a', 'b'],
    currentIndex: 1,
  });
  assert.deepEqual(removeQueueIndexState(['a', 'b', 'c'], 0, 2), {
    queueIds: ['a', 'b'],
    currentIndex: 0,
  });

  // Play Next relocates upcoming occurrence after current and preserves played history
  assert.deepEqual(playNextInQueueState(['a', 'b', 'c', 'd'], 1, 'd'), {
    queueIds: ['a', 'b', 'd', 'c'],
    currentIndex: 1,
  });
  assert.deepEqual(playNextInQueueState(['a', 'b', 'c', 'd'], 2, 'a'), {
    queueIds: ['a', 'b', 'c', 'a', 'd'],
    currentIndex: 2,
  });

  // Clear upcoming keeps played history + current track
  assert.deepEqual(clearUpcomingState(['a', 'b', 'c', 'd'], 1), {
    queueIds: ['a', 'b'],
    currentIndex: 1,
  });

  // Removing tracks (banned / deleted / offline removal) adjusts index and flags current track
  assert.deepEqual(removeTrackIdFromQueueState(['a', 'b', 'c', 'b'], 2, 'b'), {
    queueIds: ['a', 'c'],
    currentIndex: 1,
    wasCurrent: false,
  });
  assert.deepEqual(removeTrackIdFromQueueState(['a'], 0, 'a'), {
    queueIds: [],
    currentIndex: -1,
    wasCurrent: true,
  });
  assert.deepEqual(removeTrackIdsFromQueueState(['a', 'b', 'c', 'd'], 1, new Set(['a', 'b'])), {
    queueIds: ['c', 'd'],
    currentIndex: 0,
    wasCurrent: true,
  });

  // Persistence window keeps current track & upcoming context even when queue exceeds 80 items
  const bigQueue = Array.from({ length: 120 }, (_, i) => `t-${i}`);
  const persisted = selectPersistedQueueIds(bigQueue, 95, 80);
  assert.equal(persisted.length, 80);
  assert.ok(persisted.includes('t-95'));
  assert.equal(persisted[0], 't-40');
  assert.equal(persisted[persisted.length - 1], 't-119');
});

test('saveSavedOnlineTracks preserves playlist, favorite, recent, and active queue pinned tracks above 300-track cap', async () => {
  const originalStorage = (globalThis as { localStorage?: Storage }).localStorage;
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  (globalThis as { localStorage?: Storage }).localStorage = mockStorage;

  try {
    const { saveSavedOnlineTracks, loadSavedOnlineTracks } = await import('../storage/localSettings.ts');
    mockStorage.setItem('srn_favorites_v1', JSON.stringify(['t-fav']));
    mockStorage.setItem('srn_recent_v1', JSON.stringify(['t-recent']));
    mockStorage.setItem(
      'srn_playlists_v1',
      JSON.stringify([{ id: 'pl-1', name: 'My Mix', trackIds: ['t-playlist'] }])
    );

    const map: Record<string, Track> = {
      't-fav': track('t-fav', 'Fav Artist', { ytVideoId: 'fav', sourceTier: 'ytmusic' }),
      't-recent': track('t-recent', 'Recent Artist', { ytVideoId: 'recent', sourceTier: 'ytmusic' }),
      't-playlist': track('t-playlist', 'Playlist Artist', { ytVideoId: 'playlist', sourceTier: 'ytmusic' }),
      't-extra': track('t-extra', 'Extra Artist', { ytVideoId: 'extra', sourceTier: 'ytmusic' }),
    };
    for (let i = 0; i < 350; i++) {
      const id = `t-filler-${i}`;
      map[id] = track(id, `Artist ${i}`, { ytVideoId: id, sourceTier: 'ytmusic' });
    }

    saveSavedOnlineTracks(map, ['t-extra']);
    const reloaded = loadSavedOnlineTracks();
    assert.ok(reloaded['t-fav'], 'favorite track metadata must be preserved');
    assert.ok(reloaded['t-recent'], 'recent track metadata must be preserved');
    assert.ok(reloaded['t-playlist'], 'playlist track metadata must be preserved');
    assert.ok(reloaded['t-extra'], 'extra pinned queue track metadata must be preserved');
    // 4 pinned + 300 unpinned tail entries = 304
    assert.equal(Object.keys(reloaded).length, 304);
    assert.ok(reloaded['t-filler-349'], 'newest unpinned tracks remain');
    assert.equal(reloaded['t-filler-0'], undefined, 'oldest unpinned filler tracks are evicted first');
  } finally {
    if (originalStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as { localStorage?: Storage }).localStorage = originalStorage;
    }
  }
});

test('modern-rap queue drops fan reuploads, channel-split duplicates, 2000s R&B, regional Indian, classic-rap channels, and untagged Search match spam', () => {
  const seed = track('seed-x', 'XXXTENTACION', {
    title: "XXXTENTACION - I Don't Wanna Do This Anymore",
    genre: 'Worldwide',
    genres: [],
    duration: 89,
    ytVideoId: 'yt-seed-x',
  });

  const noisyAndPeers: Track[] = [
    // Duplicate / fan re-uploads of the playing song under different uploader channels
    track('reupload-1', 'ignitor', {
      title: "XXXTENTACION - I Don't Wanna Do This Anymore",
      genre: 'Worldwide',
      genres: [],
      duration: 90,
      fromRadio: true,
      radioRank: 0,
    }),
    track('reupload-2', 'ITSOKTOKILL', {
      title: "I DON'T WANNA DO THIS ANYMORE",
      genre: 'Worldwide',
      genres: [],
      duration: 92,
      fromRadio: true,
      radioRank: 1,
    }),
    // Off-scene / pop / classic-rap channel picks
    track('billie', 'Billie Eilish', {
      title: 'Billie Eilish - WILDFLOWER',
      genre: 'Alternative',
      genres: ['Alternative'],
      fromRadio: true,
      radioRank: 2,
    }),
    track('eminem', 'EminemMusic', {
      title: 'Eminem - Mockingbird',
      genre: 'Hip-Hop/Rap',
      genres: ['Hip-Hop/Rap'],
      fromRadio: true,
      radioRank: 3,
    }),
    // Close-genre 2000s R&B filler
    track('kelly', 'Kelly Rowland', {
      title: 'Motivation (feat. Lil Wayne)',
      genre: 'R&B/Soul',
      genres: ['R&B/Soul'],
      language: 'english',
    }),
    track('usher', 'USHER', {
      title: 'Love In This Club',
      genre: 'R&B/Soul',
      genres: ['R&B/Soul'],
      language: 'english',
    }),
    // Regional Telugu/Tamil tracks from JioSaavn fuzzy fallback
    track('telugu-1', 'Thaman S, Str, Raja Kumari', {
      title: 'Firestorm',
      genre: 'Telugu',
      genres: ['Telugu'],
      language: 'telugu',
    }),
    track('tamil-1', 'Devi Sri Prasad, Anurag Kulkarni', {
      title: 'Fire Song',
      genre: 'Tamil',
      genres: ['Tamil'],
      language: 'tamil',
    }),
    // Untagged Search match rock/pop spam
    track('emf-1', 'EMF', {
      title: 'Children',
      genre: 'Worldwide',
      genres: [],
      language: 'english',
    }),
    track('firehouse-1', 'FireHouse', {
      title: 'Unbelievable',
      genre: 'Worldwide',
      genres: [],
      language: 'english',
    }),
    // Duplicate Lyrical Lemonade upload of the same song under different video titles
    track('laroi-diva-1', 'Lyrical Lemonade', {
      title: 'The Kid LAROI - DIVA (Official Video)',
      genre: 'Worldwide',
      genres: [],
      duration: 185,
      fromRadio: true,
      radioRank: 4,
    }),
    track('laroi-diva-2', 'Lyrical Lemonade', {
      title: 'The Kid LAROI - DIVA (Dir. by Cole Bennett)',
      genre: 'Worldwide',
      genres: [],
      duration: 187,
      fromRadio: true,
      radioRank: 5,
    }),
    track('laroi-stay', 'The Kid LAROI', {
      title: 'SO DONE',
      genre: 'Hip-Hop/Rap',
      genres: ['Hip-Hop/Rap'],
      language: 'english',
      duration: 165,
      fromRadio: true,
      radioRank: 6,
    }),
    // Genuine modern-rap peers
    track('goldn', '24kGoldn', {
      title: '24kGoldn - Mood',
      genre: 'Hip-Hop/Rap',
      genres: ['Hip-Hop/Rap'],
      language: 'english',
      fromRadio: true,
      radioRank: 7,
    }),
    track('juice', 'Juice WRLD', {
      title: 'Lucid Dreams',
      genre: 'Hip-Hop/Rap',
      genres: ['Hip-Hop/Rap'],
      language: 'english',
      fromRadio: true,
      radioRank: 8,
    }),
    track('trippie', 'Trippie Redd', {
      title: 'Love Scars',
      genre: 'Hip-Hop/Rap',
      genres: ['Hip-Hop/Rap'],
      language: 'english',
      fromRadio: true,
      radioRank: 9,
    }),
    track('peep', 'Lil Peep', {
      title: 'Save That Shit',
      genre: 'Hip-Hop/Rap',
      genres: ['Hip-Hop/Rap'],
      language: 'english',
      fromRadio: true,
      radioRank: 10,
    }),
  ];

  const picked = recommendCandidates(seed, noisyAndPeers, [], [], 12, 5000, [], [], seed);
  const ids = new Set(picked.map((t) => t.id));

  assert.equal(ids.has('reupload-1'), false, 'fan reupload with Artist - Title on ignitor must be excluded');
  assert.equal(ids.has('reupload-2'), false, 'fan cover/reupload ITSOKTOKILL of seed song must be excluded');
  assert.equal(ids.has('billie'), false, 'global-pop artist must be excluded from modern-rap queue');
  assert.equal(ids.has('eminem'), false, 'classic-rap channel EminemMusic must be excluded from modern-rap queue');
  assert.equal(ids.has('kelly'), false, '2000s R&B Kelly Rowland must be excluded when rap peers exist');
  assert.equal(ids.has('usher'), false, '2000s R&B Usher must be excluded when rap peers exist');
  assert.equal(ids.has('telugu-1'), false, 'Telugu Firestorm must never enter English rap queue');
  assert.equal(ids.has('tamil-1'), false, 'Tamil Fire Song must never enter English rap queue');
  assert.equal(ids.has('emf-1'), false, 'untagged Search match EMF must be excluded');
  assert.equal(ids.has('firehouse-1'), false, 'untagged Search match FireHouse must be excluded');
  assert.equal(ids.has('laroi-diva-2'), false, 'duplicate Lyrical Lemonade upload of DIVA must be deduped');
  assert.ok(ids.has('juice') && ids.has('trippie') && ids.has('peep') && ids.has('goldn'));
});

test('crossover Pop-tagged XXXTENTACION seed keeps hiphop identity, drops Pop/Rock filler, and never exceeds maxPerArtist', () => {
  const seed = track('seed-spanish', 'XXXTENTACION', {
    title: "I don't even speak spanish lol",
    album: '?',
    genre: 'Pop',
    genres: ['Pop'],
    duration: 192,
  });
  assert.equal(inferGenreFamily(seed), 'hiphop');

  const candidates: Track[] = [
    // Collaborator Noah Cyrus solo pop ballads (4 tracks) + Harry Styles, *NSYNC, Fleetwood Mac, Lewis Capaldi, Billie Eilish
    track('noah-1', 'Noah Cyrus', { title: 'Lonely', genre: 'Pop', genres: ['Pop'], language: 'english' }),
    track('noah-2', 'Noah Cyrus', { title: 'Make Me (Cry) [feat. Labrinth]', genre: 'Pop', genres: ['Pop'], language: 'english' }),
    track('noah-3', 'Noah Cyrus', { title: 'Young & Sad', genre: 'Pop', genres: ['Pop'], language: 'english' }),
    track('noah-4', 'Noah Cyrus', { title: 'July', genre: 'Pop', genres: ['Pop'], language: 'english' }),
    track('harry', 'Harry Styles', { title: 'Pop', genre: 'Pop', genres: ['Pop'], language: 'english' }),
    track('nsync', '*NSYNC', { title: 'Pop (Radio Version)', genre: 'Pop', genres: ['Pop'], language: 'english' }),
    track('fleetwood', 'Fleetwood Mac', { title: 'Dreams', genre: 'Rock', genres: ['Rock'], releaseYear: 1977, language: 'english' }),
    track('lewis', 'Lewis Capaldi', { title: 'Before You Go', genre: 'Pop', genres: ['Pop'], language: 'english' }),
    track('billie', 'Billie Eilish', { title: "when the party's over", genre: 'Alternative', genres: ['Alternative'], language: 'english' }),
    // Authentic modern-rap peers + shared collab
    track('again', 'Noah Cyrus', { title: 'Again (feat. XXXTENTACION)', genre: 'Pop', genres: ['Pop'], language: 'english' }),
    track('arms', 'XXXTENTACION', { title: 'Arms Around You', genre: 'Worldwide', genres: [], fromRadio: true, radioRank: 0 }),
    track('juice', 'Juice WRLD', { title: 'Lucid Dreams', genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'], radioRank: 1 }),
    track('trippie', 'Trippie Redd', { title: 'Love Scars', genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'], radioRank: 2 }),
    track('peep', 'Lil Peep', { title: 'Star Shopping', genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'], radioRank: 3 }),
    track('ski', 'Ski Mask The Slump God', { title: 'Catch Me Outside', genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'], radioRank: 4 }),
  ];

  const picked = recommendCandidates(seed, candidates, [], [], 10, 5000, [], [], seed);
  const ids = new Set(picked.map((t) => t.id));

  assert.equal(ids.has('noah-1'), false);
  assert.equal(ids.has('noah-2'), false);
  assert.equal(ids.has('noah-3'), false);
  assert.equal(ids.has('harry'), false);
  assert.equal(ids.has('nsync'), false);
  assert.equal(ids.has('fleetwood'), false);
  assert.equal(ids.has('lewis'), false);
  assert.equal(ids.has('billie'), false);
  assert.ok(ids.has('juice') && ids.has('trippie') && ids.has('peep') && ids.has('ski'));

  // Even when a queue only has 2 artists in a sparse pool, a non-seed artist must never fill 4 slots
  const sparse = [
    track('noah-a', 'Noah Cyrus', { title: 'Track A', genre: 'Worldwide', genres: [], fromRadio: true }),
    track('noah-b', 'Noah Cyrus', { title: 'Track B', genre: 'Worldwide', genres: [], fromRadio: true }),
    track('noah-c', 'Noah Cyrus', { title: 'Track C', genre: 'Worldwide', genres: [], fromRadio: true }),
    track('noah-d', 'Noah Cyrus', { title: 'Track D', genre: 'Worldwide', genres: [], fromRadio: true }),
    track('j-1', 'Juice WRLD', { title: 'Juice 1', genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'] }),
    track('t-1', 'Trippie Redd', { title: 'Trippie 1', genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'] }),
  ];
  const sparsePicked = recommendCandidates(seed, sparse, [], [], 8, 5000, [], [], seed);
  assert.ok(sparsePicked.filter((t) => t.artist === 'Noah Cyrus').length <= 3, 'pass 3 never floods 4+ songs of one artist');
});

test('audio features: tempo from a pulse train, energy from loudness, merge with stored track', async () => {
  const { estimateTempo, FeatureAccumulator, foldTempo, withMeasuredFeatures } = await import('./audioFeatures.ts');
  const rate = 50;
  const pulses = (bpm: number, seconds: number) => {
    const period = (60 / bpm) * rate;
    return Array.from({ length: rate * seconds }, (_, i) => (Math.abs((i % period) - 0) < 1.2 || (i % period) > period - 1.2 ? 1 : 0.02));
  };
  const t120 = estimateTempo(pulses(120, 30), rate)!;
  assert.ok(Math.abs(t120 - 120) <= 4, `got ${t120}`);
  const t96 = estimateTempo(pulses(96, 30), rate)!;
  assert.ok(Math.abs(t96 - 96) <= 4, `got ${t96}`);
  assert.equal(foldTempo(60), 120);
  assert.equal(foldTempo(280), 140);
  assert.equal(estimateTempo(new Array(rate * 30).fill(0), rate), undefined);

  const loud = new FeatureAccumulator(rate);
  const quiet = new FeatureAccumulator(rate);
  for (let i = 0; i < rate * 20; i++) {
    loud.push(i % 25 < 2 ? 0.35 : 0.12, 3000);
    quiet.push(i % 25 < 2 ? 0.05 : 0.02, 900);
  }
  assert.ok(loud.result()!.energy > quiet.result()!.energy + 0.25);
  assert.equal(new FeatureAccumulator(rate).result(), null);

  const base = { id: 'a', title: 't', artist: 'x' } as unknown as Track;
  const [m] = withMeasuredFeatures([base], { a: { energy: 0.8, tempo: 140, brightness: 0.5, seconds: 60 } });
  assert.equal(m.energy, 0.8);
  assert.equal(m.tempo, 140);
  const [keep] = withMeasuredFeatures([{ ...base, energy: 0.2 } as Track], { a: { energy: 0.8, tempo: 140, brightness: 0.5, seconds: 60 } });
  assert.equal(keep.energy, 0.2);
});

test('niche rap seed: no keyword-title hits, Punjabi, EDM or indie fillers in its queue', () => {
  const seed = track('fdd', 'Jasiah', { title: 'FDD', genre: '', genres: [] });
  const wrap = (t: Track, g: number) => ({ track: t, contentScore: g, behaviorScore: 0.4, explorationScore: 0.4 });
  const good = ['Case 19', 'Another Jasiah song'].map((ti, i) => wrap(track(`s-${i}`, 'Jasiah', { title: ti, genre: 'Hip-Hop/Rap' }), 0.8));
  const rappers = ['Lil Baby', 'Gunna'].map((a, i) =>
    wrap(track(`r-${i}`, a, { title: `rap ${i}`, genre: 'Hip-Hop/Rap' }), 0.6)
  );
  const junk = [
    wrap(track('j-1', 'Saimul Islam', { title: 'Surah Jasiah', genre: '' }), 0.9),
    wrap(track('j-2', 'Baani Sandhu', { title: '8 Parche', genre: '' }), 0.9),
    wrap(track('j-3', 'Whethan', { title: '2 MUCH', genre: '' }), 0.9),
    wrap(track('j-4', 'Crooked Colours', { title: 'Light Year', genre: '' }), 0.9),
  ];
  const out = composeSmartQueue({ seedTrack: seed, previousTrack: seed, candidates: [...junk, ...good, ...rappers], limit: 8 });
  assert.ok(!out.some((t) => t.id.startsWith('j-')), out.map((t) => t.artist).join(', '));
  assert.ok(out.length >= 3);
});

test('favourite twist: loved same-scene song lands at positions 4 and 10, wrong scene and recent plays do not', async () => {
  const { injectFavouriteTwist } = await import('./queueTwist.ts');
  const seed = track('seed', 'Lil Baby', { title: 'Seed', genre: 'Hip-Hop/Rap' });
  const picked = Array.from({ length: 10 }, (_, i) => track(`p-${i}`, `Rapper ${i}`, { title: `p ${i}`, genre: 'Hip-Hop/Rap' }));
  const mk = (id: string, artist: string, genre = 'Hip-Hop/Rap') => track(id, artist, { title: id, genre, ytVideoId: id });
  const library: Record<string, Track> = {
    fav1: mk('fav1', 'Gunna'),
    fav2: mk('fav2', 'Polo G'),
    recent: mk('recent', 'Roddy Ricch'),
    skipped: mk('skipped', 'Nav'),
    punjabi: mk('punjabi', 'Sidhu Moose Wala'),
    pop: mk('pop', 'Dua Lipa', 'Pop'),
  };
  const now = Date.now();
  const old = now - 10 * 86400000;
  const stats = {
    fav1: { plays: 9, skips: 0, lastPlayedAt: old },
    fav2: { plays: 6, skips: 0, lastPlayedAt: old },
    recent: { plays: 20, skips: 0, lastPlayedAt: now - 3600000 },
    skipped: { plays: 6, skips: 4, lastPlayedAt: old },
    punjabi: { plays: 30, skips: 0, lastPlayedAt: old },
    pop: { plays: 30, skips: 0, lastPlayedAt: old },
  };
  const out = injectFavouriteTwist({ picked, seed, library, stats, now });
  assert.equal(out.length, 10);
  assert.equal(out[3].id, 'fav1');
  assert.equal(out[9].id, 'fav2');
  assert.equal(out[3].isSmartPick, true);
  assert.equal(out[3].smartSeedTitle, seed.title);
  assert.equal(out[9].isSmartPick, true);
  assert.equal(library.fav1.isSmartPick, undefined, 'library track is not mutated');
  for (const bad of ['recent', 'skipped', 'punjabi', 'pop']) assert.ok(!out.some((t) => t.id === bad), bad);
  assert.deepEqual(injectFavouriteTwist({ picked: picked.slice(0, 3), seed, library, stats, now }).length, 3);
});

test('preview features: clip analysis finds tempo and loudness, and one song shares a key across sources', async () => {
  const { featuresFromPcm, featureKeyFor } = await import('./audioFeatures.ts');
  const sr = 22050;
  const make = (bpm: number, amp: number) => {
    const out = new Float32Array(sr * 30);
    const period = Math.round((60 / bpm) * sr);
    for (let i = 0; i < out.length; i++) {
      const ph = i % period;
      const env = ph < 2500 ? Math.exp(-ph / 600) : 0;
      out[i] = amp * (env * Math.sin(i * 0.04) + 0.15 * Math.sin(i * 0.3));
    }
    return out;
  };
  const fast = featuresFromPcm(make(140, 0.7), sr)!;
  const slow = featuresFromPcm(make(80, 0.15), sr)!;
  assert.ok(Math.abs(fast.tempo! - 140) <= 8, `fast ${fast.tempo}`);
  assert.ok(Math.abs(slow.tempo! - 80) <= 6, `slow ${slow.tempo}`);
  assert.ok(fast.energy > slow.energy + 0.2, `${fast.energy} vs ${slow.energy}`);
  assert.equal(featuresFromPcm(new Float32Array(sr * 5), sr), null);
  assert.equal(
    featureKeyFor({ artist: 'Gunna & Future', title: 'Too Easy (Official Video)' }),
    featureKeyFor({ artist: 'Gunna', title: 'Too Easy' })
  );
});

test('accountAuth: PBKDF2 hashing, AES-256-GCM vault encryption, and encrypted backup round-trip reject wrong passwords', async () => {
  const {
    validatePasswordStrength,
    hashSecret,
    verifySecret,
    encryptWithPassword,
    decryptWithPassword,
  } = await import('./accountAuth.ts');

  assert.ok(validatePasswordStrength('123') !== null);
  assert.ok(validatePasswordStrength('      ') !== null);
  assert.equal(validatePasswordStrength('SrnSecure#99'), null);

  const hashed = await hashSecret('MyStrongPass!42');
  assert.equal(hashed.saltHex.length, 32);
  assert.equal(hashed.hashHex.length, 64);
  assert.equal(await verifySecret('MyStrongPass!42', hashed.hashHex, hashed.saltHex), true);
  assert.equal(await verifySecret('WrongPass!42', hashed.hashHex, hashed.saltHex), false);

  const secretData = { favorites: ['t1', 't2'], playlists: [{ id: 'p1', name: 'Gym' }] };
  const encrypted = await encryptWithPassword(secretData, 'VaultPass#2026');
  assert.equal(encrypted.cipher, 'AES-GCM');
  assert.equal(encrypted.ciphertextBase64.includes('Gym'), false);

  const decrypted = await decryptWithPassword<typeof secretData>(encrypted, 'VaultPass#2026');
  assert.deepEqual(decrypted, secretData);
  await assert.rejects(() => decryptWithPassword(encrypted, 'BadPass#2026'));
});

test('profileVault: session locking wipes plain active data and restores from encrypted vault or .srn backup', async () => {
  const originalLs = (globalThis as { localStorage?: Storage }).localStorage;
  const originalSs = (globalThis as { sessionStorage?: Storage }).sessionStorage;

  const makeMockStorage = (): Storage => {
    const map = new Map<string, string>();
    return {
      get length() {
        return map.size;
      },
      clear() {
        map.clear();
      },
      getItem(k: string) {
        return map.has(k) ? map.get(k)! : null;
      },
      key(i: number) {
        return Array.from(map.keys())[i] ?? null;
      },
      removeItem(k: string) {
        map.delete(k);
      },
      setItem(k: string, v: string) {
        map.set(k, String(v));
      },
    };
  };

  const mockLs = makeMockStorage();
  const mockSs = makeMockStorage();
  (globalThis as { localStorage?: Storage }).localStorage = mockLs;
  (globalThis as { sessionStorage?: Storage }).sessionStorage = mockSs;

  try {
    const { saveProfileToRegistry, findProfileByIdentifier } = await import('../storage/profileRegistry.ts');
    const {
      saveProfileVaultWithPassword,
      decryptProfileVaultWithPassword,
      markSessionLocked,
      markSessionUnlocked,
      isSessionLocked,
      wipeActiveWorkingDataFromDevice,
      buildEncryptedBackupFile,
      parseAndDecryptBackupFile,
    } = await import('../storage/profileVault.ts');
    const { DEFAULT_SETTINGS } = await import('../storage/localSettings.ts');
    const { hashSecret } = await import('./accountAuth.ts');

    const pw = 'ListenerPass#2026';
    const { hashHex, saltHex } = await hashSecret(pw);
    const profile = saveProfileToRegistry({
      id: 'acc-1',
      name: 'Harshit',
      email: 'harshit@example.com',
      accentColor: '#fa2d48',
      authProtected: true,
      passwordHash: hashHex,
      passwordSalt: saltHex,
      vaultSaltHex: saltHex,
      requireLoginOnLaunch: true,
    })[0];

    assert.equal(findProfileByIdentifier('harshit@example.com')?.id, 'acc-1');
    assert.equal(findProfileByIdentifier('@harshit')?.id, 'acc-1');

    // Fresh launch before session unlock must report locked
    assert.equal(isSessionLocked(profile), true);

    const snapshot = {
      version: 1 as const,
      savedAt: Date.now(),
      profileId: 'acc-1',
      settings: DEFAULT_SETTINGS,
      favoriteIds: ['fav-1'],
      bannedIds: [],
      recentIds: ['rec-1'],
      flowStats: {},
      searchHistory: [],
      followedArtists: [],
      playlists: [{ id: 'pl-1', name: 'Private Mix', trackIds: ['fav-1'], createdAt: 1000, updatedAt: 1000 }],
      savedOnlineTracks: {},
      catalogueMode: 'worldwide' as const,
    };

    await saveProfileVaultWithPassword('acc-1', snapshot, pw, saltHex);
    markSessionUnlocked('acc-1');
    assert.equal(isSessionLocked(profile), false);

    mockLs.setItem('srn_favorites_v1', JSON.stringify(['fav-1']));
    mockLs.setItem('srn_playlists_v1', JSON.stringify(snapshot.playlists));

    // Export encrypted .srn backup file
    const backupText = await buildEncryptedBackupFile(profile, snapshot, pw);
    assert.equal(backupText.includes('Private Mix'), false);

    // Lock & wipe working data
    markSessionLocked();
    await wipeActiveWorkingDataFromDevice();
    assert.equal(isSessionLocked(profile), true);
    assert.equal(mockLs.getItem('srn_favorites_v1'), null);
    assert.equal(mockLs.getItem('srn_playlists_v1'), null);

    // Unlock vault with password and verify restored data
    const unlocked = await decryptProfileVaultWithPassword('acc-1', pw);
    assert.deepEqual(unlocked.snapshot?.favoriteIds, ['fav-1']);
    assert.equal(unlocked.snapshot?.playlists[0].name, 'Private Mix');

    // Restore from backup file with wrong password fails, right password succeeds
    await assert.rejects(() => parseAndDecryptBackupFile(backupText, 'WrongPass'));
    const restored = await parseAndDecryptBackupFile(backupText, pw);
    assert.equal(restored.profile.name, 'Harshit');
    assert.deepEqual(restored.snapshot.favoriteIds, ['fav-1']);
  } finally {
    if (originalLs === undefined) delete (globalThis as { localStorage?: Storage }).localStorage;
    else (globalThis as { localStorage?: Storage }).localStorage = originalLs;
    if (originalSs === undefined) delete (globalThis as { sessionStorage?: Storage }).sessionStorage;
    else (globalThis as { sessionStorage?: Storage }).sessionStorage = originalSs;
  }
});

test('profileRegistry: isValidEmail and email lookup normalize case and enforce unique emails', async () => {
  const originalLs = (globalThis as { localStorage?: Storage }).localStorage;
  const map = new Map<string, string>();
  (globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return map.size; },
    clear() { map.clear(); },
    getItem(k: string) { return map.has(k) ? map.get(k)! : null; },
    key(i: number) { return Array.from(map.keys())[i] ?? null; },
    removeItem(k: string) { map.delete(k); },
    setItem(k: string, v: string) { map.set(k, String(v)); },
  };
  try {
    const { isValidEmail, saveProfileToRegistry, findProfileByIdentifier, loadSavedProfiles } = await import(
      '../storage/profileRegistry.ts'
    );
    assert.equal(isValidEmail('user@gmail.com'), true);
    assert.equal(isValidEmail('not-an-email'), false);
    assert.equal(isValidEmail('user@x'), false);

    saveProfileToRegistry({ id: 'u1', name: 'Alex', email: 'Alex@Gmail.com', accentColor: '#1ed760' });
    assert.equal(findProfileByIdentifier('alex@gmail.com')?.id, 'u1');
    // Updating/saving same normalized email replaces existing entry rather than duplicating
    saveProfileToRegistry({ name: 'Alex Updated', email: 'alex@gmail.com', accentColor: '#fa2d48' });
    assert.equal(loadSavedProfiles().length, 1);
    assert.equal(loadSavedProfiles()[0].name, 'Alex Updated');
  } finally {
    if (originalLs === undefined) delete (globalThis as { localStorage?: Storage }).localStorage;
    else (globalThis as { localStorage?: Storage }).localStorage = originalLs;
  }
});

test('account auth: the stored password hash cannot decrypt the vault; old hashes verify as legacy', async () => {
  const { hashSecret, verifySecretDetailed, deriveVaultKey, encryptWithKey, decryptWithKey } = await import('./accountAuth.ts');
  const pw = 'correct horse battery';
  const { hashHex, saltHex } = await hashSecret(pw);
  const key = await deriveVaultKey(pw, saltHex);
  const payload = await encryptWithKey({ favorites: ['a'] }, key, saltHex);
  // What an attacker with only localStorage has: the hash and the vault payload.
  const raw = new Uint8Array((hashHex.match(/../g) ?? []).map((h) => parseInt(h, 16)));
  const stolen = await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['decrypt']);
  await assert.rejects(() => decryptWithKey(payload, stolen));
  assert.deepEqual(await decryptWithKey(payload, key), { favorites: ['a'] });
  assert.equal(await verifySecretDetailed(pw, hashHex, saltHex), 'v2');
  assert.equal(await verifySecretDetailed('wrong password', hashHex, saltHex), null);
  // A hash made by the old scheme (plain salt) still lets the owner in, flagged for upgrade.
  const saltBytes = new Uint8Array((saltHex.match(/../g) ?? []).map((h) => parseInt(h, 16)));
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: saltBytes, iterations: 120000, hash: 'SHA-256' }, material, 256);
  const legacyHash = Array.from(new Uint8Array(bits)).map((b) => b.toString(16).padStart(2, '0')).join('');
  assert.equal(await verifySecretDetailed(pw, legacyHash, saltHex), 'legacy');
});

test('queue era: a 2009 pop seed gets 2008-2011 songs before 2020s songs of the same score', () => {
  const seed = track('seed-iyaz', 'Iyaz', { title: 'Replay', genre: 'Pop', genres: ['Pop'], releaseYear: 2009 });
  const wrap = (t: Track) => ({ track: t, contentScore: 0.6, behaviorScore: 0.5, explorationScore: 0.4 });
  const old = ['Akon', 'Sean Kingston', 'Jay Sean', 'Nelly', 'Pitbull', 'Flo Rida'].map((a, i) =>
    wrap(track(`old-${i}`, a, { title: `old ${i}`, genre: 'Pop', genres: ['Pop'], releaseYear: 2009 + (i % 3) }))
  );
  const fresh = ['Dua Lipa', 'The Weeknd', 'Doja Cat', 'Olivia Rodrigo', 'Harry Styles', 'SZA'].map((a, i) =>
    wrap(track(`new-${i}`, a, { title: `new ${i}`, genre: 'Pop', genres: ['Pop'], releaseYear: 2021 + (i % 3) }))
  );
  const out = composeSmartQueue({ seedTrack: seed, previousTrack: seed, candidates: [...fresh, ...old], limit: 6 });
  assert.ok(out.every((t) => t.id.startsWith('old-')), out.map((t) => `${t.artist} ${t.releaseYear}`).join(', '));
});

test('queue popularity: a famous song beats an obscure upload at the same score', () => {
  const seed = track('seed-p', 'Ski Mask The Slump God', { genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'], releaseYear: 2018 });
  const wrap = (t: Track) => ({ track: t, contentScore: 0.6, behaviorScore: 0.5, explorationScore: 0.4 });
  const famous = wrap(track('famous', 'Fetty Wap', { title: 'Trap Queen', genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'], releaseYear: 2015, playCount: 900_000_000 }));
  const obscure = wrap(track('obscure', 'Nobody Rapper', { title: 'Some Upload', genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'], releaseYear: 2016, playCount: 4_000 }));
  const out = composeSmartQueue({ seedTrack: seed, previousTrack: seed, candidates: [obscure, famous], limit: 2 });
  assert.equal(out[0].id, 'famous');
});

test('queue spacing: the same artist is not repeated within three songs when others exist', () => {
  const seed = track('seed-g', 'Drake', { genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'], releaseYear: 2018 });
  const wrap = (t: Track, c = 0.6) => ({ track: t, contentScore: c, behaviorScore: 0.5, explorationScore: 0.4 });
  const a = [0, 1].map((i) => wrap(track(`a-${i}`, 'Travis Scott', { title: `a ${i}`, genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'], releaseYear: 2018 }), 0.9));
  const others = ['Future', 'Lil Baby', 'Gunna', 'Roddy Ricch', 'Polo G', 'Lil Durk'].map((n, i) =>
    wrap(track(`o-${i}`, n, { title: `o ${i}`, genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'], releaseYear: 2018 }), 0.55)
  );
  const out = composeSmartQueue({ seedTrack: seed, previousTrack: seed, candidates: [...a, ...others], limit: 8 });
  const idx = out.map((t, i) => (t.artist === 'Travis Scott' ? i : -1)).filter((i) => i >= 0);
  assert.ok(idx.length < 2 || idx[1] - idx[0] >= 3, out.map((t) => t.artist).join(', '));
});

test('queue albums: one song per film or album while other albums exist', () => {
  const seed = track('seed-f', 'Vishal Dadlani', { title: 'Jee Le Zaraa', album: 'Talaash', genre: 'Bollywood', genres: ['Bollywood'], language: 'hindi', releaseYear: 2012 });
  const wrap = (t: Track, c: number) => ({ track: t, contentScore: c, behaviorScore: 0.5, explorationScore: 0.4 });
  const bang = ['Tu Meri', 'Bang Bang'].map((n, i) =>
    wrap(track(`bb-${i}`, i ? 'Benny Dayal' : 'Vishal Dadlani', { title: n, album: 'Bang Bang!', genre: 'Bollywood', genres: ['Bollywood'], language: 'hindi', releaseYear: 2014 }), 0.9)
  );
  const rest = ['Arijit Singh', 'Mohit Chauhan', 'Falak', 'Rabbi', 'Pritam', 'KK'].map((a, i) =>
    wrap(track(`r-${i}`, a, { title: `Song ${i}`, album: `Film ${i}`, genre: 'Bollywood', genres: ['Bollywood'], language: 'hindi', releaseYear: 2012 + (i % 3) }), 0.6)
  );
  const out = composeSmartQueue({ seedTrack: seed, previousTrack: seed, candidates: [...bang, ...rest], limit: 6 });
  assert.ok(out.filter((t) => t.album === 'Bang Bang!').length <= 1, out.map((t) => `${t.title}/${t.album}`).join(', '));
});

test('queue mood: a soft seed gets soft songs before loud party songs of the same score', () => {
  const seed = track('seed-soft', 'Vishal Dadlani', { title: 'Jee Le Zaraa', genre: 'Bollywood', genres: ['Bollywood'], language: 'hindi', releaseYear: 2012, energy: 0.3 });
  const wrap = (t: Track, c = 0.6) => ({ track: t, contentScore: c, behaviorScore: 0.5, explorationScore: 0.4 });
  const loud = ['Mika Singh', 'Yo Yo Honey Singh', 'Badshah', 'Benny Dayal'].map((a, i) =>
    wrap(track(`loud-${i}`, a, { title: `party ${i}`, album: `Party ${i}`, genre: 'Bollywood', genres: ['Bollywood'], language: 'hindi', releaseYear: 2012, energy: 0.62 }), 0.68)
  );
  const soft = ['Arijit Singh', 'Mohit Chauhan', 'Falak', 'Rabbi'].map((a, i) =>
    wrap(track(`soft-${i}`, a, { title: `soft ${i}`, album: `Soft ${i}`, genre: 'Bollywood', genres: ['Bollywood'], language: 'hindi', releaseYear: 2012, energy: 0.4 }))
  );
  const out = composeSmartQueue({ seedTrack: seed, previousTrack: seed, candidates: [...loud, ...soft], limit: 5 });
  assert.ok(out.slice(0, 4).every((t) => t.id.startsWith('soft-')), out.map((t) => t.id).join(', '));
});

test('throwback pop-rap queue: Replay (Iyaz, 2009) keeps Akon/Sean Kingston/Jay Sean/Nelly/Soulja Boy crossover hits and drops modern pop/trap', () => {
  const seed = track('seed-replay', 'Iyaz', { title: 'Replay', genre: 'Pop', genres: ['Pop'], language: 'english', releaseYear: 2009 });
  const peers = [
    track('akon', 'Akon', { title: 'Right Now (Na Na Na)', genre: 'R&B/Soul', genres: ['R&B/Soul'], releaseYear: 2008, playCount: 500_000_000 }),
    track('sean', 'Sean Kingston', { title: 'Eenie Meenie', genre: 'Pop', genres: ['Pop'], releaseYear: 2010, playCount: 600_000_000 }),
    track('jay', 'Jay Sean', { title: 'Down', genre: 'Pop', genres: ['Pop'], releaseYear: 2009, playCount: 550_000_000 }),
    track('nelly', 'Nelly', { title: 'Just A Dream', genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'], releaseYear: 2010, playCount: 450_000_000 }),
    track('soulja', 'Soulja Boy', { title: 'Kiss Me Thru The Phone', genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'], releaseYear: 2008, playCount: 400_000_000 }),
    track('wiz', 'Wiz Khalifa', { title: 'Roll Up', genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'], releaseYear: 2011, playCount: 350_000_000 }),
    track('pitbull', 'Pitbull', { title: 'International Love', genre: 'Pop', genres: ['Pop'], releaseYear: 2011, playCount: 500_000_000 }),
  ];
  const offEraOrOffScene = [
    track('modern-pop', 'Dua Lipa', { title: 'Houdini', genre: 'Pop', genres: ['Pop'], releaseYear: 2024, playCount: 900_000_000 }),
    track('trap-off', 'Playboi Carti', { title: 'Magnolia', genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'], releaseYear: 2017, playCount: 900_000_000 }),
  ];
  const out = recommendCandidates(seed, [...offEraOrOffScene, ...peers], [], [], 8, 5000, [], [], seed);
  assert.ok(out.some((t) => t.id === 'nelly'), '2010 hip-hop crossover Nelly stays in Replay queue');
  assert.ok(out.some((t) => t.id === 'soulja'), 'Soulja Boy stays in Replay queue');
  assert.ok(!out.some((t) => t.id === 'modern-pop' || t.id === 'trap-off'), out.map((t) => t.artist).join(', '));
});

test('multi-credit and bollywood scene resolution: Jee Le Zaraa, Plain Jane, and Gospel resolve scenes accurately', async () => {
  const { seedScene } = await import('./sceneArtists.ts');
  assert.equal(seedScene('Vishal Dadlani', 'Jee Le Zaraa'), 'bollywood');
  assert.equal(seedScene('Pranay M. Rijia, Mustafa Zahid', 'Teri Yaadon Se'), 'bollywood');
  assert.equal(seedScene('A$AP Ferg', 'Plain Jane'), 'modern-rap');
  assert.equal(seedScene('Rich Brian, Keith Ape, XXXTENTACION', 'Gospel'), 'modern-rap');
  assert.equal(seedScene('Iyaz', 'Replay'), 'throwback-pop-rap');

  const jeeLeZaraa = track('seed-jlz', 'Vishal Dadlani', { title: 'Jee Le Zaraa', album: 'Talaash', genre: 'Bollywood', genres: ['Bollywood'], language: 'hindi', releaseYear: 2012, energy: 0.35 });
  const bolly = [
    track('b-1', 'Arijit Singh', { title: 'Milne Hai Mujhse Aayi', album: 'Aashiqui 2', genre: 'Bollywood', genres: ['Bollywood'], language: 'hindi', releaseYear: 2013, energy: 0.38 }),
    track('b-2', 'Mohit Chauhan, Shekhar Ravjiani', { title: 'Tujhe Bhula Diya', album: 'Anjaana Anjaani', genre: 'Bollywood', genres: ['Bollywood'], language: 'hindi', releaseYear: 2010, energy: 0.36 }),
    track('b-3', 'Pranay M. Rijia, Mustafa Zahid', { title: 'Teri Yaadon Se', album: 'Blood Money', genre: 'Bollywood', genres: ['Bollywood'], language: 'hindi', releaseYear: 2012, energy: 0.37 }),
    track('b-4', 'Falak Shabbir', { title: 'Ijazat', album: 'Ijazat', genre: 'Bollywood', genres: ['Bollywood'], language: 'hindi', releaseYear: 2012, energy: 0.36 }),
    track('b-5', 'Rabbi', { title: 'Challa', album: 'Jab Tak Hai Jaan', genre: 'Bollywood', genres: ['Bollywood'], language: 'hindi', releaseYear: 2012, energy: 0.42 }),
  ];
  const offScene = [
    track('punj', 'Sidhu Moose Wala', { title: '295', genre: 'Punjabi', genres: ['Punjabi'], language: 'punjabi', releaseYear: 2021 }),
    track('trap', 'A$AP Ferg', { title: 'Plain Jane', genre: 'Hip-Hop/Rap', genres: ['Hip-Hop/Rap'], language: 'english', releaseYear: 2017 }),
  ];
  const out = recommendCandidates(jeeLeZaraa, [...offScene, ...bolly], [], [], 6, 5000, [], [], jeeLeZaraa);
  assert.ok(out.every((t) => t.id.startsWith('b-')), out.map((t) => `${t.artist}:${t.title}`).join(', '));
});

test('YouTube Music radio parser keeps official songs first, drops uploads, takes only the artist from the byline', async () => {
  const { parseYtNextResponse } = await import('./ytNextParser.ts');
  const mk = (videoId: string, title: string, type: string, artist: string, len: string) => ({
    playlistPanelVideoRenderer: {
      videoId,
      title: { runs: [{ text: title }] },
      longBylineText: { runs: [{ text: artist }, { text: ' • ' }, { text: 'Some Album' }, { text: ' • ' }, { text: '2019' }] },
      lengthText: { runs: [{ text: len }] },
      navigationEndpoint: { watchEndpoint: { watchEndpointMusicSupportedConfigs: { watchEndpointMusicConfig: { musicVideoType: type } } } },
    },
  });
  const data = {
    contents: {
      singleColumnMusicWatchNextResultsRenderer: {
        tabbedRenderer: {
          watchNextTabbedResultsRenderer: {
            tabs: [
              {
                tabRenderer: {
                  content: {
                    musicQueueRenderer: {
                      content: {
                        playlistPanelRenderer: {
                          contents: [
                            mk('seed', 'Seed Song', 'MUSIC_VIDEO_TYPE_ATV', 'A', '3:30'),
                            mk('v1', 'Video Version', 'MUSIC_VIDEO_TYPE_OMV', 'B', '3:40'),
                            mk('u1', 'Random Upload', 'MUSIC_VIDEO_TYPE_UGC', 'C', '3:10'),
                            mk('s1', 'Real Song', 'MUSIC_VIDEO_TYPE_ATV', 'D', '4:05'),
                          ],
                        },
                      },
                    },
                  },
                },
              },
            ],
          },
        },
      },
    },
  };
  const out = parseYtNextResponse(data, 'seed', 10);
  assert.deepEqual(out.map((o: { videoId: string }) => o.videoId), ['s1', 'v1']);
  assert.equal(out[0].artist, 'D');
  assert.equal(out[0].duration, 245);
});

test('songs titled only with symbols keep their own identity', async () => {
  const { featureKeyFor } = await import('./audioFeatures.ts');
  const bang = featureKeyFor({ title: 'Trippie Redd - ! (Official Audio)', artist: 'Trippie Redd' });
  const koi = featureKeyFor({ title: 'Koi', artist: 'Trippie Redd' });
  const plainBang = featureKeyFor({ title: '!', artist: 'Trippie Redd' });
  assert.notEqual(bang, koi);
  assert.notEqual(plainBang, koi);
  assert.ok(!plainBang.endsWith('|'));
});

test('personal shelves: extra mixes (On Repeat, Liked Mix) appear only with distinct songs', () => {
  const now = 50 * 86_400_000;
  const artists = ['A', 'B', 'C', 'D', 'E', 'F'];
  const tracks = Array.from({ length: 60 }, (_, i) =>
    track(`x${i}`, artists[i % 6], { title: `Song ${i}`, coverUrl: `c${i}`, genre: 'Pop', genres: ['Pop'] })
  );
  // 24 songs played a lot, the rest lightly; ten of the light ones are liked.
  const flowStats = Object.fromEntries(
    tracks.map((t, i) => [t.id, { plays: i < 24 ? 5 : 1, skips: 0, lastPlayedAt: now - 86_400_000, totalSecondsListened: 50 }])
  );
  const favoriteIds = tracks.slice(40, 52).map((t) => t.id);
  const ids = buildPersonalShelves({ tracks, flowStats, favoriteIds, bannedIds: [], now }).blends.map((m) => m.id);
  assert.ok(ids.includes('blend-liked'));
  assert.ok(new Set(ids).size === ids.length);
});

test('YT Music songs search parser reads title, artist, duration and video id', () => {
  const row = {
    musicResponsiveListItemRenderer: {
      playlistItemData: { videoId: 'abcdefghijk' },
      flexColumns: [
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Maula Jaane' }] } } },
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Song' }, { text: ' • ' }, { text: 'Amrinder Gill' }, { text: ' • ' }, { text: 'Judaa' }, { text: ' • ' }, { text: '4:12' }] } } },
      ],
      thumbnail: { musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg' }] } } },
    },
  };
  const out = parseYtMusicSearchResponse({ contents: { a: [row, row] } });
  assert.equal(out.length, 1);
  assert.equal(out[0].title, 'Maula Jaane');
  assert.equal(out[0].artist, 'Amrinder Gill');
  assert.equal(out[0].duration, 252);
});

test('non-rap seed with a rich radio: the queue is the radio itself, in its order, with per-artist caps', () => {
  const seed = track('seed-p', 'Sidhu Moose Wala', { title: 'Aroma', genre: 'Punjabi', language: 'punjabi', releaseYear: 2020 });
  const names = ['Shubh', 'AP Dhillon', 'Karan Aujla', 'Karan Aujla', 'Karan Aujla', 'Diljit Dosanjh', 'Imran Khan', 'Bilal Saeed', 'Prem Dhillon', 'Tarsem Jassar'];
  const radio = names.map((a, i) =>
    track(`pr-${i}`, a, { title: ['Dhoop','Chaand','Sitare','Hawa','Paani','Raat','Subah','Baarish','Mausam','Tara'][i], genre: 'Punjabi', language: 'punjabi', radioRank: i, fromRadio: true })
  );
  const extra = track('extra-1', 'Some Pop Star', { title: 'Extra Pop', genre: 'Pop', language: 'english' });
  const out = recommendCandidates(seed, [extra, ...[...radio].reverse()], [], [], 12, 5000, [], [], seed).map((t) => t.id);
  assert.ok(!out.includes('extra-1'), 'non-radio songs do not join a rich radio queue');
  assert.equal(out.filter((id) => id.startsWith('pr-')).length >= 8, true);
  assert.ok(out.indexOf('pr-0') < out.indexOf('pr-1') && out.indexOf('pr-1') < out.indexOf('pr-2'), 'radio order is kept');
  assert.ok(out.filter((id) => ['pr-2', 'pr-3', 'pr-4'].includes(id)).length <= 2, 'at most 2 songs per artist');
});

test('cover identity key is the same across size and quality variants of one cover', async () => {
  const { coverIdentityKey } = await import('./artwork.ts');
  assert.equal(
    coverIdentityKey('https://i.ytimg.com/vi/abcdefghijk/maxresdefault.jpg'),
    coverIdentityKey('https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg?sqp=x&rs=y')
  );
  assert.equal(
    coverIdentityKey('https://lh3.googleusercontent.com/AbC=w1200-h1200-l90-rj'),
    coverIdentityKey('https://lh3.googleusercontent.com/AbC=w544-h544-l90-rj')
  );
  assert.notEqual(
    coverIdentityKey('https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg'),
    coverIdentityKey('https://i.ytimg.com/vi/zzzzzzzzzzz/hqdefault.jpg')
  );
});

test('radio queue leaves out remixes, live takes and tiny clips unless the playing song is one', () => {
  const seed = track('seed-v', 'Sidhu Moose Wala', { title: 'Aroma', genre: 'Punjabi', language: 'punjabi' });
  const radio = ['Dhoop', 'Chaand', 'Sitare', 'Hawa', 'Paani', 'Raat', 'Subah', 'Baarish', 'Mausam', 'Tara', 'Zameen', 'Aasman'].map((t, i) =>
    track(`rv-${i}`, `Artist ${i}`, { title: t, genre: 'Punjabi', language: 'punjabi', radioRank: i, fromRadio: true })
  );
  const remix = track('rv-remix', 'Artist X', { title: 'Hawa (Slowed + Reverb)', genre: 'Punjabi', language: 'punjabi', radioRank: 1, fromRadio: true });
  const live = track('rv-live', 'Artist Y', { title: 'Dhoop (Live)', genre: 'Punjabi', language: 'punjabi', radioRank: 2, fromRadio: true });
  const out = recommendCandidates(seed, [remix, live, ...radio], [], [], 12, 5000, [], [], seed).map((t) => t.id);
  assert.ok(!out.includes('rv-remix') && !out.includes('rv-live'));
  const remixSeed = { ...seed, id: 'seed-r', title: 'Aroma (Slowed + Reverb)' };
  const out2 = recommendCandidates(remixSeed, [remix, ...radio], [], [], 12, 5000, [], [], remixSeed).map((t) => t.id);
  assert.ok(out2.includes('rv-remix'), 'a remix seed keeps remixes');
});

test('replaying a song: songs suggested recently sink in the radio queue so fresh ones surface', () => {
  const seed = track('seed-f', 'Sidhu Moose Wala', { title: 'Aroma', genre: 'Punjabi', language: 'punjabi' });
  const titles = ['Dhoop', 'Chaand', 'Sitare', 'Hawa', 'Paani', 'Raat', 'Subah', 'Baarish', 'Mausam', 'Tara', 'Zameen', 'Aasman', 'Badal', 'Phool', 'Nadi', 'Pahaad'];
  const radio = titles.map((t, i) =>
    track(`rf-${i}`, `Artist ${i}`, { title: t, genre: 'Punjabi', language: 'punjabi', radioRank: i, fromRadio: true })
  );
  const counts = new Map<string, number>([['rf-0', 3], ['rf-1', 3], ['rf-2', 3]]);
  const out = recommendCandidates(seed, radio, [], [], 10, 5000, [], [], seed, counts).map((t) => t.id);
  assert.ok(!out.slice(0, 5).some((id) => ['rf-0', 'rf-1', 'rf-2'].includes(id)), 'recently suggested songs sink');
  assert.ok(out.includes('rf-3') && out.indexOf('rf-3') < 3, 'fresh songs from the radio come first');
});

test('variant filter keeps ordinary titles that contain words like Live or Cover', async () => {
  const { isUnwantedVariant } = await import('./queueComposer.ts');
  const seed = track('seed-w', 'Artist', { title: 'Aroma', genre: 'Punjabi' });
  const mk = (title: string, album = '') => track(`w-${title}`, 'Other', { title, album, genre: 'Punjabi', duration: 200 });
  assert.equal(isUnwantedVariant(seed, mk('Live Forever')), false);
  assert.equal(isUnwantedVariant(seed, mk('Cover Me Up')), false);
  assert.equal(isUnwantedVariant(seed, mk('Just Edit My Heart')), false);
  assert.equal(isUnwantedVariant(seed, mk('Dhoop (Live)')), true);
  assert.equal(isUnwantedVariant(seed, mk('Dhoop - Acoustic Version')), true);
  assert.equal(isUnwantedVariant(seed, mk('Dhoop (Slowed + Reverb)')), true);
});

test('YT Music home rows without a duration are still read as songs', () => {
  const row = (id: string, title: string, artist: string) => ({
    musicResponsiveListItemRenderer: {
      playlistItemData: { videoId: id },
      flexColumns: [
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: title }] } } },
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: artist }, { text: ' • ' }, { text: '1.2M plays' }] } } },
      ],
    },
  });
  const out = parseYtMusicSearchResponse({ contents: [{ musicCarouselShelfRenderer: { contents: [row('aaaaaaaaaaa', 'Tera Ghata', 'Gajendra Verma'), row('bbbbbbbbbbb', 'Aroma', 'Sidhu Moose Wala')] } }] });
  assert.equal(out.length, 2);
  assert.equal(out[1].artist, 'Sidhu Moose Wala');
  assert.equal(out[0].duration, 0);
});

test('a short radio (album already queued) still leads the queue; chart pop fillers do not take over', () => {
  const seed = track('seed-s', 'XXXTENTACION', { title: 'whoa (mind in awe)', genre: 'Hip-Hop/Rap', language: 'english', releaseYear: 2018 });
  const radio = ['Look At Me!', 'Jocelyn Flores', 'Moonlight', 'Changes', 'SAD!'].map((t, i) =>
    track(`sr-${i}`, ['Artist A', 'Artist B', 'Artist C', 'Artist D', 'Artist E'][i], { title: t, genre: 'Hip-Hop/Rap', language: 'english', radioRank: i, fromRadio: true, releaseYear: 2018 })
  );
  const pop = ['Sunflower', 'One Of The Girls', 'Call Me a Cab', 'Talk To Me Nice'].map((t, i) =>
    track(`sp-${i}`, `Pop ${i}`, { title: t, genre: 'Pop', language: 'english', releaseYear: 2019 })
  );
  const out = recommendCandidates(seed, [...pop, ...radio], [], [], 10, 5000, [], [], seed).map((t) => t.id);
  assert.deepEqual(out.slice(0, 5), ['sr-0', 'sr-1', 'sr-2', 'sr-3', 'sr-4']);
});

test('anchor compatibility guard blocks genre/scene drift while allowing untagged niche songs', async () => {
  const { isTrackCompatibleWithAnchor } = await import('./queueComposer.ts');
  const rapAnchor = track('a-rap', 'Lil Baby', { title: 'Freestyle', genre: 'Hip-Hop/Rap', releaseYear: 2020 });
  assert.equal(isTrackCompatibleWithAnchor(rapAnchor, track('c-rap', 'Gunna', { title: 'Drip', genre: 'Hip-Hop/Rap' })), true);
  assert.equal(isTrackCompatibleWithAnchor(rapAnchor, track('c-pop', 'Dua Lipa', { title: 'Levitating', genre: 'Pop' })), false);
  assert.equal(isTrackCompatibleWithAnchor(rapAnchor, track('c-pun', 'Sidhu Moose Wala', { title: '295', genre: 'Punjabi' })), false);

  const untaggedAnchor = track('a-unk', 'Obscure Indie Duo', { title: 'Midnight Echo', genre: 'Worldwide', genres: [] });
  assert.equal(
    isTrackCompatibleWithAnchor(untaggedAnchor, track('c-unk', 'Another Indie Act', { title: 'Dawn', genre: 'Worldwide', genres: [] })),
    true
  );
});

test('loadPlaybackState keeps radioSeedTrackId optional for legacy saved sessions and restores it when present', async () => {
  const { loadPlaybackState, savePlaybackState } = await import('../storage/localSettings.ts');
  const originalStorage = (globalThis as { localStorage?: Storage }).localStorage;
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
  (globalThis as { localStorage?: Storage }).localStorage = mockStorage;
  try {
    store.set('srn_lyrics_fix_v2', '1');
    store.set(
      'srn_playback_state_v1',
      JSON.stringify({
        queueIds: ['t-1', 't-2'],
        queueTracks: {},
        currentIndex: 1,
        currentTrackId: 't-2',
        currentTime: 12,
        flowActive: false,
        playlistMode: false,
        savedAt: 100,
      })
    );
    assert.equal(loadPlaybackState()?.radioSeedTrackId, null);

    savePlaybackState({
      queueIds: ['t-1', 't-2'],
      queueTracks: {},
      currentIndex: 1,
      currentTrackId: 't-2',
      currentTime: 12,
      flowActive: false,
      playlistMode: false,
      radioSeedTrackId: 't-1',
      savedAt: 200,
    });
    assert.equal(loadPlaybackState()?.radioSeedTrackId, 't-1');
  } finally {
    if (originalStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as { localStorage?: Storage }).localStorage = originalStorage;
    }
  }
});

test('ytNextParser reads continuation pages and extracts nextRadioContinuationData tokens', () => {
  const mkItem = (id: string, title: string, artist: string) => ({
    playlistPanelVideoRenderer: {
      videoId: id,
      title: { runs: [{ text: title }] },
      longBylineText: { runs: [{ text: artist }, { text: ' • ' }, { text: 'Album' }] },
      lengthText: { simpleText: '3:10' },
      navigationEndpoint: {
        watchEndpoint: {
          watchEndpointMusicSupportedConfigs: {
            watchEndpointMusicConfig: { musicVideoType: 'MUSIC_VIDEO_TYPE_ATV' },
          },
        },
      },
    },
  });
  const page1 = {
    contents: {
      singleColumnMusicWatchNextResultsRenderer: {
        tabbedRenderer: {
          watchNextTabbedResultsRenderer: {
            tabs: [{
              tabRenderer: {
                content: {
                  musicQueueRenderer: {
                    content: {
                      playlistPanelRenderer: {
                        contents: [mkItem('vid11111111', 'Look At Me!', 'XXXTENTACION')],
                        continuations: [{ nextRadioContinuationData: { continuation: 'TOK_PAGE_2' } }],
                      },
                    },
                  },
                },
              },
            }],
          },
        },
      },
    },
  };
  assert.equal(extractYtNextContinuation(page1), 'TOK_PAGE_2');

  const page2 = {
    continuationContents: {
      playlistPanelContinuation: {
        contents: [mkItem('vid22222222', 'Save That Shit', 'Lil Peep')],
        continuations: [{ nextRadioContinuationData: { continuation: 'TOK_PAGE_3' } }],
      },
    },
  };
  const parsed2 = parseYtNextResponse(page2, 'seed0000000', 50);
  assert.equal(parsed2.length, 1);
  assert.equal(parsed2[0].videoId, 'vid22222222');
  assert.equal(parsed2[0].artist, 'Lil Peep');
  assert.equal(extractYtNextContinuation(page2), 'TOK_PAGE_3');
});

test('pop-lead collab (Noah Cyrus feat. XXXTENTACION) cannot pass as a compatible fallback seed for a rap anchor', async () => {
  const { isTrackCompatibleWithAnchor } = await import('./queueComposer.ts');
  const anchor = track('yt-O1DabeMRz5I', 'XXXTENTACION', {
    title: 'King Of The Dead',
    genre: 'Worldwide',
    genres: [],
  });
  const popCollab = track('yt-3ryXMzPxtCc', 'Noah Cyrus', {
    title: 'Again (feat. XXXTENTACION)',
    genre: 'Worldwide',
    genres: [],
  });
  assert.equal(isTrackCompatibleWithAnchor(anchor, popCollab), false);
});

test('strict official artist ID filtering rejects namesake artist IDs and unofficial fan/lyrics channels', async () => {
  const { isOfficialArtistTrack } = await import('./artistTrackFilter.ts');
  const realSaavn = track('saavn-1', 'XXXTENTACION', {
    title: 'King Of The Dead',
    officialArtistIds: ['saavn:3032508'],
  });
  const fakeSaavn = track('saavn-2', 'XXXTENTACION', {
    title: 'Fake Upload',
    officialArtistIds: ['saavn:9999999'],
  });
  assert.equal(isOfficialArtistTrack(realSaavn, 'XXXTENTACION', '3032508'), true);
  assert.equal(isOfficialArtistTrack(fakeSaavn, 'XXXTENTACION', '3032508'), false);

  const realApple = track('apple-song-1', 'Noah Cyrus', {
    title: 'July',
    officialArtistIds: ['apple:114567'],
  });
  const fakeApple = track('apple-song-2', 'Noah Cyrus', {
    title: 'Impostor Single',
    officialArtistIds: ['apple:888888'],
  });
  assert.equal(isOfficialArtistTrack(realApple, 'Noah Cyrus', 'apple-artist-114567'), true);
  assert.equal(isOfficialArtistTrack(fakeApple, 'Noah Cyrus', 'apple-artist-114567'), false);

  const fanYt = track('yt-abc123', 'XXXTENTACION Lyrics', { title: 'Look At Me!' });
  const fanYt2 = track('yt-def456', 'Sidhu Moose Wala Fan Page', { title: '295' });
  const officialYt = track('yt-ghi789', 'XXXTENTACION', { title: 'Look At Me!' });
  assert.equal(isOfficialArtistTrack(fanYt, 'XXXTENTACION'), false);
  assert.equal(isOfficialArtistTrack(fanYt2, 'Sidhu Moose Wala'), false);
  assert.equal(isOfficialArtistTrack(officialYt, 'XXXTENTACION'), true);
});

test('Auris QueueBuilder: dedupes reordered credits/video cuts, keeps remixes, prefers audio, and caps per batch', async () => {
  const { extendQueueBatch, isSameRecording, avoidIdentityShuffle } = await import('./queueBuilder.ts');
  const { addToUserQueueState } = await import('./queueState.ts');

  assert.equal(
    isSameRecording(
      track('a', 'Pritam, Arijit Singh & Shilpa Rao', { title: 'Kalank (Duet)' }),
      track('b', 'Shilpa Rao, Arijit Singh, & Pritam', { title: 'Kalank (Duet) | Official Video' })
    ),
    true
  );
  assert.equal(
    isSameRecording(
      track('a', 'Arijit Singh', { title: 'Kesariya' }),
      track('b', 'Arijit Singh', { title: 'Kesariya (Remix)' })
    ),
    false
  );

  const seed = track('seed', 'Diljit Dosanjh', { title: 'Seed' });
  const videoCut = track('vid1', 'Shafqat Amanat Ali', { title: 'Lyrical Video: Dildara Song', isVideo: true });
  const audio1 = track('au1', 'Pritam, Arijit Singh', { title: 'One' });
  const audio2 = track('au2', 'Arijit Singh, Pritam', { title: 'Two' });
  const audio3 = track('au3', 'Pritam & Arijit Singh', { title: 'Three' });
  const seedOwn = [1, 2, 3, 4, 5].map((n) => track(`s${n}`, 'Diljit Dosanjh', { title: `Own ${n}` }));
  const out = extendQueueBatch([seed], [videoCut, audio1, audio2, audio3, ...seedOwn], 10, seed);
  assert.ok(!out.some((t) => t.id === 'vid1'), 'videos dropped when catalogue audio cuts exist');
  assert.deepEqual(out.filter((t) => ['au1', 'au2', 'au3'].includes(t.id)).map((t) => t.id), ['au1', 'au2'], 'reordered credit capped at 2');
  assert.equal(out.filter((t) => t.id.startsWith('s')).length, 4, 'seed artist allowed up to 4 per batch');

  assert.deepEqual(avoidIdentityShuffle(['x', 'y'], ['x', 'y']), ['y', 'x']);

  const added = addToUserQueueState(['cur', 'u1', 'auto1', 'auto2'], 0, 'u2', (id) => id.startsWith('auto'));
  assert.deepEqual(added.queueIds, ['cur', 'u1', 'u2', 'auto1', 'auto2']);
});

test('ytNextParser extracts album, releaseYear, and detects video rows by views in byline', () => {
  const mkRow = (id: string, title: string, runs: { text: string }[], type = 'MUSIC_VIDEO_TYPE_ATV') => ({
    playlistPanelVideoRenderer: {
      videoId: id,
      title: { runs: [{ text: title }] },
      longBylineText: { runs },
      lengthText: { simpleText: '3:20' },
      navigationEndpoint: {
        watchEndpoint: {
          watchEndpointMusicSupportedConfigs: {
            watchEndpointMusicConfig: { musicVideoType: type },
          },
        },
      },
    },
  });
  const parsed = parseYtNextResponse(
    {
      contents: {
        twoColumnWatchNextResults: {
          playlist: {
            playlist: {
              contents: [
                mkRow('vid-song-01', 'Star Shopping', [
                  { text: 'Lil Peep' }, { text: ' • ' }, { text: 'Star Shopping' }, { text: ' • ' }, { text: '2015' },
                ]),
                mkRow('vid-clip-02', 'Star Shopping Video', [
                  { text: 'Lil Peep' }, { text: ' • ' }, { text: '120M views' }, { text: ' • ' }, { text: '1.2M likes' },
                ]),
              ],
            },
          },
        },
      },
    },
    'seed0000000',
    20
  );
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].title, 'Star Shopping');
  assert.equal(parsed[0].album, 'Star Shopping');
  assert.equal(parsed[0].releaseYear, 2015);
  assert.equal(parsed[0].isVideo, false);
  assert.equal(parsed[1].title, 'Star Shopping Video');
  assert.equal(parsed[1].isVideo, true);
});

test('ytNextParser drops 1-min mix and trending/wedding/reels versions while keeping official editions', () => {
  const mkRow = (id: string, title: string, artist: string, album: string) => ({
    playlistPanelVideoRenderer: {
      videoId: id,
      title: { runs: [{ text: title }] },
      longBylineText: {
        runs: [{ text: artist }, { text: ' • ' }, { text: album }, { text: ' • ' }, { text: '2024' }],
      },
      lengthText: { simpleText: '3:15' },
      navigationEndpoint: {
        watchEndpoint: {
          watchEndpointMusicSupportedConfigs: {
            watchEndpointMusicConfig: { musicVideoType: 'MUSIC_VIDEO_TYPE_ATV' },
          },
        },
      },
    },
  });
  const parsed = parseYtNextResponse(
    {
      contents: {
        twoColumnWatchNextResults: {
          playlist: {
            playlist: {
              contents: [
                mkRow('spam-1', 'Tu Mera Koi Na Hoke Bhi Kuch Laage', 'Sachin-Jigar & Arijit Singh', 'Trending Bollywood 1 Min Mix'),
                mkRow('spam-2', 'Tere Sang Yaara - Wedding Trending Version', 'Arko', 'Tere Sang Yaara - Wedding Trending Version'),
                mkRow('spam-3', 'Kabhi Usey Noor Noor Kehta Hoon (Trending Version)', 'Diljit Dosanjh', 'Kabhi Usey Noor Noor Kehta Hoon'),
                mkRow('spam-4', 'Saibo (Reels Version)', 'Sachin-Jigar', 'Saibo'),
                mkRow('ok-1', 'Apna Bana Le (From "Bhediya")', 'Arijit Singh & Sachin-Jigar', 'Apna Bana Le'),
                mkRow('ok-2', "Love Story (Taylor's Version)", 'Taylor Swift', "Fearless (Taylor's Version)"),
                mkRow('ok-3', 'Dancin (Krono Remix)', 'Aaron Smith', 'Ibiza 2019'),
              ],
            },
          },
        },
      },
    },
    'seed0000000',
    20
  );
  assert.deepEqual(
    parsed.map((x) => x.videoId),
    ['ok-1', 'ok-2', 'ok-3']
  );
});

test('queueBuilder & addToUserQueueState handle promotion dedupe, video fallback, multi-credit caps, and feat/blank edges', async () => {
  const { extendQueueBatch, isSameRecording } = await import('./queueBuilder.ts');
  const { addToUserQueueState } = await import('./queueState.ts');

  // 1. Promoting an existing AutoPlay track removes the old upcoming copy instead of duplicating it.
  const promoted = addToUserQueueState(['cur', 'u1', 'auto1', 'auto2'], 0, 'auto2', (id) => id.startsWith('auto'));
  assert.deepEqual(promoted.queueIds, ['cur', 'u1', 'auto2', 'auto1']);

  // 2. When all audio tracks are already in existing, fall back to deduped+capped videos rather than [].
  const playedAudio = track('pa1', 'Artist A', { title: 'Played Audio' });
  const vidA1 = track('va1', 'Artist B', { title: 'Clip 1', isVideo: true });
  const vidA2 = track('va2', 'Artist B', { title: 'Clip 2', isVideo: true });
  const vidA3 = track('va3', 'Artist B', { title: 'Clip 3', isVideo: true });
  const vidDup = track('va4', 'Artist B', { title: 'Clip 1 (Official Video)', isVideo: true });
  const fallbackOut = extendQueueBatch([playedAudio], [playedAudio, vidA1, vidA2, vidA3, vidDup], 10, playedAudio);
  assert.deepEqual(
    fallbackOut.map((t) => t.id),
    ['va1', 'va2']
  );

  // 3. Seed artist cap (4) cannot be bypassed via alphabetically earlier collaborators.
  const seed = track('seed', 'Arijit Singh', { title: 'Seed' });
  const collabs = [
    track('c1', 'A.R. Rahman & Arijit Singh', { title: 'Song 1' }),
    track('c2', 'Amit Trivedi & Arijit Singh', { title: 'Song 2' }),
    track('c3', 'Arijit Singh & Pritam', { title: 'Song 3' }),
    track('c4', 'Arijit Singh & Shilpa Rao', { title: 'Song 4' }),
    track('c5', 'Arijit Singh', { title: 'Song 5' }),
  ];
  const capped = extendQueueBatch([seed], collabs, 10, seed);
  assert.equal(capped.length, 4);
  assert.ok(!capped.some((t) => t.id === 'c5'));

  // 4. feat. titles collapse while one-sided blank artist metadata does not falsely merge unrelated songs.
  assert.equal(
    isSameRecording(
      track('f1', 'Ski Mask The Slump God', { title: 'Take A Step Back (feat. XXXTENTACION)' }),
      track('f2', 'Ski Mask The Slump God', { title: 'Take A Step Back' })
    ),
    true
  );
  assert.equal(
    isSameRecording(
      track('b1', 'Artist A', { title: 'Intro' }),
      track('b2', '', { title: 'Intro' })
    ),
    false
  );
});
