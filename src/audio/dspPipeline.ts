import { AutomixStyle, EqBand, EqPresetName, SignalTelemetry, SingMethod, SingMode } from '../types/music';

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;
export const EQ_LABELS = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'] as const;

export const EQ_PRESETS: Record<Exclude<EqPresetName, 'Custom'>, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass Boost': [6.5, 5.5, 4, 2, 0.5, 0, 0.5, 1.2, 1.5, 1.0],
  'Vocal Clarity': [-1.0, -0.5, 0, 0.5, 1.8, 3.4, 4.2, 3.8, 2.6, 1.8],
  Treble: [0, 0, 0, 0, 0.5, 1.5, 2.8, 4.2, 5.5, 6.5],
  Club: [5, 4.5, 2.5, 0.5, -0.5, 0.5, 2.2, 3.5, 4.5, 3.2],
};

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
  private activeDeck: 'A' | 'B' = 'A';
  private crossfadeOutgoingDeck: 'A' | 'B' | null = null;
  private pendingSeekSeconds: number | null = null;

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
  private spatialEnabled = false;

  private analyser: AnalyserNode | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  private crossfadeTimerId: number | null = null;
  private isCrossfadingState = false;
  private wantPlaying = false;
  private handoffInFlight = false;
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
  private fallbackHandledSeq = -1;
  private noCorsHosts = new Set<string>();

  private extractHost(url: string): string {
    try {
      return new URL(url).hostname.toLowerCase();
    } catch {
      return '';
    }
  }

  private seekElementWhenReady(el: HTMLAudioElement, seconds: number, onDone?: () => void): void {
    if (!Number.isFinite(seconds) || seconds <= 0) {
      onDone?.();
      return;
    }

    const apply = () => {
      try {
        const max = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : seconds;
        el.currentTime = Math.max(0, Math.min(max, seconds));
      } catch {
        // Ignore seek errors on unseekable streams
      }
      onDone?.();
    };

    if (el.readyState >= 1) {
      apply();
      return;
    }

    el.addEventListener('loadedmetadata', apply, { once: true });
  }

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
    this.crossfadeOutgoingDeck = null;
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
      this.handoffInFlight ||
      !this.wantPlaying ||
      !this.ctx ||
      this.ctx.state === 'running'
    ) {
      return;
    }

    this.settleCrossfadeForBackground();
    const active = this.getActiveElement();
    if (!active.src || active.paused) return;

    const sourceUrl = active.currentSrc || active.src;
    const resumeAt = active.currentTime;
    const seqAtStart = this.loadSeq;
    this.handoffInFlight = true;

    this.releaseElement(this.fallbackDeck);
    this.fallbackDeck.preload = 'auto';
    this.fallbackDeck.src = sourceUrl;
    this.fallbackDeck.volume = this.muted ? 0 : this.volume;
    this.applyPlaybackProperties(this.fallbackDeck);

    const startPlay = () => {
      if (
        !this.wantPlaying ||
        seqAtStart !== this.loadSeq ||
        this.fallbackDeck.src !== sourceUrl
      ) {
        this.handoffInFlight = false;
        this.releaseElement(this.fallbackDeck);
        return;
      }
      void this.fallbackDeck
        .play()
        .then(() => {
          if (seqAtStart !== this.loadSeq || !this.wantPlaying) {
            this.releaseElement(this.fallbackDeck);
            this.handoffInFlight = false;
            return;
          }
          // Swap seamlessly only AFTER fallbackDeck has buffered and started playing
          this.usingFallback = true;
          this.releaseElement(this.deckA);
          this.releaseElement(this.deckB);
          this.handoffInFlight = false;
          this.onBufferingChange?.(false);
        })
        .catch(() => {
          this.handoffInFlight = false;
          this.releaseElement(this.fallbackDeck);
        });
    };

    if (resumeAt > 0) {
      this.seekElementWhenReady(this.fallbackDeck, resumeAt, startPlay);
    } else {
      startPlay();
    }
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
        if (!this.usingFallback && this.activeDeck === id && !this.isCrossfadingState && !this.handoffInFlight) {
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
        // Ignore end events from outgoing deck during an active crossfade
        if (!this.usingFallback && this.activeDeck === id && this.crossfadeOutgoingDeck !== id) {
          this.wantPlaying = false;
          this.onBufferingChange?.(false);
          this.onDeckEnded?.();
        }
      });
      deck.addEventListener('error', () => {
        const curSrc = deck.getAttribute('src') || deck.src || '';
        const seqAtError = this.loadSeq;
        if (!this.usingFallback && this.activeDeck === id && curSrc) {
          if (curSrc.startsWith('http://') || curSrc.startsWith('https://')) {
            const host = this.extractHost(curSrc);
            if (host) this.noCorsHosts.add(host);
            if (this.fallbackHandledSeq === seqAtError) return;
            this.fallbackHandledSeq = seqAtError;
            void this.loadFallbackDeck(curSrc, true, seqAtError).catch(() => {
              if (seqAtError === this.loadSeq) {
                this.onBufferingChange?.(false);
                this.onDeckError?.('Unable to play remote audio stream');
              }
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
        this.wantPlaying = false;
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
          if (this.wantPlaying && this.ctx && this.ctx.state !== 'running') {
            this.routeInterruptedPlaybackToDirectDeck();
          } else if (this.wantPlaying) {
            window.setTimeout(() => {
              if (
                document.visibilityState !== 'visible' &&
                this.wantPlaying &&
                this.ctx &&
                this.ctx.state !== 'running'
              ) {
                this.routeInterruptedPlaybackToDirectDeck();
              }
            }, 350);
          }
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
          new Promise<void>((resolve) => window.setTimeout(resolve, 80)),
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
    singSplitter.connect(singMerger, 0, 0);
    singSplitter.connect(invertR, 1);
    invertR.connect(singMerger, 0, 0);
    singSplitter.connect(singMerger, 1, 1);
    singSplitter.connect(invertL, 0);
    invertL.connect(singMerger, 0, 1);

    singMerger.connect(this.singCancelGain);
    this.singCancelGain.connect(singSumNode);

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

    const haasSplitter = ctx.createChannelSplitter(2);
    const haasMerger = ctx.createChannelMerger(2);
    const haasDelay = ctx.createDelay(0.05);
    haasDelay.delayTime.value = 0.012;

    singSumNode.connect(haasSplitter);
    haasSplitter.connect(haasMerger, 0, 0);
    haasSplitter.connect(haasDelay, 1);
    haasDelay.connect(haasMerger, 0, 1);
    haasMerger.connect(this.spatialHaasGain);
    this.spatialHaasGain.connect(spatialSum);

    const convolver = ctx.createConvolver();
    convolver.buffer = createImpulseResponse(ctx, 1.6, 3.2);
    singSumNode.connect(convolver);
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

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -4;
    this.compressor.knee.value = 0;
    this.compressor.ratio.value = 20;
    this.compressor.attack.value = 0.003;
    this.compressor.release.value = 0.12;

    spatialSum.connect(crystalShelf);
    crystalShelf.connect(this.analyser);
    this.analyser.connect(this.masterGain);
    this.masterGain.connect(this.compressor);
    this.compressor.connect(ctx.destination);

    if (resumeForPlayback && canResume && ctx.state === 'suspended') {
      await Promise.race([
        ctx.resume().catch(() => {}),
        new Promise<void>((r) => setTimeout(r, 80)),
      ]);
    }

    return ctx;
  }

  private getNormalizedDeckGain(): number {
    return this.loudnessNormalization ? 0.9 : 0.98;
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
      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve();
        };
        const timer = window.setTimeout(finish, 350);
        this.seekElementWhenReady(this.fallbackDeck, resumeAt, finish);
      });
    }
    if (signal?.aborted || seq !== this.loadSeq) {
      this.releaseElement(this.fallbackDeck);
      return;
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
    this.fallbackHandledSeq = -1;
    this.handoffInFlight = false;
    this.wantPlaying = autoplay;
    this.pendingSeekSeconds = null;
    this.cancelCrossfade();
    this.usingFallback = false;
    this.releaseElement(this.fallbackDeck);

    const active = this.getActiveElement();
    const inactive = this.getDeck(this.activeDeck === 'A' ? 'B' : 'A');

    this.releaseElement(inactive);
    this.releaseElement(active);

    if (signal?.aborted || seq !== this.loadSeq) return;
    this.onBufferingChange?.(true);

    const host = this.extractHost(audioUrl);
    if (
      host &&
      this.noCorsHosts.has(host) &&
      (audioUrl.startsWith('http://') || audioUrl.startsWith('https://'))
    ) {
      this.fallbackHandledSeq = seq;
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
    active.currentTime = 0;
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
          if (host) this.noCorsHosts.add(host);
          if (this.fallbackHandledSeq === seq) return;
          this.fallbackHandledSeq = seq;
          await this.loadFallbackDeck(audioUrl, true, seq, signal);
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
    this.fallbackHandledSeq = -1;
    this.pendingSeekSeconds = null;
    this.cancelCrossfade();
    const host = this.extractHost(nextAudioUrl);
    if (this.usingFallback || (host && this.noCorsHosts.has(host))) {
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
    this.crossfadeOutgoingDeck = outgoingId;
    this.isCrossfadingState = true;

    incomingEl.preload = 'auto';
    incomingEl.src = nextAudioUrl;
    incomingEl.currentTime = 0;
    this.applyPlaybackProperties(incomingEl);
    incomingGain.gain.setValueAtTime(0, ctx.currentTime);

    if (outgoingFilter && incomingFilter) {
      if (this.automixStyle === 'filterSweep') {
        outgoingFilter.type = 'lowpass';
        outgoingFilter.frequency.setValueAtTime(20000, ctx.currentTime);
        incomingFilter.type = 'highpass';
        incomingFilter.frequency.setValueAtTime(340, ctx.currentTime);
      } else if (this.automixStyle === 'bassSwap') {
        outgoingFilter.type = 'lowpass';
        outgoingFilter.frequency.setValueAtTime(20000, ctx.currentTime);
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
        this.crossfadeOutgoingDeck = null;
        this.isCrossfadingState = false;
        return;
      }
    } catch {
      this.crossfadeOutgoingDeck = null;
      this.isCrossfadingState = false;
      if (signal?.aborted || seq !== this.loadSeq) return;
      if (nextAudioUrl.startsWith('http://') || nextAudioUrl.startsWith('https://')) {
        if (host) this.noCorsHosts.add(host);
        await this.loadAndPlay(nextAudioUrl, true, signal);
      }
      return;
    }

    const totalSec = Math.max(1.0, durationSeconds);
    const totalMs = Math.round(totalSec * 1000);
    const norm = this.getNormalizedDeckGain();
    const audioNow = ctx.currentTime;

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
        outgoingFilter.frequency.setValueAtTime(20000, audioNow);
        outgoingFilter.frequency.exponentialRampToValueAtTime(220, audioNow + totalSec * 0.5);
        incomingFilter.frequency.setValueAtTime(220, audioNow + totalSec * 0.45);
        incomingFilter.frequency.exponentialRampToValueAtTime(20, audioNow + totalSec);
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
      this.crossfadeOutgoingDeck = null;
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
    this.crossfadeOutgoingDeck = null;
    this.isCrossfadingState = false;
  }

  public hasActiveSource(): boolean {
    const el = this.usingFallback ? this.fallbackDeck : this.getActiveElement();
    return Boolean(el.src);
  }

  public warmUp(): void {
    void this.ensureContext(true).catch(() => {});
  }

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
      this.pendingSeekSeconds = seekSeconds;
      this.seekElementWhenReady(active, seekSeconds, () => {
        if (active.readyState >= 1) {
          this.pendingSeekSeconds = null;
        }
      });
    } else {
      this.pendingSeekSeconds = null;
    }
  }

  public async play(): Promise<void> {
    this.wantPlaying = true;
    if (this.usingFallback) {
      if (this.fallbackDeck.src) await this.fallbackDeck.play();
      return;
    }
    const active = this.getActiveElement();
    const resumeTarget =
      active.currentTime > 0 ? active.currentTime : (this.pendingSeekSeconds ?? 0);

    const ctx = await this.ensureContext(true);
    if (ctx.state !== 'running') {
      if (active.src) {
        this.pendingSeekSeconds = null;
        await this.loadFallbackDeck(active.src, true, ++this.loadSeq, undefined, resumeTarget);
      }
      return;
    }
    if (active.src) {
      if (this.pendingSeekSeconds !== null && active.currentTime === 0) {
        const target = this.pendingSeekSeconds;
        this.pendingSeekSeconds = null;
        this.seekElementWhenReady(active, target);
      }
      await active.play();
    }
  }

  public pause(): void {
    this.wantPlaying = false;
    this.handoffInFlight = false;
    this.deckA.pause();
    this.deckB.pause();
    this.fallbackDeck.pause();
    this.onBufferingChange?.(false);
  }

  public stopAll(): void {
    ++this.loadSeq;
    this.wantPlaying = false;
    this.handoffInFlight = false;
    this.pendingSeekSeconds = null;
    this.cancelCrossfade();
    this.usingFallback = false;
    this.releaseElement(this.deckA);
    this.releaseElement(this.deckB);
    this.releaseElement(this.fallbackDeck);
    this.onBufferingChange?.(false);
  }

  public seek(seconds: number): void {
    this.pendingSeekSeconds = null;
    const el = this.usingFallback ? this.fallbackDeck : this.getActiveElement();
    if (el.src && Number.isFinite(seconds)) {
      this.seekElementWhenReady(el, seconds);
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
      this.singDryGain.gain.setTargetAtTime(0.0, now, 0.025);
      this.singCancelGain.gain.setTargetAtTime(1.0, now, 0.025);
      this.singBassKeepGain.gain.setTargetAtTime(isBandLimited ? 0.92 : 0.0, now, 0.025);
    }
  }

  public setSingMode(mode: SingMode): void {
    this.singMode = mode;
    this.applySingGains(mode);
  }

  public setSingMethod(method: SingMethod): void {
    this.singMethod = method;
    this.applySingGains(this.singMode);
  }

  public setAutomixStyle(style: AutomixStyle): void {
    this.automixStyle = style;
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
    if (enabled) {
      this.spatialDryGain.gain.setTargetAtTime(0.68, now, 0.03);
      this.spatialHaasGain.gain.setTargetAtTime(0.45, now, 0.03);
      this.spatialReverbGain.gain.setTargetAtTime(0.24, now, 0.03);
    } else {
      this.spatialDryGain.gain.setTargetAtTime(1.0, now, 0.03);
      this.spatialHaasGain.gain.setTargetAtTime(0.0, now, 0.03);
      this.spatialReverbGain.gain.setTargetAtTime(0.0, now, 0.03);
    }
  }

  public setSpatialEnabled(enabled: boolean): void {
    this.spatialEnabled = enabled;
    this.applySpatialGains(enabled);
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
import { AutomixStyle, EqBand, EqPresetName, SignalTelemetry, SingMethod, SingMode } from '../types/music';

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;
export const EQ_LABELS = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'] as const;

export const EQ_PRESETS: Record<Exclude<EqPresetName, 'Custom'>, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass Boost': [6.5, 5.5, 4, 2, 0.5, 0, 0.5, 1.2, 1.5, 1.0],
  'Vocal Clarity': [-1.0, -0.5, 0, 0.5, 1.8, 3.4, 4.2, 3.8, 2.6, 1.8],
  Treble: [0, 0, 0, 0, 0.5, 1.5, 2.8, 4.2, 5.5, 6.5],
  Club: [5, 4.5, 2.5, 0.5, -0.5, 0.5, 2.2, 3.5, 4.5, 3.2],
};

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

  // FIX: reuse a single filter node instead of allocating 10 new nodes on every EQ slider tick
  const filter = ctx.createBiquadFilter();
  filter.type = 'peaking';
  for (let i = 0; i < EQ_FREQUENCIES.length; i++) {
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
  private activeDeck: 'A' | 'B' = 'A';
  private crossfadeOutgoingDeck: 'A' | 'B' | null = null;
  private pendingSeekSeconds: number | null = null;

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
  private spatialEnabled = false;

  private analyser: AnalyserNode | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  private crossfadeTimerId: number | null = null;
  private isCrossfadingState = false;
  private wantPlaying = false;
  private handoffInFlight = false;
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
  private fallbackHandledSeq = -1;
  private noCorsHosts = new Set<string>();

  private extractHost(url: string): string {
    try {
      return new URL(url).hostname.toLowerCase();
    } catch {
      return '';
    }
  }

  private seekElementWhenReady(el: HTMLAudioElement, seconds: number, onDone?: () => void): void {
    // FIX: allow seeking to 0 (restart / scrub to start). Only reject negative / non-finite values.
    if (!Number.isFinite(seconds) || seconds < 0) {
      onDone?.();
      return;
    }

    const apply = () => {
      try {
        const max = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : seconds;
        el.currentTime = Math.max(0, Math.min(max, seconds));
      } catch {
        // Ignore seek errors on unseekable streams
      }
      onDone?.();
    };

    if (el.readyState >= 1) {
      apply();
      return;
    }

    el.addEventListener('loadedmetadata', apply, { once: true });
  }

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
    this.crossfadeOutgoingDeck = null;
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
      this.handoffInFlight ||
      !this.wantPlaying ||
      !this.ctx ||
      this.ctx.state === 'running'
    ) {
      return;
    }

    this.settleCrossfadeForBackground();
    const active = this.getActiveElement();
    if (!active.src || active.paused) return;

    const sourceUrl = active.currentSrc || active.src;
    const resumeAt = active.currentTime;
    const seqAtStart = this.loadSeq;
    this.handoffInFlight = true;

    this.releaseElement(this.fallbackDeck);
    this.fallbackDeck.preload = 'auto';
    this.fallbackDeck.src = sourceUrl;
    this.fallbackDeck.volume = this.muted ? 0 : this.volume;
    this.applyPlaybackProperties(this.fallbackDeck);

    const startPlay = () => {
      if (
        !this.wantPlaying ||
        seqAtStart !== this.loadSeq ||
        this.fallbackDeck.src !== sourceUrl
      ) {
        this.handoffInFlight = false;
        this.releaseElement(this.fallbackDeck);
        return;
      }
      void this.fallbackDeck
        .play()
        .then(() => {
          if (seqAtStart !== this.loadSeq || !this.wantPlaying) {
            this.releaseElement(this.fallbackDeck);
            this.handoffInFlight = false;
            return;
          }
          // Swap seamlessly only AFTER fallbackDeck has buffered and started playing
          this.usingFallback = true;
          this.releaseElement(this.deckA);
          this.releaseElement(this.deckB);
          this.handoffInFlight = false;
          this.onBufferingChange?.(false);
        })
        .catch(() => {
          this.handoffInFlight = false;
          this.releaseElement(this.fallbackDeck);
        });
    };

    if (resumeAt > 0) {
      this.seekElementWhenReady(this.fallbackDeck, resumeAt, startPlay);
    } else {
      startPlay();
    }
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
        if (!this.usingFallback && this.activeDeck === id && !this.isCrossfadingState && !this.handoffInFlight) {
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
        // Ignore end events from outgoing deck during an active crossfade
        if (!this.usingFallback && this.activeDeck === id && this.crossfadeOutgoingDeck !== id) {
          this.wantPlaying = false;
          this.onBufferingChange?.(false);
          this.onDeckEnded?.();
        }
      });
      deck.addEventListener('error', () => {
        const curSrc = deck.getAttribute('src') || deck.src || '';
        const seqAtError = this.loadSeq;
        if (!this.usingFallback && this.activeDeck === id && curSrc) {
          if (curSrc.startsWith('http://') || curSrc.startsWith('https://')) {
            const host = this.extractHost(curSrc);
            if (this.fallbackHandledSeq === seqAtError) return;
            this.fallbackHandledSeq = seqAtError;
            // FIX: only blacklist the host for Web Audio AFTER the direct fallback actually plays.
            // Previously any transient error (404 / offline) disabled EQ & crossfade for the whole session.
            void this.loadFallbackDeck(curSrc, true, seqAtError)
              .then(() => {
                if (host && seqAtError === this.loadSeq && this.usingFallback) {
                  this.noCorsHosts.add(host);
                }
              })
              .catch(() => {
                if (seqAtError === this.loadSeq) {
                  this.onBufferingChange?.(false);
                  this.onDeckError?.('Unable to play remote audio stream');
                }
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
        this.wantPlaying = false;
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
          if (this.wantPlaying && this.ctx && this.ctx.state !== 'running') {
            this.routeInterruptedPlaybackToDirectDeck();
          } else if (this.wantPlaying) {
            window.setTimeout(() => {
              if (
                document.visibilityState !== 'visible' &&
                this.wantPlaying &&
                this.ctx &&
                this.ctx.state !== 'running'
              ) {
                this.routeInterruptedPlaybackToDirectDeck();
              }
            }, 350);
          }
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
          new Promise<void>((resolve) => window.setTimeout(resolve, 80)),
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
    singSplitter.connect(singMerger, 0, 0);
    singSplitter.connect(invertR, 1);
    invertR.connect(singMerger, 0, 0);
    singSplitter.connect(singMerger, 1, 1);
    singSplitter.connect(invertL, 0);
    invertL.connect(singMerger, 0, 1);

    singMerger.connect(this.singCancelGain);
    this.singCancelGain.connect(singSumNode);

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

    const haasSplitter = ctx.createChannelSplitter(2);
    const haasMerger = ctx.createChannelMerger(2);
    const haasDelay = ctx.createDelay(0.05);
    haasDelay.delayTime.value = 0.012;

    singSumNode.connect(haasSplitter);
    haasSplitter.connect(haasMerger, 0, 0);
    haasSplitter.connect(haasDelay, 1);
    haasDelay.connect(haasMerger, 0, 1);
    haasMerger.connect(this.spatialHaasGain);
    this.spatialHaasGain.connect(spatialSum);

    const convolver = ctx.createConvolver();
    convolver.buffer = createImpulseResponse(ctx, 1.6, 3.2);
    singSumNode.connect(convolver);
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

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -4;
    this.compressor.knee.value = 0;
    this.compressor.ratio.value = 20;
    this.compressor.attack.value = 0.003;
    this.compressor.release.value = 0.12;

    spatialSum.connect(crystalShelf);
    crystalShelf.connect(this.analyser);
    this.analyser.connect(this.masterGain);
    this.masterGain.connect(this.compressor);
    this.compressor.connect(ctx.destination);

    if (resumeForPlayback && canResume && ctx.state === 'suspended') {
      await Promise.race([
        ctx.resume().catch(() => {}),
        new Promise<void>((r) => setTimeout(r, 80)),
      ]);
    }

    return ctx;
  }

  private getNormalizedDeckGain(): number {
    return this.loudnessNormalization ? 0.9 : 0.98;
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
      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve();
        };
        const timer = window.setTimeout(finish, 350);
        this.seekElementWhenReady(this.fallbackDeck, resumeAt, finish);
      });
    }
    if (signal?.aborted || seq !== this.loadSeq) {
      this.releaseElement(this.fallbackDeck);
      return;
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
    this.fallbackHandledSeq = -1;
    this.handoffInFlight = false;
    this.wantPlaying = autoplay;
    this.pendingSeekSeconds = null;
    this.cancelCrossfade();
    this.usingFallback = false;
    this.releaseElement(this.fallbackDeck);

    const active = this.getActiveElement();
    const inactive = this.getDeck(this.activeDeck === 'A' ? 'B' : 'A');

    this.releaseElement(inactive);
    this.releaseElement(active);

    if (signal?.aborted || seq !== this.loadSeq) return;
    this.onBufferingChange?.(true);

    const host = this.extractHost(audioUrl);
    if (
      host &&
      this.noCorsHosts.has(host) &&
      (audioUrl.startsWith('http://') || audioUrl.startsWith('https://'))
    ) {
      this.fallbackHandledSeq = seq;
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
    active.currentTime = 0;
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
          if (this.fallbackHandledSeq === seq) return;
          this.fallbackHandledSeq = seq;
          await this.loadFallbackDeck(audioUrl, true, seq, signal);
          // FIX: blacklist host only after the direct fallback really started playing
          if (host && seq === this.loadSeq && this.usingFallback) {
            this.noCorsHosts.add(host);
          }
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
    this.fallbackHandledSeq = -1;
    this.pendingSeekSeconds = null;
    this.cancelCrossfade();
    const host = this.extractHost(nextAudioUrl);
    if (this.usingFallback || (host && this.noCorsHosts.has(host))) {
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
    this.crossfadeOutgoingDeck = outgoingId;
    this.isCrossfadingState = true;

    incomingEl.preload = 'auto';
    incomingEl.src = nextAudioUrl;
    incomingEl.currentTime = 0;
    this.applyPlaybackProperties(incomingEl);
    incomingGain.gain.setValueAtTime(0, ctx.currentTime);

    if (outgoingFilter && incomingFilter) {
      if (this.automixStyle === 'filterSweep') {
        outgoingFilter.type = 'lowpass';
        outgoingFilter.frequency.setValueAtTime(20000, ctx.currentTime);
        incomingFilter.type = 'highpass';
        incomingFilter.frequency.setValueAtTime(340, ctx.currentTime);
      } else if (this.automixStyle === 'bassSwap') {
        outgoingFilter.type = 'lowpass';
        outgoingFilter.frequency.setValueAtTime(20000, ctx.currentTime);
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
        this.crossfadeOutgoingDeck = null;
        this.isCrossfadingState = false;
        return;
      }
    } catch {
      this.crossfadeOutgoingDeck = null;
      this.isCrossfadingState = false;
      if (signal?.aborted || seq !== this.loadSeq) return;
      // FIX: recover for every URL type (blob:, data:, http...). Previously non-http URLs
      // left the old deck playing while the UI showed the new track.
      try {
        await this.loadAndPlay(nextAudioUrl, true, signal);
      } catch {
        this.onBufferingChange?.(false);
        this.onDeckError?.('Unable to play next track');
      }
      return;
    }

    const totalSec = Math.max(1.0, durationSeconds);
    const totalMs = Math.round(totalSec * 1000);
    const norm = this.getNormalizedDeckGain();
    const audioNow = ctx.currentTime;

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
        outgoingFilter.frequency.setValueAtTime(20000, audioNow);
        outgoingFilter.frequency.exponentialRampToValueAtTime(220, audioNow + totalSec * 0.5);
        incomingFilter.frequency.setValueAtTime(220, audioNow + totalSec * 0.45);
        incomingFilter.frequency.exponentialRampToValueAtTime(20, audioNow + totalSec);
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
      this.crossfadeOutgoingDeck = null;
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
    this.crossfadeOutgoingDeck = null;
    this.isCrossfadingState = false;
  }

  public hasActiveSource(): boolean {
    const el = this.usingFallback ? this.fallbackDeck : this.getActiveElement();
    return Boolean(el.src);
  }

  public warmUp(): void {
    void this.ensureContext(true).catch(() => {});
  }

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
      this.pendingSeekSeconds = seekSeconds;
      this.seekElementWhenReady(active, seekSeconds, () => {
        if (active.readyState >= 1) {
          this.pendingSeekSeconds = null;
        }
      });
    } else {
      this.pendingSeekSeconds = null;
    }
  }

  public async play(): Promise<void> {
    this.wantPlaying = true;
    if (this.usingFallback) {
      if (this.fallbackDeck.src) await this.fallbackDeck.play();
      return;
    }
    const active = this.getActiveElement();
    const resumeTarget =
      active.currentTime > 0 ? active.currentTime : (this.pendingSeekSeconds ?? 0);

    const ctx = await this.ensureContext(true);
    if (ctx.state !== 'running') {
      if (active.src) {
        this.pendingSeekSeconds = null;
        await this.loadFallbackDeck(active.src, true, ++this.loadSeq, undefined, resumeTarget);
      }
      return;
    }
    if (active.src) {
      if (this.pendingSeekSeconds !== null && active.currentTime === 0) {
        const target = this.pendingSeekSeconds;
        this.pendingSeekSeconds = null;
        this.seekElementWhenReady(active, target);
      }
      await active.play();
    }
  }

  public pause(): void {
    this.wantPlaying = false;
    this.handoffInFlight = false;
    this.deckA.pause();
    this.deckB.pause();
    this.fallbackDeck.pause();
    this.onBufferingChange?.(false);
  }

  public stopAll(): void {
    ++this.loadSeq;
    this.wantPlaying = false;
    this.handoffInFlight = false;
    this.pendingSeekSeconds = null;
    this.cancelCrossfade();
    this.usingFallback = false;
    this.releaseElement(this.deckA);
    this.releaseElement(this.deckB);
    this.releaseElement(this.fallbackDeck);
    this.onBufferingChange?.(false);
  }

  public seek(seconds: number): void {
    this.pendingSeekSeconds = null;
    const el = this.usingFallback ? this.fallbackDeck : this.getActiveElement();
    if (el.src && Number.isFinite(seconds)) {
      this.seekElementWhenReady(el, seconds);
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
      this.singDryGain.gain.setTargetAtTime(0.0, now, 0.025);
      this.singCancelGain.gain.setTargetAtTime(1.0, now, 0.025);
      this.singBassKeepGain.gain.setTargetAtTime(isBandLimited ? 0.92 : 0.0, now, 0.025);
    }
  }

  public setSingMode(mode: SingMode): void {
    this.singMode = mode;
    this.applySingGains(mode);
  }

  public setSingMethod(method: SingMethod): void {
    this.singMethod = method;
    this.applySingGains(this.singMode);
  }

  public setAutomixStyle(style: AutomixStyle): void {
    this.automixStyle = style;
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
    if (enabled) {
      this.spatialDryGain.gain.setTargetAtTime(0.68, now, 0.03);
      this.spatialHaasGain.gain.setTargetAtTime(0.45, now, 0.03);
      this.spatialReverbGain.gain.setTargetAtTime(0.24, now, 0.03);
    } else {
      this.spatialDryGain.gain.setTargetAtTime(1.0, now, 0.03);
      this.spatialHaasGain.gain.setTargetAtTime(0.0, now, 0.03);
      this.spatialReverbGain.gain.setTargetAtTime(0.0, now, 0.03);
    }
  }

  public setSpatialEnabled(enabled: boolean): void {
    this.spatialEnabled = enabled;
    this.applySpatialGains(enabled);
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
