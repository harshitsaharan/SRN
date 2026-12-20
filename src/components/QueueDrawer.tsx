import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  GripVertical,
  Infinity as InfinityIcon,
  ListMusic,
  Play,
  Radio,
  RefreshCw,
  Save,
  Shuffle,
  Sparkles,
  ThumbsDown,
  Trash2,
  X,
} from 'lucide-react';
import { Track } from '../types/music';
import { formatTime } from '../utils/lrcParser';

interface QueuePanelProps {
  tracksById: Record<string, Track>;
  queueIds: string[];
  currentIndex: number;
  flowActive: boolean;
  smartShuffleEnabled?: boolean;
  smartShuffleLoading?: boolean;
  autoplaySimilar?: boolean;
  onToggleAutoplaySimilar?: () => void;
  onRefreshSmartShuffle?: () => void;
  onPlayAtIndex: (idx: number) => void;
  onReorderQueue: (fromIdx: number, toIdx: number) => void;
  onRemoveAtIndex: (idx: number) => void;
  /** Never play this song again (also drops it from the queue). */
  onBanTrack?: (trackId: string) => void;
  onClearUpcoming: () => void;
  onShuffleUpcoming: () => void;
  onSaveQueue?: (name: string) => void;
  onDownloadUpcoming?: () => void;
  onClose?: () => void;
  isLight?: boolean;
}

