import { useEffect } from 'react';
import { dspPipeline } from './dspPipeline';
import type { Track } from '../types/music';
import { FEATURE_RATE_HZ, FeatureAccumulator, featureKeyFor, saveAudioFeatures } from '../services/audioFeatures';

/** Measures loudness, brightness and beat of the playing song and stores it per track. */
export function useAudioFeatureTracker(track: Track | null, isPlaying: boolean): void {
  const trackId = track?.id;
  const artist = track?.artist ?? '';
  const title = track?.title ?? '';
  useEffect(() => {
    if (!trackId || !isPlaying) return;
    const acc = new FeatureAccumulator();
    let time: Float32Array | null = null;
    let freq: Uint8Array | null = null;
    let lastSaved = 0;
    const save = () => {
      const r = acc.result();
      if (r) {
        saveAudioFeatures(trackId, r);
        // Also keyed by artist and title, so the same song under another id (Apple, JioSaavn) matches.
        saveAudioFeatures(featureKeyFor({ artist, title }), r);
        lastSaved = acc.seconds;
      }
    };
    let lastTick = 0;
    const timer = window.setInterval(() => {
      // Only measure on-time ticks: a throttled timer (background tab, low power) would distort the tempo.
      const nowMs = performance.now();
      const dt = nowMs - lastTick;
      lastTick = nowMs;
      if (dt < 14 || dt > 30) return;
      // The audio graph is created lazily on first playback, so pick the analyser up on each tick.
      const analyser = dspPipeline.getAnalyser();
      if (!analyser) return;
      if (!time || time.length !== analyser.fftSize) {
        time = new Float32Array(analyser.fftSize);
        freq = new Uint8Array(analyser.frequencyBinCount);
      }
      const binHz = analyser.context.sampleRate / analyser.fftSize;
      analyser.getFloatTimeDomainData(time);
      let sum = 0;
      for (let i = 0; i < time.length; i++) sum += time[i] * time[i];
      const rms = Math.sqrt(sum / time.length);
      let centroid: number | undefined;
      if (rms > 0.004 && freq) {
        analyser.getByteFrequencyData(freq);
        let num = 0;
        let den = 0;
        for (let i = 1; i < freq.length; i++) {
          num += i * binHz * freq[i];
          den += freq[i];
        }
        centroid = den > 0 ? num / den : undefined;
      }
      acc.push(rms, centroid, nowMs);
      if (acc.seconds - lastSaved >= 30) save();
    }, 1000 / FEATURE_RATE_HZ);
    return () => {
      window.clearInterval(timer);
      save();
    };
  }, [trackId, artist, title, isPlaying]);
}
