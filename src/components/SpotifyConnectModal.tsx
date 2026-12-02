import React, { useState } from 'react';
import {
  Check,
  Copy,
  Disc3,
  ExternalLink,
  Link2,
  Loader2,
  LogOut,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  SpotifyImportedPlaylist,
  SpotifySession,
  getSavedSpotifyClientId,
  getSpotifyRedirectUri,
  importSpotifyPublicUrl,
  startSpotifyPkceAuth,
  syncSpotifyAccountLibrary,
} from '../services/spotifyService';
import { Track } from '../types/music';

interface SpotifyConnectModalProps {
  isOpen: boolean;
  session: SpotifySession | null;
  onClose: () => void;
  onDisconnect: () => void;
  onImportComplete: (playlistName: string, tracks: Track[]) => void;
  onAccountSyncComplete: (likedTracks: Track[], playlists: SpotifyImportedPlaylist[]) => void;
}

export const SpotifyConnectModal: React.FC<SpotifyConnectModalProps> = ({
  isOpen,
  session,
  onClose,
  onDisconnect,
  onImportComplete,
  onAccountSyncComplete,
}) => {
  const [tab, setTab] = useState<'url' | 'oauth'>(session ? 'oauth' : 'url');
  const [spotifyUrl, setSpotifyUrl] = useState('');
  const [clientId, setClientId] = useState(() => getSavedSpotifyClientId());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copiedRedirect, setCopiedRedirect] = useState(false);

  if (!isOpen) return null;

  const redirectUri = getSpotifyRedirectUri();

  const handleImportUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!spotifyUrl.trim()) {
      setError('Paste a public Spotify playlist, album, or track URL');
      return;
    }
    setLoading(true);
    try {
      const res = await importSpotifyPublicUrl(spotifyUrl);
      onImportComplete(res.playlistName, res.tracks);
      setSpotifyUrl('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to import Spotify playlist');
    } finally {
      setLoading(false);
    }
  };

  const handleConnectOAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!clientId.trim()) {
      setError('Enter your Spotify App Client ID (from developer.spotify.com)');
      return;
    }
    setLoading(true);
    try {
      await startSpotifyPkceAuth(clientId.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start Spotify authorization');
      setLoading(false);
    }
  };

  const handleSyncAccount = async () => {
    if (!session) return;
    setError('');
    setLoading(true);
    try {
      const res = await syncSpotifyAccountLibrary(session);
      onAccountSyncComplete(res.likedTracks, res.playlists);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sync Spotify library');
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
        className="w-full max-w-md rounded-3xl liquid-glass-sheet p-5 space-y-4 text-white srn-modal-scale"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#1DB954] text-black flex items-center justify-center shadow-lg">
              <Disc3 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black">Connect Spotify</h2>
              <p className="text-[11px] text-white/60">
                Sync Spotify playlists &amp; play full audio in SRN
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

        {/* Tab Switcher */}
        <div className="grid grid-cols-2 p-1 rounded-full bg-black/45 border border-white/12 text-xs font-bold">
          <button
            type="button"
            onClick={() => {
              setError('');
              setTab('url');
            }}
            className={`py-2 rounded-full transition ${
              tab === 'url' ? 'bg-white text-black shadow' : 'text-white/70 hover:text-white'
            }`}
          >
            Import Link (Instant)
          </button>
          <button
            type="button"
            onClick={() => {
              setError('');
              setTab('oauth');
            }}
            className={`py-2 rounded-full transition ${
              tab === 'oauth' ? 'bg-[#1DB954] text-black shadow' : 'text-white/70 hover:text-white'
            }`}
          >
            Spotify OAuth Account
          </button>
        </div>

        {tab === 'url' ? (
          <form onSubmit={(e) => void handleImportUrl(e)} className="space-y-3.5">
            <p className="text-xs text-white/70 leading-relaxed">
              Paste any public Spotify Playlist, Album, or Track URL. All tracks appear in your Library and play full-length audio automatically.
            </p>
            <div className="relative">
              <Link2 className="w-4 h-4 text-white/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={spotifyUrl}
                onChange={(e) => setSpotifyUrl(e.target.value)}
                placeholder="https://open.spotify.com/playlist/..."
                className="w-full pl-10 pr-4 py-3 rounded-2xl bg-black/45 border border-white/20 text-xs text-white placeholder:text-white/35 outline-none focus:border-[#1DB954]"
              />
            </div>

            {error && (
              <div className="px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-400/35 text-xs text-rose-200 font-semibold">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-full bg-[#1DB954] hover:brightness-110 text-black font-extrabold text-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
              <span>{loading ? 'Importing Spotify Tracks...' : 'Import Playlist into SRN Library'}</span>
            </button>
          </form>
        ) : session ? (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-white/[0.08] border border-[#1DB954]/40">
              <div className="flex items-center gap-3 min-w-0">
                {session.avatarUrl ? (
                  <img src={session.avatarUrl} alt={session.displayName} className="w-10 h-10 rounded-full object-cover" />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-[#1DB954] text-black flex items-center justify-center font-black">
                    {session.displayName[0]?.toUpperCase() || 'S'}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-extrabold truncate">{session.displayName}</div>
                  <div className="text-[10px] text-[#1DB954] font-bold uppercase tracking-wider">
                    Connected via OAuth PKCE
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onDisconnect}
                className="p-2 rounded-full bg-white/10 hover:bg-rose-500/25 text-white/75 hover:text-rose-200 transition"
                title="Disconnect Spotify"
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
              onClick={() => void handleSyncAccount()}
              className="w-full py-3 rounded-full bg-[#1DB954] hover:brightness-110 text-black font-extrabold text-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              <span>{loading ? 'Syncing Spotify Library...' : 'Sync Liked Songs & Playlists Now'}</span>
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleConnectOAuth(e)} className="space-y-3">
            <p className="text-[11px] text-white/70 leading-relaxed">
              Sign in securely with Spotify Web API OAuth PKCE. Add the Redirect URI below in your{' '}
              <a
                href="https://developer.spotify.com/dashboard"
                target="_blank"
                rel="noreferrer"
                className="text-[#1DB954] underline inline-flex items-center gap-0.5"
              >
                Spotify Dashboard <ExternalLink className="w-2.5 h-2.5" />
              </a>{' '}
              and paste your Client ID:
            </p>

            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-[10px] font-mono text-white/80">
              <span className="truncate">{redirectUri}</span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(redirectUri);
                  setCopiedRedirect(true);
                  setTimeout(() => setCopiedRedirect(false), 1800);
                }}
                className="shrink-0 p-1 rounded hover:bg-white/10 text-[#1DB954]"
                title="Copy Redirect URI"
              >
                {copiedRedirect ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>

            <input
              type="text"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              placeholder="Paste Spotify Client ID..."
              className="w-full px-3.5 py-2.5 rounded-2xl bg-black/45 border border-white/20 text-xs text-white font-mono outline-none focus:border-[#1DB954]"
            />

            {error && (
              <div className="px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-400/35 text-xs text-rose-200 font-semibold">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-full bg-[#1DB954] hover:brightness-110 text-black font-extrabold text-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Disc3 className="w-4 h-4" />}
              <span>Continue to Spotify Login</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
