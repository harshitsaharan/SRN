import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Disc3,
  Edit3,
  Folder,
  FolderPlus,
  Heart,
  ListPlus,
  Music,
  Play,
  Plus,
  Search,
  Shuffle,
  ThumbsUp,
  Trash2,
  Upload,
  User,
  UserCheck,
  UserPlus,
  X,
  Youtube,
} from 'lucide-react';
import { FollowedArtist, isArtistFollowed } from '../storage/followedArtists';
import { AppSettings, CustomFolder, Playlist, Track } from '../types/music';
import { formatTime } from '../utils/lrcParser';

interface LibraryViewProps {
  tracks: Track[];
  tracksById: Record<string, Track>;
  playlists: Playlist[];
  folders: CustomFolder[];
  favoriteIds: string[];
  followedArtists?: FollowedArtist[];
  currentTrackId: string | null;
  settings: AppSettings;
  isImporting: boolean;
  onImportFiles: (files: FileList | File[]) => void;
  onPlayTrackList: (trackIds: string[], startIndex: number, shuffleAll?: boolean) => void;
  onAddToQueue: (trackId: string) => void;
  onToggleLike: (trackId: string) => void;
  onToggleFollowArtist?: (artist: { id?: string; name: string; imageUrl?: string; token?: string }) => void;
  onPlayFollowedArtist?: (artistName: string) => void;
  onDeleteImportedTrack: (trackId: string) => void;
  onCreatePlaylist: (name: string) => void;
  onRenamePlaylist: (id: string, name: string) => void;
  onDeletePlaylist: (id: string) => void;
  onAddTrackToPlaylist: (playlistId: string, trackId: string) => void;
  onRemoveTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  onCreateFolder: (name: string) => void;
  onDeleteFolder: (id: string) => void;
  onAddTrackToFolder: (folderId: string, trackId: string) => void;
  onOpenSpotifyConnect?: () => void;
  spotifyUserName?: string | null;
  onOpenYtMusicConnect?: () => void;
  ytMusicUserName?: string | null;
}

type LibSubTab = 'playlists' | 'songs' | 'artists' | 'albums' | 'folders';

