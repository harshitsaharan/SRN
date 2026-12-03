import React, { useEffect, useState } from 'react';
import { BadgeCheck, Loader2, RotateCw } from 'lucide-react';
import {
  ArtistMatch,
  ArtistProfileDetails,
  fetchArtistProfileDetails,
} from '../services/ytMusicCatalog';

interface ArtistProfilePanelProps {
  artist: ArtistMatch;
  localPlays: number;
  isLight?: boolean;
}

function formatCount(value: number): string {
  return new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

export const ArtistProfilePanel: React.FC<ArtistProfilePanelProps> = ({
  artist,
  localPlays,
  isLight = false,
}) => {
  const [details, setDetails] = useState<ArtistProfileDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [retry, setRetry] = useState(0);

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

  const card = isLight
    ? 'border-black/10 bg-white/80'
    : 'border-white/10 bg-white/[0.04]';
  const quiet = isLight ? 'text-zinc-500' : 'text-white/50';
  const statCard = isLight ? 'bg-black/[0.035]' : 'bg-white/[0.04]';

  return (
    <section className={`rounded-3xl border p-4 sm:p-5 space-y-4 ${card}`} aria-label={`${artist.name} profile details`}>
      {loading ? (
        <div className={`flex items-center gap-2 text-xs ${quiet}`} role="status">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading artist profile…
        </div>
      ) : error || !details ? (
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className={quiet}>Artist biography and follower data are unavailable from JioSaavn right now.</span>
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
              <div className={`text-[10px] font-bold uppercase tracking-wider ${quiet}`}>Saavn fans</div>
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
            Profile and fan count from JioSaavn · plays count this device’s listening history
          </div>
        </>
      )}
    </section>
  );
};
