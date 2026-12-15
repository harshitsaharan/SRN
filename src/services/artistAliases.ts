/** Artists who credit themselves under more than one name. Credits that are an alias of an earlier credit are dropped. */
const ALIAS_GROUPS: string[][] = [
  ['kanye west', 'ye', 'yeezy'],
  ['diddy', 'p diddy', 'puff daddy', 'sean combs', 'sean diddy combs'],
  ['snoop dogg', 'snoop doggy dogg', 'snoop lion'],
  ['the weeknd', 'weeknd', 'abel tesfaye'],
  ['jay z', 'jay-z', 'jayz', 'shawn carter'],
  ['lil wayne', 'weezy', 'dwayne carter'],
  ['eminem', 'slim shady', 'marshall mathers'],
  ['yo yo honey singh', 'honey singh', 'yo yo honey singh'],
  ['travis scott', 'jacques webster'],
  ['a$ap rocky', 'asap rocky'],
  ['a$ap ferg', 'asap ferg'],
  ['mf doom', 'doom', 'madvillain'],
];

const ALIAS_TO_CANON = new Map<string, string>();
for (const group of ALIAS_GROUPS) for (const name of group) ALIAS_TO_CANON.set(name, group[0]);

function canonicalKey(name: string): string {
  const key = name
    .toLowerCase()
    .replace(/[^a-z0-9$ऀ-ॿ਀-੿\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return ALIAS_TO_CANON.get(key) ?? key;
}

export function sameArtistName(a: string, b: string): boolean {
  return canonicalKey(a) === canonicalKey(b);
}

/** Keeps the first spelling of each artist and drops later credits that are the same artist under another name. */
export function dedupeArtistAliases(names: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of names) {
    const key = canonicalKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}
