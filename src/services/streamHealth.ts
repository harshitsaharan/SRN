/**
 * Counts which audio sources worked or failed while looking for a playable stream, so "No playable audio"
 * can be traced to a dead source (shown in Signal Telemetry). In-memory only; resets when the app restarts.
 */
export interface StreamSourceHealth {
  source: string;
  ok: number;
  fail: number;
  lastOkAt: number;
  lastFailAt: number;
}

const stats = new Map<string, StreamSourceHealth>();
const MAX_SOURCES = 40;

export function recordStreamAttempt(source: string, ok: boolean, now: number = Date.now()): void {
  const key = source.trim();
  if (!key) return;
  let entry = stats.get(key);
  if (!entry) {
    if (stats.size >= MAX_SOURCES) return;
    entry = { source: key, ok: 0, fail: 0, lastOkAt: 0, lastFailAt: 0 };
    stats.set(key, entry);
  }
  if (ok) {
    entry.ok += 1;
    entry.lastOkAt = now;
  } else {
    entry.fail += 1;
    entry.lastFailAt = now;
  }
}

/** Sources that have been tried, most reliable first. A source never tried is not listed. */
export function getStreamHealth(): StreamSourceHealth[] {
  return [...stats.values()]
    .map((entry) => ({ ...entry }))
    .sort((a, b) => {
      const ra = a.ok / Math.max(1, a.ok + a.fail);
      const rb = b.ok / Math.max(1, b.ok + b.fail);
      return rb - ra || b.ok + b.fail - (a.ok + a.fail) || a.source.localeCompare(b.source);
    });
}

export function resetStreamHealth(): void {
  stats.clear();
}

/** Short host label for a source URL, e.g. "https://pipedapi.kavin.rocks" -> "pipedapi.kavin.rocks". */
export function hostLabel(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url.replace(/^https?:\/\//, '').split('/')[0];
  }
}

export function successRate(entry: Pick<StreamSourceHealth, 'ok' | 'fail'>): number {
  const total = entry.ok + entry.fail;
  return total === 0 ? 0 : entry.ok / total;
}
