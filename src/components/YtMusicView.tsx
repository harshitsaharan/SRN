import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Heart,
  Loader2,
  MoreVertical,
  Play,
  Plus,
  Search,
  Shuffle,
  User,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  ArtistMatch,
  fetchArtistDiscographyBatch,
  searchOnlineCatalogPage,
} from '../services/ytMusicCatalog';
import { AppSettings, PlayOnlineMode, Track } from '../types/music';
import { FollowedArtist, isArtistFollowed } from '../storage/followedArtists';
import { formatTime } from '../utils/lrcParser';
import { ArtworkImage } from './ArtworkImage';

interface YtMusicViewProps {
  currentTrackId: string | null;
  favoriteIds: string[];
  followedArtists?: FollowedArtist[];
  settings: AppSettings;
  onPlayOnlineTrack: (track: Track, contextTracks?: Track[], mode?: PlayOnlineMode) => void;
  onShuffleOnlineTracks: (tracks: Track[]) => void;
  onAddOnlineTrackToQueue: (track: Track) => void;
  onToggleLike: (trackId: string) => void;
  onToggleFollowArtist?: (artist: { id?: string; name: string; imageUrl?: string; token?: string }) => void;
  onOpenTrackMenu?: (track: Track) => void;
  registerBackHandler?: (fn: (() => boolean) | null) => void;
}

const QUICK_CHIPS = [
  'Arijit Singh',
  'Atif Aslam',
  'Sidhu Moose Wala',
  'Diljit Dosanjh',
  'The Weeknd',
  'Shreya Ghoshal',
];

