import React, { useRef, useState } from 'react';
import {
  Check,
  CloudOff,
  Download,
  Edit3,
  Folder,
  FolderPlus,
  HardDrive,
  Heart,
  ListPlus,
  Music,
  Play,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { AppSettings, CustomFolder, Playlist, Track } from '../types/music';
import { formatTime } from '../utils/lrcParser';

interface LibraryViewProps {
  tracks: Track[];
  tracksById: Record<string, Track>;
  playlists: Playlist[];
  folders: CustomFolder[];
  favoriteIds: string[];
  currentTrackId: string | null;
  settings: AppSettings;
  isImporting: boolean;
  onImportFiles: (files: FileList | File[]) => void;
  onPlayTrackList: (trackIds: string[], startIndex: number) => void;
  onAddToQueue: (trackId: string) => void;
  onToggleLike: (trackId: string) => void;
  onToggleOfflineCache: (trackId: string) => void;
  onDeleteImportedTrack: (trackId: string) => void;
  onCreatePlaylist: (name: string) => void;
  onRenamePlaylist: (id: string, name: string) => void;
  onDeletePlaylist: (id: string) => void;
  onAddTrackToPlaylist: (playlistId: string, trackId: string) => void;
  onRemoveTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  onCreateFolder: (name: string) => void;
  onDeleteFolder: (id: string) => void;
  onAddTrackToFolder: (folderId: string, trackId: string) => void;
}

type LibSubTab = 'songs' | 'playlists' | 'folders' | 'favorites' | 'offline';

export const LibraryView: React.FC<LibraryViewProps> = React.memo(({
  tracks,
  tracksById,
  playlists,
  folders,
  favoriteIds,
  currentTrackId,
  settings,
  isImporting,
  onImportFiles,
  onPlayTrackList,
  onAddToQueue,
  onToggleLike,
  onToggleOfflineCache,
  onDeleteImportedTrack,
  onCreatePlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
  onAddTrackToPlaylist,
  onRemoveTrackFromPlaylist,
  onCreateFolder,
  onDeleteFolder,
  onAddTrackToFolder,
}) => {
  const [subTab, setSubTab] = useState<LibSubTab>('songs');
  const [isDragging, setIsDragging] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [newFolderName, setNewFolderName] = useState('');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [pickerTrackId, setPickerTrackId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const isLight = settings.theme === 'light';
  const muted = isLight ? 'text-zinc-500' : 'text-zinc-400';
  const cardBg = isLight
    ? 'bg-white/85 border-black/10'
    : settings.theme === 'oled'
    ? 'bg-zinc-950 border-white/10'
    : 'bg-white/[0.05] border-white/10';

  const favoriteTracks = tracks.filter((t) => favoriteIds.includes(t.id));
  const offlineTracks = tracks.filter((t) => t.cachedOffline);
  const totalOfflineMb = (
    offlineTracks.reduce((sum, t) => sum + t.fileSizeBytes, 0) /
    (1024 * 1024)
  ).toFixed(1);

  const activePlaylist =
    playlists.find((p) => p.id === selectedPlaylistId) ?? playlists[0] ?? null;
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
          No tracks in this collection yet.
        </div>
      );
    }

    return (
      <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
        <div className="divide-y divide-zinc-500/15">
          {list.map((track, idx) => {
            const isCurrent = track.id === currentTrackId;
            const isLiked = favoriteIds.includes(track.id);
            return (
              <div
                key={`${track.id}-${idx}`}
                className={`group flex items-center gap-3 px-4 py-2.5 transition ${
                  isCurrent
                    ? 'bg-[var(--ink-primary)]/12'
                    : isLight
                    ? 'hover:bg-black/[0.03]'
                    : 'hover:bg-white/[0.05]'
                }`}
              >
                <button
                  onClick={() => onPlayTrackList(ids, idx)}
                  className="relative w-11 h-11 rounded-xl overflow-hidden shrink-0 shadow"
                  aria-label={`Play ${track.title}`}
                >
                  <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" />
                  <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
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
                    {track.artist} • {track.album}
                    {track.folderName ? ` • 📁 ${track.folderName}` : ''}
                  </div>
                </div>

                <div className={`hidden md:flex items-center gap-2 text-[11px] font-mono ${muted}`}>
                  <span className="px-2 py-0.5 rounded-full bg-zinc-500/10">
                    {track.format.split(' ')[0]} {track.bitrateKbps}k
                  </span>
                  {track.lyrics.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[var(--ink-primary)]/15 text-[var(--ink-primary)]">
                      LRC
                    </span>
                  )}
                </div>

                <span className={`hidden sm:inline text-xs font-mono w-11 text-right ${muted}`}>
                  {formatTime(track.duration)}
                </span>

                {/* Actions */}
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => onToggleLike(track.id)}
                    className="p-1.5 rounded-lg hover:bg-zinc-500/15"
                    title="Favorite"
                    aria-label="Favorite track"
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
                    onClick={() => onToggleOfflineCache(track.id)}
                    className={`p-1.5 rounded-lg hover:bg-zinc-500/15 ${
                      track.cachedOffline ? 'text-emerald-400' : muted
                    }`}
                    title={
                      track.cachedOffline
                        ? 'Cached Offline (IndexedDB) — click to unmark'
                        : 'Mark Cached Offline'
                    }
                    aria-label="Toggle offline cache"
                  >
                    {track.cachedOffline ? (
                      <Download className="w-4 h-4" />
                    ) : (
                      <CloudOff className="w-4 h-4" />
                    )}
                  </button>
                  <button
                    onClick={() => setPickerTrackId(pickerTrackId === track.id ? null : track.id)}
                    className="p-1.5 rounded-lg hover:bg-zinc-500/15"
                    title="Add to Playlist or Folder"
                    aria-label="Add to Playlist"
                  >
                    <ListPlus className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => onAddToQueue(track.id)}
                    className="p-1.5 rounded-lg hover:bg-zinc-500/15"
                    title="Add to Up Next Queue"
                    aria-label="Add to Queue"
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
                    !track.isBuiltIn && (
                      <button
                        onClick={() => onDeleteImportedTrack(track.id)}
                        className="p-1.5 rounded-lg hover:bg-red-500/20 hover:text-red-400"
                        title="Delete imported track from IndexedDB"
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

  return (
    <div className="space-y-6">
      {/* Header + Local Audio & Folder Importer */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Library</h1>
          <p className={`text-sm ${muted}`}>
            Local audio files, .LRC lyrics, playlists &amp; offline IndexedDB cache
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={isImporting}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold shadow-md transition hover:opacity-90 disabled:opacity-50"
            style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
          >
            <Upload className="w-3.5 h-3.5" />
            {isImporting ? 'Importing...' : 'Import Audio / .LRC'}
          </button>
          <button
            onClick={() => folderInputRef.current?.click()}
            disabled={isImporting}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold border transition ${
              isLight ? 'border-black/15 hover:bg-black/5' : 'border-white/15 hover:bg-white/10'
            }`}
          >
            <FolderPlus className="w-3.5 h-3.5" />
            Load Folder
          </button>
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
        </div>
      </div>

      {/* Drag & Drop Audio Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`rounded-2xl border-2 border-dashed p-4 text-center text-xs transition ${
          isDragging
            ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)]/15'
            : isLight
            ? 'border-black/15 text-zinc-500'
            : 'border-white/15 text-zinc-400'
        }`}
      >
        Drag &amp; drop local <span className="font-mono">MP3, FLAC, WAV, OGG, M4A</span> audio files or matching{' '}
        <span className="font-mono">.LRC</span> lyric files here — stored persistently in IndexedDB.
      </div>

      {/* Sub-navigation Pills */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'songs', label: `All Songs (${tracks.length})`, icon: Music },
            { id: 'playlists', label: `Playlists (${playlists.length})`, icon: ListPlus },
            { id: 'folders', label: `Folders (${folders.length})`, icon: Folder },
            { id: 'favorites', label: `Favorites (${favoriteTracks.length})`, icon: Heart },
            { id: 'offline', label: `Offline Cache (${offlineTracks.length})`, icon: HardDrive },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setSubTab(tab.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold border transition"
              style={
                active
                  ? {
                      background: 'var(--ink-primary)',
                      color: 'var(--ink-on-primary)',
                      borderColor: 'var(--ink-primary)',
                    }
                  : { borderColor: isLight ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.14)' }
              }
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Add-to-Playlist / Folder Floating Bar */}
      {pickerTrackId && tracksById[pickerTrackId] && (
        <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
          <div className="flex items-center justify-between text-xs font-semibold">
            <span>
              Add &ldquo;{tracksById[pickerTrackId].title}&rdquo; to Playlist or Folder:
            </span>
            <button
              onClick={() => setPickerTrackId(null)}
              className="px-2 py-0.5 rounded-lg bg-zinc-500/15"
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
                    has ? 'border-emerald-500/40 text-emerald-400' : 'border-zinc-500/25 hover:bg-zinc-500/15'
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
                    has ? 'border-sky-500/40 text-sky-400' : 'border-zinc-500/25 hover:bg-zinc-500/15'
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

      {/* Sub-tab Content */}
      {subTab === 'songs' && renderTrackTable(tracks)}

      {subTab === 'favorites' && renderTrackTable(favoriteTracks)}

      {subTab === 'offline' && (
        <div className="space-y-4">
          <div className={`rounded-2xl border p-4 flex items-center justify-between ${cardBg}`}>
            <div>
              <div className="text-sm font-semibold">IndexedDB Offline Audio Vault</div>
              <div className={`text-xs ${muted}`}>
                {offlineTracks.length} tracks cached locally • {totalOfflineMb} MB allocated
              </div>
            </div>
            <HardDrive className="w-6 h-6 text-[var(--ink-primary)]" />
          </div>
          {renderTrackTable(offlineTracks)}
        </div>
      )}

      {subTab === 'playlists' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Playlist List + Creator */}
          <div className={`lg:col-span-4 rounded-2xl border p-4 space-y-4 ${cardBg}`}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newPlaylistName.trim()) return;
                onCreatePlaylist(newPlaylistName.trim());
                setNewPlaylistName('');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder="New playlist name..."
                className={`flex-1 px-3 py-2 rounded-xl border text-xs outline-none ${
                  isLight
                    ? 'bg-white border-black/15'
                    : 'bg-black/30 border-white/15 text-white'
                }`}
              />
              <button
                type="submit"
                className="px-3 py-2 rounded-xl text-xs font-semibold"
                style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
              >
                Create
              </button>
            </form>

            <div className="space-y-1.5">
              {playlists.map((pl) => {
                const selected = activePlaylist?.id === pl.id;
                return (
                  <div
                    key={pl.id}
                    className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border transition ${
                      selected
                        ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)]/12'
                        : 'border-transparent hover:bg-zinc-500/10'
                    }`}
                  >
                    {renamingId === pl.id ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (renameDraft.trim()) onRenamePlaylist(pl.id, renameDraft.trim());
                          setRenamingId(null);
                        }}
                        className="flex-1 flex gap-1"
                      >
                        <input
                          type="text"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          autoFocus
                          className="flex-1 px-2 py-1 rounded bg-black/30 border border-white/20 text-xs"
                        />
                        <button type="submit" className="px-2 py-1 text-xs text-emerald-400">
                          Save
                        </button>
                      </form>
                    ) : (
                      <button
                        onClick={() => setSelectedPlaylistId(pl.id)}
                        className="flex-1 text-left min-w-0"
                      >
                        <div className="text-xs font-semibold truncate">{pl.name}</div>
                        <div className={`text-[11px] ${muted}`}>{pl.trackIds.length} songs</div>
                      </button>
                    )}
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => {
                          setRenamingId(pl.id);
                          setRenameDraft(pl.name);
                        }}
                        className="p-1 rounded hover:bg-zinc-500/15"
                        title="Rename playlist"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onDeletePlaylist(pl.id)}
                        className="p-1 rounded hover:bg-red-500/20 hover:text-red-400"
                        title="Delete playlist"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Active Playlist Tracks */}
          <div className="lg:col-span-8 space-y-3">
            {activePlaylist ? (
              <>
                <div className={`rounded-2xl border p-4 flex items-center justify-between ${cardBg}`}>
                  <div>
                    <h3 className="text-lg font-bold">{activePlaylist.name}</h3>
                    <p className={`text-xs ${muted}`}>{activePlaylist.trackIds.length} tracks</p>
                  </div>
                  <button
                    disabled={activePlaylist.trackIds.length === 0}
                    onClick={() => onPlayTrackList(activePlaylist.trackIds, 0)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold disabled:opacity-40"
                    style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Play Playlist
                  </button>
                </div>
                {renderTrackTable(
                  activePlaylist.trackIds
                    .map((id) => tracksById[id])
                    .filter((t): t is Track => Boolean(t)),
                  activePlaylist.id
                )}
              </>
            ) : (
              <div className={`rounded-2xl border p-8 text-center text-sm ${cardBg} ${muted}`}>
                Create a playlist to organize your favorite tracks.
              </div>
            )}
          </div>
        </div>
      )}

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
                className={`flex-1 px-3 py-2 rounded-xl border text-xs outline-none ${
                  isLight
                    ? 'bg-white border-black/15'
                    : 'bg-black/30 border-white/15 text-white'
                }`}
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
                        : 'border-transparent hover:bg-zinc-500/10'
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
                  activeFolder.trackIds
                    .map((id) => tracksById[id])
                    .filter((t): t is Track => Boolean(t))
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
    </div>
  );
});
