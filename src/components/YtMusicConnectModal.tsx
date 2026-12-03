import React, { useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  X,
  Youtube,
} from 'lucide-react';
import { clearNativeAuthCookies, isNativeAndroidLoginAvailable } from '../services/spotifyService';
import {
  YtImportedPlaylist,
  YtMusicSession,
  YtSyncedArtist,
  connectYtMusicQuick,
  launchNativeYtLogin,
} from '../services/ytMusicAccountService';
import { Track } from '../types/music';

interface YtMusicConnectModalProps {
  isOpen: boolean;
  session: YtMusicSession | null;
  listenerName?: string;
  onClose: () => void;
  onDisconnect: () => void;
  onAccountSyncComplete: (
    likedTracks: Track[],
    playlists: YtImportedPlaylist[],
    session?: YtMusicSession,
    followedArtists?: YtSyncedArtist[]
  ) => void;
}

export const YtMusicConnectModal: React.FC<YtMusicConnectModalProps> = ({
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

  const handleLoginWithYt = async () => {
    setError('');
    if (launchNativeYtLogin()) {
      setLoading(true);
      onClose();
      return;
    }
    // Web browser preview fallback
    setLoading(true);
    try {
      const res = await connectYtMusicQuick(listenerName);
      onAccountSyncComplete(res.likedTracks, res.playlists, res.session, []);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect YouTube Music');
    } finally {
      setLoading(false);
    }
  };

  const handleResync = async () => {
    if (launchNativeYtLogin()) {
      onClose();
      return;
    }
    setLoading(true);
    try {
      const res = await connectYtMusicQuick(listenerName);
      onAccountSyncComplete(res.likedTracks, res.playlists, res.session, []);
      onClose();
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    clearNativeAuthCookies('youtube');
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
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-rose-500 to-red-600 text-white flex items-center justify-center shadow-lg">
              <Youtube className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black">YouTube Music Account</h2>
              <p className="text-[11px] text-white/60">
                Sign in directly to sync your library
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full bg-white/10 hover:bg-white/20"
            aria-label="Close YT Music modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {session ? (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-white/[0.08] border border-rose-500/45">
              <div className="flex items-center gap-3 min-w-0">
                {session.avatarUrl ? (
                  <img
                    src={session.avatarUrl}
                    alt={session.displayName}
                    className="w-11 h-11 rounded-full object-cover shrink-0 ring-2 ring-rose-500/60"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-rose-500 text-white flex items-center justify-center font-black shrink-0">
                    {session.displayName[0]?.toUpperCase() || 'Y'}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-sm font-extrabold truncate">{session.displayName}</div>
                  <div className="text-[10px] text-rose-400 font-bold uppercase tracking-wider flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    {session.handle || 'Connected'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="p-2 rounded-full bg-white/10 hover:bg-rose-500/25 text-white/75 hover:text-rose-200 transition"
                title="Log out YT Music"
                aria-label="Log out YT Music"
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
              onClick={() => void handleResync()}
              className="w-full py-3.5 rounded-full bg-gradient-to-r from-rose-500 to-red-600 hover:brightness-110 text-white font-black text-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              <span>{loading ? 'Syncing YT Music...' : 'Sync Liked Music, Playlists & Artists'}</span>
            </button>

            {hasNative && (
              <button
                type="button"
                onClick={() => {
                  clearNativeAuthCookies('youtube');
                  launchNativeYtLogin();
                  onClose();
                }}
                className="w-full py-2.5 rounded-full bg-white/10 hover:bg-white/15 text-xs font-bold transition"
              >
                Switch YouTube Music Account
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-white/75 leading-relaxed">
              Log in with your Google account directly inside YouTube Music&rsquo;s official sign-in page. All your Liked Songs, Playlists &amp; Artists import automatically into SRN.
            </p>

            {error && (
              <div className="px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-400/35 text-xs text-rose-200 font-semibold">
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={loading}
              onClick={() => void handleLoginWithYt()}
              className="w-full py-3.5 rounded-full bg-gradient-to-r from-rose-500 to-red-600 hover:brightness-110 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg transition disabled:opacity-60 active:scale-[0.98]"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
              <span>{loading ? 'Opening YouTube Music Login...' : 'Log In With YouTube Music'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
