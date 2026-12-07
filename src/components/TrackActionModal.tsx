import React, { useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  Check,
  CheckCircle2,
  CloudDownload,
  Heart,
  ListPlus,
  Loader2,
  Music,
  Play,
  Plus,
  Radio,
  SkipForward,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { Playlist, Track } from '../types/music';
import { extractPrimaryArtistName } from '../storage/followedArtists';
import { ArtworkImage } from './ArtworkImage';

interface TrackActionModalProps {
  track: Track | null;
  initialMode?: 'actions' | 'playlists';
  playlists: Playlist[];
  isLiked: boolean;
  isArtistFollowed?: boolean;
  onClose: () => void;
  onPlayNow?: (track: Track) => void;
  onPlayNext?: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onToggleLike: (trackId: string) => void;
  onToggleFollowArtist?: (artistName: string) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  onCreatePlaylistAndAdd: (playlistName: string, track: Track) => void;
  onDownloadTrack?: (track: Track) => void;
  onSaveOffline?: (track: Track) => void;
  onRemoveOffline?: (trackId: string) => void;
  isSavedOffline?: boolean;
  isSavingOffline?: boolean;
  onStartRadio?: (track: Track) => void;
}

export const TrackActionModal: React.FC<TrackActionModalProps> = ({
  track,
  initialMode = 'actions',
  playlists,
  isLiked,
  isArtistFollowed = false,
  onClose,
  onPlayNow,
  onPlayNext,
  onAddToQueue,
  onToggleLike,
  onToggleFollowArtist,
  onAddToPlaylist,
  onCreatePlaylistAndAdd,
  onDownloadTrack,
  onSaveOffline,
  onRemoveOffline,
  isSavedOffline = false,
  isSavingOffline = false,
  onStartRadio,
}) => {
  const [view, setView] = useState<'actions' | 'playlists'>(initialMode);
  const [newPlaylistName, setNewPlaylistName] = useState('');

  useEffect(() => {
    setView(initialMode);
    setNewPlaylistName('');
  }, [track?.id, initialMode]);

  if (!track) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-3xl liquid-glass-sheet p-5 space-y-4 text-white srn-modal-scale"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Track Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0 shadow bg-zinc-900">
              <ArtworkImage
                src={track.coverUrl}
                alt={track.title}
                fallbackTitle={track.title}
                fallbackArtist={track.artist}
                className="w-full h-full"
              />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-black truncate">{track.title}</div>
              <div className="text-xs text-white/60 truncate">{track.artist}</div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full bg-white/10 hover:bg-white/20 shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {view === 'actions' ? (
          <div className="space-y-1.5 pt-1 border-t border-white/10">
            {onPlayNow && (
              <button
                onClick={() => {
                  onPlayNow(track);
                  onClose();
                }}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl hover:bg-white/10 text-left text-xs font-bold transition"
              >
                <Play className="w-4 h-4 text-[var(--ink-primary)] fill-[var(--ink-primary)]" />
                <span>Play Now</span>
              </button>
            )}

            {onPlayNext && (
              <button
                onClick={() => {
                  onPlayNext(track);
                  onClose();
                }}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl hover:bg-white/10 text-left text-xs font-bold transition"
              >
                <SkipForward className="w-4 h-4 text-[var(--ink-primary)]" />
                <span>Play Next</span>
              </button>
            )}

            {onStartRadio && (
              <button
                onClick={() => {
                  onStartRadio(track);
                  onClose();
                }}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl hover:bg-white/10 text-left text-xs font-bold transition"
              >
                <Radio className="w-4 h-4 text-[var(--ink-primary)]" />
                <span>Start Song Radio</span>
              </button>
            )}

            <button
              onClick={() => setView('playlists')}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-2xl bg-white/[0.07] hover:bg-white/[0.14] text-left text-xs font-bold transition"
            >
              <span className="flex items-center gap-3">
                <ListPlus className="w-4 h-4 text-[var(--ink-primary)]" />
                <span>Add to Playlist</span>
              </span>
              <span className="text-[10px] text-white/55">{playlists.length} lists</span>
            </button>

            <button
              onClick={() => {
                onAddToQueue(track);
                onClose();
              }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl hover:bg-white/10 text-left text-xs font-bold transition"
            >
              <Plus className="w-4 h-4 text-white/80" />
              <span>Add to Up Next Queue</span>
            </button>

            <button
              onClick={() => {
                onToggleLike(track.id);
                onClose();
              }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl hover:bg-white/10 text-left text-xs font-bold transition"
            >
              <Heart
                className="w-4 h-4"
                style={
                  isLiked
                    ? { fill: 'var(--ink-primary)', color: 'var(--ink-primary)' }
                    : undefined
                }
              />
              <span>{isLiked ? 'Remove from Liked Music' : 'Save to Liked Music'}</span>
            </button>

            {onToggleFollowArtist && (
              <button
                onClick={() => {
                  onToggleFollowArtist(extractPrimaryArtistName(track.artist));
                  onClose();
                }}
                className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-2xl hover:bg-white/10 text-left text-xs font-bold transition"
              >
                <span className="flex items-center gap-3 min-w-0">
                  {isArtistFollowed ? (
                    <UserCheck className="w-4 h-4 text-[#1DB954] shrink-0" />
                  ) : (
                    <UserPlus className="w-4 h-4 text-white/80 shrink-0" />
                  )}
                  <span className="truncate">
                    {isArtistFollowed
                      ? `Following ${extractPrimaryArtistName(track.artist)}`
                      : `Follow ${extractPrimaryArtistName(track.artist)}`}
                  </span>
                </span>
                <span className="text-[10px] font-extrabold text-[var(--ink-primary)] shrink-0">
                  {isArtistFollowed ? 'Following' : '+ Follow'}
                </span>
              </button>
            )}

            {(onSaveOffline || onRemoveOffline) && (track.audioUrl || track.ytVideoId || track.isBuiltIn) && (
              <button
                disabled={isSavingOffline}
                onClick={() => {
                  if (isSavedOffline && onRemoveOffline) {
                    onRemoveOffline(track.id);
                    onClose();
                  } else if (onSaveOffline) {
                    onSaveOffline(track);
                    onClose();
                  }
                }}
                className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-2xl hover:bg-white/10 text-left text-xs font-bold transition disabled:opacity-60"
              >
                <span className="flex items-center gap-3">
                  {isSavingOffline ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[var(--ink-primary)]" />
                  ) : isSavedOffline ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <CloudDownload className="w-4 h-4 text-[var(--ink-primary)]" />
                  )}
                  <span>
                    {isSavingOffline
                      ? 'Saving Offline...'
                      : isSavedOffline
                      ? 'Saved Offline (Remove)'
                      : 'Save Offline (In App)'}
                  </span>
                </span>
                {isSavedOffline && !isSavingOffline && (
                  <span className="text-[10px] font-extrabold text-emerald-400">Offline ✓</span>
                )}
              </button>
            )}

            {onDownloadTrack && (track.audioUrl || track.ytVideoId) && (
              <button
                onClick={() => {
                  onDownloadTrack(track);
                  onClose();
                }}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl hover:bg-white/10 text-left text-xs font-bold transition"
              >
                <ArrowDownToLine className="w-4 h-4 text-white/80" />
                <span>Download to Device</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3 pt-1 border-t border-white/10 srn-fade-in">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-[var(--ink-primary)] uppercase tracking-wider text-[11px]">
                Select Playlist
              </span>
              {initialMode === 'actions' && (
                <button
                  onClick={() => setView('actions')}
                  className="text-white/60 hover:text-white text-[11px]"
                >
                  Back
                </button>
              )}
            </div>

            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
              {playlists.length === 0 ? (
                <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 text-center text-[11px] text-white/55">
                  No playlists yet. Create one below!
                </div>
              ) : (
                playlists.map((pl) => {
                  const alreadyIn = pl.trackIds.includes(track.id);
                  return (
                    <button
                      key={pl.id}
                      onClick={() => {
                        onAddToPlaylist(pl.id, track);
                        onClose();
                      }}
                      className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-white/[0.06] hover:bg-white/[0.13] border border-white/10 text-left text-xs font-bold transition"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Music className="w-3.5 h-3.5 text-white/60 shrink-0" />
                        <span className="truncate">{pl.name}</span>
                      </span>
                      <span className="flex items-center gap-1.5 text-[10px] text-white/60 shrink-0">
                        {pl.trackIds.length} songs
                        {alreadyIn && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const clean = newPlaylistName.trim();
                if (!clean) return;
                onCreatePlaylistAndAdd(clean, track);
                setNewPlaylistName('');
                onClose();
              }}
              className="flex gap-2 pt-1"
            >
              <input
                type="text"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder="Create new playlist..."
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-black/45 border border-white/20 text-xs text-white placeholder:text-white/40 outline-none focus:border-white/55"
              />
              <button
                type="submit"
                className="px-4 py-2.5 rounded-xl text-xs font-extrabold shrink-0"
                style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
              >
                Create &amp; Add
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
