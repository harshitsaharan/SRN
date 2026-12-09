import assert from 'node:assert/strict';
import test from 'node:test';
import type { PlaybackEvent, Track } from '../types/music.ts';
import { recommendCandidates, scoreVibeSimilarity, smartShuffle } from './recommendationAlgorithms.ts';
import { artistMatchesCredit, metadataTitlesMatch } from './audioFeatureEnrichment.ts';
import { extractCleanSongTitle, filterOfficialArtistTracks, isCompilationOrJunkVideo } from './artistTrackFilter.ts';
import { getArtworkFallbackUrls, upgradeArtworkUrl } from '../utils/artworkEngine.ts';
import {
  clearRecommendationDiagnostics,
  computeVibeSimilarityScore,
  detectKnownIndicArtistLanguage,
  evaluateMusicalMatch,
  hasWesternLanguageContradiction,
  inferLanguageCode,
  getRecentRecommendationDiagnostics,
  inferTrackVibe,
  isAiOrJunkTrack,
  learnArtistKnowledgeFromTracks,
  normalizeArtistKey,
  rankUniversalRecommendations,
} from './universalRecommendationEngine.ts';
import {
  buildSongProfile,
  compareMusicalTaxonomy,
} from './musicIntelligenceProfile.ts';
import {
  areCanonicalDuplicates,
  buildCanonicalIdentity,
  dedupeCanonicalTracks,
  splitArtistCredits,
} from './trackCanonicalizer.ts';
import { splitArtistCreditsList } from '../utils/artistCredits.ts';
import {
  applyTasteInteraction,
  createEmptyTasteModel,
  evaluateTasteAlignment,
} from './userTasteProfile.ts';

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

test('smart shuffle handles empty, tiny, single-artist, and generic-album queues', () => {
  assert.deepEqual(smartShuffle([]), []);
  assert.deepEqual(smartShuffle([track('one', 'A')]).map(({ id }) => id), ['one']);
  const tiny = smartShuffle([track('one', 'A'), track('two', 'A')], [], () => 0.5);
  assert.deepEqual(new Set(tiny.map(({ id }) => id)), new Set(['one', 'two']));
  assert.equal(
    smartShuffle(
      [track('one', 'A'), track('two', 'A'), track('three', 'A')],
      [],
      () => 0.5
    ).length,
    3
  );

  const singles = smartShuffle(
    [
      track('s1', 'A', { album: 'Single' }),
      track('s2', 'B', { album: 'Single' }),
      track('s3', 'C', { album: '' }),
    ],
    [],
    () => 0.5
  );
  assert.equal(singles.length, 3);
  for (let index = 1; index < singles.length; index++) {
    assert.notEqual(singles[index].artist, singles[index - 1].artist);
  }
});

