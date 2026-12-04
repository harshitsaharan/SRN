import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ChevronDown,
  Disc3,
  Globe,
  ListPlus,
  Loader2,
  MoreVertical,
  Play,
  Plus,
  Search as SearchIcon,
  User,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  ArtistMatch,
  OfficialAlbum,
  fetchOfficialAlbumTracks,
  fetchArtistDiscographyBatch,
  searchOfficialAlbums,
  searchOnlineCatalogPage,
} from '../services/ytMusicCatalog';
import { PlaylistDetailData, PlaylistDetailView } from './PlaylistDetailView';
import { ArtistProfilePanel } from './ArtistProfilePanel';
import { FollowedArtist, isArtistFollowed } from '../storage/followedArtists';
import { AppSettings, FlowTrackStats, Playlist, SearchHistoryItem, Track } from '../types/music';
import { countLocalArtistPlays } from '../utils/artistMetrics';
import { formatTime } from '../utils/lrcParser';

interface SearchViewProps {
  tracks: Track[];
  tracksById?: Record<string, Track>;
  flowStats?: Record<string, FlowTrackStats>;
  playlists?: Playlist[];
  followedArtists?: FollowedArtist[];
  settings: AppSettings;
  searchHistory?: SearchHistoryItem[];
  onPlayTrack: (trackId: string, seekTo?: number) => void;
  onAddToQueue: (trackId: string) => void;
  onPlayOnlineTrack: (track: Track, contextTracks?: Track[]) => void;
  onShuffleOnlineTracks?: (tracks: Track[]) => void;
  onAddOnlineTrackToQueue: (track: Track) => void;
  onAddTrackToPlaylist?: (playlistId: string, trackId: string) => void;
  onAddOnlineTrackToPlaylist?: (playlistId: string, track: Track) => void;
  onCreatePlaylist?: (name: string) => string;
  onToggleFollowArtist?: (artist: { id?: string; name: string; imageUrl?: string; token?: string }) => void;
  onOpenTrackMenu?: (track: Track) => void;
  onDownloadTrack?: (track: Track) => void;
  onRemoveSearchHistory?: (id: string) => void;
  onClearSearchHistory?: () => void;
  registerBackHandler?: (fn: (() => boolean) | null) => void;
  onBackToHome?: () => void;
}

type SearchScope = 'online' | 'ytmusic' | 'library';

