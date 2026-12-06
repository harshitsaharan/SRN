import { extractPrimaryArtistName } from '../storage/followedArtists';
import { FlowTrackStats, Track } from '../types/music';
import { isCompilationOrJunkVideo } from './artistTrackFilter';

export interface ArtistIdentityProfile {
  artistKey: string;
  displayName: string;
  primaryLanguage: string;
  eraBucket: 'classic' | 'golden_00s' | 'modern_10s' | 'contemporary_20s' | 'unknown';
  styleTokens: Map<string, number>;
  vibeVector: {
    hiphopTrap: number;
    melodicRnB: number;
    acousticChill: number;
    highEnergyDance: number;
    darkMoody: number;
    indieAlt: number;
    classicalFolk: number;
  };
  collaborators: Map<string, number>;
  sampleTracks: Track[];
}

export interface UniversalRecommendationContext {
  anchorTrack?: Track | null;
  currentTrack?: Track | null;
  candidatePool: Track[];
  historyTracks?: Track[];
  recentIds?: readonly string[];
  favoriteIds?: readonly string[];
  bannedIds?: readonly string[];
  flowStats?: Record<string, FlowTrackStats>;
  sessionPlayedIds?: ReadonlySet<string>;
  sessionPlayedTitles?: ReadonlySet<string>;
  sessionPlayedArtists?: ReadonlySet<string>;
  failedStreamIds?: ReadonlySet<string>;
  preferDiscovery?: boolean;
  strictRelevance?: boolean;
  limit?: number;
}

const STOP_WORDS = new Set([
  'the',
  'a',
  'an',
  'and',
  'or',
  'of',
  'to',
  'in',
  'on',
  'at',
  'for',
  'with',
  'from',
  'by',
  'feat',
  'ft',
  'official',
  'video',
  'audio',
  'lyric',
  'lyrics',
  'version',
  'remaster',
  'remastered',
  'live',
  'mix',
  'edit',
  'song',
  'track',
  'music',
  'hd',
  '4k',
  'hq',
  'general',
  'unknown',
  'online',
  'youtube',
  'saavn',
  'apple',
  'stream',
  'worldwide',
]);

const HARD_SPAM_REGEX =
  /\b(?:erotic\s+massage|sexy\s+jazz|ringtone|karaoke|8-?bit|chiptune|emulation)\b/i;

const TITLE_ONLY_JUNK_REGEX = [
  /\bbest\s+(?:hip\s*hop|rap|bollywood|punjabi|hindi|songs|hits|party|gym|romantic|chill|sad)\b/i,
  /\bromantic\s+(?:song|songs|center|hits)\b/i,
  /\btop\s*\d+\b/i,
  /\bnon[\s-]?stop\b/i,
  /\bmega\s*mix\b/i,
  /\bjukebox\b/i,
  /\bfull\s+album\b/i,
  /\bcompilation\b/i,
];

const HINDI_ARTIST_HINTS = [
  'arijit singh',
  'shreya ghoshal',
  'sonu nigam',
  'atif aslam',
  'pritam',
  'vishal shekhar',
  'vishal mishra',
  'mithoon',
  'sachin jigar',
  'ar rahman',
  'a r rahman',
  'armaan malik',
  'jubin nautiyal',
  'darshan raval',
  'udit narayan',
  'alka yagnik',
  'kishore kumar',
  'lata mangeshkar',
  'mohit chauhan',
  'sunidhi chauhan',
  'neha kakkar',
  'tony kakkar',
  'badshah',
  'honey singh',
  'yo yo honey singh',
  'raftaar',
  'krsna',
  'divine',
  'emiway',
  'mc stan',
  'anuv jain',
  'prateek kuhad',
  'shankar mahadevan',
  'rahat fateh ali khan',
  'nusrat fateh ali khan',
  'kumar sanu',
  'tulsi kumar',
  'sachet tandon',
  'parampara tandon',
  'b praak',
  'jaani',
  'tanishk bagchi',
  'amit trivedi',
  'raghav chaitanya',
  'shilpa rao',
  'papon',
  'kailash kher',
  'lucky ali',
  'palak muchhal',
  'asees kaur',
  'stebin ben',
  'yasser desai',
  'jonita gandhi',
  'monali thakur',
  'jasleen royal',
  'aditya rikhari',
  'talwinder',
  'talwiinder',
  'faheem abdullah',
  'salim sulaiman',
  'ankit tiwari',
  'kk',
  'rochak kohli',
  'amaal mallik',
  'meet bros',
  'himesh reshammiya',
  'seedhe maut',
];

const PUNJABI_ARTIST_HINTS = [
  'diljit dosanjh',
  'karan aujla',
  'sidhu moose wala',
  'ap dhillon',
  'gurinder gill',
  'shubh',
  'guru randhawa',
  'ammy virk',
  'babbu maan',
  'sharry maan',
  'jass manak',
  'gurnam bhullar',
  'parmish verma',
  'mankirt aulakh',
  'harrdy sandhu',
  'garry sandhu',
  'nimrat khaira',
  'satinder sartaj',
  'amrinder gill',
  'jazzy b',
  'bohemia',
  'the prophec',
  'prophec',
  'raf saperra',
  'tarsem jassar',
  'navaan sandhu',
  'arjan dhillon',
  'cheema y',
  'prem dhillon',
  'jassa dhillon',
  'khan bhaini',
  'sunanda sharma',
  'sukha',
  'harnoor',
  'channi nattan',
  'inderpal moga',
  'gippy grewal',
  'kulwinder billa',
  'ranjit bawa',
  'baani sandhu',
  'gur sidhu',
  'jasmine sandlas',
  'kaur b',
  'jordan sandhu',
  'r nait',
  'singga',
  'jassie gill',
  'dilpreet dhillon',
  'tegi pannu',
  'hustinder',
  'nirvair pannu',
];