test('recommendations omit recent early skips, excluded queue IDs, and duplicate songs', () => {
  const seed = track('seed', 'A');
  const recommendations = recommendCandidates(
    seed,
    [
      track('okay', 'B', { title: 'Same Song' }),
      track('skip', 'C'),
      track('okay', 'D'),
      track('yt-duplicate', 'B', { title: 'Same Song (Official Audio)' }),
      track('already-queued', 'E'),
    ],
    [event('skip', 'skip_early', 1500)],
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
      event('liked', 'like', 1001),
      event('liked-two', 'play_completed', 1002),
      event('other', 'like', 1003),
      event('liked', 'play_start', 1004),
      event('similar', 'play_start', 1005),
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

test('universal recommendation engine prioritizes vibe cohesion and skips banned/failed/clashing tracks', () => {
  const romanticSeed = track('seed-rom', 'Arijit Singh', {
    title: 'Mera Pyar (Romantic)',
    language: 'hindi',
    moodTags: ['romantic', 'chill'],
    genres: ['Hindi', 'Romantic'],
  });
  const romanticMatch = track('rec-rom', 'Atif Aslam', {
    title: 'Dil Diyan Gallan Love',
    language: 'hindi',
    moodTags: ['romantic'],
    genres: ['Hindi', 'Romantic'],
  });
  const partyClash = track('rec-clash', 'DJ Party', {
    title: 'Club Banger EDM Workout Rave',
    language: 'english',
    moodTags: ['party', 'energetic'],
    genres: ['EDM'],
  });
  const banned = track('rec-banned', 'Banned Artist', {
    title: 'Banned Love Song',
    language: 'hindi',
    moodTags: ['romantic'],
  });
  const failed = track('rec-failed', 'Failed Artist', {
    title: 'Failed Stream Love Song',
    language: 'hindi',
    moodTags: ['romantic'],
  });
  const duplicateTitle = track('rec-dup', 'Arijit Singh', {
    title: 'Mera Pyar (Official Audio)',
    language: 'hindi',
    moodTags: ['romantic'],
  });

  const ranked = rankUniversalRecommendations({
    anchorTrack: romanticSeed,
    currentTrack: romanticSeed,
    candidatePool: [partyClash, banned, failed, duplicateTitle, romanticMatch],
    bannedIds: [banned.id],
    failedStreamIds: new Set([failed.id]),
    sessionPlayedIds: new Set([romanticSeed.id]),
    sessionPlayedTitles: new Set(['mera pyar']),
    limit: 5,
  });

  const rankedIds = ranked.map((t) => t.id);
  assert.ok(!rankedIds.includes(banned.id));
  assert.ok(!rankedIds.includes(failed.id));
  assert.ok(!rankedIds.includes(duplicateTitle.id));
  assert.ok(!rankedIds.includes(partyClash.id), 'Clashing party track must be rejected');
  assert.equal(rankedIds[0], romanticMatch.id);
});

test('audio-feature vibe similarity rejects same-artist party clashes and allows cross-language vibe matches', () => {
  const emotionalPunjabiSeed = track('seed-qismat', 'Ammy Virk', {
    title: 'Qismat',
    language: 'punjabi',
    genres: ['Punjabi', 'Sad'],
    energy: 0.36,
    tempo: 78,
    valence: 0.22,
    acousticness: 0.64,
    danceability: 0.45,
  });

  const crossLangHindiEmotional = track('rec-hindi-emo', 'Arijit Singh', {
    title: 'Channa Mereya',
    language: 'hindi',
    genres: ['Hindi', 'Romantic'],
    energy: 0.38,
    tempo: 81,
    valence: 0.25,
    acousticness: 0.61,
    danceability: 0.42,
  });

  const sameArtistPunjabiParty = track('rec-party-banger', 'Ammy Virk', {
    title: 'Bhangra Club Beat',
    language: 'punjabi',
    genres: ['Punjabi', 'Pop'],
    energy: 0.91,
    tempo: 132,
    valence: 0.86,
    acousticness: 0.08,
    danceability: 0.88,
  });

  const missingFeaturesSameMood = track('rec-missing-meta', 'B Praak', {
    title: 'Dard Dil Emotional',
    language: 'punjabi',
    moodTags: ['sad', 'emotional'],
    genres: ['Punjabi'],
  });

  const crossScore = computeVibeSimilarityScore(emotionalPunjabiSeed, crossLangHindiEmotional);
  const clashScore = computeVibeSimilarityScore(emotionalPunjabiSeed, sameArtistPunjabiParty);
  const missingFeatureScore = computeVibeSimilarityScore(emotionalPunjabiSeed, missingFeaturesSameMood);

  assert.ok(
    crossScore > clashScore + 0.35,
    `Expected emotional Hindi track (${crossScore}) to score much higher than same-artist party track (${clashScore})`
  );
  assert.ok(
    missingFeatureScore > 0.5,
    `Expected missing audio features not to be treated as zero (${missingFeatureScore})`
  );

  const ranked = rankUniversalRecommendations({
    anchorTrack: emotionalPunjabiSeed,
    currentTrack: emotionalPunjabiSeed,
    candidatePool: [sameArtistPunjabiParty, crossLangHindiEmotional, missingFeaturesSameMood],
    strictRelevance: true,
    limit: 3,
  });
  const rankedIds = ranked.map((t) => t.id);
  assert.ok(!rankedIds.includes(sameArtistPunjabiParty.id), 'Same-artist party clash must be rejected');
  assert.ok(rankedIds.includes(crossLangHindiEmotional.id));
  assert.ok(rankedIds.includes(missingFeaturesSameMood.id));
});

test('energetic hip-hop at ~84 BPM does not trigger low-energy penalty and aligns with half/double-time hip-hop', () => {
  const hipHopSeed = track('seed-hiphop', 'Sidhu Moose Wala', {
    title: '295',
    language: 'punjabi',
    genres: ['Hip Hop', 'Punjabi'],
    energy: 0.78,
    tempo: 84,
    valence: 0.56,
    speechiness: 0.26,
    danceability: 0.74,
    acousticness: 0.12,
  });

  const doubleTimeHipHop = track('rec-rap-double', 'Kendrick Lamar', {
    title: 'DNA.',
    language: 'english',
    genres: ['Hip Hop', 'Rap'],
    energy: 0.81,
    tempo: 166,
    valence: 0.52,
    speechiness: 0.31,
    danceability: 0.76,
    acousticness: 0.09,
  });

  const slowBalladSameBpm = track('rec-slow-ballad', 'Atif Aslam', {
    title: 'Tera Hone Laga Hoon Acoustic',
    language: 'hindi',
    genres: ['Romantic', 'Acoustic'],
    energy: 0.29,
    tempo: 84,
    valence: 0.36,
    speechiness: 0.03,
    danceability: 0.44,
    acousticness: 0.78,
  });

  const simRap = scoreVibeSimilarity(hipHopSeed, doubleTimeHipHop);
  const simBallad = scoreVibeSimilarity(hipHopSeed, slowBalladSameBpm);
  assert.ok(simRap > 0.65, `Expected high scoreVibeSimilarity for 84 BPM hip-hop vs 166 BPM rap, got ${simRap}`);
  assert.ok(simRap > simBallad + 0.3, `Expected rap (${simRap}) >> slow ballad (${simBallad})`);

  const univRap = computeVibeSimilarityScore(hipHopSeed, doubleTimeHipHop);
  const univBallad = computeVibeSimilarityScore(hipHopSeed, slowBalladSameBpm);
  assert.ok(univRap > univBallad + 0.35, `Expected universal score rap (${univRap}) >> ballad (${univBallad})`);
});

test('universal recommendations limit same-artist repetition while preserving chill lofi vibe', () => {
  const lofiSeed = track('seed-lofi', 'Lofi Girl', {
    title: 'Midnight Rain Chill Beats',
    language: 'english',
    genres: ['Lo-Fi', 'Chill'],
    energy: 0.25,
    tempo: 74,
    valence: 0.38,
    acousticness: 0.72,
    instrumentalness: 0.84,
  });

  const candidates = [
    track('a1', 'Artist A', { title: 'Chill Rain 1', energy: 0.26, tempo: 75, acousticness: 0.7, instrumentalness: 0.82, moodTags: ['chill'] }),
    track('a2', 'Artist A', { title: 'Chill Rain 2', energy: 0.27, tempo: 76, acousticness: 0.71, instrumentalness: 0.81, moodTags: ['chill'] }),
    track('a3', 'Artist A', { title: 'Chill Rain 3', energy: 0.28, tempo: 77, acousticness: 0.69, instrumentalness: 0.8, moodTags: ['chill'] }),
    track('b1', 'Artist B', { title: 'Mellow Night Study', energy: 0.29, tempo: 72, acousticness: 0.74, instrumentalness: 0.79, moodTags: ['chill'] }),
    track('c1', 'Artist C', { title: 'Quiet Midnight Window', energy: 0.24, tempo: 73, acousticness: 0.76, instrumentalness: 0.83, moodTags: ['chill'] }),
    track('h1', 'Artist Hype', { title: 'Gym Workout EDM', energy: 0.94, tempo: 136, acousticness: 0.04, instrumentalness: 0.05, moodTags: ['party', 'energetic'] }),
  ];

  const ranked = rankUniversalRecommendations({
    anchorTrack: lofiSeed,
    currentTrack: lofiSeed,
    candidatePool: candidates,
    strictRelevance: true,
    limit: 4,
  });

  const artistACount = ranked.filter((t) => t.artist === 'Artist A').length;
  assert.ok(artistACount <= 2, `Expected max 2 tracks from Artist A when alternatives exist, got ${artistACount}`);
  assert.ok(ranked.some((t) => t.id === 'b1'), 'Expected cross-artist chill track b1 to be included');
  assert.ok(!ranked.some((t) => t.id === 'h1'), 'Expected clashing workout EDM track h1 to be excluded');
});

test('quality over quantity: rejects unrelated/unknown/beat-tape tracks instead of padding queue and handles mislabeled Hinglish', () => {
  clearRecommendationDiagnostics();

  const bellaSeed = track('seed-bella', 'Bella, Abhi Kesla', {
    title: 'Zamana Ho Gaya',
    album: 'Zamana Ho Gaya',
    language: 'english', // simulates JioSaavn mislabeling DistroKid Hindi track as english
    genres: ['Hip-Hop/Rap'],
  });

  const matchingDesiHipHop1 = track('rec-king-bella', 'King, Bella', {
    title: 'TERE HO KE',
    album: 'Monopoly Moves',
    language: 'hindi',
    genres: ['Hip-Hop/Rap'],
  });

  const matchingDesiHipHop2 = track('rec-seedhe', 'Seedhe Mauth', {
    title: 'Nanchaku',
    album: 'Nayaab',
    language: 'hindi',
    genres: ['Hip-Hop/Rap'],
    moodTags: ['hip hop'],
  });

  const beatTapeSpam = track('rec-beattape', 'Insanebeatz', {
    title: 'Underground Hip Hop Beat',
    album: 'Boom Bap Beat Tape Vol. 1',
    language: 'english',
    genres: ['Hip-Hop/Rap'],
  });

  const unrelatedEnglish = track('rec-tokyo', 'Teriyaki Boyz', {
    title: 'Tokyo Drift (Fast & Furious)',
    language: 'english',
    genres: ['Soundtrack'],
  });

  const unknownMetadataTrack = track('rec-unknown', 'Random Unknown', {
    title: 'Mystery Untitled Song',
    language: '',
    genre: 'Online Stream',
    genres: [],
  });

  const strictRanked = rankUniversalRecommendations({
    anchorTrack: bellaSeed,
    currentTrack: bellaSeed,
    candidatePool: [
      beatTapeSpam,
      unrelatedEnglish,
      unknownMetadataTrack,
      matchingDesiHipHop1,
      matchingDesiHipHop2,
    ],
    strictRelevance: true,
    limit: 10,
  });

  // Even though limit=10, ONLY the 2 genuinely compatible songs should pass (never padded with the other 3!)
  assert.equal(strictRanked.length, 2);
  assert.deepEqual(
    new Set(strictRanked.map((t) => t.id)),
    new Set([matchingDesiHipHop1.id, matchingDesiHipHop2.id])
  );

  const diags = getRecentRecommendationDiagnostics();
  assert.ok(diags.some((d) => d.candidateId === unrelatedEnglish.id && !d.accepted && Boolean(d.rejectionReason)));
  assert.ok(diags.some((d) => d.candidateId === unknownMetadataTrack.id && !d.accepted && d.tier === 'unknown'));

  // If 0 suitable songs exist in pool, return empty [] cleanly rather than garbage
  const zeroRanked = rankUniversalRecommendations({
    anchorTrack: bellaSeed,
    currentTrack: bellaSeed,
    candidatePool: [beatTapeSpam, unrelatedEnglish, unknownMetadataTrack],
    strictRelevance: true,
    limit: 10,
  });
  assert.equal(zeroRanked.length, 0);

  const matchBeat = evaluateMusicalMatch(bellaSeed, unrelatedEnglish);
  assert.equal(matchBeat.accepted, false);
});

test('soundtrack tracks inherit artist genre and verified yt_radio matches pass strict check', () => {
  const hideSeed = track('seed-hide', 'Juice WRLD', {
    title: 'Hide',
    album: 'Spider-Man: Into the Spider-Verse',
    genre: 'Soundtrack',
    genres: ['Soundtrack', 'Hip-Hop/Rap'],
    language: 'english',
  });

  const righteous = track('rec-righteous', 'Juice WRLD', {
    title: 'Righteous',
    language: 'english',
    genres: ['Hip-Hop/Rap'],
    recommendationOrigin: 'yt_radio',
  });

  const sunflower = track('rec-sunflower', 'Post Malone, Swae Lee', {
    title: 'Sunflower',
    language: 'english',
    genres: ['Hip-Hop/Rap'],
    recommendationOrigin: 'yt_radio',
  });

  const unsupportedRadioPick = track('rec-unverified-radio', 'Unknown Artist', {
    title: 'Unrelated Radio Song',
    genre: 'Unknown',
    genres: [],
    language: 'unknown',
    recommendationOrigin: 'yt_radio',
    sourceLabel: 'YouTube Music Radio',
  });

  const sameArtistWithoutEvidence = track('rec-same-artist-unknown', 'Juice WRLD', {
    title: 'Unverified Same Artist Song',
    genre: 'Unknown',
    genres: [],
    language: 'unknown',
  });

  const bhangraClash = track('rec-bhangra', 'Daler Mehndi', {
    title: 'Tunak Tunak Tun Party Mix',
    language: 'punjabi',
    genres: ['Punjabi', 'Dance'],
    moodTags: ['party', 'energetic'],
  });

  const ranked = rankUniversalRecommendations({
    anchorTrack: hideSeed,
    currentTrack: hideSeed,
    candidatePool: [
      bhangraClash,
      righteous,
      sunflower,
      unsupportedRadioPick,
      sameArtistWithoutEvidence,
    ],
    strictRelevance: true,
    limit: 6,
  });

  const ids = ranked.map((t) => t.id);
  assert.ok(ids.includes(righteous.id), 'Righteous should pass');
  assert.ok(ids.includes(sunflower.id), 'Sunflower should pass');
  assert.ok(!ids.includes(bhangraClash.id), 'Bhangra clash must be rejected');
  assert.ok(
    !ids.includes(unsupportedRadioPick.id),
    'YouTube radio alone must not admit a track with no musical evidence'
  );
  assert.ok(
    !ids.includes(sameArtistWithoutEvidence.id),
    'same artist alone must not admit a track with no musical evidence'
  );
});

test('makeYtGlobalTrack album placeholder Global Music Catalog is not rejected as junk while foreign tracks are filtered', () => {
  const kissSeed = track('apple-song-1705998120', 'Lil Peep', {
    title: 'Kiss',
    album: 'Kiss - Single',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap', 'Alternative'],
    language: 'english',
    tempo: 112,
    energy: 0.56,
  });

  const starShopping = track('yt-star-shopping', 'Lil Peep', {
    title: 'Star Shopping',
    album: 'Global Music Catalog',
    genre: 'Worldwide',
    genres: [],
    language: 'english',
    recommendationOrigin: 'yt_radio',
  });

  const rightHere = track('yt-right-here', 'Lil Peep', {
    title: 'right here',
    album: 'Global Music Catalog',
    genre: 'Music',
    genres: [],
    language: 'english',
    recommendationOrigin: 'yt_radio',
  });

  const tamilClash = track('yt-tamil-clash', 'Anirudh Ravichander', {
    title: 'Hukum Tamil Mass',
    album: 'Global Music Catalog',
    genre: 'Tamil',
    genres: ['Tamil'],
    language: 'tamil',
    recommendationOrigin: 'search',
  });

  const haryanviClash = track('yt-haryanvi-clash', 'Dhanda Nyoliwala', {
    title: 'Russian Bandana Haryanvi Rap',
    album: 'Global Music Catalog',
    genre: 'Haryanvi',
    genres: ['Haryanvi'],
    language: 'haryanvi',
    recommendationOrigin: 'search',
  });

  const spanishClash = track('yt-spanish-clash', 'Bad Bunny', {
    title: 'El Chico de la Canción',
    album: 'Global Music Catalog',
    genre: 'Latin',
    genres: ['Latin'],
    language: 'spanish',
    recommendationOrigin: 'search',
  });

  assert.equal(isAiOrJunkTrack(starShopping), false, 'yt_radio track with Global Music Catalog album must not be treated as junk');

  const ranked = rankUniversalRecommendations({
    anchorTrack: kissSeed,
    currentTrack: kissSeed,
    candidatePool: [tamilClash, haryanviClash, spanishClash, starShopping, rightHere],
    strictRelevance: true,
    limit: 8,
  });

  const ids = ranked.map((t) => t.id);
  assert.ok(ids.includes(starShopping.id), 'Star Shopping should be ranked');
  assert.ok(ids.includes(rightHere.id), 'right here should be ranked');
  assert.ok(!ids.includes(tamilClash.id), 'Tamil clash must be rejected');
  assert.ok(!ids.includes(haryanviClash.id), 'Haryanvi clash must be rejected');
  assert.ok(!ids.includes(spanishClash.id), 'Spanish clash must be rejected');
});

test('original track filters reject covers and clean/slowed edits while preserving real titles and Full HD artwork upgrades', () => {
  assert.equal(
    isCompilationOrJunkVideo('Star Shopping (feat. Dopey) [Lil Peep cover]', 150, 'Flowra', 'Star Shopping Lil Peep'),
    true,
    'Bracketed artist cover knockoffs must be rejected'
  );
  assert.equal(
    isCompilationOrJunkVideo('Save That Shit (clean) - Lil Peep', 229, 'fern°•°•●', 'Save That Shit'),
    true,
    'Clean edit / symbol fan channel must be rejected'
  );
  assert.equal(
    isCompilationOrJunkVideo('Cover Me in Sunshine', 142, 'P!nk, Willow Sage Hart', 'Cover Me in Sunshine'),
    false,
    'Genuine song title containing the word Cover must not be falsely rejected'
  );
  assert.equal(
    isCompilationOrJunkVideo('Mr. Clean', 150, 'Yung Gravy', 'Mr. Clean'),
    false,
    'Genuine song title containing Clean must not be falsely rejected'
  );

  assert.equal(
    upgradeArtworkUrl('https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/11/22/33/cover/100x100bb.jpg'),
    'https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/11/22/33/cover/1200x1200bb.jpg'
  );
  assert.equal(
    upgradeArtworkUrl('http://c.saavncdn.com/123/art-150x150.jpg'),
    'https://c.saavncdn.com/123/art-500x500.jpg'
  );
  assert.deepEqual(
    getArtworkFallbackUrls('https://i.ytimg.com/vi/NARhyydu5X8/hqdefault.jpg').slice(0, 4),
    [
      'https://i.ytimg.com/vi/NARhyydu5X8/maxresdefault.jpg',
      'https://i.ytimg.com/vi/NARhyydu5X8/hq720.jpg',
      'https://i.ytimg.com/vi/NARhyydu5X8/sddefault.jpg',
      'https://i.ytimg.com/vi/NARhyydu5X8/hqdefault.jpg',
    ]
  );
});

test('SongProfile & taxonomy engine dynamically match Eazy-E "It\'s On" with West Coast Gangsta Rap / G-Funk and keep unknown fields unavailable', () => {
  const eazySeed = track('seed-its-on', 'Eazy-E', {
    title: "It's On",
    album: "It's On (Dr. Dre) 187um Killa",
    genre: 'Gangsta Rap',
    genres: ['Gangsta Rap', 'West Coast Hip-Hop', 'Hip-Hop/Rap'],
    releaseYear: 1993,
    language: 'english',
  });

  const profile = buildSongProfile(eazySeed);
  assert.equal(profile.era.value, '1990s');
  assert.equal(profile.regionalScene.value, 'west_coast_us');
  assert.ok(profile.subgenres.value?.includes('gangsta rap'));
  assert.ok(profile.subgenres.value?.includes('west coast hip-hop'));
  assert.equal(profile.audioFeatures.tempo.source, 'unavailable');
  assert.equal(profile.audioFeatures.tempo.value, null);

  const gFunkMatch = track('rec-gfunk', 'Warren G', {
    title: 'Regulate',
    genre: 'G-Funk',
    genres: ['G-Funk', 'West Coast Hip-Hop'],
    releaseYear: 1994,
    language: 'english',
    energy: 0.72,
    tempo: 95,
  });

  const ninetiesWest = track('rec-west90s', 'Dr. Dre', {
    title: 'Nuthin But a G Thang',
    genre: 'West Coast Hip-Hop',
    genres: ['West Coast Hip-Hop', 'Gangsta Rap'],
    releaseYear: 1992,
    language: 'english',
  });

  const modernPopClash = track('rec-pop', 'Taylor Swift', {
    title: 'Cruel Summer',
    genre: 'Synth-Pop',
    genres: ['Pop', 'Synth-Pop'],
    releaseYear: 2019,
    language: 'english',
    moodTags: ['happy', 'party'],
  });

  const taxGFunk = compareMusicalTaxonomy(profile, buildSongProfile(gFunkMatch));
  assert.equal(taxGFunk.exactSubgenreMatch || taxGFunk.adjacentSubgenreMatch, true);

  const rankedAuto = rankUniversalRecommendations({
    anchorTrack: eazySeed,
    currentTrack: eazySeed,
    candidatePool: [modernPopClash, ninetiesWest, gFunkMatch],
    recommendationMode: 'auto_queue',
    strictRelevance: true,
    limit: 6,
  });
  const ids = rankedAuto.map((t) => t.id);
  assert.ok(ids.includes(ninetiesWest.id), '90s West Coast Gangsta Rap should qualify');
  assert.ok(ids.includes(gFunkMatch.id), 'Adjacent G-Funk from same era should qualify');
  assert.ok(!ids.includes(modernPopClash.id), 'Unrelated modern Synth-Pop must be rejected');
});
test('canonical track deduplication merges cross-provider duplicates safely while keeping distinct versions separate', () => {
  const saavnOrig = track('saavn-abc', 'Daft Punk', {
    title: 'Get Lucky (feat. Pharrell Williams)',
    duration: 248,
  });
  const ytOrig = track('yt-xyz', 'Daft Punk', {
    title: 'Daft Punk - Get Lucky (Official Audio) ft. Pharrell Williams',
    duration: 251,
  });
  // Actually normalized title without 'Daft Punk -' vs with same base: check identical base titles across providers
  const saavnCleanBase = track('saavn-lucky', 'Daft Punk', {
    title: 'Instant Crush (feat. Julian Casablancas)',
    duration: 337,
  });
  const appleSameBase = track('apple-song-999', 'Daft Punk', {
    title: 'Instant Crush (feat. Julian Casablancas) [Official Audio]',
    duration: 339,
  });
  const remixVersion = track('yt-remix-lucky', 'Daft Punk', {
    title: 'Instant Crush (Club Remix)',
    duration: 340,
  });
  const liveVersion = track('yt-live-lucky', 'Daft Punk', {
    title: 'Instant Crush (Live at Coachella)',
    duration: 342,
  });
  const acousticVersion = track('yt-acoustic-lucky', 'Daft Punk', {
    title: 'Instant Crush (Acoustic)',
    duration: 215,
  });

  assert.equal(areCanonicalDuplicates(saavnCleanBase, appleSameBase), true);
  assert.equal(areCanonicalDuplicates(saavnCleanBase, remixVersion), false);
  assert.equal(areCanonicalDuplicates(saavnCleanBase, liveVersion), false);
  assert.equal(areCanonicalDuplicates(saavnCleanBase, acousticVersion), false);
  assert.equal(buildCanonicalIdentity(saavnOrig).version, 'original');
  assert.equal(buildCanonicalIdentity(ytOrig).version, 'original');

  const deduped = dedupeCanonicalTracks([saavnCleanBase, appleSameBase, remixVersion, liveVersion, acousticVersion]);
  assert.deepEqual(
    deduped.map((t) => t.id),
    [saavnCleanBase.id, remixVersion.id, liveVersion.id, acousticVersion.id]
  );
});

test('UserTasteModel never penalizes an entire genre/artist from a single skip and rewards completions, likes, and manual queue adds', () => {
  let taste = createEmptyTasteModel();
  const trackOne = track('t-rock-1', 'Tame Impala', {
    title: 'Let It Happen',
    genre: 'Alternative Rock',
    genres: ['Alternative Rock', 'Indie Rock'],
    releaseYear: 2015,
    language: 'english',
  });
  const trackTwo = track('t-rock-2', 'Foster The People', {
    title: 'Helena Beat',
    genre: 'Indie Rock',
    genres: ['Indie Rock', 'Alternative Rock'],
    releaseYear: 2011,
    language: 'english',
  });

  // Single early skip must not penalize Indie/Alternative Rock or the artist
  taste = applyTasteInteraction(taste, trackOne, 'skip', {
    listenedSeconds: 10,
    durationSeconds: 240,
    now: 1000,
  });
  assert.equal(taste.artists['tame impala']?.affinity ?? 0, 0);
  assert.equal(taste.subgenres['alternative rock']?.affinity ?? 0, 0);

  // Full completion + like + manual queue add creates strong positive preference
  taste = applyTasteInteraction(taste, trackTwo, 'play_completed', {
    listenedSeconds: 200,
    durationSeconds: 210,
    now: 2000,
  });
  taste = applyTasteInteraction(taste, trackTwo, 'like', { now: 2100 });
  taste = applyTasteInteraction(taste, trackTwo, 'manual_queue_add', { now: 2200 });

  const alignment = evaluateTasteAlignment(buildSongProfile(trackTwo), taste, undefined, 2500);
  assert.ok(alignment.score > 0.35);
  assert.equal(alignment.hasStrongPositiveAffinity, true);
  assert.equal(alignment.isRepeatedlySkipped, false);
});

test('universal engine supports diverse genres (Electronic, Classical/Sufi, Jazz, Metal) & separates Auto Queue from Song Radio', () => {
  const deepHouseSeed = track('seed-house', 'Disclosure', {
    title: 'Latch',
    genre: 'Deep House',
    genres: ['Deep House', 'Electronic'],
    releaseYear: 2012,
    energy: 0.74,
    danceability: 0.78,
    tempo: 122,
    language: 'english',
  });

  const houseMatch = track('cand-house', 'Kaytranada', {
    title: '10%',
    genre: 'Deep House',
    genres: ['Deep House', 'Electronic'],
    releaseYear: 2019,
    energy: 0.78,
    danceability: 0.82,
    tempo: 118,
    language: 'english',
  });

  const sameArtistTrack = track('cand-same-disclosure', 'Disclosure', {
    title: 'Omen',
    genre: 'Deep House',
    genres: ['Deep House', 'Electronic'],
    releaseYear: 2015,
    energy: 0.71,
    danceability: 0.74,
    tempo: 120,
    language: 'english',
  });

  const adjacentSynth = track('cand-synth', 'CHVRCHES', {
    title: 'The Mother We Share',
    genre: 'Synth-Pop',
    genres: ['Synth-Pop', 'Pop'],
    releaseYear: 2013,
    energy: 0.76,
    danceability: 0.68,
    tempo: 120,
    language: 'english',
  });

  const metalClash = track('cand-metal', 'Metallica', {
    title: 'Master of Puppets',
    genre: 'Heavy Metal',
    genres: ['Heavy Metal', 'Metal'],
    releaseYear: 1986,
    energy: 0.92,
    acousticness: 0.01,
    tempo: 212,
    language: 'english',
  });

  const autoQueueRecs = rankUniversalRecommendations({
    anchorTrack: deepHouseSeed,
    currentTrack: deepHouseSeed,
    candidatePool: [metalClash, adjacentSynth, sameArtistTrack, houseMatch],
    recommendationMode: 'auto_queue',
    strictRelevance: true,
    limit: 5,
  });

  const songRadioRecs = rankUniversalRecommendations({
    anchorTrack: deepHouseSeed,
    currentTrack: deepHouseSeed,
    candidatePool: [metalClash, adjacentSynth, sameArtistTrack, houseMatch],
    recommendationMode: 'song_radio',
    strictRelevance: true,
    limit: 5,
  });

  assert.ok(!autoQueueRecs.some((t) => t.id === metalClash.id), 'Heavy Metal must not enter Deep House Auto Queue');
  assert.ok(!songRadioRecs.some((t) => t.id === metalClash.id), 'Heavy Metal must not enter Deep House Song Radio');
  assert.ok(songRadioRecs.some((t) => t.id === adjacentSynth.id), 'Song Radio should include compatible adjacent Synth-Pop');

  const learned = learnArtistKnowledgeFromTracks([houseMatch, deepHouseSeed]);
  assert.ok(learned.some((r) => r.artistKey === 'disclosure' && r.subgenres.includes('deep house')));
});

test('universal engine rejects stock royalty-free tracks literally titled as genres (e.g., "Alternative Rock", "Deep House")', () => {
  const tameSeed = track('seed-tame', 'Tame Impala', {
    title: 'Let It Happen',
    genre: 'Alternative Rock',
    genres: ['Alternative Rock', 'Psychedelic Pop'],
    releaseYear: 2015,
    energy: 0.72,
    tempo: 125,
    language: 'english',
  });

  const stockGenreTitle = track('junk-alt-rock', 'MrClaps, Alec Koff', {
    title: 'Alternative Rock',
    genre: 'Alternative Rock',
    genres: ['Alternative Rock'],
    releaseYear: 2022,
    language: 'english',
  });

  const stockInfraction = track('junk-infraction', 'Infraction Music', {
    title: 'Sport Rock Background',
    album: 'Workout Gym Rock',
    genre: 'Alternative Rock',
    language: 'english',
  });

  const stockDeepHouse = track('junk-deep-house', 'Tropical House Music', {
    title: 'Bad Times (Deep House)',
    genre: 'Deep House',
    language: 'english',
  });

  const legitAltTrack = track('legit-mgmt', 'MGMT', {
    title: 'Little Dark Age',
    genre: 'Alternative Rock',
    genres: ['Alternative Rock', 'Synth-Pop'],
    releaseYear: 2017,
    energy: 0.75,
    tempo: 97,
    language: 'english',
  });

  const radioRecs = rankUniversalRecommendations({
    anchorTrack: tameSeed,
    currentTrack: tameSeed,
    candidatePool: [stockGenreTitle, stockInfraction, stockDeepHouse, legitAltTrack],
    recommendationMode: 'song_radio',
    strictRelevance: true,
    limit: 5,
  });

  assert.ok(!radioRecs.some((t) => t.id === stockGenreTitle.id), 'Literal "Alternative Rock" stock track must be rejected');
  assert.ok(!radioRecs.some((t) => t.id === stockInfraction.id), 'Royalty-free Infraction Music track must be rejected');
  assert.ok(!radioRecs.some((t) => t.id === stockDeepHouse.id), 'Literal Deep House stock track must be rejected');
  assert.ok(radioRecs.some((t) => t.id === legitAltTrack.id), 'Legitimate MGMT track must pass Song Radio');
});

test('metadata enrichment requires exact normalized track title and artist credits', () => {
  assert.equal(artistMatchesCredit('Juice WRLD', ['Juice WRLD']), true);
  assert.equal(artistMatchesCredit('KR$NA', ['KRSNA']), true);
  assert.equal(artistMatchesCredit('Shubh', ['Shubh - Topic']), true);
  assert.equal(artistMatchesCredit('The Kid Laroi', ['The Kid']), false);
  assert.equal(artistMatchesCredit('Lyrical Lemonade', ['Juice WRLD']), false);
  assert.equal(artistMatchesCredit('Unknown Artist', ['Any Artist']), false);

  assert.equal(metadataTitlesMatch('Robbery (Official Audio)', 'Robbery'), true);
  assert.equal(metadataTitlesMatch('LV', 'LV'), true);
  assert.equal(metadataTitlesMatch('Robbery', 'Robber'), false);
  assert.equal(metadataTitlesMatch('LV', 'Love Yourself'), false);
  assert.equal(metadataTitlesMatch('Robbery (Remix)', 'Robbery'), false);
  assert.equal(metadataTitlesMatch('Robbery (Acoustic)', 'Robbery'), false);
  assert.equal(metadataTitlesMatch('Robbery (Remix)', 'Robbery (Official Remix Audio)'), true);
});

test('AI music markers and the user-reported Memiixyz artist are blocked from queue candidates', () => {
  assert.equal(
    isAiOrJunkTrack(track('ai-suno', 'Unknown Artist', { title: 'Night Drive', sourceLabel: 'Suno AI generated' })),
    true
  );
  assert.equal(
    isAiOrJunkTrack(track('ai-mureka', 'Mureka', { title: 'Dafan', format: 'Mureka AI' })),
    true
  );
  assert.equal(isAiOrJunkTrack(track('reported-dafan', 'Memiixyz', { title: 'DAFAN' })), true);
  assert.equal(isAiOrJunkTrack(track('real-kalam-ink', 'Kalam Ink', { title: 'AFSOOS' })), false);
});

test('extractCleanSongTitle extracts only clean song names from messy multi-pipe/artist/promo YouTube titles idempotently', () => {
  assert.equal(
    extractCleanSongTitle('Boom Shaka (Official Music Video) | KR$NA | Dhanda Nyoliwala', 'KRSNA'),
    'Boom Shaka'
  );
  assert.equal(
    extractCleanSongTitle(
      'UP TO U | Dhanda Nyoliwala | New Rap Song 2022 | FarArmy Productions',
      'FarArmy Productions and Dhanda Nyoliwala'
    ),
    'UP TO U'
  );
  assert.equal(
    extractCleanSongTitle(
      'Dhanda Nyoliwala - Russian Bandana (Music Video) | Deepesh Goyal | VYRL Haryanvi',
      'Dhanda Nyoliwala'
    ),
    'Russian Bandana'
  );
  assert.equal(
    extractCleanSongTitle(
      'Dhanda Nyoliwala - Russian Bandana (Music Video) | Deepesh Goyal | VYRL Haryanvi',
      'VYRL Haryanvi'
    ),
    'Russian Bandana'
  );
  assert.equal(
    extractCleanSongTitle('Eazy-E - Boyz-n-the-Hood', 'Creative Hip-Hop'),
    'Boyz-n-the-Hood'
  );
  assert.equal(
    extractCleanSongTitle('Drake | One Dance | Lyrics', 'Drake Media'),
    'One Dance'
  );
  assert.equal(
    extractCleanSongTitle(
      'Russian Bandana (3D AUDIO) - Dhanda Nyoliwala | Haryanvi Song',
      '3D Music'
    ),
    'Russian Bandana'
  );
  assert.equal(extractCleanSongTitle('Tame Impala - Let It Happen (Official Audio)', 'Tame Impala'), 'Let It Happen');
  assert.equal(extractCleanSongTitle('1-800-273-8255', 'Logic'), '1-800-273-8255');
  assert.equal(extractCleanSongTitle('Boom Shaka', 'KRSNA'), 'Boom Shaka');
});

test('vibe follows the sound, and a missing language is not treated as English', () => {
  const upbeat = track('Dil Dhadakne Do', 'Singer', {
    energy: 0.88,
    danceability: 0.78,
    valence: 0.8,
    acousticness: 0.05,
  });
  assert.equal(inferTrackVibe(upbeat), 'party_hype');
  assert.notEqual(inferTrackVibe(track('Banjara', 'Ram Sampath')), 'devotional_sufi');

  const seed = track('Tum Hi Ho', 'Arijit Singh', { language: 'hindi', genres: ['Bollywood'] });
  const unlabelled = track('Channa Mereya', 'Arijit Singh', {
    album: '',
    genre: 'Worldwide',
    recommendationOrigin: 'yt_radio',
  });
  assert.equal(evaluateMusicalMatch(seed, unlabelled).accepted, true);
});

test('explicit A x B collaborations split while preserving artist names containing X', () => {
  assert.deepEqual(splitArtistCreditsList('X Ambassadors', { includeWith: true }), [
    'X Ambassadors',
  ]);
  assert.deepEqual(splitArtistCreditsList('Lil Nas X', { includeWith: true }), ['Lil Nas X']);
  assert.deepEqual(
    splitArtistCreditsList('Lil Nas X feat. Billy Ray Cyrus', { includeWith: true }),
    ['Lil Nas X', 'Billy Ray Cyrus']
  );
  assert.deepEqual(
    splitArtistCreditsList('Drake feat. X Ambassadors', { includeWith: true }),
    ['Drake', 'X Ambassadors']
  );
  assert.deepEqual(
    splitArtistCreditsList('Drake x Future', { includeWith: true }),
    ['Drake', 'Future']
  );
  assert.deepEqual(
    splitArtistCreditsList('X Ambassadors x Tom Morello', { includeWith: true }),
    ['X Ambassadors', 'Tom Morello']
  );
  assert.deepEqual(
    splitArtistCreditsList('Tom Morello x X Ambassadors', { includeWith: true }),
    ['Tom Morello', 'X Ambassadors']
  );

  assert.equal(normalizeArtistKey('X Ambassadors'), 'x ambassadors');
  assert.equal(normalizeArtistKey('X Ambassadors x Tom Morello'), 'x ambassadors');
  assert.equal(normalizeArtistKey('Drake x Future'), 'drake');
  assert.equal(normalizeArtistKey('Lil Nas X'), 'lil nas x');
  assert.equal(normalizeArtistKey('Lil Nas X feat. Billy Ray Cyrus'), 'lil nas x');

  assert.deepEqual(splitArtistCredits('X Ambassadors'), {
    primary: 'x ambassadors',
    featured: [],
  });
  assert.deepEqual(splitArtistCredits('Drake x Future'), {
    primary: 'drake',
    featured: ['future'],
  });
  assert.deepEqual(splitArtistCredits('X Ambassadors x Tom Morello'), {
    primary: 'x ambassadors',
    featured: ['tom morello'],
  });

  const xAmbTrack = track('renegades-saavn', 'X Ambassadors', {
    title: 'Renegades',
    duration: 195,
  });
  const ambassadorsFake = track('ambassadors-other', 'The Ambassadors', {
    title: 'Renegades',
    duration: 195,
  });
  assert.equal(buildCanonicalIdentity(xAmbTrack).primaryArtist, 'x ambassadors');
  assert.equal(areCanonicalDuplicates(xAmbTrack, ambassadorsFake), false);
  assert.equal(
    areCanonicalDuplicates(
      track('collab-x', 'Drake x Future', { title: 'Jumpman', duration: 205 }),
      track('collab-comma', 'Drake, Future', { title: 'Jumpman', duration: 205 })
    ),
    true
  );

  const filtered = filterOfficialArtistTracks(
    [
      track('xa-hit', 'X Ambassadors', { title: 'Unsteady', duration: 193 }),
      track('unrelated-amb', 'Ambassadors Choir', { title: 'Unsteady', duration: 193 }),
    ],
    'X Ambassadors'
  );
  assert.deepEqual(
    filtered.map((item) => item.id),
    ['xa-hit']
  );
});

test('keeps English trap seed free of Hindi/Punjabi tracks even with matching ReccoBeats features, and prevents same-artist streaks', () => {
  const exclamationSeed = track('trippie-exclamation', 'Trippie Redd', {
    title: '!',
    album: '!',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
    language: '',
    energy: 0.68,
    tempo: 132,
    valence: 0.41,
  });

  const travisMatch = track('travis-goosebumps', 'Travis Scott', {
    title: 'goosebumps',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
    language: 'english',
    energy: 0.72,
    tempo: 130,
    valence: 0.43,
  });

  const juiceMatch = track('juice-robbery', 'Juice WRLD', {
    title: 'Robbery',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
    language: 'english',
    energy: 0.69,
    tempo: 130,
    valence: 0.42,
  });

  const shubhPunjabi = track('shubh-supreme', 'SHUBH', {
    title: 'Supreme',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
    language: 'punjabi',
    energy: 0.71,
    tempo: 131,
    valence: 0.44,
  });

  const kalamAlvida = track('kalam-alvida', 'Kalam Ink', {
    title: 'Alvida',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
    language: '',
    energy: 0.67,
    tempo: 130,
    valence: 0.4,
  });

  const aniketDooriyaan = track('aniket-dooriyaan', 'Aniket Raturi', {
    title: 'Dooriyaan',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
    language: '',
    energy: 0.66,
    tempo: 130,
    valence: 0.41,
  });

  const englishRanked = rankUniversalRecommendations({
    anchorTrack: exclamationSeed,
    currentTrack: exclamationSeed,
    candidatePool: [shubhPunjabi, kalamAlvida, aniketDooriyaan, travisMatch, juiceMatch],
    strictRelevance: true,
    limit: 8,
  });
  const engIds = englishRanked.map((t) => t.id);
  assert.ok(engIds.includes(travisMatch.id), 'English Travis Scott match should be kept');
  assert.ok(engIds.includes(juiceMatch.id), 'English Juice WRLD match should be kept');
  assert.ok(!engIds.includes(shubhPunjabi.id), 'Punjabi track must not leak into English trap queue');
  assert.ok(!engIds.includes(kalamAlvida.id), 'Hindi track Alvida must not leak into English trap queue');
  assert.ok(!engIds.includes(aniketDooriyaan.id), 'Hindi track Dooriyaan must not leak into English trap queue');

  // Screenshot 3 regression: seed artist (Kalam Ink) + yt_radio Hindi rap artists must never produce 4 same-artist tracks
  const kalamSeed = track('kalam-fame-talks', 'KALAM INK', {
    title: 'Fame Talks',
    album: 'Kold World',
    genre: 'Hindi',
    genres: ['Hindi', 'Hip-Hop'],
    language: 'hindi',
  });
  const ki1 = track('ki-1', 'KALAM INK', { title: 'Industry Talks', language: 'hindi', genres: ['Hindi', 'Hip-Hop'] });
  const ki2 = track('ki-2', 'Kalam Ink', { title: 'YES WE CAN', language: 'hindi', genres: ['Hindi', 'Hip-Hop'] });
  const ki3 = track('ki-3', 'Kalam Ink', { title: 'TERI YAAD', language: 'hindi', genres: ['Hindi', 'Hip-Hop'], recommendationOrigin: 'yt_radio' });
  const ki4 = track('ki-4', 'Kalam Ink', { title: 'KALI RAAT', language: 'hindi', genres: ['Hindi', 'Hip-Hop'] });
  const krsnaAlt = track('krsna-alt', 'KR$NA', { title: 'No Cap', language: 'hindi', genre: 'Hindi', genres: ['Hindi'], recommendationOrigin: 'yt_radio' });
  const seedheAlt = track('seedhe-alt', 'Seedhe Maut', { title: 'Nanchaku', language: 'hindi', genre: 'Hindi', genres: ['Hindi'], recommendationOrigin: 'yt_radio' });

  const hindiRanked = rankUniversalRecommendations({
    anchorTrack: kalamSeed,
    currentTrack: kalamSeed,
    candidatePool: [ki1, ki2, ki3, ki4, krsnaAlt, seedheAlt],
    strictRelevance: true,
    limit: 6,
  });
  const kalamCount = hindiRanked.filter((t) => t.artist.toLowerCase().includes('kalam')).length;
  assert.ok(kalamCount <= 1, `Seed artist Kalam Ink must be capped to at most 1 upcoming pick, got ${kalamCount}`);
  assert.ok(hindiRanked.some((t) => t.id === krsnaAlt.id), 'Related Hindi rap artist KR$NA yt_radio pick should pass');
  assert.ok(hindiRanked.some((t) => t.id === seedheAlt.id), 'Related Hindi rap artist Seedhe Maut yt_radio pick should pass');

  // If 1 Kalam Ink track is already queued upcoming, top-up must NOT add another Kalam Ink track
  const topUp = rankUniversalRecommendations({
    anchorTrack: kalamSeed,
    currentTrack: kalamSeed,
    existingUpcomingTracks: [ki1],
    candidatePool: [ki2, ki3, krsnaAlt],
    strictRelevance: true,
    limit: 4,
  });
  assert.ok(!topUp.some((t) => t.artist.toLowerCase().includes('kalam')), 'Top-up must respect already-queued Kalam Ink count');
});

test('Apple/YouTube Radio Hip-Hop tracks without ReccoBeats populate queue for Kanye West "True Love" while still rejecting Unknown/Hindi clashes', () => {
  const trueLoveSeed = track('apple-song-true-love', 'Kanye West', {
    title: 'True Love',
    album: 'True Love',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
    language: '',
    sourceLabel: 'Official Global Catalog',
  });

  const appleMoon = track('apple-song-moon', 'Don Toliver', {
    title: 'Moon',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap', 'Pop'],
    language: '',
    sourceLabel: 'Official Global Catalog',
  });

  const ytPraiseGod = track('yt-praise-god', 'Baby Keem', {
    title: 'Praise God',
    album: 'Global Music Catalog',
    genre: 'Worldwide',
    genres: ['Hip-Hop/Rap'],
    language: '',
    recommendationOrigin: 'yt_radio',
  });

  const hindiLeak = track('yt-hindi-leak', 'Kalam Ink', {
    title: 'Alvida',
    album: 'Global Music Catalog',
    genre: 'Worldwide',
    genres: [],
    language: '',
    recommendationOrigin: 'yt_radio',
  });

  const ranked = rankUniversalRecommendations({
    anchorTrack: trueLoveSeed,
    currentTrack: trueLoveSeed,
    candidatePool: [appleMoon, ytPraiseGod, hindiLeak],
    strictRelevance: true,
    limit: 8,
  });

  const ids = ranked.map((t) => t.id);
  assert.ok(ids.includes(appleMoon.id), 'Apple Music Hip-Hop/Rap track should qualify without ReccoBeats');
  assert.ok(ids.includes(ytPraiseGod.id), 'Enriched YouTube Radio Hip-Hop track should qualify');
  assert.ok(!ids.includes(hindiLeak.id), 'Hindi track must remain rejected for Kanye West True Love');
});

test('Jasiah "FDD" rejects unverified YT Radio pop hits (Ed Sheeran, Justin Bieber, DJ Snake) and favors matching-era rap', () => {
  const fddSeed = track('apple-song-jasiah-fdd', 'Jasiah', {
    title: 'FDD',
    album: 'Jasiah I Am',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
    releaseYear: 2019,
    energy: 0.86,
    tempo: 148,
    sourceLabel: 'Official Global Catalog',
  });

  const shapeOfYou = track('yt-shape-of-you', 'Ed Sheeran', {
    title: 'Shape of You',
    album: 'Global Music Catalog',
    genre: 'Worldwide',
    genres: [],
    recommendationOrigin: 'yt_radio',
  });

  const intentions = track('yt-intentions', 'Justin Bieber', {
    title: 'Intentions',
    genre: 'Pop',
    genres: ['Pop', 'R&B/Soul'],
    recommendationOrigin: 'yt_radio',
  });

  const letMeLoveYou = track('yt-let-me-love-you', 'DJ Snake', {
    title: 'Let Me Love You',
    genre: 'Dance',
    genres: ['Dance', 'Electronic'],
    recommendationOrigin: 'yt_radio',
  });

  const fiftyOld = track('yt-in-da-club', '50 Cent', {
    title: 'In Da Club',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
    releaseYear: 2003,
    tempo: 90,
    energy: 0.71,
    recommendationOrigin: 'yt_radio',
  });

  const denzelMatch = track('apple-denzel', 'Denzel Curry', {
    title: 'ULT',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
    releaseYear: 2016,
    energy: 0.84,
    tempo: 145,
    sourceLabel: 'Official Global Catalog',
  });

  const skiMatch = track('apple-ski', 'Ski Mask the Slump God', {
    title: 'Foot Fungus',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
    releaseYear: 2018,
    energy: 0.78,
    tempo: 138,
    sourceLabel: 'Official Global Catalog',
  });

  const ranked = rankUniversalRecommendations({
    anchorTrack: fddSeed,
    currentTrack: fddSeed,
    candidatePool: [shapeOfYou, intentions, letMeLoveYou, fiftyOld, denzelMatch, skiMatch],
    strictRelevance: true,
    limit: 6,
  });

  const ids = ranked.map((t) => t.id);
  assert.ok(!ids.includes(shapeOfYou.id), 'Unenriched YT Radio Ed Sheeran Pop must be rejected');
  assert.ok(!ids.includes(intentions.id), 'Justin Bieber Pop must be rejected for Jasiah FDD');
  assert.ok(!ids.includes(letMeLoveYou.id), 'DJ Snake Dance/Electronic must be rejected for Jasiah FDD');
  assert.ok(ids.includes(denzelMatch.id), 'Modern energetic rap peer Denzel Curry should qualify');
  assert.ok(ids.includes(skiMatch.id), 'Modern energetic rap peer Ski Mask should qualify');
  if (ids.includes(fiftyOld.id)) {
    assert.ok(
      ids.indexOf(denzelMatch.id) < ids.indexOf(fiftyOld.id),
      'Same-era high-energy trap must outrank 2003 90 BPM G-Funk'
    );
  }
});

test('hybrid Alternative seed ("JASIAH - IMAGINATION") without ReccoBeats still queues same-artist and trap/hip-hop peers instead of empty', () => {
  const imaginationSeed = track('apple-song-imagination', 'JASIAH', {
    title: 'IMAGINATION',
    album: '3',
    genre: 'Alternative',
    genres: ['Alternative'],
    language: '',
    sourceLabel: 'Official Global Catalog',
  });

  const jasiahFdd = track('apple-song-fdd', 'Jasiah', {
    title: 'FDD',
    album: 'Jasiah I Am',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
    language: '',
    sourceLabel: 'Official Global Catalog',
  });

  const denzelPeer = track('apple-song-denzel', 'Denzel Curry', {
    title: 'CLOUT COBAIN',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
    language: '',
    sourceLabel: 'Official Global Catalog',
  });

  const hindiClash = track('saavn-hindi-imagination-clash', 'Arijit Singh', {
    title: 'Kesariya',
    genre: 'Hindi',
    genres: ['Hindi'],
    language: 'hindi',
  });

  const ranked = rankUniversalRecommendations({
    anchorTrack: imaginationSeed,
    currentTrack: imaginationSeed,
    candidatePool: [hindiClash, jasiahFdd, denzelPeer],
    strictRelevance: true,
    limit: 6,
  });

  const ids = ranked.map((t) => t.id);
  assert.ok(ids.includes(jasiahFdd.id), 'Same-artist Hip-Hop/Rap track should qualify for Alternative seed');
  assert.ok(ids.includes(denzelPeer.id), 'Hip-Hop/Rap peer should qualify for hybrid Alternative seed');
  assert.ok(!ids.includes(hindiClash.id), 'Unrelated Hindi track must stay blocked');
});


test('blocks rap instrumentals, beatmaker uploads, and kids songs across junk filters', () => {
  const futureInstrumental = track('audius-future-inst', 'Zws Beats', {
    title: 'Future (Rap Instrumental)',
    album: 'One Second (Rap Instrumental)',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
  });
  const beatmakerOfficial = track('audius-zws-official', 'Zws Beats Official', {
    title: 'One Second',
    genre: 'Hip-Hop/Rap',
  });
  const beatmakerTypo = track('audius-zws-beeats', 'Zws Beeats', {
    title: 'Dark Trap Loop',
    genre: 'Hip-Hop/Rap',
  });
  const abcKids = track('yt-abc-kids', 'TickleCake', {
    title: 'ABC Song for Kids',
    album: 'Global Music Catalog',
    genre: 'Worldwide',
  });
  const legitFuture = track('apple-future-mask-off', 'Future', {
    title: 'Mask Off',
    album: 'FUTURE',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
  });

  assert.equal(isAiOrJunkTrack(futureInstrumental), true);
  assert.equal(isAiOrJunkTrack(beatmakerOfficial), true);
  assert.equal(isAiOrJunkTrack(beatmakerTypo), true);
  assert.equal(isAiOrJunkTrack(abcKids), true);
  assert.equal(
    isCompilationOrJunkVideo(abcKids.title, abcKids.duration, abcKids.artist, ''),
    true
  );
  assert.equal(
    isCompilationOrJunkVideo(futureInstrumental.title, futureInstrumental.duration, futureInstrumental.artist, ''),
    true
  );
  assert.equal(isAiOrJunkTrack(legitFuture), false);
});

test('keeps Punjabi/Haryanvi/Hindi artists with English titles out of English Hip-Hop Smart Shuffle while keeping Hanumankind', () => {
  const kanyeSeed = track('apple-kanye-true-love', 'Kanye West', {
    title: 'True Love',
    album: 'Donda 2',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
    language: 'punjabi',
    sourceLabel: 'Official Global Catalog',
  });

  const shubhOneLove = track('apple-song-shubh-one-love', 'Shubh', {
    title: 'One Love',
    album: 'One Love - Single',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
    language: '',
    sourceLabel: 'Official Global Catalog',
  });

  const moosewala295 = track('apple-song-smw-295', 'Sidhu Moose Wala', {
    title: '295',
    album: 'Moosetape',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
    language: '',
    sourceLabel: 'Official Global Catalog',
  });

  const sadhuLife = track('saavn-sandeep-sadhu', 'Sandeep Pandit Rohtakiya', {
    title: 'Sadhu Life',
    genre: 'Haryanvi',
    language: 'haryanvi',
  });

  const eightParche = track('saavn-8-parche', 'Baani Sandhu, Gur Sidhu', {
    title: '8 Parche',
    genre: 'Punjabi',
    language: 'punjabi',
  });

  const hanumankind = track('apple-song-big-dawgs', 'Hanumankind', {
    title: 'Big Dawgs',
    album: 'Big Dawgs - Single',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
    language: '',
    sourceLabel: 'Official Global Catalog',
  });

  const juicePeer = track('apple-song-lucid', 'Juice WRLD', {
    title: 'Lucid Dreams',
    album: 'Goodbye & Good Riddance',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
    language: '',
    sourceLabel: 'Official Global Catalog',
  });

  assert.equal(hasWesternLanguageContradiction(kanyeSeed), true);
  assert.equal(detectKnownIndicArtistLanguage('Shubh'), 'pa');
  assert.equal(inferLanguageCode('Sidhu Moose Wala'), 'pa');
  assert.equal(inferLanguageCode('Hanumankind'), 'en');

  const ranked = rankUniversalRecommendations({
    anchorTrack: kanyeSeed,
    currentTrack: kanyeSeed,
    candidatePool: [shubhOneLove, moosewala295, sadhuLife, eightParche, hanumankind, juicePeer],
    strictRelevance: true,
    limit: 6,
  });

  const ids = ranked.map((t) => t.id);
  assert.ok(!ids.includes(shubhOneLove.id), 'Shubh - One Love must NOT leak into Kanye West English rap queue');
  assert.ok(!ids.includes(moosewala295.id), 'Sidhu Moose Wala - 295 must NOT leak into Kanye West queue');
  assert.ok(!ids.includes(sadhuLife.id), 'Sandeep Pandit Haryanvi track must NOT leak into Kanye West queue');
  assert.ok(!ids.includes(eightParche.id), '8 Parche must NOT leak into Kanye West queue');
  assert.ok(ids.includes(hanumankind.id), 'English rap track Hanumankind - Big Dawgs should qualify');
  assert.ok(ids.includes(juicePeer.id), 'Western rap peer Juice WRLD should qualify');
});

test('heals poisoned IndexedDB ArtistKnowledge records for Western English artists', () => {
  const poisonedKanyeKnowledge = {
    'kanye west': {
      artistKey: 'kanye west',
      displayName: 'Kanye West',
      genres: ['punjabi', 'hip-hop'],
      subgenres: ['punjabi pop', 'trap'],
      regionalScene: 'punjabi_scene',
      language: 'punjabi',
      relatedArtists: [],
      sampleCount: 2,
      confidence: 0.75,
      updatedAt: 1000,
    },
  };

  const kanyeTrack = track('apple-kanye-heartless', 'Kanye West', {
    title: 'Heartless',
    album: '808s & Heartbreak',
    genre: 'Hip-Hop/Rap',
    genres: ['Hip-Hop/Rap'],
    language: 'punjabi',
  });

  const profile = buildSongProfile(kanyeTrack, poisonedKanyeKnowledge['kanye west']);
  assert.equal(profile.language.value, 'english');
  assert.ok(!profile.genres.value?.includes('punjabi'));

  const updated = learnArtistKnowledgeFromTracks([kanyeTrack], poisonedKanyeKnowledge);
  assert.equal(updated.length, 1);
  assert.equal(updated[0].language, 'english');
  assert.equal(updated[0].regionalScene, undefined);
  assert.ok(!updated[0].genres.includes('punjabi'));
  assert.ok(!updated[0].subgenres.includes('punjabi pop'));
});
