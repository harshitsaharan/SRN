export interface QueueMutationResult {
  queueIds: string[];
  currentIndex: number;
}

/**
 * Reorders one item in `queueIds` and keeps `currentIndex` aligned with the playing track.
 */
export function reorderQueueState(
  queueIds: readonly string[],
  currentIndex: number,
  fromIdx: number,
  toIdx: number
): QueueMutationResult {
  if (
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= queueIds.length ||
    toIdx >= queueIds.length ||
    fromIdx === toIdx
  ) {
    return { queueIds: [...queueIds], currentIndex };
  }

  const copy = [...queueIds];
  const [moved] = copy.splice(fromIdx, 1);
  copy.splice(toIdx, 0, moved);

  let nextIndex = currentIndex;
  if (fromIdx === currentIndex) {
    nextIndex = toIdx;
  } else if (fromIdx < currentIndex && toIdx >= currentIndex) {
    nextIndex = currentIndex - 1;
  } else if (fromIdx > currentIndex && toIdx <= currentIndex) {
    nextIndex = currentIndex + 1;
  }

  return { queueIds: copy, currentIndex: nextIndex };
}

/**
 * Removes an item from `queueIds` (ignoring the currently playing index) and adjusts `currentIndex`.
 */
export function removeQueueIndexState(
  queueIds: readonly string[],
  currentIndex: number,
  idx: number
): QueueMutationResult {
  if (idx < 0 || idx >= queueIds.length || idx === currentIndex) {
    return { queueIds: [...queueIds], currentIndex };
  }

  const nextQueue = queueIds.filter((_, i) => i !== idx);
  const nextIndex = idx < currentIndex ? currentIndex - 1 : currentIndex;
  return { queueIds: nextQueue, currentIndex: nextIndex };
}

/**
 * Inserts or moves `trackId` to play immediately after `currentIndex` (or at index 0 if idle).
 */
export function playNextInQueueState(
  queueIds: readonly string[],
  currentIndex: number,
  trackId: string
): QueueMutationResult {
  const safeIdx = currentIndex >= 0 && currentIndex < queueIds.length ? currentIndex : -1;
  const prefix = safeIdx >= 0 ? queueIds.slice(0, safeIdx + 1) : [];
  const upcoming = queueIds.slice(safeIdx + 1).filter((id) => id !== trackId);
  return {
    queueIds: [...prefix, trackId, ...upcoming],
    currentIndex: safeIdx,
  };
}

/**
 * Inserts `trackId` into the user's manual queue section (Auris-style three-tier rule):
 * - ahead of AutoPlay picks when `isAutoplay(id)` identifies suggested tracks,
 * - right after any previously manually queued tracks.
 */
export function addToUserQueueState(
  queueIds: readonly string[],
  currentIndex: number,
  trackId: string,
  isAutoplay: (id: string) => boolean
): QueueMutationResult {
  const safeIdx = currentIndex >= 0 && currentIndex < queueIds.length ? currentIndex : -1;
  const prefix = safeIdx >= 0 ? queueIds.slice(0, safeIdx + 1) : [];
  // Remove any existing copy in upcoming so promoting an AutoPlay track never duplicates it.
  const upcoming = queueIds.slice(safeIdx + 1).filter((id) => id !== trackId);
  let insertAt = upcoming.length;
  for (let i = 0; i < upcoming.length; i++) {
    if (isAutoplay(upcoming[i])) {
      insertAt = i;
      break;
    }
  }
  return {
    queueIds: [...prefix, ...upcoming.slice(0, insertAt), trackId, ...upcoming.slice(insertAt)],
    currentIndex: safeIdx,
  };
}

/**
 * Clears all upcoming tracks after `currentIndex` (or clears all if nothing is active).
 */
export function clearUpcomingState(
  queueIds: readonly string[],
  currentIndex: number
): QueueMutationResult {
  if (currentIndex < 0 || currentIndex >= queueIds.length) {
    return { queueIds: [], currentIndex: -1 };
  }
  return {
    queueIds: queueIds.slice(0, currentIndex + 1),
    currentIndex,
  };
}

/**
 * Removes all occurrences of `trackId` from `queueIds` and returns the adjusted index
 * plus whether the removed track was the currently playing one.
 */
export function removeTrackIdFromQueueState(
  queueIds: readonly string[],
  currentIndex: number,
  trackId: string
): QueueMutationResult & { wasCurrent: boolean } {
  const safeIdx = currentIndex >= 0 && currentIndex < queueIds.length ? currentIndex : -1;
  const wasCurrent = safeIdx >= 0 && queueIds[safeIdx] === trackId;
  const removedBefore =
    safeIdx >= 0 ? queueIds.filter((id, i) => id === trackId && i < safeIdx).length : 0;
  const nextQueue = queueIds.filter((id) => id !== trackId);
  const nextIndex =
    nextQueue.length === 0
      ? -1
      : safeIdx >= 0
      ? Math.min(nextQueue.length - 1, Math.max(0, safeIdx - removedBefore))
      : -1;
  return {
    queueIds: nextQueue,
    currentIndex: nextIndex,
    wasCurrent,
  };
}

/**
 * Removes any track IDs in `removedIds` from `queueIds` and returns the adjusted index
 * plus whether the active track was removed.
 */
export function removeTrackIdsFromQueueState(
  queueIds: readonly string[],
  currentIndex: number,
  removedIds: ReadonlySet<string>
): QueueMutationResult & { wasCurrent: boolean } {
  const safeIdx = currentIndex >= 0 && currentIndex < queueIds.length ? currentIndex : -1;
  const wasCurrent = safeIdx >= 0 && removedIds.has(queueIds[safeIdx]);
  const removedBefore =
    safeIdx >= 0 ? queueIds.filter((id, i) => i < safeIdx && removedIds.has(id)).length : 0;
  const nextQueue = queueIds.filter((id) => !removedIds.has(id));
  const nextIndex =
    nextQueue.length === 0
      ? -1
      : safeIdx >= 0
      ? Math.min(nextQueue.length - 1, Math.max(0, safeIdx - removedBefore))
      : -1;
  return {
    queueIds: nextQueue,
    currentIndex: nextIndex,
    wasCurrent,
  };
}

/**
 * Picks up to `maxCount` track IDs to persist with the playback session, always preserving
 * the active track and a window around `currentIndex` even when the queue exceeds `maxCount`.
 */
export function selectPersistedQueueIds(
  queueIds: readonly string[],
  currentIndex: number,
  maxCount = 80
): string[] {
  if (queueIds.length <= maxCount) return [...queueIds];
  const safeIdx = Math.max(0, Math.min(queueIds.length - 1, currentIndex >= 0 ? currentIndex : 0));
  const before = Math.floor(maxCount / 4);
  const start = Math.max(0, Math.min(safeIdx - before, queueIds.length - maxCount));
  return queueIds.slice(start, start + maxCount);
}
