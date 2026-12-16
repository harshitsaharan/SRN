import type { PlaybackEvent, Track } from '../types/music';

/**
 * "Rewind": what the listener actually played in a period, computed only from their own playback events.
 * A play counts when a song started; minutes are estimated from finished plays (full length) and skipped plays (~25 s).
 */

export type RewindPeriod = 'month' | 'year' | 'all';

export interface RewindSong {
  track: Track;
  plays: number;
}

export interface RewindArtist {
  name: string;
  plays: number;
  cover: string;
}

export interface RewindAlbum {
  title: string;
  artist: string;
  plays: number;
  cover: string;
  tracks: Track[];
}

export interface RewindResult {
  period: RewindPeriod;
  plays: number;
  minutes: number;
  uniqueSongs: number;
  songs: RewindSong[];
  artists: RewindArtist[];
  albums: RewindAlbum[];
  /** 24 counts, plays that started in each hour of the local day. */
  hours: number[];
  peakHour: number | null;
  /** 0 = Sunday. */
  busiestWeekday: number | null;
  /** Longest run of consecutive days with at least one play. */
  longestStreak: number;
  since: number;
}

const DAY_MS = 86_400_000;
const SKIP_SECONDS = 25;

export function periodStart(period: RewindPeriod, now: number): number {
  if (period === 'all') return 0;
  const d = new Date(now);
  if (period === 'month') return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  return new Date(d.getFullYear(), 0, 1).getTime();
}

function primaryArtistName(track: Track): string {
  return (track.artist.split(/,|&| feat\.? | ft\.? | x /i)[0] ?? track.artist).trim();
}

function dayKey(ts: number): number {
  const d = new Date(ts);
  return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / DAY_MS);
}

export function buildRewind(
  events: PlaybackEvent[],
  trackById: (id: string) => Track | undefined,
  period: RewindPeriod,
  now: number = Date.now(),
  limits = { songs: 10, artists: 8, albums: 6 }
): RewindResult {
  const since = periodStart(period, now);
  const playsByTrack = new Map<string, number>();
  const hours = new Array<number>(24).fill(0);
  const weekdays = new Array<number>(7).fill(0);
  const days = new Set<number>();
  let seconds = 0;
  let plays = 0;

  for (const event of events) {
    if (event.created_at < since || event.created_at > now) continue;
    const track = trackById(event.track_id);
    if (event.event_type === 'play_start') {
      plays += 1;
      playsByTrack.set(event.track_id, (playsByTrack.get(event.track_id) ?? 0) + 1);
      const date = new Date(event.created_at);
      hours[date.getHours()] += 1;
      weekdays[date.getDay()] += 1;
      days.add(dayKey(event.created_at));
    } else if (event.event_type === 'play_completed') {
      seconds += track?.duration && track.duration > 0 ? track.duration : 180;
    } else if (event.event_type === 'skip_early') {
      seconds += SKIP_SECONDS;
    }
  }

  const songs: RewindSong[] = [];
  const artistMap = new Map<string, RewindArtist>();
  const albumMap = new Map<string, RewindAlbum>();
  for (const [id, count] of playsByTrack) {
    const track = trackById(id);
    if (!track) continue;
    songs.push({ track, plays: count });
    const name = primaryArtistName(track);
    const artistKey = name.toLocaleLowerCase();
    const artist = artistMap.get(artistKey) ?? { name, plays: 0, cover: '' };
    artist.plays += count;
    if (!artist.cover && track.coverUrl) artist.cover = track.coverUrl;
    artistMap.set(artistKey, artist);
    const albumTitle = (track.album ?? '').trim();
    if (albumTitle && !/^(single|unknown|artist album)$/i.test(albumTitle) && !/ album$/i.test(albumTitle)) {
      const albumKey = `${albumTitle.toLocaleLowerCase()}|${artistKey}`;
      const album = albumMap.get(albumKey) ?? { title: albumTitle, artist: name, plays: 0, cover: '', tracks: [] };
      album.plays += count;
      album.tracks.push(track);
      if (!album.cover && track.coverUrl) album.cover = track.coverUrl;
      albumMap.set(albumKey, album);
    }
  }

  songs.sort((a, b) => b.plays - a.plays || (b.track.addedAt ?? 0) - (a.track.addedAt ?? 0));
  const artists = [...artistMap.values()].sort((a, b) => b.plays - a.plays);
  const albums = [...albumMap.values()].sort((a, b) => b.plays - a.plays);

  const peak = Math.max(...hours);
  const weekPeak = Math.max(...weekdays);
  const sortedDays = [...days].sort((a, b) => a - b);
  let streak = 0;
  let run = 0;
  for (let i = 0; i < sortedDays.length; i++) {
    run = i > 0 && sortedDays[i] - sortedDays[i - 1] === 1 ? run + 1 : 1;
    streak = Math.max(streak, run);
  }

  return {
    period,
    plays,
    minutes: Math.round(seconds / 60),
    uniqueSongs: playsByTrack.size,
    songs: songs.slice(0, limits.songs),
    artists: artists.slice(0, limits.artists),
    albums: albums.slice(0, limits.albums),
    hours,
    peakHour: peak > 0 ? hours.indexOf(peak) : null,
    busiestWeekday: weekPeak > 0 ? weekdays.indexOf(weekPeak) : null,
    longestStreak: streak,
    since,
  };
}

export function formatHour(hour: number): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12} ${hour < 12 ? 'AM' : 'PM'}`;
}

export function formatMinutes(minutes: number): { value: string; unit: string } {
  if (minutes >= 600) return { value: (minutes / 60).toFixed(minutes >= 6000 ? 0 : 1).replace(/\.0$/, ''), unit: 'hours listened' };
  return { value: String(minutes), unit: 'minutes listened' };
}

export function rewindTitle(period: RewindPeriod, now: number = Date.now()): string {
  const d = new Date(now);
  if (period === 'all') return 'All time';
  if (period === 'year') return String(d.getFullYear());
  return d.toLocaleString('en-US', { month: 'long', year: 'numeric' });
}
