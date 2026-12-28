import type { AutomixStyle, EqBand, EqPresetName, SignalTelemetry, SingMethod, SingMode } from '../types/music.ts';
import { EQ_PRESETS } from './eqPresets.ts';

export { EQ_PRESETS };

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;
export const EQ_LABELS = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'] as const;

function sanitizeEqGains(gains: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < EQ_FREQUENCIES.length; i++) {
    const raw = gains[i];
    out.push(typeof raw === 'number' && Number.isFinite(raw) ? Math.max(-12, Math.min(12, raw)) : 0);
  }
  return out;
}

function computePreEqHeadroomGain(gains: number[], ctx: AudioContext): number {
  const sampleCount = 512;
  const maxFrequency = Math.min(20000, ctx.sampleRate * 0.49);
  const frequencies = new Float32Array(sampleCount);
  const combinedDb = new Float32Array(sampleCount);
  const magnitude = new Float32Array(sampleCount);
  const phase = new Float32Array(sampleCount);

  for (let i = 0; i < sampleCount; i++) {
    const ratio = i / (sampleCount - 1);
    frequencies[i] = 20 * Math.pow(maxFrequency / 20, ratio);
  }

  for (let i = 0; i < EQ_FREQUENCIES.length; i++) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'peaking';
    filter.frequency.value = EQ_FREQUENCIES[i];
    filter.Q.value = i >= 4 && i <= 7 ? 1.1 : 1.41;
    filter.gain.value = gains[i] ?? 0;
    filter.getFrequencyResponse(frequencies, magnitude, phase);
    for (let sample = 0; sample < sampleCount; sample++) {
      combinedDb[sample] += 20 * Math.log10(Math.max(magnitude[sample], 1e-6));
    }
  }

  const peakDb = Math.max(0, ...combinedDb);
  return Math.pow(10, -(peakDb + 1.5) / 20);
}

function createImpulseResponse(ctx: AudioContext, durationSec = 1.6, decay = 3.2): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * durationSec);
  const impulse = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const channelData = impulse.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      // Exponentially decaying stereo diffuse noise with gentle pre-delay
      const env = Math.pow(1 - i / length, decay);
      const preDelay = i < Math.floor(rate * 0.015) ? i / (rate * 0.015) : 1;
      channelData[i] = (Math.random() * 2 - 1) * env * preDelay;
    }
  }
  return impulse;
}

export class SrnDspPipeline {
  private ctx: AudioContext | null = null;
  private deckA: HTMLAudioElement;
  private deckB: HTMLAudioElement;
  private fallbackDeck: HTMLAudioElement;
  private usingFallback = false;
  private cleanPathActive = false;
  private loudBoost = false;
  private liteCtx: AudioContext | null = null;
  private liteGain: GainNode | null = null;
  private liteComp: DynamicsCompressorNode | null = null;
  private liteLimiter: DynamicsCompressorNode | null = null;
  private crossfadeWanted = false;
  private activeDeck: 'A' | 'B' = 'A';

  private sourceA: MediaElementAudioSourceNode | null = null;
  private sourceB: MediaElementAudioSourceNode | null = null;
  private deckFilterA: BiquadFilterNode | null = null;
  private deckFilterB: BiquadFilterNode | null = null;
  private deckGainA: GainNode | null = null;
  private deckGainB: GainNode | null = null;

  private eqNodes: BiquadFilterNode[] = [];
  private eqGains: number[] = [...EQ_PRESETS.Flat];
  private preEqTrimGain: GainNode | null = null;

  // Sing Vocal Canceller Mid-Side Matrix (Original & Band-Limited 150Hz-10kHz)
  private singDryGain: GainNode | null = null;
  private singCancelGain: GainNode | null = null;
  private singBassKeepGain: GainNode | null = null;
  private singBandPassGain: GainNode | null = null;
  private singFullPassGain: GainNode | null = null;
  private singMode: SingMode = 'off';
  private singMethod: SingMethod = 'bandLimited';

  private automixStyle: AutomixStyle = 'filterSweep';
  private loudnessNormalization = true;

  // Spatial / Atmos Haas + Convolver Reverb
  private spatialDryGain: GainNode | null = null;
  private spatialHaasGain: GainNode | null = null;
  private spatialReverbGain: GainNode | null = null;
  private spatialConvolver: ConvolverNode | null = null;
  private spatialConvolverLive = false;
  private spatialSource: AudioNode | null = null;
  private convolverDetachTimer: number | null = null;
  private spatialEnabled = false;

  private analyser: AnalyserNode | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  private crossfadeTimerId: number | null = null;
  private isCrossfadingState = false;
  private currentDeckAGain = 1;
  private currentDeckBGain = 0;

  private volume = 0.85;
  private muted = false;
  private playbackRate = 1;
  private preservesPitch = true;

  private onDeckTimeUpdate?: (time: number, duration: number) => void;
  private onDeckEnded?: () => void;
  private onDeckError?: (err: string) => void;
  private onBufferingChange?: (buffering: boolean) => void;
  private loadSeq = 0;

  private resumeContextIfForeground(): void {
    const ctx = this.ctx;
    if (
      !ctx ||
      this.usingFallback ||
      typeof document === 'undefined' ||
      document.visibilityState !== 'visible' ||
      (ctx.state !== 'suspended' && (ctx.state as string) !== 'interrupted')
    ) {
      return;
    }

    const active = this.getActiveElement();
    if (active.src && !active.paused) {
      void ctx.resume().catch(() => {});
    }
  }

  private settleCrossfadeForBackground(): void {
    if (!this.ctx || !this.isCrossfadingState) return;

    if (this.crossfadeTimerId !== null) {
      window.clearTimeout(this.crossfadeTimerId);
      this.crossfadeTimerId = null;
    }

    const activeId = this.activeDeck;
    const otherId: 'A' | 'B' = activeId === 'A' ? 'B' : 'A';
    const activeElement = this.getDeck(activeId);
    const otherElement = this.getDeck(otherId);
    const activeIsPlaying = Boolean(activeElement.src && !activeElement.paused);
    const otherIsPlaying = Boolean(otherElement.src && !otherElement.paused);
    const winningId = activeIsPlaying || !otherIsPlaying ? activeId : otherId;
    const losingId: 'A' | 'B' = winningId === 'A' ? 'B' : 'A';
    const now = this.ctx.currentTime;
    const norm = this.getNormalizedDeckGain();
    const winningGain = winningId === 'A' ? this.deckGainA : this.deckGainB;
    const losingGain = losingId === 'A' ? this.deckGainA : this.deckGainB;
    const winningFilter = winningId === 'A' ? this.deckFilterA : this.deckFilterB;
    const losingFilter = losingId === 'A' ? this.deckFilterA : this.deckFilterB;

    this.activeDeck = winningId;
    winningGain?.gain.cancelScheduledValues(now);
    losingGain?.gain.cancelScheduledValues(now);
    winningGain?.gain.setValueAtTime(norm, now);
    losingGain?.gain.setValueAtTime(0, now);
    winningFilter?.frequency.cancelScheduledValues(now);
    losingFilter?.frequency.cancelScheduledValues(now);
    if (winningFilter && losingFilter) {
      winningFilter.type = 'lowpass';
      losingFilter.type = 'lowpass';
      winningFilter.frequency.setValueAtTime(20000, now);
      losingFilter.frequency.setValueAtTime(20000, now);
    }

    this.currentDeckAGain = winningId === 'A' ? norm : 0;
    this.currentDeckBGain = winningId === 'B' ? norm : 0;
    this.releaseElement(this.getDeck(losingId));
    this.isCrossfadingState = false;
  }