export const QueuePanel: React.FC<QueuePanelProps> = ({
  tracksById,
  queueIds,
  currentIndex,
  flowActive,
  smartShuffleEnabled = false,
  smartShuffleLoading = false,
  autoplaySimilar = true,
  onToggleAutoplaySimilar,
  onRefreshSmartShuffle,
  onPlayAtIndex,
  onReorderQueue,
  onRemoveAtIndex,
  onBanTrack,
  onClearUpcoming,
  onShuffleUpcoming,
  onSaveQueue,
  onDownloadUpcoming,
  onClose,
  isLight = false,
}) => {
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [saveFormOpen, setSaveFormOpen] = useState(false);
  const [playlistName, setPlaylistName] = useState('My Queue');

  const currentTrack = currentIndex >= 0 ? tracksById[queueIds[currentIndex]] : undefined;
  const upcomingItems = queueIds
    .slice(currentIndex + 1)
    .map((id, relIdx) => ({
      id,
      absIdx: currentIndex + 1 + relIdx,
      track: tracksById[id],
    }))
    .filter((entry): entry is { id: string; absIdx: number; track: Track } => Boolean(entry.track));
  const upcomingCount = upcomingItems.length;

  return (
    <div className="flex flex-col h-full w-full min-w-0 overflow-hidden">
      <div className="flex flex-col gap-3 pb-3.5 border-b border-white/10">
       <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 min-w-0">
          <ListMusic className="w-[18px] h-[18px] text-[var(--ink-primary)] shrink-0" />
          <span className="text-[15px] font-extrabold tracking-tight">Up Next</span>
          {flowActive && (
            <span
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold tracking-wide"
              style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
            >
              <Radio className="w-2.5 h-2.5" />
              FLOW
            </span>
          )}
          {smartShuffleEnabled && (
            <span
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold tracking-wide bg-emerald-500/20 text-emerald-300 border border-emerald-500/35"
            >
              <Sparkles className="w-3 h-3" />
              {smartShuffleLoading ? 'MIXING...' : 'SMART SHUFFLE'}
            </span>
          )}
          {!flowActive && onToggleAutoplaySimilar && (
            <button
              onClick={onToggleAutoplaySimilar}
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border transition ${
                autoplaySimilar
                  ? isLight
                    ? 'bg-sky-500/15 text-sky-700 border-sky-500/35 hover:bg-sky-500/25'
                    : 'bg-sky-500/20 text-sky-300 border-sky-500/35 hover:bg-sky-500/30'
                  : isLight
                  ? 'bg-black/5 text-zinc-600 border-black/15 hover:bg-black/10'
                  : 'bg-white/5 text-white/50 border-white/15 hover:bg-white/10'
              }`}
              title={
                autoplaySimilar
                  ? 'Infinite Autoplay ON: auto-queues similar songs when queue ends'
                  : 'Infinite Autoplay OFF: tap to enable automatic similar tracks'
              }
            >
              <InfinityIcon className="w-3 h-3" />
              {autoplaySimilar ? 'Autoplay' : 'Auto Off'}
            </button>
          )}
        </div>
        {onClose && (
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-zinc-500/15 transition shrink-0"
            aria-label="Close queue"
          >
            <X className="w-4 h-4" />
          </button>
        )}
       </div>
        <div
          className={`flex items-center justify-between gap-1 rounded-2xl p-1 ${
            isLight ? 'bg-black/[0.05]' : 'bg-white/[0.08] border border-white/[0.06]'
          }`}
        >
          {onDownloadUpcoming && (
            <button
              onClick={onDownloadUpcoming}
              disabled={upcomingCount === 0}
              className="flex flex-1 items-center justify-center py-2 rounded-lg hover:bg-zinc-500/15 disabled:opacity-30 transition"
              title={`Download ${upcomingCount} upcoming tracks`}
              aria-label={`Download ${upcomingCount} upcoming tracks`}
            >
              <Download className="w-4 h-4" />
            </button>
          )}
          {onSaveQueue && (
            <button
              onClick={() => {
                setPlaylistName(`Queue ${new Date().toLocaleDateString()}`);
                setSaveFormOpen((open) => !open);
              }}
              disabled={queueIds.length === 0}
              className="flex flex-1 items-center justify-center py-2 rounded-lg hover:bg-zinc-500/15 disabled:opacity-30 transition"
              title="Save current and upcoming tracks as a playlist"
              aria-label="Save queue as playlist"
            >
              <Save className="w-4 h-4" />
            </button>
          )}
          {smartShuffleEnabled && onRefreshSmartShuffle && (
            <button
              onClick={onRefreshSmartShuffle}
              disabled={smartShuffleLoading}
              className="flex flex-1 items-center justify-center py-2 rounded-lg hover:bg-zinc-500/15 disabled:opacity-30 transition"
              title="Refresh Smart Shuffle picks for current song"
              aria-label="Refresh Smart Shuffle picks"
            >
              <RefreshCw className={`w-4 h-4 ${smartShuffleLoading ? 'animate-spin' : ''}`} />
            </button>
          )}
          <button
            onClick={onShuffleUpcoming}
            disabled={upcomingCount < 2}
            className="flex flex-1 items-center justify-center py-2 rounded-lg hover:bg-zinc-500/15 disabled:opacity-30 transition"
            title="Shuffle upcoming queue"
            aria-label="Shuffle upcoming queue"
          >
            <Shuffle className="w-4 h-4" />
          </button>
          <button
            onClick={onClearUpcoming}
            disabled={upcomingCount === 0}
            className="flex flex-1 items-center justify-center py-2 rounded-lg hover:bg-zinc-500/15 disabled:opacity-30 transition"
            title="Clear upcoming tracks"
            aria-label="Clear upcoming tracks"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden py-3 space-y-4">
        {saveFormOpen && onSaveQueue && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const cleanName = playlistName.trim();
              if (!cleanName) return;
              onSaveQueue(cleanName);
              setSaveFormOpen(false);
            }}
            className={`flex gap-2 rounded-xl border p-2 ${
              isLight ? 'border-black/10 bg-black/[0.03]' : 'border-white/10 bg-white/[0.04]'
            }`}
          >
            <input
              autoFocus
              value={playlistName}
              onChange={(event) => setPlaylistName(event.target.value)}
              maxLength={80}
              aria-label="New playlist name"
              className={`min-w-0 flex-1 bg-transparent px-2 text-xs outline-none ${
                isLight ? 'placeholder:text-zinc-500' : 'placeholder:text-white/40'
              }`}
              placeholder="Playlist name"
            />
            <button
              type="submit"
              disabled={!playlistName.trim()}
              className="rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
              style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setSaveFormOpen(false)}
              className="rounded-lg px-2 py-1.5 text-xs opacity-70 hover:opacity-100"
            >
              Cancel
            </button>
          </form>
        )}
        {currentTrack && (
          <div>
            <div className="text-[11px] uppercase tracking-wider opacity-65 font-bold mb-2 px-1">
              Now Playing
            </div>
            <div
              className={`flex items-center gap-3 p-2.5 rounded-2xl border shadow-lg ${
                isLight ? 'bg-black/5 border-black/10' : 'bg-white/[0.11] border-white/[0.16]'
              }`}
            >
              <img
                src={currentTrack.coverUrl}
                alt={currentTrack.title}
                className="w-12 h-12 rounded-xl object-cover shrink-0 shadow"
              />
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-bold truncate" style={{ color: 'var(--ink-primary)' }}>
                  {currentTrack.title}
                </div>
                <div className="text-[12px] opacity-75 truncate">{currentTrack.artist}</div>
              </div>
              <span className="text-[13px] font-mono opacity-65 shrink-0 pr-1">{formatTime(currentTrack.duration)}</span>
            </div>
          </div>
        )}

        <div>
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider opacity-65 font-bold mb-2 px-1">
            <span>Playing Next ({upcomingCount})</span>
            <span className="normal-case font-medium opacity-80">Drag or use arrows</span>
          </div>

          {upcomingCount === 0 ? (
            <div className="text-xs opacity-60 py-8 text-center">
              Queue is empty. Add tracks from Library or start Flow.
            </div>
          ) : (
            <div className="space-y-1.5">
              {upcomingItems.map(({ id, absIdx, track }) => {
                const isDragOver = dragOverIdx === absIdx && dragIdx !== absIdx;

                return (
                  <div
                    key={`${id}-${absIdx}`}
                    draggable
                    onDragStart={() => setDragIdx(absIdx)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverIdx(absIdx);
                    }}
                    onDrop={() => {
                      if (dragIdx !== null && dragIdx !== absIdx) {
                        onReorderQueue(dragIdx, absIdx);
                      }
                      setDragIdx(null);
                      setDragOverIdx(null);
                    }}
                    onDragEnd={() => {
                      setDragIdx(null);
                      setDragOverIdx(null);
                    }}
                    className={`group flex items-center gap-2.5 p-2 rounded-2xl border transition min-w-0 ${
                      isDragOver
                        ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)]/15'
                        : isLight
                        ? 'border-transparent hover:bg-black/5'
                        : 'border-transparent hover:bg-white/[0.07]'
                    }`}
                  >
                    <GripVertical className="hidden sm:block w-4 h-4 opacity-35 group-hover:opacity-80 cursor-grab shrink-0" />
                    <button
                      onClick={() => onPlayAtIndex(absIdx)}
                      className="relative w-11 h-11 rounded-xl overflow-hidden shrink-0 group/cover shadow"
                    >
                      <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-black/50 opacity-0 group-hover/cover:opacity-100 flex items-center justify-center transition">
                        <Play className="w-4 h-4 text-white fill-white" />
                      </div>
                    </button>
                    <div
                      className="min-w-0 flex-1 cursor-pointer"
                      onClick={() => onPlayAtIndex(absIdx)}
                      title={track.smartSeedTitle ? `Picked because of "${track.smartSeedTitle}"` : undefined}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[13.5px] font-bold truncate">{track.title}</span>
                        {track.isSmartPick && (
                          <Sparkles
                            className="w-3.5 h-3.5 text-emerald-300 shrink-0"
                            aria-label="Smart pick"
                          />
                        )}
                      </div>
                      <div className="text-[11.5px] opacity-65 truncate">
                        {track.artist}
                        {track.smartReason
                          ? ` • ${track.smartReason}`
                          : track.smartSeedTitle
                            ? ` • Like "${track.smartSeedTitle}"`
                            : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        onClick={() => onReorderQueue(absIdx, absIdx - 1)}
                        disabled={absIdx <= currentIndex + 1}
                        className="p-1.5 rounded-lg hover:bg-white/10 disabled:opacity-20 transition"
                        title="Move up"
                        aria-label="Move track up in queue"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onReorderQueue(absIdx, absIdx + 1)}
                        disabled={absIdx >= queueIds.length - 1}
                        className="p-1.5 rounded-lg hover:bg-white/10 disabled:opacity-20 transition"
                        title="Move down"
                        aria-label="Move track down in queue"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      {onBanTrack && (
                        <button
                          onClick={() => onBanTrack(track.id)}
                          className="p-1.5 rounded-lg hover:bg-rose-500/20 hover:text-rose-300 transition"
                          title="Don't play this song"
                          aria-label="Don't play this song"
                        >
                          <ThumbsDown className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        onClick={() => onRemoveAtIndex(absIdx)}
                        className="p-1.5 rounded-lg hover:bg-rose-500/20 hover:text-rose-300 transition"
                        title="Remove from queue"
                        aria-label="Remove track from queue"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
