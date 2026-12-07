import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  Trash2,
  X,
} from 'lucide-react';
import { Track } from '../types/music';
import { formatTime } from '../utils/lrcParser';
import { ArtworkImage } from './ArtworkImage';

interface QueuePanelProps {
  tracksById: Record<string, Track>;
  queueIds: string[];
  currentIndex: number;
  flowActive: boolean;
  smartShuffleEnabled?: boolean;
  smartShuffleLoading?: boolean;
  smartMatchNotice?: string | null;
  recommendationMode?: 'auto_queue' | 'song_radio';
  autoplaySimilar?: boolean;
  onToggleAutoplaySimilar?: () => void;
  onStartSongRadio?: (track: Track) => void;
  onRefreshSmartShuffle?: () => void;
  onPlayAtIndex: (idx: number) => void;
  onReorderQueue: (fromIdx: number, toIdx: number) => void;
  onRemoveAtIndex: (idx: number) => void;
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
  smartMatchNotice = null,
  recommendationMode = 'auto_queue',
  autoplaySimilar = true,
  onToggleAutoplaySimilar,
  onStartSongRadio,
  onRefreshSmartShuffle,
  onPlayAtIndex,
  onReorderQueue,
  onRemoveAtIndex,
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
  const autoTriggeredTrackRef = useRef<string | null>(null);

  const currentTrack = currentIndex >= 0 ? tracksById[queueIds[currentIndex]] : undefined;
  const upcomingItems = useMemo(() => {
    const startIdx = Math.max(0, currentIndex + 1);
    const items: { absIdx: number; id: string; track: Track }[] = [];
    for (let idx = startIdx; idx < queueIds.length; idx++) {
      const id = queueIds[idx];
      const track = tracksById[id];
      if (track) {
        items.push({ absIdx: idx, id, track });
      }
    }
    return items;
  }, [queueIds, currentIndex, tracksById]);

  const upcomingCount = upcomingItems.length;

