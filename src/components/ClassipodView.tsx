import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BatteryCharging, FastForward, Pause, Play, Radio, Rewind, Volume2 } from 'lucide-react';
import { dspPipeline } from '../audio/dspPipeline';
import { AppSettings, Playlist, Track } from '../types/music';
import { formatTime } from '../utils/lrcParser';

interface ClassipodViewProps {
  tracks: Track[];
  tracksById?: Record<string, Track>;
  playlists: Playlist[];
  favoriteIds: string[];
  currentTrack: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  settings: AppSettings;
  onPlayTrackList: (trackIds: string[], startIndex: number) => void;
  onStartFlow: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (time: number) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
}

type IpodScreenId =
  | 'root'
  | 'music'
  | 'songs'
  | 'albums'
  | 'artists'
  | 'playlists'
  | 'playlistSongs'
  | 'coverflow'
  | 'nowplaying';

interface ScreenEntry {
  id: IpodScreenId;
  title: string;
  selectedIndex: number;
  filterValue?: string;
}

type PodShellStyle = 'silver' | 'black' | 'crimson';

export const ClassipodView: React.FC<ClassipodViewProps> = ({
  tracks,
  tracksById = {},
  playlists,
  favoriteIds,
  currentTrack,
  isPlaying,
  currentTime,
  duration,
  settings,
  onPlayTrackList,
  onStartFlow,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onUpdateSettings,
}) => {
  const [shellStyle, setShellStyle] = useState<PodShellStyle>('silver');
  const [stack, setStack] = useState<ScreenEntry[]>([
    { id: 'root', title: 'SRN Pod', selectedIndex: 0 },
  ]);
  const [npWheelMode, setNpWheelMode] = useState<'volume' | 'scrub'>('scrub');

  const wheelRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{ active: boolean; lastAngle: number; accumDeg: number }>({
    active: false,
    lastAngle: 0,
    accumDeg: 0,
  });

  const currentScreen = stack[stack.length - 1];

  const albums = useMemo(() => {
    const map = new Map<string, { album: string; artist: string; coverUrl: string; trackIds: string[] }>();
    for (const t of tracks) {
      const key = `${t.album}::${t.artist}`;
      const existing = map.get(key);
      if (existing) {
        existing.trackIds.push(t.id);
      } else {
        map.set(key, {
          album: t.album,
          artist: t.artist,
          coverUrl: t.coverUrl,
          trackIds: [t.id],
        });
      }
    }
    return Array.from(map.values());
  }, [tracks]);

  const trackLookup = useMemo(() => {
    const map: Record<string, Track> = { ...tracksById };
    for (const t of tracks) map[t.id] = t;
    return map;
  }, [tracks, tracksById]);

  const artists = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const t of tracks) {
      const arr = map.get(t.artist) ?? [];
      arr.push(t.id);
      map.set(t.artist, arr);
    }
    return Array.from(map.entries()).map(([artist, trackIds]) => ({ artist, trackIds }));
  }, [tracks]);

  // Compute menu items for current screen
  const menuItems = useMemo(() => {
    switch (currentScreen.id) {
      case 'root':
        return [
          { label: 'Cover Flow', action: () => pushScreen('coverflow', 'Cover Flow') },
          { label: 'Music', action: () => pushScreen('music', 'Music') },
          { label: 'Flow Endless Mix', action: () => { onStartFlow(); pushScreen('nowplaying', 'Now Playing'); } },
          {
            label: `Favorites (${favoriteIds.length})`,
            action: () =>
              pushScreen('songs', 'Favorites', favoriteIds.length > 0 ? '__FAVORITES__' : '__EMPTY__'),
          },
          { label: 'Now Playing', action: () => pushScreen('nowplaying', 'Now Playing') },
        ];
      case 'music':
        return [
          { label: `All Songs (${tracks.length})`, action: () => pushScreen('songs', 'Songs') },
          { label: `Albums (${albums.length})`, action: () => pushScreen('albums', 'Albums') },
          { label: `Artists (${artists.length})`, action: () => pushScreen('artists', 'Artists') },
          { label: `Playlists (${playlists.length})`, action: () => pushScreen('playlists', 'Playlists') },
        ];
      case 'albums':
        return albums.map((al) => ({
          label: `${al.album} — ${al.artist}`,
          action: () => pushScreen('songs', al.album, `ALBUM::${al.album}::${al.artist}`),
        }));
      case 'artists':
        return artists.map((ar) => ({
          label: `${ar.artist} (${ar.trackIds.length})`,
          action: () => pushScreen('songs', ar.artist, `ARTIST::${ar.artist}`),
        }));
      case 'playlists':
        return playlists.map((pl) => ({
          label: `${pl.name} (${pl.trackIds.length})`,
          action: () => pushScreen('playlistSongs', pl.name, pl.id),
        }));
      case 'playlistSongs': {
        const pl = playlists.find((p) => p.id === currentScreen.filterValue);
        const list = (pl?.trackIds ?? [])
          .map((id) => trackLookup[id])
          .filter((t): t is Track => Boolean(t));
        const ids = list.map((t) => t.id);
        return list.map((t, idx) => ({
          label: `${t.title} — ${t.artist}`,
          action: () => {
            onPlayTrackList(ids, idx);
            pushScreen('nowplaying', 'Now Playing');
          },
        }));
      }
      case 'songs': {
        let filtered = tracks;
        if (currentScreen.filterValue === '__FAVORITES__') {
          filtered = tracks.filter((t) => favoriteIds.includes(t.id));
        } else if (currentScreen.filterValue === '__EMPTY__') {
          filtered = [];
        } else if (currentScreen.filterValue?.startsWith('ALBUM::')) {
          const albArtistKey = currentScreen.filterValue.slice('ALBUM::'.length);
          filtered = tracks.filter((t) => `${t.album}::${t.artist}` === albArtistKey);
        } else if (currentScreen.filterValue?.startsWith('ARTIST::')) {
          const art = currentScreen.filterValue.slice('ARTIST::'.length);
          filtered = tracks.filter((t) => t.artist === art);
        }
        const ids = filtered.map((t) => t.id);
        return filtered.map((t, idx) => ({
          label: `${t.title} — ${t.artist}`,
          action: () => {
            onPlayTrackList(ids, idx);
            pushScreen('nowplaying', 'Now Playing');
          },
        }));
      }
      case 'coverflow':
        return albums.map((al) => ({
          label: al.album,
          action: () => {
            onPlayTrackList(al.trackIds, 0);
            pushScreen('nowplaying', 'Now Playing');
          },
        }));
      default:
        return [];
    }
  }, [currentScreen, tracks, trackLookup, albums, artists, playlists, favoriteIds]);

  function pushScreen(id: IpodScreenId, title: string, filterValue?: string) {
    setStack((prev) => [...prev, { id, title, selectedIndex: 0, filterValue }]);
  }

  function handleMenuBack() {
    if (settings.clickWheelSound) dspPipeline.playWheelClick();
    setStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }

  function stepWheel(delta: 1 | -1) {
    if (settings.clickWheelSound) dspPipeline.playWheelClick();

    if (currentScreen.id === 'nowplaying') {
      if (npWheelMode === 'scrub') {
        const nextTime = Math.max(0, Math.min(duration || 0, currentTime + delta * 2.5));
        onSeek(nextTime);
      } else {
        const nextVol = Math.max(0, Math.min(1, settings.volume + delta * 0.05));
        onUpdateSettings({ volume: nextVol, muted: false });
      }
      return;
    }

    const len = menuItems.length;
    if (len === 0) return;

    setStack((prev) => {
      const top = prev[prev.length - 1];
      const nextIdx = Math.max(0, Math.min(len - 1, top.selectedIndex + delta));
      if (nextIdx === top.selectedIndex) return prev;
      return [...prev.slice(0, -1), { ...top, selectedIndex: nextIdx }];
    });
  }

  function handleCenterClick() {
    if (settings.clickWheelSound) dspPipeline.playWheelClick();
    if (currentScreen.id === 'nowplaying') {
      setNpWheelMode((m) => (m === 'scrub' ? 'volume' : 'scrub'));
      return;
    }
    const item = menuItems[currentScreen.selectedIndex];
    item?.action();
  }

  const getPointerAngleDeg = (clientX: number, clientY: number): number => {
    const el = wheelRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI;
  };

  const handleWheelPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Ignore center button clicks
    if ((e.target as HTMLElement).dataset.centerBtn === 'true') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      lastAngle: getPointerAngleDeg(e.clientX, e.clientY),
      accumDeg: 0,
    };
  };

  const handleWheelPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return;
    const angle = getPointerAngleDeg(e.clientX, e.clientY);
    let delta = angle - dragStateRef.current.lastAngle;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    dragStateRef.current.lastAngle = angle;
    dragStateRef.current.accumDeg += delta;

    const threshold = 18; // degrees per tactile wheel notch
    while (dragStateRef.current.accumDeg >= threshold) {
      dragStateRef.current.accumDeg -= threshold;
      stepWheel(1);
    }
    while (dragStateRef.current.accumDeg <= -threshold) {
      dragStateRef.current.accumDeg += threshold;
      stepWheel(-1);
    }
  };

  const handleWheelPointerUp = () => {
    dragStateRef.current.active = false;
  };

  const stepWheelRef = useRef<(delta: 1 | -1) => void>(() => {});
  stepWheelRef.current = stepWheel;

  useEffect(() => {
    const el = wheelRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      stepWheelRef.current(e.deltaY > 0 ? 1 : -1);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const shellClasses: Record<PodShellStyle, string> = {
    silver: 'bg-gradient-to-b from-zinc-200 via-zinc-300 to-zinc-400 text-zinc-900 border-zinc-400',
    black: 'bg-gradient-to-b from-zinc-800 via-zinc-900 to-black text-white border-zinc-700',
    crimson: 'bg-gradient-to-b from-zinc-900 via-zinc-950 to-black text-white border-rose-500/40',
  };

  const wheelClasses: Record<PodShellStyle, string> = {
    silver: 'bg-white border-zinc-300 text-zinc-500',
    black: 'bg-zinc-900 border-zinc-700 text-zinc-300',
    crimson: 'bg-rose-600 border-rose-500 text-white',
  };

  const centerClasses: Record<PodShellStyle, string> = {
    silver: 'bg-gradient-to-b from-zinc-200 to-zinc-300 border-zinc-400',
    black: 'bg-gradient-to-b from-zinc-700 to-zinc-900 border-zinc-600',
    crimson: 'bg-gradient-to-b from-zinc-800 to-black border-zinc-700',
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const visibleWindowStart = Math.max(0, currentScreen.selectedIndex - 4);
  const visibleItems = menuItems.slice(visibleWindowStart, visibleWindowStart + 7);

  return (
    <div className="flex flex-col items-center justify-center py-4 px-2 space-y-5">
      {/* Finish Switcher + Tip */}
      <div className="flex flex-wrap items-center justify-center gap-3">
        <span className="text-xs opacity-65">Classic Hardware Finish:</span>
        {(['silver', 'black', 'crimson'] as PodShellStyle[]).map((style) => (
          <button
            key={style}
            onClick={() => setShellStyle(style)}
            className={`px-3 py-1 rounded-full text-xs font-semibold capitalize border transition ${
              shellStyle === style
                ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)] text-[var(--ink-on-primary)]'
                : 'border-zinc-500/25 opacity-70 hover:opacity-100'
            }`}
          >
            {style === 'crimson' ? 'Special Red' : style}
          </button>
        ))}
      </div>

      {/* iPod Classic Chassis */}
      <div
        className={`relative w-full max-w-[340px] sm:max-w-[376px] mx-auto rounded-[42px] p-5 sm:p-6 border-2 shadow-[0_32px_70px_-15px_rgba(0,0,0,0.75)] select-none ${shellClasses[shellStyle]}`}
      >
        {/* LCD Screen */}
        <div className="rounded-xl bg-zinc-950 border-[3px] border-zinc-800 shadow-inner overflow-hidden h-[246px] flex flex-col text-white">
          {/* Status Bar */}
          <div className="h-6 px-2.5 bg-gradient-to-b from-zinc-700 to-zinc-800 border-b border-black/40 flex items-center justify-between text-[11px] font-semibold">
            <span className="truncate max-w-[170px]">{currentScreen.title}</span>
            <div className="flex items-center gap-2">
              {isPlaying ? (
                <Play className="w-3 h-3 fill-sky-400 text-sky-400" />
              ) : (
                <Pause className="w-3 h-3 fill-zinc-300 text-zinc-300" />
              )}
              <BatteryCharging className="w-4 h-4 text-emerald-400" />
            </div>
          </div>

          {/* Screen Body */}
          {currentScreen.id === 'coverflow' ? (
            <div className="flex-1 flex flex-col justify-between bg-gradient-to-b from-zinc-900 via-black to-zinc-950 p-3 overflow-hidden">
              {/* 3D Cover Flow Stage */}
              <div
                className="relative flex-1 flex items-center justify-center"
                style={{ perspective: '680px' }}
              >
                {albums.map((al, idx) => {
                  const offset = idx - currentScreen.selectedIndex;
                  if (Math.abs(offset) > 3) return null;
                  const isFocused = offset === 0;
                  const translateX = offset * 68;
                  const rotateY = offset === 0 ? 0 : offset < 0 ? 48 : -48;
                  const translateZ = isFocused ? 50 : -60 - Math.abs(offset) * 18;
                  const scale = isFocused ? 1 : 0.82;

                  return (
                    <button
                      key={`${al.album}-${idx}`}
                      onClick={() => {
                        if (isFocused) {
                          onPlayTrackList(al.trackIds, 0);
                          pushScreen('nowplaying', 'Now Playing');
                        } else {
                          setStack((prev) => [
                            ...prev.slice(0, -1),
                            { ...currentScreen, selectedIndex: idx },
                          ]);
                        }
                      }}
                      className="absolute w-28 h-28 rounded-lg overflow-hidden shadow-2xl border border-white/25 transition-all duration-300 cursor-pointer"
                      style={{
                        transform: `translateX(${translateX}px) translateZ(${translateZ}px) rotateY(${rotateY}deg) scale(${scale})`,
                        zIndex: 20 - Math.abs(offset),
                        opacity: Math.abs(offset) > 2 ? 0.35 : 1,
                      }}
                    >
                      <img src={al.coverUrl} alt={al.album} className="w-full h-full object-cover" />
                    </button>
                  );
                })}
              </div>

              {/* Active Cover Flow Title */}
              <div className="text-center pt-1">
                <div className="text-xs font-bold truncate">
                  {albums[currentScreen.selectedIndex]?.album ?? 'No Albums'}
                </div>
                <div className="text-[11px] text-zinc-400 truncate">
                  {albums[currentScreen.selectedIndex]?.artist ?? ''}
                </div>
              </div>
            </div>
          ) : currentScreen.id === 'nowplaying' ? (
            <div className="flex-1 bg-gradient-to-b from-zinc-900 to-black p-3 flex flex-col justify-between">
              {currentTrack ? (
                <>
                  <div className="flex items-center gap-3">
                    <img
                      src={currentTrack.coverUrl}
                      alt={currentTrack.title}
                      className="w-24 h-24 rounded-md object-cover shadow-lg border border-white/15 shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-sm font-bold truncate">{currentTrack.title}</div>
                      <div className="text-xs text-zinc-300 truncate">{currentTrack.artist}</div>
                      <div className="text-[11px] text-zinc-400 truncate">{currentTrack.album}</div>
                      <div className="pt-1 flex items-center gap-1.5 text-[10px] font-mono text-sky-400">
                        <Radio className="w-3 h-3" />
                        Wheel: {npWheelMode === 'scrub' ? 'Scrub Time' : 'Volume'} (Click Center)
                      </div>
                    </div>
                  </div>

                  {/* Scrub / Volume Bar */}
                  <div className="space-y-1.5">
                    {npWheelMode === 'volume' ? (
                      <div className="flex items-center gap-2 text-xs">
                        <Volume2 className="w-4 h-4 text-sky-400" />
                        <div className="flex-1 h-2.5 bg-zinc-800 rounded-full overflow-hidden border border-white/10">
                          <div
                            className="h-full bg-gradient-to-r from-sky-500 to-cyan-300"
                            style={{ width: `${Math.round(settings.volume * 100)}%` }}
                          />
                        </div>
                        <span className="font-mono text-[11px] w-9 text-right">
                          {Math.round(settings.volume * 100)}%
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="h-2.5 bg-zinc-800 rounded-full overflow-hidden border border-white/10">
                          <div
                            className="h-full bg-gradient-to-r from-sky-500 to-blue-400 transition-all duration-100"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                        <div className="flex justify-between text-[10px] font-mono text-zinc-400">
                          <span>{formatTime(currentTime)}</span>
                          <span>-{formatTime(Math.max(0, duration - currentTime))}</span>
                        </div>
                      </>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center text-xs text-zinc-400">
                  Nothing Playing
                </div>
              )}
            </div>
          ) : (
            <div className="flex-1 bg-white text-zinc-900 flex overflow-hidden">
              {/* Left Menu List */}
              <div className="flex-1 flex flex-col divide-y divide-zinc-200 overflow-hidden">
                {menuItems.length === 0 ? (
                  <div className="p-4 text-xs text-zinc-500">No items in this view</div>
                ) : (
                  visibleItems.map((item, idx) => {
                    const actualIdx = visibleWindowStart + idx;
                    const selected = actualIdx === currentScreen.selectedIndex;
                    return (
                      <button
                        key={`${item.label}-${actualIdx}`}
                        onClick={() => {
                          setStack((prev) => [
                            ...prev.slice(0, -1),
                            { ...currentScreen, selectedIndex: actualIdx },
                          ]);
                          item.action();
                        }}
                        className={`px-3 py-1.5 text-left text-xs font-semibold flex items-center justify-between transition ${
                          selected
                            ? 'bg-gradient-to-b from-sky-500 to-blue-600 text-white'
                            : 'hover:bg-zinc-100 text-zinc-900'
                        }`}
                      >
                        <span className="truncate pr-2">{item.label}</span>
                        <span className="text-[10px] opacity-80">›</span>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Right Split Preview on Root Screen */}
              {currentScreen.id === 'root' && currentTrack && (
                <div className="w-[44%] border-l border-zinc-200 bg-zinc-100 p-2 flex flex-col items-center justify-center text-center">
                  <img
                    src={currentTrack.coverUrl}
                    alt={currentTrack.title}
                    className="w-24 h-24 rounded-md object-cover shadow-md mb-1.5"
                  />
                  <div className="text-[10px] font-bold truncate w-full">{currentTrack.title}</div>
                  <div className="text-[9px] text-zinc-500 truncate w-full">{currentTrack.artist}</div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Interactive Circular Click Wheel */}
        <div className="mt-6 flex justify-center">
          <div
            ref={wheelRef}
            onPointerDown={handleWheelPointerDown}
            onPointerMove={handleWheelPointerMove}
            onPointerUp={handleWheelPointerUp}
            onPointerCancel={handleWheelPointerUp}
            className={`relative w-56 h-56 rounded-full border-2 shadow-inner flex items-center justify-center touch-none cursor-grab active:cursor-grabbing ${wheelClasses[shellStyle]}`}
            aria-label="Classipod Click Wheel — drag in a circle or scroll to navigate"
          >
            {/* Top: MENU */}
            <button
              onClick={handleMenuBack}
              className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 text-[11px] font-bold tracking-widest hover:opacity-100 opacity-85"
            >
              MENU
            </button>

            {/* Left: PREV */}
            <button
              onClick={() => {
                if (settings.clickWheelSound) dspPipeline.playWheelClick();
                onPrev();
              }}
              className="absolute left-3 top-1/2 -translate-y-1/2 p-2 hover:opacity-100 opacity-80"
              aria-label="Previous track"
            >
              <Rewind className="w-4 h-4 fill-current" />
            </button>

            {/* Right: NEXT */}
            <button
              onClick={() => {
                if (settings.clickWheelSound) dspPipeline.playWheelClick();
                onNext();
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-2 hover:opacity-100 opacity-80"
              aria-label="Next track"
            >
              <FastForward className="w-4 h-4 fill-current" />
            </button>

            {/* Bottom: PLAY/PAUSE */}
            <button
              onClick={() => {
                if (settings.clickWheelSound) dspPipeline.playWheelClick();
                onTogglePlay();
              }}
              className="absolute bottom-3 left-1/2 -translate-x-1/2 p-2 hover:opacity-100 opacity-80 flex items-center gap-0.5"
              aria-label="Play or Pause"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <Pause className="w-3.5 h-3.5 fill-current" />
            </button>

            {/* Center Select Button */}
            <button
              data-center-btn="true"
              onClick={handleCenterClick}
              className={`w-20 h-20 rounded-full border shadow-md active:scale-95 transition ${centerClasses[shellStyle]}`}
              aria-label="Select item or toggle scrub mode"
            />
          </div>
        </div>
      </div>

      <p className="text-xs opacity-65 text-center max-w-md">
        Drag your cursor circularly around the Click Wheel (or use mouse scroll) to browse menus, spin{' '}
        <strong>3D Cover Flow</strong>, and scrub playback inside Now Playing.
      </p>
    </div>
  );
};
