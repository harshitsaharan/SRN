import { cleanYoutubeChannelName, isCompilationOrJunkVideo } from './artistTrackFilter.ts';

export interface YtNextItem {
  videoId: string;
  title: string;
  artist: string;
  duration: number;
  thumbnail: string;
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

/**
 * Reads the song list out of a YouTube "watch next" response (the radio mix for one video).
 * The playing video itself, very short or very long videos, and compilations/junk uploads are skipped.
 */
export function parseYtNextResponse(data: unknown, seedVideoId: string, limit = 30): YtNextItem[] {
  const contents =
    (
      data as {
        contents?: {
          twoColumnWatchNextResults?: {
            playlist?: { playlist?: { contents?: { playlistPanelVideoRenderer?: Record<string, unknown> }[] } };
          };
        };
      }
    )?.contents?.twoColumnWatchNextResults?.playlist?.playlist?.contents ?? [];
  const out: YtNextItem[] = [];
  const seen = new Set<string>();
  for (const entry of contents) {
    const pvr = entry?.playlistPanelVideoRenderer as
      | {
          videoId?: string;
          title?: TextRuns;
          shortBylineText?: TextRuns;
          longBylineText?: TextRuns;
          lengthText?: TextRuns;
          thumbnail?: { thumbnails?: { url?: string }[] };
        }
      | undefined;
    if (!pvr?.videoId || pvr.videoId === seedVideoId || seen.has(pvr.videoId)) continue;
    const title = joinRuns(pvr.title);
    const rawArtist = joinRuns(pvr.shortBylineText) || joinRuns(pvr.longBylineText);
    if (!title || !rawArtist) continue;
    if (/[°•●★☆✦✧]/.test(rawArtist)) continue;
    const artist = cleanYoutubeChannelName(rawArtist) || rawArtist;
    const duration = parseLength(pvr.lengthText?.simpleText);
    if (duration < 45 || duration > 540) continue;
    if (isCompilationOrJunkVideo(title, duration, artist, '')) continue;
    const thumbs = pvr.thumbnail?.thumbnails ?? [];
    const rawThumb = thumbs[thumbs.length - 1]?.url || '';
    const thumbnail = rawThumb.startsWith('//')
      ? `https:${rawThumb}`
      : rawThumb.startsWith('https://')
        ? rawThumb
        : `https://i.ytimg.com/vi/${pvr.videoId}/hqdefault.jpg`;
    seen.add(pvr.videoId);
    out.push({ videoId: pvr.videoId, title, artist, duration, thumbnail });
    if (out.length >= limit) break;
  }
  return out;
}