const HARYANVI_ARTIST_HINTS = [
  'masoom sharma',
  'khasa aala chahar',
  'gulzaar chhaniwala',
  'sapna choudhary',
  'sumit goswami',
  'raju punjabi',
  'diler kharkiya',
  'renuka panwar',
  'kp kundu',
  'amit saini rohtakiya',
  'billa sonipat aala',
  'sandeep pandit rohtakiya',
  'sandeep pandit',
  'mintu bhardwaj',
  'dhanda nyoliwala',
  'ajay hooda',
  'kd desirock',
  'pardeep boora',
  'subhash foji',
  'veer sahu',
];

const URDU_ARTIST_HINTS = [
  'ali zafar',
  'hasan raheem',
  'talha anjum',
  'talhah yunus',
  'young stunners',
  'kaifi khalil',
  'asfar hussain',
  'asim azhar',
  'abdul hannan',
  'bilal saeed',
  'faris shafi',
];

const TAMIL_ARTIST_HINTS = [
  'anirudh ravichander',
  'yuvan shankar raja',
  'ilaiyaraaja',
  'harris jayaraj',
  'g v prakash',
  'gv prakash',
  'dhanush',
  'sid sriram',
  'santhosh narayanan',
  'vijay antony',
];

const TELUGU_ARTIST_HINTS = [
  'devi sri prasad',
  's thaman',
  'thaman s',
  'm m keeravani',
  'mm keeravani',
  'mani sharma',
];

const KPOP_ARTIST_HINTS = [
  'bts',
  'blackpink',
  'newjeans',
  'stray kids',
  'twice',
  'seventeen',
  'jungkook',
  'jennie',
  'lisa',
  'rose',
  'aespa',
  'ive',
  'le sserafim',
  'txt',
  'enhypen',
  'exo',
];

const JPOP_ARTIST_HINTS = [
  'kenshi yonezu',
  'yoasobi',
  'ado',
  'fujii kaze',
  'official hige dandism',
  'aimyon',
  'radwimps',
  'eve',
  'mrs green apple',
  'vaundy',
  'creepy nuts',
];

const LATIN_ARTIST_HINTS = [
  'bad bunny',
  'j balvin',
  'shakira',
  'karol g',
  'daddy yankee',
  'peso pluma',
  'feid',
  'maluma',
  'rosalia',
  'rauw alejandro',
  'ozuna',
  'nicky jam',
  'anuel aa',
];

const ENGLISH_ARTIST_HINTS = [
  'the weeknd',
  'drake',
  'taylor swift',
  'dua lipa',
  'bruno mars',
  'billie eilish',
  'xxxtentacion',
  'juice wrld',
  'eminem',
  'kendrick lamar',
  'travis scott',
  'post malone',
  'ed sheeran',
  'justin bieber',
  'ariana grande',
  'olivia rodrigo',
  'sabrina carpenter',
  'charlie puth',
  'shawn mendes',
  'imagine dragons',
  'coldplay',
  'linkin park',
  'nirvana',
  'kanye west',
  'sza',
  'frank ocean',
  'doja cat',
  'lana del rey',
  '50 cent',
  'lil uzi vert',
  'playboi carti',
  'future',
  'metro boomin',
  '21 savage',
  'pop smoke',
  'lady gaga',
  'rihanna',
  'beyonce',
  'khalid',
  'harry styles',
  'central cee',
  'j cole',
  'mac miller',
  'tyler the creator',
  'tame impala',
  'arctic monkeys',
  'marshmello',
  'the chainsmokers',
  'chainsmokers',
  'calvin harris',
  'david guetta',
  'sam smith',
  'adele',
  'selena gomez',
  'camila cabello',
  'lil peep',
  'trippie redd',
  'ski mask the slump god',
  'kodak black',
  'gunna',
  'lil baby',
  'dababy',
  'polo g',
  'rod wave',
  'swae lee',
  'nicki minaj',
  'cardi b',
  'snoop dogg',
  'tupac',
  '2pac',
  'notorious b i g',
  'jay z',
  'asap rocky',
  'kid cudi',
  'childish gambino',
  'the neighbourhood',
  'cigarettes after sex',
  'chase atlantic',
  'tate mcrae',
  'gracie abrams',
  'benson boone',
  'chappell roan',
  'noah kahan',
  'alan walker',
  'avicii',
  'martin garrix',
  'kygo',
  'zedd',
  'diplo',
  'skrillex',
  'michael jackson',
  'queen',
  'ac dc',
  'metallica',
  'pink floyd',
  'radiohead',
  'green day',
  'katseye',
  'tyla',
  'charli xcx',
  'troye sivan',
  'miley cyrus',
  'katy perry',
  'maroon 5',
  'hanumankind',
  'kalmi',
  'rema',
  'busta rhymes',
  'lil pump',
  'teriyaki boyz',
  'ynw melly',
  'lil skies',
  'iann dior',
];

