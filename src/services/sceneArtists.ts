/**
 * Small curated map of music "scenes". A genre tag says "hip-hop"; a scene says which hip-hop
 * (or which kind of Hindi / Punjabi / pop). Used to keep a seed next to its real peers instead of
 * a famous but unrelated artist, and to seed the peer search with real scene artists.
 */
export type Scene =
  | 'modern-rap'
  | 'classic-rap'
  | 'throwback-pop-rap'
  | 'punjabi'
  | 'desi-rap'
  | 'bollywood'
  | 'global-pop'
  | 'rnb'
  | 'edm'
  | 'rock'
  | 'kpop'
  | 'latin';

const SCENES: Record<Scene, string[]> = {
  'modern-rap': [
    'xxxtentacion', 'juice wrld', 'trippie redd', 'lil uzi vert', 'lil peep', 'ski mask the slump god',
    'don toliver', 'travis scott', 'playboi carti', 'lil baby', 'gunna', 'young thug', 'future',
    'lil durk', 'polo g', 'nle choppa', 'pop smoke', '21 savage', 'offset', 'migos', 'lil tecca',
    'iann dior', 'the kid laroi', '24kgoldn', 'metro boomin', 'roddy ricch', 'dababy', 'a boogie wit da hoodie',
    'lil yachty', 'jid', 'denzel curry', 'ghostemane', 'night lovell', 'king von', '6ix9ine',
    'lil mosey', 'jack harlow', 'chief keef', 'lil skies', 'bryson tiller', 'post malone',
    'kodak black', 'nav', 'quavo', 'takeoff', 'sheck wes', 'bnyx', 'tyler the creator', 'kid cudi',
    'yeat', 'ken carson', 'destroy lonely', 'central cee', 'rod wave', 'nba youngboy', 'moneybagg yo',
    'a ap rocky', 'asap rocky', 'asap ferg', 'a sap ferg', 'a s a p ferg', 'asap mob', 'tyga',
    'fetty wap', 'rich gang', 'rich homie quan', 'ace hood', 'lil tjay', 'pnb rock',
    'rich brian', 'rich chigga', 'keith ape', 'jasiah', 'sauce walka', 'comethazine',
    'lil darkie', 'scarlxrd', 'zillakami', 'city morgue', 'rae sremmurd', 'swae lee',
    'french montana', 'meek mill', 'big sean', 'schoolboy q', 'ty dolla sign', 'desiigner',
    'yg', 'tory lanez', 'gucci mane', '2 chainz', 'rick ross', 'juicy j', 'waka flocka flame',
  ],
  'classic-rap': [
    'eminem', 'n w a', 'nwa', 'dr dre', '50 cent', '2pac', 'tupac', 'the notorious b i g',
    'notorious big', 'nas', 'ice cube', 'ludacris', 'dmx', 'busta rhymes', 'wu tang clan',
    'run dmc', 'lil jon', 'bone thugs n harmony', 'method man', 'eazy e', 'nf',
    'mobb deep', 'outkast', 'xzibit', 'missy elliott',
  ],
  'throwback-pop-rap': [
    'iyaz', 'sean kingston', 'jay sean', 'akon', 't pain', 'nelly', 'flo rida',
    'soulja boy', 'soulja boy tell em', 'pitbull', 'taio cruz', 'jason derulo',
    'wiz khalifa', 'b o b', 'timbaland', 'keri hilson', 'mike posner', 'lmfao',
    'far east movement', 'kevin rudolf', 'travie mccoy', 'gym class heroes',
    'edward maya', 'fergie', 'black eyed peas', 'dev', 'kardinal offishall',
    'tinchy stryder', 'young money', 'birdman',
  ],
  punjabi: [
    'sidhu moose wala', 'karan aujla', 'diljit dosanjh', 'ap dhillon', 'prem dhillon', 'shubh',
    'ammy virk', 'gurdas maan', 'babbu maan', 'sharry maan', 'jazzy b', 'amrit maan', 'jass manak',
    'guri', 'gur sidhu', 'sunanda sharma', 'jordan sandhu', 'harrdy sandhu', 'b praak', 'gippy grewal',
    'sidhu', 'tarsem jassar', 'kulwinder billa', 'mankirt aulakh', 'param singh', 'ninja', 'gulab sidhu',
    'imran khan', 'bohemia', 'raka', 'jassa dhillon', 'sultaan', 'cheema y', 'r nait', 'jay randhawa',
  ],
  'desi-rap': [
    'divine', 'emiway bantai', 'raftaar', 'krsna', 'kr na', 'naezy', 'mc stan', 'seedhe maut',
    'badshah', 'yo yo honey singh', 'honey singh', 'king', 'fotty seven', 'ikka', 'kaka',
    'mc square', 'ranveer', 'ez mil', 'prabh deep', 'brodha v', 'baadshah',
  ],
  bollywood: [
    'arijit singh', 'atif aslam', 'shreya ghoshal', 'sonu nigam', 'neha kakkar', 'jubin nautiyal',
    'darshan raval', 'armaan malik', 'vishal mishra', 'pritam', 'a r rahman', 'sunidhi chauhan',
    'kk', 'mohit chauhan', 'ankit tiwari', 'tulsi kumar', 'palak muchhal', 'rahat fateh ali khan',
    'kumar sanu', 'udit narayan', 'alka yagnik', 'lata mangeshkar', 'kishore kumar', 'mohammed rafi',
    'asees kaur', 'payal dev', 'stebin ben', 'sachet tandon', 'parampara tandon', 'dhvani bhanushali',
    'shaan', 'mika singh', 'sukhwinder singh', 'amit trivedi', 'vishal shekhar', 'shankar ehsaan loy',
    'vishal dadlani', 'shekhar ravjiani', 'mustafa zahid', 'falak shabbir', 'shrey singhal',
    'rabbi', 'rabbi shergill', 'benny dayal', 'aditya narayan', 'shafqat amanat ali',
    'javed ali', 'mithoon', 'roop kumar rathod', 'gajendra verma', 'sachin jigar',
    'kailash kher', 'papon', 'salim merchant', 'salim sulaiman', 'himesh reshammiya',
    'pritam chakraborty', 'james', 'sajid wajid', 'sohail sen', 'jeet gannguli',
    'neeraj shridhar', 'rekha bhardwaj', 'tochi raina', 'ash king', 'nikhil d souza',
  ],
  'global-pop': [
    'taylor swift', 'ed sheeran', 'dua lipa', 'ariana grande', 'billie eilish', 'justin bieber',
    'selena gomez', 'shawn mendes', 'harry styles', 'olivia rodrigo', 'sabrina carpenter',
    'charlie puth', 'bruno mars', 'katy perry', 'rihanna', 'lady gaga', 'sam smith', 'adele',
    'sia', 'maroon 5', 'imagine dragons', 'onerepublic', 'lewis capaldi', 'doja cat', 'miley cyrus',
    'camila cabello', 'halsey', 'lizzo', 'sza', 'lana del rey', 'the chainsmokers', 'coldplay',
    'trevor daniel', 'conan gray', 'lauv', 'benson boone', 'tate mcrae', 'chappell roan',
    'noah cyrus', 'nsync', 'backstreet boys', 'justin timberlake', 'charli xcx', 'zayn',
    'ava max', 'ellie goulding', 'meghan trainor', 'one direction',
  ],
  rnb: [
    'usher', 'kelly rowland', 'lloyd', 'ne yo', 'trey songz', 'chris brown', 'ciara', 'ashanti',
    'mario', 'alicia keys', 'keyshia cole', 'kehlani', 'brent faiyaz', 'summer walker',
    'jhene aiko', 'jeremih', 'tinashe', 'omarion', 'miguel', 'frank ocean', 'giveon',
  ],
  edm: [
    'marshmello', 'alan walker', 'avicii', 'martin garrix', 'calvin harris', 'david guetta', 'zedd',
    'kygo', 'tiesto', 'skrillex', 'diplo', 'dj snake', 'illenium', 'odesza', 'deadmau5', 'kaskade',
    'swedish house mafia', 'afrojack', 'steve aoki', 'major lazer', 'the chainsmokers', 'imanbek',
    'whethan', 'crooked colours', 'flume', 'rufus du sol', 'porter robinson', 'madeon', 'gryffin', 'said the sky',
    'san holo', 'seven lions', 'jai wolf', 'louis the child', 'lane 8', 'petit biscuit', 'mura masa', '3lau',
    'alesso', 'cash cash', 'yellow claw', 'lost frequencies', 'robin schulz', 'kx5', 'galantis',
  ],
  rock: [
    'linkin park', 'metallica', 'nirvana', 'foo fighters', 'green day', 'ac dc', 'guns n roses',
    'queen', 'led zeppelin', 'pink floyd', 'red hot chili peppers', 'u2', 'the beatles',
    'imagine dragons', 'twenty one pilots', 'my chemical romance', 'fall out boy', 'arctic monkeys',
    'maneskin', 'avenged sevenfold', 'system of a down', 'slipknot', 'paramore', 'blink 182',
    'fleetwood mac', 'eagles', 'bon jovi', 'aerosmith', 'journey', 'oasis', 'the rolling stones',
    'creedence clearwater revival', 'bruce springsteen', 'the killers', 'muse', 'radiohead',
  ],
  kpop: [
    'bts', 'blackpink', 'twice', 'stray kids', 'newjeans', 'seventeen', 'exo', 'aespa', 'itzy',
    'red velvet', 'txt', 'enhypen', 'ive', 'le sserafim', 'jungkook', 'jung kook', 'jimin', 'v', 'jennie', 'rose',
    'lisa', 'jisoo', 'psy', 'g dragon', 'ateez', 'nct 127', 'nct dream',
  ],
  latin: [
    'bad bunny', 'j balvin', 'karol g', 'daddy yankee', 'ozuna', 'maluma', 'anuel aa', 'rauw alejandro',
    'shakira', 'luis fonsi', 'myke towers', 'feid', 'peso pluma', 'becky g', 'nicky jam', 'farruko',
    'sech', 'camilo', 'manuel turizo', 'rosalia',
  ],
};

