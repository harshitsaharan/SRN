import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Disc3,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  SpotifyImportedPlaylist,
  SpotifySession,
  SpotifySyncedArtist,
  connectSpotifyDirect,
  connectSpotifyWithAccessToken,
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
  listenerName?: string;
  onClose: () => void;
  onDisconnect: () => void;
  onImportComplete: (playlistName: string, tracks: Track[]) => void;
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
  onImportComplete,
  onAccountSyncComplete,
}) => {
  const [tab, setTab] = useState<'account' | 'link' | 'quick'>('account');
  const [spotifyUrl, setSpotifyUrl] = useState('');
  const [clientId, setClientId] = useState(() => getSavedSpotifyClientId());
  const [accessToken, setAccessToken] = useState('');
  const [authSubMode, setAuthSubMode] = useState<'pkce' | 'token'>('pkce');
  const [copiedRedirect, setCopiedRedirect] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const redirectUri = getSpotifyRedirectUri();

  const handleCopyRedirect = () => {
    try {
      void navigator.clipboard.writeText(redirectUri);
      setCopiedRedirect(true);
      setTimeout(() => setCopiedRedirect(false), 1800);
    } catch {
      // Ignore clipboard failure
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
      setError(err instanceof Error ? err.message : 'Unable to start Spotify OAuth');
      setLoading(false);
    }
  };

  const handleConnectToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const nextSession = await connectSpotifyWithAccessToken(accessToken);
      const res = await syncSpotifyAccountLibrary(nextSession);
      onAccountSyncComplete(res.likedTracks, res.playlists, nextSession, res.followedArtists);
      setAccessToken('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect Spotify with token');
    } finally {
      setLoading(false);
    }
  };

  const handleSyncExistingAccount = async () => {
    if (!session) return;
    setError('');
    setLoading(true);
    try {
      const res = await syncSpotifyAccountLibrary(session);
      onAccountSyncComplete(res.likedTracks, res.playlists, session, res.followedArtists);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sync Spotify account');
    } finally {
      setLoading(false);
    }
  };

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
      setError(err instanceof Error ? err.message : 'Unable to import Spotify link');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickSync = async () => {
    setError('');
    setLoading(true);
    try {
      const res = await connectSpotifyDirect(listenerName);
      onAccountSyncComplete(res.likedTracks, res.playlists, res.session, []);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect Spotify mixes');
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
        className="w-full max-w-md rounded-3xl liquid-glass-sheet p-5 space-y-4 text-white srn-modal-scale max-h-[90vh] overflow-y-auto"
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
                Sync Liked Songs, Playlists, Albums &amp; Followed Artists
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

        {/* 3-Mode Tab Selector */}
        <div className="grid grid-cols-3 p-1 rounded-full bg-black/45 border border-white/12 text-[11px] font-bold">
          <button
            type="button"
            onClick={() => {
              setError('');
              setTab('account');
            }}
            className={`py-2 rounded-full transition ${
              tab === 'account' ? 'bg-[#1DB954] text-black shadow' : 'text-white/70 hover:text-white'
            }`}
          >
            Your Account
          </button>
          <button
            type="button"
            onClick={() => {
              setError('');
              setTab('link');
            }}
            className={`py-2 rounded-full transition ${
              tab === 'link' ? 'bg-white text-black shadow' : 'text-white/70 hover:text-white'
            }`}
          >
            Import Link
          </button>
          <button
            type="button"
            onClick={() => {
              setError('');
              setTab('quick');
            }}
            className={`py-2 rounded-full transition ${
              tab === 'quick' ? 'bg-white text-black shadow' : 'text-white/70 hover:text-white'
            }`}
          >
            1-Tap Mixes
          </button>
        </div>

        {tab === 'account' ? (
          session ? (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-white/[0.08] border border-[#1DB954]/45">
                <div className="flex items-center gap-3 min-w-0">
                  {session.avatarUrl ? (
                    <img
                      src={session.avatarUrl}
                      alt={session.displayName}
                      className="w-10 h-10 rounded-full object-cover shrink-0 ring-2 ring-[#1DB954]/50"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-[#1DB954] text-black flex items-center justify-center font-black shrink-0">
                      {session.displayName[0]?.toUpperCase() || 'S'}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold truncate">{session.displayName}</div>
                    <div className="text-[10px] text-[#1DB954] font-bold uppercase tracking-wider flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      {session.accessToken.startsWith('srn-direct-') ? 'Quick Sync Mode' : 'Spotify Account Synced'}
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
                onClick={() => void handleSyncExistingAccount()}
                className="w-full py-3 rounded-full bg-[#1DB954] hover:brightness-110 text-black font-extrabold text-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                <span>{loading ? 'Syncing Full Spotify Library...' : 'Sync All Liked Songs, Playlists & Artists'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex gap-1.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setAuthSubMode('pkce');
                  }}
                  className={`flex-1 py-1.5 rounded-xl border transition ${
                    authSubMode === 'pkce'
                      ? 'bg-white/15 border-white/30 text-white'
                      : 'bg-white/[0.04] border-white/10 text-white/60'
                  }`}
                >
                  Spotify Login (OAuth)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setAuthSubMode('token');
                  }}
                  className={`flex-1 py-1.5 rounded-xl border transition ${
                    authSubMode === 'token'
                      ? 'bg-white/15 border-white/30 text-white'
                      : 'bg-white/[0.04] border-white/10 text-white/60'
                  }`}
                >
                  Paste Access Token
                </button>
              </div>

              {authSubMode === 'pkce' ? (
                <form onSubmit={(e) => void handleConnectOAuth(e)} className="space-y-3">
                  <p className="text-[11px] text-white/70 leading-relaxed">
                    Sign in directly with Spotify OAuth PKCE to pull all your Liked Songs, Playlists, Top Tracks &amp; Followed Artists. Add this Redirect URI in{' '}
                    <a
                      href="https://developer.spotify.com/dashboard"
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#1DB954] underline inline-flex items-center gap-0.5"
                    >
                      Spotify Dashboard <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                    :
                  </p>
                  <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-black/45 border border-white/15 text-[10px] font-mono text-white/75">
                    <span className="truncate flex-1">{redirectUri}</span>
                    <button
                      type="button"
                      onClick={handleCopyRedirect}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white shrink-0"
                    >
                      {copiedRedirect ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedRedirect ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    placeholder="Spotify App Client ID..."
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-black/45 border border-white/20 text-xs text-white placeholder:text-white/35 outline-none focus:border-[#1DB954]"
                  />

                  {error && (
                    <div className="px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-400/35 text-xs text-rose-200 font-semibold">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 rounded-full bg-[#1DB954] hover:brightness-110 text-black font-black text-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
                  >
                    {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Disc3 className="w-4 h-4" />}
                    <span>{loading ? 'Redirecting to Spotify...' : 'Sign In With Spotify Account'}</span>
                  </button>
                </form>
              ) : (
                <form onSubmit={(e) => void handleConnectToken(e)} className="space-y-3">
                  <p className="text-[11px] text-white/70 leading-relaxed">
                    Paste your Spotify Web API OAuth Access Token to sync your full account immediately without configuring Redirect URIs.
                  </p>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-white/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={accessToken}
                      onChange={(e) => setAccessToken(e.target.value)}
                      placeholder="BQ... Spotify Access Token"
                      className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-black/45 border border-white/20 text-xs text-white placeholder:text-white/35 outline-none focus:border-[#1DB954]"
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
                    className="w-full py-3 rounded-full bg-[#1DB954] hover:brightness-110 text-black font-black text-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
                  >
                    {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                    <span>{loading ? 'Connecting & Syncing Account...' : 'Connect & Sync Spotify Account'}</span>
                  </button>
                </form>
              )}
            </div>
          )
        ) : tab === 'link' ? (
          <form onSubmit={(e) => void handleImportUrl(e)} className="space-y-3.5">
            <p className="text-xs text-white/75 leading-relaxed">
              Paste any public Spotify Playlist, Album, or Track link — no API key or login needed. Every track imports into your Library and plays full audio.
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
              <span>{loading ? 'Importing Spotify Playlist...' : 'Import Into SRN Library'}</span>
            </button>
          </form>
        ) : (
          <div className="space-y-3.5">
            <p className="text-xs text-white/75 leading-relaxed">
              Connect immediately with 1 tap to unlock Spotify Home charts, Popular Radio &amp; curated mixes directly in your Library.
            </p>
            {error && (
              <div className="px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-400/35 text-xs text-rose-200 font-semibold">
                {error}
              </div>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleQuickSync()}
              className="w-full py-3.5 rounded-full bg-[#1DB954] hover:brightness-110 text-black font-black text-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>{loading ? 'Connecting & Syncing Mixes...' : '1-Tap Quick Spotify Connect'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