export const SearchView: React.FC<SearchViewProps> = React.memo(({
  tracks,
  tracksById = {},
  flowStats = {},
  playlists = [],
  followedArtists = [],
  settings,
  searchHistory = [],
  onPlayTrack,
  onAddToQueue,
  onPlayOnlineTrack,
  onShuffleOnlineTracks,
  onAddOnlineTrackToQueue,
  onAddTrackToPlaylist,
  onAddOnlineTrackToPlaylist,
  onCreatePlaylist,
  onToggleFollowArtist,
  onOpenTrackMenu,
  onDownloadTrack,
  onRemoveSearchHistory,
  onClearSearchHistory,
  registerBackHandler,
  onBackToHome,
}) => {
  const [scope, setScope] = useState<SearchScope>('online');
  const [query, setQuery] = useState('');
  const [onlineResults, setOnlineResults] = useState<Track[]>([]);
  const [onlineArtists, setOnlineArtists] = useState<ArtistMatch[]>([]);
  const [officialAlbums, setOfficialAlbums] = useState<OfficialAlbum[]>([]);
  const [albumSearchError, setAlbumSearchError] = useState('');
  const [onlineTotal, setOnlineTotal] = useState(0);
  const [onlineNextPage, setOnlineNextPage] = useState(1);
  const [onlineHasMore, setOnlineHasMore] = useState(false);
  const [isSearchingOnline, setIsSearchingOnline] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [onlineError, setOnlineError] = useState('');
  const [onlineErrorAction, setOnlineErrorAction] = useState<'search' | 'artist' | 'more' | null>(null);
  const [searchRetryToken, setSearchRetryToken] = useState(0);
  const [selectedArtist, setSelectedArtist] = useState<ArtistMatch | null>(null);
  const [selectedAlbum, setSelectedAlbum] = useState<OfficialAlbum | null>(null);
  const [selectedAlbumView, setSelectedAlbumView] = useState<PlaylistDetailData | null>(null);
  const [playlistTargetTrack, setPlaylistTargetTrack] = useState<Track | null>(null);
  const [newPlaylistName, setNewPlaylistName] = useState('');

  const reqIdRef = useRef(0);
  const searchAbortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const desktopInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!registerBackHandler) return;
    if (playlistTargetTrack) {
      registerBackHandler(() => {
        setPlaylistTargetTrack(null);
        return true;
      });
    } else if (selectedAlbum) {
      registerBackHandler(() => {
        setSelectedAlbum(null);
        setSelectedAlbumView(null);
        return true;
      });
    } else if (selectedArtist) {
      registerBackHandler(() => {
        setSelectedArtist(null);
        return true;
      });
    } else {
      registerBackHandler(null);
    }
    return () => registerBackHandler(null);
  }, [selectedAlbum, selectedArtist, playlistTargetTrack, registerBackHandler]);

  const isLight = settings.theme === 'light';
  const muted = isLight ? 'text-zinc-500' : 'text-zinc-400';
  const trimmed = query.trim().toLowerCase();

  useEffect(() => {
    if (!trimmed || scope === 'library') {
      searchAbortRef.current?.abort();
      if (!selectedArtist && !selectedAlbum) {
        setOnlineResults([]);
        setOnlineArtists([]);
        setOfficialAlbums([]);
        setOnlineHasMore(false);
      }
      setIsSearchingOnline(false);
      setOnlineError('');
      setOnlineErrorAction(null);
      return;
    }
    if (selectedArtist || selectedAlbum) return;

    const reqId = ++reqIdRef.current;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      searchAbortRef.current?.abort();
      searchAbortRef.current = controller;
      setIsSearchingOnline(true);
      setOnlineError('');
      setOnlineErrorAction(null);
      setAlbumSearchError('');
      const [tracksResult, albumsResult] = await Promise.allSettled([
        searchOnlineCatalogPage(query.trim(), 1, controller.signal),
        searchOfficialAlbums(query.trim(), controller.signal),
      ]);
      if (controller.signal.aborted || reqIdRef.current !== reqId) return;
      if (tracksResult.status === 'fulfilled') {
        const res = tracksResult.value;
        setOnlineResults(res.tracks);
        setOnlineArtists(res.artists);
        setOnlineTotal(res.totalAvailable);
        setOnlineNextPage(res.nextPage);
        setOnlineHasMore(res.hasMore);
      } else {
        setOnlineResults([]);
        setOnlineArtists([]);
        setOnlineHasMore(false);
        setOnlineError('Online search failed. Check your connection and try again.');
        setOnlineErrorAction('search');
      }
      if (albumsResult.status === 'fulfilled') {
        setOfficialAlbums(albumsResult.value);
      } else {
        setOfficialAlbums([]);
        setAlbumSearchError('Official album search is temporarily unavailable.');
      }
      if (!controller.signal.aborted && reqIdRef.current === reqId) {
        setIsSearchingOnline(false);
      }
    }, 260);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, query, selectedArtist, selectedAlbum, scope, searchRetryToken]);

  const handleOpenAlbum = async (album: OfficialAlbum) => {
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    ++reqIdRef.current;
    setSelectedArtist(null);
    setSelectedAlbum(album);
    setSelectedAlbumView({
      id: album.id,
      title: album.title,
      subtitle: `${album.artist}${album.releaseDate ? ` · ${album.releaseDate.slice(0, 4)}` : ''}`,
      coverUrl: album.artworkUrl,
      accent: '#ec4899',
      kind: 'album',
      officialTrackCount: album.trackCount,
      tracks: [],
      loading: true,
    });
    try {
      const tracks = await fetchOfficialAlbumTracks(album, controller.signal);
      if (controller.signal.aborted) return;
      setSelectedAlbumView({
        id: album.id,
        title: album.title,
        subtitle: `${album.artist}${album.releaseDate ? ` · ${album.releaseDate.slice(0, 4)}` : ''}`,
        coverUrl: album.artworkUrl || tracks[0]?.coverUrl || '',
        accent: '#ec4899',
        kind: 'album',
        officialTrackCount: album.trackCount,
        tracks,
        error: tracks.length === 0 ? 'The official album tracklist or playable sources are unavailable right now.' : undefined,
      });
    } catch {
      if (!controller.signal.aborted) {
        setSelectedAlbumView((current) =>
          current ? { ...current, loading: false, error: 'Could not load this official album. Check your connection and retry.' } : current
        );
      }
    }
  };

  const handleOpenArtist = async (ar: ArtistMatch) => {
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    const reqId = ++reqIdRef.current;
    setSelectedArtist(ar);
    setIsSearchingOnline(true);
    setOnlineError('');
    setOnlineErrorAction(null);
    setOnlineResults([]);
    try {
      const batch = await fetchArtistDiscographyBatch(
        ar.id,
        ar.name,
        0,
        5,
        ar.token,
        controller.signal
      );
      if (controller.signal.aborted || reqIdRef.current !== reqId) return;
      setOnlineResults(batch.tracks);
      setOnlineTotal(batch.totalAvailable || batch.tracks.length);
      setOnlineNextPage(batch.nextPage);
      setOnlineHasMore(batch.hasMore);
    } catch {
      if (!controller.signal.aborted && reqIdRef.current === reqId) {
        setOnlineResults([]);
        setOnlineHasMore(false);
        setOnlineError('Could not load this artist. Check your connection and try again.');
        setOnlineErrorAction('artist');
      }
    } finally {
      if (!controller.signal.aborted && reqIdRef.current === reqId) {
        setIsSearchingOnline(false);
      }
    }
  };

  const handleLoadMoreOnline = async () => {
    if (isLoadingMore || !onlineHasMore) return;
    const controller = new AbortController();
    searchAbortRef.current = controller;
    const reqId = reqIdRef.current;
    setIsLoadingMore(true);
    setOnlineError('');
    setOnlineErrorAction(null);
    try {
      if (selectedArtist) {
        const batch = await fetchArtistDiscographyBatch(
          selectedArtist.id,
          selectedArtist.name,
          onlineNextPage,
          5,
          selectedArtist.token,
          controller.signal
        );
        if (controller.signal.aborted || reqIdRef.current !== reqId) return;
        setOnlineResults((prev) => {
          const seen = new Set(prev.map((t) => t.id));
          return [...prev, ...batch.tracks.filter((t) => !seen.has(t.id))];
        });
        setOnlineNextPage(batch.nextPage);
        setOnlineHasMore(batch.hasMore);
      } else {
        const res = await searchOnlineCatalogPage(query.trim(), onlineNextPage, controller.signal);
        if (controller.signal.aborted || reqIdRef.current !== reqId) return;
        setOnlineResults((prev) => {
          const seen = new Set(prev.map((t) => t.id));
          return [...prev, ...res.tracks.filter((t) => !seen.has(t.id))];
        });
        setOnlineNextPage(res.nextPage);
        setOnlineHasMore(res.hasMore);
      }
    } catch {
      if (!controller.signal.aborted && reqIdRef.current === reqId) {
        setOnlineError('Could not load more tracks. Try again.');
        setOnlineErrorAction('more');
      }
    } finally {
      if (!controller.signal.aborted && reqIdRef.current === reqId) {
        setIsLoadingMore(false);
      }
    }
  };

  const retryOnlineSearch = () => {
    setOnlineError('');
    if (onlineErrorAction === 'more') {
      void handleLoadMoreOnline();
    } else if (onlineErrorAction === 'artist' && selectedArtist) {
      void handleOpenArtist(selectedArtist);
    } else {
      setSearchRetryToken((value) => value + 1);
    }
  };

  const localResults = useMemo(() => {
    if (!trimmed) return { tracks, lyricMatches: [] as { track: Track; lineTime: number; lineText: string }[] };
    const matchedTracks = tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(trimmed) ||
        t.artist.toLowerCase().includes(trimmed) ||
        t.album.toLowerCase().includes(trimmed)
    );
    const lyricMatches: { track: Track; lineTime: number; lineText: string }[] = [];
    for (const t of tracks) {
      for (const line of t.lyrics) {
        if (line.text.toLowerCase().includes(trimmed)) {
          lyricMatches.push({ track: t, lineTime: line.time, lineText: line.text });
          if (lyricMatches.length >= 16) break;
        }
      }
    }
    return { tracks: matchedTracks, lyricMatches };
  }, [tracks, trimmed]);

  const handleAssignToPlaylist = (playlistId: string, track: Track) => {
    if (track.audioUrl.startsWith('http') || track.ytVideoId) {
      onAddOnlineTrackToPlaylist?.(playlistId, track);
    } else {
      onAddTrackToPlaylist?.(playlistId, track.id);
    }
    setPlaylistTargetTrack(null);
  };

  const filteredOnlineResults = useMemo(() => {
    if (scope === 'ytmusic') {
      return onlineResults.filter((t) => t.id.startsWith('saavn-') || t.bitrateKbps >= 320);
    }
    return onlineResults;
  }, [onlineResults, scope]);

  if (selectedAlbumView) {
    return (
      <PlaylistDetailView
        data={selectedAlbumView}
        currentTrackId={null}
        isLight={isLight}
        onPlayTrack={(track, albumTracks) => onPlayOnlineTrack(track, albumTracks)}
        onShuffle={(albumTracks) => {
          if (onShuffleOnlineTracks) {
            onShuffleOnlineTracks(albumTracks);
          } else if (albumTracks.length > 0) {
            const shuffled = [...albumTracks];
            for (let index = shuffled.length - 1; index > 0; index--) {
              const next = Math.floor(Math.random() * (index + 1));
              [shuffled[index], shuffled[next]] = [shuffled[next], shuffled[index]];
            }
            onPlayOnlineTrack(shuffled[0], shuffled);
          }
        }}
        onRetry={selectedAlbum ? () => void handleOpenAlbum(selectedAlbum) : undefined}
      />
    );
  }

  return (
    <div className="space-y-5 srn-fade-in pb-16 lg:pb-6">
      {/* Segmented Scope Switcher (Worldwide | 320k Hi-Res | Library) */}
      <div className="flex items-center p-1 rounded-full bg-white/[0.08] border border-white/10">
        {(
          [
            { id: 'online', label: 'All Worldwide' },
            { id: 'ytmusic', label: '320k Hi-Res' },
            { id: 'library', label: 'Library' },
          ] as { id: SearchScope; label: string }[]
        ).map((tab) => {
          const active = scope === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setScope(tab.id)}
              className={`flex-1 py-2 rounded-full text-xs font-bold transition ${
                active
                  ? 'bg-white text-black shadow'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Desktop inline Search Bar (Mobile gets Floating Bottom Liquid Glass Search Pill below!) */}
      <div className="hidden lg:block relative">
        <SearchIcon className={`w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 ${muted}`} />
        <input
          ref={desktopInputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setSelectedArtist(null);
            setQuery(e.target.value);
          }}
          placeholder="Search any song in the world (Hindi, English, Punjabi, K-Pop, Latin)..."
          className="w-full pl-11 pr-10 py-3 rounded-full bg-white/[0.08] border border-white/15 text-sm text-white placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-[var(--ink-primary)]"
        />
        {query && (
          <button
            onClick={() => {
              setSelectedArtist(null);
              setQuery('');
            }}
            className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-full hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Empty Search / Recent Searches */}
      {!trimmed && !selectedArtist && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-black tracking-tight">
              {searchHistory.length > 0 ? 'Recent searches' : 'Search All Songs Worldwide'}
            </h2>
            {searchHistory.length > 0 && onClearSearchHistory && (
              <button
                onClick={onClearSearchHistory}
                className="text-sm font-semibold text-white/80 hover:text-white transition"
              >
                Clear
              </button>
            )}
          </div>

          {searchHistory.length === 0 ? (
            <div className="space-y-3 pt-1">
              <p className={`text-xs ${muted}`}>
                Search any full-length song across Hindi, Punjabi, English, K-Pop, Latin &amp; global catalogs:
              </p>
              <div className="flex flex-wrap gap-2">
                {[
                  'Arijit Singh',
                  'The Weeknd',
                  'Diljit Dosanjh',
                  'BTS',
                  'Bad Bunny',
                  'Karan Aujla',
                  'Taylor Swift',
                  'Atif Aslam',
                  'Billie Eilish',
                ].map((chip) => (
                  <button
                    key={chip}
                    onClick={() => setQuery(chip)}
                    className="px-3.5 py-2 rounded-full text-xs font-semibold bg-white/[0.08] hover:bg-white/15 border border-white/10 transition srn-card-interactive"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              {searchHistory.slice(0, 12).map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 py-1.5 rounded-xl hover:bg-white/[0.04] transition"
                >
                  <button
                    onClick={() => {
                      if (item.track) onPlayOnlineTrack(item.track);
                      else onPlayTrack(item.id);
                    }}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <img
                      src={item.coverUrl}
                      alt={item.title}
                      className="w-12 h-12 rounded-xl object-cover shrink-0 shadow"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-bold truncate">{item.title}</div>
                      <div className={`text-xs truncate ${muted}`}>{item.subtitle}</div>
                    </div>
                  </button>
                  {onRemoveSearchHistory && (
                    <button
                      onClick={() => onRemoveSearchHistory(item.id)}
                      className="p-2 rounded-full opacity-55 hover:opacity-100 hover:bg-white/10"
                      aria-label="Remove search item"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Selected Artist Header */}
      {selectedArtist && (
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-white/[0.06] border border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={selectedArtist.imageUrl}
              alt={selectedArtist.name}
              className="w-12 h-12 rounded-full object-cover shrink-0 ring-2 ring-white/20"
            />
            <div className="min-w-0">
              <div className="text-sm font-black truncate">{selectedArtist.name}</div>
              <div className={`text-xs ${muted}`}>{filteredOnlineResults.length} tracks</div>
            </div>
          </div>
          {onToggleFollowArtist && (
            <button
              onClick={() => onToggleFollowArtist(selectedArtist)}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-extrabold transition active:scale-95 ${
                isArtistFollowed(followedArtists, selectedArtist.name)
                  ? 'bg-white text-black'
                  : 'border border-white/30 bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              {isArtistFollowed(followedArtists, selectedArtist.name) ? (
                <>
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Following</span>
                </>
              ) : (
                <>
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Follow</span>
                </>
              )}
            </button>
          )}
        </div>
      )}

      {selectedArtist && (
        <ArtistProfilePanel
          artist={selectedArtist}
          localPlays={countLocalArtistPlays(selectedArtist.name, flowStats, tracksById)}
          isLight={isLight}
        />
      )}

      {/* Online Search Results */}
      {scope !== 'library' && (trimmed || selectedArtist) && (
        <section className="space-y-4">
          {isSearchingOnline ? (
            <div className="flex items-center justify-center py-10 gap-2 text-sm opacity-75">
              <Loader2 className="w-5 h-5 animate-spin text-[var(--ink-primary)]" />
              Searching worldwide music catalog...
            </div>
          ) : (
            <>
              {!selectedArtist && onlineArtists.length > 0 && (
                <div className="flex gap-2.5 overflow-x-auto pb-1">
                  {onlineArtists.map((ar) => {
                    const followed = isArtistFollowed(followedArtists, ar.name);
                    return (
                      <div
                        key={ar.id}
                        className="shrink-0 flex items-center gap-2.5 px-3 py-2 rounded-2xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/10 transition"
                      >
                        <button
                          onClick={() => void handleOpenArtist(ar)}
                          className="flex items-center gap-2.5 text-left"
                        >
                          <img src={ar.imageUrl} alt={ar.name} className="w-10 h-10 rounded-full object-cover ring-1 ring-white/20" />
                          <div className="text-left">
                            <div className="text-xs font-bold">{ar.name}</div>
                            <div className="text-[10px] opacity-60 flex items-center gap-1">
                              <User className="w-2.5 h-2.5" /> Artist
                            </div>
                          </div>
                        </button>
                        {onToggleFollowArtist && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleFollowArtist(ar);
                            }}
                            className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold transition ${
                              followed
                                ? 'bg-white text-black'
                                : 'bg-white/10 hover:bg-white/20 border border-white/20'
                            }`}
                          >
                            {followed ? 'Following' : '+ Follow'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {!selectedArtist && officialAlbums.length > 0 && (
                <section className="space-y-2.5">
                  <h2 className="flex items-center gap-2 text-sm font-black uppercase tracking-wider opacity-80">
                    <Disc3 className="h-4 w-4" />
                    Official albums
                  </h2>
                  <div className="flex gap-3 overflow-x-auto pb-1 snap-x">
                    {officialAlbums.map((album) => (
                      <button
                        key={album.id}
                        type="button"
                        onClick={() => void handleOpenAlbum(album)}
                        className="w-36 shrink-0 snap-start text-left"
                        aria-label={`Open ${album.title} by ${album.artist}`}
                      >
                        <div className="aspect-square overflow-hidden rounded-xl border border-white/10 bg-white/5">
                          {album.artworkUrl ? (
                            <img
                              src={album.artworkUrl}
                              alt=""
                              loading="lazy"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="grid h-full w-full place-items-center">
                              <Disc3 className="h-8 w-8 opacity-40" />
                            </div>
                          )}
                        </div>
                        <span className="mt-2 block truncate text-xs font-bold">{album.title}</span>
                        <span className={`block truncate text-[11px] ${muted}`}>{album.artist}</span>
                        <span className={`block text-[10px] ${muted}`}>
                          {album.releaseDate.slice(0, 4)} · {album.trackCount} tracks
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}
              {albumSearchError && (
                <p role="status" className="text-xs text-amber-300">{albumSearchError}</p>
              )}

              {onlineError && (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-3 rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-4 text-xs"
                >
                  <span>{onlineError}</span>
                  <button
                    onClick={retryOnlineSearch}
                    className="shrink-0 rounded-full bg-white/10 px-3 py-1.5 font-bold hover:bg-white/15"
                  >
                    Retry
                  </button>
                </div>
              )}

              {filteredOnlineResults.length === 0 && officialAlbums.length === 0 && !onlineError ? (
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-6 text-center text-xs opacity-70">
                  {selectedArtist
                    ? `No tracks found for ${selectedArtist.name}. Try another artist or search.`
                    : scope === 'ytmusic'
                      ? `No 320k Hi-Res matches found for "${query}". Try All Worldwide.`
                      : `No matching tracks found for "${query}". Try another song title or artist.`}
                </div>
              ) : filteredOnlineResults.length > 0 ? (
                <div className="space-y-1.5">
                  {filteredOnlineResults.map((track) => (
                    <div
                      key={track.id}
                      className="flex items-center justify-between gap-2.5 py-1.5 px-1.5 rounded-xl hover:bg-white/[0.05] transition"
                    >
                      <button
                        onClick={() => onPlayOnlineTrack(track, filteredOnlineResults)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left"
                      >
                        <div className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0">
                          <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[14px] font-bold truncate">{track.title}</div>
                          <div className={`text-xs truncate ${muted}`}>
                            {track.artist} • {formatTime(track.duration)}
                          </div>
                        </div>
                      </button>
                      <div className="flex items-center gap-0.5 shrink-0">
                        {onOpenTrackMenu ? (
                          <button
                            onClick={() => onOpenTrackMenu(track)}
                            className="p-2 rounded-full opacity-70 hover:opacity-100 hover:bg-white/10 shrink-0"
                            title="Add to Playlist & Options"
                            aria-label={`Options for ${track.title}`}
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>
                        ) : (
                          <>
                            {(onAddOnlineTrackToPlaylist || onAddTrackToPlaylist) && (
                              <button
                                onClick={() => setPlaylistTargetTrack(track)}
                                className="p-2 rounded-full opacity-65 hover:opacity-100 hover:bg-white/10 shrink-0"
                                title="Add to Playlist"
                                aria-label={`Add ${track.title} to playlist`}
                              >
                                <ListPlus className="w-4 h-4" />
                              </button>
                            )}
                            {onDownloadTrack && track.audioUrl && (
                              <button
                                onClick={() => onDownloadTrack(track)}
                                className="p-2 rounded-full opacity-65 hover:opacity-100 hover:bg-white/10 shrink-0"
                                title="Download Song to Device"
                                aria-label={`Download ${track.title}`}
                              >
                                <ArrowDownToLine className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              onClick={() => onAddOnlineTrackToQueue(track)}
                              className="p-2 rounded-full opacity-65 hover:opacity-100 hover:bg-white/10 shrink-0"
                              title="Add to Queue"
                              aria-label={`Queue ${track.title}`}
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}

                  {onlineHasMore && scope === 'online' && (
                    <button
                      onClick={() => void handleLoadMoreOnline()}
                      disabled={isLoadingMore}
                      className="w-full py-3 rounded-2xl bg-white/[0.07] hover:bg-white/[0.12] text-xs font-bold flex items-center justify-center gap-2 transition"
                    >
                      {isLoadingMore ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                      Load More ({onlineTotal}+ available)
                    </button>
                  )}
                </div>
              ) : null}
            </>
          )}
        </section>
      )}

      {/* Local Library Search Results */}
      {(scope === 'library' || trimmed) && localResults.tracks.length > 0 && (
        <section className="space-y-2.5">
          {scope === 'library' && (
            <h2 className="text-sm font-bold uppercase tracking-wider opacity-65">
              Offline &amp; Library ({localResults.tracks.length})
            </h2>
          )}
          <div className="space-y-1.5">
            {localResults.tracks.slice(0, scope === 'library' ? 50 : 6).map((track) => (
              <div
                key={track.id}
                className="flex items-center justify-between gap-3 py-1.5 px-1 rounded-xl hover:bg-white/[0.05] transition"
              >
                <button
                  onClick={() => onPlayTrack(track.id)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left"
                >
                  <div className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0">
                    <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-black/30 opacity-0 hover:opacity-100 flex items-center justify-center">
                      <Play className="w-4 h-4 text-white fill-white" />
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-bold truncate">{track.title}</div>
                    <div className={`text-xs truncate ${muted}`}>{track.artist}</div>
                  </div>
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  {onOpenTrackMenu ? (
                    <button
                      onClick={() => onOpenTrackMenu(track)}
                      className="p-2 rounded-full opacity-70 hover:opacity-100 hover:bg-white/10"
                      title="Add to Playlist & Options"
                      aria-label={`Options for ${track.title}`}
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>
                  ) : (
                    <>
                      {onAddTrackToPlaylist && (
                        <button
                          onClick={() => setPlaylistTargetTrack(track)}
                          className="p-2 rounded-full opacity-65 hover:opacity-100 hover:bg-white/10"
                          title="Add to Playlist"
                        >
                          <ListPlus className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        onClick={() => onAddToQueue(track.id)}
                        className="p-2 rounded-full opacity-65 hover:opacity-100 hover:bg-white/10"
                        title="Add to Queue"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      {scope === 'library' && localResults.tracks.length === 0 && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-6 text-center text-xs opacity-70">
          {trimmed
            ? `No offline tracks match "${query}".`
            : 'Your offline library is empty. Import audio files to add tracks here.'}
        </div>
      )}

      {/* Playlist Picker Modal for any Searched Song */}
      {playlistTargetTrack && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          onClick={() => setPlaylistTargetTrack(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl liquid-glass-sheet p-5 space-y-4 text-white srn-modal-scale"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold uppercase tracking-wider text-[var(--ink-primary)]">
                  Save to Playlist
                </div>
                <div className="text-sm font-black truncate">{playlistTargetTrack.title}</div>
              </div>
              <button
                onClick={() => setPlaylistTargetTrack(null)}
                className="p-1.5 rounded-full bg-white/10 hover:bg-white/20"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {playlists.length > 0 && (
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {playlists.map((pl) => (
                  <button
                    key={pl.id}
                    onClick={() => handleAssignToPlaylist(pl.id, playlistTargetTrack)}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-left text-xs font-bold transition"
                  >
                    <span className="truncate">{pl.name}</span>
                    <span className="text-[10px] opacity-60">{pl.trackIds.length} tracks</span>
                  </button>
                ))}
              </div>
            )}

            {onCreatePlaylist && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = newPlaylistName.trim();
                  if (!clean) return;
                  const newId = onCreatePlaylist(clean);
                  if (newId) handleAssignToPlaylist(newId, playlistTargetTrack);
                  setNewPlaylistName('');
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  placeholder="New playlist name..."
                  className="flex-1 px-3.5 py-2 rounded-xl bg-black/40 border border-white/20 text-xs text-white outline-none focus:border-white/50"
                />
                <button
                  type="submit"
                  className="px-3.5 py-2 rounded-xl text-xs font-bold shrink-0"
                  style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
                >
                  Create
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Mobile Floating Bottom Liquid Glass Search Pill */}
      <div className="lg:hidden fixed bottom-[12px] left-3 right-3 z-[33] flex items-center gap-2.5 pb-[env(safe-area-inset-bottom)]">
        <button
          onClick={() => inputRef.current?.focus()}
          className="w-12 h-12 rounded-full liquid-glass-pill flex items-center justify-center shrink-0 active:scale-95 transition"
          aria-label="Focus search"
        >
          <SearchIcon className="w-5 h-5 text-[var(--ink-primary)]" />
        </button>

        <div className="flex-1 flex items-center gap-2 h-12 px-3 rounded-full liquid-glass-pill">
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setSelectedArtist(null);
              setQuery(e.target.value);
            }}
            placeholder="Search any song in the world..."
            className="flex-1 min-w-0 bg-transparent text-sm text-white placeholder:text-zinc-400 outline-none"
          />
          {query ? (
            <button
              onClick={() => setQuery('')}
              className="p-1.5 rounded-full hover:bg-white/10 shrink-0"
              aria-label="Clear search"
            >
              <X className="w-4 h-4 text-white/75" />
            </button>
          ) : (
            <button
              onClick={() => setScope(scope === 'online' ? 'library' : 'online')}
              className="p-1.5 rounded-full hover:bg-white/10 shrink-0"
              title="Switch Search Source"
            >
              <Globe className="w-4 h-4 text-white/75" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
});
