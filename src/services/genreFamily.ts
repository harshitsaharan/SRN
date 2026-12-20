import type { Track } from '../types/music.ts';

export type GenreFamily =
  | 'hiphop'
  | 'rnb'
  | 'pop'
  | 'rock'
  | 'metal'
  | 'alt'
  | 'electronic'
  | 'country'
  | 'latin'
  | 'jazz'
  | 'classical';

const GENERIC_GENRE_TOKENS = new Set([
  '',
  'worldwide',
  'online stream',
  'global stream',
  'album',
  'single',
  'unknown',
  'music',
  'soundtrack',
  'local library',
]);

/**
 * Artists that are unmistakably rap / hip-hop. Catalog genre tags are often missing or
 * wrong for them ("Alternative", "Worldwide", "Soundtrack"), so a name match wins.
 */
const KNOWN_RAP_ARTIST_RX = new RegExp(
  '\\b(?:' +
    [
      'lil peep', 'lil tracy', 'gustav ahr', 'xxxtentacion', 'juice ?wrld', 'ski mask', 'trippie redd',
      'lil uzi', 'travis scott', 'kanye west', 'don toliver', 'future', '21 savage', 'drake',
      'metro boomin', 'playboi carti', 'eazy-e', '2pac', 'tupac', 'dr\\.? dre', 'snoop dogg',
      'ice cube', '50 cent', 'nelly', 'eminem', 'jay-z', 'notorious b\\.?i\\.?g', 'biggie', 'kendrick lamar',
      'j\\. ?cole', 'lil wayne', 'young thug', 'gunna', 'lil baby', 'polo g', 'nle choppa', 'pop smoke',
      'roddy ricch', 'migos', 'offset', 'quavo', 'takeoff', 'a\\$ap', 'asap ferg', 'fetty wap', 'rich gang',
      'rich homie quan', 'ace hood', 'lil tjay', 'pnb rock', 'rich brian', 'keith ape', 'jasiah',
      'sauce walka', 'comethazine', 'rae sremmurd', 'swae lee', '6ix9ine', 'tyler, the creator', 'mac miller',
      'nba youngboy', 'lil durk', 'king von', 'lil tecca', 'iann dior', 'lil yachty', 'lil skies',
      'the kid laroi', '24kgoldn', 'post malone', 'yeat', 'ken carson', 'destroy lonely', 'central cee',
      'rod wave', 'ghostemane', 'night lovell', 'jack harlow', 'kid cudi', 'lil mosey', 'sheck wes', 'bryson tiller',
      'ilovemakonnen', 'horse head', 'bones', 'denzel curry', 'schoolboy q', 'wiz khalifa', 'ty dolla',
      'big sean', 'rick ross', 'dmx', 'ludacris', 'ja rule', 'g-unit', 'lloyd banks', 'young buck',
      'method man', 'wu-tang', 'nas', 'ice-t', 'warren g', 'mobb deep', 'bone thugs', 'outkast',
      'cardi b', 'nicki minaj', 'megan thee stallion', 'latto', 'glorilla',
      'divine', 'kr\\$na', 'krsna', 'seedhe maut', 'emiway', 'raftaar', 'mc stan', 'naezy', 'fotty seven',
    ].join('|') +
    ')\\b',
  'i'
);

