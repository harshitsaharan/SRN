/**
 * On-device audio features. SRN has no access to a catalogue of precomputed features, so it measures
 * what it actually hears while a song plays (loudness, brightness, beat) and remembers it per track.
 * The queue then uses these measured values for every song it has heard before.
 */
import type { Track } from '../types/music';
import { cleanSongTitle } from './lyricsUtils.ts';

export interface AudioFeatures {
  energy: number; // 0..1, loudness + brightness
  tempo?: number; // BPM, folded into 75..165 so half/double-time songs compare fairly
  brightness: number; // 0..1
  seconds: number; // listening time the numbers are based on
}

const STORE_KEY = 'srn_audio_features_v1';
const MAX_ENTRIES = 1500;
export const FEATURE_RATE_HZ = 50;

export function foldTempo(bpm: number): number {
  let t = bpm;
  while (t > 165) t /= 2;
  while (t < 75) t *= 2;
  return Math.round(t * 10) / 10;
}

/** Tempo from an onset envelope sampled at `rate` Hz, by autocorrelation. Returns undefined when unclear. */
export function estimateTempo(envelope: number[], rate: number = FEATURE_RATE_HZ): number | undefined {
  const n = envelope.length;
  if (n < rate * 12) return undefined;
  const mean = envelope.reduce((a, b) => a + b, 0) / n;
  const x = envelope.map((v) => v - mean);
  const lagMin = Math.floor((rate * 60) / 190);
  const lagMax = Math.ceil((rate * 60) / 60);
  const ac: number[] = new Array(lagMax + 2).fill(0);
  let zero = 0;
  for (let i = 0; i < n; i++) zero += x[i] * x[i];
  if (zero < 1e-9) return undefined;
  for (let lag = lagMin - 1; lag <= lagMax + 1; lag++) {
    let sum = 0;
    for (let i = 0; i + lag < n; i++) sum += x[i] * x[i + lag];
    ac[lag] = sum / zero;
  }
  let best = -1;
  let bestVal = 0;
  for (let lag = lagMin; lag <= lagMax; lag++) {
    // Favour the beat itself over its multiples: a peak at 2x the lag must clearly beat the shorter lag.
    const v = ac[lag] * (1 - (lag / lagMax) * 0.15);
    if (ac[lag] > ac[lag - 1] && ac[lag] >= ac[lag + 1] && v > bestVal) {
      bestVal = v;
      best = lag;
    }
  }
  if (best < 0 || bestVal < 0.08) return undefined;
  const a = ac[best - 1];
  const b = ac[best];
  const c = ac[best + 1];
  const denom = a - 2 * b + c;
  const shift = denom !== 0 ? (0.5 * (a - c)) / denom : 0;
  const lag = best + Math.max(-0.5, Math.min(0.5, shift));
  return foldTempo((60 * rate) / lag);
}

/** Collects measurements for one track while it plays. */
export class FeatureAccumulator {
  private env: number[] = [];
  private times: number[] = [];
  private dbSum = 0;
  private dbCount = 0;
  private brightSum = 0;
  private brightCount = 0;
  private lastRms = 0;
  private readonly maxEnv: number;
  private readonly rate: number;

  constructor(rate: number = FEATURE_RATE_HZ, windowSeconds = 40) {
    this.rate = rate;
    this.maxEnv = rate * windowSeconds;
  }

  get seconds(): number {
    return this.dbCount / this.rate;
  }

  /** rms 0..1 of the latest audio window; centroidHz optional spectral centroid. */
  push(rms: number, centroidHz?: number, timeMs?: number): void {
    const audible = rms > 0.004;
    const db = 20 * Math.log10(Math.max(rms, 1e-5));
    // Onset strength: rise in loudness (dB) from the previous window.
    const prevDb = 20 * Math.log10(Math.max(this.lastRms, 1e-5));
    this.env.push(audible ? Math.max(0, db - prevDb) : 0);
    if (timeMs !== undefined) this.times.push(timeMs);
    if (this.env.length > this.maxEnv) {
      this.env.shift();
      if (this.times.length > this.env.length) this.times.shift();
    }
    this.lastRms = rms;
    if (!audible) return;
    this.dbSum += db;
    this.dbCount += 1;
    if (centroidHz !== undefined) {
      this.brightSum += centroidHz;
      this.brightCount += 1;
    }
  }

