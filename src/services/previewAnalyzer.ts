import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { Track } from '../types/music';
import { featureKeyFor, featuresFromPcm, loadAudioFeatures, saveAudioFeatures } from './audioFeatures';

const failed = new Set<string>();

/** Preview clips are about half a megabyte each and are measured once, then remembered. They are fetched on
 * Wi-Fi and on mobile data, but never with data saver on or on a slow (2G/3G) link. */
function canSpendData(): boolean {
  const c = (navigator as unknown as {
    connection?: { saveData?: boolean; type?: string; effectiveType?: string };
  }).connection;
  if (!c) return true;
  if (c.saveData) return false;
  return !c.effectiveType || c.effectiveType === '4g';
}
const inflight = new Map<string, Promise<void>>();

async function fetchBytes(url: string): Promise<ArrayBuffer | null> {
  try {
    if (Capacitor.isNativePlatform()) {
      // Native HTTP is not bound by browser CORS rules.
      const res = await CapacitorHttp.get({ url, responseType: 'arraybuffer', connectTimeout: 4000, readTimeout: 6000 });
      if (res.status < 200 || res.status >= 300 || typeof res.data !== 'string') return null;
      const bin = atob(res.data);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes.buffer;
    }
    const res = await fetch(url, { mode: 'cors' });
    return res.ok ? await res.arrayBuffer() : null;
  } catch {
    return null;
  }
}

async function analyzeOne(track: Track): Promise<void> {
  const key = featureKeyFor(track);
  if (!track.previewUrl || failed.has(key)) return;
  const bytes = await fetchBytes(track.previewUrl);
  if (!bytes) {
    failed.add(key);
    return;
  }
  try {
    // One throw-away offline context per clip: decoding needs no user gesture and, unlike a normal
    // AudioContext, browsers do not cap how many can exist at once.
    const Offline = window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
    const ctx = new Offline(1, 1, 44100);
    const decoded = await ctx.decodeAudioData(bytes);
    const mono = new Float32Array(decoded.length);
    for (let c = 0; c < decoded.numberOfChannels; c++) {
      const data = decoded.getChannelData(c);
      for (let i = 0; i < data.length; i++) mono[i] += data[i] / decoded.numberOfChannels;
    }
    const f = featuresFromPcm(mono, decoded.sampleRate);
    if (f) saveAudioFeatures(key, f);
    else failed.add(key);
  } catch {
    failed.add(key);
  }
}

/**
 * Measures energy and tempo of songs that only have a short preview clip, so a song the listener has not
 * heard yet can still be matched on mood. Waits at most `budgetMs`; clips that need longer keep going in
 * the background and are used the next time the queue is built.
 */
export async function warmPreviewFeatures(tracks: Track[], budgetMs = 3200, maxClips = 10): Promise<void> {
  if (!canSpendData()) return;
  const known = loadAudioFeatures();
  const todo = tracks
    .filter((t) => t.previewUrl && !known[t.id] && !known[featureKeyFor(t)] && !failed.has(featureKeyFor(t)))
    .slice(0, maxClips);
  if (todo.length === 0) return;
  const jobs = todo.map((t) => {
    const key = featureKeyFor(t);
    let job = inflight.get(key);
    if (!job) {
      job = analyzeOne(t).finally(() => inflight.delete(key));
      inflight.set(key, job);
    }
    return job;
  });
  await Promise.race([Promise.allSettled(jobs), new Promise((resolve) => setTimeout(resolve, budgetMs))]);
}
