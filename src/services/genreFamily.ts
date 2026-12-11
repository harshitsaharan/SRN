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
      'roddy ricch', 'migos', 'offset', 'quavo', 'takeoff', 'a\\$ap', 'tyler, the creator', 'mac miller',
      'nba youngboy', 'lil durk', 'king von', 'lil tecca', 'iann dior', 'lil yachty', 'lil skies',
      'ilovemakonnen', 'horse head', 'bones', 'denzel curry', 'schoolboy q', 'wiz khalifa', 'ty dolla',
      'big sean', 'rick ross', 'dmx', 'ludacris', 'ja rule', 'g-unit', 'lloyd banks', 'young buck',
      'method man', 'wu-tang', 'nas', 'ice-t', 'warren g', 'mobb deep', 'bone thugs', 'outkast',
      'cardi b', 'nicki minaj', 'megan thee stallion', 'latto', 'glorilla',
      'divine', 'kr\\$na', 'krsna', 'seedhe maut', 'emiway', 'raftaar', 'mc stan', 'naezy', 'fotty seven',
    ].join('|') +
    ')\\b',
  'i'
);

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
  track: Pick<Track, 'artist' | 'genre' | 'genres'>
): GenreFamily[] {
  const found: GenreFamily[] = [];
  if (KNOWN_RAP_ARTIST_RX.test(track.artist ?? '')) found.push('hiphop');
  // The detailed `genres` list is checked before the single `genre` label.
  const tags = [...(track.genres ?? []), track.genre ?? '']
    .map((value) => value.trim().toLocaleLowerCase())
    .filter((value) => !GENERIC_GENRE_TOKENS.has(value));
  for (const tag of tags) {
    const family = familyFromGenreText(tag);
    if (family && !found.includes(family)) found.push(family);
  }
  return found;
}

/** Main genre family of a track, or '' when there is no real evidence. */
export function inferGenreFamily(
  track: Pick<Track, 'artist' | 'genre' | 'genres'>
): GenreFamily | '' {
  return inferGenreFamilies(track)[0] ?? '';
}

export type GenreRelation = 'same' | 'near' | 'conflict' | 'unknown';

/** How a candidate's genre relates to the playing song's genre. */
export function compareGenres(
  seed: Pick<Track, 'artist' | 'genre' | 'genres'>,
  candidate: Pick<Track, 'artist' | 'genre' | 'genres'>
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
