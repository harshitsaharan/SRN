import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeft,
  ChevronDown,
  Globe,
  Loader2,
  Play,
  Plus,
  Search as SearchIcon,
  User,
  X,
} from 'lucide-react';
import {
  ArtistMatch,
  fetchArtistDiscographyBatch,
  searchOnlineCatalogPage,
} from '../services/ytMusicCatalog';
import { AppSettings, SearchHistoryItem, Track } from '../types/music';
import { formatTime } from '../utils/lrcParser';

interface SearchViewProps {
  tracks: Track[];
  settings: AppSettings;
  ytHubConnected: boolean;
  searchHistory?: SearchHistoryItem[];
  onPlayTrack: (trackId: string, seekTo?: number) => void;
  onAddToQueue: (trackId: string) => void;
  onPlayOnlineTrack: (track: Track, contextTracks?: Track[]) => void;
  onAddOnlineTrackToQueue: (track: Track) => void;
  onDownloadTrack?: (track: Track) => void;
  onRemoveSearchHistory?: (id: string) => void;
  onClearSearchHistory?: () => void;
  registerBackHandler?: (fn: (() => boolean) | null) => void;
  onBackToHome?: () => void;
}

type SearchScope = 'online' | 'ytmusic' | 'library';

export const SearchView: React.FC<SearchViewProps> = React.memo(({
  tracks,
  settings,
  ytHubConnected,
  searchHistory = [],
  onPlayTrack,
  onAddToQueue,
  onPlayOnlineTrack,
  onAddOnlineTrackToQueue,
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
  const [onlineTotal, setOnlineTotal] = useState(0);
  const [onlineNextPage, setOnlineNextPage] = useState(1);
  const [onlineHasMore, setOnlineHasMore] = useState(false);
  const [isSearchingOnline, setIsSearchingOnline] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [selectedArtist, setSelectedArtist] = useState<ArtistMatch | null>(null);
  const reqIdRef = useRef(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!registerBackHandler) return;
    if (selectedArtist) {
      registerBackHandler(() => {
        setSelectedArtist(null);
        return true;
      });
    } else {
      registerBackHandler(null);
    }
    return () => registerBackHandler(null);
  }, [selectedArtist, registerBackHandler]);

  const isLight = settings.theme === 'light';
  const muted = isLight ? 'text-zinc-500' : 'text-zinc-400';
  const trimmed = query.trim().toLowerCase();

  useEffect(() => {
    if (!ytHubConnected || !trimmed || selectedArtist || scope === 'library') {
      if (!selectedArtist) {
        setOnlineResults([]);
        setOnlineArtists([]);
        setOnlineHasMore(false);
      }
      setIsSearchingOnline(false);
      return;
    }
    const reqId = ++reqIdRef.current;
    const timer = setTimeout(async () => {
      setIsSearchingOnline(true);
      try {
        const res = await searchOnlineCatalogPage(query.trim(), 1);
        if (reqIdRef.current !== reqId) return;
        setOnlineResults(res.tracks);
        setOnlineArtists(res.artists);
        setOnlineTotal(res.totalAvailable);
        setOnlineNextPage(res.nextPage);
        setOnlineHasMore(res.hasMore);
      } finally {
        if (reqIdRef.current === reqId) setIsSearchingOnline(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [ytHubConnected, trimmed, query, selectedArtist, scope]);

  const handleOpenArtist = async (ar: ArtistMatch) => {
    const reqId = ++reqIdRef.current;
    setSelectedArtist(ar);
    setIsSearchingOnline(true);
    setOnlineResults([]);
    try {
      const batch = await fetchArtistDiscographyBatch(ar.id, ar.name, 0, 5, ar.token);
      if (reqIdRef.current !== reqId) return;
      setOnlineResults(batch.tracks);
      setOnlineTotal(batch.totalAvailable || batch.tracks.length);
      setOnlineNextPage(batch.nextPage);
      setOnlineHasMore(batch.hasMore);
    } finally {
      if (reqIdRef.current === reqId) setIsSearchingOnline(false);
    }
  };

  const handleLoadMoreOnline = async () => {
    if (isLoadingMore || !onlineHasMore) return;
    const reqId = reqIdRef.current;
    setIsLoadingMore(true);
    try {
      if (selectedArtist) {
        const batch = await fetchArtistDiscographyBatch(
          selectedArtist.id,
          selectedArtist.name,
          onlineNextPage,
          5,
          selectedArtist.token
        );
        if (reqIdRef.current !== reqId) return;
        setOnlineResults((prev) => {
          const seen = new Set(prev.map((t) => t.id));
          return [...prev, ...batch.tracks.filter((t) => !seen.has(t.id))];
        });
        setOnlineNextPage(batch.nextPage);
        setOnlineHasMore(batch.hasMore);
      } else {
        const res = await searchOnlineCatalogPage(query.trim(), onlineNextPage);
        if (reqIdRef.current !== reqId) return;
        setOnlineResults((prev) => {
          const seen = new Set(prev.map((t) => t.id));
          return [...prev, ...res.tracks.filter((t) => !seen.has(t.id))];
        });
        setOnlineNextPage(res.nextPage);
        setOnlineHasMore(res.hasMore);
      }
    } finally {
      if (reqIdRef.current === reqId) setIsLoadingMore(false);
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

  const handleBottomBack = () => {
    if (selectedArtist) {
      setSelectedArtist(null);
      return;
    }
    if (query) {
      setQuery('');
      return;
    }
    onBackToHome?.();
  };

  return (
    <div className="space-y-5 srn-fade-in pb-16 lg:pb-6">
      {/* Apple-style Segmented Scope Switcher (Online | YT Music | Library) */}
      <div className="flex items-center p-1 rounded-full bg-white/[0.08] border border-white/10">
        {(
          [
            { id: 'online', label: 'YouTube' },
            { id: 'ytmusic', label: 'JioSaavn 320k' },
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
          type="text"
          value={query}
          onChange={(e) => {
            setSelectedArtist(null);
            setQuery(e.target.value);
          }}
          placeholder="Artists, Songs, Lyrics and more..."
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

      {/* Recent Searches (matching Reference Screenshot #3) */}
      {!trimmed && !selectedArtist && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-black tracking-tight">Recent searches</h2>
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
            <div className="space-y-2 pt-2">
              <p className={`text-xs ${muted}`}>
                Tap any trending query below or type in the bottom search bar:
              </p>
              <div className="flex flex-wrap gap-2">
                {['Arijit Singh', 'Diljit Dosanjh', 'Cheema Y', 'Karan Aujla', 'The Weeknd', 'Atif Aslam'].map(
                  (chip) => (
                    <button
                      key={chip}
                      onClick={() => setQuery(chip)}
                      className="px-3.5 py-2 rounded-full text-xs font-semibold bg-white/[0.08] hover:bg-white/15 border border-white/10 transition"
                    >
                      {chip}
                    </button>
                  )
                )}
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
        <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-white/[0.06] border border-white/10">
          <button
            onClick={() => setSelectedArtist(null)}
            className="p-2 rounded-full bg-white/10 hover:bg-white/20"
            aria-label="Back to search results"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <img
            src={selectedArtist.imageUrl}
            alt={selectedArtist.name}
            className="w-11 h-11 rounded-full object-cover"
          />
          <div className="min-w-0">
            <div className="text-sm font-black truncate">{selectedArtist.name}</div>
            <div className={`text-xs ${muted}`}>{onlineResults.length} tracks</div>
          </div>
        </div>
      )}

      {/* Online Search Results */}
      {scope !== 'library' && (trimmed || selectedArtist) && (
        <section className="space-y-4">
          {isSearchingOnline ? (
            <div className="flex items-center justify-center py-10 gap-2 text-sm opacity-75">
              <Loader2 className="w-5 h-5 animate-spin text-[var(--ink-primary)]" />
              Searching 320kbps catalog...
            </div>
          ) : (
            <>
              {!selectedArtist && onlineArtists.length > 0 && (
                <div className="flex gap-2.5 overflow-x-auto pb-1">
                  {onlineArtists.map((ar) => (
                    <button
                      key={ar.id}
                      onClick={() => void handleOpenArtist(ar)}
                      className="shrink-0 flex items-center gap-2.5 px-3 py-2 rounded-2xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/10 transition"
                    >
                      <img src={ar.imageUrl} alt={ar.name} className="w-8 h-8 rounded-full object-cover" />
                      <div className="text-left">
                        <div className="text-xs font-bold">{ar.name}</div>
                        <div className="text-[10px] opacity-60 flex items-center gap-1">
                          <User className="w-2.5 h-2.5" /> Artist
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              <div className="space-y-1.5">
                {onlineResults.map((track) => (
                  <div
                    key={track.id}
                    className="flex items-center justify-between gap-3 py-1.5 px-1 rounded-xl hover:bg-white/[0.05] transition"
                  >
                    <button
                      onClick={() => onPlayOnlineTrack(track, onlineResults)}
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
                    <div className="flex items-center gap-1 shrink-0">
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
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}

                {onlineHasMore && (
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
            </>
          )}
        </section>
      )}

      {/* Local Library Search Results */}
      {(scope === 'library' || trimmed) && (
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
                <button
                  onClick={() => onAddToQueue(track.id)}
                  className="p-2 rounded-full opacity-65 hover:opacity-100 hover:bg-white/10"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Mobile Floating Bottom Liquid Glass Search Pill (matches Reference Screenshot #3) */}
      <div className="lg:hidden fixed bottom-[12px] left-3 right-3 z-[33] flex items-center gap-2.5 pb-[env(safe-area-inset-bottom)]">
        <button
          onClick={() => inputRef.current?.focus()}
          className="w-12 h-12 rounded-full liquid-glass-pill flex items-center justify-center shrink-0 active:scale-95 transition"
          aria-label="Focus search"
        >
          <SearchIcon className="w-5 h-5 text-[var(--ink-primary)]" />
        </button>

        <div className="flex-1 flex items-center gap-2 h-12 px-3 rounded-full liquid-glass-pill">
          <button
            onClick={handleBottomBack}
            className="p-1.5 rounded-full hover:bg-white/10 active:scale-90 transition shrink-0"
            aria-label="Back"
          >
            <ArrowLeft className="w-4 h-4 text-white" />
          </button>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setSelectedArtist(null);
              setQuery(e.target.value);
            }}
            placeholder="Artists, Songs, Lyrics an..."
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
