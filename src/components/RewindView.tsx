import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Clock, Flame, Music, Play, Share2, Shuffle, Sparkles } from 'lucide-react';
import type { PlaybackEvent, Track } from '../types/music';
import { loadPlaybackEvents } from '../storage/indexedDb';
import { loadFlowStats } from '../storage/localSettings';
import { backfillFromFlowStats, buildRewind, formatHour, formatMinutes, rewindTitle, type RewindPeriod } from '../services/rewindStats';

interface RewindViewProps {
  userId: string;
  userName?: string;
  tracksById: Record<string, Track>;
  currentTrackId: string | null;
  isLight: boolean;
  onClose: () => void;
  onPlayList: (tracks: Track[], start?: Track) => void;
  onShuffleList: (tracks: Track[]) => void;
}

const PERIODS: Array<{ id: RewindPeriod; label: string }> = [
  { id: 'month', label: 'This month' },
  { id: 'year', label: 'This year' },
  { id: 'all', label: 'All time' },
];
const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];

export const RewindView: React.FC<RewindViewProps> = ({
  userId,
  userName,
  tracksById,
  currentTrackId,
  isLight,
  onClose,
  onPlayList,
  onShuffleList,
}) => {
  const [period, setPeriod] = useState<RewindPeriod>('month');
  const [events, setEvents] = useState<PlaybackEvent[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadPlaybackEvents(userId, 0)
      .then((list) => {
        if (!cancelled) setEvents(backfillFromFlowStats(list, loadFlowStats(), userId));
      })
      .catch(() => {
        if (!cancelled) setEvents(backfillFromFlowStats([], loadFlowStats(), userId));
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const result = useMemo(
    () => (events ? buildRewind(events, (id) => tracksById[id], period) : null),
    [events, tracksById, period]
  );

  const muted = isLight ? 'text-zinc-500' : 'text-zinc-400';
  const panel = isLight ? 'bg-black/[0.04]' : 'bg-white/[0.06]';
  const minutes = result ? formatMinutes(result.minutes) : { value: '0', unit: 'minutes listened' };
  const topTracks = result?.songs.map((s) => s.track) ?? [];
  const maxHour = result ? Math.max(1, ...result.hours) : 1;
  const empty = result !== null && result.plays === 0;
  const [shareNote, setShareNote] = useState('');

  const shareRewind = async () => {
    if (!result) return;
    const lines = [
      `My SRN Rewind (${rewindTitle(period)})`,
      `${minutes.value} ${minutes.unit}, ${result.plays} plays, ${result.uniqueSongs} different songs`,
      result.songs.length > 0 ? `Top songs: ${result.songs.slice(0, 5).map((x) => `${x.track.title} by ${x.track.artist}`).join(', ')}` : '',
      result.artists.length > 0 ? `Top artists: ${result.artists.slice(0, 5).map((x) => x.name).join(', ')}` : '',
    ].filter(Boolean);
    const text = lines.join('\n');
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title: 'My SRN Rewind', text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setShareNote('Copied to clipboard');
    } catch {
      setShareNote('Could not share right now');
    }
    window.setTimeout(() => setShareNote(''), 2200);
  };

  return (
    <div
      className={`fixed inset-0 z-[70] overflow-y-auto overflow-x-hidden ${isLight ? 'bg-zinc-50 text-zinc-900' : 'bg-[#0a0a0d] text-white'}`}
      role="dialog"
      aria-label="Rewind"
    >
      <div className="mx-auto w-full max-w-xl px-4 pb-32 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between">
          <button
            onClick={onClose}
            aria-label="Close Rewind"
            className={`flex h-10 w-10 items-center justify-center rounded-full ${panel}`}
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className={`text-[11px] font-bold uppercase tracking-widest ${muted}`}>From your own listening</div>
          <span className="w-10" />
        </div>

        <h1 className="mt-5 text-4xl font-black tracking-tight">Replay</h1>
        <p className={`text-sm ${muted}`}>
          {new Date().getFullYear()} · {rewindTitle(period)}
        </p>

        <div className={`mt-4 flex gap-1 rounded-full p-1 ${panel}`} role="tablist" aria-label="Replay period">
          {PERIODS.map((p) => (
            <button
              key={p.id}
              role="tab"
              aria-selected={period === p.id}
              onClick={() => setPeriod(p.id)}
              className={`flex-1 rounded-full px-2 py-2 text-[12px] font-bold transition-colors ${
                period === p.id
                  ? isLight
                    ? 'bg-zinc-900 text-white'
                    : 'bg-white text-black'
                  : muted
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {result === null && <div className={`mt-16 text-center text-sm ${muted}`}>Reading your history…</div>}

        {empty && (
          <div className={`mt-10 rounded-3xl p-8 text-center ${panel}`}>
            <Sparkles className="mx-auto h-8 w-8 text-[var(--ink-primary)]" />
            <div className="mt-3 text-lg font-extrabold">Nothing to rewind yet</div>
            <p className={`mt-1 text-sm ${muted}`}>
              Play a few songs and this page fills up with your top songs, artists and listening habits.
            </p>
          </div>
        )}

        {result && !empty && (
          <>
            <div
              className="relative mt-5 overflow-hidden rounded-3xl p-5 text-white shadow-2xl border border-white/10"
              style={{ background: 'linear-gradient(150deg, #2d1f18 0%, #1b171d 55%, #111116 100%)' }}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-widest text-white/60">
                    {rewindTitle(period)}
                  </div>
                  <div className="mt-2 text-6xl font-black leading-none tracking-tight">{minutes.value}</div>
                  <div className="mt-1 text-[11px] font-extrabold uppercase tracking-wider text-white/70">
                    {minutes.unit}
                  </div>
                </div>
                <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white/10 border border-white/15">
                  <Music className="h-5 w-5 text-amber-300" />
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between gap-4 border-t border-white/10 pt-3.5 text-sm">
                <div className="min-w-0">
                  <div className="text-sm font-black uppercase tracking-wide truncate">
                    {userName && userName !== 'Listener' ? userName : 'SRN Listener'}
                  </div>
                  <div className="text-[11px] text-white/60">
                    {result.plays} Plays · {result.uniqueSongs} Songs
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-extrabold truncate max-w-[140px]">
                    {result.artists.length > 0 ? result.artists[0].name : '-'}
                  </div>
                  <div className="text-[11px] text-white/60">Top artist</div>
                </div>
              </div>
              <div className="mt-5 flex gap-2">
                <button
                  onClick={() => onPlayList(topTracks, topTracks[0])}
                  className="flex flex-1 items-center justify-center gap-2 rounded-full bg-white py-2.5 text-sm font-extrabold text-black active:scale-[0.98] transition"
                >
                  <Play className="h-4 w-4 fill-black" /> Play your Replay
                </button>
                <button
                  onClick={() => onShuffleList(topTracks)}
                  aria-label="Shuffle your Replay"
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 transition"
                >
                  <Shuffle className="h-4 w-4" />
                </button>
              </div>
            </div>

            <section className="mt-7" aria-label="Top songs">
              <h2 className="text-xl font-extrabold tracking-tight">Top songs</h2>
              <ol className="mt-2 space-y-1">
                {result.songs.map((song, i) => {
                  const active = song.track.id === currentTrackId;
                  return (
                    <li key={song.track.id}>
                      <button
                        onClick={() => onPlayList(topTracks, song.track)}
                        className={`flex w-full items-center gap-3 rounded-2xl p-2 text-left ${active ? panel : ''}`}
                      >
                        <span className={`w-5 text-center text-sm font-black ${i < 3 ? 'text-[var(--ink-primary)]' : muted}`}>{i + 1}</span>
                        <img src={song.track.coverUrl} alt="" className="h-12 w-12 rounded-lg object-cover" />
                        <span className="min-w-0 flex-1">
                          <span className={`block truncate text-sm font-bold ${active ? 'text-[var(--ink-primary)]' : ''}`}>{song.track.title}</span>
                          <span className={`block truncate text-[12px] ${muted}`}>{song.track.artist}</span>
                        </span>
                        <span className={`shrink-0 text-[12px] font-semibold ${muted}`}>{song.plays}×</span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>

            {result.artists.length > 0 && (
              <section className="mt-7" aria-label="Top artists">
                <h2 className="text-xl font-extrabold tracking-tight">Top artists</h2>
                <div className="mt-3 flex gap-4 overflow-x-auto pb-2">
                  {result.artists.map((artist, i) => (
                    <div key={artist.name} className="w-24 shrink-0 text-center">
                      <div className="relative mx-auto h-24 w-24 overflow-hidden rounded-full shadow-lg">
                        {artist.cover ? (
                          <img src={artist.cover} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <div className={`h-full w-full ${panel}`} />
                        )}
                        <span className="absolute bottom-0 left-0 rounded-tr-lg bg-black/70 px-1.5 text-[11px] font-black text-white">{i + 1}</span>
                      </div>
                      <div className="mt-2 truncate text-[13px] font-bold">{artist.name}</div>
                      <div className={`text-[11px] ${muted}`}>{artist.plays} plays</div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {result.albums.length > 0 && (
              <section className="mt-7" aria-label="Top albums">
                <h2 className="text-xl font-extrabold tracking-tight">Top albums</h2>
                <div className="mt-3 flex gap-3.5 overflow-x-auto pb-2">
                  {result.albums.map((album) => (
                    <button
                      key={`${album.title}-${album.artist}`}
                      onClick={() => onPlayList(album.tracks, album.tracks[0])}
                      className="w-32 shrink-0 text-left"
                    >
                      <img src={album.cover} alt="" className="h-32 w-32 rounded-2xl object-cover shadow-lg" />
                      <div className="mt-2 truncate text-[13px] font-bold">{album.title}</div>
                      <div className={`truncate text-[11px] ${muted}`}>{album.artist}</div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            <section className="mt-7" aria-label="Listening pattern">
              <h2 className="text-xl font-extrabold tracking-tight">Your listening pattern</h2>
              <div className="mt-3 grid grid-cols-3 gap-2.5">
                <div className={`rounded-2xl p-3 ${panel}`}>
                  <Clock className="h-4 w-4 text-[var(--ink-primary)]" />
                  <div className="mt-2 text-lg font-black leading-tight">{result.peakHour !== null ? formatHour(result.peakHour) : '-'}</div>
                  <div className={`text-[11px] ${muted}`}>peak hour</div>
                </div>
                <div className={`rounded-2xl p-3 ${panel}`}>
                  <Sparkles className="h-4 w-4 text-[var(--ink-primary)]" />
                  <div className="mt-2 text-lg font-black leading-tight">
                    {result.busiestWeekday !== null ? WEEKDAYS[result.busiestWeekday] : '-'}
                  </div>
                  <div className={`text-[11px] ${muted}`}>busiest day</div>
                </div>
                <div className={`rounded-2xl p-3 ${panel}`}>
                  <Flame className="h-4 w-4 text-[var(--ink-primary)]" />
                  <div className="mt-2 text-lg font-black leading-tight">{result.longestStreak}</div>
                  <div className={`text-[11px] ${muted}`}>day streak</div>
                </div>
              </div>
              <div className={`mt-3 rounded-2xl p-3 ${panel}`}>
                <div className="flex h-20 items-end gap-[3px]" aria-hidden="true">
                  {result.hours.map((count, hour) => (
                    <div
                      key={hour}
                      className={`flex-1 rounded-t-sm ${hour === result.peakHour ? 'bg-[var(--ink-primary)]' : isLight ? 'bg-zinc-300' : 'bg-white/25'}`}
                      style={{ height: `${Math.max(4, Math.round((count / maxHour) * 100))}%` }}
                    />
                  ))}
                </div>
                <div className={`mt-1.5 flex justify-between text-[10px] ${muted}`}>
                  <span>12 AM</span>
                  <span>6 AM</span>
                  <span>12 PM</span>
                  <span>6 PM</span>
                  <span>11 PM</span>
                </div>
              </div>
            </section>

            <button
              onClick={() => void shareRewind()}
              className={`mt-6 flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-extrabold ${panel}`}
            >
              <Share2 className="h-4 w-4" />
              {shareNote || 'Share my Replay'}
            </button>
          </>
        )}
      </div>
    </div>
  );
};
