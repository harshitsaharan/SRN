import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  ChevronDown,
  Clock,
  Loader2,
  MessageSquareQuote,
  Play,
  Plus,
  Search as SearchIcon,
  Trash2,
  User,
  X,
  Youtube,
} from 'lucide-react';
import {
  ArtistMatch,
  fetchArtistDiscographyBatch,
  searchOnlineCatalogPage,
} from '../services/ytMusicCatalog';
import { AppSettings, SearchHistoryItem, Track } from '../types/music';
import { isLikelyAiTrack } from '../utils/aiBadge';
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
  onRemoveSearchHistory?: (id: string) => void;
  onClearSearchHistory?: () => void;
  registerBackHandler?: (fn: (() => boolean) | null) => void;
}

export const SearchView: React.FC<SearchViewProps> = React.memo(({
  tracks,
  settings,
  ytHubConnected,
  searchHistory = [],
  onPlayTrack,
  onAddToQueue,
  onPlayOnlineTrack,
  onAddOnlineTrackToQueue,
  onRemoveSearchHistory,
  onClearSearchHistory,
  registerBackHandler,
}) => {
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
  const cardBg = isLight
    ? 'bg-white/85 border-black/10 hover:bg-white'
    : 'bg-white/[0.05] border-white/10 hover:bg-white/[0.09]';

  const trimmed = query.trim().toLowerCase();

  useEffect(() => {
    if (!ytHubConnected || !trimmed || selectedArtist) {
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
    return () => {
      clearTimeout(timer);
    };
  }, [ytHubConnected, trimmed, query, selectedArtist]);

  const handleOpenArtist = async (ar: ArtistMatch) => {
    const reqId = ++reqIdRef.current;
    setSelectedArtist(ar);
    setIsSearchingOnline(true);
    setOnlineResults([]);
    try {
      const batch = await fetchArtistDiscographyBatch(ar.id, ar.name, 0, 5);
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
          5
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

  const results = useMemo(() => {
    if (!trimmed) {
      return {
        tracks,
        lyricMatches: [] as { track: Track; lineTime: number; lineText: string }[],
      };
    }

    const matchedTracks = tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(trimmed) ||
        t.artist.toLowerCase().includes(trimmed) ||
        t.album.toLowerCase().includes(trimmed) ||
        t.genre.toLowerCase().includes(trimmed)
    );

    const lyricMatches: { track: Track; lineTime: number; lineText: string }[] = [];
    for (const t of tracks) {
      for (const line of t.lyrics) {
        if (
          line.text.toLowerCase().includes(trimmed) ||
          line.translation?.toLowerCase().includes(trimmed)
        ) {
          lyricMatches.push({
            track: t,
            lineTime: line.time,
            lineText: line.text,
          });
          if (lyricMatches.length >= 24) break;
        }
      }
    }

    return { tracks: matchedTracks, lyricMatches };
  }, [tracks, trimmed]);

  const genres = useMemo(() => Array.from(new Set(tracks.map((t) => t.genre))), [tracks]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Search</h1>
        <p className={`text-sm ${muted}`}>
          Instant filter across titles, artists, albums, genres, and synced LRC lyrics
        </p>
      </div>

      {/* Search Input */}
      <div className="relative">
        <SearchIcon className={`w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 ${muted}`} />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setSelectedArtist(null);
            setQuery(e.target.value);
          }}
          placeholder="Search songs, artists, albums, or lyric lines (e.g. Arijit Singh, midnight)..."
          className={`w-full pl-12 pr-10 py-3.5 rounded-2xl border text-sm outline-none transition focus:ring-2 focus:ring-[var(--ink-primary)] ${
            isLight
              ? 'bg-white border-black/10 text-zinc-900 placeholder:text-zinc-400'
              : 'bg-white/[0.07] border-white/15 text-white placeholder:text-zinc-500'
          }`}
        />
        {query && (
          <button
            onClick={() => {
              setSelectedArtist(null);
              setQuery('');
            }}
            className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-full hover:bg-zinc-500/15"
            aria-label="Clear search"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Recent Search History (Entity Search History from OreoMuncher45/Auris) */}
      {!trimmed && searchHistory.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider opacity-70 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
              Recent Searches
            </h2>
            {onClearSearchHistory && (
              <button
                onClick={onClearSearchHistory}
                className={`text-xs font-medium flex items-center gap-1 hover:text-rose-400 transition ${muted}`}
              >
                <Trash2 className="w-3 h-3" />
                Clear
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {searchHistory.slice(0, 9).map((item) => (
              <div
                key={item.id}
                className={`group flex items-center gap-2.5 p-2 rounded-2xl border transition ${cardBg}`}
              >
                <button
                  onClick={() => {
                    if (item.track) onPlayOnlineTrack(item.track);
                    else onPlayTrack(item.id);
                  }}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                >
                  <img
                    src={item.coverUrl}
                    alt={item.title}
                    className="w-10 h-10 rounded-xl object-cover shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold truncate">{item.title}</div>
                    <div className={`text-[11px] truncate ${muted}`}>{item.subtitle}</div>
                  </div>
                </button>
                {onRemoveSearchHistory && (
                  <button
                    onClick={() => onRemoveSearchHistory(item.id)}
                    className="p-1.5 rounded-lg opacity-50 hover:opacity-100 hover:bg-zinc-500/15"
                    aria-label="Remove search history item"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Quick Genre Chips */}
      <div className="flex flex-wrap gap-2">
        {genres.map((g) => (
          <button
            key={g}
            onClick={() => setQuery(g)}
            className={`px-3 py-1 rounded-full text-xs font-medium border transition ${
              query.toLowerCase() === g.toLowerCase()
                ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)] text-[var(--ink-on-primary)]'
                : isLight
                ? 'border-black/15 hover:bg-black/5'
                : 'border-white/15 hover:bg-white/10'
            }`}
          >
            {g}
          </button>
        ))}
      </div>

      {/* Matching Tracks */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider opacity-70">
          Tracks ({results.tracks.length})
        </h2>
        {results.tracks.length === 0 ? (
          <div className={`text-sm py-4 ${muted}`}>No matching track metadata found.</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {results.tracks.map((track) => (
              <div
                key={track.id}
                className={`group flex items-center gap-3 p-3 rounded-2xl border transition ${cardBg}`}
              >
                <button
                  onClick={() => onPlayTrack(track.id)}
                  className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0"
                >
                  <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" />
                  <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                    <Play className="w-4 h-4 text-white fill-white" />
                  </div>
                </button>
                <div className="min-w-0 flex-1">
                  <button
                    onClick={() => onPlayTrack(track.id)}
                    className="text-sm font-semibold truncate block w-full text-left hover:text-[var(--ink-primary)]"
                  >
                    {track.title}
                  </button>
                  <div className={`text-xs truncate ${muted}`}>
                    {track.artist} • {track.album}
                  </div>
                </div>
                <span className={`text-xs font-mono ${muted}`}>{formatTime(track.duration)}</span>
                <button
                  onClick={() => onAddToQueue(track.id)}
                  className="p-2 rounded-xl hover:bg-zinc-500/15"
                  title="Add to Queue"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Matching Synced Lyrics */}
      {trimmed && results.lyricMatches.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider opacity-70 flex items-center gap-2">
            <MessageSquareQuote className="w-4 h-4 text-[var(--ink-primary)]" />
            Matching Lyrics ({results.lyricMatches.length}) — Click to jump to timestamp
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {results.lyricMatches.map((m, idx) => (
              <button
                key={`${m.track.id}-${m.lineTime}-${idx}`}
                onClick={() => onPlayTrack(m.track.id, m.lineTime)}
                className={`flex items-center gap-3 p-3 rounded-2xl border text-left transition ${cardBg}`}
              >
                <img
                  src={m.track.coverUrl}
                  alt={m.track.title}
                  className="w-10 h-10 rounded-lg object-cover shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold truncate" style={{ color: 'var(--ink-lyrics)' }}>
                    &ldquo;{m.lineText}&rdquo;
                  </div>
                  <div className={`text-[11px] truncate ${muted}`}>
                    {m.track.title} — {m.track.artist}
                  </div>
                </div>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[var(--ink-primary)]/15 text-[var(--ink-primary)] shrink-0">
                  {formatTime(m.lineTime)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Online & YouTube Music Catalog Results */}
      {ytHubConnected && (trimmed || selectedArtist) && (
        <section className="space-y-4">
          {selectedArtist ? (
            <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${cardBg}`}>
              <div className="flex items-center gap-3">
                <img
                  src={selectedArtist.imageUrl}
                  alt={selectedArtist.name}
                  className="w-14 h-14 rounded-full object-cover shadow"
                />
                <div>
                  <div className={`text-[11px] uppercase font-semibold ${muted}`}>
                    Artist Full Discography
                  </div>
                  <div className="text-lg font-bold">{selectedArtist.name}</div>
                  <div className={`text-xs ${muted}`}>
                    Showing {onlineResults.length} of {onlineTotal.toLocaleString()} songs
                  </div>
                </div>
              </div>
              <button
                onClick={() => setSelectedArtist(null)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-500/15 hover:bg-zinc-500/25 text-xs font-semibold"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Search
              </button>
            </div>
          ) : (
            onlineArtists.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider opacity-70 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
                  Artists — View All Songs
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {onlineArtists.map((ar) => (
                    <button
                      key={ar.id}
                      onClick={() => void handleOpenArtist(ar)}
                      className={`flex items-center gap-3 p-2.5 rounded-2xl border text-left transition ${cardBg}`}
                    >
                      <img
                        src={ar.imageUrl}
                        alt={ar.name}
                        className="w-11 h-11 rounded-full object-cover shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold truncate">{ar.name}</div>
                        <div className="text-[11px] text-[var(--ink-primary)] font-semibold">
                          Load All Songs →
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )
          )}

          <h2 className="text-sm font-semibold uppercase tracking-wider opacity-70 flex items-center gap-2">
            <Youtube className="w-4 h-4 text-rose-500" />
            {isSearchingOnline
              ? 'Searching Full Catalog...'
              : `Online Catalog (${onlineResults.length}${
                  onlineTotal > onlineResults.length ? ` of ${onlineTotal.toLocaleString()}` : ''
                })`}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {onlineResults.map((track) => (
              <div
                key={track.id}
                className={`group flex items-center gap-3 p-3 rounded-2xl border transition ${cardBg}`}
              >
                <button
                  onClick={() => onPlayOnlineTrack(track, onlineResults)}
                  className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0"
                >
                  <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" />
                  <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                    <Play className="w-4 h-4 text-white fill-white" />
                  </div>
                </button>
                <div className="min-w-0 flex-1">
                  <button
                    onClick={() => onPlayOnlineTrack(track, onlineResults)}
                    className="text-sm font-semibold truncate block w-full text-left hover:text-[var(--ink-primary)]"
                  >
                    {track.title}
                  </button>
                  <div className={`text-xs truncate flex items-center gap-1.5 ${muted}`}>
                    <span className="truncate">{track.artist} • {track.sourceLabel || track.album}</span>
                    {isLikelyAiTrack(track) && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold shrink-0">
                        <Bot className="w-2.5 h-2.5" />
                        AI
                      </span>
                    )}
                  </div>
                </div>
                <span className={`text-xs font-mono ${muted}`}>{formatTime(track.duration)}</span>
                <button
                  onClick={() => onAddOnlineTrackToQueue(track)}
                  className="p-2 rounded-xl hover:bg-zinc-500/15"
                  title="Add to Queue"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          {onlineHasMore && (
            <div className="pt-2 flex justify-center">
              <button
                onClick={() => void handleLoadMoreOnline()}
                disabled={isLoadingMore}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full text-xs font-bold border border-zinc-500/25 bg-zinc-500/10 hover:bg-zinc-500/20 transition disabled:opacity-50"
              >
                {isLoadingMore ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Loading More Songs...
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-4 h-4" />
                    Load More Songs ({selectedArtist ? '+50' : '+80'})
                  </>
                )}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
});
