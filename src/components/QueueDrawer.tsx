import React, { useRef, useState } from 'react';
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
  Search,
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
  const dragRef = useRef<{ from: number } | null>(null);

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
          <span className="text-[17px] font-extrabold tracking-tight">Queue</span>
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
        <div
          className={`flex items-center gap-2 rounded-xl px-3 h-10 ${
            isLight ? 'bg-black/[0.05]' : 'bg-white/[0.09]'
          }`}
        >
          <Search className="w-4 h-4 opacity-60 shrink-0" />
          <input
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Search songs in queue"
            aria-label="Search songs in queue"
            className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:opacity-55"
          />
          {filter && (
            <button onClick={() => setFilter('')} aria-label="Clear search" className="p-1 opacity-60 hover:opacity-100">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {currentTrack && !filter && (
          <div
            className={`flex items-center gap-3.5 p-2.5 rounded-2xl ${
              isLight ? 'bg-black/[0.06]' : 'bg-white/[0.12]'
            }`}
          >
            <img
              src={currentTrack.coverUrl}
              alt={currentTrack.title}
              className="w-16 h-16 rounded-xl object-cover shrink-0 shadow-lg"
            />
            <div className="min-w-0 flex-1">
              <div className="text-[10px] uppercase tracking-wider font-extrabold opacity-60 mb-0.5">Now playing</div>
              <div className="text-[15px] font-extrabold leading-tight line-clamp-2" style={{ color: 'var(--ink-primary)' }}>
                {currentTrack.title}
              </div>
              <div className="text-[12.5px] opacity-70 truncate">{currentTrack.artist}</div>
            </div>
            <span className="text-[12px] font-mono opacity-60 shrink-0 pr-1">{formatTime(currentTrack.duration)}</span>
          </div>
        )}

        <div>
          {upcomingCount === 0 ? (
            <div className="text-xs opacity-60 py-8 text-center">
              Queue is empty. Add tracks from Library or start Flow.
            </div>
          ) : (
            <div className="space-y-0.5">
              {(() => {
                const q = filter.trim().toLowerCase();
                const shown = q
                  ? upcomingItems.filter(({ track }) => `${track.title} ${track.artist}`.toLowerCase().includes(q))
                  : upcomingItems;
                if (shown.length === 0) {
                  return <div className="text-xs opacity-60 py-8 text-center">No song in the queue matches “{filter}”.</div>;
                }
                const firstAutoId = q ? null : upcomingItems.find(({ track }) => track.isSmartPick || track.smartSeedTitle)?.id;
                const firstAuto = firstAutoId
                  ? upcomingItems.find(({ id, track }) => id === firstAutoId && (track.isSmartPick || track.smartSeedTitle))
                  : undefined;
                return shown.map(({ id, absIdx, track }) => {
                  const isDragOver = dragOverIdx === absIdx && dragIdx !== absIdx;
                  const showAutoHeader = !q && !flowActive && firstAuto?.absIdx === absIdx;
                  return (
                    <React.Fragment key={`${id}-${absIdx}`}>
                      {showAutoHeader && (
                        <div className="flex items-center justify-between gap-3 pt-4 pb-2 px-1">
                          <div className="min-w-0">
                            <div className="text-[15px] font-extrabold tracking-tight flex items-center gap-1.5">
                              <InfinityIcon className="w-4 h-4" /> AutoPlay
                            </div>
                            <div className="text-[11.5px] opacity-60">More songs like these, so the music never stops</div>
                          </div>
                          {onToggleAutoplaySimilar && (
                            <button
                              role="switch"
                              aria-checked={autoplaySimilar}
                              aria-label="AutoPlay similar songs"
                              onClick={onToggleAutoplaySimilar}
                              className="relative w-12 h-7 rounded-full shrink-0 transition-colors"
                              style={{ background: autoplaySimilar ? 'var(--ink-primary)' : isLight ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.22)' }}
                            >
                              <span
                                className="absolute top-0.5 left-0.5 w-6 h-6 rounded-full shadow transition-transform"
                                style={{
                                  background: autoplaySimilar ? 'var(--ink-on-primary)' : '#fff',
                                  transform: autoplaySimilar ? 'translateX(20px)' : 'translateX(0)',
                                }}
                              />
                            </button>
                          )}
                        </div>
                      )}
                      <div
                        data-qidx={absIdx}
                        data-queue-row
                        className={`group flex items-center gap-2.5 py-1.5 px-1 rounded-2xl border transition min-w-0 ${
                          isDragOver
                            ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)]/15'
                            : dragIdx === absIdx
                              ? 'opacity-50 border-transparent'
                              : isLight
                                ? 'border-transparent hover:bg-black/5'
                                : 'border-transparent hover:bg-white/[0.06]'
                        }`}
                      >
                        <button
                          aria-label="Drag to reorder"
                          className="shrink-0 w-7 h-12 flex items-center justify-center opacity-45 active:opacity-90 cursor-grab"
                          style={{ touchAction: 'none' }}
                          onPointerDown={(e) => {
                            e.currentTarget.setPointerCapture(e.pointerId);
                            dragRef.current = { from: absIdx };
                            setDragIdx(absIdx);
                          }}
                          onPointerMove={(e) => {
                            if (!dragRef.current) return;
                            const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-qidx]');
                            const to = el ? Number(el.getAttribute('data-qidx')) : null;
                            if (to !== null && !Number.isNaN(to)) setDragOverIdx(to);
                          }}
                          onPointerUp={(e) => {
                            const from = dragRef.current?.from;
                            const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-qidx]');
                            const to = el ? Number(el.getAttribute('data-qidx')) : null;
                            dragRef.current = null;
                            if (from !== undefined && to !== null && !Number.isNaN(to) && to !== from && to > currentIndex) {
                              onReorderQueue(from, to);
                            }
                            setDragIdx(null);
                            setDragOverIdx(null);
                          }}
                          onPointerCancel={() => {
                            dragRef.current = null;
                            setDragIdx(null);
                            setDragOverIdx(null);
                          }}
                        >
                          <GripVertical className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => onPlayAtIndex(absIdx)}
                          className="relative w-14 h-14 rounded-xl overflow-hidden shrink-0 group/cover shadow"
                          aria-label={`Play ${track.title}`}
                        >
                          <img src={track.coverUrl} alt="" className="w-full h-full object-cover" />
                          <div className="absolute inset-0 bg-black/50 opacity-0 group-hover/cover:opacity-100 flex items-center justify-center transition">
                            <Play className="w-4 h-4 text-white fill-white" />
                          </div>
                        </button>
                        <div
                          className="min-w-0 flex-1 cursor-pointer"
                          onClick={() => onPlayAtIndex(absIdx)}
                          title={track.smartSeedTitle ? `Picked because of "${track.smartSeedTitle}"` : undefined}
                        >
                          <div className="text-[14px] font-bold leading-snug line-clamp-2 break-words">{track.title}</div>
                          <div className="text-[12px] opacity-65 truncate">{track.artist}</div>
                          {track.smartReason && (
                            <div className="text-[10.5px] opacity-50 truncate">{track.smartReason}</div>
                          )}
                        </div>
                        <div className="flex items-center shrink-0">
                          <button
                            onClick={() => onReorderQueue(absIdx, absIdx - 1)}
                            disabled={absIdx <= currentIndex + 1}
                            className="hidden sm:block p-1.5 rounded-lg hover:bg-white/10 disabled:opacity-20 transition"
                            title="Move up"
                            aria-label="Move track up in queue"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => onReorderQueue(absIdx, absIdx + 1)}
                            disabled={absIdx >= queueIds.length - 1}
                            className="hidden sm:block p-1.5 rounded-lg hover:bg-white/10 disabled:opacity-20 transition"
                            title="Move down"
                            aria-label="Move track down in queue"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          {onBanTrack && (
                            <button
                              onClick={() => onBanTrack(track.id)}
                              className="p-2 rounded-lg hover:bg-rose-500/20 hover:text-rose-300 transition"
                              title="Don't play this song"
                              aria-label="Don't play this song"
                            >
                              <ThumbsDown className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            onClick={() => onRemoveAtIndex(absIdx)}
                            className="p-2 rounded-lg hover:bg-rose-500/20 hover:text-rose-300 transition"
                            title="Remove from queue"
                            aria-label="Remove track from queue"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </React.Fragment>
                  );
                });
              })()}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