const PURE_WESTERN_GENRE_REGEX =
  /^(?:pop|rock|alternative|country|metal|hard rock|punk|r&b\/soul|hip-hop\/rap|rap|hip-hop|electronic|dance|house|techno|jazz|blues|indie pop|synthpop|singer\/songwriter|americana|folk rock|classic rock|grunge|afrobeats|soundtrack)$/i;
type GenreFamily =
  | 'hiphop'
  | 'pop'
  | 'desi_punjabi'
  | 'desi_hindi'
  | 'rock_metal'
  | 'rnb_soul'
  | 'electronic'
  | 'country_folk'
  | 'classical_devotional'
  | 'jazz_blues'
  | 'latin'
  | 'kpop_jpop';

function getOptionalMeta(track?: Track | null): Record<string, unknown> {
  return (track ?? {}) as unknown as Record<string, unknown>;
}

export function isGenericJunkTrack(track?: Track | null): boolean {
  if (!track) return true;
  const title = (track.title || '').trim();
  const artist = (track.artist || '').trim();
  const album = (track.album || '').trim();
  if (!title) return true;

  if (isCompilationOrJunkVideo(title, Number(track.duration) || 0, artist, '')) {
    return true;
  }

  const titleAndArtist = `${title} ${artist}`.trim();
  if (TITLE_ONLY_JUNK_REGEX.some((rx) => rx.test(titleAndArtist))) return true;

  const fullText = `${title} ${artist} ${album}`.trim();
  return HARD_SPAM_REGEX.test(fullText);
}

export function normalizeArtistKey(rawArtist?: string | null): string {
  if (!rawArtist) return '';
  const primary = extractPrimaryArtistName(rawArtist || '') || rawArtist;
  return primary
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\b(feat\.?|ft\.?|featuring|with|x|vs\.?|and|&)\b.*$/i, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractAllArtistKeys(rawArtist?: string | null): string[] {
  if (!rawArtist) return [];
  const parts = rawArtist
    .split(/\s*(?:,|&|\+|\/|\bx\b|\bvs\.?\b|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\band\b)\s*/i)
    .map((p) =>
      p
        .replace(/\(.*?\)|\[.*?\]/g, ' ')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
    )
    .filter((p) => p.length > 1);

  return Array.from(new Set(parts));
}

export function normalizeSongTitleKey(title?: string | null): string {
  if (!title) return '';
  return title
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]|\{.*?\}/g, ' ')
    .replace(/\b(official|video|audio|lyrics?|remix|slowed|reverb|sped\s*up|feat\.?|ft\.?)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function includesArtistHint(artistNorms: string[], combinedLower: string, hints: string[]): boolean {
  return hints.some((hint) => {
    if (artistNorms.includes(hint)) return true;
    if (hint.length >= 5 && combinedLower.includes(hint)) return true;
    return false;
  });
}

export function inferLanguageCode(track?: Track | null): string {
  if (!track) return 'unknown';
  const meta = getOptionalMeta(track);
  const explicit = typeof meta.language === 'string' ? meta.language.trim().toLowerCase() : '';
  if (
    explicit &&
    explicit !== 'unknown' &&
    explicit !== 'none' &&
    explicit !== 'instrumental' &&
    explicit !== 'other'
  ) {
    if (explicit === 'en' || explicit.startsWith('eng')) return 'en';
    if (explicit === 'hi' || explicit.startsWith('hin') || explicit === 'bollywood' || explicit === 'indipop') return 'hi';
    if (explicit === 'pa' || explicit.startsWith('pun')) return 'pa';
    if (explicit === 'hr' || explicit.startsWith('har')) return 'hr';
    if (explicit === 'ur' || explicit.startsWith('urd')) return 'ur';
    if (explicit === 'ml' || explicit.startsWith('mal')) return 'ml';
    if (explicit === 'ta' || explicit.startsWith('tam')) return 'ta';
    if (explicit === 'te' || explicit.startsWith('tel')) return 'te';
    if (explicit === 'kn' || explicit.startsWith('kan')) return 'kn';
    if (explicit === 'bn' || explicit.startsWith('ben')) return 'bn';
    if (explicit === 'mr' || explicit.startsWith('mar')) return 'mr';
    if (explicit === 'gu' || explicit.startsWith('guj')) return 'gu';
    if (explicit === 'bho' || explicit.startsWith('bhoj')) return 'bho';
    if (explicit === 'es' || explicit.startsWith('spa')) return 'es';
    if (explicit === 'fr' || explicit.startsWith('fra') || explicit.startsWith('fre')) return 'fr';
    if (explicit === 'ko' || explicit.startsWith('kor') || explicit === 'kpop' || explicit === 'k-pop') return 'ko';
    if (explicit === 'ja' || explicit.startsWith('jpn') || explicit === 'jpop' || explicit === 'j-pop') return 'ja';
    if (explicit === 'ar' || explicit.startsWith('ara')) return 'ar';
    if (explicit === 'ru' || explicit.startsWith('rus')) return 'ru';
    return explicit;
  }

  const extraTags = getExtraTagString(track);
  const combined = `${track.title || ''} ${track.artist || ''} ${track.album || ''} ${track.genre || ''} ${extraTags}`;
  if (/[\u0D00-\u0D7F]/.test(combined) || /\bmalayalam\b/i.test(combined)) return 'ml';
  if (/[\u0B80-\u0BFF]/.test(combined) || /\b(tamil|kollywood)\b/i.test(combined)) return 'ta';
  if (/[\u0C00-\u0C7F]/.test(combined) || /\b(telugu|tollywood)\b/i.test(combined)) return 'te';
  if (/[\u0C80-\u0CFF]/.test(combined) || /\bkannada\b/i.test(combined)) return 'kn';
  if (/[\u0980-\u09FF]/.test(combined) || /\bbengali\b/i.test(combined)) return 'bn';
  if (/[\u0A00-\u0A7F]/.test(combined) || /\b(punjabi|bhangra|pollywood)\b/i.test(combined)) return 'pa';
  if (/\bbhojpuri\b/i.test(combined)) return 'bho';
  if (/[\u0900-\u097F]/.test(combined) || /\b(hindi|bollywood|filmi|indipop|ghazal|qawwali|marathi)\b/i.test(combined)) return 'hi';
  if (/\b(haryanvi|hariyanvi|rohtakiya|sonipat\s*aala|chhaniwala|nyoliwala|kharkiya)\b/i.test(combined)) return 'hr';
  if (/\b(urdu|coke\s*studio)\b/i.test(combined)) return 'ur';
  if (/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/.test(combined) || /\b(japanese|j-?pop)\b/i.test(combined)) return 'ja';
  if (/[\uac00-\ud7af]/.test(combined) || /\b(korean|k-?pop)\b/i.test(combined)) return 'ko';
  if (/[\u0600-\u06ff]/.test(combined) || /\barabic\b/i.test(combined)) return 'ar';
  if (/[\u0400-\u04ff]/.test(combined)) return 'ru';
  if (/\b(spanish|reggaeton|latin|urbano)\b/i.test(combined)) return 'es';
  if (/\benglish\b/i.test(combined)) return 'en';

  const artistNorms = extractAllArtistKeys(track.artist);
  const primaryNorm = normalizeArtistKey(track.artist);
  if (primaryNorm && !artistNorms.includes(primaryNorm)) artistNorms.push(primaryNorm);
  const combinedLower = combined.toLowerCase();

  if (includesArtistHint(artistNorms, combinedLower, HARYANVI_ARTIST_HINTS)) return 'hr';
  if (includesArtistHint(artistNorms, combinedLower, PUNJABI_ARTIST_HINTS)) return 'pa';
  if (includesArtistHint(artistNorms, combinedLower, URDU_ARTIST_HINTS)) return 'ur';
  if (includesArtistHint(artistNorms, combinedLower, TAMIL_ARTIST_HINTS)) return 'ta';
  if (includesArtistHint(artistNorms, combinedLower, TELUGU_ARTIST_HINTS)) return 'te';
  if (includesArtistHint(artistNorms, combinedLower, HINDI_ARTIST_HINTS)) return 'hi';
  if (includesArtistHint(artistNorms, combinedLower, KPOP_ARTIST_HINTS)) return 'ko';
  if (includesArtistHint(artistNorms, combinedLower, JPOP_ARTIST_HINTS)) return 'ja';
  if (includesArtistHint(artistNorms, combinedLower, LATIN_ARTIST_HINTS)) return 'es';
  if (includesArtistHint(artistNorms, combinedLower, ENGLISH_ARTIST_HINTS)) return 'en';

const genreTrimmed = (track.genre || '').trim();
  const hasRegionalTag =
    /\b(hindi|punjabi|haryanvi|bollywood|tamil|telugu|malayalam|kannada|bengali|bhojpuri|marathi|urdu|regional|indian|desi|k-?pop|j-?pop|latin|korean|japanese)\b/i.test(
      combined
    );
  if (!hasRegionalTag && genreTrimmed && PURE_WESTERN_GENRE_REGEX.test(genreTrimmed)) {
    return 'en';
  }
  }

  return 'unknown';
}

