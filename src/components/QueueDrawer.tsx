import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  GripVertical,
  Menu,
  Infinity as InfinityIcon,
  ListMusic,
  Search,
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
  const [filter, setFilter] = useState('');
  const [touchDrag, setTouchDrag] = useState<{ from: number; dy: number; rowH: number } | null>(null);
  const touchStartRef = useRef<{ y: number; from: number; rowH: number } | null>(null);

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

  const query = filter.trim().toLowerCase();
  const visibleItems = query
    ? upcomingItems.filter(({ track }) => `${track.title} ${track.artist}`.toLowerCase().includes(query))
    : upcomingItems;
  // Songs the app picked (not added by the person) sit under their own AutoPlay heading.
  const autoplayStart = visibleItems.findIndex(({ track }) => track.isSmartPick || track.smartSeedTitle);
  const muted = isLight ? 'text-zinc-500' : 'text-white/60';

  const iconBtn = `flex h-10 flex-1 items-center justify-center rounded-xl transition disabled:opacity-30 ${
    isLight ? 'hover:bg-black/10' : 'hover:bg-white/10'
  } active:scale-90`;

  const handleGripDown = (e: React.PointerEvent<HTMLButtonElement>, absIdx: number) => {
    const row = (e.currentTarget.closest('[data-queue-row]') as HTMLElement | null) ?? e.currentTarget;
    const rowH = row.getBoundingClientRect().height || 72;
    e.currentTarget.setPointerCapture(e.pointerId);
    touchStartRef.current = { y: e.clientY, from: absIdx, rowH };
    setTouchDrag({ from: absIdx, dy: 0, rowH });
  };
  const handleGripMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = touchStartRef.current;
    if (!st) return;
    setTouchDrag({ from: st.from, dy: e.clientY - st.y, rowH: st.rowH });
  };
  const handleGripUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = touchStartRef.current;
    touchStartRef.current = null;
    setTouchDrag(null);
    if (!st) return;
    const delta = Math.round((e.clientY - st.y) / st.rowH);
    const target = Math.min(queueIds.length - 1, Math.max(currentIndex + 1, st.from + delta));
    if (target !== st.from) onReorderQueue(st.from, target);
  };

  const renderRow = ({ id, absIdx, track }: { id: string; absIdx: number; track: Track }) => {
    const isDragOver = dragOverIdx === absIdx && dragIdx !== absIdx;
    const dragging = touchDrag?.from === absIdx;
    return (
      <div
        key={`${id}-${absIdx}`}
        data-queue-row
        draggable
        onDragStart={() => setDragIdx(absIdx)}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOverIdx(absIdx);
        }}
        onDrop={() => {
          if (dragIdx !== null && dragIdx !== absIdx) onReorderQueue(dragIdx, absIdx);
          setDragIdx(null);
          setDragOverIdx(null);
        }}
        onDragEnd={() => {
          setDragIdx(null);
          setDragOverIdx(null);
        }}
        style={
          dragging
            ? { transform: `translateY(${touchDrag!.dy}px)`, zIndex: 20, position: 'relative', boxShadow: '0 10px 30px rgba(0,0,0,0.45)' }
            : undefined
        }
        className={`group flex items-center gap-3 py-2 min-w-0 rounded-xl ${
          dragging ? (isLight ? 'bg-white/90' : 'bg-zinc-900/90') : ''
        } ${isDragOver ? 'bg-[var(--ink-primary)]/15' : ''}`}
      >
        <button
          aria-label="Drag to reorder"
          onPointerDown={(e) => handleGripDown(e, absIdx)}
          onPointerMove={handleGripMove}
          onPointerUp={handleGripUp}
          onPointerCancel={handleGripUp}
          className={`shrink-0 touch-none cursor-grab px-1 ${muted}`}
        >
          <Menu className="w-5 h-5" />
        </button>
        <button
          onClick={() => onPlayAtIndex(absIdx)}
          className="relative w-14 h-14 rounded-lg overflow-hidden shrink-0 bg-white/10"
        >
          <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" loading="lazy" />
        </button>
        <div
          className="min-w-0 flex-1 cursor-pointer"
          onClick={() => onPlayAtIndex(absIdx)}
          title={track.smartSeedTitle ? `Picked because of "${track.smartSeedTitle}"` : undefined}
        >
          <div className="text-[15px] font-semibold leading-tight line-clamp-2 break-words">{track.title}</div>
          <div className={`text-[13px] truncate ${muted}`}>{track.artist}</div>
        </div>
        <div className="flex items-center shrink-0">
          {onBanTrack && (
            <button
              onClick={() => onBanTrack(track.id)}
              className={`p-2 rounded-full transition hover:bg-red-500/20 hover:text-red-400 ${muted}`}
              title="Don't play this song"
              aria-label="Don't play this song"
            >
              <ThumbsDown className="w-4 h-4" />
            </button>
          )}
          <div className="hidden sm:flex items-center gap-0.5">
            <button
              onClick={() => onReorderQueue(absIdx, absIdx - 1)}
              disabled={absIdx <= currentIndex + 1}
              className="p-1.5 rounded-md hover:bg-zinc-500/15 disabled:opacity-20"
              title="Move up"
              aria-label="Move track up in queue"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
            <button
              onClick={() => onReorderQueue(absIdx, absIdx + 1)}
              disabled={absIdx >= queueIds.length - 1}
              className="p-1.5 rounded-md hover:bg-zinc-500/15 disabled:opacity-20"
              title="Move down"
              aria-label="Move track down in queue"
            >
              <ArrowDown className="w-4 h-4" />
            </button>
          </div>
          <button
            onClick={() => onRemoveAtIndex(absIdx)}
            className={`p-2 rounded-full transition hover:text-red-400 ${muted}`}
            title="Remove from queue"
            aria-label="Remove track from queue"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full w-full min-w-0 overflow-hidden">
      {currentTrack && (
        <div className="flex items-center gap-3 pb-3 min-w-0">
          <img src={currentTrack.coverUrl} alt="" className="w-14 h-14 rounded-xl object-cover shrink-0 bg-white/10" />
          <div className="min-w-0 flex-1">
            <div className="text-lg font-bold leading-tight truncate" style={{ color: 'var(--ink-primary)' }}>
              {currentTrack.title}
            </div>
            <div className={`text-sm truncate ${muted}`}>{currentTrack.artist}</div>
          </div>
          {onClose && (
            <button onClick={onClose} className={iconBtn} aria-label="Close queue">
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      )}

      <div className="flex items-center gap-2 min-w-0">
        <h2 className="text-2xl font-black tracking-tight">Queue</h2>
        {flowActive && (
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold"
              style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
            >
              <Radio className="w-2.5 h-2.5" />
              FLOW
            </span>
          )}
          {smartShuffleEnabled && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
              <Sparkles className="w-2.5 h-2.5" />
              {smartShuffleLoading ? 'MIXING...' : 'SMART'}
            </span>
          )}
      </div>
        <div className={`mt-2 flex items-center justify-between rounded-2xl px-1 py-0.5 ${isLight ? 'bg-black/[0.05]' : 'bg-white/[0.07]'}`}>
          {onDownloadUpcoming && (
            <button
              onClick={onDownloadUpcoming}
              disabled={upcomingCount === 0}
              className={iconBtn}
              title={`Download ${upcomingCount} upcoming tracks`}
              aria-label={`Download ${upcomingCount} upcoming tracks`}
            >
              <Download className="w-[18px] h-[18px]" />
            </button>
          )}
          {onSaveQueue && (
            <button
              onClick={() => {
                setPlaylistName(`Queue ${new Date().toLocaleDateString()}`);
                setSaveFormOpen((open) => !open);
              }}
              disabled={queueIds.length === 0}
              className={iconBtn}
              title="Save current and upcoming tracks as a playlist"
              aria-label="Save queue as playlist"
            >
              <Save className="w-[18px] h-[18px]" />
            </button>
          )}
          {smartShuffleEnabled && onRefreshSmartShuffle && (
            <button
              onClick={onRefreshSmartShuffle}
              disabled={smartShuffleLoading}
              className={iconBtn}
              title="Refresh Smart Shuffle picks for current song"
              aria-label="Refresh Smart Shuffle picks"
            >
              <RefreshCw className={`w-[18px] h-[18px] ${smartShuffleLoading ? 'animate-spin' : ''}`} />
            </button>
          )}
          <button
            onClick={onShuffleUpcoming}
            disabled={upcomingCount < 2}
            className={iconBtn}
            title="Shuffle upcoming queue"
            aria-label="Shuffle upcoming queue"
          >
            <Shuffle className="w-[18px] h-[18px]" />
          </button>
          <button
            onClick={onClearUpcoming}
            disabled={upcomingCount === 0}
            className={iconBtn}
            title="Clear upcoming tracks"
            aria-label="Clear upcoming tracks"
          >
            <Trash2 className="w-[18px] h-[18px]" />
          </button>
        </div>
      <label
        className={`mt-3 flex items-center gap-2.5 rounded-2xl px-4 py-3 ${
          isLight ? 'bg-black/[0.06]' : 'bg-white/[0.1]'
        }`}
      >
        <Search className={`w-[18px] h-[18px] shrink-0 ${muted}`} />
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Search songs"
          aria-label="Search songs in queue"
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-current placeholder:opacity-50"
        />
        {filter && (
          <button onClick={() => setFilter('')} aria-label="Clear search" className={muted}>
            <X className="w-4 h-4" />
          </button>
        )}
      </label>

      <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden pt-3 pb-2">
        {saveFormOpen && onSaveQueue && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const cleanName = playlistName.trim();
              if (!cleanName) return;
              onSaveQueue(cleanName);
              setSaveFormOpen(false);
            }}
            className={`mb-3 flex gap-2 rounded-xl border p-2 ${
              isLight ? 'border-black/10 bg-black/[0.03]' : 'border-white/10 bg-white/[0.04]'
            }`}
          >
            <input
              autoFocus
              value={playlistName}
              onChange={(event) => setPlaylistName(event.target.value)}
              maxLength={80}
              aria-label="New playlist name"
              className={`min-w-0 flex-1 bg-transparent px-2 text-sm outline-none ${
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

        {upcomingCount === 0 ? (
          <div className={`text-sm py-10 text-center ${muted}`}>
            Queue is empty. Add tracks from Library or start Flow.
          </div>
        ) : visibleItems.length === 0 ? (
          <div className={`text-sm py-10 text-center ${muted}`}>No songs match "{filter}".</div>
        ) : (
          <div>
            {(autoplayStart === -1 ? visibleItems : visibleItems.slice(0, autoplayStart)).map(renderRow)}
            {autoplayStart !== -1 && (
              <>
                <div className="flex items-center gap-3 py-3">
                  <InfinityIcon className={`w-6 h-6 shrink-0 ${muted}`} />
                  <div className="min-w-0 flex-1">
                    <div className="text-base font-bold leading-tight">AutoPlay</div>
                    <div className={`text-[13px] leading-snug ${muted}`}>Similar music, selected to play next</div>
                  </div>
                  {onToggleAutoplaySimilar && !flowActive && (
                    <button
                      onClick={onToggleAutoplaySimilar}
                      role="switch"
                      aria-checked={autoplaySimilar}
                      aria-label="AutoPlay similar songs"
                      className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                        autoplaySimilar ? 'bg-[var(--ink-primary)]' : isLight ? 'bg-black/20' : 'bg-white/25'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                          autoplaySimilar ? 'left-[22px]' : 'left-0.5'
                        }`}
                      />
                    </button>
                  )}
                </div>
                {visibleItems.slice(autoplayStart).map(renderRow)}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
