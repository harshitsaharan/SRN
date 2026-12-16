/**
 * Small curated map of rap "scenes". A genre tag says "hip-hop"; a scene says which hip-hop.
 * Used to keep a modern melodic/trap seed next to its peers (Trippie Redd, Don Toliver, Pop Smoke)
 * instead of 2000s radio rap (Eminem, N.W.A), and to seed the peer search with real scene artists.
 */
export type Scene = 'modern-rap' | 'classic-rap';

const MODERN: string[] = [
  'xxxtentacion', 'juice wrld', 'trippie redd', 'lil uzi vert', 'lil peep', 'ski mask the slump god',
  'don toliver', 'travis scott', 'playboi carti', 'lil baby', 'gunna', 'young thug', 'future',
  'lil durk', 'polo g', 'nle choppa', 'pop smoke', '21 savage', 'offset', 'migos', 'lil tecca',
  'iann dior', 'the kid laroi', 'metro boomin', 'roddy ricch', 'dababy', 'a boogie wit da hoodie',
  'lil yachty', 'jid', 'denzel curry', 'ghostemane', 'night lovell', 'king von', 'lil wayne',
  '6ix9ine', 'lil mosey', 'jack harlow', 'chief keef', 'lil skies', 'surfaces', 'bryson tiller',
  'the weeknd', 'post malone', 'kodak black', 'nav', 'quavo', 'takeoff', 'lil gotit', 'sheck wes',
  'bnyx', 'tyler the creator', 'kid cudi', 'cochise', 'yeat', 'ken carson', 'destroy lonely',
  'central cee', 'sada baby', 'rod wave', 'youngboy never broke again', 'nba youngboy', 'moneybagg yo',
  'kanye west', 'ye', 'drake', 'kendrick lamar', 'j cole', 'a$ap rocky', 'asap rocky', 'tyga',
];
const CLASSIC: string[] = [
  'eminem', 'n w a', 'nwa', 'dr dre', 'snoop dogg', '50 cent', '2pac', 'tupac', 'the notorious b i g',
  'notorious big', 'nas', 'ice cube', 'jay z', 'ludacris', 'nelly', 'dmx', 'busta rhymes',
  'wu tang clan', 'run dmc', 'lil jon', 'bone thugs n harmony', 'method man', 'ice t', 'eazy e',
  't pain', 'akon', 'flo rida', 'nf',
];
// Artists that belong to both worlds never trigger a conflict.
const BRIDGE = new Set(['kanye west', 'ye', 'drake', 'kendrick lamar', 'j cole', 'jay z', 'lil wayne', 'the weeknd', 'snoop dogg']);

function norm(s: string): string {
  return s.toLowerCase().replace(/[$]/g, 's').replace(/[^a-z0-9]+/g, ' ').trim();
}
const modernSet = new Set(MODERN.map(norm));
const classicSet = new Set(CLASSIC.map(norm));
const bridgeSet = new Set([...BRIDGE].map(norm));

export function creditsOf(artist: string): string[] {
  return artist
    .split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b|\band\b|\bwith\b/i)
    .map(norm)
    .filter(Boolean);
}

/** The scene of an artist credit string, or '' when unknown or mixed. */
export function sceneOfArtist(artist: string): Scene | '' {
  const credits = creditsOf(artist);
  const first = credits[0];
  if (!first) return '';
  if (bridgeSet.has(first)) return '';
  if (modernSet.has(first)) return 'modern-rap';
  if (classicSet.has(first)) return 'classic-rap';
  return '';
}

/** True when the scene is a clear known scene (bridge artists such as Kanye count as modern for seeding). */
export function seedScene(artist: string): Scene | '' {
  const credits = creditsOf(artist);
  const first = credits[0];
  if (!first) return '';
  if (modernSet.has(first) && !classicSet.has(first)) return 'modern-rap';
  if (classicSet.has(first) && !modernSet.has(first)) return 'classic-rap';
  return '';
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Deterministic but seed-dependent peers from the seed's scene, so different seeds reach different peers. */
export function scenePeers(artist: string, seedKey: string, count: number): string[] {
  const scene = seedScene(artist);
  if (!scene) return [];
  const own = new Set(creditsOf(artist));
  const list = (scene === 'modern-rap' ? MODERN : CLASSIC).filter((a) => !own.has(norm(a)) && !BRIDGE.has(a));
  const start = hash(seedKey) % Math.max(1, list.length);
  const out: string[] = [];
  for (let i = 0; i < list.length && out.length < count; i++) out.push(list[(start + i * 7) % list.length]);
  return [...new Set(out)];
}
