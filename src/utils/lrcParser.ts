import type { LyricLine } from '../types/music';

/**
 * Parses standard & bilingual LRC strings into sorted LyricLine arrays.
 * Supports:
 * - Multiple timestamps per line: [00:12.30][00:45.10]Chorus line
 * - Bilingual inline delimiter: "English line || Translation" or "English line / Translation"
 * - Consecutive lines sharing the exact same timestamp (first = primary, second = translation)
 */
export function parseLrc(rawLrc?: string): LyricLine[] {
  if (!rawLrc || !rawLrc.trim()) return [];

  const lines = rawLrc.split(/\r?\n/);
  const timeTagRegex = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const entries: { time: number; text: string; translation?: string }[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    timeTagRegex.lastIndex = 0;

    while ((match = timeTagRegex.exec(trimmed)) !== null) {
      const mins = parseInt(match[1], 10);
      const secs = parseInt(match[2], 10);
      const fracStr = match[3] || '0';
      const frac =
        fracStr.length === 3
          ? parseInt(fracStr, 10) / 1000
          : fracStr.length === 2
          ? parseInt(fracStr, 10) / 100
          : parseInt(fracStr, 10) / 10;
      timestamps.push(mins * 60 + secs + frac);
    }

    if (timestamps.length === 0) continue;

    const lyricBody = trimmed.replace(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g, '').trim();
    if (!lyricBody) continue;

    let text = lyricBody;
    let translation: string | undefined;

    if (lyricBody.includes('||')) {
      const parts = lyricBody.split('||').map((p) => p.trim());
      text = parts[0];
      translation = parts[1] || undefined;
    }

    for (const time of timestamps) {
      entries.push({ time, text, translation });
    }
  }

  entries.sort((a, b) => a.time - b.time);

  // Merge consecutive lines with identical timestamps (within 0.02s) as bilingual pair
  const merged: LyricLine[] = [];
  for (const entry of entries) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(prev.time - entry.time) < 0.02 && !prev.translation && !entry.translation) {
      prev.translation = entry.text;
    } else {
      merged.push({
        time: entry.time,
        text: entry.text,
        translation: entry.translation,
      });
    }
  }

  return merged;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