  /** Timer ticks are never perfectly even, so lay the onsets back onto an even grid by their real timestamps. */
  private uniformEnvelope(): number[] {
    if (this.times.length !== this.env.length || this.times.length < 2) return this.env;
    const t0 = this.times[0];
    const span = this.times[this.times.length - 1] - t0;
    const bins = Math.floor((span / 1000) * this.rate);
    if (bins < 2) return this.env;
    const grid = new Array<number>(bins).fill(0);
    for (let i = 0; i < this.env.length; i++) {
      const b = Math.min(bins - 1, Math.floor(((this.times[i] - t0) / 1000) * this.rate));
      if (this.env[i] > grid[b]) grid[b] = this.env[i];
    }
    return grid;
  }

  result(): AudioFeatures | null {
    if (this.seconds < 15) return null;
    const meanDb = this.dbSum / this.dbCount;
    const loud = Math.max(0, Math.min(1, (meanDb + 38) / 26));
    const centroid = this.brightCount ? this.brightSum / this.brightCount : 1800;
    const brightness = Math.max(0, Math.min(1, (centroid - 400) / 3600));
    const energy = Math.round((loud * 0.7 + brightness * 0.3) * 100) / 100;
    return {
      energy,
      tempo: estimateTempo(this.uniformEnvelope(), this.rate),
      brightness: Math.round(brightness * 100) / 100,
      seconds: Math.round(this.seconds),
    };
  }
}

function readStore(): Record<string, AudioFeatures> {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, AudioFeatures>) : {};
  } catch {
    return {};
  }
}

export function loadAudioFeatures(): Record<string, AudioFeatures> {
  return readStore();
}

/** Merge a new measurement with what is stored (weighted by listening time) and save. */
export function saveAudioFeatures(trackId: string, next: AudioFeatures): void {
  try {
    const store = readStore();
    const old = store[trackId];
    let merged = next;
    if (old) {
      const total = old.seconds + next.seconds;
      const w = next.seconds / total;
      merged = {
        energy: Math.round((old.energy * (1 - w) + next.energy * w) * 100) / 100,
        brightness: Math.round((old.brightness * (1 - w) + next.brightness * w) * 100) / 100,
        tempo: next.tempo ?? old.tempo,
        seconds: Math.min(total, 600),
      };
    }
    store[trackId] = merged;
    const keys = Object.keys(store);
    if (keys.length > MAX_ENTRIES) {
      for (const k of keys.slice(0, keys.length - MAX_ENTRIES)) delete store[k];
    }
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    /* storage unavailable: features are a bonus, never required */
  }
}

/** Same song under different ids (YouTube upload, Apple, JioSaavn) shares one key. */
export function featureKeyFor(track: Pick<Track, 'artist' | 'title'>): string {
  const plain = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const artist = plain(((track.artist ?? '').split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0] ?? ''));
  const rawTitle = cleanSongTitle(track.title ?? '');
  return `k:${artist}|${plain(rawTitle) || `sym:${rawTitle.trim()}`}`;
}

/** Measure a decoded clip (mono or mixed-down samples) the same way live playback is measured. */
export function featuresFromPcm(samples: Float32Array, sampleRate: number): AudioFeatures | null {
  const hop = Math.round(sampleRate / FEATURE_RATE_HZ);
  const win = 1024;
  const acc = new FeatureAccumulator(FEATURE_RATE_HZ, 60);
  for (let start = 0; start + win <= samples.length; start += hop) {
    let sum = 0;
    let crossings = 0;
    for (let i = 0; i < win; i++) {
      const v = samples[start + i];
      sum += v * v;
      if (i > 0 && (v >= 0) !== (samples[start + i - 1] >= 0)) crossings++;
    }
    // Zero-crossing rate gives a cheap stand-in for spectral centroid (dominant frequency).
    acc.push(Math.sqrt(sum / win), (crossings / win) * (sampleRate / 2));
  }
  return acc.result();
}

/** Attach measured energy/tempo to tracks that have none (never overwrites values a track already carries). */
export function withMeasuredFeatures<T extends Track>(tracks: T[], store: Record<string, AudioFeatures> = readStore()): T[] {
  return tracks.map((t) => {
    const f = store[t.id] ?? store[featureKeyFor(t)];
    if (!f) return t;
    const needsEnergy = typeof t.energy !== 'number';
    const needsTempo = typeof t.tempo !== 'number' && typeof f.tempo === 'number';
    if (!needsEnergy && !needsTempo) return t;
    return { ...t, ...(needsEnergy ? { energy: f.energy } : {}), ...(needsTempo ? { tempo: f.tempo } : {}) };
  });
}