  useEffect(() => {
    if (upcomingCount > 0) {
      autoTriggeredTrackRef.current = null;
      return;
    }
    if (
      currentTrack &&
      !currentTrack.isBuiltIn &&
      (flowActive || smartShuffleEnabled || autoplaySimilar) &&
      !smartShuffleLoading &&
      !smartMatchNotice &&
      onRefreshSmartShuffle &&
      autoTriggeredTrackRef.current !== currentTrack.id
    ) {
      autoTriggeredTrackRef.current = currentTrack.id;
      onRefreshSmartShuffle();
    }
  }, [
    autoplaySimilar,
    currentTrack,
    flowActive,
    onRefreshSmartShuffle,
    smartMatchNotice,
    smartShuffleEnabled,
    smartShuffleLoading,
    upcomingCount,
  ]);

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-500/15">
        <div className="flex items-center gap-2 flex-wrap">
          <ListMusic className="w-4 h-4 text-[var(--ink-primary)]" />
          <span className="text-sm font-semibold">Up Next</span>
          {flowActive && (
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold"
              style={{ background: 'var(--ink-primary)', color: 'var(--ink-on-primary)' }}
            >
              <Radio className="w-2.5 h-2.5" />
              FLOW
            </span>
          )}
          {!flowActive && recommendationMode === 'song_radio' && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                isLight
                  ? 'bg-violet-500/15 text-violet-700 border-violet-600/25'
                  : 'bg-violet-500/20 text-violet-300 border-violet-500/35'
              }`}
            >
              <Radio className="w-2.5 h-2.5" />
              {smartShuffleLoading ? 'TUNING RADIO...' : 'SONG RADIO'}
            </span>
          )}
          {smartShuffleEnabled && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                isLight
                  ? 'bg-emerald-500/15 text-emerald-700 border-emerald-600/25'
                  : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
              }`}
            >
              <Sparkles className="w-2.5 h-2.5" />
              {smartShuffleLoading ? 'MIXING...' : 'SMART SHUFFLE'}
            </span>
          )}
          {!flowActive && onToggleAutoplaySimilar && (
            <button
              type="button"
              onClick={onToggleAutoplaySimilar}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border transition ${
                autoplaySimilar
                  ? isLight
                    ? 'bg-sky-500/15 text-sky-700 border-sky-600/25 hover:bg-sky-500/25'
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

        <div className="flex items-center gap-1.5 shrink-0">
          {onDownloadUpcoming && (
            <button
              type="button"
              onClick={onDownloadUpcoming}
              disabled={upcomingCount === 0}
              className="p-1.5 rounded-lg hover:bg-zinc-500/15 disabled:opacity-30 transition"
              title={`Download ${upcomingCount} upcoming tracks`}
              aria-label={`Download ${upcomingCount} upcoming tracks`}
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}
          {onSaveQueue && (
            <button
              type="button"
              onClick={() => {
                setPlaylistName(`Queue ${new Date().toLocaleDateString()}`);
                setSaveFormOpen((open) => !open);
              }}
              disabled={queueIds.length === 0}
              className="p-1.5 rounded-lg hover:bg-zinc-500/15 disabled:opacity-30 transition"
              title="Save current and upcoming tracks as a playlist"
              aria-label="Save queue as playlist"
            >
              <Save className="w-3.5 h-3.5" />
            </button>
          )}
          {(smartShuffleEnabled || autoplaySimilar) && onRefreshSmartShuffle && (
            <button
              type="button"
              onClick={onRefreshSmartShuffle}
              disabled={smartShuffleLoading}
              className="p-1.5 rounded-lg hover:bg-zinc-500/15 disabled:opacity-30 transition"
              title="Refill or refresh similar tracks for current song"
              aria-label="Refill similar tracks"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${smartShuffleLoading ? 'animate-spin' : ''}`} />
            </button>
          )}
          <button
            type="button"
            onClick={onShuffleUpcoming}
            disabled={upcomingCount < 2}
            className="p-1.5 rounded-lg hover:bg-zinc-500/15 disabled:opacity-30 transition"
            title="Shuffle upcoming queue"
            aria-label="Shuffle upcoming queue"
          >
            <Shuffle className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClearUpcoming}
            disabled={upcomingCount === 0}
            className="p-1.5 rounded-lg hover:bg-zinc-500/15 disabled:opacity-30 transition"
            title="Clear upcoming tracks"
            aria-label="Clear upcoming tracks"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-zinc-500/15 transition"
              aria-label="Close queue"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto py-3 space-y-4">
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
            <div className="text-[11px] uppercase tracking-wider opacity-60 font-semibold mb-1.5 px-1">
              Now Playing
            </div>
            <div
              className={`flex items-center gap-3 p-2.5 rounded-2xl border ${
                isLight ? 'bg-black/5 border-black/10' : 'bg-white/10 border-white/15'
              }`}
            >
              <div className="w-11 h-11 rounded-xl overflow-hidden shrink-0 bg-zinc-900">
                <ArtworkImage
                  src={currentTrack.coverUrl}
                  alt={currentTrack.title}
                  fallbackTitle={currentTrack.title}
                  fallbackArtist={currentTrack.artist}
                  className="w-full h-full"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div
                  className="text-sm font-semibold truncate"
                  style={{ color: 'var(--ink-primary)' }}
                >
                  {currentTrack.title}
                </div>
                <div className="text-xs opacity-70 truncate">{currentTrack.artist}</div>
              </div>
              <span className="text-xs font-mono opacity-60">{formatTime(currentTrack.duration)}</span>
            </div>
          </div>
        )}

        <div>
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider opacity-60 font-semibold mb-1.5 px-1">
            <span>Playing Next ({upcomingCount})</span>
            <span className="normal-case font-normal">Drag or use arrows</span>
          </div>

          {upcomingCount === 0 ? (
            <div className="text-xs opacity-60 py-8 px-3 text-center space-y-2">
              <div>Queue is empty. Add tracks from Library or start Flow.</div>
              {(flowActive || smartShuffleEnabled || autoplaySimilar) && currentTrack && (
                <div className="text-[11px] opacity-75">
                  {smartMatchNotice
                    ? smartMatchNotice
                    : `Similar tracks will auto-queue based on “${currentTrack.title}”.`}
                </div>
              )}
              {currentTrack && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {onRefreshSmartShuffle &&
                    (autoplaySimilar || smartShuffleEnabled || flowActive) && (
                      <button
                        type="button"
                        onClick={onRefreshSmartShuffle}
                        disabled={smartShuffleLoading}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] transition disabled:opacity-40"
                      >
                        <RefreshCw className={`w-3 h-3 ${smartShuffleLoading ? 'animate-spin' : ''}`} />
                        <span>{smartShuffleLoading ? 'Finding similar...' : 'Queue similar tracks'}</span>
                      </button>
                    )}
                  {onStartSongRadio && !currentTrack.isBuiltIn && (
                    <button
                      type="button"
                      onClick={() => onStartSongRadio(currentTrack)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold border border-violet-400/35 bg-violet-500/15 hover:bg-violet-500/25 text-violet-200 transition"
                    >
                      <Radio className="w-3 h-3" />
                      <span>Start Song Radio</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              {upcomingItems.map(({ absIdx, id, track }, listIdx) => {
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
                    className={`group flex items-center gap-2 p-2 rounded-xl border transition ${
                      isDragOver
                        ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)]/15'
                        : isLight
                        ? 'border-transparent hover:bg-black/5'
                        : 'border-transparent hover:bg-white/[0.07]'
                    }`}
                  >
                    <GripVertical className="w-4 h-4 opacity-35 group-hover:opacity-80 cursor-grab shrink-0" />
                    <button
                      type="button"
                      onClick={() => onPlayAtIndex(absIdx)}
                      className="relative w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-zinc-900 group/cover"
                    >
                      <ArtworkImage
                        src={track.coverUrl}
                        alt={track.title}
                        fallbackTitle={track.title}
                        fallbackArtist={track.artist}
                        loading="lazy"
                        className="w-full h-full"
                      />
                      <div className="absolute inset-0 bg-black/50 opacity-0 group-hover/cover:opacity-100 flex items-center justify-center transition">
                        <Play className="w-4 h-4 text-white fill-white" />
                      </div>
                    </button>
                    <div
                      className="min-w-0 flex-1 cursor-pointer"
                      onClick={() => onPlayAtIndex(absIdx)}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-semibold truncate">{track.title}</span>
                        {track.isSmartPick && (
                          <span
                            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold shrink-0 ${
                              isLight
                                ? 'bg-emerald-500/15 text-emerald-700'
                                : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            <Sparkles className="w-2.5 h-2.5" />
                            Smart
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] opacity-65 truncate">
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
                        type="button"
                        onClick={() => onReorderQueue(absIdx, absIdx - 1)}
                        disabled={listIdx === 0}
                        className="p-1 rounded-md hover:bg-zinc-500/15 disabled:opacity-20"
                        title="Move up"
                        aria-label="Move track up in queue"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onReorderQueue(absIdx, absIdx + 1)}
                        disabled={listIdx === upcomingItems.length - 1}
                        className="p-1 rounded-md hover:bg-zinc-500/15 disabled:opacity-20"
                        title="Move down"
                        aria-label="Move track down in queue"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveAtIndex(absIdx)}
                        className="p-1 rounded-md hover:bg-red-500/20 hover:text-red-400 transition"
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
