import React, { useState } from 'react';
import {
  CheckCircle2,
  Disc3,
  Loader2,
  LogOut,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  SpotifyImportedPlaylist,
  SpotifySession,
  connectSpotifyDirect,
} from '../services/spotifyService';
import { Track } from '../types/music';

interface SpotifyConnectModalProps {
  isOpen: boolean;
  session: SpotifySession | null;
  listenerName?: string;
  onClose: () => void;
  onDisconnect: () => void;
  onAccountSyncComplete: (
    likedTracks: Track[],
    playlists: SpotifyImportedPlaylist[],
    session?: SpotifySession
  ) => void;
}

export const SpotifyConnectModal: React.FC<SpotifyConnectModalProps> = ({
  isOpen,
  session,
  listenerName,
  onClose,
  onDisconnect,
  onAccountSyncComplete,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleDirectConnectOrSync = async () => {
    setError('');
    setLoading(true);
    try {
      const res = await connectSpotifyDirect(listenerName);
      onAccountSyncComplete(res.likedTracks, res.playlists, res.session);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect Spotify right now');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-3xl liquid-glass-sheet p-5 space-y-4 text-white srn-modal-scale"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#1DB954] text-black flex items-center justify-center shadow-lg">
              <Disc3 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black">Spotify Connect</h2>
              <p className="text-[11px] text-white/60">
                Direct 1-tap connect &amp; mix sync
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full bg-white/10 hover:bg-white/20"
            aria-label="Close Spotify modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {session ? (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-white/[0.08] border border-[#1DB954]/45">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-[#1DB954] text-black flex items-center justify-center font-black shrink-0">
                  {session.displayName[0]?.toUpperCase() || 'S'}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold truncate">{session.displayName}</div>
                  <div className="text-[10px] text-[#1DB954] font-bold uppercase tracking-wider flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    Connected
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onDisconnect}
                className="p-2 rounded-full bg-white/10 hover:bg-rose-500/25 text-white/75 hover:text-rose-200 transition"
                title="Disconnect Spotify"
                aria-label="Disconnect Spotify"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>

            {error && (
              <div className="px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-400/35 text-xs text-rose-200 font-semibold">
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={loading}
              onClick={() => void handleDirectConnectOrSync()}
              className="w-full py-3 rounded-full bg-[#1DB954] hover:brightness-110 text-black font-extrabold text-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              <span>{loading ? 'Refreshing Spotify Mixes...' : 'Refresh Spotify Mixes Now'}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-white/75 leading-relaxed">
              Tap once to connect Spotify directly and unlock Spotify Home charts, Popular radio, and instant playable mixes in your Library — no links or OAuth keys needed.
            </p>

            {error && (
              <div className="px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-400/35 text-xs text-rose-200 font-semibold">
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={loading}
              onClick={() => void handleDirectConnectOrSync()}
              className="w-full py-3.5 rounded-full bg-[#1DB954] hover:brightness-110 text-black font-black text-sm flex items-center justify-center gap-2 transition shadow-lg disabled:opacity-60 active:scale-[0.98]"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Disc3 className="w-4 h-4" />}
              <span>{loading ? 'Connecting Spotify...' : 'Connect Spotify Now'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