// Scenes that sit comfortably next to each other in one queue.
const COMPATIBLE: Record<Scene, Scene[]> = {
  'modern-rap': ['modern-rap'],
  'classic-rap': ['classic-rap'],
  'throwback-pop-rap': ['throwback-pop-rap', 'rnb', 'global-pop'],
  punjabi: ['punjabi', 'desi-rap'],
  'desi-rap': ['desi-rap', 'punjabi'],
  bollywood: ['bollywood'],
  'global-pop': ['global-pop', 'edm', 'rnb', 'throwback-pop-rap'],
  rnb: ['rnb', 'global-pop', 'throwback-pop-rap'],
  edm: ['edm', 'global-pop'],
  rock: ['rock'],
  kpop: ['kpop'],
  latin: ['latin'],
};

// Artists that belong to several worlds never trigger a conflict as candidates.
const BRIDGE = [
  'kanye west', 'ye', 'drake', 'kendrick lamar', 'j cole', 'jay z', 'lil wayne', 'the weeknd',
  'snoop dogg', 'diljit dosanjh', 'badshah', 'yo yo honey singh', 'honey singh', 'sidhu', 'b praak',
  'mika singh', 'neha kakkar', 'jasmine sandlas', 'the chainsmokers', 'imagine dragons', 'bruno mars',
  'post malone', 'travis scott', 'bts', 'jungkook', 'rose', 'lisa', 'ed sheeran',
];
// Artists that seed a scene even though they are bridges.
const SEED_ONLY: Record<string, Scene> = {
  'kanye west': 'modern-rap',
  ye: 'modern-rap',
  drake: 'modern-rap',
  'kendrick lamar': 'modern-rap',
  'j cole': 'modern-rap',
  'lil wayne': 'modern-rap',
  'the weeknd': 'global-pop',
  'jay z': 'classic-rap',
  'snoop dogg': 'classic-rap',
};

