import assert from 'node:assert/strict';
import test from 'node:test';
import type { PlaybackEvent, Track } from '../types/music.ts';
import { recommendCandidates, smartShuffle } from './recommendationAlgorithms.ts';
import {
  cleanYoutubeChannelName,
  filterOfficialArtistTracks,
  isCompilationOrJunkVideo,
} from './artistTrackFilter.ts';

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