export const LibraryView: React.FC<LibraryViewProps> = React.memo(({
  tracks,
  tracksById,
  playlists,
  folders,
  favoriteIds,
  followedArtists = [],
  currentTrackId,
  settings,
  isImporting,
  onImportFiles,
  onPlayTrackList,
  onAddToQueue,
  onToggleLike,
  onToggleFollowArtist,
  onPlayFollowedArtist,
  onDeleteImportedTrack,
  onCreatePlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
  onAddTrackToPlaylist,
  onRemoveTrackFromPlaylist,
  onCreateFolder,
  onDeleteFolder,
  onAddTrackToFolder,
  onOpenSpotifyConnect,
  spotifyUserName,
  onOpenYtMusicConnect,
  ytMusicUserName,
}) => {
  const [subTab, setSubTab] = useState<LibSubTab>('playlists');
  const [libQuery, setLibQuery] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [newFolderName, setNewFolderName] = useState('');

  // Drill-down detail views inside Library (Playlists grid -> Selected Playlist or Liked Music)
  const [openPlaylistId, setOpenPlaylistId] = useState<string | null>(null);
  const [openLikedMusic, setOpenLikedMusic] = useState(false);
  const [openGroup, setOpenGroup] = useState<{ title: string; subtitle: string; tracks: Track[] } | null>(null);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [pickerTrackId, setPickerTrackId] = useState<string | null>(null);
  const [addingSongsToPlId, setAddingSongsToPlId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const isLight = settings.theme === 'light';
  const muted = isLight ? 'text-zinc-500' : 'text-zinc-400';
  const cardBg = isLight
    ? 'bg-white/90 border-black/10'
    : settings.theme === 'oled'
    ? 'bg-white/[0.04] border-white/10'
    : 'bg-white/[0.05] border-white/10';

  const qLower = libQuery.trim().toLowerCase();

  const favoriteTracks = useMemo(
    () => favoriteIds.map((id) => tracksById[id]).filter((t): t is Track => Boolean(t)),
    [favoriteIds, tracksById]
  );

  // Pool of all tracks known to Library (on-device + playlist tracks + favorites)
  const knownLibraryTracks = useMemo(() => {
    const map = new Map<string, Track>();
    for (const t of tracks) map.set(t.id, t);
    for (const t of favoriteTracks) map.set(t.id, t);
    for (const pl of playlists) {
      for (const id of pl.trackIds) {
        const t = tracksById[id];
        if (t) map.set(t.id, t);
      }
    }
    return Array.from(map.values());
  }, [tracks, favoriteTracks, playlists, tracksById]);

  const filteredOnDevice = useMemo(() => {
    if (!qLower) return tracks;
    return tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(qLower) ||
        t.artist.toLowerCase().includes(qLower) ||
        t.album.toLowerCase().includes(qLower)
    );
  }, [tracks, qLower]);

  const filteredPlaylists = useMemo(() => {
    if (!qLower) return playlists;
    return playlists.filter((p) => p.name.toLowerCase().includes(qLower));
  }, [playlists, qLower]);

  const artistGroups = useMemo(() => {
    const map = new Map<string, { name: string; coverUrl: string; tracks: Track[] }>();
    for (const t of knownLibraryTracks) {
      const name = t.artist || 'Unknown Artist';
      if (qLower && !name.toLowerCase().includes(qLower)) continue;
      const ex = map.get(name);
      if (ex) {
        ex.tracks.push(t);
      } else {
        map.set(name, { name, coverUrl: t.coverUrl, tracks: [t] });
      }
    }
    return Array.from(map.values());
  }, [knownLibraryTracks, qLower]);

  const albumGroups = useMemo(() => {
    const map = new Map<string, { album: string; artist: string; coverUrl: string; tracks: Track[] }>();
    for (const t of knownLibraryTracks) {
      const album = t.album || 'Single';
      if (
        qLower &&
        !album.toLowerCase().includes(qLower) &&
        !t.artist.toLowerCase().includes(qLower)
      ) {
        continue;
      }
      const key = `${album}::${t.artist}`;
      const ex = map.get(key);
      if (ex) {
        ex.tracks.push(t);
      } else {
        map.set(key, { album, artist: t.artist, coverUrl: t.coverUrl, tracks: [t] });
      }
    }
    return Array.from(map.values());
  }, [knownLibraryTracks, qLower]);

  const activeOpenedPlaylist = playlists.find((p) => p.id === openPlaylistId) ?? null;
  const activeFolder = folders.find((f) => f.id === selectedFolderId) ?? folders[0] ?? null;

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onImportFiles(e.dataTransfer.files);
    }
  };

  const renderTrackTable = (list: Track[], playlistIdToRemoveFrom?: string) => {
    const ids = list.map((t) => t.id);
    if (list.length === 0) {
      return (
        <div className={`rounded-2xl border p-8 text-center text-sm ${cardBg} ${muted}`}>
          No songs here yet. Search tracks or import audio files to populate this collection.
        </div>
      );
    }

    return (
      <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
        <div className="divide-y divide-white/[0.07]">
          {list.map((track, idx) => {
            const isCurrent = track.id === currentTrackId;
            const isLiked = favoriteIds.includes(track.id);
            return (
              <div
                key={`${track.id}-${idx}`}
                className={`group flex items-center gap-3 px-3.5 py-2.5 transition ${
                  isCurrent
                    ? 'bg-[var(--ink-primary)]/12'
                    : isLight
                    ? 'hover:bg-black/[0.03]'
                    : 'hover:bg-white/[0.05]'
                }`}
              >
                <button
                  onClick={() => onPlayTrackList(ids, idx)}
                  className="relative w-11 h-11 rounded-lg overflow-hidden shrink-0 shadow"
                  aria-label={`Play ${track.title}`}
                >
                  <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" />
                  <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                    <Play className="w-4 h-4 text-white fill-white" />
                  </div>
                </button>

                <div className="min-w-0 flex-1">
                  <button
                    onClick={() => onPlayTrackList(ids, idx)}
                    className="text-sm font-semibold truncate block w-full text-left"
                    style={isCurrent ? { color: 'var(--ink-primary)' } : undefined}
                  >
                    {track.title}
                  </button>
                  <div className={`text-xs truncate ${muted}`}>
                    {track.artist} • {formatTime(track.duration)}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => onToggleLike(track.id)}
                    className="p-1.5 rounded-lg hover:bg-white/10"
                    title="Favorite"
                  >
                    <Heart
                      className="w-4 h-4"
                      style={
                        isLiked
                          ? { fill: 'var(--ink-primary)', color: 'var(--ink-primary)' }
                          : undefined
                      }
                    />
                  </button>
                  <button
                    onClick={() => setPickerTrackId(pickerTrackId === track.id ? null : track.id)}
                    className="p-1.5 rounded-lg hover:bg-white/10"
                    title="Add to Playlist or Folder"
                  >
                    <ListPlus className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => onAddToQueue(track.id)}
                    className="p-1.5 rounded-lg hover:bg-white/10"
                    title="Add to Up Next Queue"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                  {playlistIdToRemoveFrom ? (
                    <button
                      onClick={() => onRemoveTrackFromPlaylist(playlistIdToRemoveFrom, track.id)}
                      className="p-1.5 rounded-lg hover:bg-red-500/20 hover:text-red-400"
                      title="Remove from playlist"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  ) : (
                    track.cachedOffline && (
                      <button
                        onClick={() => onDeleteImportedTrack(track.id)}
                        className="p-1.5 rounded-lg hover:bg-red-500/20 hover:text-red-400"
                        title="Delete imported file"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // Sub-view: Inside Liked Music
  if (openLikedMusic) {
    const likedIds = favoriteTracks.map((t) => t.id);
    return (
      <div className="space-y-4 srn-fade-in">
        <button
          onClick={() => setOpenLikedMusic(false)}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-semibold bg-white/[0.08] border border-white/12 hover:bg-white/15 transition"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Library
        </button>

        <div className="rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4 bg-gradient-to-br from-indigo-600/35 via-purple-600/25 to-black border border-white/15">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-indigo-400 via-purple-500 to-fuchsia-500 flex items-center justify-center shadow-lg">
              <ThumbsUp className="w-8 h-8 text-white fill-white" />
            </div>
            <div>
              <h2 className="text-xl font-black">Liked Music</h2>
              <p className={`text-xs ${muted}`}>Auto playlist • {favoriteTracks.length} songs</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              disabled={likedIds.length === 0}
              onClick={() => onPlayTrackList(likedIds, 0, true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold bg-white/10 hover:bg-white/20 disabled:opacity-40"
            >
              <Shuffle className="w-3.5 h-3.5" />
              Shuffle
            </button>
            <button
              disabled={likedIds.length === 0}
              onClick={() => onPlayTrackList(likedIds, 0, false)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-bold disabled:opacity-40"
              style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Play
            </button>
          </div>
        </div>

        {renderTrackTable(favoriteTracks)}
      </div>
    );
  }

  // Sub-view: Inside Specific User Playlist
  if (activeOpenedPlaylist) {
    const resolvedTracks = activeOpenedPlaylist.trackIds
      .map((id) => tracksById[id])
      .filter((t): t is Track => Boolean(t));
    const resolvedIds = resolvedTracks.map((t) => t.id);

    return (
      <div className="space-y-4 srn-fade-in">
        <button
          onClick={() => setOpenPlaylistId(null)}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-semibold bg-white/[0.08] border border-white/12 hover:bg-white/15 transition"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Playlists
        </button>

        <div className={`rounded-3xl border p-5 flex flex-wrap items-center justify-between gap-4 ${cardBg}`}>
          <div className="min-w-0 flex-1">
            {renamingId === activeOpenedPlaylist.id ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (renameDraft.trim()) onRenamePlaylist(activeOpenedPlaylist.id, renameDraft.trim());
                  setRenamingId(null);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  autoFocus
                  className="px-3 py-1.5 rounded-xl bg-black/40 border border-white/25 text-sm font-bold outline-none"
                />
                <button type="submit" className="px-3 py-1.5 rounded-xl bg-white text-black text-xs font-bold">
                  Save
                </button>
              </form>
            ) : (
              <>
                <h2 className="text-xl font-black truncate">{activeOpenedPlaylist.name}</h2>
                <p className={`text-xs ${muted}`}>{resolvedTracks.length} songs • Saved on SRN</p>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() =>
                setAddingSongsToPlId((cur) =>
                  cur === activeOpenedPlaylist.id ? null : activeOpenedPlaylist.id
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-bold bg-white/15 hover:bg-white/25 transition"
              title="Add songs to this playlist"
            >
              <ListPlus className="w-3.5 h-3.5" />
              Add Songs
            </button>
            <button
              onClick={() => {
                setRenamingId(activeOpenedPlaylist.id);
                setRenameDraft(activeOpenedPlaylist.name);
              }}
              className="p-2 rounded-full bg-white/10 hover:bg-white/20"
              title="Rename playlist"
            >
              <Edit3 className="w-4 h-4" />
            </button>
            <button
              onClick={() => {
                onDeletePlaylist(activeOpenedPlaylist.id);
                setOpenPlaylistId(null);
              }}
              className="p-2 rounded-full bg-white/10 hover:bg-rose-500/25 hover:text-rose-300"
              title="Delete playlist"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <button
              disabled={resolvedIds.length === 0}
              onClick={() => onPlayTrackList(resolvedIds, 0, true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold bg-white/10 hover:bg-white/20 disabled:opacity-40"
            >
              <Shuffle className="w-3.5 h-3.5" />
              Shuffle
            </button>
            <button
              disabled={resolvedIds.length === 0}
              onClick={() => onPlayTrackList(resolvedIds, 0, false)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-bold disabled:opacity-40"
              style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Play
            </button>
          </div>
        </div>

        {addingSongsToPlId === activeOpenedPlaylist.id && (
          <div className={`rounded-2xl border p-4 space-y-2.5 ${cardBg}`}>
            <div className="flex items-center justify-between text-xs font-bold">
              <span>Tap any song below to add to &ldquo;{activeOpenedPlaylist.name}&rdquo;:</span>
              <button
                onClick={() => setAddingSongsToPlId(null)}
                className="px-2.5 py-1 rounded-full bg-white/10 text-[11px]"
              >
                Done
              </button>
            </div>
            <div className="max-h-56 overflow-y-auto divide-y divide-white/[0.06]">
              {knownLibraryTracks.filter((t) => !activeOpenedPlaylist.trackIds.includes(t.id)).length === 0 ? (
                <div className={`py-4 text-center text-xs ${muted}`}>
                  All library songs are already in this playlist. Search online songs and tap &vellip; &rarr; Add to Playlist to add new ones!
                </div>
              ) : (
                knownLibraryTracks
                  .filter((t) => !activeOpenedPlaylist.trackIds.includes(t.id))
                  .slice(0, 40)
                  .map((t) => (
                    <button
                      key={t.id}
                      onClick={() => onAddTrackToPlaylist(activeOpenedPlaylist.id, t.id)}
                      className="w-full flex items-center justify-between gap-3 py-2 px-1 text-left hover:bg-white/[0.05] rounded-lg transition"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img src={t.coverUrl} alt={t.title} className="w-9 h-9 rounded-lg object-cover shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate">{t.title}</div>
                          <div className={`text-[11px] truncate ${muted}`}>{t.artist}</div>
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 text-[10px] font-bold shrink-0">
                        <Plus className="w-3 h-3" /> Add
                      </span>
                    </button>
                  ))
              )}
            </div>
          </div>
        )}

        {renderTrackTable(resolvedTracks, activeOpenedPlaylist.id)}
      </div>
    );
  }

  // Sub-view: Artist / Album drill-down
  if (openGroup) {
    const ids = openGroup.tracks.map((t) => t.id);
    return (
      <div className="space-y-4 srn-fade-in">
        <button
          onClick={() => setOpenGroup(null)}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-semibold bg-white/[0.08] border border-white/12 hover:bg-white/15 transition"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Library
        </button>

        <div className={`rounded-3xl border p-5 flex items-center justify-between gap-4 ${cardBg}`}>
          <div>
            <h2 className="text-xl font-black truncate">{openGroup.title}</h2>
            <p className={`text-xs ${muted}`}>{openGroup.subtitle}</p>
          </div>
          <button
            disabled={ids.length === 0}
            onClick={() => onPlayTrackList(ids, 0, false)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-bold"
            style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Play All
          </button>
        </div>

        {renderTrackTable(openGroup.tracks)}
      </div>
    );
  }

  return (
    <div className="space-y-4 srn-fade-in">
      {/* Hidden File & Folder Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".mp3,.flac,.wav,.ogg,.m4a,.aac,.opus,.lrc,audio/*"
        onChange={(e) => {
          if (e.target.files) onImportFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        onChange={(e) => {
          if (e.target.files) onImportFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Video-Accurate Filter Pills Strip + Top Right Circular "+" Action */}
      <div className="flex items-center gap-2">
        <div className="flex-1 flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          {(
            [
              { id: 'playlists', label: 'Playlists' },
              { id: 'songs', label: 'On Device' },
              { id: 'artists', label: 'Artists' },
              { id: 'albums', label: 'Albums' },
              { id: 'folders', label: 'Folders' },
            ] as { id: LibSubTab; label: string }[]
          ).map((tab) => {
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setSubTab(tab.id)}
                className={`shrink-0 px-4 py-2 rounded-full text-xs font-bold border transition active:scale-95 ${
                  active
                    ? 'bg-white text-black border-white shadow'
                    : isLight
                    ? 'bg-zinc-100 border-black/10 text-zinc-700 hover:bg-zinc-200'
                    : 'bg-white/[0.08] border-white/10 text-white/85 hover:bg-white/[0.14]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <button
          onClick={() => setShowCreateModal(true)}
          className="w-9 h-9 rounded-full liquid-glass-pill flex items-center justify-center text-white shrink-0 active:scale-90 transition"
          title="New Playlist or Import Audio"
          aria-label="New Playlist or Import Audio"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {/* Video-Accurate Rounded-Full "Search this" Input Bar */}
      <div className="relative">
        <Search className={`w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 ${muted}`} />
        <input
          type="text"
          value={libQuery}
          onChange={(e) => setLibQuery(e.target.value)}
          placeholder="Search this"
          className={`w-full pl-11 pr-9 py-2.5 rounded-full border text-sm font-medium outline-none transition ${
            isLight
              ? 'bg-zinc-100 border-black/10 text-zinc-900 placeholder:text-zinc-500'
              : 'bg-white/[0.08] border-white/10 text-white placeholder:text-white/45 focus:border-white/30'
          }`}
        />
        {libQuery && (
          <button
            onClick={() => setLibQuery('')}
            className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-white/10"
            aria-label="Clear filter"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Add-to-Playlist / Folder Floating Picker Bar */}
      {pickerTrackId && tracksById[pickerTrackId] && (
        <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
          <div className="flex items-center justify-between text-xs font-semibold">
            <span>
              Add &ldquo;{tracksById[pickerTrackId].title}&rdquo; to Playlist or Folder:
            </span>
            <button
              onClick={() => setPickerTrackId(null)}
              className="px-2.5 py-1 rounded-full bg-white/10 text-[11px]"
            >
              Done
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {playlists.map((pl) => {
              const has = pl.trackIds.includes(pickerTrackId);
              return (
                <button
                  key={pl.id}
                  onClick={() => {
                    if (!has) onAddTrackToPlaylist(pl.id, pickerTrackId);
                  }}
                  className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs border ${
                    has ? 'border-emerald-500/40 text-emerald-400' : 'border-white/15 hover:bg-white/10'
                  }`}
                >
                  {has ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                  {pl.name}
                </button>
              );
            })}
            {folders.map((fl) => {
              const has = fl.trackIds.includes(pickerTrackId);
              return (
                <button
                  key={fl.id}
                  onClick={() => {
                    if (!has) onAddTrackToFolder(fl.id, pickerTrackId);
                  }}
                  className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs border ${
                    has ? 'border-sky-500/40 text-sky-400' : 'border-white/15 hover:bg-white/10'
                  }`}
                >
                  <Folder className="w-3 h-3" />
                  {fl.name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 1: PLAYLISTS (2-Column Square Grid Matching Reference Video 00:16) */}
      {subTab === 'playlists' && (
        <section className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold tracking-tight">Playlists</h2>
            <div className="flex flex-wrap items-center gap-2">
              {onOpenSpotifyConnect && (
                <button
                  onClick={onOpenSpotifyConnect}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold bg-[#1DB954]/15 hover:bg-[#1DB954]/25 border border-[#1DB954]/35 text-[#1DB954] transition"
                >
                  <Disc3 className="w-3.5 h-3.5" />
                  <span>{spotifyUserName ? `Spotify: ${spotifyUserName}` : 'Connect Spotify'}</span>
                </button>
              )}
              {onOpenYtMusicConnect && (
                <button
                  onClick={onOpenYtMusicConnect}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-400 transition"
                >
                  <Youtube className="w-3.5 h-3.5" />
                  <span>{ytMusicUserName ? `YT Music: ${ytMusicUserName}` : 'Connect YT Music'}</span>
                </button>
              )}
              <span className={`text-xs font-semibold ${muted}`}>
                {filteredPlaylists.length + 1} lists
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
            {/* Tile 1: New Playlist ("+" Dark Glass Card) */}
            <button
              onClick={() => setShowCreateModal(true)}
              className="text-left group srn-card-interactive"
            >
              <div
                className={`aspect-square rounded-2xl border flex items-center justify-center shadow-lg transition ${
                  isLight
                    ? 'bg-zinc-100 border-black/10 group-hover:bg-zinc-200'
                    : 'bg-white/[0.08] border-white/10 group-hover:bg-white/[0.13]'
                }`}
              >
                <Plus className="w-11 h-11 opacity-85" />
              </div>
              <div className="mt-2 text-sm font-bold truncate">New playlist</div>
              <div className={`text-xs truncate ${muted}`}>Saved on SRN</div>
            </button>

            {/* Tile 2: Liked Music (Purple-Violet Gradient Auto Playlist Card) */}
            <button
              onClick={() => setOpenLikedMusic(true)}
              className="text-left group srn-card-interactive"
            >
              <div className="aspect-square rounded-2xl bg-gradient-to-br from-indigo-400 via-purple-500 to-fuchsia-500 flex items-center justify-center shadow-lg">
                <ThumbsUp className="w-16 h-16 text-white fill-white drop-shadow-lg group-hover:scale-110 transition-transform" />
              </div>
              <div className="mt-2 text-sm font-bold truncate">Liked Music</div>
              <div className={`text-xs truncate ${muted}`}>
                Auto playlist • {favoriteTracks.length} songs
              </div>
            </button>

            {/* User Created Playlists with 2x2 Cover Collage */}
            {filteredPlaylists.map((pl) => {
              const thumbs = pl.trackIds
                .map((id) => tracksById[id]?.coverUrl)
                .filter((u): u is string => Boolean(u))
                .slice(0, 4);

              return (
                <button
                  key={pl.id}
                  onClick={() => setOpenPlaylistId(pl.id)}
                  className="text-left group srn-card-interactive"
                >
                  <div className="aspect-square rounded-2xl overflow-hidden bg-white/[0.06] border border-white/10 shadow-lg">
                    {thumbs.length >= 4 ? (
                      <div className="grid grid-cols-2 grid-rows-2 w-full h-full">
                        {thumbs.map((url, idx) => (
                          <img key={idx} src={url} alt="" className="w-full h-full object-cover" />
                        ))}
                      </div>
                    ) : thumbs[0] ? (
                      <img src={thumbs[0]} alt={pl.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-zinc-800 to-zinc-950">
                        <Music className="w-12 h-12 text-white/40" />
                      </div>
                    )}
                  </div>
                  <div className="mt-2 text-sm font-bold truncate">{pl.name}</div>
                  <div className={`text-xs truncate ${muted}`}>{pl.trackIds.length} tracks</div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB 2: ON DEVICE (Imported Audio Files + Upload Toolbar) */}
      {subTab === 'songs' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={isImporting}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold shadow-md transition hover:opacity-90 disabled:opacity-50"
              style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
            >
              <Upload className="w-3.5 h-3.5" />
              {isImporting ? 'Importing...' : 'Import Audio / .LRC'}
            </button>
            <button
              onClick={() => folderInputRef.current?.click()}
              disabled={isImporting}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] transition"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              Load Folder
            </button>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`rounded-2xl border-2 border-dashed p-3.5 text-center text-xs transition ${
              isDragging
                ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)]/15'
                : 'border-white/15 text-zinc-400'
            }`}
          >
            Drag &amp; drop local <span className="font-mono">MP3, FLAC, WAV, OGG, M4A</span> audio or{' '}
            <span className="font-mono">.LRC</span> lyrics here.
          </div>

          {renderTrackTable(filteredOnDevice)}
        </section>
      )}

      {/* TAB 3: ARTISTS (Followed Artists with PFPs + Saved Library Artists) */}
      {subTab === 'artists' && (
        <section className="space-y-6">
          {followedArtists.length > 0 && (
            <div className="space-y-3">
              <div className="text-xs font-extrabold uppercase tracking-wider text-white/55">
                Following ({followedArtists.length})
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
                {followedArtists.map((fa) => (
                  <div
                    key={fa.id}
                    className={`rounded-2xl border p-3 text-center space-y-2.5 ${cardBg}`}
                  >
                    <button
                      onClick={() => onPlayFollowedArtist?.(fa.name)}
                      className="block w-full group srn-card-interactive"
                    >
                      <div className="w-24 h-24 rounded-full overflow-hidden bg-white/[0.06] border border-white/15 mx-auto shadow-lg">
                        {fa.imageUrl ? (
                          <img src={fa.imageUrl} alt={fa.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <User className="w-9 h-9 opacity-45" />
                          </div>
                        )}
                      </div>
                      <div className="mt-2 text-xs font-bold truncate">{fa.name}</div>
                    </button>
                    {onToggleFollowArtist && (
                      <button
                        onClick={() => onToggleFollowArtist(fa)}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white text-black text-[10px] font-extrabold hover:opacity-90 transition"
                      >
                        <UserCheck className="w-3 h-3" />
                        <span>Following</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
            {artistGroups.length === 0 && followedArtists.length === 0 ? (
              <div className={`col-span-full rounded-2xl border p-8 text-center text-sm ${cardBg} ${muted}`}>
                Follow any artist or like songs to browse Artists here.
              </div>
            ) : (
              artistGroups.map((ar) => {
                const followed = isArtistFollowed(followedArtists, ar.name);
                return (
                  <div key={ar.name} className="text-center space-y-2">
                    <button
                      onClick={() =>
                        setOpenGroup({
                          title: ar.name,
                          subtitle: `${ar.tracks.length} songs`,
                          tracks: ar.tracks,
                        })
                      }
                      className="block w-full group srn-card-interactive"
                    >
                      <div className="aspect-square rounded-full overflow-hidden bg-white/[0.06] border border-white/12 mx-auto shadow-lg">
                        {ar.coverUrl ? (
                          <img src={ar.coverUrl} alt={ar.name} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <User className="w-10 h-10 opacity-45" />
                          </div>
                        )}
                      </div>
                      <div className="mt-2 text-xs font-bold truncate">{ar.name}</div>
                      <div className={`text-[11px] truncate ${muted}`}>{ar.tracks.length} songs</div>
                    </button>
                    {onToggleFollowArtist && (
                      <button
                        onClick={() => onToggleFollowArtist({ name: ar.name, imageUrl: ar.coverUrl })}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold transition ${
                          followed
                            ? 'bg-white text-black'
                            : 'bg-white/10 hover:bg-white/20 border border-white/15'
                        }`}
                      >
                        {followed ? <UserCheck className="w-3 h-3" /> : <UserPlus className="w-3 h-3" />}
                        <span>{followed ? 'Following' : 'Follow'}</span>
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* TAB 4: ALBUMS */}
      {subTab === 'albums' && (
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
          {albumGroups.length === 0 ? (
            <div className={`col-span-full rounded-2xl border p-8 text-center text-sm ${cardBg} ${muted}`}>
              No saved albums yet.
            </div>
          ) : (
            albumGroups.map((al) => (
              <button
                key={`${al.album}::${al.artist}`}
                onClick={() =>
                  setOpenGroup({
                    title: al.album,
                    subtitle: `${al.artist} • ${al.tracks.length} songs`,
                    tracks: al.tracks,
                  })
                }
                className="text-left group srn-card-interactive"
              >
                <div className="aspect-square rounded-2xl overflow-hidden bg-white/[0.06] border border-white/10 shadow-lg">
                  {al.coverUrl ? (
                    <img src={al.coverUrl} alt={al.album} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Disc3 className="w-10 h-10 opacity-45" />
                    </div>
                  )}
                </div>
                <div className="mt-2 text-sm font-bold truncate">{al.album}</div>
                <div className={`text-xs truncate ${muted}`}>{al.artist}</div>
              </button>
            ))
          )}
        </section>
      )}

      {/* TAB 5: FOLDERS */}
      {subTab === 'folders' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-4 rounded-2xl border p-4 space-y-4 ${cardBg}`}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newFolderName.trim()) return;
                onCreateFolder(newFolderName.trim());
                setNewFolderName('');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="New custom folder..."
                className="flex-1 px-3 py-2 rounded-xl border border-white/15 bg-black/35 text-xs text-white outline-none"
              />
              <button
                type="submit"
                className="px-3 py-2 rounded-xl text-xs font-semibold"
                style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
              >
                Add
              </button>
            </form>

            {folders.length === 0 ? (
              <p className={`text-xs ${muted}`}>
                Load a local folder or create a custom folder above.
              </p>
            ) : (
              <div className="space-y-1.5">
                {folders.map((fl) => (
                  <div
                    key={fl.id}
                    className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border transition ${
                      activeFolder?.id === fl.id
                        ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)]/12'
                        : 'border-transparent hover:bg-white/[0.06]'
                    }`}
                  >
                    <button
                      onClick={() => setSelectedFolderId(fl.id)}
                      className="flex-1 text-left min-w-0 flex items-center gap-2"
                    >
                      <Folder className="w-4 h-4 text-[var(--ink-primary)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{fl.name}</div>
                        <div className={`text-[11px] ${muted}`}>{fl.trackIds.length} files</div>
                      </div>
                    </button>
                    <button
                      onClick={() => onDeleteFolder(fl.id)}
                      className="p-1 rounded hover:bg-red-500/20 hover:text-red-400"
                      title="Delete folder"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-8 space-y-3">
            {activeFolder ? (
              <>
                <div className={`rounded-2xl border p-4 flex items-center justify-between ${cardBg}`}>
                  <div>
                    <h3 className="text-lg font-bold flex items-center gap-2">
                      <Folder className="w-5 h-5 text-[var(--ink-primary)]" />
                      {activeFolder.name}
                    </h3>
                    <p className={`text-xs ${muted}`}>{activeFolder.trackIds.length} tracks</p>
                  </div>
                  <button
                    disabled={activeFolder.trackIds.length === 0}
                    onClick={() => onPlayTrackList(activeFolder.trackIds, 0)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold disabled:opacity-40"
                    style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Play Folder
                  </button>
                </div>
                {renderTrackTable(
                  activeFolder.trackIds.map((id) => tracksById[id]).filter((t): t is Track => Boolean(t))
                )}
              </>
            ) : (
              <div className={`rounded-2xl border p-8 text-center text-sm ${cardBg} ${muted}`}>
                Select or create a custom folder to view its tracks.
              </div>
            )}
          </div>
        </div>
      )}

      {/* "+" Quick Create Playlist / Import Audio Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          onClick={() => setShowCreateModal(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl liquid-glass-sheet p-5 space-y-4 text-white srn-modal-scale"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black">New Playlist or Import</h3>
              <button
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-full bg-white/10 hover:bg-white/20"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newPlaylistName.trim()) return;
                onCreatePlaylist(newPlaylistName.trim());
                setNewPlaylistName('');
                setShowCreateModal(false);
              }}
              className="space-y-2.5"
            >
              <input
                type="text"
                autoFocus
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder="Playlist name (e.g. Late Night Vibes)..."
                className="w-full px-4 py-2.5 rounded-2xl bg-black/45 border border-white/20 text-sm text-white outline-none focus:border-white/55"
              />
              <button
                type="submit"
                className="w-full py-2.5 rounded-full text-xs font-extrabold shadow"
                style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
              >
                Create Playlist
              </button>
            </form>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10">
              <button
                onClick={() => {
                  setShowCreateModal(false);
                  fileInputRef.current?.click();
                }}
                className="py-2.5 px-3 rounded-2xl bg-white/[0.08] hover:bg-white/[0.15] text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                Import Audio
              </button>
              <button
                onClick={() => {
                  setShowCreateModal(false);
                  folderInputRef.current?.click();
                }}
                className="py-2.5 px-3 rounded-2xl bg-white/[0.08] hover:bg-white/[0.15] text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                Load Folder
              </button>
            </div>

            {onOpenSpotifyConnect && (
              <button
                onClick={() => {
                  setShowCreateModal(false);
                  onOpenSpotifyConnect();
                }}
                className="w-full py-2.5 px-3 rounded-2xl bg-[#1DB954]/15 hover:bg-[#1DB954]/25 border border-[#1DB954]/35 text-[#1DB954] text-xs font-extrabold flex items-center justify-center gap-2 transition"
              >
                <Disc3 className="w-4 h-4" />
                <span>{spotifyUserName ? `Sync Spotify (${spotifyUserName})` : 'Connect Spotify & Import Playlists'}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
});
