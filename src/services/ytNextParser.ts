import { cleanYoutubeChannelName, isCompilationOrJunkVideo } from './artistTrackFilter.ts';

export interface YtNextItem {
  videoId: string;
  title: string;
  artist: string;
  duration: number;
  thumbnail: string;
  album?: string;
  releaseYear?: number;
  isVideo?: boolean;
}

function parseLength(text?: string): number {
  if (!text) return 0;
  const parts = text.split(':').map((n) => parseInt(n, 10));
  if (parts.length < 2 || parts.length > 3 || parts.some(Number.isNaN)) return 0;
  return parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0] * 3600 + parts[1] * 60 + parts[2];
}

interface TextRuns {
  simpleText?: string;
  runs?: { text?: string }[];
}

const joinRuns = (t?: TextRuns) => t?.simpleText || t?.runs?.map((r) => r.text || '').join('') || '';

type Pvr = {
  videoId?: string;
  title?: TextRuns;
  shortBylineText?: TextRuns;
  longBylineText?: TextRuns;
  lengthText?: TextRuns;
  thumbnail?: { thumbnails?: { url?: string }[] };
  navigationEndpoint?: {
    watchEndpoint?: {
      watchEndpointMusicSupportedConfigs?: { watchEndpointMusicConfig?: { musicVideoType?: string } };
    };
  };
};

/** Finds the radio queue in either the YouTube Music or the plain YouTube "next" response. */
function panelContents(data: unknown): Record<string, unknown>[] {
  const d = data as {
    contents?: {
      singleColumnMusicWatchNextResultsRenderer?: {
        tabbedRenderer?: {
          watchNextTabbedResultsRenderer?: {
            tabs?: { tabRenderer?: { content?: { musicQueueRenderer?: { content?: { playlistPanelRenderer?: { contents?: Record<string, unknown>[] } } } } } }[];
          };
        };
      };
      twoColumnWatchNextResults?: { playlist?: { playlist?: { contents?: Record<string, unknown>[] } } };
    };
    continuationContents?: {
      playlistPanelContinuation?: {
        contents?: Record<string, unknown>[];
      };
    };
  };
  const music =
    d?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs?.[0]?.tabRenderer
      ?.content?.musicQueueRenderer?.content?.playlistPanelRenderer?.contents;
  if (music && music.length > 0) return music;
  const cont = d?.continuationContents?.playlistPanelContinuation?.contents;
  if (cont && cont.length > 0) return cont;
  return d?.contents?.twoColumnWatchNextResults?.playlist?.playlist?.contents ?? [];
}

type ContinuationEntry = {
  nextRadioContinuationData?: { continuation?: string };
  nextContinuationData?: { continuation?: string };
};

/** Reads the next-page radio continuation token from a YouTube Music `/next` response (page 1 or continuation page). */
export function extractYtNextContinuation(data: unknown): string {
  const d = data as {
    contents?: {
      singleColumnMusicWatchNextResultsRenderer?: {
        tabbedRenderer?: {
          watchNextTabbedResultsRenderer?: {
            tabs?: {
              tabRenderer?: {
                content?: {
                  musicQueueRenderer?: {
                    content?: { playlistPanelRenderer?: { continuations?: ContinuationEntry[] } };
                  };
                };
              };
            }[];
          };
        };
      };
    };
    continuationContents?: {
      playlistPanelContinuation?: {
        continuations?: ContinuationEntry[];
      };
    };
  };
  const firstCont =
    d?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs?.[0]?.tabRenderer
      ?.content?.musicQueueRenderer?.content?.playlistPanelRenderer?.continuations?.[0] ??
    d?.continuationContents?.playlistPanelContinuation?.continuations?.[0];
  return (
    firstCont?.nextRadioContinuationData?.continuation ||
    firstCont?.nextContinuationData?.continuation ||
    ''
  );
}

/** Splits a YouTube Music byline ("Artist • Album • 2019" or "Artist • 417M views • 2.4M likes"). */
function parseMusicByline(t?: TextRuns): {
  artist: string;
  album?: string;
  releaseYear?: number;
  isVideo: boolean;
} {
  const runs = t?.runs;
  if (!runs || runs.length === 0) return { artist: joinRuns(t), isVideo: false };
  const segments: string[] = [];
  let current = '';
  for (const r of runs) {
    const raw = r.text || '';
    const trimmed = raw.trim();
    if (trimmed === '•' || trimmed === '·') {
      if (current.trim()) segments.push(current.trim());
      current = '';
    } else {
      current += raw;
    }
  }
  if (current.trim()) segments.push(current.trim());

  const fullText = segments.join(' • ');
  const isVideo = /\bviews\b/i.test(fullText) || /\blikes\b/i.test(fullText);
  const artist = segments[0] || joinRuns(t);
  let album: string | undefined;
  let releaseYear: number | undefined;
  for (const seg of segments.slice(1)) {
    if (/^(?:19|20)\d{2}$/.test(seg)) {
      releaseYear = parseInt(seg, 10);
    } else if (!isVideo && !album && !/\b(?:views|likes|plays)\b/i.test(seg)) {
      album = seg;
    }
  }
  return { artist, album, releaseYear, isVideo };
}

const RADIO_SPAM_MIX_RX =
  /\b(?:\d+\s*[-\s]?\s*min(?:ute)?s?\s*[-\s]?\s*mix|trending\s+(?:version|remix|mix|edit|mash[\s-]?up)|(?:wedding|status|reels?|shorts?|instagram)\s+(?:trending\s+)?version)\b/i;

function isRadioSpamMixOrVersion(title: string, album?: string): boolean {
  if (RADIO_SPAM_MIX_RX.test(title)) return true;
  if (album && RADIO_SPAM_MIX_RX.test(album)) return true;
  return false;
}

