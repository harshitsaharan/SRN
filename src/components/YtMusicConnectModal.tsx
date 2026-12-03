import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  RefreshCw,
  Sparkles,
  User,
  X,
  Youtube,
} from 'lucide-react';
import {
  YtImportedPlaylist,
  YtMusicSession,
  YtSyncedArtist,
  connectYtMusicQuick,
  connectYtWithAccessToken,
  getSavedYtClientId,
  getYtRedirectUri,
  importYtMusicPlaylistUrl,
  startYtOAuthPkce,
  syncYtAccountLibrary,
  syncYtChannelByHandle,
} from '../services/ytMusicAccountService';
import { Track } from '../types/music';

interface YtMusicConnectModalProps {
  isOpen: boolean;
  session: YtMusicSession | null;
  listenerName?: string;
  onClose: () => void;
  onDisconnect: () => void;
  onImportComplete: (playlistName: string, tracks: Track[]) => void;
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
  onImportComplete,
  onAccountSyncComplete,
}) => {
  const [tab, setTab] = useState<'account' | 'link' | 'quick'>('account');
  const [authSubMode, setAuthSubMode] = useState<'handle' | 'oauth' | 'token'>('handle');
  const [playlistUrl, setPlaylistUrl] = useState('');
  const [channelHandle, setChannelHandle] = useState('');
  const [clientId, setClientId] = useState(() => getSavedYtClientId());
  const [accessToken, setAccessToken] = useState('');
  const [copiedRedirect, setCopiedRedirect] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const redirectUri = getYtRedirectUri();

  const handleCopyRedirect = () => {
    try {
      void navigator.clipboard.writeText(redirectUri);
      setCopiedRedirect(true);
      setTimeout(() => setCopiedRedirect(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleChannelSync = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await syncYtChannelByHandle(channelHandle);
      onAccountSyncComplete([], res.playlists, res.session, []);
      setChannelHandle('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sync YouTube channel');
    } finally {
      setLoading(false);
    }
  };

  const handleConnectOAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!clientId.trim()) {
      setError('Enter Google OAuth Client ID (Web Application / YouTube Data API v3)');
      return;
    }
    setLoading(true);
    try {
      await startYtOAuthPkce(clientId.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start Google OAuth');
      setLoading(false);
    }
  };

  const handleConnectToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const nextSess = await connectYtWithAccessToken(accessToken);
      const res = await syncYtAccountLibrary(nextSess);
      onAccountSyncComplete(res.likedTracks, res.playlists, nextSess, res.followedArtists);
      setAccessToken('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect YouTube Music token');
    } finally {
      setLoading(false);
    }
  };

  const handleSyncExisting = async () => {
    if (!session) return;
    setError('');
    setLoading(true);
    try {
      const res = await syncYtAccountLibrary(session);
      onAccountSyncComplete(res.likedTracks, res.playlists, session, res.followedArtists);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sync YouTube Music account');
    } finally {
      setLoading(false);
    }
  };

  const handleImportUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await importYtMusicPlaylistUrl(playlistUrl);
      onImportComplete(res.playlistName, res.tracks);
      setPlaylistUrl('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to import YT Music playlist link');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickSync = async () => {
    setError('');
    setLoading(true);
    try {
      const res = await connectYtMusicQuick(listenerName);
      onAccountSyncComplete(res.likedTracks, res.playlists, res.session, []);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sync YT Music mixes');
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
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-500 to-red-600 text-white flex items-center justify-center shadow-lg">
              <Youtube className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black">Connect YouTube Music</h2>
              <p className="text-[11px] text-white/60">
                Sync Liked Music, Playlists &amp; Subscriptions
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

        {/* 3-Mode Tab Selector */}
        <div className="grid grid-cols-3 p-1 rounded-full bg-black/45 border border-white/12 text-[11px] font-bold">
          <button
            type="button"
            onClick={() => {
              setError('');
              setTab('account');
            }}
            className={`py-2 rounded-full transition ${
              tab === 'account' ? 'bg-rose-500 text-white shadow' : 'text-white/70 hover:text-white'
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
            Playlist Link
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
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-white/[0.08] border border-rose-500/45">
                <div className="flex items-center gap-3 min-w-0">
                  {session.avatarUrl ? (
                    <img
                      src={session.avatarUrl}
                      alt={session.displayName}
                      className="w-10 h-10 rounded-full object-cover shrink-0 ring-2 ring-rose-500/50"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-rose-500 text-white flex items-center justify-center font-black shrink-0">
                      {session.displayName[0]?.toUpperCase() || 'Y'}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold truncate">{session.displayName}</div>
                    <div className="text-[10px] text-rose-400 font-bold uppercase tracking-wider flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      {session.mode === 'oauth'
                        ? 'Google Account Linked'
                        : session.mode === 'channel'
                        ? `Channel ${session.handle || ''}`
                        : 'YT Music Connected'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onDisconnect}
                  className="p-2 rounded-full bg-white/10 hover:bg-rose-500/25 text-white/75 hover:text-rose-200 transition"
                  title="Disconnect YT Music"
                  aria-label="Disconnect YT Music"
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
                onClick={() => void handleSyncExisting()}
                className="w-full py-3 rounded-full bg-gradient-to-r from-rose-500 to-red-600 hover:brightness-110 text-white font-extrabold text-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                <span>{loading ? 'Syncing YT Music Library...' : 'Sync Liked Music & Playlists Now'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-1 text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setAuthSubMode('handle');
                  }}
                  className={`py-1.5 rounded-xl border transition ${
                    authSubMode === 'handle'
                      ? 'bg-white/15 border-white/30 text-white'
                      : 'bg-white/[0.04] border-white/10 text-white/60'
                  }`}
                >
                  @Handle
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setAuthSubMode('oauth');
                  }}
                  className={`py-1.5 rounded-xl border transition ${
                    authSubMode === 'oauth'
                      ? 'bg-white/15 border-white/30 text-white'
                      : 'bg-white/[0.04] border-white/10 text-white/60'
                  }`}
                >
                  Google OAuth
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setAuthSubMode('token');
                  }}
                  className={`py-1.5 rounded-xl border transition ${
                    authSubMode === 'token'
                      ? 'bg-white/15 border-white/30 text-white'
                      : 'bg-white/[0.04] border-white/10 text-white/60'
                  }`}
                >
                  Access Token
                </button>
              </div>

              {authSubMode === 'handle' ? (
                <form onSubmit={(e) => void handleChannelSync(e)} className="space-y-3">
                  <p className="text-[11px] text-white/70 leading-relaxed">
                    Enter your YouTube / YT Music <span className="font-mono">@handle</span> or channel name to connect your profile avatar &amp; mixes cleanly with zero API keys.
                  </p>
                  <div className="relative">
                    <User className="w-4 h-4 text-white/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={channelHandle}
                      onChange={(e) => setChannelHandle(e.target.value)}
                      placeholder="@yourhandle or Channel Name"
                      className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-black/45 border border-white/20 text-xs text-white placeholder:text-white/35 outline-none focus:border-rose-500"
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
                    className="w-full py-3 rounded-full bg-gradient-to-r from-rose-500 to-red-600 hover:brightness-110 text-white font-black text-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
                  >
                    {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Youtube className="w-4 h-4" />}
                    <span>{loading ? 'Linking Channel...' : 'Connect Channel & Sync Mix'}</span>
                  </button>
                </form>
              ) : authSubMode === 'oauth' ? (
                <form onSubmit={(e) => void handleConnectOAuth(e)} className="space-y-3">
                  <p className="text-[11px] text-white/70 leading-relaxed">
                    Sign in with Google OAuth PKCE (<span className="font-mono">youtube.readonly</span>) to pull ALL your private &amp; public YT Music Playlists, Liked Music &amp; Subscriptions. Add Redirect URI in{' '}
                    <a
                      href="https://console.cloud.google.com/apis/credentials"
                      target="_blank"
                      rel="noreferrer"
                      className="text-rose-400 underline inline-flex items-center gap-0.5"
                    >
                      Google Cloud <ExternalLink className="w-2.5 h-2.5" />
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
                    placeholder="Google OAuth Client ID (.apps.googleusercontent.com)"
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-black/45 border border-white/20 text-xs text-white placeholder:text-white/35 outline-none focus:border-rose-500"
                  />
                  {error && (
                    <div className="px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-400/35 text-xs text-rose-200 font-semibold">
                      {error}
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 rounded-full bg-gradient-to-r from-rose-500 to-red-600 hover:brightness-110 text-white font-black text-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
                  >
                    {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Youtube className="w-4 h-4" />}
                    <span>{loading ? 'Redirecting to Google...' : 'Sign In With Google Account'}</span>
                  </button>
                </form>
              ) : (
                <form onSubmit={(e) => void handleConnectToken(e)} className="space-y-3">
                  <p className="text-[11px] text-white/70 leading-relaxed">
                    Paste a Google OAuth Access Token (<span className="font-mono">youtube.readonly</span>) to sync all your Liked Music, Playlists &amp; Subscriptions right away.
                  </p>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-white/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={accessToken}
                      onChange={(e) => setAccessToken(e.target.value)}
                      placeholder="ya29... Google OAuth Token"
                      className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-black/45 border border-white/20 text-xs text-white placeholder:text-white/35 outline-none focus:border-rose-500"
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
                    className="w-full py-3 rounded-full bg-gradient-to-r from-rose-500 to-red-600 hover:brightness-110 text-white font-black text-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
                  >
                    {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                    <span>{loading ? 'Syncing YT Music Account...' : 'Connect & Sync Account'}</span>
                  </button>
                </form>
              )}
            </div>
          )
        ) : tab === 'link' ? (
          <form onSubmit={(e) => void handleImportUrl(e)} className="space-y-3.5">
            <p className="text-xs text-white/75 leading-relaxed">
              Paste any YouTube Music or YouTube Playlist link (<span className="font-mono">music.youtube.com/playlist?list=...</span>) — zero login required. Every song imports into your SRN Library!
            </p>
            <div className="relative">
              <Link2 className="w-4 h-4 text-white/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={playlistUrl}
                onChange={(e) => setPlaylistUrl(e.target.value)}
                placeholder="https://music.youtube.com/playlist?list=..."
                className="w-full pl-10 pr-4 py-3 rounded-2xl bg-black/45 border border-white/20 text-xs text-white placeholder:text-white/35 outline-none focus:border-rose-500"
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
              className="w-full py-3 rounded-full bg-gradient-to-r from-rose-500 to-red-600 hover:brightness-110 text-white font-extrabold text-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
              <span>{loading ? 'Importing YT Music Playlist...' : 'Import Playlist Into SRN Library'}</span>
            </button>
          </form>
        ) : (
          <div className="space-y-3.5">
            <p className="text-xs text-white/75 leading-relaxed">
              1-tap YouTube Music connect activates high-clarity 320K mixes &amp; Supermix playlists in your Library immediately.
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
              className="w-full py-3.5 rounded-full bg-gradient-to-r from-rose-500 to-red-600 hover:brightness-110 text-white font-black text-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>{loading ? 'Syncing YT Music Mixes...' : '1-Tap Sync YT Music Mixes'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