function areLanguagesCompatible(langA: string, langB: string): boolean {
  if (langA === 'unknown' || langB === 'unknown') return true;
  if (langA === langB) return true;
  if ((langA === 'hi' && langB === 'ur') || (langA === 'ur' && langB === 'hi')) return true;
  return false;
}

function inferEraBucket(
  track?: Track | null
): 'classic' | 'golden_00s' | 'modern_10s' | 'contemporary_20s' | 'unknown' {
  if (!track) return 'unknown';
  const meta = getOptionalMeta(track);
  const year = typeof meta.year === 'number' ? meta.year : undefined;
  if (typeof year === 'number' && Number.isFinite(year)) {
    if (year < 1995) return 'classic';
    if (year < 2010) return 'golden_00s';
    if (year < 2020) return 'modern_10s';
    return 'contemporary_20s';
  }
  const text = `${track.title || ''} ${track.album || ''}`;
  const match = text.match(/\b(19[5-9]\d|20[0-2]\d)\b/);
  if (match) {
    const y = Number(match[1]);
    if (y < 1995) return 'classic';
    if (y < 2010) return 'golden_00s';
    if (y < 2020) return 'modern_10s';
    return 'contemporary_20s';
  }
  return 'unknown';
}

function getExtraTagString(track: Track): string {
  const meta = getOptionalMeta(track);
  const genres = Array.isArray(meta.genres) ? meta.genres.join(' ') : '';
  const moodTags = Array.isArray(meta.moodTags) ? meta.moodTags.join(' ') : '';
  return `${genres} ${moodTags}`.trim();
}

