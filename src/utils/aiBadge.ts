import { Track } from '../types/music';

const AI_UPLOAD_PATTERNS = [
  /\bsuno\b/i,
  /\budio\b/i,
  /\bai\s*cover\b/i,
  /\bai\s*version\b/i,
  /\bai\s*generated\b/i,
  /\bai\s*music\b/i,
  /\bvoice\s*ai\b/i,
  /\bmade\s*with\s*ai\b/i,
  /\b\[ai\]\b/i,
  /\(ai\)/i,
];

/**
 * Flags likely AI-generated uploads (matching OreoMuncher45/Auris AI badge + Strict Mode).
 * Built-in procedural studio masters are excluded so local demos aren't falsely flagged.
 */
export function isLikelyAiTrack(track: Track | null | undefined): boolean {
  if (!track || track.isBuiltIn) return false;
  const haystack = `${track.title} ${track.artist} ${track.album}`;
  return AI_UPLOAD_PATTERNS.some((rx) => rx.test(haystack));
}

/**
 * Saves the track's cover artwork directly to the user's device.
 */
export async function saveCoverArtwork(track: Track): Promise<void> {
  const safeName = `${track.title}-${track.artist}`
    .replace(/[^a-z0-9-_]+/gi, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);

  const triggerDownload = (href: string, ext: string) => {
    const a = document.createElement('a');
    a.href = href;
    a.download = `${safeName || 'auris-cover'}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  if (track.coverUrl.startsWith('data:')) {
    const ext = track.coverUrl.includes('image/jpeg') ? 'jpg' : 'png';
    triggerDownload(track.coverUrl, ext);
    return;
  }

  try {
    const res = await fetch(track.coverUrl);
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    const ext = blob.type.includes('png') ? 'png' : 'jpg';
    triggerDownload(objUrl, ext);
    setTimeout(() => URL.revokeObjectURL(objUrl), 4000);
  } catch {
    window.open(track.coverUrl, '_blank', 'noopener,noreferrer');
  }
}