export const YtMusicView: React.FC<YtMusicViewProps> = React.memo(({
  currentTrackId,
  favoriteIds,
  followedArtists = [],
  settings,
  onPlayOnlineTrack,
  onShuffleOnlineTracks,
  onAddOnlineTrackToQueue,
  onToggleLike,
  onToggleFollowArtist,
  onOpenTrackMenu,
  registerBackHandler,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Track[]>([]);
  const [artists, setArtists] = useState<ArtistMatch[]>([]);
  const [totalAvailable, setTotalAvailable] = useState(0);
  const [nextPage, setNextPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  // Selected artist discography view
  const [selectedArtist, setSelectedArtist] = useState<ArtistMatch | null>(null);
  const searchReqIdRef = useRef(0);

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
  const isSelectedArtistFollowed = selectedArtist
    ? isArtistFollowed(followedArtists, selectedArtist.name)
    : false;
  const muted = isLight ? 'text-zinc-500' : 'text-zinc-400';
  const cardBg = isLight
    ? 'bg-white/85 border-black/10 hover:bg-white'
    : settings.theme === 'oled'
    ? 'bg-zinc-950 border-white/10 hover:bg-zinc-900'
    : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]';

  useEffect(() => {
    if (selectedArtist) return;
    const reqId = ++searchReqIdRef.current;
    const q = query.trim() || 'Arijit Singh';
    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await searchOnlineCatalogPage(q, 1);
        if (searchReqIdRef.current !== reqId) return;
        setResults(res.tracks);
        setArtists(res.artists);
        setTotalAvailable(res.totalAvailable);
        setNextPage(res.nextPage);
        setHasMore(res.hasMore);
      } finally {
        if (searchReqIdRef.current === reqId) setIsSearching(false);
      }
    }, 280);
    return () => {
      clearTimeout(timer);
    };
  }, [query, selectedArtist]);

  const handleOpenArtist = async (artist: ArtistMatch) => {
    const reqId = ++searchReqIdRef.current;
    setSelectedArtist(artist);
    setIsSearching(true);
    setResults([]);
    try {
      const batch = await fetchArtistDiscographyBatch(artist.id, artist.name, 0, 5);
      if (searchReqIdRef.current !== reqId) return;
      setResults(batch.tracks);
      setTotalAvailable(batch.totalAvailable || batch.tracks.length);
      setNextPage(batch.nextPage);
      setHasMore(batch.hasMore);
    } finally {
      if (searchReqIdRef.current === reqId) setIsSearching(false);
    }
  };

  const handleLoadMore = async () => {
    if (isLoadingMore || !hasMore) return;
    const reqId = searchReqIdRef.current;
    setIsLoadingMore(true);
    try {
      if (selectedArtist) {
        const batch = await fetchArtistDiscographyBatch(
          selectedArtist.id,
          selectedArtist.name,
          nextPage,
          5
        );
        if (searchReqIdRef.current !== reqId) return;
        setResults((prev) => {
          const seen = new Set(prev.map((t) => t.id));
          return [...prev, ...batch.tracks.filter((t) => !seen.has(t.id))];
        });
        setNextPage(batch.nextPage);
        setHasMore(batch.hasMore);
      } else {
        const q = query.trim() || 'Arijit Singh';
        const res = await searchOnlineCatalogPage(q, nextPage);
        if (searchReqIdRef.current !== reqId) return;
        setResults((prev) => {
          const seen = new Set(prev.map((t) => t.id));
          return [...prev, ...res.tracks.filter((t) => !seen.has(t.id))];
        });
        setNextPage(res.nextPage);
        setHasMore(res.hasMore);
      }
    } finally {
      if (searchReqIdRef.current === reqId) setIsLoadingMore(false);
    }
  };

  return (
    <div className="space-y-6 srn-fade-in">
      {/* Quick Chips */}
      <div className="flex flex-wrap gap-2">
        {QUICK_CHIPS.map((chip) => (
          <button
            key={chip}
            onClick={() => {
              setSelectedArtist(null);
              setQuery(chip);
            }}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
              !selectedArtist && query === chip
                ? 'bg-rose-600 border-rose-500 text-white'
                : isLight
                ? 'border-black/15 hover:bg-black/5'
                : 'bg-white/5 border-white/10 hover:bg-white/10'
            }`}
          >
            {chip}
          </button>
        ))}
      </div>

      {/* Search Bar */}
      <div className="relative">
        <Search className={`w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 ${muted}`} />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setSelectedArtist(null);
            setQuery(e.target.value);
          }}
          placeholder="Search any artist (e.g. Arijit Singh, Atif Aslam) or song title..."
          className={`w-full pl-11 pr-10 py-3.5 rounded-2xl border text-sm outline-none transition focus:ring-2 focus:ring-rose-500 ${
            isLight
              ? 'bg-white border-black/10 text-zinc-900 placeholder:text-zinc-400'
              : 'bg-white/5 border-white/10 text-white placeholder:text-zinc-400'
          }`}
        />
        {query && (
          <button
            onClick={() => {
              setSelectedArtist(null);
              setQuery('');
            }}
            className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-full hover:bg-zinc-500/15"
            aria-label="Clear YouTube Music search"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Selected Artist Banner OR Matching Artists Strip */}
      {selectedArtist ? (
        <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-4 ${cardBg}`}>
          <div className="flex items-center gap-3.5">
            <img
              src={selectedArtist.imageUrl}
              alt={selectedArtist.name}
              className="w-16 h-16 rounded-full object-cover shadow-lg border border-white/20"
            />
            <div>
              <div className={`text-[11px] uppercase tracking-wider font-semibold ${muted}`}>
                Full Artist Discography
              </div>
              <h2 className="text-xl font-bold">{selectedArtist.name}</h2>
              <p className={`text-xs ${muted}`}>
                Loaded {results.length} of {totalAvailable.toLocaleString()} songs
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onToggleFollowArtist && (
              <button
                type="button"
                onClick={() => onToggleFollowArtist(selectedArtist)}
                aria-pressed={isSelectedArtistFollowed}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                  isSelectedArtistFollowed
                    ? 'bg-white text-black'
                    : 'bg-[var(--ink-primary)] text-[var(--ink-on-primary)]'
                }`}
              >
                {isSelectedArtistFollowed ? (
                  <UserCheck className="w-3.5 h-3.5" />
                ) : (
                  <UserPlus className="w-3.5 h-3.5" />
                )}
                {isSelectedArtistFollowed ? 'Following' : 'Follow'}
              </button>
            )}
          </div>
        </div>
      ) : (
        artists.length > 0 && (
          <div className="space-y-2">
            <h2 className={`text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${muted}`}>
              <User className="w-3.5 h-3.5 text-[var(--ink-primary)]" />
              Artists — Click to load all their songs
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {artists.map((ar) => (
                <button
                  key={ar.id}
                  onClick={() => void handleOpenArtist(ar)}
                  className={`flex items-center gap-3 p-2.5 rounded-2xl border text-left transition ${cardBg}`}
                >
                  <img
                    src={ar.imageUrl}
                    alt={ar.name}
                    className="w-12 h-12 rounded-full object-cover shrink-0 shadow"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold truncate">{ar.name}</div>
                    <div className="text-[11px] text-[var(--ink-primary)] font-semibold">
                      View All Songs →
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )
      )}

      {/* Results */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={`text-xs font-bold uppercase tracking-wider ${muted}`}>
            {isSearching
              ? 'Loading Full Catalog...'
              : `Showing ${results.length}${
                  totalAvailable > results.length ? ` of ${totalAvailable.toLocaleString()}` : ''
                } Full-Length Songs`}
          </h2>
          {results.length > 0 && (
            <button
              onClick={() => onShuffleOnlineTracks(results)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold text-white shadow transition hover:opacity-90"
              style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
            >
              <Shuffle className="w-3.5 h-3.5" />
              Shuffle &amp; Auto-Play All ({results.length})
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {results.map((track) => {
            const active = currentTrackId === track.id;
            const liked = favoriteIds.includes(track.id);
            return (
              <div
                key={track.id}
                className={`group p-3 rounded-2xl border transition flex items-center gap-3 ${
                  active ? 'bg-rose-500/20 border-rose-500/50' : cardBg
                }`}
              >
                <button
                  onClick={() => onPlayOnlineTrack(track, results, selectedArtist ? 'artist' : 'search')}
                  className="relative w-14 h-14 rounded-xl overflow-hidden shrink-0 shadow bg-zinc-900"
                >
                  <ArtworkImage
                    src={track.coverUrl}
                    alt={track.title}
                    fallbackTitle={track.title}
                    fallbackArtist={track.artist}
                    loading="lazy"
                    className="w-full h-full"
                  />
                  <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                    <Play className="w-5 h-5 text-white fill-white" />
                  </div>
                </button>
                <div
                  onClick={() => onPlayOnlineTrack(track, results, selectedArtist ? 'artist' : 'search')}
                  className="min-w-0 flex-1 cursor-pointer"
                >
                  <div className="text-sm font-bold truncate">{track.title}</div>
                  <div className={`text-xs truncate ${muted}`}>{track.artist}</div>
                  <div className="mt-1 flex items-center gap-2 text-[10px] font-bold text-rose-400">
                    <span>{formatTime(track.duration)}</span>
                    <span>•</span>
                    <span className="truncate">{track.sourceLabel}</span>
                  </div>
                </div>
                <div className="flex flex-col gap-1 shrink-0">
                  <button
                    onClick={() => onToggleLike(track.id)}
                    className="p-1.5 rounded-lg hover:bg-zinc-500/15"
                    title="Favorite"
                  >
                    <Heart
                      className={`w-4 h-4 ${
                        liked ? 'fill-rose-500 text-rose-500' : muted
                      }`}
                    />
                  </button>
                  {onOpenTrackMenu ? (
                    <button
                      onClick={() => onOpenTrackMenu(track)}
                      className="p-1.5 rounded-lg hover:bg-zinc-500/15"
                      title="Add to Playlist & Options"
                      aria-label={`Options for ${track.title}`}
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      onClick={() => onAddOnlineTrackToQueue(track)}
                      className="p-1.5 rounded-lg hover:bg-zinc-500/15"
                      title="Add to Queue"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Load More Pagination */}
        {hasMore && (
          <div className="pt-2 flex justify-center">
            <button
              onClick={() => void handleLoadMore()}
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
      </div>
    </div>
  );
});