function extractGenreTokens(track?: Track | null): Set<string> {
  if (!track) return new Set();
  const normalizedRaw = `${track.genre || ''} ${getExtraTagString(track)}`
    .toLowerCase()
    .replace(/\bpunjabi\s+pop\b/g, 'punjabi_pop')
    .replace(/\bhindi\s+pop\b/g, 'hindi_pop')
    .replace(/\bindian\s+pop\b/g, 'indian_pop')
    .replace(/\bk[\s-]?pop\b/g, 'kpop')
    .replace(/\bj[\s-]?pop\b/g, 'jpop')
    .replace(/\blatin\s+pop\b/g, 'latin_pop')
    .replace(/[^\p{L}\p{N}\s_/-]/gu, ' ');
  return new Set(
    normalizedRaw
      .split(/[\s/-]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2 && !STOP_WORDS.has(t))
  );
}

function extractGenreFamilies(track?: Track | null): Set<GenreFamily> {
  const families = new Set<GenreFamily>();
  if (!track) return families;
  const raw = `${track.genre || ''} ${getExtraTagString(track)}`.toLowerCase();
  const isRegionalPop =
    /\b(punjabi|hindi|indian|bollywood|indipop|k-?pop|j-?pop|latin|regional\s+indian)\b/.test(raw);

  if (/\bpunjabi\b/.test(raw)) families.add('desi_punjabi');
  if (/\b(hindi|bollywood|filmi|indipop)\b/.test(raw)) families.add('desi_hindi');
  if (/\b(k-?pop|j-?pop)\b/.test(raw)) families.add('kpop_jpop');
  if (/\b(hip[\s-]?hop|rap|trap|drill|boom[\s-]?bap|dhh|phonk)\b/.test(raw)) families.add('hiphop');
  if (!isRegionalPop && /\b(pop|synthpop)\b/.test(raw)) families.add('pop');
  if (/\b(rock|metal|punk|grunge|alternative|indie\s*rock|hard\s*rock)\b/.test(raw)) families.add('rock_metal');
  if (/\b(r&b|rnb|soul|neo-?soul)\b/.test(raw)) families.add('rnb_soul');
  if (/\b(edm|electronic|dance|house|techno|trance|dubstep|club)\b/.test(raw)) families.add('electronic');
  if (/\b(country|folk|americana|acoustic|singer-?songwriter)\b/.test(raw)) families.add('country_folk');
  if (/\b(classical|devotional|bhajan|kirtan|shabad|gurbani|ghazal|sufi|qawwali|orchestra)\b/.test(raw)) {
    families.add('classical_devotional');
  }
  if (/\b(jazz|blues|swing)\b/.test(raw)) families.add('jazz_blues');
  if (/\b(latin|reggaeton|salsa|urbano)\b/.test(raw)) families.add('latin');
  return families;
}

