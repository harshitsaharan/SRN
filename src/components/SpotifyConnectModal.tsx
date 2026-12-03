import React, { useState } from 'react';
import {
  CheckCircle2,
  Disc3,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  SpotifyImportedPlaylist,
  SpotifySession,
  SpotifySyncedArtist,
  clearNativeAuthCookies,
  connectSpotifyDirect,
  isNativeAndroidLoginAvailable,
  launchNativeSpotifyLogin,
  syncSpotifyAccountLibrary,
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
    session?: SpotifySession,
    followedArtists?: SpotifySyncedArtist[]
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

  const hasNative = isNativeAndroidLoginAvailable();

  const handleLoginWithSpotify = async () => {
    setError('');
    if (launchNativeSpotifyLogin()) {
      setLoading(true);
      onClose();
      return;
    }
    // Web browser preview fallback (no Android native WebView)
    setLoading(true);
    try {
      const res = await connectSpotifyDirect(listenerName);
      onAccountSyncComplete(res.likedTracks, res.playlists, res.session, []);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect Spotify');
    } finally {
      setLoading(false);
    }
  };

  const handleSyncOrReLogin = async () => {
    if (!session) {
      await handleLoginWithSpotify();
      return;
    }
    setError('');
    setLoading(true);
    try {
      const res = await syncSpotifyAccountLibrary(session);
      onAccountSyncComplete(res.likedTracks, res.playlists, session, res.followedArtists);
      onClose();
    } catch {
      // Session expired: re-open native Spotify login seamlessly
      if (!launchNativeSpotifyLogin()) {
        setError('Spotify session expired. Please log in again.');
      } else {
        onClose();
      }
    } finally {
      setLoading(false);
    }
  };

  const handleFullLogout = () => {
    clearNativeAuthCookies('spotify');
    onDisconnect();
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
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#1DB954] text-black flex items-center justify-center shadow-lg">
              <Disc3 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black">Spotify Account</h2>
              <p className="text-[11px] text-white/60">
                Sign in directly to sync your library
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
                {session.avatarUrl ? (
                  <img
                    src={session.avatarUrl}
                    alt={session.displayName}
                    className="w-11 h-11 rounded-full object-cover shrink-0 ring-2 ring-[#1DB954]/60"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-[#1DB954] text-black flex items-center justify-center font-black shrink-0">
                    {session.displayName[0]?.toUpperCase() || 'S'}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-sm font-extrabold truncate">{session.displayName}</div>
                  <div className="text-[10px] text-[#1DB954] font-bold uppercase tracking-wider flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    Connected
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleFullLogout}
                className="p-2 rounded-full bg-white/10 hover:bg-rose-500/25 text-white/75 hover:text-rose-200 transition"
                title="Log out Spotify"
                aria-label="Log out Spotify"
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
              onClick={() => void handleSyncOrReLogin()}
              className="w-full py-3.5 rounded-full bg-[#1DB954] hover:brightness-110 text-black font-black text-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              <span>{loading ? 'Syncing Spotify Library...' : 'Sync Liked Songs, Playlists & Artists'}</span>
            </button>

            {hasNative && (
              <button
                type="button"
                onClick={() => {
                  clearNativeAuthCookies('spotify');
                  launchNativeSpotifyLogin();
                  onClose();
                }}
                className="w-full py-2.5 rounded-full bg-white/10 hover:bg-white/15 text-xs font-bold transition"
              >
                Switch Spotify Account
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-white/75 leading-relaxed">
              Sign in with your Spotify <strong>Email, Password, or 6-digit Email Code</strong> inside Spotify&rsquo;s login screen. All your Liked Songs, Playlists &amp; Followed Artists will sync directly into SRN.
            </p>
            <div className="px-3 py-2 rounded-xl bg-amber-500/12 border border-amber-400/25 text-[11px] text-amber-200/90 leading-snug">
              Note: Use Email / Password / OTP on Spotify (Google Sign-In blocks in-app browsers for security).
            </div>

            {error && (
              <div className="px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-400/35 text-xs text-rose-200 font-semibold">
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={loading}
              onClick={() => void handleLoginWithSpotify()}
              className="w-full py-3.5 rounded-full bg-[#1DB954] hover:brightness-110 text-black font-black text-sm flex items-center justify-center gap-2 shadow-lg transition disabled:opacity-60 active:scale-[0.98]"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
              <span>{loading ? 'Opening Spotify Login...' : 'Log In With Spotify Account'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
