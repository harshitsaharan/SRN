/**
 * Shared artist-credit parsing helpers.
 *
 * Matches explicit `A x B` collaboration syntax only when `x` (or `×`) sits
 * between two non-connector artist tokens, preserving artist names like
 * "X Ambassadors" and "Lil Nas X" while splitting explicit collaborations
 * such as "Drake x Future" or "X Ambassadors x Tom Morello".
 */
export const EXPLICIT_COLLAB_X_PATTERN =
  '(?<=[^\\s,;.:&|/•+\\-—–~=(\\[\\{])(?<!\\b(?:feat(?:uring)?|ft|with|vs|and))\\s+[x×]\\s+(?!(?:feat(?:uring)?\\.?|ft\\.?|with|vs\\.?|and|[&,;/|•+\\(\\[\\]\\{\\}\\-—–])(?:\\s|$))(?=[^\\s,;.:&|/•+\\-—–~=(\\[\\{\\]\\)}])';

export interface SplitArtistOptions {
  includeSlash?: boolean;
  includeSemicolon?: boolean;
  includePipe?: boolean;
  includeBullet?: boolean;
  includePlus?: boolean;
  includeWith?: boolean;
  includeAnd?: boolean;
  includeVs?: boolean;
}

export function splitArtistCreditsList(
  rawArtist?: string,
  options: SplitArtistOptions = {}
): string[] {
  const safe = typeof rawArtist === 'string' ? rawArtist.trim() : '';
  if (!safe) return [];

  const punct = [
    ',',
    '&',
    options.includeSemicolon ? ';' : '',
    options.includePipe ? '|' : '',
    options.includeBullet ? '•' : '',
    options.includeSlash ? '/' : '',
    options.includePlus ? '\\+' : '',
  ]
    .filter(Boolean)
    .join('');

  const wordParts = [
    '\\bfeat(?:uring)?(?:\\.(?!\\w)|\\b)',
    '\\bft(?:\\.(?!\\w)|\\b)',
    options.includeWith ? '\\bwith\\b' : '',
    options.includeAnd ? '\\band\\b' : '',
    options.includeVs ? '\\bvs(?:\\.(?!\\w)|\\b)' : '',
  ].filter(Boolean);

  const separator = new RegExp(
    `\\s*(?:[${punct}]|${wordParts.join('|')}|${EXPLICIT_COLLAB_X_PATTERN})\\s*`,
    'i'
  );

  return safe
    .split(separator)
    .map((part) => part.trim())
    .filter(Boolean);
}

const TRAILING_COLLAB_REGEX = new RegExp(
  `(?:\\b(?:feat(?:uring)?|ft|vs)(?:\\.(?!\\w)|\\b)|\\b(?:with|and)\\b|&|${EXPLICIT_COLLAB_X_PATTERN}).*$`,
  'i'
);

export function stripTrailingCollaborationSuffix(artist: string): string {
  return artist.replace(TRAILING_COLLAB_REGEX, '');
}