  private routeInterruptedPlaybackToDirectDeck(): void {
    if (
      this.usingFallback ||
      !this.ctx ||
      typeof document === 'undefined' ||
      document.visibilityState === 'visible'
    ) {
      return;
    }

    this.settleCrossfadeForBackground();
    const active = this.getActiveElement();
    if (!active.src || active.paused) return;

    const sourceUrl = active.currentSrc || active.src;
    const resumeAt = active.currentTime;
    const seq = ++this.loadSeq;
    this.usingFallback = true;
    this.releaseElement(this.deckA);
    this.releaseElement(this.deckB);
    this.releaseElement(this.fallbackDeck);
    this.fallbackDeck.preload = 'auto';
    this.fallbackDeck.src = sourceUrl;
    this.fallbackDeck.volume = this.muted ? 0 : this.volume;
    this.applyPlaybackProperties(this.fallbackDeck);
    if (resumeAt > 0) {
      try {
        this.fallbackDeck.currentTime = resumeAt;
      } catch {
        this.fallbackDeck.addEventListener(
          'loadedmetadata',
          () => {
            if (this.usingFallback && seq === this.loadSeq) {
              this.fallbackDeck.currentTime = resumeAt;
            }
          },
          { once: true }
        );
      }
    }
    void this.fallbackDeck.play().catch(() => {
      if (!this.usingFallback || seq !== this.loadSeq) return;
      this.onBufferingChange?.(false);
      this.onDeckError?.('Unable to continue playback while the app is in the background');
    });
  }

  constructor() {
    this.deckA = new Audio();
    this.deckB = new Audio();
    this.fallbackDeck = new Audio();
    this.deckA.crossOrigin = 'anonymous';
    this.deckB.crossOrigin = 'anonymous';
    this.deckA.preload = 'metadata';
    this.deckB.preload = 'none';
    this.fallbackDeck.preload = 'none';

    const syncNativeMediaState = (state: 'playing' | 'paused') => {
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        try {
          navigator.mediaSession.playbackState = state;
        } catch {
          // Ignore MediaSession errors
        }
      }
    };

    const bindEvents = (deck: HTMLAudioElement, id: 'A' | 'B') => {
      deck.addEventListener('waiting', () => {
        if (!this.usingFallback && this.activeDeck === id && deck.src) {
          this.onBufferingChange?.(true);
        }
      });
      deck.addEventListener('canplay', () => {
        if (!this.usingFallback && this.activeDeck === id) {
          this.onBufferingChange?.(false);
        }
      });
      deck.addEventListener('playing', () => {
        if (!this.usingFallback && this.activeDeck === id) {
          this.onBufferingChange?.(false);
        }
      });
      deck.addEventListener('play', () => {
        if (!this.usingFallback && this.activeDeck === id) {
          syncNativeMediaState('playing');
        }
      });
      deck.addEventListener('pause', () => {
        if (!this.usingFallback && this.activeDeck === id && !this.isCrossfadingState) {
          this.onBufferingChange?.(false);
          syncNativeMediaState('paused');
        }
      });
      deck.addEventListener('timeupdate', () => {
        if (!this.usingFallback && this.activeDeck === id) {
          this.onDeckTimeUpdate?.(deck.currentTime, Number.isFinite(deck.duration) ? deck.duration : 0);
        }
      });
      deck.addEventListener('ended', () => {
        if (!this.usingFallback && this.activeDeck === id) {
          this.onBufferingChange?.(false);
          this.onDeckEnded?.();
        }
      });
      deck.addEventListener('error', () => {
        if (!this.usingFallback && this.activeDeck === id && deck.src) {
          if (deck.src.startsWith('http://') || deck.src.startsWith('https://')) {
            // Remote CDN without CORS headers: seamlessly fall back to non-CORS direct audio playback
            const fallbackUrl = deck.src;
            const seq = ++this.loadSeq;
            this.usingFallback = true;
            this.releaseElement(deck);
            this.fallbackDeck.src = fallbackUrl;
            this.fallbackDeck.volume = this.muted ? 0 : this.volume;
            this.applyPlaybackProperties(this.fallbackDeck);
            this.fallbackDeck.play().catch(() => {
              if (!this.usingFallback || seq !== this.loadSeq) return;
              this.onBufferingChange?.(false);
              this.onDeckError?.('Unable to play remote audio stream');
            });
          } else {
            this.onBufferingChange?.(false);
            this.onDeckError?.('Unable to decode audio stream');
          }
        }
      });
    };

    this.fallbackDeck.addEventListener('waiting', () => {
      if (this.usingFallback && this.fallbackDeck.src) this.onBufferingChange?.(true);
    });
    this.fallbackDeck.addEventListener('canplay', () => {
      if (this.usingFallback) this.onBufferingChange?.(false);
    });
    this.fallbackDeck.addEventListener('playing', () => {
      if (this.usingFallback) this.onBufferingChange?.(false);
    });
    this.fallbackDeck.addEventListener('play', () => {
      if (this.usingFallback) syncNativeMediaState('playing');
    });
    this.fallbackDeck.addEventListener('pause', () => {
      if (this.usingFallback) {
        this.onBufferingChange?.(false);
        syncNativeMediaState('paused');
      }
    });
    this.fallbackDeck.addEventListener('timeupdate', () => {
      if (this.usingFallback) {
        this.onDeckTimeUpdate?.(
          this.fallbackDeck.currentTime,
          Number.isFinite(this.fallbackDeck.duration) ? this.fallbackDeck.duration : 0
        );
      }
    });
    this.fallbackDeck.addEventListener('ended', () => {
      if (this.usingFallback) {
        this.onBufferingChange?.(false);
        this.onDeckEnded?.();
      }
    });
    this.fallbackDeck.addEventListener('error', () => {
      if (this.usingFallback && this.fallbackDeck.src) {
        this.onBufferingChange?.(false);
        this.onDeckError?.('Unable to play remote audio stream');
      }
    });