function norm(s: string): string {
  return s.toLowerCase().replace(/\$/g, 's').replace(/[^a-z0-9]+/g, ' ').trim();
}

const SCENE_BY_ARTIST = new Map<string, Scene>();
for (const scene of Object.keys(SCENES) as Scene[]) {
  for (const name of SCENES[scene]) {
    const key = norm(name);
    if (!SCENE_BY_ARTIST.has(key)) SCENE_BY_ARTIST.set(key, scene);
  }
}
const bridgeSet = new Set(BRIDGE.map(norm));

function stripChannelSuffix(k: string): string {
  return k
    .replace(/\s*(?:topic|vevo|official|music|records|tv|channel)$/i, '')
    .replace(/(?:vevo|topic|official|music|records)$/i, '')
    .trim();
}

function lookupArtistScene(rawName: string): Scene | '' {
  const k = norm(rawName);
  if (!k) return '';
  if (bridgeSet.has(k)) return '';
  const direct = SCENE_BY_ARTIST.get(k);
  if (direct) return direct;
  const stripped = stripChannelSuffix(k);
  if (stripped && stripped !== k) {
    if (bridgeSet.has(stripped)) return '';
    return SCENE_BY_ARTIST.get(stripped) ?? '';
  }
  return '';
}

function titlePerformerHint(title?: string): string {
  if (!title) return '';
  const idx = title.search(/\s+[-–—|]\s+/);
  if (idx <= 1) return '';
  const left = title.slice(0, idx).trim();
  if (!left || left.length > 48 || /[()[\]]/.test(left)) return '';
  return left;
}