/**
 * Reads the song list out of a YouTube / YouTube Music "watch next" response (the radio mix for one video).
 * The playing video itself, very short or very long videos, and compilations/junk uploads are skipped.
 * In a YouTube Music response, official songs (ATV) are kept ahead of music videos, and user uploads / podcasts are dropped.
 */
export function parseYtNextResponse(data: unknown, seedVideoId: string, limit = 30): YtNextItem[] {
  const contents = panelContents(data);
  const songs: YtNextItem[] = [];
  const videos: YtNextItem[] = [];
  const seen = new Set<string>();
  for (const entry of contents) {
    const wrapper = entry as {
      playlistPanelVideoRenderer?: Pvr;
      playlistPanelVideoWrapperRenderer?: { primaryRenderer?: { playlistPanelVideoRenderer?: Pvr } };
    };
    const pvr = wrapper?.playlistPanelVideoRenderer ?? wrapper?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
    if (!pvr?.videoId || pvr.videoId === seedVideoId || seen.has(pvr.videoId)) continue;
    const kind = pvr.navigationEndpoint?.watchEndpoint?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType;
    if (kind && kind !== 'MUSIC_VIDEO_TYPE_ATV' && kind !== 'MUSIC_VIDEO_TYPE_OMV') continue;
    const title = joinRuns(pvr.title);
    const bylineMeta = kind
      ? parseMusicByline(pvr.longBylineText)
      : { artist: joinRuns(pvr.shortBylineText) || joinRuns(pvr.longBylineText), isVideo: false };
    const fallbackShortArtist = kind ? parseMusicByline(pvr.shortBylineText).artist : '';
    const rawArtist = bylineMeta.artist || fallbackShortArtist;
    if (!title || !rawArtist) continue;
    if (/[°•●★☆✦✧]/.test(rawArtist)) continue;
    const artist = cleanYoutubeChannelName(rawArtist) || rawArtist;
    const duration = parseLength(pvr.lengthText?.simpleText || joinRuns(pvr.lengthText));
    if (duration < 45 || duration > 540) continue;
    if (isCompilationOrJunkVideo(title, duration, artist, '')) continue;
    if (isRadioSpamMixOrVersion(title, bylineMeta.album)) continue;
    const thumbs = pvr.thumbnail?.thumbnails ?? [];
    const rawThumb = thumbs[thumbs.length - 1]?.url || '';
    const thumbnail = rawThumb.startsWith('//')
      ? `https:${rawThumb}`
      : rawThumb.startsWith('https://')
        ? rawThumb
        : `https://i.ytimg.com/vi/${pvr.videoId}/hqdefault.jpg`;
    seen.add(pvr.videoId);
    const isVideo = kind === 'MUSIC_VIDEO_TYPE_OMV' || bylineMeta.isVideo;
    (isVideo ? videos : songs).push({
      videoId: pvr.videoId,
      title,
      artist,
      duration,
      thumbnail,
      album: bylineMeta.album,
      releaseYear: bylineMeta.releaseYear,
      isVideo,
    });
  }
  return [...songs, ...videos].slice(0, limit);
}

type MusicRow = {
  playlistItemData?: { videoId?: string };
  overlay?: {
    musicItemThumbnailOverlayRenderer?: {
      content?: { musicPlayButtonRenderer?: { playNavigationEndpoint?: { watchEndpoint?: { videoId?: string } } } };
    };
  };
  flexColumns?: { musicResponsiveListItemFlexColumnRenderer?: { text?: TextRuns } }[];
  thumbnail?: { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: { url?: string }[] } } };
};

function collectRows(node: unknown, out: MusicRow[], depth = 0): void {
  if (!node || typeof node !== 'object' || depth > 14) return;
  if (Array.isArray(node)) {
    for (const n of node) collectRows(n, out, depth + 1);
    return;
  }
  const rec = node as Record<string, unknown>;
  if (rec.musicResponsiveListItemRenderer) out.push(rec.musicResponsiveListItemRenderer as MusicRow);
  for (const key of Object.keys(rec)) {
    if (key === 'musicResponsiveListItemRenderer') continue;
    collectRows(rec[key], out, depth + 1);
  }
}

/** Reads the song rows out of a YouTube Music search response made with the "Songs" filter. */
export function parseYtMusicSearchResponse(data: unknown, limit = 25): YtNextItem[] {
  const rows: MusicRow[] = [];
  collectRows(data, rows);
  const out: YtNextItem[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const videoId =
      row.playlistItemData?.videoId ||
      row.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint
        ?.watchEndpoint?.videoId;
    if (!videoId || seen.has(videoId)) continue;
    const cols = row.flexColumns ?? [];
    const title = joinRuns(cols[0]?.musicResponsiveListItemFlexColumnRenderer?.text).trim();
    const sub = cols[1]?.musicResponsiveListItemFlexColumnRenderer?.text;
    if (!title || !sub) continue;
    const subText = joinRuns(sub);
    const parts = subText.split(' • ').map((x) => x.trim()).filter(Boolean);
    const durationText = parts.find((x) => /^\d{1,2}:\d{2}(?::\d{2})?$/.test(x));
    const artist = parts.find((x) => !/^\d{1,2}:\d{2}(?::\d{2})?$/.test(x) && !/^(song|video)$/i.test(x));
    if (!artist) continue;
    const thumbs = row.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
    seen.add(videoId);
    out.push({
      videoId,
      title,
      artist,
      duration: parseLength(durationText),
      thumbnail: thumbs[thumbs.length - 1]?.url || '',
    });
    if (out.length >= limit) break;
  }
  return out;
}