    bindEvents(this.deckA, 'A');
    bindEvents(this.deckB, 'B');

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          this.resumeContextIfForeground();
        } else {
          this.settleCrossfadeForBackground();
          this.routeInterruptedPlaybackToDirectDeck();
        }
      });
    }
  }

  public setCallbacks(callbacks: {
    onTimeUpdate?: (time: number, duration: number) => void;
    onEnded?: () => void;
    onError?: (err: string) => void;
    onBufferingChange?: (buffering: boolean) => void;
  }) {
    this.onDeckTimeUpdate = callbacks.onTimeUpdate;
    this.onDeckEnded = callbacks.onEnded;
    this.onDeckError = callbacks.onError;
    this.onBufferingChange = callbacks.onBufferingChange;
  }

  /**
   * Releases an HTMLAudioElement cleanly so Chrome/WebView aborts any in-flight HTTP range download
   * and frees its media decoder immediately on track skip.
   */
  private releaseElement(el: HTMLAudioElement): void {
    try {
      el.pause();
      if (el.hasAttribute('src') || el.src) {
        el.removeAttribute('src');
        el.load();
      }
    } catch {
      // Ignore cleanup errors on unmounted media elements
    }
  }

  private async ensureContext(resumeForPlayback = false): Promise<AudioContext> {
    const canResume = typeof document === 'undefined' || document.visibilityState === 'visible';
    if (this.ctx) {
      if (
        resumeForPlayback &&
        canResume &&
        (this.ctx.state === 'suspended' || (this.ctx.state as string) === 'interrupted')
      ) {
        await Promise.race([
          this.ctx.resume().catch(() => {}),
          new Promise<void>((resolve) => window.setTimeout(resolve, 500)),
        ]);
      }
      return this.ctx;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    let ctx: AudioContext;
    try {
      ctx = new AudioCtx({ latencyHint: 'playback' });
    } catch {
      ctx = new AudioCtx();
    }
    this.ctx = ctx;
    ctx.onstatechange = () => this.routeInterruptedPlaybackToDirectDeck();

    // 1. Dual-Deck Sources, Transition Filters (Automix V2) & Crossfade Gains
    this.sourceA = ctx.createMediaElementSource(this.deckA);
    this.sourceB = ctx.createMediaElementSource(this.deckB);
    this.deckFilterA = ctx.createBiquadFilter();
    this.deckFilterB = ctx.createBiquadFilter();
    this.deckFilterA.type = 'lowpass';
    this.deckFilterA.frequency.value = 20000;
    this.deckFilterB.type = 'lowpass';
    this.deckFilterB.frequency.value = 20000;

    this.deckGainA = ctx.createGain();
    this.deckGainB = ctx.createGain();
    const normGain = this.getNormalizedDeckGain();
    this.deckGainA.gain.value = this.activeDeck === 'A' ? normGain : 0;
    this.deckGainB.gain.value = this.activeDeck === 'B' ? normGain : 0;
    this.currentDeckAGain = this.deckGainA.gain.value;
    this.currentDeckBGain = this.deckGainB.gain.value;

    const preEqBus = ctx.createGain();
    this.sourceA.connect(this.deckFilterA);
    this.sourceB.connect(this.deckFilterB);
    this.deckFilterA.connect(this.deckGainA);
    this.deckFilterB.connect(this.deckGainB);
    this.deckGainA.connect(preEqBus);
    this.deckGainB.connect(preEqBus);

    // 2. Clean Sub-Sonic HPF (28Hz) + Headroom-Compensated 10-Band Parametric Equalizer
    const subSonicHp = ctx.createBiquadFilter();
    subSonicHp.type = 'highpass';
    subSonicHp.frequency.value = 28;
    subSonicHp.Q.value = 0.7071;
    preEqBus.connect(subSonicHp);

    const sanitized = sanitizeEqGains(this.eqGains);
    this.preEqTrimGain = ctx.createGain();
    this.preEqTrimGain.gain.value = computePreEqHeadroomGain(sanitized, ctx);
    subSonicHp.connect(this.preEqTrimGain);

    this.eqNodes = EQ_FREQUENCIES.map((freq, idx) => {
      const filter = ctx.createBiquadFilter();
      filter.type = 'peaking';
      filter.frequency.value = freq;
      // Slightly broader Q on 500Hz-4kHz vocal range so Vocal Clarity sounds smooth & musical without ringing
      filter.Q.value = idx >= 4 && idx <= 7 ? 1.1 : 1.41;
      filter.gain.value = sanitized[idx] ?? 0;
      return filter;
    });

    let eqTail: AudioNode = this.preEqTrimGain;
    for (const node of this.eqNodes) {
      eqTail.connect(node);
      eqTail = node;
    }

    // 3. "Sing" Karaoke Mid-Side Vocal Canceller (Original & Band-Limited 150Hz–10kHz)
    const singSumNode = ctx.createGain();
    this.singDryGain = ctx.createGain();
    this.singCancelGain = ctx.createGain();
    this.singBassKeepGain = ctx.createGain();
    this.singBandPassGain = ctx.createGain();
    this.singFullPassGain = ctx.createGain();

    eqTail.connect(this.singDryGain);
    this.singDryGain.connect(singSumNode);

    // Band-limited vocal splitter feed (150 Hz .. 10 kHz) vs full-spectrum feed
    const vocalBandBus = ctx.createGain();
    const vocalHp = ctx.createBiquadFilter();
    vocalHp.type = 'highpass';
    vocalHp.frequency.value = 150;
    vocalHp.Q.value = 0.7071;
    const vocalLp = ctx.createBiquadFilter();
    vocalLp.type = 'lowpass';
    vocalLp.frequency.value = 10000;
    vocalLp.Q.value = 0.7071;

    eqTail.connect(vocalHp);
    vocalHp.connect(vocalLp);
    vocalLp.connect(this.singBandPassGain);
    this.singBandPassGain.connect(vocalBandBus);

    eqTail.connect(this.singFullPassGain);
    this.singFullPassGain.connect(vocalBandBus);

    const singSplitter = ctx.createChannelSplitter(2);
    const singMerger = ctx.createChannelMerger(2);
    const invertR = ctx.createGain();
    invertR.gain.value = -1;
    const invertL = ctx.createGain();
    invertL.gain.value = -1;

    vocalBandBus.connect(singSplitter);
    // Left output = L - R
    singSplitter.connect(singMerger, 0, 0);
    singSplitter.connect(invertR, 1);
    invertR.connect(singMerger, 0, 0);
    // Right output = R - L
    singSplitter.connect(singMerger, 1, 1);
    singSplitter.connect(invertL, 0);
    invertL.connect(singMerger, 0, 1);

    singMerger.connect(this.singCancelGain);
    this.singCancelGain.connect(singSumNode);

    // Sub (<150Hz) and Air (>10kHz) preservation paths for Band-Limited mode
    const bassFilter = ctx.createBiquadFilter();
    bassFilter.type = 'lowpass';
    bassFilter.frequency.value = 150;
    bassFilter.Q.value = 0.7071;
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'highpass';
    airFilter.frequency.value = 10000;
    airFilter.Q.value = 0.7071;

    eqTail.connect(bassFilter);
    bassFilter.connect(this.singBassKeepGain);
    eqTail.connect(airFilter);
    airFilter.connect(this.singBassKeepGain);
    this.singBassKeepGain.connect(singSumNode);

    this.applySingGains(this.singMode);

    // 4. Spatial / Atmos Wide Mode (Haas 12ms Delay + Algorithmic Convolver Reverb)
    const spatialSum = ctx.createGain();
    this.spatialDryGain = ctx.createGain();
    this.spatialHaasGain = ctx.createGain();
    this.spatialReverbGain = ctx.createGain();

    singSumNode.connect(this.spatialDryGain);
    this.spatialDryGain.connect(spatialSum);

    // Haas 12ms delay on side/right channel
    const haasSplitter = ctx.createChannelSplitter(2);
    const haasMerger = ctx.createChannelMerger(2);
    const haasDelay = ctx.createDelay(0.05);
    haasDelay.delayTime.value = 0.012; // 12ms Haas stereo expansion

    singSumNode.connect(haasSplitter);
    haasSplitter.connect(haasMerger, 0, 0);
    haasSplitter.connect(haasDelay, 1);
    haasDelay.connect(haasMerger, 0, 1);
    haasMerger.connect(this.spatialHaasGain);
    this.spatialHaasGain.connect(spatialSum);

    // Convolver stereo reverb tail
    const convolver = ctx.createConvolver();
    convolver.buffer = createImpulseResponse(ctx, 1.6, 3.2);
    // The reverb is only wired in while Spatial is on: a convolver left connected costs CPU on every
    // phone even at zero gain, which is a common cause of audio breaking up on mid-range devices.
    this.spatialConvolver = convolver;
    this.spatialSource = singSumNode;
    this.spatialConvolverLive = false;
    convolver.connect(this.spatialReverbGain);
    this.spatialReverbGain.connect(spatialSum);

    this.applySpatialGains(this.spatialEnabled);

    // 5. Studio Crystal Air-Shelf -> AnalyserNode -> Master Gain -> Transparent Safety Limiter -> Destination
    const crystalShelf = ctx.createBiquadFilter();
    crystalShelf.type = 'highshelf';
    crystalShelf.frequency.value = 10500;
    crystalShelf.gain.value = 0;

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.85;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.volume;

    // Gentle peak tamer (soft knee, moderate ratio) followed by a soft clipper, so peaks round off
    // smoothly instead of being squashed by a hard 20:1 limiter or hard-clipped at the output.
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = this.loudBoost ? -9 : -1;
    this.compressor.knee.value = this.loudBoost ? 8 : 2;
    this.compressor.ratio.value = this.loudBoost ? 4 : 3;
    this.compressor.attack.value = 0.005;
    this.compressor.release.value = this.loudBoost ? 0.12 : 0.2;

    const softClip = ctx.createWaveShaper();
    const curveSize = 4096;
    const curve = new Float32Array(curveSize);
    const kneeStart = 0.95;
    for (let i = 0; i < curveSize; i++) {
      const x = (i / (curveSize - 1)) * 2 - 1;
      const a = Math.abs(x);
      curve[i] = Math.sign(x) * (a <= kneeStart ? a : kneeStart + (1 - kneeStart) * Math.tanh((a - kneeStart) / (1 - kneeStart)));
    }
    softClip.curve = curve;
    softClip.oversample = '2x';

    spatialSum.connect(crystalShelf);
    crystalShelf.connect(this.analyser);
    this.analyser.connect(this.masterGain);
    this.masterGain.connect(this.compressor);
    this.compressor.connect(softClip);
    softClip.connect(ctx.destination);

    if (resumeForPlayback && canResume && ctx.state === 'suspended') {
      await Promise.race([
        ctx.resume().catch(() => {}),
        new Promise<void>((r) => setTimeout(r, 500)),
      ]);
    }

    return ctx;
  }

  private effectsWanted(): boolean {
    return this.crossfadeWanted || this.eqGains.some((g) => Math.abs(g) > 0.05) || this.spatialEnabled || this.singMode !== 'off';
  }

  /** An effect was switched on while the clean path is playing: move the current song into the effects graph. */
  private rehomeIfNeeded(): void {
    if (!this.cleanPathActive || !this.usingFallback || !this.effectsWanted()) return;
    const el = this.fallbackDeck;
    const src = el.currentSrc || el.src;
    if (!src) return;
    const resumeAt = el.currentTime;
    const wasPlaying = !el.paused;
    this.cleanPathActive = false;
    void this.loadAndPlay(src, wasPlaying)
      .then(() => {
        if (this.usingFallback) return;
        const active = this.getActiveElement();
        const seek = () => {
          try {
            active.currentTime = resumeAt;
          } catch {
            // not seekable yet
          }
        };
        if (active.readyState >= 1) seek();
        else active.addEventListener('loadedmetadata', seek, { once: true });
      })
      .catch(() => {});
  }

  /** The measured loudness of the playing song (YouTube's own figure, dB vs. its reference), or null when unknown. */
  private trackLoudnessDb: number | null = null;

  /**
   * "Loud & clear" level. With a measured figure each song is levelled to the same loudness (quiet songs lifted,
   * loud masters left alone or trimmed) plus a little makeup; without one a moderate fixed lift is used.
   * Same idea as normalising by the stream's loudness figure, not one heavy boost for every song.
   */
  private boostGain(): number {
    const db = this.trackLoudnessDb;
    if (db === null) return 1.5;
    return Math.max(0.7, Math.min(2.2, Math.pow(10, (3 - db) / 20)));
  }

  public setTrackLoudness(db: number | null): void {
    const next = db !== null && Number.isFinite(db) ? Math.max(-20, Math.min(20, db)) : null;
    if (next === this.trackLoudnessDb) return;
    this.trackLoudnessDb = next;
    if (this.loudBoost) {
      this.setLoudnessNormalization(this.loudnessNormalization);
      this.applyLiteParams();
    }
  }

  private getNormalizedDeckGain(): number {
    // Leave real digital headroom: loud masters + EQ + spatial otherwise hit the limiter and sound crushed.
    if (this.loudBoost) return this.boostGain();
    return this.loudnessNormalization ? 0.86 : 0.92;
  }

  private getDeck(which: 'A' | 'B'): HTMLAudioElement {
    return which === 'A' ? this.deckA : this.deckB;
  }

  private getActiveElement(): HTMLAudioElement {
    return this.getDeck(this.activeDeck);
  }

  private applyPlaybackProperties(el: HTMLAudioElement) {
    el.playbackRate = this.playbackRate;
    const withPitch = el as HTMLAudioElement & {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
      mozPreservesPitch?: boolean;
    };
    withPitch.preservesPitch = this.preservesPitch;
    withPitch.webkitPreservesPitch = this.preservesPitch;
    withPitch.mozPreservesPitch = this.preservesPitch;
  }

  private async loadFallbackDeck(
    audioUrl: string,
    autoplay: boolean,
    seq: number,
    signal?: AbortSignal,
    resumeAt = 0
  ): Promise<void> {
    if (signal?.aborted || seq !== this.loadSeq) return;
    this.usingFallback = true;
    this.releaseElement(this.deckA);
    this.releaseElement(this.deckB);
    this.releaseElement(this.fallbackDeck);
    this.fallbackDeck.preload = 'auto';
    this.fallbackDeck.src = audioUrl;
    this.fallbackDeck.volume = this.muted ? 0 : this.volume;
    this.applyPlaybackProperties(this.fallbackDeck);
    if (!autoplay) {
      this.onBufferingChange?.(false);
      return;
    }
    if (resumeAt > 0) {
      const seek = () => {
        if (this.usingFallback && seq === this.loadSeq && this.fallbackDeck.readyState >= 1) {
          const target = Number.isFinite(this.fallbackDeck.duration)
            ? Math.min(this.fallbackDeck.duration, resumeAt)
            : resumeAt;
          try {
            this.fallbackDeck.currentTime = Math.max(0, target);
          } catch {
            // Some remote streams do not support seeking until playback begins.
          }
        }
      };
      if (this.fallbackDeck.readyState >= 1) {
        seek();
      } else {
        await new Promise<void>((resolve) => {
          let timeout = 0;
          const seekAndContinue = () => {
            window.clearTimeout(timeout);
            this.fallbackDeck.removeEventListener('loadedmetadata', seekAndContinue);
            seek();
            resolve();
          };
          timeout = window.setTimeout(() => {
            this.fallbackDeck.removeEventListener('loadedmetadata', seekAndContinue);
            this.fallbackDeck.addEventListener('loadedmetadata', seek, { once: true });
            resolve();
          }, 300);
          this.fallbackDeck.addEventListener('loadedmetadata', seekAndContinue, { once: true });
        });
      }
    }
    await this.fallbackDeck.play();
    if (signal?.aborted || seq !== this.loadSeq) {
      this.releaseElement(this.fallbackDeck);
      return;
    }
    this.onBufferingChange?.(false);
  }

  public async loadAndPlay(audioUrl: string, autoplay = true, signal?: AbortSignal): Promise<void> {
    const seq = ++this.loadSeq;
    this.cancelCrossfade();
    this.usingFallback = false;
    this.releaseElement(this.fallbackDeck);

    const active = this.getActiveElement();
    const inactive = this.getDeck(this.activeDeck === 'A' ? 'B' : 'A');

    // Immediately tear down previous streams so Chromium aborts pending range downloads
    this.releaseElement(inactive);
    this.releaseElement(active);

    if (signal?.aborted || seq !== this.loadSeq) return;
    this.onBufferingChange?.(true);

    // Clean path: with no EQ, Spatial or Sing mode the song goes straight from the decoder to the
    // output, like a normal media player. Routing through Web Audio resamples and adds buffers, which on
    // Bluetooth earphones and car stereos is what makes the sound crackle and break up.
    this.cleanPathActive = false;
    if (!this.effectsWanted() && /^(https?:|blob:)/.test(audioUrl)) {
      this.cleanPathActive = true;
      if (this.loudBoost || this.liteCtx) this.ensureLiteChain();
      await this.loadFallbackDeck(audioUrl, autoplay, seq, signal);
      return;
    }

    let ctx: AudioContext;
    try {
      ctx = await this.ensureContext(autoplay);
    } catch (error) {
      if (signal?.aborted || seq !== this.loadSeq) return;
      if (audioUrl.startsWith('http://') || audioUrl.startsWith('https://') || audioUrl.startsWith('blob:')) {
        await this.loadFallbackDeck(audioUrl, autoplay, seq, signal);
        return;
      }
      this.onBufferingChange?.(false);
      throw error;
    }
    if (signal?.aborted || seq !== this.loadSeq) return;
    if (autoplay && ctx.state !== 'running') {
      await this.loadFallbackDeck(audioUrl, true, seq, signal);
      return;
    }

    if (this.deckGainA && this.deckGainB && this.ctx) {
      const now = this.ctx.currentTime;
      const norm = this.getNormalizedDeckGain();
      const gA = this.activeDeck === 'A' ? norm : 0;
      const gB = this.activeDeck === 'B' ? norm : 0;
      this.deckGainA.gain.setValueAtTime(gA, now);
      this.deckGainB.gain.setValueAtTime(gB, now);
      this.currentDeckAGain = gA;
      this.currentDeckBGain = gB;
    }

    if (this.deckFilterA && this.deckFilterB && this.ctx) {
      this.deckFilterA.type = 'lowpass';
      this.deckFilterA.frequency.setValueAtTime(20000, this.ctx.currentTime);
      this.deckFilterB.type = 'lowpass';
      this.deckFilterB.frequency.setValueAtTime(20000, this.ctx.currentTime);
    }

    active.preload = 'auto';
    active.src = audioUrl;
    this.applyPlaybackProperties(active);

    if (autoplay) {
      try {
        await active.play();
        if (signal?.aborted || seq !== this.loadSeq) {
          this.releaseElement(active);
          return;
        }
        this.onBufferingChange?.(false);
      } catch (err) {
        if (signal?.aborted || seq !== this.loadSeq) {
          this.releaseElement(active);
          return;
        }
        if (audioUrl.startsWith('http://') || audioUrl.startsWith('https://')) {
          this.usingFallback = true;
          this.releaseElement(active);
          this.fallbackDeck.preload = 'auto';
          this.fallbackDeck.src = audioUrl;
          this.fallbackDeck.volume = this.muted ? 0 : this.volume;
          this.applyPlaybackProperties(this.fallbackDeck);
          await this.fallbackDeck.play();
          if (signal?.aborted || seq !== this.loadSeq) {
            this.releaseElement(this.fallbackDeck);
            return;
          }
          this.onBufferingChange?.(false);
        } else {
          this.onBufferingChange?.(false);
          throw err;
        }
      }
    } else {
      this.onBufferingChange?.(false);
    }
  }

  public async crossfadeTo(
    nextAudioUrl: string,
    durationSeconds: number,
    signal?: AbortSignal
  ): Promise<void> {
    const seq = ++this.loadSeq;
    this.cancelCrossfade();
    // Automix is on: crossfading needs two decks inside the effects graph from here on.
    this.crossfadeWanted = true;
    this.cleanPathActive = false;
    if (this.usingFallback) {
      await this.loadAndPlay(nextAudioUrl, true, signal);
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      await this.loadAndPlay(nextAudioUrl, true, signal);
      return;
    }
    let ctx: AudioContext;
    try {
      ctx = await this.ensureContext(true);
    } catch {
      await this.loadAndPlay(nextAudioUrl, true, signal);
      return;
    }
    if (signal?.aborted || seq !== this.loadSeq) return;
    if (ctx.state !== 'running') {
      await this.loadAndPlay(nextAudioUrl, true, signal);
      return;
    }

    const outgoingId = this.activeDeck;
    const incomingId: 'A' | 'B' = outgoingId === 'A' ? 'B' : 'A';
    const outgoingEl = this.getDeck(outgoingId);
    const incomingEl = this.getDeck(incomingId);
    const outgoingGain = outgoingId === 'A' ? this.deckGainA : this.deckGainB;
    const incomingGain = incomingId === 'A' ? this.deckGainA : this.deckGainB;
    const outgoingFilter = outgoingId === 'A' ? this.deckFilterA : this.deckFilterB;
    const incomingFilter = incomingId === 'A' ? this.deckFilterA : this.deckFilterB;

    if (!outgoingGain || !incomingGain) {
      await this.loadAndPlay(nextAudioUrl, true, signal);
      return;
    }

    this.releaseElement(incomingEl);
    this.activeDeck = incomingId;
    this.isCrossfadingState = true;

    incomingEl.preload = 'auto';
    incomingEl.src = nextAudioUrl;
    this.applyPlaybackProperties(incomingEl);
    incomingGain.gain.setValueAtTime(0, ctx.currentTime);

    // Configure Automix V2 transition filters per style
    if (outgoingFilter && incomingFilter) {
      if (this.automixStyle === 'filterSweep') {
        outgoingFilter.type = 'lowpass';
        outgoingFilter.frequency.setValueAtTime(20000, ctx.currentTime);
        incomingFilter.type = 'highpass';
        incomingFilter.frequency.setValueAtTime(340, ctx.currentTime);
      } else if (this.automixStyle === 'bassSwap') {
        outgoingFilter.type = 'highpass';
        outgoingFilter.frequency.setValueAtTime(20, ctx.currentTime);
        incomingFilter.type = 'highpass';
        incomingFilter.frequency.setValueAtTime(220, ctx.currentTime);
      } else {
        outgoingFilter.type = 'lowpass';
        outgoingFilter.frequency.setValueAtTime(20000, ctx.currentTime);
        incomingFilter.type = 'lowpass';
        incomingFilter.frequency.setValueAtTime(20000, ctx.currentTime);
      }
    }

    try {
      await incomingEl.play();
      if (signal?.aborted || seq !== this.loadSeq) {
        this.releaseElement(incomingEl);
        this.isCrossfadingState = false;
        return;
      }
    } catch {
      this.isCrossfadingState = false;
      if (signal?.aborted || seq !== this.loadSeq) return;
      await this.loadAndPlay(nextAudioUrl, true, signal);
      return;
    }

    const totalSec = Math.max(1.0, durationSeconds);
    const totalMs = Math.round(totalSec * 1000);
    const norm = this.getNormalizedDeckGain();
    const audioNow = ctx.currentTime;

    // Schedule equal-power gain & sweep filters natively on the Web Audio hardware thread (zero setInterval jitter in background)
    const steps = 64;
    const outCurve = new Float32Array(steps);
    const inCurve = new Float32Array(steps);
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      const rawOut = Math.cos(t * 0.5 * Math.PI);
      const rawIn = Math.sin(t * 0.5 * Math.PI);
      const blendTrim = 1 / Math.sqrt(Math.max(1, rawOut + rawIn));
      outCurve[i] = rawOut * blendTrim * norm;
      inCurve[i] = rawIn * blendTrim * norm;
    }

    outgoingGain.gain.cancelScheduledValues(audioNow);
    incomingGain.gain.cancelScheduledValues(audioNow);
    try {
      outgoingGain.gain.setValueCurveAtTime(outCurve, audioNow, totalSec);
      incomingGain.gain.setValueCurveAtTime(inCurve, audioNow, totalSec);
    } catch {
      outgoingGain.gain.setValueAtTime(norm, audioNow);
      outgoingGain.gain.linearRampToValueAtTime(0, audioNow + totalSec);
      incomingGain.gain.setValueAtTime(0, audioNow);
      incomingGain.gain.linearRampToValueAtTime(norm, audioNow + totalSec);
    }

    if (outgoingFilter && incomingFilter) {
      outgoingFilter.frequency.cancelScheduledValues(audioNow);
      incomingFilter.frequency.cancelScheduledValues(audioNow);
      if (this.automixStyle === 'filterSweep') {
        outgoingFilter.frequency.setValueAtTime(20000, audioNow);
        outgoingFilter.frequency.exponentialRampToValueAtTime(420, audioNow + totalSec);
        incomingFilter.frequency.setValueAtTime(340, audioNow);
        incomingFilter.frequency.exponentialRampToValueAtTime(20, audioNow + totalSec);
      } else if (this.automixStyle === 'bassSwap') {
        outgoingFilter.frequency.setValueAtTime(20, audioNow);
        outgoingFilter.frequency.setValueAtTime(190, audioNow + totalSec * 0.45);
        incomingFilter.frequency.setValueAtTime(220, audioNow);
        incomingFilter.frequency.setValueAtTime(20, audioNow + totalSec * 0.5);
      }
    }

    this.currentDeckAGain = incomingId === 'A' ? norm : 0;
    this.currentDeckBGain = incomingId === 'B' ? norm : 0;

    const finishCrossfade = () => {
      this.releaseElement(outgoingEl);
      const doneAt = this.ctx ? this.ctx.currentTime : audioNow + totalSec;
      outgoingGain.gain.cancelScheduledValues(doneAt);
      incomingGain.gain.cancelScheduledValues(doneAt);
      outgoingGain.gain.setValueAtTime(0, doneAt);
      incomingGain.gain.setValueAtTime(norm, doneAt);
      if (outgoingFilter && incomingFilter) {
        outgoingFilter.frequency.cancelScheduledValues(doneAt);
        incomingFilter.frequency.cancelScheduledValues(doneAt);
        outgoingFilter.type = 'lowpass';
        outgoingFilter.frequency.setValueAtTime(20000, doneAt);
        incomingFilter.type = 'lowpass';
        incomingFilter.frequency.setValueAtTime(20000, doneAt);
      }
      this.currentDeckAGain = incomingId === 'A' ? norm : 0;
      this.currentDeckBGain = incomingId === 'B' ? norm : 0;
      this.crossfadeTimerId = null;
      this.isCrossfadingState = false;
    };

    this.crossfadeTimerId = window.setTimeout(finishCrossfade, totalMs + 60);
  }

  public cancelCrossfade() {
    if (this.crossfadeTimerId !== null) {
      window.clearTimeout(this.crossfadeTimerId);
      this.crossfadeTimerId = null;
    }
    if (this.ctx) {
      const now = this.ctx.currentTime;
      this.deckGainA?.gain.cancelScheduledValues(now);
      this.deckGainB?.gain.cancelScheduledValues(now);
      this.deckFilterA?.frequency.cancelScheduledValues(now);
      this.deckFilterB?.frequency.cancelScheduledValues(now);
    }
    this.isCrossfadingState = false;
  }

  public hasActiveSource(): boolean {
    const el = this.usingFallback ? this.fallbackDeck : this.getActiveElement();
    return Boolean(el.src);
  }

  /**
   * Pre-warms and resumes AudioContext on the earliest user pointer interaction so clicking Play
   * starts audio immediately without cold AudioContext construction delay.
   */
  public warmUp(): void {
    // The clean path needs no AudioContext; an idle one would only keep a second output stream open.
    if (!this.effectsWanted()) {
      // Plain player: only the small loud/clear chain is needed, created now while the tap is a user gesture.
      if (this.loudBoost) this.ensureLiteChain();
      return;
    }
    void this.ensureContext(true).catch(() => {});
  }

  /**
   * Loads a restored track URL onto the active deck WITHOUT auto-playing and seeks to `seekSeconds`
   * once metadata is ready, so reopened sessions immediately show and resume at the saved timestamp.
   */
  public prepareTrack(audioUrl: string, seekSeconds = 0): void {
    if (!audioUrl) return;
    this.cancelCrossfade();
    this.usingFallback = false;
    this.releaseElement(this.fallbackDeck);

    const active = this.getActiveElement();
    const inactive = this.getDeck(this.activeDeck === 'A' ? 'B' : 'A');
    this.releaseElement(inactive);
    this.releaseElement(active);

    active.preload = 'metadata';
    active.src = audioUrl;
    this.applyPlaybackProperties(active);
    if (seekSeconds > 0 && Number.isFinite(seekSeconds)) {
      const applySeek = () => {
        const max = Number.isFinite(active.duration) ? active.duration : seekSeconds;
        active.currentTime = Math.max(0, Math.min(max, seekSeconds));
      };
      if (active.readyState >= 1) {
        applySeek();
      } else {
        active.addEventListener('loadedmetadata', applySeek, { once: true });
      }
    }
  }

  public async play(): Promise<void> {
    if (this.usingFallback) {
      if (this.fallbackDeck.src) await this.fallbackDeck.play();
      return;
    }
    const restored = this.getActiveElement();
    if (!this.effectsWanted() && restored.src && /^(https?:|blob:)/.test(restored.src)) {
      this.cleanPathActive = true;
      if (this.loudBoost || this.liteCtx) this.ensureLiteChain();
      await this.loadFallbackDeck(restored.src, true, ++this.loadSeq, undefined, restored.currentTime);
      return;
    }
    const ctx = await this.ensureContext(true);
    if (ctx.state !== 'running') {
      const active = this.getActiveElement();
      if (active.src) {
        await this.loadFallbackDeck(active.src, true, ++this.loadSeq, undefined, active.currentTime);
      }
      return;
    }
    const el = this.getActiveElement();
    if (el.src) {
      await el.play();
    }
  }

  public pause(): void {
    this.deckA.pause();
    this.deckB.pause();
    this.fallbackDeck.pause();
    this.onBufferingChange?.(false);
  }

  public stopAll(): void {
    ++this.loadSeq;
    this.cancelCrossfade();
    this.usingFallback = false;
    this.releaseElement(this.deckA);
    this.releaseElement(this.deckB);
    this.releaseElement(this.fallbackDeck);
    this.onBufferingChange?.(false);
  }

  public seek(seconds: number): void {
    const el = this.usingFallback ? this.fallbackDeck : this.getActiveElement();
    if (el.src && Number.isFinite(seconds)) {
      const max = Number.isFinite(el.duration) ? el.duration : seconds;
      el.currentTime = Math.max(0, Math.min(max, seconds));
    }
  }

  public getCurrentTime(): number {
    const el = this.usingFallback ? this.fallbackDeck : this.getActiveElement();
    return el.currentTime || 0;
  }

  public getDuration(): number {
    const el = this.usingFallback ? this.fallbackDeck : this.getActiveElement();
    const d = el.duration;
    return Number.isFinite(d) ? d : 0;
  }

  public setVolume(vol: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, vol));
    this.muted = muted;
    this.fallbackDeck.volume = muted ? 0 : this.volume;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  public setPlaybackRate(rate: number, preservesPitch: boolean): void {
    this.playbackRate = Math.max(0.5, Math.min(2.0, rate));
    this.preservesPitch = preservesPitch;
    this.applyPlaybackProperties(this.deckA);
    this.applyPlaybackProperties(this.deckB);
    this.applyPlaybackProperties(this.fallbackDeck);
  }

  public setEqGains(gains: number[]): void {
    const sanitized = sanitizeEqGains(gains);
    this.eqGains = sanitized;
    this.rehomeIfNeeded();
    if (this.ctx) {
      const now = this.ctx.currentTime;
      if (this.preEqTrimGain) {
        const trim = computePreEqHeadroomGain(sanitized, this.ctx);
        this.preEqTrimGain.gain.cancelScheduledValues(now);
        this.preEqTrimGain.gain.setTargetAtTime(trim, now, 0.025);
      }
      this.eqNodes.forEach((node, i) => {
        const g = sanitized[i] ?? 0;
        node.gain.cancelScheduledValues(now);
        node.gain.setTargetAtTime(g, now, 0.025);
      });
    }
  }

  public getEqBands(): EqBand[] {
    return EQ_FREQUENCIES.map((freq, idx) => ({
      frequency: freq,
      label: EQ_LABELS[idx],
      gain: this.eqGains[idx] ?? 0,
    }));
  }

  private applySingGains(mode: SingMode) {
    if (
      !this.ctx ||
      !this.singDryGain ||
      !this.singCancelGain ||
      !this.singBassKeepGain ||
      !this.singBandPassGain ||
      !this.singFullPassGain
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    const isBandLimited = this.singMethod === 'bandLimited';
    this.singBandPassGain.gain.setTargetAtTime(isBandLimited ? 1.0 : 0.0, now, 0.02);
    this.singFullPassGain.gain.setTargetAtTime(isBandLimited ? 0.0 : 1.0, now, 0.02);

    if (mode === 'off') {
      this.singDryGain.gain.setTargetAtTime(1.0, now, 0.025);
      this.singCancelGain.gain.setTargetAtTime(0.0, now, 0.025);
      this.singBassKeepGain.gain.setTargetAtTime(0.0, now, 0.025);
    } else if (mode === 'soft') {
      this.singDryGain.gain.setTargetAtTime(0.32, now, 0.025);
      this.singCancelGain.gain.setTargetAtTime(0.68, now, 0.025);
      this.singBassKeepGain.gain.setTargetAtTime(isBandLimited ? 0.68 : 0.25, now, 0.025);
    } else {
      // Pure center cancellation (L - R, R - L) — band-limited keeps <150Hz kick/bass & >10kHz air
      this.singDryGain.gain.setTargetAtTime(0.0, now, 0.025);
      this.singCancelGain.gain.setTargetAtTime(1.0, now, 0.025);
      this.singBassKeepGain.gain.setTargetAtTime(isBandLimited ? 0.92 : 0.0, now, 0.025);
    }
  }

  public setSingMode(mode: SingMode): void {
    this.singMode = mode;
    this.rehomeIfNeeded();
    this.applySingGains(mode);
  }

  public setSingMethod(method: SingMethod): void {
    this.singMethod = method;
    this.applySingGains(this.singMode);
  }

  public setAutomixStyle(style: AutomixStyle): void {
    this.automixStyle = style;
  }

  /**
   * Small, cheap chain for the plain player: element -> gain -> compressor -> limiter -> output.
   * It is the full effects graph minus everything that costs CPU (analyser, EQ, spatial, sing filters),
   * which keeps the sound steady on Bluetooth and car stereos while still being loud and clean.
   */
  private ensureLiteChain(): void {
    if (this.liteCtx) {
      if (this.liteCtx.state === 'suspended') void this.liteCtx.resume().catch(() => {});
      this.applyLiteParams();
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    try {
      const ctx = new AudioCtx({ latencyHint: 'playback' });
      const source = ctx.createMediaElementSource(this.fallbackDeck);
      const gain = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      const limiter = ctx.createDynamicsCompressor();
      comp.attack.value = 0.005;
      limiter.threshold.value = -1.5;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.1;
      source.connect(gain);
      gain.connect(comp);
      comp.connect(limiter);
      limiter.connect(ctx.destination);
      ctx.onstatechange = () => {
        if (ctx.state !== 'running') void ctx.resume().catch(() => {});
      };
      this.liteCtx = ctx;
      this.liteGain = gain;
      this.liteComp = comp;
      this.liteLimiter = limiter;
      this.applyLiteParams();
      void ctx.resume().catch(() => {});
    } catch {
      this.liteCtx = null;
    }
  }

  private applyLiteParams(): void {
    if (!this.liteCtx || !this.liteGain || !this.liteComp || !this.liteLimiter) return;
    const now = this.liteCtx.currentTime;
    const on = this.loudBoost;
    this.liteGain.gain.setTargetAtTime(on ? this.boostGain() : 1, now, 0.08);
    this.liteComp.threshold.setTargetAtTime(on ? -14 : 0, now, 0.05);
    this.liteComp.knee.setTargetAtTime(on ? 12 : 0, now, 0.05);
    this.liteComp.ratio.setTargetAtTime(on ? 2.5 : 1, now, 0.05);
    this.liteComp.release.setTargetAtTime(on ? 0.12 : 0.25, now, 0.05);
    this.liteLimiter.threshold.setTargetAtTime(on ? -1.5 : 0, now, 0.05);
    this.liteLimiter.ratio.setTargetAtTime(on ? 20 : 1, now, 0.05);
  }

  /** Louder, denser sound: +5.6 dB of gain into a firmer compressor, then the soft-clip catches the rest. */
  public setLoudBoost(enabled: boolean): void {
    this.loudBoost = enabled;
    if (this.ctx && this.compressor) {
      const now = this.ctx.currentTime;
      this.compressor.threshold.setTargetAtTime(enabled ? -14 : -1, now, 0.05);
      this.compressor.knee.setTargetAtTime(enabled ? 12 : 2, now, 0.05);
      this.compressor.ratio.setTargetAtTime(enabled ? 2.5 : 3, now, 0.05);
      this.compressor.release.setTargetAtTime(enabled ? 0.12 : 0.2, now, 0.05);
    }
    this.setLoudnessNormalization(this.loudnessNormalization);
    if (this.usingFallback || this.liteCtx) {
      if (enabled || this.liteCtx) this.ensureLiteChain();
    }
  }

  public setLoudnessNormalization(enabled: boolean): void {
    this.loudnessNormalization = enabled;
    if (this.ctx && this.deckGainA && this.deckGainB && !this.isCrossfadingState) {
      const norm = this.getNormalizedDeckGain();
      const now = this.ctx.currentTime;
      const gA = this.activeDeck === 'A' ? norm : 0;
      const gB = this.activeDeck === 'B' ? norm : 0;
      this.deckGainA.gain.setTargetAtTime(gA, now, 0.03);
      this.deckGainB.gain.setTargetAtTime(gB, now, 0.03);
      this.currentDeckAGain = gA;
      this.currentDeckBGain = gB;
    }
  }

  private applySpatialGains(enabled: boolean) {
    if (!this.ctx || !this.spatialDryGain || !this.spatialHaasGain || !this.spatialReverbGain) return;
    const now = this.ctx.currentTime;
    if (this.spatialConvolver && this.spatialSource) {
      if (this.convolverDetachTimer !== null) {
        window.clearTimeout(this.convolverDetachTimer);
        this.convolverDetachTimer = null;
      }
      if (enabled && !this.spatialConvolverLive) {
        this.spatialSource.connect(this.spatialConvolver);
        this.spatialConvolverLive = true;
      } else if (!enabled && this.spatialConvolverLive) {
        this.convolverDetachTimer = window.setTimeout(() => {
          this.convolverDetachTimer = null;
          if (this.spatialConvolverLive && this.spatialConvolver && this.spatialSource) {
            try {
              this.spatialSource.disconnect(this.spatialConvolver);
            } catch {
              // already disconnected
            }
            this.spatialConvolverLive = false;
          }
        }, 300);
      }
    }
    if (enabled) {
      // Sums to ~1.0 (was 1.37): the wide mode keeps the same loudness instead of pushing into the limiter.
      this.spatialDryGain.gain.setTargetAtTime(0.62, now, 0.03);
      this.spatialHaasGain.gain.setTargetAtTime(0.28, now, 0.03);
      this.spatialReverbGain.gain.setTargetAtTime(0.1, now, 0.03);
    } else {
      this.spatialDryGain.gain.setTargetAtTime(1.0, now, 0.03);
      this.spatialHaasGain.gain.setTargetAtTime(0.0, now, 0.03);
      this.spatialReverbGain.gain.setTargetAtTime(0.0, now, 0.03);
    }
  }

  public setSpatialEnabled(enabled: boolean): void {
    this.spatialEnabled = enabled;
    this.applySpatialGains(enabled);
    this.rehomeIfNeeded();
  }

  /** For the diagnostics screen: which route the current song takes to the speakers. */
  public getPathInfo(): { path: 'plain' | 'loud' | 'effects'; contextState: string; streamSeconds: number; host: string } {
    const el = this.usingFallback ? this.fallbackDeck : this.getActiveElement();
    let host = '';
    try {
      host = el.currentSrc ? new URL(el.currentSrc).host : '';
    } catch {
      host = '';
    }
    const path = this.usingFallback ? (this.loudBoost && this.liteCtx ? 'loud' : 'plain') : 'effects';
    const ctx = this.usingFallback ? this.liteCtx : this.ctx;
    return {
      path,
      contextState: ctx ? ctx.state : 'none',
      streamSeconds: Number.isFinite(el.duration) ? Math.round(el.duration) : 0,
      host,
    };
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  public isUsingFallbackMode(): boolean {
    return this.usingFallback;
  }

  public isCrossfading(): boolean {
    return this.isCrossfadingState;
  }

  /**
   * Subtle tactile click sound for the Classipod click wheel using Web Audio oscillator burst.
   */
  public playWheelClick(): void {
    void this.ensureContext()
      .then((ctx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(1150, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(320, ctx.currentTime + 0.015);
        gain.gain.setValueAtTime(0.045, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.018);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.02);
      })
      .catch(() => {});
  }

  public getTelemetry(track?: {
    bitrateKbps: number;
    format: string;
    sampleRate: number;
  }): SignalTelemetry {
    const eqActive = this.eqGains.some((g) => Math.abs(g) > 0.05);
    return {
      sampleRate: this.ctx?.sampleRate ?? 48000,
      channelCount: this.ctx?.destination.channelCount ?? 2,
      baseLatencyMs: this.ctx?.baseLatency ? Math.round(this.ctx.baseLatency * 10000) / 10 : 5.3,
      activeDeck: this.activeDeck,
      deckAGain: this.currentDeckAGain,
      deckBGain: this.currentDeckBGain,
      isCrossfading: this.isCrossfadingState,
      compressorReductionDb: this.compressor ? Math.round(this.compressor.reduction * 10) / 10 : 0,
      eqActive,
      eqGains: [...this.eqGains],
      singMode: this.singMode,
      singMethod: this.singMethod,
      automixStyle: this.automixStyle,
      loudnessNormalization: this.loudnessNormalization,
      spatialEnabled: this.spatialEnabled,
      playbackRate: this.playbackRate,
      preservesPitch: this.preservesPitch,
      trackBitrateKbps: track?.bitrateKbps ?? 0,
      trackFormat: track?.format ?? '—',
      trackSampleRate: track?.sampleRate ?? 44100,
      contextState: this.ctx?.state ?? 'uninitialized',
    };
  }
}

export const dspPipeline = new SrnDspPipeline();