export function creditsOf(artist: string): string[] {
  return artist
    .split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b|\band\b|\bwith\b/i)
    .map(norm)
    .filter(Boolean);
}

/** Scene of the lead credit as a candidate; '' when unknown or a bridge artist. */
export function sceneOfArtist(artist: string, title?: string): Scene | '' {
  const firstRaw = artist.split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b|\band\b|\bwith\b/i)[0] ?? '';
  const first = norm(firstRaw);
  const strippedFirst = stripChannelSuffix(first);
  if (first && (bridgeSet.has(first) || bridgeSet.has(strippedFirst))) return '';
  const direct = lookupArtistScene(firstRaw);
  if (direct) return direct;
  const performer = titlePerformerHint(title);
  if (performer) {
    const perfNorm = norm(performer.split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b|\band\b|\bwith\b/i)[0] ?? '');
    if (perfNorm && bridgeSet.has(perfNorm)) return '';
    return lookupArtistScene(performer);
  }
  return '';
}

/** Scene of the lead credit as a seed (bridge artists such as Kanye still seed their home scene). */
export function seedScene(artist: string, title?: string): Scene | '' {
  const firstRaw = artist.split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b|\band\b|\bwith\b/i)[0] ?? '';
  const first = norm(firstRaw);
  const strippedFirst = stripChannelSuffix(first);
  const seed =
    (first ? SEED_ONLY[first] ?? SEED_ONLY[strippedFirst] : undefined) || lookupArtistScene(firstRaw);
  if (seed) return seed;
  if (!(first && (bridgeSet.has(first) || bridgeSet.has(strippedFirst)))) {
    for (const credit of creditsOf(artist).slice(1)) {
      const sCredit = stripChannelSuffix(credit);
      const secondary =
        SEED_ONLY[credit] ?? SEED_ONLY[sCredit] ?? lookupArtistScene(credit);
      if (secondary) return secondary;
    }
  }
  const performer = titlePerformerHint(title);
  if (performer) {
    const pFirst = norm(performer.split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b|\band\b|\bwith\b/i)[0] ?? '');
    const pStripped = stripChannelSuffix(pFirst);
    return (pFirst ? SEED_ONLY[pFirst] ?? SEED_ONLY[pStripped] : undefined) || lookupArtistScene(performer);
  }
  return '';
}

export function scenesCompatible(seed: Scene, candidate: Scene | ''): boolean {
  return !candidate || COMPATIBLE[seed].includes(candidate);
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Deterministic but seed-dependent peers from the seed's scene, so different seeds reach different peers. */
export function scenePeers(artist: string, seedKey: string, count: number, fallback?: Scene): string[] {
  const scene = seedScene(artist) || fallback || '';
  if (!scene) return [];
  const own = new Set(creditsOf(artist));
  const list = SCENES[scene].filter((a) => !own.has(norm(a)) && a.length > 3 && !bridgeSet.has(norm(a)));
  if (list.length === 0) return [];
  const start = hash(seedKey) % list.length;
  const out: string[] = [];
  for (let i = 0; i < list.length && out.length < count; i++) out.push(list[(start + i * 7) % list.length]);
  return [...new Set(out)];
}
