import React, { useEffect, useState } from 'react';
import { BadgeCheck, Disc3, Loader2, RotateCw, Users } from 'lucide-react';
import {
  ArtistMatch,
  ArtistProfileDetails,
  ArtistShowcaseData,
  OfficialAlbum,
  fetchArtistProfileDetails,
  fetchArtistShowcase,
} from '../services/ytMusicCatalog';
import { Track } from '../types/music';
import { ArtistAvatar, isUsableAvatarUrl } from './ArtistAvatar';

interface ArtistProfilePanelProps {
  artist: ArtistMatch;
  localPlays: number;
  tracksHint?: Track[];
  isLight?: boolean;
  onSelectArtist?: (artist: ArtistMatch) => void;
  onSelectAlbum?: (album: OfficialAlbum) => void;
}

function formatCount(value: number): string {
  return new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

export const ArtistProfilePanel: React.FC<ArtistProfilePanelProps> = ({
  artist,
  localPlays,
  tracksHint = [],
  isLight = false,
  onSelectArtist,
  onSelectAlbum,
}) => {
  const [details, setDetails] = useState<ArtistProfileDetails | null>(null);
  const [showcase, setShowcase] = useState<ArtistShowcaseData>({ albums: [], similarArtists: [] });
  const [showcaseLoading, setShowcaseLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [retry, setRetry] = useState(0);
  const [failedAlbumIds, setFailedAlbumIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const controller = new AbortController();
    setDetails(null);
    setLoading(true);
    setError(false);
    setExpanded(false);
    void fetchArtistProfileDetails(artist, controller.signal)
      .then((profile) => {
        if (controller.signal.aborted) return;
        setDetails(profile);
        setError(!profile);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [artist.id, artist.name, artist.token, retry]);

  useEffect(() => {
    if (!onSelectArtist && !onSelectAlbum) return;
    const controller = new AbortController();
    setShowcase({ albums: [], similarArtists: [] });
    setShowcaseLoading(true);
    void fetchArtistShowcase(artist, tracksHint, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setShowcase(data);
        }
      })
      .catch(() => {
        // Non-blocking enrichment; ignore transient network errors
      })
      .finally(() => {
        if (!controller.signal.aborted) setShowcaseLoading(false);
      });
    return () => controller.abort();
  }, [artist.id, artist.name, artist.token, Boolean(onSelectArtist), Boolean(onSelectAlbum)]);

  const card = isLight
    ? 'border-black/10 bg-white/80'
    : 'border-white/10 bg-white/[0.04]';
  const quiet = isLight ? 'text-zinc-500' : 'text-white/50';
  const statCard = isLight ? 'bg-black/[0.035]' : 'bg-white/[0.04]';

  return (
    <div className="space-y-4">
      <section className={`rounded-3xl border p-4 sm:p-5 space-y-4 ${card}`} aria-label={`${artist.name} profile details`}>
        {loading ? (
          <div className={`flex items-center gap-2 text-xs ${quiet}`} role="status">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading artist profile…
          </div>
        ) : error || !details ? (
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className={quiet}>Artist details are unavailable right now.</span>
            <button
              type="button"
              onClick={() => setRetry((value) => value + 1)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 font-bold hover:bg-white/15"
            >
              <RotateCw className="h-3 w-3" />
              Retry
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2.5">
              <div className={`rounded-2xl p-3 ${statCard}`}>
                <div className={`text-[10px] font-bold uppercase tracking-wider ${quiet}`}>Fans</div>
                <div className="mt-1 text-lg font-black">
                  {details.followers === undefined ? '—' : formatCount(details.followers)}
                </div>
              </div>
              <div className={`rounded-2xl p-3 ${statCard}`}>
                <div className={`text-[10px] font-bold uppercase tracking-wider ${quiet}`}>Your plays</div>
                <div className="mt-1 text-lg font-black">{formatCount(localPlays)}</div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider">
                Biography
                {details.verified && <BadgeCheck className="h-4 w-4 text-sky-400" aria-label="Verified artist" />}
              </div>
              {details.biography ? (
                <>
                  <p className={`text-xs leading-relaxed ${quiet} ${expanded ? '' : 'line-clamp-4'}`}>
                    {details.biography}
                  </p>
                  {details.biography.length > 280 && (
                    <button
                      type="button"
                      onClick={() => setExpanded((value) => !value)}
                      className="text-[11px] font-bold text-[var(--ink-primary)] hover:underline"
                    >
                      {expanded ? 'Show less' : 'Read full biography'}
                    </button>
                  )}
                </>
              ) : (
                <p className={`text-xs ${quiet}`}>No biography is listed for this artist yet.</p>
              )}
            </div>
            <div className={`text-[10px] ${quiet}`}>
              Your plays are counted from this device’s listening history.
            </div>
          </>
        )}
      </section>

      {/* Top Albums Row */}
      {onSelectAlbum && (showcaseLoading || showcase.albums.length > 0) && (
        <section className="space-y-2.5" aria-label={`Albums by ${artist.name}`}>
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider opacity-80">
            <Disc3 className="h-3.5 w-3.5 text-[var(--ink-primary)]" />
            <span>Albums &amp; Releases</span>
          </div>
          {showcaseLoading && showcase.albums.length === 0 ? (
            <div className="flex gap-3 overflow-x-auto pb-1">
              {[0, 1, 2].map((skeleton) => (
                <div key={skeleton} className="w-32 shrink-0 space-y-1.5 animate-pulse">
                  <div className="aspect-square rounded-xl bg-white/10" />
                  <div className="h-2.5 w-24 rounded bg-white/10" />
                </div>
              ))}
            </div>
          ) : (
            <div className="flex gap-3 overflow-x-auto pb-1 snap-x">
              {showcase.albums.map((album) => (
                <button
                  key={album.id}
                  type="button"
                  onClick={() => onSelectAlbum(album)}
                  className="w-32 sm:w-36 shrink-0 snap-start text-left group srn-card-interactive"
                >
                  <div className="aspect-square overflow-hidden rounded-xl border border-white/10 bg-white/5 shadow-md">
                    {isUsableAvatarUrl(album.artworkUrl) && !failedAlbumIds[album.id] ? (
                      <img
                        src={album.artworkUrl}
                        alt={album.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() => setFailedAlbumIds((prev) => ({ ...prev, [album.id]: true }))}
                        className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <div className="grid h-full w-full place-items-center bg-gradient-to-br from-zinc-800 to-zinc-950">
                        <Disc3 className="h-7 w-7 opacity-40" />
                      </div>
                    )}
                  </div>
                  <div className="mt-1.5 truncate text-xs font-bold">{album.title}</div>
                  <div className={`truncate text-[10px] ${quiet}`}>
                    {album.releaseDate ? `${album.releaseDate.slice(0, 4)} · ` : ''}
                    {album.trackCount} {album.trackCount === 1 ? 'track' : 'tracks'}
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Fans Also Like (Similar Artists) */}
      {onSelectArtist && (showcaseLoading || showcase.similarArtists.length > 0) && (
        <section className="space-y-2.5" aria-label={`Fans also like ${artist.name}`}>
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider opacity-80">
            <Users className="h-3.5 w-3.5 text-[var(--ink-primary)]" />
            <span>Fans Also Like</span>
          </div>
          {showcaseLoading && showcase.similarArtists.length === 0 ? (
            <div className="flex gap-3 overflow-x-auto pb-1">
              {[0, 1, 2, 3].map((skeleton) => (
                <div key={skeleton} className="w-20 shrink-0 flex flex-col items-center gap-1.5 animate-pulse">
                  <div className="w-16 h-16 rounded-full bg-white/10" />
                  <div className="h-2.5 w-14 rounded bg-white/10" />
                </div>
              ))}
            </div>
          ) : (
            <div className="flex gap-3 overflow-x-auto pb-1 snap-x">
              {showcase.similarArtists.map((sim) => (
                <button
                  key={`${sim.id}-${sim.name}`}
                  type="button"
                  onClick={() => onSelectArtist(sim)}
                  className="w-22 sm:w-24 shrink-0 snap-start flex flex-col items-center text-center gap-1.5 group srn-card-interactive"
                >
                  <ArtistAvatar
                    src={sim.imageUrl}
                    name={sim.name}
                    className="w-16 h-16 sm:w-[70px] sm:h-[70px] rounded-full border border-white/15 shadow-md shrink-0"
                    imgClassName="group-hover:scale-105 transition-transform duration-300"
                    textClassName="text-base sm:text-lg"
                  />
                  <div className="text-[11px] font-bold truncate w-full px-0.5">{sim.name}</div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};

