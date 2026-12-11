import { searchOnlineCatalog, getResolvedSeedGenre } from '../services/ytMusicCatalog';
import { getRecommendedTracks } from '../services/playbackIntelligence';
import { compareGenres, inferGenreFamily } from '../services/genreFamily';
import { canonicalTrackTitle, primaryArtistKey } from '../services/queueComposer';
import type { Track } from '../types/music';

/**
 * Development helper: builds the real queue for a list of songs with the real network and flags
 * songs that look wrong. Open the app in dev mode (npm run dev), press F12, and run in the Console:
 *
 *   await srnQueueReport()                                   // built-in list of well-known songs
 *   await srnQueueReport(['2pac all eyez on me', 'arijit singh tum hi ho'])
 *
 * It prints a table per song and returns the whole report as text (right-click the result > Copy string
 * contents, or run copy(await srnQueueReport()) to put it on the clipboard).
 */
const DEFAULT_SEEDS = [
  '2pac all eyez on me',
  'kanye west ok don toliver',
  'xxxtentacion hope',
  'lil peep star shopping',
  'juice wrld hide',
  'eazy-e nutz on ya chin',
  'eminem lose yourself',
  'taylor swift cruel summer',
  'the weeknd blinding lights',
  'metallica enter sandman',
  'avicii levels',
  'arijit singh tum hi ho',
  'diljit dosanjh lover',
  'karan aujla softly',
  'bad bunny titi me pregunto',
];

interface Row {
  n: number;
  title: string;
  artist: string;
  genre: string;
  family: string;
  vsSeed: string;
  source: string;
  flags: string;
}

async function reportOne(query: string): Promise<{ text: string; flagged: number; total: number }> {
  const found = await searchOnlineCatalog(query, 5);
  const seed: Track | undefined = found[0];
  if (!seed) return { text: `\n=== ${query}\nNo search result (network or proxy problem?)\n`, flagged: 0, total: 0 };

  const recs = await getRecommendedTracks({
    userId: 'queue-report',
    currentTrackId: seed.id,
    currentTrack: seed,
    previousTrack: seed,
    limit: 20,
    historyTracks: [seed],
  });

  const resolvedGenre = getResolvedSeedGenre(seed.id);
  const rankingSeed: Track =
    resolvedGenre && !inferGenreFamily(seed) ? { ...seed, genre: resolvedGenre, genres: [resolvedGenre] } : seed;
  const artistCounts = new Map<string, number>();
  const titleCounts = new Map<string, number>();
  for (const t of recs) {
    const a = primaryArtistKey(t);
    artistCounts.set(a, (artistCounts.get(a) ?? 0) + 1);
    const k = canonicalTrackTitle(t.title, t.artist);
    titleCounts.set(k, (titleCounts.get(k) ?? 0) + 1);
  }

  let flagged = 0;
  const rows: Row[] = recs.map((t, i) => {
    const relation = compareGenres(rankingSeed, t);
    const flags: string[] = [];
    if (relation === 'conflict') flags.push('OFF-GENRE');
    if (relation === 'unknown' && !t.fromRadio) flags.push('NO-GENRE-INFO');
    if ((artistCounts.get(primaryArtistKey(t)) ?? 0) > 3) flags.push('SAME-ARTIST-4+');
    if ((titleCounts.get(canonicalTrackTitle(t.title, t.artist)) ?? 0) > 1) flags.push('DUPLICATE');
    if (flags.length) flagged += 1;
    return {
      n: i + 1,
      title: t.title.slice(0, 38),
      artist: t.artist.slice(0, 28),
      genre: (t.genres?.[0] || t.genre || '').slice(0, 18),
      family: inferGenreFamily(t) || '-',
      vsSeed: relation,
      source: t.fromRadio ? `radio#${t.radioRank ?? '?'}` : 'search',
      flags: flags.join(' '),
    };
  });

  const radioCount = recs.filter((t) => t.fromRadio).length;
  const head = `\n=== ${query}\nseed: ${seed.artist} - ${seed.title} | genre used: ${
    resolvedGenre || seed.genre || '?'
  } (${inferGenreFamily(rankingSeed) || 'unknown'}) | radio picks in queue: ${radioCount}/${recs.length}`;
  console.log(head);
  console.table(rows);
  const lines = rows.map(
    (r) => `${String(r.n).padStart(2)}. ${r.artist} - ${r.title} [${r.genre || '?'} | ${r.vsSeed} | ${r.source}]${r.flags ? '  <-- ' + r.flags : ''}`
  );
  return { text: `${head}\n${lines.join('\n')}\n`, flagged, total: recs.length };
}

async function srnQueueReport(queries: string[] = DEFAULT_SEEDS): Promise<string> {
  let text = 'SRN queue report\n';
  let flagged = 0;
  let total = 0;
  for (const q of queries) {
    try {
      const r = await reportOne(q);
      text += r.text;
      flagged += r.flagged;
      total += r.total;
    } catch (error) {
      text += `\n=== ${q}\nError: ${String(error)}\n`;
    }
  }
  const summary = `\nSUMMARY: ${total - flagged}/${total} songs look fine, ${flagged} flagged.\n`;
  console.log(summary);
  return text + summary;
}

declare global {
  interface Window {
    srnQueueReport?: typeof srnQueueReport;
  }
}

window.srnQueueReport = srnQueueReport;
export {};