/** Mainstream pop / dance / rock acts, used only when a song carries no genre tag at all. */
const KNOWN_OTHER_ARTISTS: Array<[GenreFamily, RegExp]> = [
  ['electronic', /\b(?:dj snake|imanbek|kaskade|deadmau5|illenium|odesza|hugel|martin garrix|david guetta|calvin harris|avicii|alan walker|marshmello|skrillex|zedd|kygo|tiesto|tiësto|swedish house mafia|the chainsmokers|diplo|major lazer|armin van buuren|afrojack|steve aoki|deadmau5|illenium|seven lions|odesza|flume)\b/i],
  ['pop', /\b(?:sia|sean paul|sam smith|adele|lewis capaldi|maroon 5|imagine dragons|onerepublic|ed sheeran|taylor swift|dua lipa|ariana grande|billie eilish|olivia rodrigo|justin bieber|harry styles|selena gomez|katy perry|lady gaga|bruno mars|jason derulo|jung ?kook|bts|blackpink|shawn mendes|charlie puth|sabrina carpenter|miley cyrus|rihanna|britney spears|halsey|maroon 5|imagine dragons|onerepublic|sam smith|adele|lizzo|doja cat|tate mcrae|ava max|camila cabello|demi lovato|jonas brothers|one direction|5 seconds of summer|meghan trainor)\b/i],
  ['rnb', /\b(?:usher|kelly rowland|lloyd|ne-?yo|trey songz|ciara|chris brown|ashanti|keyshia cole|alicia keys|jeremih|kehlani|brent faiyaz|summer walker|jhen[eé] aiko|giveon)\b/i],
  ['rock', /\b(?:m[aå]neskin|tame impala|nirvana|coldplay|radiohead|arctic monkeys|the strokes|foo fighters|green day|red hot chili peppers|u2|queen|the beatles|led zeppelin|pink floyd|ac\/dc|guns n' roses|linkin park|fall out boy|paramore|my chemical romance|blink-182|twenty one pilots|the killers|muse|firehouse)\b/i],
  ['metal', /\b(?:metallica|slipknot|iron maiden|megadeth|slayer|pantera|black sabbath|judas priest|system of a down|korn|disturbed|avenged sevenfold|bring me the horizon)\b/i],
];

/** Throwback 2000s-2012 melodic Pop/R&B/Hip-Hop crossover artists (Iyaz, Akon, Sean Kingston, Jay Sean, etc.) */
const THROWBACK_POP_RAP_RX =
  /\b(?:iyaz|sean kingston|jay sean|akon|t-?pain|flo rida|taio cruz|pitbull|soulja boy|jason derulo|timbaland|keri hilson|b\.?o\.?b|mike posner|far east movement|lmfao|kevin rudolf|travie mccoy)\b/i;

const FAMILY_RULES: Array<[GenreFamily, RegExp]> = [
  ['hiphop', /hip[\s-]?hop|\brap\b|\btrap\b|\bdrill\b|grime|gangsta|boom[\s-]?bap/],
  ['rnb', /r\s?&\s?b|\brnb\b|\bsoul\b|neo[\s-]?soul|\bfunk\b/],
  ['metal', /metal|hardcore|thrash|death core/],
  ['electronic', /\bdance\b|electronic|\bedm\b|\bhouse\b|techno|trance|dubstep|electro|drum\s*(?:&|and)\s*bass|\bdnb\b/],
  ['latin', /latin|reggaeton|salsa|bachata|urbano|latino/],
  ['country', /country|bluegrass|americana|\bfolk\b/],
  ['jazz', /\bjazz\b|\bblues\b|swing/],
  ['classical', /classical|opera|orchestral/],
  ['alt', /alternative|indie|emo\b|shoegaze|new wave|singer\/songwriter/],
  ['rock', /\brock\b|punk|grunge/],
  ['pop', /\bpop\b|k-?pop|j-?pop|dance[\s-]?pop/],
];

/** Which families may sit next to each other in one queue (symmetric). */
const COMPATIBLE: Record<GenreFamily, GenreFamily[]> = {
  hiphop: ['hiphop', 'rnb', 'alt'],
  rnb: ['rnb', 'hiphop', 'pop', 'alt', 'jazz'],
  pop: ['pop', 'rnb', 'electronic', 'rock', 'alt', 'latin', 'country'],
  rock: ['rock', 'metal', 'alt', 'pop'],
  metal: ['metal', 'rock'],
  alt: ['alt', 'rock', 'pop', 'hiphop', 'rnb', 'electronic'],
  electronic: ['electronic', 'pop', 'alt'],
  country: ['country', 'pop'],
  latin: ['latin', 'pop'],
  jazz: ['jazz', 'rnb', 'classical'],
  classical: ['classical', 'jazz'],
};

export function familyFromGenreText(text: string): GenreFamily | '' {
  const hay = text.toLocaleLowerCase();
  for (const [family, rx] of FAMILY_RULES) {
    if (rx.test(hay)) return family;
  }
  return '';
}

/**
 * Every genre family the track's own tags point to (a song tagged "Pop, Hip-Hop/Rap" has both).
 * Only the track's own tags and its artist name are used, never anything borrowed from another track.
 */
export function inferGenreFamilies(
  track: Pick<Track, 'artist' | 'genre' | 'genres'> & { title?: string }
): GenreFamily[] {
  const found: GenreFamily[] = [];
  // The detailed `genres` list is checked before the single `genre` label.
  const tags = [...(track.genres ?? []), track.genre ?? '']
    .map((value) => value.trim().toLocaleLowerCase())
    .filter((value) => !GENERIC_GENRE_TOKENS.has(value));
  for (const tag of tags) {
    const family = familyFromGenreText(tag);
    if (family && !found.includes(family)) found.push(family);
  }
  const artist = track.artist ?? '';
  const leadArtist = artist.split(/[,&|•]|\bfeat(?:uring)?\.?\b|\bft\.?\b|\bwith\b/i)[0] ?? '';
  const leadIsKnownRap =
    Boolean(leadArtist.trim()) &&
    KNOWN_RAP_ARTIST_RX.test(leadArtist) &&
    !KNOWN_OTHER_ARTISTS.some(([, rx]) => rx.test(leadArtist));
  // Crossover tracks by unmistakably core rap artists ("I don't even speak spanish lol" by XXXTENTACION)
  // are often catalog-tagged Pop / Latin / Alternative; keep their hip-hop identity so pop filler isn't pulled.
  if (
    leadIsKnownRap &&
    (found.length === 0 || found.every((f) => f === 'alt' || f === 'pop' || f === 'latin'))
  ) {
    return ['hiphop'];
  }
  const matchArtistText = (text: string) => {
    const rapAt = text.search(KNOWN_RAP_ARTIST_RX);
    let otherAt = -1;
    let otherFamily: GenreFamily | '' = '';
    for (const [family, rx] of KNOWN_OTHER_ARTISTS) {
      const at = text.search(rx);
      if (at >= 0 && (otherAt < 0 || at < otherAt)) {
        otherAt = at;
        otherFamily = family;
      }
    }
    // When a credit line mixes both ("Jung Kook, Latto"), the lead artist decides.
    if (rapAt >= 0 && (otherAt < 0 || rapAt < otherAt)) found.unshift('hiphop');
    else if (otherFamily && found.length === 0) found.push(otherFamily);
  };
  // Artist names only fill gaps: they never override what the song's own tags say
  // ("Seven" by Jung Kook ft. Latto is pop, not rap).
  const tagsAreCatchAll = !found.some((f) => f !== 'alt');
  if (tagsAreCatchAll) {
    matchArtistText(artist);
    if (found.length === 0 && track.title) {
      const idx = track.title.search(/\s+[-–—|]\s+/);
      if (idx > 1) {
        const prefix = track.title.slice(0, idx).trim();
        if (prefix && prefix.length <= 48 && !/[()[\]]/.test(prefix)) {
          matchArtistText(prefix);
        }
      }
    }
  }
  if (
    THROWBACK_POP_RAP_RX.test(leadArtist || artist) &&
    (found.length === 0 || found.every((f) => f === 'pop' || f === 'alt'))
  ) {
    if (!found.includes('pop')) found.push('pop');
    if (!found.includes('rnb')) found.push('rnb');
  }
  return found;
}

/** Main genre family of a track, or '' when there is no real evidence. */
export function inferGenreFamily(
  track: Pick<Track, 'artist' | 'genre' | 'genres'> & { title?: string }
): GenreFamily | '' {
  return inferGenreFamilies(track)[0] ?? '';
}

export type GenreRelation = 'same' | 'near' | 'conflict' | 'unknown';

/** How a candidate's genre relates to the playing song's genre. */
export function compareGenres(
  seed: Pick<Track, 'artist' | 'genre' | 'genres'> & { title?: string },
  candidate: Pick<Track, 'artist' | 'genre' | 'genres'> & { title?: string }
): GenreRelation {
  const seedFamilies = inferGenreFamilies(seed);
  const candFamilies = inferGenreFamilies(candidate);
  if (seedFamilies.length === 0 || candFamilies.length === 0) return 'unknown';
  if (candFamilies.some((c) => seedFamilies.includes(c))) return 'same';
  if (candFamilies.some((c) => seedFamilies.some((sf) => areGenreFamiliesCompatible(sf, c)))) {
    return 'near';
  }
  return 'conflict';
}

export function areGenreFamiliesCompatible(a: GenreFamily | '', b: GenreFamily | ''): boolean {
  if (!a || !b) return true;
  return COMPATIBLE[a].includes(b) || COMPATIBLE[b].includes(a);
}

export function isSameGenreFamily(a: GenreFamily | '', b: GenreFamily | ''): boolean {
  return Boolean(a) && a === b;
}

/** Plain search words that make a catalog search return songs of this family. */
export function familySearchTerm(family: GenreFamily | ''): string {
  switch (family) {
    case 'hiphop':
      return 'hip hop rap';
    case 'rnb':
      return 'r&b soul';
    case 'pop':
      return 'pop';
    case 'rock':
      return 'rock';
    case 'metal':
      return 'metal';
    case 'alt':
      return 'alternative';
    case 'electronic':
      return 'dance electronic';
    case 'country':
      return 'country';
    case 'latin':
      return 'latin';
    case 'jazz':
      return 'jazz';
    case 'classical':
      return 'classical';
    default:
      return '';
  }
}
