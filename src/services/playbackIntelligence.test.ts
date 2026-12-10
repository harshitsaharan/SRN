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
import { formatTime, parseLrc } from '../utils/lrcParser.ts';
import { decryptSaavnMediaUrl } from '../utils/saavnCrypto.ts';
import { cleanPrimaryArtist, cleanSongTitle, pickFromLrcLib } from './lyricsUtils.ts';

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
  assert.equal(recommendations.length, 6);
  // None of the top 5 slots should pick Hindi over matching Punjabi tracks
  const topFiveLanguages = recommendations.slice(0, 5).map((t) => t.language);
  assert.ok(topFiveLanguages.every((lang) => lang === 'punjabi'));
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

