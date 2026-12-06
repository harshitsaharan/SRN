import { Track } from '../types/music';
import { generateProceduralCover } from '../utils/artworkEngine';
import { parseLrc } from '../utils/lrcParser';

const SAMPLE_RATE = 24000;
const BASE_DEMO_ADDED_AT = 1767225600000; // Fixed baseline timestamp for consistent sorting

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function hashNoise(seed: number): number {
  let x = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 0xffffffff;
}

function encodeStereoWavBlob(left: Float32Array, right: Float32Array, sampleRate = SAMPLE_RATE): Blob {
  const numFrames = left.length;
  const numChannels = 2;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    view.setInt16(offset, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    view.setInt16(offset + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
    offset += 4;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function applyStereoDelay(
  left: Float32Array,
  right: Float32Array,
  delaySecondsL: number,
  delaySecondsR: number,
  feedback: number,
  mix: number
) {
  const dL = Math.max(1, Math.floor(delaySecondsL * SAMPLE_RATE));
  const dR = Math.max(1, Math.floor(delaySecondsR * SAMPLE_RATE));
  const len = left.length;
  const safeFeedback = Math.max(0, Math.min(0.85, feedback));
  const safeMix = Math.max(0, Math.min(1, mix));

  const srcL = new Float32Array(left);
  const srcR = new Float32Array(right);

  for (let i = 0; i < len; i++) {
    const tapL = i >= dR ? srcR[i - dR] * safeFeedback : 0;
    const tapR = i >= dL ? srcL[i - dL] * safeFeedback : 0;
    left[i] = srcL[i] + tapL * safeMix;
    right[i] = srcR[i] + tapR * safeMix;
  }
}

interface SynthTrackConfig {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  bpm: number;
  durationSec: number;
  chords: number[][];
  bassNotes: number[];
  leadMelody: { step: number; durSteps: number; midi: number }[];
  arpPattern: number[];
  style: 'ambient' | 'lofi' | 'synthwave' | 'neoclassical';
  artTheme: {
    bgStart: string;
    bgEnd: string;
    orbA: string;
    orbB: string;
    accent: string;
    label: string;
    motif: 'rings' | 'waves' | 'prism' | 'eclipse';
  };
  lrc: string;
}

function synthesizeTrack(cfg: SynthTrackConfig): { blob: Blob; duration: number } {
  const totalSamples = Math.floor(cfg.durationSec * SAMPLE_RATE);
  const stereoL = new Float32Array(totalSamples);
  const stereoR = new Float32Array(totalSamples);
  const centerLead = new Float32Array(totalSamples);

  const beatSec = 60 / cfg.bpm;
  const barSec = beatSec * 4;
  const stepSec = beatSec / 4;
  const numBars = Math.ceil(cfg.durationSec / barSec);

  // 1. Wide Stereo Lush Pad + Bass using phase accumulators
  for (let bar = 0; bar < numBars; bar++) {
    const chord = cfg.chords[bar % cfg.chords.length];
    const bassMidi = cfg.bassNotes[bar % cfg.bassNotes.length];
    const barStartSample = Math.floor(bar * barSec * SAMPLE_RATE);
    const barEndSample = Math.min(totalSamples, Math.floor((bar + 1) * barSec * SAMPLE_RATE));
    const barLen = barEndSample - barStartSample;

    const freqs = chord.map(midiToFreq);
    const bassFreq = midiToFreq(bassMidi);
    const twoPiOverSr = (2 * Math.PI) / SAMPLE_RATE;
    const bassStep = bassFreq * twoPiOverSr;

    const phasesL = new Float64Array(freqs.length);
    const phasesR = new Float64Array(freqs.length);
    const stepsL = freqs.map((f, n) => f * (1 - 0.0032 * (n % 2 === 0 ? 1 : -1)) * twoPiOverSr);
    const stepsR = freqs.map((f, n) => f * (1 + 0.0035 * (n % 2 === 0 ? 1 : -1)) * twoPiOverSr);
    const gainLs = freqs.map((_, n) => {
      const pan = (n / Math.max(1, freqs.length - 1) - 0.5) * 0.85;
      return Math.sqrt(0.5 - pan * 0.45);
    });
    const gainRs = freqs.map((_, n) => {
      const pan = (n / Math.max(1, freqs.length - 1) - 0.5) * 0.85;
      return Math.sqrt(0.5 + pan * 0.45);
    });

    let bassPhase = 0;
    const invBarLen = 1 / Math.max(1, barLen);
    const invFreqCount = 1 / Math.max(1, freqs.length);

    for (let s = 0; s < barLen; s++) {
      const idx = barStartSample + s;
      const localProgress = s * invBarLen;
      const env =
        Math.sin(Math.min(1, localProgress * 6) * (Math.PI / 2)) *
        Math.sin(Math.min(1, (1 - localProgress) * 5) * (Math.PI / 2));

      let padL = 0;
      let padR = 0;
      for (let n = 0; n < freqs.length; n++) {
        phasesL[n] += stepsL[n];
        phasesR[n] += stepsR[n];
        const wL = Math.sin(phasesL[n]) * 0.72 + Math.sin(phasesL[n] * 2) * 0.22;
        const wR = Math.sin(phasesR[n] + 0.7) * 0.72 + Math.sin(phasesR[n] * 2 + 0.4) * 0.22;
        padL += wL * gainLs[n];
        padR += wR * gainRs[n];
      }

      bassPhase += bassStep;
      const bassSample =
        (Math.sin(bassPhase) * 0.82 + Math.sin(bassPhase * 2) * 0.18) * 0.19;

      stereoL[idx] += padL * invFreqCount * 0.34 * env + bassSample * 0.96;
      stereoR[idx] += padR * invFreqCount * 0.34 * env + bassSample * 1.04;
    }
  }

  // 2. Stereo Arpeggio & Percussion Layer
  const totalSteps = Math.floor(cfg.durationSec / stepSec);
  for (let step = 0; step < totalSteps; step++) {
    const startSample = Math.floor(step * stepSec * SAMPLE_RATE);
    const barIdx = Math.floor((step / 16) % cfg.chords.length);
    const chord = cfg.chords[barIdx];

    const arpInterval = cfg.style === 'neoclassical' ? 4 : 2;
    if (step % arpInterval === 0) {
      const patternIdx = Math.floor(step / arpInterval) % cfg.arpPattern.length;
      const noteIdx = cfg.arpPattern[patternIdx] % chord.length;
      const freq = midiToFreq(chord[noteIdx] + 12);
      const arpDur = Math.floor(Math.min(stepSec * 2.5, 0.38) * SAMPLE_RATE);
      const pan = Math.sin(step * 0.45) * 0.72;
      const gL = Math.sqrt(0.5 - pan * 0.5);
      const gR = Math.sqrt(0.5 + pan * 0.5);
      const dPhase = (2 * Math.PI * freq) / SAMPLE_RATE;
      let phase = 0;

      for (let s = 0; s < arpDur && startSample + s < totalSamples; s++) {
        phase += dPhase;
        const dt = s / SAMPLE_RATE;
        const env = Math.min(1, s / 100) * Math.exp(-dt * 8.5);
        const val = (Math.sin(phase) * 0.75 + Math.sin(phase * 2) * 0.25) * 0.14 * env;
        stereoL[startSample + s] += val * gL;
        stereoR[startSample + s] += val * gR;
      }
    }

    const stepInBar = step % 16;
    if (cfg.style !== 'neoclassical') {
      const isKick =
        stepInBar === 0 ||
        stepInBar === 8 ||
        (cfg.style === 'lofi' && stepInBar === 10) ||
        (cfg.style === 'synthwave' && (stepInBar === 4 || stepInBar === 12));

      if (isKick) {
        const kickDur = Math.floor(0.22 * SAMPLE_RATE);
        for (let s = 0; s < kickDur && startSample + s < totalSamples; s++) {
          const dt = s / SAMPLE_RATE;
          const f = 46 + 115 * Math.exp(-dt * 34);
          const k = Math.sin(2 * Math.PI * f * dt) * 0.24 * Math.exp(-dt * 12);
          stereoL[startSample + s] += k;
          stereoR[startSample + s] += k;
        }
      }

      if (stepInBar === 4 || stepInBar === 12) {
        const snDur = Math.floor(0.14 * SAMPLE_RATE);
        for (let s = 0; s < snDur && startSample + s < totalSamples; s++) {
          const dt = s / SAMPLE_RATE;
          const env = Math.exp(-dt * 24);
          const nL = hashNoise(s * 73856093 ^ step * 19349663) * 2 - 1;
          const nR = hashNoise(s * 83492791 ^ step * 2971215073) * 2 - 1;
          const body = Math.sin(2 * Math.PI * 185 * dt) * Math.exp(-dt * 35);
          stereoL[startSample + s] += (nL * 0.08 + body * 0.09) * env;
          stereoR[startSample + s] += (nR * 0.08 + body * 0.09) * env;
        }
      }

      if (step % 2 === 1) {
        const hatDur = Math.floor(0.05 * SAMPLE_RATE);
        const hatPan = step % 4 === 1 ? -0.45 : 0.45;
        for (let s = 0; s < hatDur && startSample + s < totalSamples; s++) {
          const dt = s / SAMPLE_RATE;
          const n = (hashNoise(s * 479001599 ^ step * 319993) * 2 - 1) * 0.045 * Math.exp(-dt * 65);
          stereoL[startSample + s] += n * (1 - hatPan * 0.5);
          stereoR[startSample + s] += n * (1 + hatPan * 0.5);
        }
      }
    }
  }

  applyStereoDelay(stereoL, stereoR, stepSec * 3, stepSec * 4, 0.35, 0.34);

  // 3. Center-Panned Lead Vocal/Synth Melody
  const phraseSteps = 64;
  const totalLoops = Math.ceil(totalSteps / phraseSteps);
  for (let loop = 0; loop < totalLoops; loop++) {
    for (const note of cfg.leadMelody) {
      const globalStep = loop * phraseSteps + note.step;
      const startSample = Math.floor(globalStep * stepSec * SAMPLE_RATE);
      if (startSample >= totalSamples) continue;

      const durSamples = Math.floor(note.durSteps * stepSec * SAMPLE_RATE);
      const baseFreq = midiToFreq(note.midi);
      const dPhase = (2 * Math.PI * baseFreq) / SAMPLE_RATE;
      let phase = 0;

      for (let s = 0; s < durSamples && startSample + s < totalSamples; s++) {
        const dt = s / SAMPLE_RATE;
        const progress = s / Math.max(1, durSamples);
        const env = Math.min(1, dt / 0.045) * Math.min(1, (1 - progress) * 7);
        const vibrato = 1 + Math.sin(2 * Math.PI * 5.2 * dt) * 0.004 * Math.min(1, dt / 0.25);
        phase += dPhase * vibrato;

        const leadSample =
          (Math.sin(phase) * 0.65 +
            Math.sin(phase * 2) * 0.24 +
            Math.sin(phase * 3) * 0.11) *
          0.26 *
          env;

        centerLead[startSample + s] += leadSample;
      }
    }
  }

  const fadeSamples = Math.floor(1.0 * SAMPLE_RATE);
  for (let i = 0; i < totalSamples; i++) {
    let fade = 1;
    if (i < fadeSamples) fade = i / fadeSamples;
    else if (i > totalSamples - fadeSamples) fade = (totalSamples - i) / fadeSamples;

    stereoL[i] = Math.tanh((stereoL[i] + centerLead[i]) * 0.85) * fade;
    stereoR[i] = Math.tanh((stereoR[i] + centerLead[i]) * 0.85) * fade;
  }

  return {
    blob: encodeStereoWavBlob(stereoL, stereoR, SAMPLE_RATE),
    duration: cfg.durationSec,
  };
}

const DEMO_CONFIGS: SynthTrackConfig[] = [
  {
    id: 'demo-midnight-glass',
    title: 'Midnight Glass',
    artist: 'Kaelen Voss',
    album: 'Refractions in Blue',
    genre: 'Ambient Electronic',
    bpm: 92,
    durationSec: 180,
    chords: [
      [50, 53, 57, 60, 64],
      [46, 50, 53, 57, 62],
      [43, 46, 50, 53, 57],
      [45, 50, 52, 55, 57],
    ],
    bassNotes: [38, 34, 31, 33],
    arpPattern: [0, 2, 4, 3, 1, 4, 2, 0],
    leadMelody: [
      { step: 0, durSteps: 6, midi: 69 },
      { step: 6, durSteps: 4, midi: 72 },
      { step: 10, durSteps: 6, midi: 74 },
      { step: 18, durSteps: 6, midi: 72 },
      { step: 24, durSteps: 8, midi: 69 },
      { step: 34, durSteps: 6, midi: 67 },
      { step: 40, durSteps: 6, midi: 69 },
      { step: 48, durSteps: 6, midi: 65 },
      { step: 54, durSteps: 8, midi: 64 },
    ],
    style: 'ambient',
    artTheme: {
      bgStart: '#0b1636',
      bgEnd: '#193b68',
      orbA: 'rgba(56, 189, 248, 0.72)',
      orbB: 'rgba(139, 92, 246, 0.65)',
      accent: '#7dd3fc',
      label: '24-BIT MASTER',
      motif: 'rings',
    },
    lrc: `[00:00.00]City lights dissolve in midnight glass || 街の灯りが真夜中のガラスに溶ける
[00:18.00]Reflections drift across the silent avenue || 静かな大通りを反射が漂う
[00:36.00]Every frequency breathes inside the dark || 闇の中で全ての周波数が呼吸する
[00:54.00]Hold the signal till the morning comes || 朝が来るまでこの信号を抱きしめて
[01:12.00]Subtle echoes rise through copper wire || 微かな残響が銅線を伝って昇る
[01:30.00]Weightless chords suspend the falling rain || 無重力の和音が降る雨を止める
[01:52.00]Turn the dial and fade into the blue || ダイヤルを回して蒼へと溶けゆく
[02:18.00]Pure horizon glowing after midnight || 真夜中のあとに輝く純粋な地平線
[02:40.00]Midnight glass — Resonance fades into dawn || 真夜中のガラス — 夜明けへと消える残響`,
  },
  {
    id: 'demo-velvet-static',
    title: 'Velvet Static',
    artist: 'Sora & The Haze',
    album: 'Analog Rain Sessions',
    genre: 'Lo-Fi Chillhop',
    bpm: 82,
    durationSec: 184,
    chords: [
      [53, 57, 60, 64, 67],
      [50, 53, 57, 60, 64],
      [46, 50, 53, 57, 62],
      [48, 52, 55, 58, 62],
    ],
    bassNotes: [41, 38, 34, 36],
    arpPattern: [0, 1, 3, 2, 4, 2, 1, 3],
    leadMelody: [
      { step: 2, durSteps: 5, midi: 72 },
      { step: 8, durSteps: 4, midi: 69 },
      { step: 12, durSteps: 4, midi: 67 },
      { step: 18, durSteps: 6, midi: 69 },
      { step: 26, durSteps: 6, midi: 65 },
      { step: 34, durSteps: 4, midi: 67 },
      { step: 38, durSteps: 6, midi: 69 },
      { step: 46, durSteps: 6, midi: 64 },
      { step: 54, durSteps: 8, midi: 65 },
    ],
    style: 'lofi',
    artTheme: {
      bgStart: '#2a1215',
      bgEnd: '#5b2333',
      orbA: 'rgba(251, 146, 60, 0.72)',
      orbB: 'rgba(244, 63, 94, 0.62)',
      accent: '#fda4af',
      label: 'TAPE WARMTH',
      motif: 'waves',
    },
    lrc: `[00:00.00]Needle drops on velvet static || ベルベットのノイズに針が落ちる
[00:22.00]Warm Rhodes humming by the windowpane || 窓辺で暖かいローズ・ピアノが響く
[00:46.00]Coffee steam and dusty drum grooves || 珈琲の湯気と埃っぽいドラムのグルーヴ
[01:12.00]Slowing down the clock between the beats || ビートの合間で時計を遅らせる
[01:38.00]Golden amber shadows on the floor || 床に落ちる黄金色の琥珀の影
[02:05.00]Every crackle tells a softer truth || 全てのスクラッチノイズが優しい真実を語る
[02:34.00]Stay right here inside this analog room || このアナログな部屋にずっと留まろう`,
  },
  {
    id: 'demo-neon-meridian',
    title: 'Neon Meridian',
    artist: 'Aether Pulse',
    album: 'Telemetry Drive',
    genre: 'Synthwave',
    bpm: 118,
    durationSec: 176,
    chords: [
      [57, 60, 64, 69],
      [53, 57, 60, 64],
      [48, 52, 55, 60],
      [55, 59, 62, 67],
    ],
    bassNotes: [33, 29, 36, 31],
    arpPattern: [0, 1, 2, 3, 2, 1, 0, 2],
    leadMelody: [
      { step: 0, durSteps: 4, midi: 76 },
      { step: 4, durSteps: 4, midi: 74 },
      { step: 8, durSteps: 6, midi: 72 },
      { step: 16, durSteps: 4, midi: 74 },
      { step: 20, durSteps: 6, midi: 76 },
      { step: 28, durSteps: 4, midi: 79 },
      { step: 32, durSteps: 6, midi: 76 },
      { step: 40, durSteps: 4, midi: 74 },
      { step: 44, durSteps: 4, midi: 72 },
      { step: 48, durSteps: 8, midi: 71 },
      { step: 56, durSteps: 8, midi: 72 },
    ],
    style: 'synthwave',
    artTheme: {
      bgStart: '#1b0933',
      bgEnd: '#4c1d95',
      orbA: 'rgba(236, 72, 153, 0.78)',
      orbB: 'rgba(34, 211, 238, 0.68)',
      accent: '#f472b6',
      label: 'ATMOS SPATIAL',
      motif: 'prism',
    },
    lrc: `[00:00.00]Cruising down the neon meridian || ネオンの子午線を駆け抜ける
[00:20.00]Twin horizons burning magenta and cyan || マゼンタとシアンに燃える二つの地平線
[00:42.00]Pulse aligned at one hundred eighteen || 脈拍は118ビートに同期する
[01:04.00]Accelerate beyond the city grid || 都市のグリッドを超えて加速する
[01:28.00]Starlight mirrors off the chrome hood || 星明かりがクロームのボンネットに反射する
[01:52.00]Crossfade into open midnight air || 真夜中の開けた空へとクロスフェード
[02:16.00]Phase locked on the stereo highway || ステレオの高速道路で位相がロックされる
[02:38.00]Chasing dawn past the neon meridian || ネオンの子午線を越えて夜明けを追う`,
  },
  {
    id: 'demo-solstice-drift',
    title: 'Solstice Drift',
    artist: 'Mina Lin',
    album: 'Glass Conservatory',
    genre: 'Neo-Classical',
    bpm: 74,
    durationSec: 188,
    chords: [
      [49, 52, 56, 61, 63],
      [45, 49, 52, 54, 57],
      [52, 56, 59, 64, 68],
      [47, 52, 54, 59, 61],
    ],
    bassNotes: [37, 33, 40, 35],
    arpPattern: [0, 2, 4, 1, 3, 4, 2, 0],
    leadMelody: [
      { step: 0, durSteps: 8, midi: 73 },
      { step: 8, durSteps: 6, midi: 75 },
      { step: 14, durSteps: 6, midi: 76 },
      { step: 22, durSteps: 8, midi: 75 },
      { step: 32, durSteps: 6, midi: 73 },
      { step: 38, durSteps: 6, midi: 71 },
      { step: 46, durSteps: 8, midi: 68 },
      { step: 56, durSteps: 8, midi: 71 },
    ],
    style: 'neoclassical',
    artTheme: {
      bgStart: '#062620',
      bgEnd: '#115e59',
      orbA: 'rgba(52, 211, 153, 0.72)',
      orbB: 'rgba(250, 204, 21, 0.56)',
      accent: '#6ee7b7',
      label: 'LOSSLESS PCM',
      motif: 'eclipse',
    },
    lrc: `[00:00.00]Winter sunlight touches quiet ivory || 冬の陽射しが静かな象牙に触れる
[00:24.00]Resonance blooms inside the wooden hall || 木のホールの中で共鳴が花開く
[00:50.00]Breath of cello beneath the silver frost || 銀の霜の下でチェロが息づく
[01:16.00]Drifting slowly toward the longest night || 最も長い夜へとゆっくり漂う
[01:44.00]Every overtone shines like fragile gold || 全ての倍音が繊細な黄金のように輝く
[02:14.00]Silence waits between each gentle note || 優しい音符の狭間で静寂が待つ
[02:44.00]Solstice turns the sky to emerald || 冬至が空をエメラルドへと変える`,
  },
];

const synthesizedAudioCache = new Map<string, { audioUrl: string; sizeBytes: number }>();
const coverArtCache = new Map<string, string>();

export function ensureDemoTrackAudioUrl(trackId: string): { audioUrl: string; sizeBytes: number } | null {
  const cached = synthesizedAudioCache.get(trackId);
  if (cached) return cached;

  const cfg = DEMO_CONFIGS.find((c) => c.id === trackId);
  if (!cfg) return null;

  const { blob } = synthesizeTrack(cfg);
  const audioUrl = URL.createObjectURL(blob);
  const entry = { audioUrl, sizeBytes: blob.size };
  synthesizedAudioCache.set(trackId, entry);
  return entry;
}

export function generateDemoTracks(): Track[] {
  return DEMO_CONFIGS.map((cfg, idx) => {
    let coverUrl = coverArtCache.get(cfg.id);
    if (!coverUrl) {
      coverUrl = generateProceduralCover(cfg.title, cfg.artist, cfg.artTheme);
      coverArtCache.set(cfg.id, coverUrl);
    }

    const expectedBytes = 44 + Math.floor(cfg.durationSec * SAMPLE_RATE) * 4;
    const bitrateKbps = Math.round((expectedBytes * 8) / cfg.durationSec / 1000);
    const cached = synthesizedAudioCache.get(cfg.id);

    return {
      id: cfg.id,
      title: cfg.title,
      artist: cfg.artist,
      album: cfg.album,
      genre: cfg.genre,
      duration: cfg.durationSec,
      bitrateKbps,
      sampleRate: SAMPLE_RATE,
      channels: 2,
      fileSizeBytes: cached?.sizeBytes ?? expectedBytes,
      format: 'WAV 16-bit PCM',
      coverUrl,
      audioUrl: cached?.audioUrl ?? '',
      rawLrc: cfg.lrc,
      lyrics: parseLrc(cfg.lrc),
      isBuiltIn: true,
      cachedOffline: true,
      addedAt: BASE_DEMO_ADDED_AT - (DEMO_CONFIGS.length - idx) * 60000,
    };
  });
}