function tokenizeTrackStyle(track: Track): string[] {
  const raw = [
    track.genre || '',
    getExtraTagString(track),
    track.album || '',
    track.title || '',
  ]
    .join(' ')
    .toLowerCase()
    .replace(/\bpunjabi\s+pop\b/g, 'punjabi_pop')
    .replace(/\bhindi\s+pop\b/g, 'hindi_pop')
    .replace(/\bindian\s+pop\b/g, 'indian_pop')
    .replace(/\bk[\s-]?pop\b/g, 'kpop')
    .replace(/\bj[\s-]?pop\b/g, 'jpop')
    .replace(/[^\p{L}\p{N}\s_-]/gu, ' ');

  return raw
    .split(/[\s-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

function computeVibeVector(tracks: Track[]) {
  const vec = {
    hiphopTrap: 0,
    melodicRnB: 0,
    acousticChill: 0,
    highEnergyDance: 0,
    darkMoody: 0,
    indieAlt: 0,
    classicalFolk: 0,
  };

  if (tracks.length === 0) return vec;

  const hasAny = (text: string, patterns: RegExp[]) => patterns.some((rx) => rx.test(text));

  for (const tr of tracks) {
    const text = `${tr.title || ''} ${tr.artist || ''} ${tr.album || ''} ${tr.genre || ''} ${getExtraTagString(tr)}`.toLowerCase();

    if (
      hasAny(text, [
        /\b(rap|hip\s*hop|trap|drill|boom\s*bap|dhh|desi\s*hip\s*hop|bars|flow|cypher|freestyle|phonk)\b/,
      ])
    ) {
      vec.hiphopTrap += 1;
    }
    if (hasAny(text, [/\b(r&b|rnb|soul|groove|smooth|velvet|slow\s*jam|neo-soul|synthpop)\b/])) {
      vec.melodicRnB += 1;
    }
    if (
      hasAny(text, [
        /\b(acoustic|unplugged|chill|lofi|lo-fi|ambient|calm|rain|ocean|sunset|sleep)\b/,
      ])
    ) {
      vec.acousticChill += 1;
    }
    if (
      hasAny(text, [
        /\b(edm|dance|club|party|bhangra|dhol|house|techno|bass|drop|hype|upbeat|festival|anthem|electronic|synth|gym|workout)\b/,
      ])
    ) {
      vec.highEnergyDance += 1;
    }
    if (
      hasAny(text, [
        /\b(dark|night|midnight|shadow|ghost|cold|bleed|sin|phantom|nocturnal|moody|after\s*hours)\b/,
      ])
    ) {
      vec.darkMoody += 1;
    }
    if (hasAny(text, [/\b(indie|alternative|alt|rock|punk|garage|shoegaze|bedroom\s*pop|metal)\b/])) {
      vec.indieAlt += 1;
    }
    if (
      hasAny(text, [
        /\b(classical|instrumental|orchestra|piano|violin|folk|traditional|ghazal|sufi|qawwali|bhajan|aarti|devotional|shabad|gurbani|acoustic\s*guitar)\b/,
      ])
    ) {
      vec.classicalFolk += 1;
    }
  }

  const n = tracks.length;
  (Object.keys(vec) as (keyof typeof vec)[]).forEach((k) => {
    vec[k] = Number((vec[k] / n).toFixed(3));
  });

  return vec;
}

function cosineSimilarityVibe(
  a: ArtistIdentityProfile['vibeVector'],
  b: ArtistIdentityProfile['vibeVector']
): number {
  const keys = Object.keys(a) as (keyof typeof a)[];
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (const k of keys) {
    dot += a[k] * b[k];
    magA += a[k] * a[k];
    magB += b[k] * b[k];
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

function tokenOverlapScore(
  tokensA: Map<string, number>,
  tokensB: Map<string, number>
): number {
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let shared = 0;
  let denom = 0;
  tokensA.forEach((weightA, tok) => {
    denom += weightA;
    const weightB = tokensB.get(tok);
    if (weightB) {
      shared += Math.min(weightA, weightB) * 1.4;
    }
  });
  return denom > 0 ? Math.min(1, shared / denom) : 0;
}

export function buildArtistIdentityProfile(
  seedTrack: Track | null | undefined,
  corpusTracks: Track[]
): ArtistIdentityProfile {
  const artistKey = normalizeArtistKey(seedTrack?.artist) || 'unknown-artist';
  const displayName =
    (extractPrimaryArtistName(seedTrack?.artist || '') || seedTrack?.artist || 'Unknown Artist').trim();

  const matchingTracks: Track[] = [];
  const collaborators = new Map<string, number>();

  for (const tr of corpusTracks) {
    if (!tr || isGenericJunkTrack(tr)) continue;
    const allKeys = extractAllArtistKeys(tr.artist);
    const primary = normalizeArtistKey(tr.artist);
    const matchesSeed =
      (artistKey && primary === artistKey) ||
      (artistKey && allKeys.includes(artistKey)) ||
      (seedTrack && tr.id === seedTrack.id);

    if (matchesSeed) {
      matchingTracks.push(tr);
      for (const k of allKeys) {
        if (k && k !== artistKey) {
          collaborators.set(k, (collaborators.get(k) ?? 0) + 1);
        }
      }
    }
  }

  if (seedTrack && !matchingTracks.some((t) => t.id === seedTrack.id)) {
    matchingTracks.unshift(seedTrack);
  }

  const styleTokens = new Map<string, number>();
  for (const tr of matchingTracks) {
    for (const tok of tokenizeTrackStyle(tr)) {
      styleTokens.set(tok, (styleTokens.get(tok) ?? 0) + 1);
    }
  }

  const representativeTrack: Track | null = seedTrack ?? matchingTracks[0] ?? null;
  let primaryLanguage = inferLanguageCode(representativeTrack);
  if (primaryLanguage === 'unknown') {
    for (const tr of matchingTracks) {
      const lang = inferLanguageCode(tr);
      if (lang !== 'unknown') {
        primaryLanguage = lang;
        break;
      }
    }
  }

  const eraBucket = inferEraBucket(representativeTrack);
  const vibeVector = computeVibeVector(matchingTracks);

  return {
    artistKey,
    displayName,
    primaryLanguage,
    eraBucket,
    styleTokens,
    vibeVector,
    collaborators,
    sampleTracks: matchingTracks.slice(0, 12),
  };
}

function buildCandidateProfile(track: Track): ArtistIdentityProfile {
  const artistKey = normalizeArtistKey(track.artist) || 'unknown-artist';
  const displayName =
    (extractPrimaryArtistName(track.artist || '') || track.artist || 'Unknown Artist').trim();
  const styleTokens = new Map<string, number>();
  for (const tok of tokenizeTrackStyle(track)) {
    styleTokens.set(tok, (styleTokens.get(tok) ?? 0) + 1);
  }

  return {
    artistKey,
    displayName,
    primaryLanguage: inferLanguageCode(track),
    eraBucket: inferEraBucket(track),
    styleTokens,
    vibeVector: computeVibeVector([track]),
    collaborators: new Map(),
    sampleTracks: [track],
  };
}

export function isMusicallyCoherent(
  anchorTrack: Track | null | undefined,
  candidate: Track
): boolean {
  if (!candidate || isGenericJunkTrack(candidate)) return false;
  if (!anchorTrack) return true;

 const anchorLang = inferLanguageCode(anchorTrack);
  const candLang = inferLanguageCode(candidate);

  if (!areLanguagesCompatible(anchorLang, candLang)) {
    return false;
  }

  if (anchorLang !== 'unknown' && candLang === 'unknown') {
    const anchorKeys = extractAllArtistKeys(anchorTrack.artist);
    const candKeys = extractAllArtistKeys(candidate.artist);
    const sharesArtist =
      (normalizeArtistKey(anchorTrack.artist) &&
        normalizeArtistKey(anchorTrack.artist) === normalizeArtistKey(candidate.artist)) ||
      candKeys.some((k) => anchorKeys.includes(k));
    if (!sharesArtist) {
      const candFamilies = extractGenreFamilies(candidate);
      if (anchorLang === 'en') {
        const hasWesternFamily =
          candFamilies.has('pop') ||
          candFamilies.has('hiphop') ||
          candFamilies.has('rock_metal') ||
          candFamilies.has('rnb_soul') ||
          candFamilies.has('electronic') ||
          candFamilies.has('country_folk') ||
          candFamilies.has('jazz_blues');
        if (!hasWesternFamily) return false;
      } else if (anchorLang === 'pa') {
        if (!candFamilies.has('desi_punjabi')) return false;
      } else if (anchorLang === 'hi' || anchorLang === 'ur') {
        if (!candFamilies.has('desi_hindi')) return false;
      } else if (anchorLang === 'ko' || anchorLang === 'ja') {
        if (!candFamilies.has('kpop_jpop')) return false;
      } else if (anchorLang === 'es') {
        if (!candFamilies.has('latin')) return false;
      } else {
        return false;
      }
    }
  }

  const anchorVibe = computeVibeVector([anchorTrack]);
  const candVibe = computeVibeVector([candidate]);

  const anchorQuiet =
    (anchorVibe.acousticChill > 0.6 || anchorVibe.classicalFolk > 0.6) &&
    anchorVibe.highEnergyDance === 0 &&
    anchorVibe.hiphopTrap === 0;
  const candHeavy = candVibe.highEnergyDance > 0.6 || candVibe.hiphopTrap > 0.7;
  if (anchorQuiet && candHeavy) return false;

  const anchorHeavy =
    (anchorVibe.highEnergyDance > 0.6 || anchorVibe.hiphopTrap > 0.7) &&
    anchorVibe.acousticChill === 0 &&
    anchorVibe.classicalFolk === 0;
  const candQuiet =
    (candVibe.acousticChill > 0.7 || candVibe.classicalFolk > 0.7) &&
    candVibe.highEnergyDance === 0 &&
    candVibe.hiphopTrap === 0;
  if (anchorHeavy && candQuiet) return false;

  return true;
}

export function scoreUniversalCandidate(
  candidate: Track,
  ctx: UniversalRecommendationContext
): number {
  if (!candidate || isGenericJunkTrack(candidate)) return -10000;
  if (ctx.failedStreamIds?.has(candidate.id)) return -5000;
  if (ctx.bannedIds?.includes(candidate.id)) return -4000;

  const titleKey = normalizeSongTitleKey(candidate.title);
  if (ctx.sessionPlayedIds?.has(candidate.id)) return -1200;
  if (titleKey && ctx.sessionPlayedTitles?.has(titleKey)) return -1100;

  const allCorpus = [...(ctx.historyTracks || []), ...(ctx.candidatePool || [])];
  const referenceTrack = ctx.currentTrack ?? ctx.anchorTrack ?? null;
  const anchorTrack = ctx.anchorTrack ?? ctx.currentTrack ?? null;

  const activeArtistProfile = buildArtistIdentityProfile(referenceTrack, allCorpus);
  const anchorProfile = anchorTrack ? buildArtistIdentityProfile(anchorTrack, allCorpus) : null;
  const candProfile = buildCandidateProfile(candidate);

  let score = 0;

  const targetLang =
    anchorProfile?.primaryLanguage && anchorProfile.primaryLanguage !== 'unknown'
      ? anchorProfile.primaryLanguage
      : activeArtistProfile.primaryLanguage;

  if (targetLang !== 'unknown') {
    if (candProfile.primaryLanguage !== 'unknown') {
      if (candProfile.primaryLanguage === targetLang) {
        score += targetLang === 'en' ? 26 : 34;
      } else if (areLanguagesCompatible(targetLang, candProfile.primaryLanguage)) {
        score += 22;
      } else {
        score -= 400;
      }
    } else if (
      !extractAllArtistKeys(candidate.artist).includes(activeArtistProfile.artistKey) &&
      (!anchorProfile || !extractAllArtistKeys(candidate.artist).includes(anchorProfile.artistKey))
    ) {
      score -= targetLang === 'en' ? 28 : 38;
    }
  }

  const candArtistKeys = extractAllArtistKeys(candidate.artist);
  const isSamePrimaryArtist =
    Boolean(activeArtistProfile.artistKey) &&
    candProfile.artistKey === activeArtistProfile.artistKey;
  const isSameAnchorArtist =
    Boolean(anchorProfile?.artistKey) &&
    candProfile.artistKey === anchorProfile?.artistKey;

  if (isSamePrimaryArtist) {
    score += ctx.sessionPlayedArtists?.has(candProfile.artistKey) ? 18 : 42;
  } else if (isSameAnchorArtist) {
    score += ctx.sessionPlayedArtists?.has(candProfile.artistKey) ? 14 : 32;
  } else {
    let collabBoost = 0;
    for (const k of candArtistKeys) {
      if (activeArtistProfile.collaborators.has(k)) {
        collabBoost += 28;
      }
      if (anchorProfile?.collaborators.has(k)) {
        collabBoost += 18;
      }
    }
    score += Math.min(45, collabBoost);

    if (ctx.preferDiscovery && !ctx.sessionPlayedArtists?.has(candProfile.artistKey)) {
      score += 10;
    } else if (ctx.sessionPlayedArtists?.has(candProfile.artistKey)) {
      score -= 12;
    }
  }

  const seedRef = anchorTrack ?? referenceTrack;
  const seedSamples = [
    ...(seedRef ? [seedRef] : []),
    ...activeArtistProfile.sampleTracks.slice(0, 6),
    ...(anchorProfile?.sampleTracks.slice(0, 6) ?? []),
  ];
  const seedGenres = new Set<string>();
  const seedFamilies = new Set<GenreFamily>();
  for (const sTrack of seedSamples) {
    extractGenreTokens(sTrack).forEach((g) => seedGenres.add(g));
    extractGenreFamilies(sTrack).forEach((f) => seedFamilies.add(f));
  }
  const candGenres = extractGenreTokens(candidate);
  const candFamilies = extractGenreFamilies(candidate);

  let sharedGenres = 0;
  if (seedGenres.size > 0 && candGenres.size > 0) {
    seedGenres.forEach((g) => {
      if (candGenres.has(g)) sharedGenres += 1;
    });
  }

  let sharedFamilies = 0;
  if (seedFamilies.size > 0 && candFamilies.size > 0) {
    seedFamilies.forEach((f) => {
      if (candFamilies.has(f)) sharedFamilies += 1;
    });
  }

  if (sharedGenres > 0 || sharedFamilies > 0) {
    score += Math.min(28, sharedGenres * 14 + sharedFamilies * 12);
  } else if (
    seedFamilies.size > 0 &&
    candFamilies.size > 0 &&
    !isSamePrimaryArtist &&
    !isSameAnchorArtist
  ) {
    score -= 16;
  }

  const vibeSimCurrent = cosineSimilarityVibe(
    activeArtistProfile.vibeVector,
    candProfile.vibeVector
  );
  const vibeSimAnchor = anchorProfile
    ? cosineSimilarityVibe(anchorProfile.vibeVector, candProfile.vibeVector)
    : vibeSimCurrent;

  score += vibeSimCurrent * 36 + vibeSimAnchor * 18;

  const tokenSimCurrent = tokenOverlapScore(
    activeArtistProfile.styleTokens,
    candProfile.styleTokens
  );
  const tokenSimAnchor = anchorProfile
    ? tokenOverlapScore(anchorProfile.styleTokens, candProfile.styleTokens)
    : tokenSimCurrent;

  score += tokenSimCurrent * 28 + tokenSimAnchor * 14;

  if (activeArtistProfile.eraBucket !== 'unknown' && candProfile.eraBucket !== 'unknown') {
    if (activeArtistProfile.eraBucket === candProfile.eraBucket) {
      score += 12;
    } else {
      score -= 14;
    }
  }

  const stat = ctx.flowStats?.[candidate.id];
  if (stat) {
    score += Math.min(6, (stat.plays || 0) * 1.5);
    score -= (stat.skips || 0) * 18;
  }
  if (ctx.favoriteIds?.includes(candidate.id)) {
    score += 6;
  }

  const recentIdx = ctx.recentIds ? ctx.recentIds.indexOf(candidate.id) : -1;
  if (recentIdx >= 0) {
    score -= Math.max(45, 130 - recentIdx * 5);
  }

  return score;
}

export function rankUniversalRecommendations(
  ctx: UniversalRecommendationContext
): Track[] {
  const limit = ctx.limit ?? 14;
  const anchor = ctx.anchorTrack ?? ctx.currentTrack ?? null;

  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();
  const filtered: Track[] = [];

  for (const tr of ctx.candidatePool || []) {
    if (!tr || !tr.id || !tr.title) continue;
    if (seenIds.has(tr.id)) continue;
    if (isGenericJunkTrack(tr)) continue;
    if (ctx.failedStreamIds?.has(tr.id)) continue;
    if (ctx.bannedIds?.includes(tr.id)) continue;
    if (ctx.sessionPlayedIds?.has(tr.id)) continue;

    const tKey = normalizeSongTitleKey(tr.title);
    if (tKey && (seenTitles.has(tKey) || ctx.sessionPlayedTitles?.has(tKey))) continue;
    if (!isMusicallyCoherent(anchor, tr)) continue;

    seenIds.add(tr.id);
    if (tKey) seenTitles.add(tKey);
    filtered.push(tr);
  }

  const scoredList = filtered
    .map((tr) => ({ track: tr, score: scoreUniversalCandidate(tr, ctx) }))
    .sort((a, b) => b.score - a.score);

  const minThreshold = ctx.strictRelevance ? 25 : -50;
  const aboveThreshold = scoredList
    .filter((item) => item.score >= minThreshold)
    .map((item) => item.track);
  const recentFallbackSet = new Set(ctx.recentIds || []);
  const safeFallback = scoredList
    .filter((item) => item.score >= 0 || (item.score > -200 && recentFallbackSet.has(item.track.id)))
    .map((item) => item.track);
  const pool = aboveThreshold.length > 0 ? aboveThreshold : safeFallback;

  const result: Track[] = [];
  const deferred: Track[] = [];
  const artistCounts = new Map<string, number>();

  for (const tr of pool) {
    const aKey = normalizeArtistKey(tr.artist) || tr.id;
    const count = artistCounts.get(aKey) ?? 0;
    if (count < 2) {
      result.push(tr);
      artistCounts.set(aKey, count + 1);
    } else {
      deferred.push(tr);
    }
    if (result.length >= limit) break;
  }

  for (const tr of deferred) {
    if (result.length >= limit) break;
    result.push(tr);
  }

  return result;
}
